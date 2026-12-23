import { sha256, figureCanonical, tableCanonical } from './export-meta.js'
import { flattenOutline } from './outline.js'
import { createAcademicContext, transformAcademicMarkdown } from './academic.js'

function matchFigureCaption(line) {
  const t = String(line || '').trim()
  let m = /^\*\*图\s*(\d+)\*\*(?:　\s*(.*)|\s*)$/.exec(t)
  if (m) return { seq: Number(m[1]), caption: stripOuterEmphasis(m[2] || '') }
  m = /^图\s*(\d+)(?:　\s*(.*)|\s*)$/.exec(t)
  if (m) return { seq: Number(m[1]), caption: stripOuterEmphasis(m[2] || '') }
  return null
}

function matchTableCaption(line) {
  const t = String(line || '').trim()
  let m = /^\*\*表\s*(\d+)\*\*(?:　\s*(.*)|\s*)$/.exec(t)
  if (m) return { seq: Number(m[1]), caption: stripOuterEmphasis(m[2] || '') }
  m = /^表\s*(\d+)(?:　\s*(.*)|\s*)$/.exec(t)
  if (m) return { seq: Number(m[1]), caption: stripOuterEmphasis(m[2] || '') }
  return null
}

function stripOuterEmphasis(s) {
  return String(s || '').replace(/^\*\*(.*)\*\*$/, '$1').trim()
}

/**
 * 把导入正文还原成写作台内部的 Markdown：
 * - 图片 / 图题 → 规范 [[figure:...]]（按导出清单匹配原图 id；清单里没有的生成新图题并告警）
 * - 表题 → 规范 [[tablecap:...]]
 * - <sup>N</sup> / [^N] → 当前章节的注释锚点 [^marker]（导出时是全局编号）
 * - 去掉残留的 wd 注释
 * @returns {{ text: string, localNoteBodies: Map<number,string> }}
 */
export function canonicalizeImportedBody(raw, { chapterId, snapshot, chapterTitle, translateNote, warnings, noteDefs, tableSeqOffset = 0 }) {
  const h = (text) => sha256(text).slice(0, 8)
  const lines = String(raw || '').replace(/\r\n?/g, '\n').split('\n')
  const out = []
  let imageSeq = 0
  let lastTableId = ''
  let prevWasTable = false
  const localNoteBodies = new Map()
  const warn = (msg) => { if (warnings) warnings.push(msg) }
  const chapterLabel = chapterTitle ? `章节「${chapterTitle}」` : '导入文件'
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i]
    const trimmed = line.trim()
    if (!trimmed) { out.push(''); continue }
    if (/^<!--\s*wd-.*-->\s*$/.test(trimmed)) continue
    if (/^@@WD_IMAGE@@$/.test(trimmed)) {
      let j = i + 1
      while (j < lines.length && !lines[j].trim()) j++
      const cap = j < lines.length ? matchFigureCaption(lines[j]) : null
      if (cap) {
        const c = figureCanonical(chapterId, snapshot, cap.seq, cap.caption, '')
        if (!c.matched) {
          imageSeq = Math.max(imageSeq, cap.seq)
          warn(`${chapterLabel}中的图 ${cap.seq} 在导出清单中不存在，已按新图题导入（不会关联原图文件）`)
        }
        out.push(c.marker)
        i = j
        continue
      }
      warn(`${chapterLabel}中有一张图片缺少规范图题，已忽略该图片`)
      continue
    }
    const imgM = /^!\[([^\]]*)\]\(([^)]*)\)\s*$/.exec(trimmed)
    if (imgM) {
      const alt = imgM[1] || ''
      const am = /^图\s*(\d+)(?:　(.*)|\s+(.*))?$/.exec(alt.trim())
      const seq = am ? Number(am[1]) : null
      const capText = am ? (am[2] || am[3] || '') : alt
      const c = figureCanonical(chapterId, snapshot, seq || (imageSeq = imageSeq + 1), capText, '')
      if (!c.matched) warn(`${chapterLabel}中的图 ${c.seq} 在导出清单中不存在，已按新图题导入（不会关联原图文件）`)
      out.push(c.marker)
      continue
    }
    const fcap = matchFigureCaption(trimmed)
    if (fcap) {
      const c = figureCanonical(chapterId, snapshot, fcap.seq, fcap.caption, '')
      if (!c.matched) warn(`${chapterLabel}中的图 ${fcap.seq} 在导出清单中不存在，已按新图题导入（不会关联原图文件）`)
      out.push(c.marker)
      continue
    }
    const tcap = matchTableCaption(trimmed)
    if (tcap) {
      const localSeq = tcap.seq - Math.max(0, Number(tableSeqOffset) || 0)
      const c = tableCanonical(chapterId, snapshot, localSeq, tcap.caption)
      if (!c.matched) warn(`${chapterLabel}中的表 ${tcap.seq} 在导出清单中不存在，已按新表题导入`)
      const idM = /^\[\[tablecap:([^|\]]+)\|/.exec(c.marker)
      lastTableId = idM ? idM[1] : ''
      prevWasTable = false
      out.push(c.marker)
      continue
    }
    // 紧跟在表格后的「注：…」段落还原为结构化表注，回导比对与后续编辑才能识别
    const tnM = /^注[：:]\s*(.+)$/.exec(trimmed)
    if (tnM && prevWasTable && lastTableId) {
      const note = String(tnM[1] || '').replace(/\s+/g, ' ').replace(/[|\]\n]/g, ' ').trim()
      if (note) out.push(`[[tablenote:${lastTableId}|${note}]]`)
      prevWasTable = false
      continue
    }
    if (/^\s*\|.*\|\s*$/.test(trimmed)) prevWasTable = true
    else prevWasTable = false
    line = line.replace(/<sup>\s*(\d+)\s*<\/sup>/g, (_, d) => `[^${Number(d)}]`)
    const translated = String(line).replace(/\[\^(\d+)\]/g, (all, d) => {
      const gid = Number(d)
      const t = translateNote ? translateNote(gid) : null
      if (!t) return all
      if (t.isNew) localNoteBodies.set(t.marker, (noteDefs && noteDefs.get(gid)) || '')
      else if (t.sameChapter && noteDefs && noteDefs.has(gid)) localNoteBodies.set(t.marker, noteDefs.get(gid))
      return `[^${t.marker}]`
    })
    out.push(translated)
  }
  // 压缩连续空行
  const cleaned = []
  for (const l of out) {
    if (!l.trim() && cleaned.length && !cleaned[cleaned.length - 1].trim()) continue
    cleaned.push(l)
  }
  return { text: cleaned.join('\n').trim(), localNoteBodies }
}

/* ───────────────────────── 基线规范化与合并 ───────────────────────── */

function noteMarkerFor(noteByGlobal) {
  return (_style, id) => {
    const n = noteByGlobal.get(Number(id))
    return `[^${n ? n.marker : Number(id)}]`
  }
}

/**
 * 以「当前项目章节 + 引用格式化结果」生成与回导正文同一规范的 Markdown。
 * 用来与导入正文逐块对比。所有章节共用一个 comment 编号上下文，保证 noteByGlobal 一致。
 */
export function buildCanonicalBaseline({ chapters, formatted, noteStyle, snapshots }) {
  const fmtMap = formatted && typeof formatted.get === 'function' ? formatted : (formatted && formatted.formatted) || new Map()
  const ctx = createAcademicContext(chapters, { formatted: fmtMap })
  const ns = noteStyle === 'endnote' ? 'endnote' : 'footnote'
  // 第一遍先产生注释映射（顺序与导出时一致：全书章节顺序）
  for (const { node } of flattenOutline(chapters || [])) {
    const raw = String(fmtMap.get(node.id) ?? node.draft ?? '')
    transformAcademicMarkdown(raw, node, ctx, { noteStyle: ns })
  }
  const noteByGlobal = new Map()
  for (const n of ctx.notes) noteByGlobal.set(Number(n.id), { id: Number(n.id), marker: Number(n.marker), chapterId: n.chapterId, kind: n.kind })
  const baseline = new Map()
  for (const { node } of flattenOutline(chapters || [])) {
    const raw = String(fmtMap.get(node.id) ?? node.draft ?? '')
    const snap = snapshots.get(node.id) || { figures: [], tables: [] }
    const ctx2 = createAcademicContext(chapters, { formatted: fmtMap })
    const figMap = new Map((snap.figures || []).map(f => [Number(f.seq), f]))
    const tblMap = new Map((snap.tables || []).map(t => [Number(t.seq), t]))
    const tblById = new Map((snap.tables || []).map(t => [String(t.id), t]))
    const { text } = transformAcademicMarkdown(raw, node, ctx2, {
      noteStyle: ns,
      markerFor: noteMarkerFor(noteByGlobal),
      figureMarker: (seq, caption) => {
        const f = figMap.get(Number(seq))
        if (f) return figureCanonical(node.id, snap, seq, f.caption, f.fileId).marker
        return figureCanonical(node.id, snap, seq, caption, '').marker
      },
      tablecapMarker: (seq, caption, id) => {
        const t = tblById.get(String(id)) || tblMap.get(Number(seq))
        if (t) return tableCanonical(node.id, snap, Number(t.seq), t.caption).marker
        return tableCanonical(node.id, snap, seq, caption).marker
      },
      // 表注在基线里保持规范标记，与回导后的规范文本同构（正常导出仍是「注：…」段落）
      tablenoteMarker: (id, note) => `[[tablenote:${id}|${note}]]`,
    })
    baseline.set(node.id, text.trim())
  }
  return { baseline, noteByGlobal, notes: ctx.notes }
}

