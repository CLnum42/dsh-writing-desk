import { HttpError } from '../http.js'
import { normalizeStyleProfile, resolveStyleProfile, extractStyleProfileHeuristics, STYLE_PROFILE_FIELDS } from '../shared/style-profiles.js'
import { runAcademicChecks } from '../shared/academic-checks.js'
import { streamText } from '../llm.js'

const EXTRACT_SYSTEM = `你是学术写作规范整理助手。用户会粘贴期刊 / 学校 / 出版社 / 基金申报的作者指南或排版要求。
请只输出一个 JSON 对象（不要 Markdown 代码块、不要解释），只包含能从原文确定的字段，不确定的字段不要输出。
可用字段（点号表示嵌套路径）：${STYLE_PROFILE_FIELDS.join('、')}。
抽取值要求：citation.style ∈ gb7714|apa|chicago|mla；citation.inText ∈ numeric|author-date|notes；notes.style ∈ footnote|endnote|none；notes.numbering ∈ continuous|chapter；layout.page ∈ A4|Letter；structure.sections.recommended 是字符串数组；submission.requiredChecklist 是字符串数组。`

function parseJsonObject(text) {
  const raw = String(text || '')
  const fence = raw.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const body = fence ? fence[1] : raw
  const start = body.indexOf('{')
  const end = body.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try {
    const obj = JSON.parse(body.slice(start, end + 1))
    return obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : null
  } catch { return null }
}

/** 把点号路径对象（{"citation.style":"apa"}）展开成嵌套对象，便于 merge 进 Profile。 */
function expandDotted(obj, base) {
  const out = JSON.parse(JSON.stringify(base || {}))
  // 路径来自模型输出：拒绝原型键，避免 "__proto__.x" 之类的路径写到 Object.prototype
  const safeSeg = s => !!s && s !== '__proto__' && s !== 'constructor' && s !== 'prototype'
  const assign = (path, value) => {
    const keys = String(path).split('.')
    if (!keys.length || keys.some(k => !safeSeg(k))) return
    let cur = out
    for (let i = 0; i < keys.length - 1; i++) {
      if (!Object.prototype.hasOwnProperty.call(cur, keys[i]) || !cur[keys[i]] || typeof cur[keys[i]] !== 'object' || Array.isArray(cur[keys[i]])) cur[keys[i]] = {}
      cur = cur[keys[i]]
    }
    cur[keys[keys.length - 1]] = value
  }
  for (const [k, v] of Object.entries(obj || {})) {
    if (v === null || v === undefined) continue
    if (k.includes('.')) assign(k, v)
    else if (STYLE_PROFILE_FIELDS.some(f => f.startsWith(k + '.')) && v && typeof v === 'object' && !Array.isArray(v)) {
      for (const [sub, sv] of Object.entries(v)) assign(k + '.' + sub, sv)
    } else assign(k, v)
  }
  return out
}

export function createAcademicHandlers(shared) {
  const { ctx, store, mustProject } = shared
  return {
    /** #11 学术写作检查：给定项目 / 大纲 / 笔记 / 文献与当前（或指定）规范档案，输出分组问题。只读。 */
    async checkAcademic(id, body) {
      const project = mustProject(id)
      const chapters = store.getOutline(id)
      const refs = store.getEffectiveRefs(id)
      const profile = normalizeStyleProfile((body && body.styleProfile) || resolveStyleProfile(project))
      const checks = runAcademicChecks({ project, chapters, notes: store.getNotes(id), refs, profile })
      return { ...checks, profile }
    },

    /** #11 粘贴作者指南 → 提取 Profile 字段。有模型时先让模型抽取 JSON；失败 / 无模型时退回确定性规则提取。 */
    async extractStyleProfile(id, body) {
      const project = mustProject(id)
      const b = body && typeof body === 'object' ? body : {}
      const text = String(b.text || '').slice(0, 20000)
      if (!text.trim()) throw new HttpError(400, '请先粘贴作者指南 / 排版要求文本')
      const base = normalizeStyleProfile(b.baseProfile && typeof b.baseProfile === 'object' ? b.baseProfile : resolveStyleProfile(project))
      const heuristic = extractStyleProfileHeuristics(text, base)
      const provider = String(b.provider || '')
      const model = String(b.model || '')
      let method = 'rules'
      let note = '未提供模型，使用本地规则提取；请逐项核对后保存。'
      let profile = heuristic.profile
      const found = new Set(heuristic.found)
      if (provider && model) {
        try {
          const raw = await streamText(ctx, {
            provider, model,
            system: EXTRACT_SYSTEM,
            prompt: `作者指南原文：\n${text}\n\n请输出 JSON。`,
          })
          const obj = parseJsonObject(raw)
          if (obj) {
            const merged = expandDotted(obj, profile)
            profile = normalizeStyleProfile(merged)
            method = 'ai'
            note = '已由模型提取字段并与本地规则合并；请逐项核对后保存。'
            for (const k of Object.keys(obj)) found.add(k)
          } else {
            note = '模型输出不是有效 JSON，已改用本地规则提取；请逐项核对。'
          }
        } catch (e) {
          note = `模型提取失败（${e && e.message ? e.message : '未知错误'}），已改用本地规则提取；请逐项核对。`
        }
      }
      return { profile, found: [...found], method, note }
    },
  }
}
