import { runManuscriptAudit } from '../manuscript-audit.js'
import { prepareChapterGeneration } from '../chapter-generation.js'
import { runChapterAudit, runChapterPlan } from '../chapter-ai.js'
import { runOutlineAudit } from '../outline-audit.js'
import { planContentChangedBetween, planRevisionOf } from '../plan-versions.js'
import { normalizeOutline, mergeOutlinePayload, normalizeComments, findChapter, countWords, totalWords, totalTarget, parseMarkdownHeadings, flattenOutline, draftFingerprint, commentFingerprint, scopeNoteIds } from '../outline.js'
import { HttpError } from '../http.js'
import { openSse } from '../sse.js'
import { str } from '../util.js'
import { runAiText } from '../ai-run.js'
import { buildRevisePrompt, buildInsightPrompt, parseInsightSuggestion } from '../prompts.js'
import { collectIssues } from '../citations.js'
import { normalizeRichDoc, richDocToMarkdown, richDocFingerprint, markdownToRichDoc } from '../shared/rich-text.js'
import { createSnapshot } from '../versions.js'
import { parseManuscriptUpload, assembleManuscriptOutline } from '../manuscript-import.js'

export function createOutlineHandlers(shared) {
  const { ctx, store, history, mustProject, mustWritableProject, getAppAiPrefs } = shared
  const revisionOf = project => (typeof project.outlineRevision === 'number' ? project.outlineRevision : 0)
  /** 三处单章保存共用骨架：可写校验 → 章节存在 → baseHash 冲突 → 历史留档 → 保存 → 返回修订号。 */
  const saveChapterPart = (id, cid, body, spec) => store.withProject(id, async () => {
    const project = mustWritableProject(id)
    const state = store.getChapterState(id, cid)
    if (!state) throw new HttpError(404, '章节不存在')
    const revision = revisionOf(project)
    if (typeof body.baseHash === 'string' && body.baseHash !== spec.currentHash(state)) {
      const err = new HttpError(409, spec.conflictMessage)
      err.code = 'CHAPTER_CONFLICT'
      err.currentRevision = revision
      throw err
    }
    const prepared = spec.prepare(state)
    if (history) {
      try { history.captureChapter(id, cid, { reason: 'before-edit', nextState: prepared.nextState }) } catch { /* 历史留档失败不阻塞保存 */ }
    }
    spec.save(id, cid, prepared.value)
    // 单章正文 / 注释保存也要刷新项目 updatedAt：首页项目列表按它排序与显示最近编辑时间
    store.saveProject(project)
    return { chapterId: cid, ...prepared.response, revision }
  })
  return {
    /* ── outline ── */
    async getOutline(id) {
      const project = mustProject(id)
      const chapters = store.getOutline(id)
      return {
        chapters,
        wordCount: totalWords(chapters),
        targetWords: totalTarget(chapters),
        revision: typeof project.outlineRevision === 'number' ? project.outlineRevision : 0,
        planRevision: planRevisionOf(project),
      }
    },

    async putOutline(id, body) {
      return store.withProject(id, async () => {
        const project = mustWritableProject(id)
        const currentRevision = typeof project.outlineRevision === 'number' ? project.outlineRevision : 0
        if (typeof body.baseRevision === 'number' && body.baseRevision !== currentRevision) {
          const err = new HttpError(409, '提纲已在其他地方被修改（可能来自另一个窗口或恢复操作），请刷新项目后再编辑')
          err.code = 'OUTLINE_CONFLICT'
          err.currentRevision = currentRevision
          throw err
        }
        // 结构-only 提交（现行客户端不带正文）沿用磁盘上的草稿与注释；带正文的兼容提交仍以提交为准
        const existing = store.getOutline(id)
        const chapters = normalizeOutline(mergeOutlinePayload(body.chapters, existing))
        const planChanged = planContentChangedBetween(existing, chapters)
        store.saveOutline(id, chapters)
        project.outlineRevision = currentRevision + 1
        if (planChanged) project.planRevision = planRevisionOf(project) + 1
        store.saveProject(project)
        return {
          chapters,
          wordCount: totalWords(chapters),
          targetWords: totalTarget(chapters),
          revision: project.outlineRevision,
          planRevision: planRevisionOf(project),
        }
      })
    },

    /**
     * 只保存一章草稿（按章保存）：baseHash 是客户端上次同步到的草稿指纹，
     * 与服务端当前草稿不一致说明这一章在别处被改过，返回 409 CHAPTER_CONFLICT。
     * 走 store.saveChapterContent 单章热路径：只碰这一章的章节文件，不再读取 / 重哈希整本书；
     * outlineRevision 是「结构修订号」，只有结构变化（PUT /outline、导入、恢复、删除联动）才递增。
     */
    async putChapterDraft(id, cid, body) {
      return saveChapterPart(id, cid, body, {
        currentHash: state => draftFingerprint(String(state.draft || '')),
        conflictMessage: '这一章的草稿已在别处被修改（另一个窗口、恢复版本或导入操作），请刷新项目后再编辑',
        prepare: state => {
          const text = typeof body.draft === 'string' ? body.draft : ''
          return {
            value: { draft: text },
            nextState: { draft: text, doc: null, comments: state.node.comments || [] },
            response: { hash: draftFingerprint(text), wordCount: countWords(text) },
          }
        },
        save: (id, cid, value) => store.saveChapterContent(id, cid, value),
      })
    },

    /** 读取一章的结构化富文本文档；还没有 JSON 的旧章节按当前 Markdown 惰性转换（不落盘，首次编辑保存才写 JSON）。 */
    async getChapterDoc(id, cid) {
      const project = mustProject(id)
      const state = store.getChapterState(id, cid)
      if (!state) throw new HttpError(404, '章节不存在')
      const current = String(state.draft || '')
      const stored = store.readChapterDoc(id, cid)
      const doc = stored ? normalizeRichDoc(stored) : markdownToRichDoc(current)
      return {
        chapterId: cid,
        doc,
        hasDoc: !!stored,
        hash: draftFingerprint(stored ? richDocToMarkdown(doc) : current),
        baseHash: draftFingerprint(current),
        wordCount: countWords(stored ? richDocToMarkdown(doc) : current),
        revision: typeof project.outlineRevision === 'number' ? project.outlineRevision : 0,
      }
    },

    /** 只保存一章的结构化富文本：同时写 chapters/<cid>.json 和派生的 Markdown 缓存（单章热路径）。 */
    async putChapterDoc(id, cid, body) {
      return saveChapterPart(id, cid, body, {
        currentHash: state => draftFingerprint(String(state.draft || '')),
        conflictMessage: '这一章的正文已在别处被修改（另一个窗口、恢复版本或导入操作），请刷新项目后再编辑',
        prepare: state => {
          const doc = normalizeRichDoc(body.doc)
          const text = richDocToMarkdown(doc)
          return {
            value: { doc },
            nextState: { draft: text, doc, comments: state.node.comments || [] },
            response: { hash: draftFingerprint(text), docHash: richDocFingerprint(doc), wordCount: countWords(text) },
          }
        },
        save: (id, cid, value) => store.saveChapterContent(id, cid, value),
      })
    },

    /** 只保存一章注释：小请求体，不随正文大小膨胀；注释正文改动不会重写草稿文件。 */
    async putChapterComments(id, cid, body) {
      return saveChapterPart(id, cid, body, {
        currentHash: state => commentFingerprint(Array.isArray(state.node.comments) ? state.node.comments : []),
        conflictMessage: '这一章的注释已在别处被修改（另一个窗口或恢复操作），请刷新项目后再编辑',
        prepare: state => {
          const comments = normalizeComments(Array.isArray(body.comments) ? body.comments : [])
          return {
            value: comments,
            nextState: { draft: state.draft, doc: store.readChapterDoc(id, cid), comments },
            response: { comments, hash: commentFingerprint(comments) },
          }
        },
        save: (id, cid, value) => store.saveChapterComments(id, cid, value),
      })
    },

    async importOutline(id, body) {
      return store.withProject(id, async () => {
        const project = mustWritableProject(id)
        const currentRevision = typeof project.outlineRevision === 'number' ? project.outlineRevision : 0
        if (typeof body.baseRevision === 'number' && body.baseRevision !== currentRevision) {
          const err = new HttpError(409, '提纲已在其他地方被修改，请刷新项目后再导入')
          err.code = 'OUTLINE_CONFLICT'
          err.currentRevision = currentRevision
          throw err
        }
        let markdown = str(body.markdown)
        if (body.fileId) {
          const rec = store.getFiles(id).find(f => f.id === body.fileId)
          if (!rec) throw new HttpError(404, '文件不存在')
          markdown = store.getFileText(id, rec.id) || (rec.text || '')
        }
        const parsed = parseMarkdownHeadings(markdown)
        if (!parsed.length) {
          throw new HttpError(400, '没有找到标题行：Markdown 提纲需要以「# 」开头的标题，Word 需要应用了「标题 1/2/3」样式的段落')
        }
        const existing = body.mode === 'append' ? store.getOutline(id) : []
        if (body.mode !== 'append') {
          // 覆盖导入前先成功留存快照，快照失败即中止（与 importManuscript 同口径，避免误点替换丢掉整份大纲）
          createSnapshot(store, id, { label: '导入大纲前自动备份', reason: 'before-import' })
        }
        const chapters = normalizeOutline([...existing, ...parsed])
        store.saveOutline(id, chapters)
        project.outlineRevision = currentRevision + 1
        store.saveProject(project)
        // imported = 顶层章节数（一级章节），importedTotal = 含子节的全部节点数；客户端 toast 两个数都说清楚
        return { chapters, imported: parsed.length, importedTotal: flattenOutline(parsed).length, wordCount: totalWords(chapters), revision: project.outlineRevision }
      })
    },

    /** 导入完整稿件（Word / Markdown）：保留标题层级、正文、脚注 → 注释；replace 前自动留 before-import 快照。 */
    async importManuscript(id, body) {
      return store.withProject(id, async () => {
        const project = mustWritableProject(id)
        const currentRevision = typeof project.outlineRevision === 'number' ? project.outlineRevision : 0
        if (typeof body.baseRevision === 'number' && body.baseRevision !== currentRevision) {
          const err = new HttpError(409, '提纲已在其他地方被修改，请刷新项目后再导入')
          err.code = 'OUTLINE_CONFLICT'
          err.currentRevision = currentRevision
          throw err
        }
        const parsed = parseManuscriptUpload(body, { docTitle: project.name || '', projectName: project.name || '' })
        const mode = body && body.mode === 'replace' ? 'replace' : 'append'
        if (mode === 'replace') {
          // 覆盖导入前必须先成功留存快照；快照或版本索引损坏时中止，原大纲保持不变
          createSnapshot(store, id, { label: '导入完整稿件前自动备份', reason: 'before-import' })
        }
        const existing = mode === 'append' ? store.getOutline(id) : []
        const built = assembleManuscriptOutline({ existing, parsed, mode })
        store.saveOutline(id, built.chapters)
        project.outlineRevision = currentRevision + 1
        store.saveProject(project)
        return {
          chapters: built.chapters,
          imported: built.imported,
          flattened: built.flattened,
          mode,
          stats: parsed.stats,
          warnings: parsed.warnings || [],
          filename: parsed.filename,
          format: parsed.format,
          wordCount: totalWords(built.chapters),
          revision: project.outlineRevision,
        }
      })
    },

    /**
     * 「✦ 生成核心观点」（设计稿 §5）：**只读，不落盘**。
     * 把本节点汇总范围（自身 + 后代）的笔记聚成 K 条 { claim, noteIds[2–4], reason } 交给客户端预览；
     * 用户确认后由客户端写进 chapter.storyboard（走现有 PUT /outline）。
     * 已经在计划条目 evidence 里的笔记不会再单独成一条观点。
     */
    async chapterInsights(id, cid, body) {
      const project = mustProject(id)
      const chapters = store.getOutline(id)
      const hit = findChapter(chapters, cid)
      if (!hit) throw new HttpError(404, '章节不存在')
      const byId = new Map(store.getNotes(id).map(n => [n.id, n]))
      const scoped = scopeNoteIds(chapters, cid, 'down').map(nid => byId.get(nid)).filter(Boolean)
      if (scoped.length < 2) throw new HttpError(400, '这一节（连同下级）至少要挂 2 条笔记才能生成核心观点')
      const used = new Set()
      for (const c of (hit.node.storyboard || [])) {
        for (const e of (c && c.evidence) || []) if (e && e.kind === 'note') used.add(e.id)
      }
      const { system, prompt } = buildInsightPrompt({ project, chapters, chapterId: cid, notes: scoped, usedNoteIds: used })
      const text = await runAiText({ ctx, project, system, prompt, body, getAppAiPrefs })
      const parsed = parseInsightSuggestion(text, scoped.length)
      const insights = parsed
        .map(p => ({
          claim: p.claim,
          noteIds: p.noteIdx.map(i => scoped[i - 1].id),
          reason: p.reason,
        }))
        // 挂的笔记全都已经在计划条目里了：这条观点没有新意，不重复生成
        .filter(x => x.noteIds.some(nid => !used.has(nid)))
      return {
        chapterId: cid,
        insights,
        notesTotal: scoped.length,
        notesUsed: insights.reduce((sum, x) => sum + x.noteIds.length, 0),
      }
    },

    /* ── AI 检查（本节审稿，只读；不写回任何数据） ── */
    async chapterAudit(id, cid, body) {
      const project = mustProject(id)
      return runChapterAudit({ store, ctx, project, id, cid, body, getAppAiPrefs })
    },

    /* ── ② AI 规划：根据本节及下级材料生成规划稿（只读返回，不落盘） ── */
    async chapterPlan(id, cid, body) {
      const project = mustProject(id)
      return runChapterPlan({ store, ctx, project, id, cid, body, getAppAiPrefs })
    },

    /* ── ② 检查大纲与材料（只读）：确定性空材料检查 + 模型语义检查 ── */
    async outlineAudit(id, body) {
      const project = mustProject(id)
      return runOutlineAudit({ store, ctx, project, id, body, getAppAiPrefs })
    },

    /* ── ④ 全文 AI 审读（只读）：分章局部扫描 + 跨章一致性 + 确定性结构与引用检查 ── */
    async auditManuscript(id, body) {
      const project = mustProject(id)
      return runManuscriptAudit({ store, ctx, project, id, body, getAppAiPrefs })
    },

    /* ── AI generation (SSE) ── */
    async generateChapter(req, res, id, cid, body) {
      const project = mustProject(id)
      const plan = prepareChapterGeneration(store, id, project, cid, body)
      const sse = openSse(req, res)
      sse.send({ type: 'start', chapterId: cid, model: body.model || '', mode: plan.mode, scope: plan.stats || null })
      try {
        const text = await runAiText({
          ctx, project, system: plan.built.system, prompt: plan.built.prompt, body, getAppAiPrefs,
          signal: sse.signal,
          onDelta: delta => sse.send({ type: 'delta', text: delta }),
        })
        const issues = collectIssues([{ ...plan.found.node, draft: text, children: [] }], plan.refs)
        sse.send({ type: 'done', text, wordCount: countWords(text), issues })
      } catch (error) {
        sse.send({ type: 'error', message: error?.message || String(error) })
      }
      sse.close()
    },

    async revise(req, res, id, body) {
      const project = mustProject(id)
      const selection = str(body.selection)
      if (!selection.trim()) throw new HttpError(400, '请先选中要修改的文字')
      // 指示可以留空：留空时按「润色」处理（默认指令见 buildRevisePrompt）
      const instruction = str(body.instruction).trim()
      const builtRevise = buildRevisePrompt({
        chapterTitle: str(body.chapterTitle),
        selection,
        instruction,
        contextBefore: str(body.contextBefore),
        contextAfter: str(body.contextAfter),
        project,
      })
      const wantsStream = body.stream === true || String(req.headers?.accept || '').includes('text/event-stream')
      if (!wantsStream) {
        // 旧客户端：一次性 JSON 响应
        const text = await runAiText({ ctx, project, system: builtRevise.system, prompt: builtRevise.prompt, body, getAppAiPrefs })
        return { text: text.trim() }
      }
      const sse = openSse(req, res)
      sse.send({ type: 'start' })
      try {
        const text = await runAiText({
          ctx, project, system: builtRevise.system, prompt: builtRevise.prompt, body, getAppAiPrefs,
          signal: sse.signal,
          onDelta: delta => sse.send({ type: 'delta', text: delta }),
        })
        sse.send({ type: 'done', text: text.trim() })
      } catch (error) {
        if (sse.signal.aborted) sse.send({ type: 'aborted' })
        else sse.send({ type: 'error', message: error?.message || String(error) })
      }
      sse.close()
    },

  }
}
