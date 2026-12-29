import { createHash } from 'node:crypto'
import { HttpError } from './http.js'
import { streamText } from './llm.js'
import { flattenOutline, numberingOf, countWords, effectiveRequirement } from './outline.js'
import { collectIssues, MARKER_RE, parseMarkerKeys } from './citations.js'
import { applyAiPrefs, buildManuscriptLocalPrompt, buildManuscriptCrossPrompt, parseManuscriptIssues, MANUSCRIPT_CATEGORY_LABELS } from './prompts.js'
import { applyWritingLanguageSystem } from './shared/writing-language.js'

/** 统稿局部扫描缓存键：模型 + AI 偏好后的 system + 实际提示词（正文、规划、要求变化都会换键）。 */
function auditPromptKey(modelKey, system, prompt) {
  return createHash('sha256').update(`${modelKey}\n${system}\n${prompt}`).digest('hex')
}

/** 全文审读：确定性结构/引用检查 + 分章增量模型扫描 + 跨章一致性，返回聚合问题列表。 */
export async function runManuscriptAudit({ store, ctx, project, id, body, getAppAiPrefs }) {
  const chapters = store.getOutline(id)
  const flat = flattenOutline(chapters)
  if (!flat.length) throw new HttpError(400, '还没有章节可以审读')
  const refs = store.getEffectiveRefs(id)
  const poolRefs = refs.filter(r => r && r.status !== 'missing')
  const draftNodes = flat.filter(x => String(x.node.draft || '').trim())
  if (!draftNodes.length) throw new HttpError(400, '还没有正文可以审读：请先在至少一章写一些内容')
  const nums = numberingOf(chapters)
  const deterministic = []
  const usedKeys = new Set()

  // 1) 结构完整性：空章 + 目标字数严重失衡
  for (const { node } of flat) {
    const draft = String(node.draft || '')
    const words = countWords(draft)
    const hasChildren = Array.isArray(node.children) && node.children.length > 0
    if (!hasChildren && !draft.trim()) {
      deterministic.push({
        category: 'structure', categoryLabel: MANUSCRIPT_CATEGORY_LABELS.structure,
        chapterId: node.id, chapterTitle: node.title || '', quote: '', relatedQuote: '', start: null, end: null,
        problem: '这一章还没有正文', suggestion: '完成这一章初稿，或在导出前确认它不需要单独成节', source: 'structure-check',
      })
    }
    const target = Number(node.targetWords) || 0
    if (words > 0 && target > 0 && (words < target * 0.3 || words > target * 2)) {
      deterministic.push({
        category: 'structure', categoryLabel: MANUSCRIPT_CATEGORY_LABELS.structure,
        chapterId: node.id, chapterTitle: node.title || '', quote: '', relatedQuote: '', start: null, end: null,
        problem: `当前正文 ${words} 字，与目标 ${target} 字偏差较大`, suggestion: `检查这一章是否需要补充或压缩，使篇幅接近目标字数`, source: 'structure-check',
      })
    }
    let m
    const re = new RegExp(MARKER_RE.source, 'g')
    while ((m = re.exec(draft))) {
      // 标记里可能带前缀 / 后缀 / 定位符（[[cite:key|prefix|suffix|locator]]），按同一套解析取键
      for (const key of parseMarkerKeys(m[1])) usedKeys.add(key)
    }
  }

  // 2) 引用与文献：未知 / 不在本章范围的引用键 + 未被正文引用的项目文献
  for (const ci of collectIssues(chapters, refs)) {
    const node = flat.find(x => x.node.id === ci.chapterId)?.node
    const draft = String((node && node.draft) || '')
    if (!node) continue
    let quote = ''
    let startIdx = null
    let endIdx = null
    const re = new RegExp(MARKER_RE.source, 'g')
    let m
    while ((m = re.exec(draft))) {
      const keys = parseMarkerKeys(m[1])
      if (keys.includes(ci.key)) { quote = m[0]; startIdx = m.index; endIdx = m.index + m[0].length; break }
    }
    deterministic.push({
      category: 'citation', categoryLabel: MANUSCRIPT_CATEGORY_LABELS.citation,
      chapterId: ci.chapterId, chapterTitle: ci.chapterTitle || node.title || '',
      quote, relatedQuote: '', start: startIdx, end: endIdx, refKey: ci.key,
      problem: ci.reason === 'missing'
        ? `引用了项目文献池中不存在的文献键「${ci.key}」`
        : `引用了不在本章指定文献范围内的「${ci.key}」`,
      suggestion: ci.reason === 'missing'
        ? '核对文献键是否写错，或把该文献同步进项目文献池'
        : '若确实需要引用，请把该文献加入本章「指定文献」；否则改用本章范围内的文献',
      source: 'citation-check',
    })
  }
  let uncited = 0
  for (const r of poolRefs) {
    if (usedKeys.has(r.key)) continue
    if (uncited >= 30) break
    uncited++
    deterministic.push({
      category: 'citation', categoryLabel: MANUSCRIPT_CATEGORY_LABELS.citation,
      chapterId: null, chapterTitle: '', quote: '', relatedQuote: '', start: null, end: null, refKey: r.key,
      problem: `文献「${r.title || r.key}」（${r.key}）列在项目文献池中，但全文正文尚未引用`,
      suggestion: '在相关章节补上引用；若不再使用，可从项目文献中移出',
      source: 'citation-check',
    })
  }

  // 3) 分章局部扫描：按提示词哈希增量缓存，只对改动过的章节调用模型；受预算限制的章节留待下一批
  const MAX_SCAN = 10
  const LOCAL_BUDGET = 60000
  const modelKey = `${String((body && body.provider) || '')}|${String((body && body.model) || '')}`
  const cache = store.getAuditCache(id)
  const nextEntries = { ...cache.entries }
  const scanned = []      // 本次真正调用模型的章节
  const reused = []       // 命中缓存、未再调用模型的章节
  const deferred = []     // 因篇幅 / 次数预算留待下次扫描的章节
  const warnings = []
  const localIssues = []
  let localPromptChars = 0
  let scanChars = 0
  let cacheHits = 0
  for (const x of flat) {
    const draft = String(x.node.draft || '').trim()
    if (!draft) continue
    const len = Math.min(draft.length, 16000)
    const eff = effectiveRequirement(chapters, x.node.id)
    const num = nums.get(x.node.id)
    const built = buildManuscriptLocalPrompt({
      project,
      chapter: x.node,
      number: num ? num.number : '',
      requirement: eff.requirement || '',
      targetWords: x.node.targetWords,
      draft: x.node.draft,
    })
    const system = applyWritingLanguageSystem(applyAiPrefs(built.system, project, getAppAiPrefs()), project)
    const key = auditPromptKey(modelKey, system, built.prompt)
    const cached = nextEntries[x.node.id]
    if (cached && cached.key === key && Array.isArray(cached.issues)) {
      reused.push(x)
      cacheHits++
      localIssues.push(...cached.issues)
      continue
    }
    // 预算只约束本次真正要调用模型的章节；本轮尚未扫描任何章时，单章略超预算也先扫完这一章
    if (scanned.length >= MAX_SCAN || (scanChars + len > LOCAL_BUDGET && scanned.length > 0)) { deferred.push(x); continue }
    scanned.push(x)
    scanChars += len
    localPromptChars += built.prompt.length
    try {
      const raw = await streamText(ctx, {
        provider: body && body.provider,
        model: body && body.model,
        system,
        prompt: built.prompt,
      })
      const freshIssues = parseManuscriptIssues(raw, { chapters, mode: 'local', fixedChapterId: x.node.id, max: 6 })
      localIssues.push(...freshIssues)
      nextEntries[x.node.id] = { key, scannedAt: new Date().toISOString(), issues: freshIssues }
    } catch (e) {
      warnings.push(`第「${x.node.title || '未命名章节'}」局部扫描失败：${e?.message || String(e)}`)
    }
  }
  if (scanChars > 0) {
    try { store.saveAuditCache(id, { schema: 1, entries: nextEntries }) } catch { /* 缓存写入失败不影响本次检查 */ }
  }

  // 4) 跨章一致性检查
  const crossBuilt = buildManuscriptCrossPrompt({ project, chapters, localIssues })
  let crossIssues = []
  try {
    const raw = await streamText(ctx, {
      provider: body && body.provider,
      model: body && body.model,
      system: applyWritingLanguageSystem(applyAiPrefs(crossBuilt.system, project, getAppAiPrefs()), project),
      prompt: crossBuilt.prompt,
    })
    crossIssues = parseManuscriptIssues(raw, { chapters, mode: 'cross', max: 10 })
  } catch (e) {
    warnings.push(`跨章一致性检查失败：${e?.message || String(e)}`)
  }

  const seen = new Set()
  const issues = [...deterministic, ...localIssues, ...crossIssues].filter(i => {
    const k = `${i.category}|${i.chapterId || ''}|${i.relatedChapterId || ''}|${i.quote || ''}|${i.problem || ''}`
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
  const countsByCategory = {}
  for (const k of Object.keys(MANUSCRIPT_CATEGORY_LABELS)) countsByCategory[k] = 0
  for (const i of issues) countsByCategory[i.category] = (countsByCategory[i.category] || 0) + 1
  const covered = [...scanned, ...reused]
  const scannedIds = new Set(covered.map(x => x.node.id))
  const deferredIds = deferred.map(x => x.node.id)
  const totalWords = flat.reduce((s, x) => s + countWords(x.node.draft), 0)
  return {
    projectId: id,
    checkedAt: new Date().toISOString(),
    model: String((body && body.model) || ''),
    issues,
    countsByCategory,
    warnings,
    coverage: {
      totalChapters: flat.length,
      scannedChapters: covered.length,
      freshChapters: scanned.length,
      cachedChapters: reused.length,
      reusedChapters: reused.length,
      deferredChapters: deferred.length,
      deferredChapterIds: deferredIds,
      deferredWords: deferred.reduce((s, x) => s + countWords(x.node.draft), 0),
      hasMore: deferred.length > 0,
      skippedChapters: deferred.length,
      scannedChapterIds: [...scannedIds],
      skippedChapterIds: deferredIds,
      totalWords,
      scannedWords: covered.reduce((s, x) => s + countWords(x.node.draft), 0),
    },
    cache: {
      hits: cacheHits,
      misses: scanned.length,
      deferred: deferred.length,
      hasMore: deferred.length > 0,
    },
    context: {
      promptChars: crossBuilt.prompt.length + localPromptChars,
      localPromptChars,
      crossPromptChars: crossBuilt.prompt.length,
    },
  }
  }
