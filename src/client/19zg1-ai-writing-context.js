/* ───────────────────────── 19zg1：写作上下文（自动带入，不算「来源」） ─────────────────────────
 * 来源只保存作者勾选的研究笔记；当前对象对应的章节正文 / 规划由这里按需派生：
 *   - 章节 / 选区对象 → 本章正文 + 本章规划（有规划时）
 *   - 全稿对象 → 全书各章正文 + 规划
 *   - 笔记 / 项目对象 → 无写作上下文
 * 写作上下文不写入会话 scope、不计入「N 个来源」，只在发送时并入检索范围。 */

function assistantWritingContextHasPlan(node) {
  if (!node || typeof node !== 'object') return false
  const raw = typeof node.plan === 'string' ? node.plan.trim() : ''
  return !!raw || !!(node.planDoc && node.planDoc.type === 'doc')
}

/** 当前写作对象对应的写作上下文条目（kind 仅 chapter / plan）。 */
function assistantWritingContextItems(object) {
  const ob = object && typeof object === 'object' ? object : null
  const out = []
  const seen = new Set()
  const add = (kind, id) => {
    const sid = String(id || '')
    if (!sid || out.length >= ASSISTANT_SCOPE_LIMIT) return
    const key = kind + '|' + sid
    if (seen.has(key)) return
    seen.add(key)
    out.push({ kind, id: sid, role: 'search' })
  }
  const addChapter = id => {
    const sid = String(id || '')
    if (!sid) return
    add('chapter', sid)
    const hit = typeof findChapter === 'function' ? findChapter(S.data.outline || [], sid) : null
    const node = hit && hit.node
    if (node && assistantWritingContextHasPlan(node)) add('plan', sid)
  }
  if (!ob) return out
  if (ob.kind === 'chapter' || ob.kind === 'subtree' || ob.kind === 'selection') addChapter(ob.targetId)
  else if (ob.kind === 'chapters' && Array.isArray(ob.targetIds)) for (const id of ob.targetIds) addChapter(id)
  else if (ob.kind === 'full' && typeof flattenOutline === 'function') {
    for (const row of flattenOutline(S.data.outline || [])) {
      const node = row && row.node ? row.node : row
      if (node && node.id) addChapter(node.id)
    }
  }
  return out
}

/** 顶部写作上下文控件的短标签；非写作对象返回空串。 */
function assistantWritingContextLabel(object) {
  const ob = object && typeof object === 'object' ? object : null
  if (!ob) return ''
  if (ob.kind === 'full') return tr('nav.stepBody')
  if (ob.kind === 'chapter' || ob.kind === 'subtree' || ob.kind === 'selection') {
    const hit = typeof findChapter === 'function' ? findChapter(S.data.outline || [], String(ob.targetId || '')) : null
    return hit && hit.node ? (String(hit.node.title || '').trim() || tr('outline.untitledChapter')).slice(0, 40) : ''
  }
  if (ob.kind === 'chapters') return tr('aiScope.text3', { n: ((ob.targetIds || []).length) })
  return ''
}