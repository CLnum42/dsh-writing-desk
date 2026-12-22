    /* ───────────────────────── #11 / #12 投稿格式（Style Profile）与学术检查 ─────────────────────────
     * 规则引擎与预设来自 src/shared/academic-checks.js / style-profiles.js（构建时拼入同一闭包）。
     * 项目设置 → 规范与引用：编辑 / 预设 / 导入导出 / 粘贴指南提取。
     * ④ 全文右栏「检查」：规范检查分组列表（结构 / 引文 / 格式 / 文字 / 投稿清单），可定位、忽略、改规则。
     * 导出弹窗：默认使用项目 Profile；Word 版式近似预览与 docx.js 共用 layoutTokens。 */

    const AC_RULE_LABELS = {
      'structure.abstract.missing': '摘要缺失',
      'structure.abstract.short': '摘要偏短',
      'structure.abstract.long': '摘要超限',
      'structure.keywords.missing': '关键词缺失',
      'structure.keywords.few': '关键词偏少',
      'structure.keywords.many': '关键词偏多',
      'structure.chapter.empty': '空白章节',
      'structure.sections.recommended': '建议章节缺失',
      'structure.words.target': '全稿字数偏离目标',
      'structure.words.range': '全稿字数超出规范',
      'submission.anonymize.meta': '匿名：项目信息含作者',
      'submission.anonymize.draft': '匿名：正文身份信息',
      'citation.ref.duplicate': '重复文献条目',
      'citation.ref.missing': '引用键不存在',
      'citation.ref.unused': '文献未被引用',
      'citation.ref.metadata': '文献元数据不完整',
      'citation.ref.doi': '文献缺 DOI',
      'format.table.caption': '表格缺少表题',
      'format.table.header.empty': '表头有空单元格',
      'format.table.width': '表格列数较多',
      'format.table.long': '表格较长可能跨页',
      'format.table.cell': '单元格文字过长',
      'format.heading.depth': '标题层级较深',
      'format.notes.chapter': '脚注按章编号提示',
      'format.manuscript.empty': '还没有正文',
      'language.textlint': '本机文字体检摘要',
      'language.spelling': '疑似英文拼写',
    }
    const AC_SEV_ICON = { block: 'error', warn: 'warn', info: 'info' }
    const AC_SEV_CLASS = { block: 'is-block', warn: 'is-warn', info: 'is-info' }

    const acUiState = { projectId: '', ignored: {}, collapsed: {}, checked: {}, profileName: '' }

    function styleProfileActive() {
      try {
        const proj = S.data.project || {}
        // #8 应用设置：项目没有显式保存投稿格式时，可使用应用默认预设（否则按项目体裁自动推导）
        if (!proj.styleProfile && typeof appPref === 'function') {
          const preset = String(appPref('defaultStylePreset', '') || '')
          if (preset && typeof STYLE_PRESETS !== 'undefined' && STYLE_PRESETS.some(x => x.id === preset)) return normalizeStyleProfile({ basedOn: preset })
        }
        return resolveStyleProfile(proj)
      } catch { return null }
    }

    function styleProfileSummaryLine(p) {
      try {
        const s = styleProfileSummary(p)
        const presetLabel = (typeof STYLE_PRESETS !== 'undefined' && (STYLE_PRESETS.find(x => x.id === s.preset) || {}).label) || s.preset || ''
        return `${s.name || presetLabel} · ${s.citation} · ${s.body}${s.lineNumbers ? ' · 行号' : ''}${s.anonymize ? ' · 匿名' : ''}`
      } catch { return '' }
    }

    /** 项目内保存的投稿格式列表；旧项目只有 styleProfile 时把它作为唯一一份。 */
    function styleProfileLibraryOf(proj) {
      const active = styleProfileActive() || normalizeStyleProfile({})
      let list = []
      if (proj && Array.isArray(proj.styleProfiles)) {
        for (const raw of proj.styleProfiles) {
          if (!raw || typeof raw !== 'object') continue
          try { list.push(normalizeStyleProfile(raw)) } catch { /* ignore invalid */ }
        }
      }
      if (!list.length) return [active]
      const hit = list.findIndex(p => p.id === active.id)
      if (hit >= 0) list[hit] = active
      else list.unshift(active)
      return list
    }

    let styleProfileIdSeq = 0
    function styleProfileNewId() {
      styleProfileIdSeq++
      return 'sp_' + Date.now().toString(36) + styleProfileIdSeq.toString(36)
    }

    async function styleProfileSaveToProject(profile, okMsg = '投稿格式已保存', profileList) {
      const proj = S.data.project
      if (!proj) return null
      const normalized = normalizeStyleProfile(profile)
      let list
      if (Array.isArray(profileList)) list = profileList.filter(p => p && typeof p === 'object').map(p => normalizeStyleProfile(p))
      else if (Array.isArray(proj.styleProfiles)) list = proj.styleProfiles.filter(p => p && typeof p === 'object').map(p => normalizeStyleProfile(p))
      else list = []
      if (!list.length) list = [normalized]
      const hit = list.findIndex(p => p.id === normalized.id)
      if (hit >= 0) list[hit] = normalized
      else list.push(normalized)
      list = typeof normalizeStyleProfileLibrary === 'function'
        ? normalizeStyleProfileLibrary(list)
        : list
      const r = await api(`/projects/${proj.id}`, { method: 'PATCH', body: { styleProfile: normalized, styleProfiles: list } })
      const fresh = r && r.project
      if (fresh) {
        S.data.project = { ...S.data.project, ...fresh }
        if (Array.isArray(S.data.projects)) S.data.projects = S.data.projects.map(x => x && x.id === proj.id ? { ...x, ...fresh } : x)
      }
      const cur = styleProfileActive()
      if (cur) acUiState.profileName = cur.name || ''
      toast(okMsg)
      try { if (rootEl && rootEl.querySelector('[data-region="body-checks"]')) refreshRegion('body-checks') } catch { /* ignore */ }
      return S.data.project
    }

    function styleProfileDownloadJson(profile) {
      const text = JSON.stringify(profile, null, 2)
      const blob = new Blob([text], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `style-profile-${String(profile.basedOn || profile.id || 'custom')}.json`
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => { try { URL.revokeObjectURL(url) } catch { /* ignore */ } }, 500)
    }

    const STYLE_RULE_GROUPS = [
      ['structure', '结构与篇幅'], ['citations', '引文与参考文献'], ['format', '格式与规范'], ['language', '文字与用词'], ['submission', '投稿清单'],
    ]

    /** 项目设置 → 规范与引用：可编辑 Profile 表单（预设 / 导入导出 / 粘贴指南提取）。 */
    function buildStyleProfileSettingsTab() {
      const proj = S.data.project
      const frag = h('div', { class: 'wd-set-tab wd-style-tab' })
      if (!proj) {
        frag.appendChild(h('div', { class: 'wd-data-note' }, ic('warn', 14), h('span', null, '当前没有打开写作项目；请先进入项目再配置投稿格式。')))
        return frag
      }
      const initialActive = styleProfileActive() || normalizeStyleProfile({})
      let profiles = styleProfileLibraryOf(proj)
      let activeIndex = profiles.findIndex(p => p.id === initialActive.id)
      if (activeIndex < 0) { profiles.unshift(initialActive); activeIndex = 0 }
      let draft = normalizeStyleProfile(profiles[activeIndex] || {})
      let extractedNote = ''
      let extractedFound = []
      const status = h('div', { class: 'wd-form-hint' })

      const paint = () => {
        frag.replaceChildren()
        const summaryBox = h('div', { class: 'wd-data-sub', style: { margin: '4px 0 8px' } }, styleProfileSummaryLine(draft))
        const mkField = (label, node, hint) => h('div', { class: 'wd-set-field' }, h('label', null, label), node, hint ? h('div', { class: 'wd-data-sub' }, hint) : null)
        const textIn = (value, dataset, onChange, placeholder) => h('input', { class: 'wd-input', value: value == null ? '' : String(value), placeholder: placeholder || '', dataset, onChange: e => { onChange(e.target.value) } })
        const numIn = (value, dataset, onChange, step = '0.1') => h('input', { class: 'wd-input wd-input-num', type: 'number', step, value: value == null ? '' : String(value), dataset, style: { maxWidth: '150px' }, onChange: e => { onChange(Number(e.target.value) || 0) } })
        const chkIn = (checked, dataset, onChange, label) => h('label', { class: 'wd-set-check' }, h('input', { type: 'checkbox', checked: !!checked, dataset, onChange: e => onChange(!!e.target.checked) }), ' ' + label)
        const selIn = (value, options, dataset, onChange) => {
          const sel = h('select', { class: 'wd-input', dataset, onChange: e => onChange(e.target.value) })
          for (const [k, label] of options) sel.appendChild(h('option', { value: k }, label))
          sel.value = value
          return sel
        }

        frag.appendChild(h('div', { class: 'wd-set-note wd-style-intro', dataset: { styleProfileIntro: '1' } },
          '只用于两件事：Word 导出排版，以及 ④ 全文里的投稿前检查。不会改动正文。换期刊时，粘贴新的作者指南重新整理，或切换到已保存的投稿格式。'))

        // 可保存多套投稿格式，改投期刊时直接切换；选中哪套，下方就编辑哪套。
        const rememberDraft = () => { if (profiles[activeIndex]) profiles[activeIndex] = normalizeStyleProfile(draft) }
        const libSel = h('select', { class: 'wd-input', dataset: { styleProfilePick: '1' }, 'aria-label': '切换已保存的投稿格式' },
          profiles.map((p, i) => h('option', { value: String(i) }, `${p.name || '投稿格式 ' + (i + 1)}${i === activeIndex ? ' · 正在编辑' : ''}`)))
        libSel.value = String(activeIndex)
        libSel.addEventListener('change', () => {
          const i = Number(libSel.value)
          if (!Number.isInteger(i) || !profiles[i] || i === activeIndex) return
          rememberDraft()
          activeIndex = i
          draft = normalizeStyleProfile(profiles[i])
          extractedNote = ''
          extractedFound = []
          paint()
          setStatus(`已载入「${draft.name || '投稿格式'}」；点「保存并使用」后生效。`)
        })
        const copyBtn = h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { styleProfileCopy: '1' }, title: '保留当前格式，再生成一份可改名的副本，用于另一家期刊', onClick: () => {
          rememberDraft()
          const base = normalizeStyleProfile(draft)
          const copy = normalizeStyleProfile({ ...base, id: styleProfileNewId(), name: (base.name || '投稿格式') + ' · 副本' })
          profiles.push(copy)
          activeIndex = profiles.length - 1
          draft = copy
          extractedNote = ''
          extractedFound = []
          paint()
          setStatus('已复制一份投稿格式；改名后点「保存并使用」。')
        } }, '另存为副本')
        const delBtn = h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { styleProfileDelete: '1' }, disabled: profiles.length <= 1, title: profiles.length <= 1 ? '至少保留一套投稿格式' : '删除正在编辑的这套，保存后生效', onClick: () => {
          if (profiles.length <= 1) return
          profiles.splice(activeIndex, 1)
          activeIndex = Math.max(0, Math.min(activeIndex, profiles.length - 1))
          draft = normalizeStyleProfile(profiles[activeIndex])
          extractedNote = ''
          extractedFound = []
          paint()
          setStatus('已删除这套投稿格式（尚未保存）；至少保留一套。')
        } }, '删除这份')
        const activeSaved = styleProfileActive()
        frag.appendChild(h('div', { class: 'wd-style-lib', dataset: { styleProfileLibrary: '1' } },
          h('div', { class: 'wd-data-section-t' }, '投稿格式（改投时切换）'),
          h('div', { class: 'wd-set-inline wd-style-lib-row' }, libSel, copyBtn, delBtn),
          h('div', { class: 'wd-data-sub' }, `当前已保存并用于导出：${activeSaved && activeSaved.name || '未命名'}。选中的格式要保存后才生效。`),
        ))

        const presetSel = selIn(draft.basedOn, STYLE_PRESETS.map(p => [p.id, p.label]), { stylePresetSel: '1' }, v => {
          const base = normalizeStyleProfile({ basedOn: v })
          // 保留用户自定义名称 / 来源说明 / 忽略词与规则开关
          base.name = base.label || base.name
          base.sourceNote = draft.sourceNote || ''
          base.checks = draft.checks || base.checks
          draft = base
          extractedNote = ''
          paint()
          setStatus('已切换预设，点击下方「保存投稿格式」生效。')
        })
        const presetDesc = (STYLE_PRESETS.find(p => p.id === draft.basedOn) || STYLE_PRESETS[0] || {}).desc || ''
        const presetField = h('div', { class: 'wd-set-field' }, h('label', null, '起点预设'), presetSel, h('div', { class: 'wd-data-sub' }, presetDesc))
        frag.appendChild(presetField)

        const fileIn = h('input', { type: 'file', accept: '.json,application/json', style: { display: 'none' }, onChange: e => {
          const f = e.target.files && e.target.files[0]
          e.target.value = ''
          if (!f) return
          const rd = new FileReader()
          rd.onload = () => {
            try {
              const obj = JSON.parse(String(rd.result || ''))
              draft = normalizeStyleProfile(obj)
              extractedNote = '已导入 JSON 投稿格式；请核对后保存。'
              paint()
            } catch (err) { setStatus('导入失败：不是有效的投稿格式 JSON（' + (err && err.message ? err.message : '解析错误') + '）', 'wd-err-text') }
          }
          rd.readAsText(f)
        } })
        const presetActions = h('div', { class: 'wd-set-actions', style: { justifyContent: 'flex-start', flexWrap: 'wrap', margin: '4px 0 8px' } },
          h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { styleResetPreset: '1' }, onClick: () => {
            draft = normalizeStyleProfile({ basedOn: draft.basedOn })
            extractedNote = ''
            paint()
            setStatus('已恢复为预设默认值（尚未保存）。')
          } }, '恢复预设默认'),
          h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { styleExportJson: '1' }, onClick: () => styleProfileDownloadJson(draft) }, ic('download', 12), '导出 JSON'),
          h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { styleImportJson: '1' }, onClick: () => fileIn.click() }, ic('upload', 12), '导入 JSON'),
          fileIn,
        )
        frag.appendChild(presetActions)

        // ── 基本
        frag.appendChild(h('div', { class: 'wd-data-section-t' }, '格式名称与来源'))
        frag.appendChild(h('div', { class: 'wd-set-grid2' },
          mkField('格式名称', textIn(draft.name, { styleNameInput: '1' }, v => { draft.name = v }, '如：某学报 2026 投稿规范')),
          mkField('来源说明 / 依据', textIn(draft.sourceNote, { styleSourceNoteInput: '1' }, v => { draft.sourceNote = v }, '如：作者须知 2026-03 §2.3')),
        ))
        frag.appendChild(h('div', { class: 'wd-data-sub' }, `体裁 genre：${draft.genre} · 按预设自动确定（不直接编辑）。`))

        // ── 结构
        frag.appendChild(h('div', { class: 'wd-data-section-t' }, '结构与篇幅'))
        frag.appendChild(h('div', { class: 'wd-set-grid2' },
          mkField('摘要要求', h('div', { class: 'wd-set-inline' },
            chkIn(draft.structure.abstract.required, { styleAbstractRequired: '1' }, v => { draft.structure.abstract.required = v }, '必须填写'),
            textIn(draft.structure.abstract.label, { styleAbstractLabel: '1' }, v => { draft.structure.abstract.label = v }, '摘要'),
            numIn(draft.structure.abstract.chars.min, { styleAbstractMin: '1' }, v => { draft.structure.abstract.chars.min = v }, '1'),
            h('span', null, '–'),
            numIn(draft.structure.abstract.chars.max, { styleAbstractMax: '1' }, v => { draft.structure.abstract.chars.max = v }, '1'),
          ), '字 / 词数范围（min–max）'),
          mkField('关键词要求', h('div', { class: 'wd-set-inline' },
            chkIn(draft.structure.keywords.required, { styleKeywordsRequired: '1' }, v => { draft.structure.keywords.required = v }, '必须填写'),
            numIn(draft.structure.keywords.min, { styleKeywordsMin: '1' }, v => { draft.structure.keywords.min = v }, '1'),
            h('span', null, '–'),
            numIn(draft.structure.keywords.max, { styleKeywordsMax: '1' }, v => { draft.structure.keywords.max = v }, '1'),
          ), '个数范围'),
        ))
        frag.appendChild(h('div', { class: 'wd-set-grid2' },
          mkField('全稿字数下限 / 上限（0 = 不限制）', h('div', { class: 'wd-set-inline' },
            numIn(draft.structure.wordRange ? draft.structure.wordRange.min : 0, { styleWordMin: '1' }, v => { if (!draft.structure.wordRange) draft.structure.wordRange = { min: 0, max: 0 }; draft.structure.wordRange.min = v }, '1000'),
            h('span', null, '–'),
            numIn(draft.structure.wordRange ? draft.structure.wordRange.max : 0, { styleWordMax: '1' }, v => { if (!draft.structure.wordRange) draft.structure.wordRange = { min: 0, max: 0 }; draft.structure.wordRange.max = v }, '1000'),
          )),
          mkField('建议章节（每行一个，检查缺失时提示）', h('textarea', {
            class: 'wd-input wd-form-textarea', rows: 3, dataset: { styleSectionsInput: '1' },
            value: (draft.structure.sections.recommended || []).join('\n'),
            onChange: e => { draft.structure.sections.recommended = String(e.target.value || '').split(/\n|[,，、;；]/).map(s => s.trim()).filter(Boolean) },
          })),
        ))
        frag.appendChild(h('div', { class: 'wd-set-stack' },
          chkIn(draft.structure.sections.requireEmptyCheck, { styleEmptyCheck: '1' }, v => { draft.structure.sections.requireEmptyCheck = v }, '检查空白章节'),
          chkIn(draft.structure.frontMatter.fundFootnote, { styleFundFootnote: '1' }, v => { draft.structure.frontMatter.fundFootnote = v }, '题名页带基金脚注'),
          chkIn(draft.structure.frontMatter.bilingualTitle, { styleBilingualTitle: '1' }, v => { draft.structure.frontMatter.bilingualTitle = v }, '要求中英文题名'),
          chkIn(draft.structure.frontMatter.bilingualAbstract, { styleBilingualAbstract: '1' }, v => { draft.structure.frontMatter.bilingualAbstract = v }, '要求中英文摘要'),
        ))

        // ── 引文与注释
        frag.appendChild(h('div', { class: 'wd-data-section-t' }, '引文、注释与参考文献'))
        frag.appendChild(h('div', { class: 'wd-set-grid2' },
          mkField('引用样式', selIn(draft.citation.style, [['gb7714', 'GB/T 7714-2015（顺序编码制）'], ['apa', 'APA 7（著者-出版年）'], ['chicago', 'Chicago（注释体）'], ['mla', 'MLA']], { styleCitationSel: '1' }, v => { draft.citation.style = v })),
          mkField('正文引用形式', selIn(draft.citation.inText, [['numeric', '数字上标 / 顺序编码'], ['author-date', '著者-出版年'], ['notes', '脚注 / 尾注']], { styleInTextSel: '1' }, v => { draft.citation.inText = v })),
        ))
        frag.appendChild(h('div', { class: 'wd-set-grid2' },
          mkField('注释方式', h('div', { class: 'wd-set-inline' },
            selIn(draft.notes.style, [['footnote', '脚注（页下注）'], ['endnote', '尾注'], ['none', '不要求']], { styleNotesSel: '1' }, v => { draft.notes.style = v }),
            selIn(draft.notes.numbering, [['continuous', '全书连续编号'], ['chapter', '按章重新编号']], { styleNotesNumberingSel: '1' }, v => { draft.notes.numbering = v }),
          )),
          mkField('参考文献元数据要求', h('div', { class: 'wd-set-inline' },
            chkIn(draft.reference.requireAuthors, { styleRefAuthors: '1' }, v => { draft.reference.requireAuthors = v }, '作者'),
            chkIn(draft.reference.requireYear, { styleRefYear: '1' }, v => { draft.reference.requireYear = v }, '年份'),
            chkIn(draft.reference.requireTitle, { styleRefTitle: '1' }, v => { draft.reference.requireTitle = v }, '题名'),
            chkIn(draft.reference.requireSource, { styleRefSource: '1' }, v => { draft.reference.requireSource = v }, '来源'),
            chkIn(draft.citation.requireDoi, { styleRefDoi: '1' }, v => { draft.citation.requireDoi = v }, 'DOI'),
            chkIn(draft.citation.requirePageRange, { styleRefPages: '1' }, v => { draft.citation.requirePageRange = v }, '页码'),
          )),
        ))

        // ── 版式
        frag.appendChild(h('div', { class: 'wd-data-section-t' }, '版式（Word 导出与预览共用同一份 tokens）'))
        frag.appendChild(h('div', { class: 'wd-set-grid2' },
          mkField('纸张', selIn(draft.layout.page, [['A4', 'A4'], ['Letter', 'Letter']], { stylePageSel: '1' }, v => { draft.layout.page = v })),
          mkField('页边距 mm（上 / 下 / 左 / 右）', h('div', { class: 'wd-set-inline' },
            numIn(draft.layout.marginsMm.top, { styleMarginTop: '1' }, v => { draft.layout.marginsMm.top = v }, '0.1'),
            numIn(draft.layout.marginsMm.bottom, { styleMarginBottom: '1' }, v => { draft.layout.marginsMm.bottom = v }, '0.1'),
            numIn(draft.layout.marginsMm.left, { styleMarginLeft: '1' }, v => { draft.layout.marginsMm.left = v }, '0.1'),
            numIn(draft.layout.marginsMm.right, { styleMarginRight: '1' }, v => { draft.layout.marginsMm.right = v }, '0.1'),
          )),
        ))
        frag.appendChild(h('div', { class: 'wd-set-grid2' },
          mkField('正文字体（中文 / 西文）', h('div', { class: 'wd-set-inline' },
            textIn(draft.layout.body.eastAsia, { styleBodyEastAsia: '1' }, v => { draft.layout.body.eastAsia = v }),
            textIn(draft.layout.body.latin, { styleBodyLatin: '1' }, v => { draft.layout.body.latin = v }),
          )),
          mkField('正文排版', h('div', { class: 'wd-set-inline' },
            h('span', null, '字号'), numIn(draft.layout.body.sizePt, { styleBodySize: '1' }, v => { draft.layout.body.sizePt = v }, '0.5'), h('span', null, 'pt'),
            h('span', null, '行距'), numIn(draft.layout.body.lineHeight, { styleBodyLineHeight: '1' }, v => { draft.layout.body.lineHeight = v }, '0.1'), h('span', null, '倍'),
            h('span', null, '首行缩进'), numIn(draft.layout.body.firstLineIndentChars, { styleBodyIndent: '1' }, v => { draft.layout.body.firstLineIndentChars = v }, '1'), h('span', null, '字符'),
          )),
        ))
        frag.appendChild(h('div', { class: 'wd-set-grid2' },
          mkField('标题字体', h('div', { class: 'wd-set-inline' },
            textIn(draft.layout.heading.eastAsia, { styleHeadingEastAsia: '1' }, v => { draft.layout.heading.eastAsia = v }),
            textIn(draft.layout.heading.latin, { styleHeadingLatin: '1' }, v => { draft.layout.heading.latin = v }),
            chkIn(draft.layout.heading.bold, { styleHeadingBold: '1' }, v => { draft.layout.heading.bold = v }, '加粗'),
          )),
          mkField('标题字号 pt（H1 / H2 / H3）', h('div', { class: 'wd-set-inline' },
            numIn(draft.layout.heading.sizes.h1, { styleH1Size: '1' }, v => { draft.layout.heading.sizes.h1 = v }, '0.5'),
            numIn(draft.layout.heading.sizes.h2, { styleH2Size: '1' }, v => { draft.layout.heading.sizes.h2 = v }, '0.5'),
            numIn(draft.layout.heading.sizes.h3, { styleH3Size: '1' }, v => { draft.layout.heading.sizes.h3 = v }, '0.5'),
          )),
        ))
        frag.appendChild(h('div', { class: 'wd-set-stack' },
          chkIn(draft.layout.lineNumbers, { styleLineNumbers: '1' }, v => { draft.layout.lineNumbers = v }, 'Word 连续行号（英文期刊常见）'),
          chkIn(draft.layout.toc, { styleToc: '1' }, v => { draft.layout.toc = v }, '自动目录（Word TOC 域）'),
          chkIn(draft.layout.chapterPageBreak, { styleChapterPageBreak: '1' }, v => { draft.layout.chapterPageBreak = v }, '每章另起一页'),
          chkIn(draft.layout.referencesHanging, { styleRefsHanging: '1' }, v => { draft.layout.referencesHanging = v }, '参考文献悬挂缩进'),
        ))
        frag.appendChild(h('div', { class: 'wd-set-grid2' },
          mkField('表格样式', h('div', { class: 'wd-set-inline' },
            selIn(draft.tables.style, [['three-line', '三线表'], ['grid', '网格表']], { styleTableStyle: '1' }, v => { draft.tables.style = v }),
            chkIn(draft.tables.repeatHeaderRow, { styleTableRepeatHeader: '1' }, v => { draft.tables.repeatHeaderRow = v }, '表头跨页重复'),
          )),
          mkField('投稿与匿名', h('div', { class: 'wd-set-inline' },
            chkIn(draft.submission.anonymize, { styleAnonymize: '1' }, v => { draft.submission.anonymize = v }, '匿名评审（导出隐藏作者 / 单位 / 基金）'),
          )),
        ))
        frag.appendChild(mkField('投稿清单（每行一项，人工确认）', h('textarea', {
          class: 'wd-input wd-form-textarea', rows: 2, dataset: { styleChecklistInput: '1' },
          value: (draft.submission.requiredChecklist || []).join('\n'),
          onChange: e => { draft.submission.requiredChecklist = String(e.target.value || '').split(/\n/).map(s => s.trim()).filter(Boolean) },
        })))

        // ── 检查规则
        frag.appendChild(h('div', { class: 'wd-data-section-t' }, '检查规则开关与忽略词'))
        const disabledSet = new Set(draft.checks.disabled || [])
        const ruleGrid = h('div', { class: 'wd-style-rule-grid' }, ...Object.entries(AC_RULE_LABELS).map(([ruleId, label]) => h('label', { class: 'wd-set-check', title: ruleId }, h('input', {
          type: 'checkbox', checked: !disabledSet.has(ruleId), dataset: { styleRuleToggle: ruleId },
          onChange: e => {
            const next = new Set(draft.checks.disabled || [])
            if (e.target.checked) next.delete(ruleId); else next.add(ruleId)
            draft.checks.disabled = [...next]
          },
        }), ' ' + label)))
        frag.appendChild(ruleGrid)
        frag.appendChild(mkField('忽略词（每行一个；命中标题或说明的条目不报）', h('textarea', {
          class: 'wd-input wd-form-textarea', rows: 2, dataset: { styleIgnoreWordsInput: '1' },
          value: (draft.checks.ignoreWords || []).join('\n'),
          onChange: e => { draft.checks.ignoreWords = String(e.target.value || '').split(/\n/).map(s => s.trim()).filter(Boolean) },
        })))

        // ── 粘贴指南提取（放在最上面，作为最常用的开始方式）
        const guideSection = h('div', { class: 'wd-style-guide' })
        guideSection.appendChild(h('div', { class: 'wd-data-section-t' }, '从作者指南开始：粘贴文字 → AI 整理成投稿格式'))
        guideSection.appendChild(h('div', { class: 'wd-data-sub' }, '把期刊的作者须知、学校的论文格式要求或基金申报说明里有用的那段文字粘贴到这里；AI 会连同本地规则整理成下面的设置，整理完先核对，保存后才生效。网页请先把正文复制成文字，写作台不会自动抓取网页。'))
        const guideIn = h('textarea', {
          class: 'wd-input wd-form-textarea', rows: 4, dataset: { styleGuideText: '1' },
          placeholder: '把期刊的作者须知、学校的论文格式要求或基金申报说明粘贴到这里，例如：摘要 150–300 字，关键词 3–5 个，正文宋体小四，1.5 倍行距，首行缩进 2 字符……',
        })
        const extractBtn = h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { styleGuideExtract: '1' }, onClick: async e => {
          const btn = e.currentTarget
          const text = String(guideIn.value || '').trim()
          if (!text) { setStatus('请先粘贴作者指南文本', 'wd-err-text'); return }
          btn.disabled = true
          const old = btn.textContent
          btn.textContent = '提取中…'
          try {
            const m = S.ui.model || {}
            const r = await api(`/projects/${proj.id}/style-profile/extract`, { method: 'POST', body: { text, baseProfile: draft, provider: m.provider || '', model: m.model || '' }, timeout: 60000 })
            if (r && r.profile) {
              const keepChecks = draft.checks
              draft = normalizeStyleProfile(r.profile)
              draft.checks = keepChecks
              extractedNote = String(r.note || '')
              extractedFound = Array.isArray(r.found) ? r.found : []
              paint()
              setStatus(`已提取 ${extractedFound.length} 项：${extractedFound.join('、') || '无'}。${extractedNote}`, 'wd-form-hint')
            }
          } catch (err) {
            setStatus('提取失败：' + (err && err.message ? err.message : '未知错误'), 'wd-err-text')
          } finally { btn.disabled = false; btn.textContent = old }
        } }, ic('spark', 12), '整理成当前投稿格式（AI / 本地规则）')
        guideSection.appendChild(guideIn)
        guideSection.appendChild(h('div', { class: 'wd-set-actions', style: { justifyContent: 'flex-start', margin: '4px 0 6px' } }, extractBtn))
        if (extractedNote || extractedFound.length) {
          guideSection.appendChild(h('div', { class: 'wd-data-sub' }, `${extractedNote}${extractedFound.length ? ` 命中：${extractedFound.join('、')}。` : ''}`))
        }
        frag.appendChild(guideSection)

        const saveActions = h('div', { class: 'wd-set-actions' },
          h('button', { class: 'wd-btn wd-btn-primary', type: 'button', dataset: { styleProfileSaveBtn: '1' }, onClick: async e => {
            const btn = e.currentTarget
            btn.disabled = true
            setStatus('正在保存投稿格式…')
            try {
              const normalized = normalizeStyleProfile(draft)
              profiles[activeIndex] = normalized
              await styleProfileSaveToProject(normalized, '投稿格式已保存（Word 导出与投稿前检查都会使用这份）', profiles)
              draft = normalized
              paint()
              setStatus('投稿格式已保存', 'wd-ok-text')
            } catch (err) {
              setStatus((err && err.message) || '保存失败', 'wd-err-text')
            }
            btn.disabled = false
          } }, ic('check', 13), '保存并使用'),
          h('button', { class: 'wd-btn', type: 'button', onClick: () => { closeModal(true); if (typeof openProjectSettings === 'function') openProjectSettings() } }, '项目信息（作者 / 摘要 / 关键词）…'),
        )
        frag.appendChild(saveActions)

        // 常用入口只留「切换 / 指南整理 / 保存」；完整字段收进默认折叠的高级区块。
        const kids = Array.from(frag.children)
        const topNodes = new Set([kids.find(n => n.dataset && n.dataset.styleProfileIntro === '1'), summaryBox,
          kids.find(n => n.dataset && n.dataset.styleProfileLibrary === '1'), presetField, guideSection, saveActions].filter(Boolean))
        const detailNodes = kids.filter(n => !topNodes.has(n))
        const detailsEl = h('details', { class: 'wd-set-adv wd-style-full' },
          h('summary', null, '完整格式与检查设置（高级，通常不用改）'),
          h('div', { class: 'wd-style-full-body' }, ...detailNodes),
        )
        frag.replaceChildren(
          kids.find(n => n.dataset && n.dataset.styleProfileIntro === '1'),
          summaryBox,
          kids.find(n => n.dataset && n.dataset.styleProfileLibrary === '1'),
          presetField,
          guideSection,
          detailsEl,
          saveActions,
        )
      }

      function setStatus(text, cls = 'wd-form-hint') {
        status.textContent = text || ''
        status.className = cls || 'wd-form-hint'
      }
      paint()
      // status 节点挂到最前/最后：用一个包装层容纳可重绘的 frag + 固定 status
      return h('div', null, frag, h('div', { style: { marginTop: '8px' } }, status))
    }

    /* ───────────────────────── ④ 检查栏：规范检查分组 UI ───────────────────────── */

    function academicStateForProject() {
      const pid = S.data.project ? S.data.project.id : ''
      if (acUiState.projectId !== pid) {
        acUiState.projectId = pid
        acUiState.ignored = {}
        acUiState.collapsed = {}
        acUiState.checked = {}
      }
      return acUiState
    }

    function acIssueKey(it) { return `${it.ruleId}|${it.title}|${it.location || ''}` }

    function runClientAcademicChecks(profileOverride) {
      if (!S.data.project) return null
      try {
        const profile = profileOverride || styleProfileActive()
        const res = runAcademicChecks({
          project: S.data.project,
          chapters: S.data.outline || [],
          notes: S.data.notes || [],
          refs: S.data.refs || [],
          profile,
        })
        const st = academicStateForProject()
        const visible = res.issues.filter(it => !st.ignored[acIssueKey(it)])
        const groups = res.groups.map(g => ({ ...g, items: g.items.filter(it => !st.ignored[acIssueKey(it)]) })).filter(g => g.items.length)
        const counts = { block: 0, warn: 0, info: 0, total: visible.length }
        for (const it of visible) counts[it.severity] = (counts[it.severity] || 0) + 1
        return { ...res, issues: visible, groups, counts, hiddenCount: res.issues.length - visible.length }
      } catch (e) {
        return { error: (e && e.message) || String(e), issues: [], groups: [], counts: { block: 0, warn: 0, info: 0, total: 0 }, summary: {}, labels: {} }
      }
    }

    function acSeverityIcon(sev) {
      return h('span', { class: 'wd-ac-sev ' + (AC_SEV_CLASS[sev] || 'is-info'), title: { block: '阻塞', warn: '提醒', info: '提示' }[sev] || '提示', 'aria-label': ({ block: '阻塞', warn: '提醒', info: '提示' }[sev] || '提示') }, sev === 'block' ? '!' : sev === 'warn' ? '▲' : 'i')
    }

    async function acIgnoreRule(it) {
      const p = styleProfileActive()
      if (!p) return
      const next = normalizeStyleProfile(p)
      next.checks.disabled = [...new Set([...(next.checks.disabled || []), it.ruleId])]
      try {
        await styleProfileSaveToProject(next, `已忽略规则：${AC_RULE_LABELS[it.ruleId] || it.ruleId}（可在 设置 → 当前项目 → 投稿格式 重新开启）`)
      } catch (e) { toast('保存失败：' + ((e && e.message) || '未知错误'), 'err') }
    }

    function acIssueAction(it, opts = {}) {
      const st = academicStateForProject()
      if (it.action === 'project-settings') return () => { closeModal(true); if (typeof openSettingsPanel === 'function') openSettingsPanel('project-info') }
      if (it.action === 'style-profile') return () => { closeModal(true); if (typeof openSettingsPanel === 'function') openSettingsPanel('style-profile') }
      if (it.action === 'refs') return () => {
        if (opts.onModalClose) opts.onModalClose()
        if (S.ui.mode === 'body') { S.ui.bodyRightTab = 'refs'; if (rootEl && rootEl.querySelector('[data-region="body-checks"]')) refreshRegion('body-checks'); else render() }
        else if (typeof openSettingsPanel === 'function') openSettingsPanel('project-info')
      }
      if (it.action === 'export-preview') return () => { closeModal(true); if (typeof openExportModal === 'function') openExportModal({ scope: 'all' }) }
      if (it.action === 'text-lint') return () => { if (typeof openTextLintModal === 'function') openTextLintModal() }
      if (it.action === 'checklist' || it.sectionKey) return null
      if (it.action === 'locate' && it.chapterId) return () => {
        if (opts.onModalClose) opts.onModalClose()
        if (S.ui.mode === 'body') {
          if (typeof bodyJumpTo === 'function') bodyJumpTo(it.chapterId)
        } else {
          try { selectChapter(it.chapterId) } catch { /* ignore */ }
        }
      }
      if (it.action === 'locate') return () => { if (opts.onModalClose) opts.onModalClose(); if (S.ui.mode === 'body') toast('问题位于全稿范围，请滚动全文或按章节查看'); else if (typeof selectAdjacentChapter !== 'function') toast('请到 ④ 全文检查中定位') }
      return null
    }

    function acIssueRow(it, opts = {}) {
      const compact = !!opts.compact
      const st = academicStateForProject()
      const isCheck = it.action === 'checklist' || it.sectionKey
      const checked = !!st.checked[it.ruleId]
      const action = acIssueAction(it, opts)
      return h('div', { class: 'wd-ac-issue ' + (AC_SEV_CLASS[it.severity] || 'is-info') + (compact ? ' is-compact' : ''), dataset: { acRule: it.ruleId } },
        acSeverityIcon(it.severity),
        h('div', { class: 'wd-ac-issue-main' },
          h('div', { class: 'wd-ac-issue-title' }, it.title),
          it.location ? h('div', { class: 'wd-ac-issue-loc' }, it.location) : null,
          !compact && it.detail ? h('div', { class: 'wd-ac-issue-detail' }, it.detail) : null,
        ),
        h('div', { class: 'wd-ac-issue-actions' },
          isCheck ? h('label', { class: 'wd-ac-checkmark', title: '人工确认项' }, h('input', { type: 'checkbox', checked, onChange: e => { st.checked[it.ruleId] = e.target.checked } }), ' 已确认') : null,
          action ? h('button', { class: 'wd-linkbtn', type: 'button', dataset: { acAct: 'locate' }, onClick: action }, '定位') : null,
          !opts.noIgnore ? h('button', { class: 'wd-linkbtn', type: 'button', title: '忽略这一条（仅本次会话）', onClick: () => { st.ignored[acIssueKey(it)] = true; if (opts.rerender) opts.rerender() } }, '忽略') : null,
          !opts.noIgnore ? h('button', { class: 'wd-linkbtn', type: 'button', title: `在投稿格式里关闭这条规则（${it.ruleId}）`, onClick: () => acIgnoreRule(it) }, '忽略本规则') : null,
        ),
      )
    }

    function openAcademicChecksModal(initialGroup) {
      if (!S.data.project) return
      let filter = initialGroup || 'all'
      const box = h('div', { class: 'wd-ac-modal' })
      const paint = () => {
        const res = runClientAcademicChecks()
        if (!res || res.error) { box.replaceChildren(h('div', { class: 'wd-err-text' }, '规范检查失败：' + ((res && res.error) || '未知错误'))); return }
        const defs = [['all', `全部 ${res.counts.total}`], ...res.groups.map(g => [g.key, `${g.label} ${g.items.length}`])]
        const seg = h('div', { class: 'wd-seg', role: 'group', 'aria-label': '按维度筛选规范检查' }, ...defs.map(([k, label]) => h('button', {
          class: 'wd-seg-btn' + (filter === k ? ' on' : ''), type: 'button', 'aria-pressed': filter === k ? 'true' : 'false',
          onClick: () => { filter = k; paint() },
        }, label)))
        const profile = res.profile || styleProfileActive() || {}
        const head = h('div', { class: 'wd-ac-modal-head' },
          h('div', { class: 'wd-ac-modal-sum' }, `投稿格式：${profile.name || '未命名'} · 阻塞 ${res.counts.block || 0} · 提醒 ${res.counts.warn || 0} · 提示 ${res.counts.info || 0}`),
          h('span', { class: 'grow' }),
          seg,
        )
        const groups = filter === 'all' ? res.groups : res.groups.filter(g => g.key === filter)
        const list = h('div', { class: 'wd-ac-modal-list' },
          groups.length ? groups.map(g => h('div', { class: 'wd-ac-group' },
            h('div', { class: 'wd-ac-group-h' }, h('span', null, g.label), h('span', { class: 'wd-side-count' }, String(g.items.length))),
            h('div', { class: 'wd-ac-group-list' }, g.items.map(it => acIssueRow(it, { rerender: paint, onModalClose: () => closeModal(true) }))),
          )) : h('div', { class: 'wd-side-ok' }, ic('check', 12), h('span', null, '当前筛选下没有问题')),
        )
        box.replaceChildren(head, list)
      }
      paint()
      showModal({
        title: '规范检查（只读 · 不调用 AI）',
        width: 860,
        content: box,
        footer: [
          h('button', { class: 'wd-btn wd-btn-sm', type: 'button', onClick: () => { closeModal(true); if (typeof openSettingsPanel === 'function') openSettingsPanel('style-profile') } }, ic('settings', 12), '编辑投稿格式…'),
          h('span', { class: 'grow' }),
          h('button', { class: 'wd-btn', type: 'button', onClick: () => { paint(); if (rootEl && rootEl.querySelector('[data-region="body-checks"]')) refreshRegion('body-checks') } }, ic('refresh', 13), '重新检查'),
          h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, '关闭'),
        ],
      })
    }

    /** ④ 全文检查栏内的「规范检查」区块（按维度折叠、可定位 / 忽略 / 改规则）。 */
    function renderAcademicChecksBlock() {
      if (!S.data.project) return null
      const res = runClientAcademicChecks()
      if (!res || res.error) {
        return h('div', { class: 'wd-side-section wd-ac-block', dataset: { region: 'academic' } },
          h('div', { class: 'wd-side-section-h' }, ic('warn', 12), h('span', null, '规范检查')),
          h('div', { class: 'wd-side-issue' }, '规范检查暂时不可用：' + ((res && res.error) || '未知错误')),
        )
      }
      const profile = res.profile || styleProfileActive() || {}
      const st = academicStateForProject()
      const head = h('div', { class: 'wd-side-section-h wd-ac-head' },
        h('span', null, '规范检查'),
        h('span', { class: 'wd-side-count' + (res.counts.total ? ' is-warn' : '') }, String(res.counts.total)),
        h('span', { class: 'grow' }),
        h('button', { class: 'wd-linkbtn', type: 'button', title: '编辑项目投稿格式（预设 / 字段 / 规则开关 / 粘贴指南提取）', onClick: () => { if (typeof openSettingsPanel === 'function') openSettingsPanel('style-profile') } }, '投稿格式'),
        h('button', { class: 'wd-linkbtn', type: 'button', title: '按类别查看全部规范检查问题', onClick: () => openAcademicChecksModal('all') }, '查看全部'),
      )
      const kids = [head,
        h('div', { class: 'wd-ac-profile-line', title: styleProfileSummaryLine(profile) }, `${profile.name || '未命名投稿格式'} · ${profile.genre || ''} · 阻塞 ${res.counts.block || 0} · 提醒 ${res.counts.warn || 0} · 提示 ${res.counts.info || 0}${res.hiddenCount ? ` · 已忽略 ${res.hiddenCount}` : ''}`),
      ]
      if (!res.groups.length) {
        kids.push(h('div', { class: 'wd-side-ok' }, ic('check', 12), h('span', null, '投稿格式下的结构、引文、格式与投稿清单检查均无问题')))
      } else {
        for (const g of res.groups) {
          const collapsed = !!st.collapsed[g.key]
          const showAll = !!st.collapsed['__all_' + g.key]
          const items = showAll ? g.items : g.items.slice(0, 3)
          kids.push(h('div', { class: 'wd-ac-group' + (collapsed ? ' is-collapsed' : ''), dataset: { acGroup: g.key } },
            h('button', { class: 'wd-ac-group-h', type: 'button', 'aria-expanded': String(!collapsed), onClick: () => { st.collapsed[g.key] = !collapsed; refreshRegion('body-checks') } },
              ic(collapsed ? 'right' : 'down', 10),
              h('span', null, g.label),
              h('span', { class: 'wd-side-count' + (g.items.some(x => x.severity === 'block') ? ' is-warn' : '') }, String(g.items.length)),
            ),
            collapsed ? null : h('div', { class: 'wd-ac-group-list' },
              items.map(it => acIssueRow(it, { compact: true, onModalClose: () => closeModal(true), rerender: () => refreshRegion('body-checks') })),
              g.items.length > 3 ? h('button', { class: 'wd-linkbtn wd-ac-more', type: 'button', onClick: () => { st.collapsed['__all_' + g.key] = !showAll; refreshRegion('body-checks') } }, showAll ? '收起' : `展开本组全部 ${g.items.length} 条`) : null,
            ),
          ))
        }
      }
      return h('div', { class: 'wd-side-section wd-ac-block', dataset: { region: 'academic' }, 'data-region': 'academic' }, kids)
    }

    /* ───────────────────────── #12 Word 版式近似预览 ───────────────────────── */

    function wordPreviewTokensCss(tokens) {
      const mmPx = mm => Math.round(Number(mm || 0) * 96 / 25.44)
      const ptPx = pt => Math.round(Number(pt || 0) * 96 / 72 * 10) / 10
      const bodyFont = `${tokens.body.eastAsia || '宋体'}, ${tokens.body.latin || 'Times New Roman'}, serif`
      const headingFont = `${tokens.heading.eastAsia || '黑体'}, ${tokens.body.latin || 'Times New Roman'}, sans-serif`
      return {
        mmPx, ptPx, bodyFont, headingFont,
        pageStyle: {
          width: '100%', maxWidth: tokens.page.cssW + 'px', margin: '0 auto', background: '#fff', color: '#111',
          padding: `${mmPx(tokens.marginsMm.top)}px ${mmPx(tokens.marginsMm.right)}px ${mmPx(tokens.marginsMm.bottom)}px ${mmPx(tokens.marginsMm.left)}px`,
          boxShadow: '0 2px 18px rgba(0,0,0,.16)', border: '1px solid rgba(0,0,0,.12)',
          fontFamily: bodyFont, fontSize: ptPx(tokens.body.sizePt) + 'px', lineHeight: String(tokens.body.lineHeight || 1.5),
          position: 'relative',
        },
        headingStyle: level => ({
          fontFamily: headingFont, fontWeight: tokens.heading.bold ? 700 : 400,
          fontSize: ptPx(((tokens.heading.sizesPt && tokens.heading.sizesPt[level]) || 12)) + 'px',
          lineHeight: '1.35', margin: level === 1 ? '0 0 14px' : '18px 0 8px',
        }),
      }
    }

    function renderWordPreviewBlock(blk, tk, tokens) {
      if (blk.type === 'h') {
        const lvl = Math.max(1, Math.min(6, Number(blk.level) || 1))
        return h('h' + Math.min(6, lvl), { style: tk.headingStyle(lvl) }, blk.text || '')
      }
      if (blk.type === 'li') return h('div', { style: { paddingLeft: '1.6em', textIndent: '-1.2em', margin: '2px 0' } }, `${blk.ordered ? (blk.index || 1) + '.' : '•'} ${blk.text || ''}`)
      if (blk.type === 'quote') return h('blockquote', { style: { margin: '8px 0', padding: '2px 12px', borderLeft: '3px solid #bbb', color: '#333' } }, blk.text || '')
      if (blk.type === 'code') return h('pre', { style: { fontFamily: 'Consolas, monospace', fontSize: '11px', background: '#f5f5f5', padding: '8px', borderRadius: '4px', whiteSpace: 'pre-wrap' } }, blk.text || '')
      if (blk.type === 'table') {
        const rows = Array.isArray(blk.rows) ? blk.rows : []
        const three = tokens.tableStyle === 'three-line'
        return h('table', { style: { width: '100%', borderCollapse: 'collapse', margin: '10px auto', fontSize: '0.92em', borderTop: three ? '2px solid #111' : '1px solid #999', borderBottom: three ? '2px solid #111' : '1px solid #999' } },
          ...rows.map((r, ri) => h('tr', { style: {} }, ...r.map(c => h(ri === 0 ? 'th' : 'td', {
            style: {
              padding: '4px 6px', textAlign: 'left', fontWeight: ri === 0 ? 600 : 400,
              border: three ? 'none' : '1px solid #bbb',
              borderBottom: three && ri === 0 ? '1px solid #111' : undefined,
              background: three ? 'transparent' : (ri === 0 ? '#f2f2f2' : undefined),
            },
          }, c || '')))),
        )
      }
      const indent = tokens.body.firstLineIndentChars > 0 ? { textIndent: `${tokens.body.firstLineIndentChars}em` } : {}
      return h('p', { style: { margin: '0 0 0.45em', textAlign: tokens.body.align === 'left' ? 'left' : 'justify', ...indent, whiteSpace: 'pre-wrap' } }, blk.text || '')
    }

    function renderWordLayoutPreviewContent(result) {
      const tokens = result.tokens || {}
      const tk = wordPreviewTokensCss(tokens)
      const warnings = Array.isArray(result.warnings) ? result.warnings : []
      const issues = result.issues || {}
      const issueLine = `导出前检查：阻塞 ${issues.block || 0} · 提醒 ${issues.warn || 0} · 提示 ${issues.info || 0}`
      const head = h('div', { class: 'wd-wp-head' },
        h('div', null,
          h('b', null, `Word 版式近似预览 · ${result.profileName || (result.profile && result.profile.name) || '当前规范'}`),
          ` · ${result.chapterCount || 0} 节 · 参考文献 ${result.referenceCount || 0} 条 · ${issueLine}`,
        ),
        h('div', { class: 'wd-wp-hint' }, '纸张与字体按同一份 layoutTokens 渲染；分页、表格换行与脚注位置由 Word 排版引擎最终决定。'),
      )
      if (warnings.length) {
        head.appendChild(h('ul', { class: 'wd-wp-warnings' }, ...warnings.map(w => h('li', null, w))))
      }
      const sheet = h('div', { class: 'wd-wp-sheet-wrap' },
        h('div', { class: 'wd-wp-sheet', style: tk.pageStyle },
          tokens.lineNumbers ? h('div', { class: 'wd-wp-linenums', style: { fontSize: tk.ptPx(9) + 'px' } }, '1\n2\n3\n4\n5\n6\n7\n8\n9\n10\n11\n12') : null,
          result.frontMatter && !(result.frontMatter.anonymize) ? h('div', { style: { marginBottom: '16px', paddingBottom: '10px', borderBottom: '1px solid #ddd' } },
            result.frontMatter.author ? h('div', { style: { textAlign: 'center', marginBottom: '4px' } }, result.frontMatter.author + (result.frontMatter.affiliation ? ' · ' + result.frontMatter.affiliation : '')) : null,
            result.frontMatter.abstract ? h('p', { style: { margin: '6px 0', fontSize: '0.92em' } }, `${result.frontMatter.abstractLabel || '摘要'}：${result.frontMatter.abstract}`) : null,
            result.frontMatter.keywords ? h('p', { style: { margin: '4px 0', fontSize: '0.92em' } }, `关键词：${result.frontMatter.keywords}`) : null,
          ) : null,
          ...(Array.isArray(result.blocks) ? result.blocks : []).map(b => renderWordPreviewBlock(b, tk, tokens)),
          tokens.toc ? h('div', { style: { margin: '14px 0', padding: '8px 10px', border: '1px dashed #bbb', fontSize: '0.9em', color: '#555' } }, '［自动目录 TOC 域：在 Word 中右键目录 →「更新域」生成带页码目录］') : null,
          h('div', { style: { marginTop: '18px', paddingTop: '6px', borderTop: '1px solid #ccc', fontSize: '0.85em', color: '#555', textAlign: 'center' } }, '— 1 —（页脚页码）'),
        ),
      )
      return h('div', { class: 'wd-wp' }, head, sheet)
    }

    function openWordLayoutPreviewModal(result) {
      showModal({
        title: 'Word 版式预览（近似样张）',
        width: 900,
        content: renderWordLayoutPreviewContent(result),
        footer: [
          h('span', { class: 'wd-form-hint', style: { marginRight: 'auto' } }, '确认真实分页与字体请在 Word / Pages 中打开最终 DOCX。'),
          h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, '关闭'),
        ],
      })
    }
