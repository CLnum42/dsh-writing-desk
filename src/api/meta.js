import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { HttpError } from '../http.js'
import { config } from '../config.js'
import { listModelChoices } from '../llm.js'
import { flattenCollections, syncRefs } from '../zotero-sync.js'
import { REF_META_FIELDS } from '../ref-freeze.js'
import { REF_OVERRIDE_FIELD_ORDER, normalizeRefOverrideValue, sameRefOverrideValue } from '../shared/ref-override.js'
import { flattenOutline, countWords } from '../outline.js'
import { summarizeWritingStats } from '../shared/writing-stats.js'
import { migrateLegacyTopics } from '../legacy-topics.js'
import { resolveStyleProfile } from '../shared/style-profiles.js'
import { createProjectRecord, applyProjectPatch } from '../project-service.js'
import { applyAiPrefs, buildProjectMetaPrompt, parseProjectMetaResult } from '../prompts.js'
import { streamText } from '../llm.js'
import { normalizeAiThreads } from '../ai-threads.js'

/**
 * KaTeX 样式（字体内联为 data URI）改由服务端按需提供：client.js 不再内嵌 400KB+ 的 CSS 字符串。
 * 内容随安装包固定，模块初始化时加载一次；读不到就是空串（前端不显示公式样式，不影响功能）。
 */
function loadKatexCssOnce() {
  try {
    // 优先读取随插件分发的自包含样式：DSH 安装副本没有 node_modules/katex，不能再依赖运行时查找。
    const bundled = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'katex.css')
    if (fs.existsSync(bundled)) {
      const css = fs.readFileSync(bundled, 'utf8')
      if (css.includes('.katex')) return css
    }
  } catch { /* 回退到 node_modules 查找 */ }
  try {
    let dir = path.dirname(fileURLToPath(import.meta.url))
    let dist = ''
    for (let i = 0; i < 8; i++) {
      const cand = path.join(dir, 'node_modules', 'katex', 'dist')
      if (fs.existsSync(path.join(cand, 'katex.min.css'))) { dist = cand; break }
      const up = path.dirname(dir)
      if (up === dir) break
      dir = up
    }
    if (!dist) return ''
    let css = fs.readFileSync(path.join(dist, 'katex.min.css'), 'utf8')
    css = css.replace(/src:url\(fonts\/([A-Za-z0-9_.-]+\.woff2)\) format\("woff2"\)(?:,url\([^)]*\) format\("[^"]*"\))*/g, (all, file) => {
      const fp = path.join(dist, 'fonts', file)
      if (!fs.existsSync(fp)) return all
      return `src:url(data:font/woff2;base64,${fs.readFileSync(fp).toString('base64')}) format("woff2")`
    })
    return css
  } catch { return '' }
}

const KATEX_CSS = loadKatexCssOnce()

export function createMetaHandlers(shared) {
  const { ctx, store, zotero, backup, mustProject, mustWritableProject, projectStats, getAppAiPrefs } = shared
  return {
    /* ── meta ── */
    /**
     * #1/#2 生成项目摘要与关键词（只读生成，不写项目）：返回清洗后的草稿，客户端预览确认后 PATCH 项目 meta。
     * body { kind: 'abstract'|'keywords'|'both', provider, model }
     */
    async generateProjectMeta(id, body) {
      const project = mustWritableProject(id)
      const b = body && typeof body === 'object' ? body : {}
      const kind = ['abstract', 'keywords', 'both'].includes(b.kind) ? b.kind : 'both'
      const provider = String(b.provider || (project.model && project.model.provider) || '')
      const model = String(b.model || (project.model && project.model.model) || '')
      if (!provider || !model) throw new HttpError(400, '还没有选择 AI 模型：请先在顶栏选择模型再生成')
      const chapters = store.getOutline(id)
      const flat = flattenOutline(chapters)
      const lines = []
      lines.push(`题名：${project.name || ''}${project.subtitle ? ' —— ' + project.subtitle : ''}`)
      for (const x of flat) {
        const n = x.node || {}
        const depth = Math.max(0, Number(x.depth) || 0)
        lines.push(`${'#'.repeat(Math.min(4, depth + 1))} ${n.title || '未命名章节'}`)
        const bodyText = String(n.draft || '').trim()
        if (bodyText) lines.push(bodyText.replace(/\[\[(?:cite|xref|note|tablecap|figure|fig):[^\]]*\]\]/g, ''))
        else {
          const plan = String(n.plan || '').trim()
          if (plan) lines.push(`（规划）${plan}`)
        }
      }
      let corpus = lines.join('\n').trim()
      if (corpus.length > 14000) corpus = corpus.slice(0, 14000)
      const hasBody = flat.some(x => String((x.node && x.node.draft) || '').trim().length > 0)
      if (!hasBody && !flat.length && !String(project.meta && project.meta.abstract || '').trim()) {
        throw new HttpError(400, '还没有章节或正文：请先写一些内容，或至少建立章节大纲再生成')
      }
      const profile = resolveStyleProfile(project)
      const sp = profile && profile.structure ? profile.structure : {}
      const constraints = {
        abstractMin: Number(sp.abstract && sp.abstract.chars && sp.abstract.chars.min) || 150,
        abstractMax: Number(sp.abstract && sp.abstract.chars && sp.abstract.chars.max) || 300,
        keywordsMin: Number(sp.keywords && sp.keywords.min) || 3,
        keywordsMax: Number(sp.keywords && sp.keywords.max) || 5,
        language: /en/i.test(String(b.language || project.language || '')) ? 'en' : 'zh',
      }
      const built = buildProjectMetaPrompt({ project, corpus, kind, constraints })
      const system = applyAiPrefs(built.system, project, getAppAiPrefs())
      const raw = await streamText(ctx, { provider, model, system, prompt: built.prompt })
      const parsed = parseProjectMetaResult(raw, { kind, maxKeywords: constraints.keywordsMax, maxAbstract: constraints.abstractMax })
      const abstract = kind === 'keywords' ? '' : parsed.abstract
      const keywords = kind === 'abstract' ? [] : parsed.keywords
      return {
        kind,
        abstract,
        keywords,
        meta: { ...(abstract ? { abstract } : {}), ...(keywords.length ? { keywords: keywords.join('；') } : {}) },
        constraints,
        context: { chapters: flat.length, corpusChars: Math.min(corpus.length, 14000), hasBody, model },
      }
    },

    async health() {
      const ok = await zotero.ping()
      return { ok: true, version: config.version, zotero: ok, dataDir: store.dataDir }
    },

    async katexCss(req, res) {
      const css = KATEX_CSS
      if (!css) {
        res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
        res.end('katex css unavailable')
        return
      }
      res.writeHead(200, {
        'content-type': 'text/css; charset=utf-8',
        'cache-control': 'public, max-age=86400',
        'x-content-type-options': 'nosniff',
      })
      res.end(css)
    },

    async models() {
      return { models: await listModelChoices(ctx) }
    },

    async collections() {
      const libraryID = await zotero.defaultLibraryID()
      const tree = await zotero.getCollections(libraryID)
      const flat = flattenCollections(tree).map(({ children, ...rest }) => rest)
      return { libraryID, collections: flat }
    },

    /* ── projects ── */
    async listProjects() {
      try { backup.runAutoBackup() } catch { /* 自动备份失败不影响项目列表 */ }
      const projects = store.listProjects().sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
      return {
        projects: projects.map(p => ({
          id: p.id,
          name: p.name,
          docTitle: p.docTitle != null ? p.docTitle : p.name,
          createdAt: p.createdAt,
          updatedAt: p.updatedAt,
          citationStyle: p.citationStyle || 'gb7714',
          lastSyncAt: p.lastSyncAt || null,
          important: p.important === true,
          archivedAt: p.archivedAt || null,
          zotero: p.zotero,
          ...projectStats(p),
        })),
        dataDir: store.dataDir,
      }
    },

    async createProject(body) {
      return createProjectRecord(store, zotero, body)
    },

    async getProject(id) {
      try { backup.runAutoBackup() } catch { /* 自动备份失败不影响打开项目 */ }
      // 主题层已并入大纲：打开项目时把旧主题名落成笔记标签（幂等；project.topics / note.topics 原样留在盘上）
      return store.withProject(id, async () => {
        const project = mustProject(id)
        migrateLegacyTopics(store, project)
        return { project, stats: projectStats(project), assistantThreads: normalizeAiThreads(store.getAiThreads(id)) }
      })
    },

    /** 写作节奏与统计：今日字数 / 连续天数 / 近 30 天 / 时段偏好 / 章节字数分布（只读）。 */
    async projectWritingStats(id) {
      const project = mustProject(id)
      const chapters = store.getOutline(id)
      const flat = flattenOutline(chapters)
      const summary = summarizeWritingStats(store.getWritingStats(id))
      const outlineStats = store.getOutlineStats(id)
      return {
        projectId: id,
        generatedAt: new Date().toISOString(),
        todayKey: summary.todayKey,
        todayWords: summary.todayWords,
        streakDays: summary.streakDays,
        days30: summary.days30,
        totalWords30: summary.totalWords30,
        activeDays30: summary.activeDays30,
        hours: summary.hours,
        slotTotals: summary.slotTotals,
        preferredSlot: summary.preferredSlot,
        preferredHour: summary.preferredHour,
        bestHourWords: summary.bestHourWords,
        totalDays: summary.totalDays,
        totalWords: outlineStats.wordCount,
        targetWords: outlineStats.targetWords,
        chapters: flat.map(x => ({
          id: x.node.id,
          title: x.node.title || '未命名章节',
          depth: x.depth,
          words: countWords(x.node.draft),
          targetWords: Number(x.node.targetWords) || 0,
        })),
      }
    },

    async patchProject(id, body) {
      return store.withProject(id, async () => {
        const project = mustProject(id)
        applyProjectPatch(store, id, project, body)
        store.saveProject(project)
        return { project, stats: projectStats(project) }
      })
    },

    async deleteProject(id, body) {
      return store.withProject(id, async () => {
        const project = mustProject(id)
        if (project.important === true) {
          const given = body && typeof body.confirmName === 'string' ? body.confirmName.trim() : ''
          if (given !== String(project.name || '').trim()) {
            const err = new HttpError(400, '这是重要项目，删除前需要输入完整项目名确认')
            err.code = 'CONFIRM_NAME_REQUIRED'
            throw err
          }
        }
        const dest = store.deleteProject(id)
        if (!dest) throw new HttpError(404, '项目不存在')
        return { ok: true, backupId: path.basename(dest), projectId: project.id, name: project.name || '未命名项目' }
      })
    },

    async projectRefs(id) {
      mustProject(id)
      return { refs: store.getEffectiveRefs(id) }
    },

    /** P2 本地元数据覆盖：单字段写入 / 清除（value 为空 = 恢复 Zotero 原值）；与 Zotero 原值相同则不存覆盖。
     *  支持全部书目字段：文本字段直接存字符串；作者 / 标签归一化为数组；类型做基本格式校验。 */
    async setRefOverride(id, key, body) {
      mustWritableProject(id)
      const field = String((body && body.field) || '')
      const editable = REF_OVERRIDE_FIELD_ORDER.filter(f => REF_META_FIELDS.includes(f))
      if (!editable.includes(field)) throw new HttpError(400, '该字段不支持本地修正')
      const refs = store.getRefs(id)
      const ref = (refs || []).find(r => r && r.key === key)
      if (!ref) throw new HttpError(404, '文献不存在')
      const overrides = store.getRefOverrides(id) || {}
      const cur = { ...(overrides[key] || {}) }
      const raw = body ? body.value : undefined
      const blank = raw === null || raw === undefined
        || (typeof raw === 'string' && raw.trim() === '')
        || (Array.isArray(raw) && raw.length === 0)
      if (blank) delete cur[field]
      else {
        const value = normalizeRefOverrideValue(field, raw, ref)
        if (value === undefined) throw new HttpError(400, '字段值无效')
        if (sameRefOverrideValue(field, value, ref[field])) delete cur[field]
        else cur[field] = value
      }
      if (Object.keys(cur).length) overrides[key] = cur
      else delete overrides[key]
      store.saveRefOverrides(id, overrides)
      const effective = store.getEffectiveRefs(id).find(r => r.key === key) || ref
      if (typeof store.appendSyncLog === 'function') store.appendSyncLog(id, { action: 'ref-override', key, field, cleared: !Object.prototype.hasOwnProperty.call(cur, field) })
      return { ref: effective, overrides: cur, fields: Object.keys(cur) }
    },

    async syncProject(id) {
      const project = mustWritableProject(id)
      const { refs, changes, incremental } = await syncRefs(store, zotero, project)
      const fresh = store.getProject(id)
      // 返回给客户端的是叠加了本地修正的有效文献（refs.json 里仍是 Zotero 原始投影）
      return { refs: store.getEffectiveRefs(id), count: refs.length, lastSyncAt: (fresh && fresh.lastSyncAt) || null, zoteroTree: (fresh && fresh.zoteroTree) || [], changes, incremental: !!incremental }
    },

  }
}
