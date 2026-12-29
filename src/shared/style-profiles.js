/* ───────────────────────── 学术写作导出格式（Style Profile）─────────────────────────
 * #11 / #12 的单一事实来源：检查栏、导出 Word、Word 版式近似预览都读同一份规范。
 * 规则引擎写死一组稳定检查；具体期刊 / 学校 / 出版社 / 基金模板只通过这里的配置字段表达。
 * 纯数据 + 纯函数，服务端与客户端共用。 */

const STYLE_PROFILE_VERSION = 1

function deepClone(v) { return JSON.parse(JSON.stringify(v)) }

/** 前置页摘要 / 关键词默认文档标签（与导出内容回退值一致，固定中文，不随界面语言翻译）。 */
export function defaultFrontMatterLabel(kind) {
  return kind === 'abstract' ? '摘要' : '关键词'
}

/** 若 Profile 名称仍是内置预设的默认中文标签（用户未自定义改名），返回对应预设 id，供界面按语言显示预设名；自定义名返回空串。 */
export function styleProfileDefaultPresetId(profile) {
  if (!profile || typeof profile !== 'object') return ''
  const baseId = String(profile.basedOn || '')
  const name = String(profile.name || profile.label || '').trim()
  if (!name) return ''
  const byBase = STYLE_PRESETS.find(p => p && p.id === baseId)
  if (byBase && name === String(byBase.label || '').trim()) return byBase.id
  const byLabel = STYLE_PRESETS.find(p => p && String(p.label || '').trim() === name)
  return byLabel ? byLabel.id : ''
}

export const STYLE_PRESETS = [
  {
    id: 'zh-journal-gb7714',
    label: '中文学术论文（GB/T 7714）',
    shortLabel: '中文论文',
    desc: '中文学术论文常用版式：GB/T 7714 顺序编码、网格表、宋体正文 / 黑体标题、1.5 倍行距、首行缩进 2 字符。',
    genre: 'journal-article-zh',
    citation: { style: 'gb7714', inText: 'numeric', requireDoi: false, requirePageRange: true },
    notes: { style: 'footnote', numbering: 'continuous' },
    structure: {
      abstract: { required: true, label: '摘要', chars: { min: 150, max: 300 } },
      keywords: { required: true, min: 3, max: 5 },
      sections: { requireEmptyCheck: true, recommended: ['引言', '文献综述', '研究方法', '结果', '讨论', '结论'] },
      frontMatter: { bilingualTitle: false, bilingualAbstract: false, fundFootnote: true, authorBioFootnote: true },
    },
    layout: {
      page: 'A4',
      marginsMm: { top: 25.4, bottom: 25.4, left: 27, right: 27 },
      body: { eastAsia: '宋体', latin: 'Times New Roman', sizePt: 12, lineHeight: 1.5, firstLineIndentChars: 2 },
      heading: {
        eastAsia: '黑体', latin: 'Times New Roman', bold: true,
        sizes: { h1: 16, h2: 14, h3: 12, h4: 12, h5: 12, h6: 12 },
      },
      lineNumbers: false, toc: true, chapterPageBreak: false, referencesHanging: false,
    },
    figures: { numbering: 'continuous', captionPosition: 'below', requireSourceNote: true },
    tables: { style: 'grid', captionPosition: 'above', repeatHeaderRow: true },
    reference: { requireAuthors: true, requireYear: true, requireTitle: true, requireSource: true },
    submission: { anonymize: false, requiredChecklist: ['版权转让', '基金证明'] },
    checks: { disabled: [], ignoreWords: [] },
  },
  {
    id: 'en-journal-manuscript',
    label: '英文学术论文（APA 7）',
    shortLabel: '英文论文',
    desc: '英文学术论文常用版式：APA 7、Times New Roman 12pt、双倍行距、左对齐、连续行号、参考文献悬挂缩进。',
    genre: 'journal-article-en',
    citation: { style: 'apa', inText: 'author-date', requireDoi: false, requirePageRange: false },
    notes: { style: 'footnote', numbering: 'continuous' },
    structure: {
      abstract: { required: true, label: 'Abstract', chars: { min: 150, max: 250 } },
      keywords: { required: true, min: 3, max: 6 },
      sections: { requireEmptyCheck: true, recommended: ['Introduction', 'Literature Review', 'Methods', 'Results', 'Discussion', 'Conclusion'] },
      frontMatter: { bilingualTitle: false, bilingualAbstract: false, fundFootnote: false, authorBioFootnote: false },
    },
    layout: {
      page: 'A4',
      marginsMm: { top: 25.4, bottom: 25.4, left: 25.4, right: 25.4 },
      body: { eastAsia: '宋体', latin: 'Times New Roman', sizePt: 12, lineHeight: 2, firstLineIndentChars: 0 },
      heading: {
        eastAsia: '黑体', latin: 'Times New Roman', bold: true,
        sizes: { h1: 16, h2: 14, h3: 12, h4: 12, h5: 12, h6: 12 },
      },
      lineNumbers: true, toc: false, chapterPageBreak: false, referencesHanging: true,
    },
    figures: { numbering: 'continuous', captionPosition: 'below', requireSourceNote: true },
    tables: { style: 'grid', captionPosition: 'above', repeatHeaderRow: true },
    reference: { requireAuthors: true, requireYear: true, requireTitle: true, requireSource: true },
    submission: { anonymize: true, requiredChecklist: ['Title Page', 'Highlights', 'Conflict of Interest'] },
    checks: { disabled: [], ignoreWords: [] },
  },
  {
    id: 'cn-grant-proposal',
    label: '基金申报书',
    shortLabel: '基金申报',
    desc: '基金申报书常用版式：宋体正文、1.5 倍行距、首行缩进 2 字符、网格表。',
    genre: 'grant-proposal-cn',
    citation: { style: 'gb7714', inText: 'numeric', requireDoi: false, requirePageRange: false },
    notes: { style: 'footnote', numbering: 'continuous' },
    structure: {
      abstract: { required: false, label: '摘要', chars: { min: 0, max: 0 } },
      keywords: { required: false, min: 0, max: 8 },
      sections: {
        requireEmptyCheck: true,
        recommended: ['立项依据', '研究内容', '研究方案', '创新之处', '预期成果', '研究基础', '工作条件', '参考文献'],
      },
      frontMatter: { bilingualTitle: false, bilingualAbstract: false, fundFootnote: false, authorBioFootnote: false },
    },
    layout: {
      page: 'A4',
      marginsMm: { top: 25.4, bottom: 25.4, left: 30, right: 25 },
      body: { eastAsia: '宋体', latin: 'Times New Roman', sizePt: 12, lineHeight: 1.5, firstLineIndentChars: 2 },
      heading: {
        eastAsia: '黑体', latin: 'Times New Roman', bold: true,
        sizes: { h1: 16, h2: 14, h3: 12, h4: 12, h5: 12, h6: 12 },
      },
      lineNumbers: false, toc: false, chapterPageBreak: false, referencesHanging: false,
    },
    figures: { numbering: 'continuous', captionPosition: 'below', requireSourceNote: false },
    tables: { style: 'grid', captionPosition: 'above', repeatHeaderRow: true },
    reference: { requireAuthors: true, requireYear: true, requireTitle: true, requireSource: false },
    submission: { anonymize: true, requiredChecklist: ['申请人和单位匿名', '项目编号隐藏', '预算表另附'] },
    checks: { disabled: ['quote.double'], ignoreWords: [] },
  },
  {
    id: 'scholarly-monograph',
    label: '学术专著',
    shortLabel: '学术专著',
    desc: '学术专著常用版式：章标题另起一页、宋体正文、1.5 倍行距、多级标题、自动目录。',
    genre: 'monograph',
    citation: { style: 'gb7714', inText: 'numeric', requireDoi: false, requirePageRange: true },
    notes: { style: 'footnote', numbering: 'chapter' },
    structure: {
      abstract: { required: false, label: '摘要', chars: { min: 0, max: 0 } },
      keywords: { required: false, min: 0, max: 6 },
      sections: { requireEmptyCheck: true, recommended: ['绪论', '正文', '结语'] },
      frontMatter: { bilingualTitle: false, bilingualAbstract: false, fundFootnote: true, authorBioFootnote: false },
    },
    layout: {
      page: 'A4',
      marginsMm: { top: 25.4, bottom: 25.4, left: 30, right: 25 },
      body: { eastAsia: '宋体', latin: 'Times New Roman', sizePt: 12, lineHeight: 1.5, firstLineIndentChars: 2 },
      heading: {
        eastAsia: '黑体', latin: 'Times New Roman', bold: true,
        sizes: { h1: 18, h2: 15, h3: 13, h4: 12, h5: 12, h6: 12 },
      },
      lineNumbers: false, toc: true, chapterPageBreak: true, referencesHanging: false,
    },
    figures: { numbering: 'chapter', captionPosition: 'below', requireSourceNote: true },
    tables: { style: 'grid', captionPosition: 'above', repeatHeaderRow: true },
    reference: { requireAuthors: true, requireYear: true, requireTitle: true, requireSource: true },
    submission: { anonymize: false, requiredChecklist: [] },
    checks: { disabled: [], ignoreWords: [] },
  },
  {
    id: 'zh-thesis',
    label: '中文学位论文',
    shortLabel: '学位论文',
    desc: '学位论文常用版式：A4、左侧 3cm 装订边、小四宋体、1.5 倍行距、首行缩进 2 字符、黑体标题、自动目录。',
    genre: 'thesis-zh',
    citation: { style: 'gb7714', inText: 'numeric', requireDoi: false, requirePageRange: true },
    notes: { style: 'footnote', numbering: 'continuous' },
    structure: {
      abstract: { required: true, label: '摘要', chars: { min: 200, max: 500 } },
      keywords: { required: true, min: 3, max: 5 },
      sections: { requireEmptyCheck: true, recommended: ['绪论', '文献综述', '研究方法', '研究结果', '结论'] },
      frontMatter: { bilingualTitle: true, bilingualAbstract: true, fundFootnote: true, authorBioFootnote: false },
    },
    layout: {
      page: 'A4',
      marginsMm: { top: 25.4, bottom: 25.4, left: 30, right: 25 },
      body: { eastAsia: '宋体', latin: 'Times New Roman', sizePt: 12, lineHeight: 1.5, firstLineIndentChars: 2 },
      heading: {
        eastAsia: '黑体', latin: 'Times New Roman', bold: false,
        sizes: { h1: 16, h2: 15, h3: 14, h4: 12, h5: 12, h6: 12 },
      },
      lineNumbers: false, toc: true, chapterPageBreak: true, referencesHanging: false,
    },
    figures: { numbering: 'chapter', captionPosition: 'below', requireSourceNote: true },
    tables: { style: 'grid', captionPosition: 'above', repeatHeaderRow: true },
    reference: { requireAuthors: true, requireYear: true, requireTitle: true, requireSource: true },
    submission: { anonymize: false, requiredChecklist: [] },
    checks: { disabled: [], ignoreWords: [] },
  },
]

const PRESET_BY_ID = new Map(STYLE_PRESETS.map(p => [p.id, p]))

export function getStylePreset(id) {
  const p = PRESET_BY_ID.get(String(id || '')) || PRESET_BY_ID.get('zh-journal-gb7714')
  return deepClone(p)
}

const clampStr = (v, max, fallback = '') => {
  const s = String(v == null ? fallback : v).trim()
  return s.length > max ? s.slice(0, max) : s
}
const numIn = (v, min, max, fallback) => {
  const n = Number(v)
  if (!Number.isFinite(n)) return fallback
  return Math.max(min, Math.min(max, n))
}
const boolOr = (v, fallback) => (typeof v === 'boolean' ? v : fallback)

/** 把任意（旧项目 / 导入 JSON / 表单）规范成当前 schema，缺省字段回落到预设或默认中文期刊。 */
export function normalizeStyleProfile(input) {
  const src = input && typeof input === 'object' && !Array.isArray(input) ? input : {}
  const base = getStylePreset(src.basedOn || src.preset || src.id || 'zh-journal-gb7714')
  const out = deepClone(base)
  out.id = clampStr(src.id, 60, base.id) || base.id
  out.name = clampStr(src.name, 120, base.label || base.name) || base.label
  out.genre = clampStr(src.genre, 40, base.genre) || base.genre
  out.basedOn = clampStr(src.basedOn, 60, base.id) || base.id
  out.sourceNote = clampStr(src.sourceNote, 500, '')
  out.version = STYLE_PROFILE_VERSION

  if (src.citation && typeof src.citation === 'object') {
    const c = src.citation
    if (['gb7714', 'apa', 'chicago', 'mla'].includes(c.style)) out.citation.style = c.style
    if (['numeric', 'author-date', 'notes'].includes(c.inText)) out.citation.inText = c.inText
    out.citation.requireDoi = boolOr(c.requireDoi, out.citation.requireDoi)
    out.citation.requirePageRange = boolOr(c.requirePageRange, out.citation.requirePageRange)
  }
  if (src.notes && typeof src.notes === 'object') {
    if (['footnote', 'endnote', 'none'].includes(src.notes.style)) out.notes.style = src.notes.style
    if (['continuous', 'chapter'].includes(src.notes.numbering)) out.notes.numbering = src.notes.numbering
  }
  if (src.structure && typeof src.structure === 'object') {
    const s = src.structure
    if (s.abstract && typeof s.abstract === 'object') {
      out.structure.abstract.required = boolOr(s.abstract.required, out.structure.abstract.required)
      out.structure.abstract.label = clampStr(s.abstract.label, 40, out.structure.abstract.label) || out.structure.abstract.label
      const chars = s.abstract.chars && typeof s.abstract.chars === 'object' ? s.abstract.chars : {}
      out.structure.abstract.chars = {
        min: Math.round(numIn(chars.min, 0, 100000, out.structure.abstract.chars.min)),
        max: Math.round(numIn(chars.max, 0, 100000, out.structure.abstract.chars.max)),
      }
    }
    if (s.keywords && typeof s.keywords === 'object') {
      out.structure.keywords.required = boolOr(s.keywords.required, out.structure.keywords.required)
      out.structure.keywords.min = Math.round(numIn(s.keywords.min, 0, 30, out.structure.keywords.min))
      out.structure.keywords.max = Math.round(numIn(s.keywords.max, 0, 30, out.structure.keywords.max))
    }
    if (s.sections && typeof s.sections === 'object') {
      out.structure.sections.requireEmptyCheck = boolOr(s.sections.requireEmptyCheck, out.structure.sections.requireEmptyCheck)
      if (Array.isArray(s.sections.recommended)) {
        out.structure.sections.recommended = s.sections.recommended.map(x => clampStr(x, 60)).filter(Boolean).slice(0, 20)
      }
    }
    if (s.frontMatter && typeof s.frontMatter === 'object') {
      for (const k of ['bilingualTitle', 'bilingualAbstract', 'fundFootnote', 'authorBioFootnote']) {
        out.structure.frontMatter[k] = boolOr(s.frontMatter[k], out.structure.frontMatter[k])
      }
    }
  }
  {
    const curWr = out.structure.wordRange && typeof out.structure.wordRange === 'object' ? out.structure.wordRange : { min: 0, max: 0 }
    const srcWr = src.structure && src.structure.wordRange && typeof src.structure.wordRange === 'object' ? src.structure.wordRange : null
    out.structure.wordRange = srcWr
      ? { min: Math.round(numIn(srcWr.min, 0, 5000000, curWr.min)), max: Math.round(numIn(srcWr.max, 0, 5000000, curWr.max)) }
      : { min: Math.round(numIn(curWr.min, 0, 5000000, 0)), max: Math.round(numIn(curWr.max, 0, 5000000, 0)) }
  }
  if (src.layout && typeof src.layout === 'object') {
    const l = src.layout
    if (['A4', 'Letter'].includes(l.page)) out.layout.page = l.page
    if (l.marginsMm && typeof l.marginsMm === 'object') {
      for (const k of ['top', 'bottom', 'left', 'right']) out.layout.marginsMm[k] = numIn(l.marginsMm[k], 5, 80, out.layout.marginsMm[k])
    }
    if (l.body && typeof l.body === 'object') {
      const b = l.body
      out.layout.body.eastAsia = clampStr(b.eastAsia, 40, out.layout.body.eastAsia) || out.layout.body.eastAsia
      out.layout.body.latin = clampStr(b.latin, 60, out.layout.body.latin) || out.layout.body.latin
      out.layout.body.sizePt = numIn(b.sizePt, 8, 24, out.layout.body.sizePt)
      out.layout.body.lineHeight = numIn(b.lineHeight, 1, 3, out.layout.body.lineHeight)
      out.layout.body.firstLineIndentChars = Math.round(numIn(b.firstLineIndentChars, 0, 4, out.layout.body.firstLineIndentChars))
    }
    if (l.heading && typeof l.heading === 'object') {
      const h = l.heading
      out.layout.heading.eastAsia = clampStr(h.eastAsia, 40, out.layout.heading.eastAsia) || out.layout.heading.eastAsia
      out.layout.heading.latin = clampStr(h.latin, 60, out.layout.heading.latin) || out.layout.heading.latin
      out.layout.heading.bold = boolOr(h.bold, out.layout.heading.bold)
      if (h.sizes && typeof h.sizes === 'object') {
        for (const k of ['h1', 'h2', 'h3', 'h4', 'h5', 'h6']) out.layout.heading.sizes[k] = numIn(h.sizes[k], 8, 36, out.layout.heading.sizes[k])
      }
    }
    out.layout.lineNumbers = boolOr(l.lineNumbers, out.layout.lineNumbers)
    out.layout.toc = boolOr(l.toc, out.layout.toc)
    out.layout.chapterPageBreak = boolOr(l.chapterPageBreak, out.layout.chapterPageBreak)
    out.layout.referencesHanging = boolOr(l.referencesHanging, out.layout.referencesHanging)
  }
  if (src.figures && typeof src.figures === 'object') {
    if (['continuous', 'chapter'].includes(src.figures.numbering)) out.figures.numbering = src.figures.numbering
    if (['below', 'above'].includes(src.figures.captionPosition)) out.figures.captionPosition = src.figures.captionPosition
    out.figures.requireSourceNote = boolOr(src.figures.requireSourceNote, out.figures.requireSourceNote)
  }
  if (src.tables && typeof src.tables === 'object') {
    if (['three-line', 'grid'].includes(src.tables.style)) out.tables.style = src.tables.style
    if (['below', 'above'].includes(src.tables.captionPosition)) out.tables.captionPosition = src.tables.captionPosition
    out.tables.repeatHeaderRow = boolOr(src.tables.repeatHeaderRow, out.tables.repeatHeaderRow)
  }
  if (src.reference && typeof src.reference === 'object') {
    for (const k of ['requireAuthors', 'requireYear', 'requireTitle', 'requireSource']) out.reference[k] = boolOr(src.reference[k], out.reference[k])
  }
  if (src.submission && typeof src.submission === 'object') {
    out.submission.anonymize = boolOr(src.submission.anonymize, out.submission.anonymize)
    if (Array.isArray(src.submission.requiredChecklist)) {
      out.submission.requiredChecklist = src.submission.requiredChecklist.map(x => clampStr(x, 60)).filter(Boolean).slice(0, 30)
    }
  }
  if (src.checks && typeof src.checks === 'object') {
    if (Array.isArray(src.checks.disabled)) out.checks.disabled = [...new Set(src.checks.disabled.map(x => clampStr(x, 60)).filter(Boolean))].slice(0, 80)
    if (Array.isArray(src.checks.ignoreWords)) out.checks.ignoreWords = [...new Set(src.checks.ignoreWords.map(x => clampStr(x, 60)).filter(Boolean))].slice(0, 200)
  }
  return out
}

/** 项目保存的多套导出格式：归一化、限 20 套、丢弃非对象项。 */
export function normalizeStyleProfileLibrary(input) {
  const out = []
  if (!Array.isArray(input)) return out
  for (const raw of input) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue
    out.push(normalizeStyleProfile(raw))
    if (out.length >= 20) break
  }
  return out
}

/** 根据项目（meta.docKind / citationStyle / styleProfile）解析当前生效的导出格式。 */
export function resolveStyleProfile(project) {
  const p = project && typeof project === 'object' ? project : {}
  if (p.styleProfile && typeof p.styleProfile === 'object') return normalizeStyleProfile(p.styleProfile)
  const kind = String((p.meta && p.meta.docKind) || '')
  let preset = 'zh-journal-gb7714'
  if (kind === '英文期刊' || kind === '英文期刊论文') preset = 'en-journal-manuscript'
  else if (kind === '基金申报书' || kind === '基金申报') preset = 'cn-grant-proposal'
  else if (kind === '学术专著') preset = 'scholarly-monograph'
  else if (kind === '学位论文') preset = 'zh-thesis'
  const base = getStylePreset(preset)
  if (p.citationStyle === 'apa' && base.citation.style === 'gb7714') base.citation.style = 'apa'
  return normalizeStyleProfile(base)
}

/** 把 Profile 映射为一份 layout tokens：Word 导出与近似预览共用，避免两边各自解释字段。 */
export function layoutTokens(profile) {
  const p = normalizeStyleProfile(profile)
  const L = p.layout
  const mmToTwip = mm => Math.round(Number(mm || 0) * 1440 / 25.4)
  const page = L.page === 'Letter' ? { w: 12240, h: 15840, cssW: 816, cssH: 1056 } : { w: 11906, h: 16838, cssW: 794, cssH: 1123 }
  const lineTwip = Math.round(240 * Number(L.body.lineHeight || 1.5))
  return {
    schemaVersion: STYLE_PROFILE_VERSION,
    profileName: p.name,
    preset: p.basedOn,
    genre: p.genre,
    page,
    marginsTwip: {
      top: mmToTwip(L.marginsMm.top), bottom: mmToTwip(L.marginsMm.bottom),
      left: mmToTwip(L.marginsMm.left), right: mmToTwip(L.marginsMm.right),
    },
    marginsMm: { ...L.marginsMm },
    body: {
      eastAsia: L.body.eastAsia, latin: L.body.latin, sizePt: L.body.sizePt,
      sizeHalfPt: Math.round(L.body.sizePt * 2), lineHeight: L.body.lineHeight, lineTwip,
      firstLineIndentChars: L.body.firstLineIndentChars, align: p.genre === 'journal-article-en' ? 'left' : 'both',
    },
    heading: {
      eastAsia: L.heading.eastAsia, latin: L.heading.latin, bold: L.heading.bold,
      sizesPt: { 1: L.heading.sizes.h1, 2: L.heading.sizes.h2, 3: L.heading.sizes.h3, 4: L.heading.sizes.h4, 5: L.heading.sizes.h5, 6: L.heading.sizes.h6 },
      sizesHalfPt: { 1: Math.round(L.heading.sizes.h1 * 2), 2: Math.round(L.heading.sizes.h2 * 2), 3: Math.round(L.heading.sizes.h3 * 2), 4: Math.round(L.heading.sizes.h4 * 2), 5: Math.round(L.heading.sizes.h5 * 2), 6: Math.round(L.heading.sizes.h6 * 2) },
    },
    lineNumbers: L.lineNumbers,
    toc: L.toc,
    chapterPageBreak: L.chapterPageBreak,
    referencesHanging: L.referencesHanging,
    tableStyle: p.tables.style,
    tableCaptionAbove: p.tables.captionPosition === 'above',
    repeatHeaderRow: p.tables.repeatHeaderRow,
    figureCaptionBelow: p.figures.captionPosition === 'below',
    anonymize: p.submission.anonymize,
    citationStyle: p.citation.style,
    citationInText: p.citation.inText,
    notesStyle: p.notes.style,
    notesNumbering: p.notes.numbering,
  }
}

export function styleProfileSummary(profile) {
  const p = normalizeStyleProfile(profile)
  const t = layoutTokens(p)
  return {
    id: p.id, name: p.name, genre: p.genre, preset: p.basedOn,
    citation: `${p.citation.style}${p.citation.inText === 'numeric' ? '（顺序编码）' : p.citation.inText === 'author-date' ? '（著者-出版年）' : ''}`,
    page: `${p.layout.page} · ${p.layout.marginsMm.top}/${p.layout.marginsMm.bottom}/${p.layout.marginsMm.left}/${p.layout.marginsMm.right} mm`,
    body: `${p.layout.body.eastAsia} / ${p.layout.body.latin} ${p.layout.body.sizePt}pt · ${p.layout.body.lineHeight} 倍行距 · 首行缩进 ${p.layout.body.firstLineIndentChars} 字符`,
    lineNumbers: t.lineNumbers,
    anonymize: t.anonymize,
    tableStyle: t.tableStyle,
  }
}

/** 需要人工确认 / 可被 AI 提取覆盖的 Profile 字段清单（给提示词与结果合并用）。 */
export const STYLE_PROFILE_FIELDS = [
  'name', 'sourceNote',
  'citation.style', 'citation.inText', 'citation.requireDoi', 'citation.requirePageRange',
  'notes.style', 'notes.numbering',
  'structure.abstract.required', 'structure.abstract.label', 'structure.abstract.chars.min', 'structure.abstract.chars.max',
  'structure.keywords.required', 'structure.keywords.min', 'structure.keywords.max',
  'structure.sections.recommended',
  'layout.page', 'layout.marginsMm.top', 'layout.marginsMm.bottom', 'layout.marginsMm.left', 'layout.marginsMm.right',
  'layout.body.eastAsia', 'layout.body.latin', 'layout.body.sizePt', 'layout.body.lineHeight', 'layout.body.firstLineIndentChars',
  'layout.heading.eastAsia', 'layout.heading.bold',
  'layout.lineNumbers', 'layout.toc', 'layout.chapterPageBreak', 'layout.referencesHanging',
  'tables.style', 'tables.repeatHeaderRow',
  'submission.anonymize', 'submission.requiredChecklist',
]

const SP_CN_SIZE = { '初号': 42, '小初': 36, '一号': 26, '小一': 24, '二号': 22, '小二': 18, '三号': 16, '小三': 15, '四号': 14, '小四': 12, '五号': 10.5, '小五': 9, '六号': 7.5 }

/**
 * 不依赖模型的确定性提取：从投稿指南 / 申报说明文本里尽量认出数字、字号、行距、边距、匿名、三线表等硬指标。
 * 用在「粘贴指南 → 预览字段」的后备路径（无模型或模型输出不是 JSON 时），也便于单测。
 */
export function extractStyleProfileHeuristics(text, baseInput) {
  const raw = String(text || '')
  const base = normalizeStyleProfile(baseInput || {})
  const out = deepClone(base)
  const found = []
  const set = (label, fn) => { try { if (fn() !== false) found.push(label) } catch { /* ignore */ } }
  const pxNum = s => Number(String(s).replace(/[^\d.]/g, ''))
  if (!raw.trim()) return { profile: out, found }

  set('摘要字数', () => {
    const m = raw.match(/摘\s*要[^。\n]{0,30}?(\d{2,4})\s*[-–—~至到]\s*(\d{2,4})\s*(?:个)?(?:汉)?[字词]/) || raw.match(/摘\s*要[^。\n]{0,30}?(?:不超过|不多于|限|以内|以下)\s*(\d{2,4})\s*(?:个)?(?:汉)?[字词]/)
      || raw.match(/abstract[^.\n]{0,30}?(\d{2,4})\s*[-–—~]\s*(\d{2,4})\s*words?/i) || raw.match(/abstract[^.\n]{0,30}?(?:max(?:imum)?|no more than|up to|within)\s*(\d{2,4})\s*words?/i)
    if (!m) return false
    if (m[2]) { out.structure.abstract.chars.min = Number(m[1]); out.structure.abstract.chars.max = Number(m[2]) }
    else out.structure.abstract.chars.max = Number(m[1])
    out.structure.abstract.required = true
    return true
  })
  set('关键词个数', () => {
    const m = raw.match(/关\s*键\s*词[^。\n]{0,20}?(\d)\s*[-–—~至到]\s*(\d)\s*个/) || raw.match(/关\s*键\s*词[^。\n]{0,20}?(\d)\s*个/)
      || raw.match(/(\d)\s*[-–—~]\s*(\d)\s*key\s*words?/i) || raw.match(/(\d)\s*key\s*words?/i)
    if (!m) return false
    out.structure.keywords.required = true
    out.structure.keywords.min = Number(m[1]); out.structure.keywords.max = Number(m[2] || m[1])
    return true
  })
  set('引用样式', () => {
    if (/GB\s*\/?\s*T\s*7714|顺序编码/.test(raw)) { out.citation.style = 'gb7714'; out.citation.inText = 'numeric'; return true }
    if (/APA\s*7?|著者[—\-–]出版年|作者[—\-–]年份/.test(raw)) { out.citation.style = 'apa'; out.citation.inText = 'author-date'; return true }
    if (/Chicago|芝加哥/.test(raw)) { out.citation.style = 'chicago'; out.citation.inText = 'notes'; return true }
    if (/\bMLA\b/.test(raw)) { out.citation.style = 'mla'; out.citation.inText = 'author-date'; return true }
    return false
  })
  set('正文字体', () => {
    const m = raw.match(/正文[^。\n]{0,20}?(宋体|仿宋|楷体|黑体|微软雅黑|Times New Roman)/i)
    if (!m) return false
    out.layout.body.eastAsia = m[1]
    return true
  })
  set('西文字体', () => {
    const m = raw.match(/(Times New Roman|Arial|Calibri)/i)
    if (!m) return false
    out.layout.body.latin = m[1]
    return true
  })
  set('正文字号', () => {
    const nameHit = raw.match(/正文[^。\n]{0,16}?(初号|小初|一号|小一|二号|小二|三号|小三|四号|小四|五号|小五|六号)/)
    if (nameHit) { out.layout.body.sizePt = SP_CN_SIZE[nameHit[1]] || out.layout.body.sizePt; return true }
    const m = raw.match(/正文[^。\n]{0,16}?(\d{1,2}(?:\.\d)?)\s*(?:pt|磅)/i)
      || raw.match(/(?:Times New Roman|Arial|Calibri)\s*(\d{1,2}(?:\.\d)?)\s*(?:pt|point)/i) || raw.match(/(\d{1,2}(?:\.\d)?)\s*(?:pt|point)s?\s*(?:Times New Roman|Arial|Calibri)/i)
    if (m) { out.layout.body.sizePt = Number(m[1]); return true }
    return false
  })
  set('行距', () => {
    if (/双倍行距|2\s*倍行距|double[-\s]?spaced|double\s+spacing/i.test(raw)) { out.layout.body.lineHeight = 2; return true }
    const m = raw.match(/(\d(?:\.\d)?)\s*倍行距/) || raw.match(/行距[^。\n]{0,8}?(\d(?:\.\d)?)\s*倍/) || raw.match(/(\d(?:\.\d)?)[-\s]?(?:line\s+)?spaced/i)
    if (m) { out.layout.body.lineHeight = Number(m[1]); return true }
    if (/单倍行距|single[-\s]?spaced|single\s+spacing/i.test(raw)) { out.layout.body.lineHeight = 1; return true }
    return false
  })
  set('首行缩进', () => {
    const m = raw.match(/首行缩进\s*(\d)\s*(?:个)?(?:汉)?字符?/)
    if (m) { out.layout.body.firstLineIndentChars = Number(m[1]); return true }
    return false
  })
  set('页边距', () => {
    let any = false
    const mm = raw.match(/页边距[^。\n]{0,60}/)
    if (!mm) return false
    const seg = mm[0]
    const cmTo = n => Math.round(Number(n) * 10 * 10) / 10
    const grab = (re) => { const m = seg.match(re); return m ? Number(m[1]) : null }
    const top = grab(/(?:上|top)\s*(\d+(?:\.\d+)?)\s*(?:cm|厘米|mm|毫米)/i)
    const bottom = grab(/(?:下|bottom)\s*(\d+(?:\.\d+)?)\s*(?:cm|厘米|mm|毫米)/i)
    const left = grab(/(?:左|left)\s*(\d+(?:\.\d+)?)\s*(?:cm|厘米|mm|毫米)/i)
    const right = grab(/(?:右|right)\s*(\d+(?:\.\d+)?)\s*(?:cm|厘米|mm|毫米)/i)
    const useMm = /mm|毫米/.test(seg)
    const conv = v => v == null ? null : (useMm ? v : cmTo(v))
    if (top != null) { out.layout.marginsMm.top = conv(top); any = true }
    if (bottom != null) { out.layout.marginsMm.bottom = conv(bottom); any = true }
    if (left != null) { out.layout.marginsMm.left = conv(left); any = true }
    if (right != null) { out.layout.marginsMm.right = conv(right); any = true }
    const tb = seg.match(/上下\s*(\d+(?:\.\d+)?)\s*(?:cm|厘米|mm|毫米)?/)
    const lr = seg.match(/左右\s*(\d+(?:\.\d+)?)\s*(?:cm|厘米|mm|毫米)?/)
    if (tb) { const v = conv(Number(tb[1])); out.layout.marginsMm.top = v; out.layout.marginsMm.bottom = v; any = true }
    if (lr) { const v = conv(Number(lr[1])); out.layout.marginsMm.left = v; out.layout.marginsMm.right = v; any = true }
    if (tb || lr) return true
    const all = seg.match(/(?:均|各|统一|四周)\s*(\d+(?:\.\d+)?)\s*(?:cm|厘米|mm|毫米)/)
    if (all) {
      const v = conv(Number(all[1]))
      out.layout.marginsMm = { top: v, bottom: v, left: v, right: v }
      any = true
    }
    return any
  })
  set('行号', () => { if (/行号|line\s*number/i.test(raw)) { out.layout.lineNumbers = true; return true } return false })
  set('匿名评审', () => { if (/匿名|盲审|不得出现作者|不含作者信息/.test(raw)) { out.submission.anonymize = true; return true } return false })
  set('三线表', () => { if (/三线表/.test(raw)) { out.tables.style = 'three-line'; return true } return false })
  set('自动目录', () => { if (/自动目录|目录/.test(raw)) { out.layout.toc = true; return true } return false })
  set('正文字数', () => {
    const m = raw.match(/(?:全文字数|正文|总字数)[^。\n]{0,16}?(\d{3,6})\s*[-–—~至到]\s*(\d{3,6})\s*字/)
      || raw.match(/(?:全文字数|正文|总字数)[^。\n]{0,16}?(?:不超过|不多于|限|最多)\s*(\d{3,6})\s*字/)
    if (!m) return false
    if (m[2]) out.structure.wordRange = { min: Number(m[1]), max: Number(m[2]) }
    else out.structure.wordRange = { min: 0, max: Number(m[1]) }
    return true
  })
  return { profile: normalizeStyleProfile(out), found }
}
