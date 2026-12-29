/* ───────────────────────── 学术写作检查引擎（#11）─────────────────────────
 * 纯函数：输入项目 / 大纲 / 笔记 / 文献 / Style Profile，输出分组问题。
 * 规则写死，参数外置；每条问题带 ruleId / severity / group / 定位，支持忽略规则与忽略词。
 * 不调用 AI，不把 AI 输出当作裁判。 */
import { splitPipeTableRow } from './table-row.js'

const AC_SEVERITY_LABEL = { block: '阻塞', warn: '提醒', info: '提示' }
const AC_GROUP_LABEL = { structure: '结构与篇幅', citations: '引文与参考文献', format: '格式与规范', language: '文字与用词', submission: '投稿清单' }
const AC_GROUP_ORDER = ['structure', 'citations', 'format', 'language', 'submission']

function acFlatten(nodes, depth = 0, out = [], path = []) {
  for (const n of Array.isArray(nodes) ? nodes : []) {
    const p = path.concat(String(n.title || '未命名章节'))
    out.push({ node: n, depth, path: p.join(' › ') })
    if (Array.isArray(n.children) && n.children.length) acFlatten(n.children, depth + 1, out, p)
  }
  return out
}
function acCountChars(text) {
  return String(text || '').replace(/\s+/g, '').length
}
function acCountWords(text) {
  const s = String(text || '')
  const cjk = (s.match(/[\u3400-\u9fff\uf900-\ufaff]/g) || []).length
  const latin = (s.replace(/[\u3400-\u9fff\uf900-\ufaff]/g, ' ').match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g) || []).length
  return cjk + latin
}
function acCountForGenre(text, genre) {
  return String(genre || '').includes('-en') ? acCountWords(text) : acCountChars(text)
}
function acKwList(raw) {
  return String(raw || '').split(/[;；,，、\n]+/).map(s => s.trim()).filter(Boolean)
}
function acParagraphAt(draft, index) {
  const paras = String(draft || '').split(/\n{2,}|\n/).filter(s => s.trim())
  let pos = 0
  for (let i = 0; i < paras.length; i++) {
    const len = paras[i].length + 1
    if (index < pos + len) return i + 1
    pos += len
  }
  return paras.length || 1
}
function acCiteKeys(raw) {
  return String(raw || '').split('|')[0].split(/[,，;；\s]+/).map(s => s.trim()).filter(Boolean)
}
function acRefHasCreator(r) { return Array.isArray(r && r.creators) && r.creators.some(c => c && (c.lastName || c.name || c.firstName)) }
function acRefDisplayName(r) {
  if (!r) return ''
  const c = Array.isArray(r.creators) ? r.creators.find(x => x && (x.lastName || x.name || x.firstName)) : null
  let author = ''
  if (c) {
    const first = String(c.firstName || '').trim()
    let last = String(c.lastName || c.name || c.firstName || '').trim()
    if (last && !first && /\s/.test(last)) { const parts = last.split(/\s+/).filter(Boolean); if (parts.length >= 2) last = parts[parts.length - 1] }
    author = last
  } else if (r.author) author = String(r.author).trim()
  const year = String(r.date || r.year || '').trim().match(/\d{4}/)?.[0] || ''
  const title = String(r.title || '').trim().slice(0, 60)
  const who = author ? (year ? `${author} (${year})` : author) : ''
  if (who && title) return `${who}. ${title}`
  return who || title || String(r.key || '')
}
function acRefHasSource(r) {
  if (!r) return false
  if (Array.isArray(r.creators) === false && r.author) return true
  return !!(String(r.publication || r.container || r.bookTitle || r.publisher || r.journal || r.proceedings || '').trim() || r.itemType === 'book')
}

function acIsPipeRow(line) {
  const t = String(line || '').trim()
  return t.length > 1 && t.startsWith('|') && t.endsWith('|')
}
function acIsDelimRow(line) {
  const t = String(line || '').trim()
  if (!t.includes('-') || !t.includes('|')) return false
  const cells = splitPipeTableRow(t)
  return cells.length > 1 && cells.every(c => /^:?-{1,}:?$/.test(c.trim()))
}
/** 扫描一章草稿里的 Markdown 表格（含表题 / 表注是否成对出现），供表格规范检查与摘要统计。 */
function acScanTables(draft) {
  const lines = String(draft || '').replace(/\r\n?/g, '\n').split('\n')
  const tables = []
  for (let i = 0; i < lines.length; i++) {
    if (!acIsPipeRow(lines[i])) continue
    if (i + 1 >= lines.length || !acIsDelimRow(lines[i + 1])) continue
    const header = splitPipeTableRow(lines[i])
    let j = i - 1
    while (j >= 0 && !String(lines[j]).trim()) j--
    const capM = j >= 0 ? /^\s*\[\[tablecap:[^|\]\n]+\|(.*?)\]\]\s*$/.exec(lines[j]) : null
    const capText = capM ? String(capM[1] || '').trim() : ''
    const hasCapMarker = !!capM
    const rows = []
    let k = i + 2
    for (; k < lines.length; k++) {
      const l = lines[k]
      if (!String(l).trim() || !acIsPipeRow(l)) break
      rows.push(splitPipeTableRow(l))
    }
    let h = k
    while (h < lines.length && !String(lines[h]).trim()) h++
    const hasNote = h < lines.length && /^\s*\[\[tablenote:[^|\]\n]+\|.*?\]\]\s*$/.test(lines[h])
    tables.push({ line: i + 1, header, rows, hasCaption: !!capText, hasCapMarker, hasNote })
    i = k - 1
  }
  return tables
}

/** 规范化并运行检查（不依赖 DOM / Node）。 */
/** AI 论证结构诊断提示词（模型输入，固定中文模板，不随界面语言改写）。 */
export function buildStructureDiagnosisPrompt(title) {
  return `请只读诊断「${title}」的论证结构：论点是否清楚、论据是否充分、有没有未回应的反例或竞争解释、章节之间是否递进。只给分析与定位建议，不要改写正文。`
}

export function runAcademicChecks(input = {}) {
  const project = input.project && typeof input.project === 'object' ? input.project : {}
  const chapters = Array.isArray(input.chapters) ? input.chapters : []
  const refs = Array.isArray(input.refs) ? input.refs : []
  const notes = Array.isArray(input.notes) ? input.notes : []
  const lint = input.lint && typeof input.lint === 'object' ? input.lint : null
  const profile = typeof normalizeStyleProfile === 'function'
    ? normalizeStyleProfile(input.profile || (typeof resolveStyleProfile === 'function' ? resolveStyleProfile(project) : {}))
    : (input.profile || {})
  const p = profile || {}
  const meta = project.meta && typeof project.meta === 'object' ? project.meta : {}
  const genre = String(p.genre || '')
  const skeleton = p.structure || {}
  const issues = []
  let seq = 0
  const push = (group, severity, ruleId, title, detail, extra = {}) => {
    const disabled = Array.isArray(p.checks && p.checks.disabled) && p.checks.disabled.includes(ruleId)
    if (disabled) return
    const ignoreWords = Array.isArray(p.checks && p.checks.ignoreWords) ? p.checks.ignoreWords : []
    const hay = `${title} ${detail || ''}`
    if (ignoreWords.some(w => w && hay.includes(w))) return
    issues.push({
      id: `ac${++seq}`, group, severity, ruleId, title, detail: String(detail || ''),
      location: extra.location || '', chapterId: extra.chapterId || '', chapterTitle: extra.chapterTitle || '',
      action: extra.action || 'locate',
      sectionKey: extra.sectionKey || '',
    })
  }
  const flat = acFlatten(chapters)
  const allDrafts = flat.map(x => String(x.node.draft || '')).join('\n')

  /* ── 结构与篇幅 ── */
  const abstractCfg = skeleton.abstract || {}
  const abstractText = String(meta.abstract || '').trim()
  if (abstractCfg.required && !abstractText) {
    push('structure', 'block', 'structure.abstract.missing', `缺少${abstractCfg.label || '摘要'}`, '在「项目设置 → 项目信息」填写摘要；或按目标期刊 / 学校规范调整要求。', { action: 'project-settings' })
  } else if (abstractText && abstractCfg.chars) {
    const n = acCountForGenre(abstractText, genre)
    const unit = genre.includes('-en') ? '词' : '字'
    if (abstractCfg.chars.min > 0 && n < abstractCfg.chars.min) {
      push('structure', 'warn', 'structure.abstract.short', `${abstractCfg.label || '摘要'}偏短（${n} ${unit}）`, `规范建议 ${abstractCfg.chars.min}–${abstractCfg.chars.max} ${unit}，请补充研究问题、方法与结论。`, { action: 'project-settings' })
    }
    if (abstractCfg.chars.max > 0 && n > abstractCfg.chars.max) {
      push('structure', 'warn', 'structure.abstract.long', `${abstractCfg.label || '摘要'}超限（${n} ${unit}）`, `规范上限 ${abstractCfg.chars.max} ${unit}，请压缩背景铺垫，保留问题、方法、结果与结论。`, { action: 'project-settings' })
    }
  }
  const kwCfg = skeleton.keywords || {}
  const kws = acKwList(meta.keywords)
  if (kwCfg.required && !kws.length) {
    push('structure', 'block', 'structure.keywords.missing', '缺少关键词', `规范要求 ${kwCfg.min || 3}–${kwCfg.max || 5} 个关键词。`, { action: 'project-settings' })
  } else if (kws.length) {
    if (kwCfg.min && kws.length < kwCfg.min) push('structure', 'warn', 'structure.keywords.few', `关键词偏少（${kws.length} 个）`, `规范建议 ${kwCfg.min}–${kwCfg.max} 个。`, { action: 'project-settings' })
    if (kwCfg.max && kws.length > kwCfg.max) push('structure', 'warn', 'structure.keywords.many', `关键词偏多（${kws.length} 个）`, `规范上限 ${kwCfg.max} 个。`, { action: 'project-settings' })
  }
  if (skeleton.sections && skeleton.sections.requireEmptyCheck) {
    for (const x of flat) {
      const hasChild = Array.isArray(x.node.children) && x.node.children.length > 0
      const draft = String(x.node.draft || '').trim()
      if (hasChild) continue
      if (!draft) {
        push('structure', 'warn', 'structure.chapter.empty', `空白章节：${x.node.title || '未命名章节'}`, '这一节还没有正文；若尚未动笔可忽略，定稿前请补齐。', {
          chapterId: x.node.id, chapterTitle: x.node.title || '', location: x.path || (x.node.title || ''),
        })
      }
    }
    const recommended = Array.isArray(skeleton.sections.recommended) ? skeleton.sections.recommended : []
    if (recommended.length && flat.length) {
      const titlesAll = flat.map(x => String(x.node.title || '')).join(' ').toLowerCase()
      const missing = recommended.filter(name => !titlesAll.includes(String(name).toLowerCase()))
      if (missing.length) {
        push('structure', 'info', 'structure.sections.recommended', `建议章节结构可能缺少 ${missing.length} 项`, `当前提纲未出现：${missing.join('、')}。若体裁需要可补入；此提示仅供参考。`)
      }
    }
  }
  const totalWords = flat.reduce((sum, x) => sum + acCountWords(x.node.draft || ''), 0)
  const targetWords = Number(meta.projectTargetWords) || 0
  if (targetWords > 0) {
    const diff = (totalWords - targetWords) / targetWords
    if (Math.abs(diff) > 0.10) {
      push('structure', diff > 0.25 || diff < -0.25 ? 'warn' : 'info', 'structure.words.target', `全稿字数${diff > 0 ? '超出' : '低于'}目标 ${Math.round(Math.abs(diff) * 100)}%`, `当前约 ${totalWords} 字 / 目标 ${targetWords} 字（允许 ±10%）。`, { action: 'locate' })
    }
  }
  const wr = skeleton.wordRange && typeof skeleton.wordRange === 'object' ? skeleton.wordRange : null
  if (wr && (wr.min > 0 || wr.max > 0)) {
    const n = acCountForGenre(allDrafts, genre)
    const unit = genre.includes('-en') ? '词' : '字'
    if (wr.min > 0 && n < wr.min) {
      push('structure', 'warn', 'structure.words.range', `全稿篇幅低于规范下限（${n} ${unit}）`, `规范要求 ${wr.min}${wr.max > 0 ? '–' + wr.max : ' 以上'} ${unit}；当前 ${n} ${unit}。`, { action: 'locate' })
    } else if (wr.max > 0 && n > wr.max) {
      push('structure', 'warn', 'structure.words.range', `全稿篇幅超过规范上限（${n} ${unit}）`, `规范要求 ${wr.min > 0 ? wr.min + '–' : ''}${wr.max} ${unit}；当前 ${n} ${unit}，请压缩或确认超限是否允许。`, { action: 'locate' })
    }
  }
  if (p.submission && p.submission.anonymize) {
    const name = String(meta.author || '').trim()
    const aff = String(meta.affiliation || '').trim()
    if (name || aff) {
      push('submission', 'warn', 'submission.anonymize.meta', '匿名评审：项目信息中包含作者 / 单位', '当前格式要求匿名。导出前请确认 title page 与正文已分离；如需匿名版，可在导出格式里开启匿名导出。', { action: 'style-profile' })
    }
    const hits = []
    if (name && name.length >= 2 && allDrafts.includes(name)) hits.push(`作者姓名「${name}」`)
    if (aff && aff.length >= 3 && allDrafts.includes(aff)) hits.push(`单位「${aff}」`)
    const ack = allDrafts.match(/致\s*谢[\s\S]{0,80}/)
    if (ack) hits.push('致谢段落')
    if (hits.length) {
      push('submission', 'block', 'submission.anonymize.draft', '匿名评审：正文可能出现身份信息', `检测到：${hits.join('、')}。投稿前请删除或移到独立 title page。`, { action: 'locate' })
    }
  }

  /* ── 引文与参考文献 ── */
  const refByKey = new Map()
  const dupKeys = new Set()
  for (const r of refs) {
    if (!r || !r.key) continue
    if (refByKey.has(r.key)) dupKeys.add(r.key)
    else refByKey.set(r.key, r)
  }
  for (const key of dupKeys) push('citations', 'warn', 'citation.ref.duplicate', `重复文献条目：${key}`, '同一文献键在文献池中出现多次，请合并或删除重复条目。', { action: 'refs' })
  const cited = new Map()
  for (const x of flat) {
    const draft = String(x.node.draft || '')
    const re = /\[\[cite:([^\]]+)\]\]/g
    let m
    while ((m = re.exec(draft))) {
      for (const key of acCiteKeys(m[1])) {
        if (!cited.has(key)) cited.set(key, { chapterId: x.node.id, chapterTitle: x.node.title || '', path: x.path, para: acParagraphAt(draft, m.index) })
      }
    }
  }
  for (const [key, where] of cited) {
    if (!refByKey.has(key)) {
      push('citations', 'block', 'citation.ref.missing', `正文引用了不存在的文献：${key}`, `在「${where.chapterTitle || '章节'}」第 ${where.para} 段发现该引用键，但文献池中没有对应条目。`, {
        chapterId: where.chapterId, chapterTitle: where.chapterTitle, location: `${where.path} · 第 ${where.para} 段`, action: 'locate',
      })
    }
  }
  for (const r of refs) {
    if (!r || !r.key || r.status === 'missing') continue
    if (!cited.has(r.key) && cited.size > 0) {
      push('citations', 'info', 'citation.ref.unused', `文献未被正文引用：${acRefDisplayName(r)}`, `《${String(r.title || r.key).slice(0, 60)}》出现在文献池，但正文没有 [[cite:${r.key}]]。定稿前确认是否遗漏引用或应从文献表移除。`, { action: 'refs' })
    }
    const req = p.reference || {}
    const miss = []
    if (req.requireAuthors && !acRefHasCreator(r)) miss.push('作者')
    if (req.requireYear && !String(r.date || '').trim()) miss.push('年份')
    if (req.requireTitle && !String(r.title || '').trim()) miss.push('题名')
    if (req.requireSource && !acRefHasSource(r)) miss.push('刊名 / 出版社')
    if (miss.length) {
      push('citations', 'warn', 'citation.ref.metadata', `文献元数据不完整：${String(r.title || r.key).slice(0, 40)}`, `缺少：${miss.join('、')}。请回 Zotero / 文献详情补全，导出与检查会共用这份元数据。`, {
        chapterId: '', action: 'refs',
      })
    }
    if ((p.citation && p.citation.requireDoi) || req.requireDoi) {
      if (!String(r.DOI || r.doi || '').trim()) push('citations', 'info', 'citation.ref.doi', `文献缺少 DOI：${String(r.title || r.key).slice(0, 40)}`, '当前规范要求 DOI，请在文献条目中补全。', { action: 'refs' })
    }
  }

  /* ── 格式与规范 ── */
  const maxDepth = genre === 'monograph' || genre === 'thesis-zh' ? 5 : 3
  const tooDeep = flat.filter(x => x.depth >= maxDepth)
  if (tooDeep.length) {
    push('format', 'info', 'format.heading.depth', `标题层级较深（${Math.max(...tooDeep.map(x => x.depth)) + 1} 级）`, `当前体裁建议不超过 ${maxDepth} 级；论文投稿通常用 3 级标题即可。`, { chapterId: tooDeep[0].node.id, chapterTitle: tooDeep[0].node.title || '', action: 'locate' })
  }
  const noteNumbering = p.notes && p.notes.numbering
  if (noteNumbering === 'chapter' && flat.length > 1) {
    push('format', 'info', 'format.notes.chapter', '脚注编号按章重排', '当前档案要求按章编号；导出时由 Word 脚注设置处理，定稿前可在导出预览核对。', { action: 'export-preview' })
  }
  if (!flat.some(x => String(x.node.draft || '').trim())) {
    push('format', 'info', 'format.manuscript.empty', '还没有可检查的正文', '先写正文，再运行引文、结构与格式检查。', { action: 'none' })
  }
  /* ── 表格（#4）：表题缺失 / 表头空单元格 / 列数过多 / 过长可能跨页 / 单元格文字过长 ── */
  let tableTotal = 0
  let tableSeq = 0
  for (const x of flat) {
    const draft = String(x.node.draft || '')
    const tables = acScanTables(draft)
    tables.forEach((t, ti) => {
      tableTotal++
      // 表号与导出规则一致：带表题标记的表格占表号（全书连续）；连标记都没有的裸表用章内序号称呼
      const seq = t.hasCapMarker ? ++tableSeq : 0
      const label = seq ? `表 ${seq} ` : `第 ${ti + 1} 张表`
      const loc = {
        chapterId: x.node.id, chapterTitle: x.node.title || '',
        location: `${x.path || (x.node.title || '')} · 第 ${ti + 1} 张表（约第 ${t.line} 行）`, action: 'locate',
      }
      if (!t.hasCaption) {
        if (t.hasCapMarker) {
          push('format', 'warn', 'format.table.caption', `${label}表题为空`, `「${x.node.title || '未命名章节'}」第 ${ti + 1} 张表已有表题占位但还没填标题；点击表题补齐「表 N　标题」，导出与表格交叉引用清单才会带上它。`, loc)
        } else {
          push('format', 'warn', 'format.table.caption', `${label}缺少表题`, `「${x.node.title || '未命名章节'}」第 ${ti + 1} 张表前没有表题；请在表格上方补齐「表 N　标题」，导出才会带表号并进入表格交叉引用清单。`, loc)
        }
      }
      const emptyHeader = t.header.map((h, i) => (String(h).replace(/\s+/g, '') ? 0 : i + 1)).filter(Boolean)
      if (emptyHeader.length) {
        push('format', 'warn', 'format.table.header.empty', `${label}表头有 ${emptyHeader.length} 个空单元格`, `第 ${emptyHeader.join('、')} 列表头为空；表头行建议每列都有名称，否则读者与盲审无法判断该列含义。`, loc)
      }
      if (t.header.length > 7) {
        push('format', 'info', 'format.table.width', `${label}列数较多（${t.header.length} 列）`, '列数多时在 A4 版心内每列过窄，数字容易折行；可精简列、改为横排或拆成两张表。', loc)
      }
      if (t.rows.length > 20) {
        push('format', 'info', 'format.table.long', `${label}较长（${t.rows.length} 行）`, '超过 20 行的表在 Word 中很可能跨页；建议拆分，或在导出规范里开启「表头跨页重复」，必要时改用续表。', loc)
      }
      let longCell = null
      t.rows.forEach((r, ri) => {
        r.forEach((c, ci) => {
          const n = acCountChars(c)
          if (n > 120 && (!longCell || n > longCell.n)) longCell = { n, row: ri + 1, col: ci + 1 }
        })
      })
      if (longCell) {
        push('format', 'info', 'format.table.cell', `${label}有单元格文字过长（约 ${longCell.n} 字）`, `第 ${longCell.row} 行第 ${longCell.col} 列内容偏长；表格适合放要点与数值，解释性文字建议移到表注或正文。`, loc)
      }
    })
  }
  /* ── 文字与用词（补充本机体检摘要；不重复既有标点规则）── */
  const lintItems = Array.isArray(lint && lint.issues) ? lint.issues : (Array.isArray(lint) ? lint : [])
  if (lintItems.length) {
    const count = lintItems.length
    push('language', 'info', 'language.textlint', `本机文字体检还有 ${count} 处可核对`, '包括术语不一致、中文标点与常见重复用字；在「本机文字体检」查看明细，不调用 AI。', { action: 'text-lint' })
  } else if (!lint && /\b(teh|adn|recieve|seperate)\b/i.test(allDrafts)) {
    push('language', 'info', 'language.spelling', '疑似英文拼写错误', '检测到常见英文拼写误写；可在本机文字体检或导出前通读确认。', { action: 'locate' })
  }

  /* ── 投稿清单（手动勾选）── */
  const checklist = p.submission && Array.isArray(p.submission.requiredChecklist) ? p.submission.requiredChecklist : []
  checklist.forEach((item, idx) => {
    push('submission', 'info', `submission.checklist.${idx + 1}`, `投稿清单：${item}`, '人工确认项，不会自动判定完成；请在定稿前逐项核对。', { action: 'checklist', sectionKey: `check-${idx}` })
  })

  const counts = { block: 0, warn: 0, info: 0, total: issues.length }
  for (const it of issues) counts[it.severity] = (counts[it.severity] || 0) + 1
  const groups = AC_GROUP_ORDER.map(key => ({
    key, label: AC_GROUP_LABEL[key],
    items: issues.filter(it => it.group === key),
  })).filter(g => g.items.length)
  return {
    issues, groups, counts,
    summary: {
      profileName: p.name || '', genre, totalWords, targetWords,
      chapterCount: flat.length, noteCount: notes.length, refCount: refs.length, citedCount: cited.size, tableCount: tableTotal,
      countLabel: genre.includes('-en') ? `${acCountWords(allDrafts)} words` : `${acCountChars(allDrafts)} 字符`,
    },
    labels: { severity: AC_SEVERITY_LABEL, groups: AC_GROUP_LABEL },
  }
}
