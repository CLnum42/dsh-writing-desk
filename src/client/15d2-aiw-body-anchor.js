/* ───────────── AI 写作：正文选区淡高亮与写回后滚动定位 ───────────── */
function aiwRichChapterHandleOf(chapterId) {
  try {
    const e = S.transient.richChapterEditors && S.transient.richChapterEditors.get(chapterId)
    return e && e.handle ? e.handle : null
  } catch { return null }
}

function aiwClearBodyHighlight() {
  const cur = S.transient.aiwBodyHighlight
  S.transient.aiwBodyHighlight = null
  if (!cur) return
  try { clearRichEditorAiwHighlight(aiwRichChapterHandleOf(cur.chapterId)) } catch { /* ignore */ }
}

function aiwPaintBodyHighlight(highlight) {
  aiwClearBodyHighlight()
  if (!highlight || !highlight.chapterId) return
  const handle = aiwRichChapterHandleOf(highlight.chapterId)
  if (!handle) return
  if (setRichEditorAiwHighlight(handle, highlight.from, highlight.to)) S.transient.aiwBodyHighlight = { chapterId: highlight.chapterId, from: highlight.from, to: highlight.to }
}

function aiwScrollAfterApplied(target, result) {
  const rep = result && result.replacement
  if (!rep || !target || target.kind !== 'selection' || target.sourceKind !== 'chapter') return
  const cid = target.targetId
  const run = () => {
    try {
      const hit = typeof findChapter === 'function' ? findChapter(S.data.outline || [], cid) : null
      const md = hit && hit.node ? String(hit.node.draft || '') : ''
      if (!md) return false
      const plain = richDocToPlainText(markdownToRichDoc(md.slice(0, Math.max(0, Number(rep.start) || 0))))
      let prefix = 0
      for (const ch of plain) if (ch && !/\s/.test(ch)) prefix++
      const handle = aiwRichChapterHandleOf(cid)
      return !!(handle && scrollRichEditorVisibleOffset(handle, prefix))
    } catch { return false }
  }
  if (run()) return
  ;[40, 120, 260].forEach(ms => setTimeout(() => { try { run() } catch { /* ignore */ } }, ms))
}
