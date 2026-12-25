    /* ───────────────────────── #11 / #12 导出格式（Style Profile）与学术检查 ─────────────────────────
     * 规则引擎与预设来自 src/shared/academic-checks.js / style-profiles.js（构建时拼入同一闭包）。
     * 项目设置 → 规范与引用：编辑 / 预设 / 导入导出 / 粘贴指南提取。
     * ④ 全文右栏「检查」：规范检查分组列表（只读历史能力），可定位、忽略。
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


    function styleProfileActive() {
      try {
        const proj = S.data.project || {}
        // #8 应用设置：项目没有显式保存导出格式时，可使用应用默认预设（否则按项目体裁自动推导）
        if (!proj.styleProfile) {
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

    async function styleProfileSaveToProject(profile, okMsg = '导出格式已保存') {
      const proj = S.data.project
      if (!proj) return null
      const normalized = normalizeStyleProfile(profile)
      const r = await api(`/projects/${proj.id}`, { method: 'PATCH', body: { styleProfile: normalized } })
      const fresh = r && r.project
      if (fresh) {
        S.data.project = { ...S.data.project, ...fresh }
        if (Array.isArray(S.data.projects)) S.data.projects = S.data.projects.map(x => x && x.id === proj.id ? { ...x, ...fresh } : x)
      }
      const cur = styleProfileActive()
      if (cur) S.transient.acUiState.profileName = cur.name || ''
      if (okMsg) toast(okMsg)
      try { if (rootEl && rootEl.querySelector('[data-region="body-checks"]')) refreshRegion('body-checks') } catch { /* ignore */ }
      return S.data.project
    }

    const STYLE_RULE_GROUPS = [
      ['structure', '结构与篇幅'], ['citations', '引文与参考文献'], ['format', '格式与规范'], ['language', '文字与用词'], ['submission', '投稿清单'],
    ]

    /** 当前项目 → 导出格式：只控制 Word 导出的文稿样式，不再承载投稿要求。 */
    function buildStyleProfileSettingsTab() {
      const proj = S.data.project
      const frag = h('div', { class: 'wd-set-tab wd-style-tab wd-export-format' })
      if (!proj) {
        frag.appendChild(h('div', { class: 'wd-data-note' }, ic('warn', 14), h('span', null, '当前没有打开写作项目；请先进入项目再配置导出格式。')))
        return frag
      }
      let draft = normalizeStyleProfile(styleProfileActive() || {})
      let saveTimer = 0
      let saveBusy = false
      let saveAgain = false
      const status = h('div', { class: 'wd-form-hint wd-export-format-status' }, '所有更改自动保存')

      async function saveNow() {
        clearTimeout(saveTimer)
        saveTimer = 0
        if (!S.data.project || S.data.project.id !== proj.id) return
        if (saveBusy) { saveAgain = true; return }
        saveBusy = true
        status.className = 'wd-form-hint'
        status.textContent = '正在保存导出格式…'
        try {
          await styleProfileSaveToProject(normalizeStyleProfile(draft), '')
          { try { applyAppearance() } catch { /* ignore */ } }
          status.className = 'wd-form-hint'
          status.textContent = '所有更改自动保存'
        } catch (e) {
          status.className = 'wd-err-text'
          status.textContent = '保存失败：' + ((e && e.message) || String(e))
        }
        saveBusy = false
        if (saveAgain) { saveAgain = false; await saveNow() }
      }
      const commit = () => { clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 500) }

      function paint() {
        frag.replaceChildren()
        frag.appendChild(h('div', { class: 'wd-set-note wd-export-format-intro', dataset: { exportFormatIntro: '1' } },
          '只设置 Word 导出样式（字体、版式、引用、注释），不改正文。'))

        const set = fn => { fn(); commit() }
        const textIn = (value, dataset, apply) => {
          const el = h('input', { class: 'wd-input', value: value == null ? '' : String(value), dataset })
          el.addEventListener('change', () => set(() => apply(el.value)))
          return el
        }
        const numIn = (value, dataset, apply, opts = {}) => {
          const el = h('input', { class: 'wd-input wd-input-num', type: 'number', step: opts.step || '0.1', value: value == null ? '' : String(value), dataset, style: { maxWidth: '150px' } })
          el.addEventListener('change', () => set(() => apply(Number(el.value) || 0)))
          return el
        }
        const chkIn = (checked, dataset, apply, label) => {
          const el = h('input', { type: 'checkbox', checked: !!checked, dataset })
          el.addEventListener('change', () => set(() => apply(!!el.checked)))
          return h('label', { class: 'wd-set-check' }, el, ' ' + label)
        }
        const selIn = (value, options, dataset, apply) => {
          const el = h('select', { class: 'wd-input', dataset })
          for (const [k, label] of options) el.appendChild(h('option', { value: k }, label))
          el.value = value
          el.addEventListener('change', () => set(() => apply(el.value)))
          return el
        }
        const field = (label, node, hint) => h('div', { class: 'wd-set-field' }, h('label', null, label), node, hint ? h('div', { class: 'wd-data-sub' }, hint) : null)
        const sec = (title, nodes) => h('section', { class: 'wd-set-sec' }, h('div', { class: 'wd-set-sec-t' }, title), nodes)

        const presetSel = selIn(draft.basedOn, STYLE_PRESETS.map(p => [p.id, p.label]), { stylePresetSel: '1' }, v => {
          draft = normalizeStyleProfile({ basedOn: v })
          paint()
        })
        const presetHint = (STYLE_PRESETS.find(p => p.id === draft.basedOn) || {}).desc || ''
        frag.appendChild(field('文稿形式', presetSel, presetHint + ' 下方可继续微调，更改自动保存。'))

        const styleSel = selIn(draft.citation.style === 'apa' ? 'apa' : 'gb7714', [['gb7714', 'GB/T 7714-2015（顺序编码）'], ['apa', 'APA 7（著者-出版年）']], { styleCitationSel: '1' }, v => {
          draft.citation.style = v
          draft.citation.inText = v === 'apa' ? 'author-date' : 'numeric'
        })
        const notesSel = selIn(['footnote', 'endnote', 'none'].includes(draft.notes.style) ? draft.notes.style : 'footnote', [['footnote', '脚注（页下注）'], ['endnote', '尾注'], ['none', '不导出注释']], { styleNotesSel: '1' }, v => { draft.notes.style = v })
        const numSel = selIn(['continuous', 'chapter'].includes(draft.notes.numbering) ? draft.notes.numbering : 'continuous', [['continuous', '全篇连续编号'], ['chapter', '每章重新编号']], { styleNotesNumberingSel: '1' }, v => { draft.notes.numbering = v })

        frag.appendChild(sec('引用与注释', [
          h('div', { class: 'wd-set-grid2' }, field('引用样式', styleSel), field('注释方式', notesSel)),
          h('div', { class: 'wd-set-grid2' }, field('注释编号', numSel)),
        ]))

        frag.appendChild(sec('页面与版式', [
          h('div', { class: 'wd-set-grid2' },
            field('纸张', selIn(draft.layout.page, [['A4', 'A4'], ['Letter', 'Letter']], { stylePageSel: '1' }, v => { draft.layout.page = v })),
            field('页边距 mm（上 / 下 / 左 / 右）', h('div', { class: 'wd-set-inline' },
              numIn(draft.layout.marginsMm.top, { styleMarginTop: '1' }, v => { draft.layout.marginsMm.top = v }),
              numIn(draft.layout.marginsMm.bottom, { styleMarginBottom: '1' }, v => { draft.layout.marginsMm.bottom = v }),
              numIn(draft.layout.marginsMm.left, { styleMarginLeft: '1' }, v => { draft.layout.marginsMm.left = v }),
              numIn(draft.layout.marginsMm.right, { styleMarginRight: '1' }, v => { draft.layout.marginsMm.right = v }),
            )),
          ),
          h('div', { class: 'wd-set-grid2' },
            field('正文字体（中文 / 西文）', h('div', { class: 'wd-set-inline' },
              textIn(draft.layout.body.eastAsia, { styleBodyEastAsia: '1' }, v => { draft.layout.body.eastAsia = v }),
              textIn(draft.layout.body.latin, { styleBodyLatin: '1' }, v => { draft.layout.body.latin = v }),
            )),
            field('正文排版', h('div', { class: 'wd-set-inline' },
              h('span', null, '字号'), numIn(draft.layout.body.sizePt, { styleBodySize: '1' }, v => { draft.layout.body.sizePt = v }, { step: '0.5' }), h('span', null, 'pt'),
              h('span', null, '行距'), numIn(draft.layout.body.lineHeight, { styleBodyLineHeight: '1' }, v => { draft.layout.body.lineHeight = v }), h('span', null, '倍'),
              h('span', null, '首行缩进'), numIn(draft.layout.body.firstLineIndentChars, { styleBodyIndent: '1' }, v => { draft.layout.body.firstLineIndentChars = v }, { step: '1' }), h('span', null, '字符'),
            )),
          ),
        ]))

        const flags = h('div', { class: 'wd-set-stack' },
          chkIn(draft.layout.lineNumbers, { styleLineNumbers: '1' }, v => { draft.layout.lineNumbers = v }, '连续行号'),
          chkIn(draft.layout.toc, { styleToc: '1' }, v => { draft.layout.toc = v }, '自动目录（Word TOC 域）'),
          chkIn(draft.layout.chapterPageBreak, { styleChapterPageBreak: '1' }, v => { draft.layout.chapterPageBreak = v }, '每章另起一页'),
          chkIn(draft.layout.referencesHanging, { styleRefsHanging: '1' }, v => { draft.layout.referencesHanging = v }, '参考文献悬挂缩进'),
          chkIn(draft.submission.anonymize, { styleAnonymize: '1' }, v => { draft.submission.anonymize = v }, '匿名导出（隐藏作者 / 单位 / 基金）'),
        )
        frag.appendChild(sec('常用选项', [flags]))

        const tableRepeat = h('input', { type: 'checkbox', checked: draft.tables.repeatHeaderRow !== false, dataset: { styleTableRepeatHeader: '1' }, onChange: e => set(() => { draft.tables.repeatHeaderRow = !!e.target.checked }) })
        frag.appendChild(h('details', { class: 'wd-set-adv wd-export-format-more' },
          h('summary', null, '更多排版设置（标题、表格）'),
          h('div', { class: 'wd-style-full-body' },
            h('div', { class: 'wd-set-grid2' },
              field('标题字体（中文 / 西文）', h('div', { class: 'wd-set-inline' },
                textIn(draft.layout.heading.eastAsia, { styleHeadingEastAsia: '1' }, v => { draft.layout.heading.eastAsia = v }),
                textIn(draft.layout.heading.latin, { styleHeadingLatin: '1' }, v => { draft.layout.heading.latin = v }),
                chkIn(draft.layout.heading.bold, { styleHeadingBold: '1' }, v => { draft.layout.heading.bold = v }, '加粗'),
              )),
              field('标题字号 pt（H1 / H2 / H3）', h('div', { class: 'wd-set-inline' },
                numIn(draft.layout.heading.sizes.h1, { styleH1Size: '1' }, v => { draft.layout.heading.sizes.h1 = v }, { step: '0.5' }),
                numIn(draft.layout.heading.sizes.h2, { styleH2Size: '1' }, v => { draft.layout.heading.sizes.h2 = v }, { step: '0.5' }),
                numIn(draft.layout.heading.sizes.h3, { styleH3Size: '1' }, v => { draft.layout.heading.sizes.h3 = v }, { step: '0.5' }),
              )),
            ),
            h('div', { class: 'wd-set-grid2' },
              field('表格样式', selIn(draft.tables.style, [['three-line', '三线表'], ['grid', '网格表']], { styleTableStyle: '1' }, v => { draft.tables.style = v })),
              field('表头跨页重复', h('label', { class: 'wd-set-check' }, tableRepeat, ' 重复表头')),
            ),
          ),
        ))

        frag.appendChild(h('div', { class: 'wd-set-actions', style: { justifyContent: 'flex-start', flexWrap: 'wrap', marginTop: '10px' } },
          h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { styleResetPreset: '1' }, onClick: () => {
            draft = normalizeStyleProfile({ basedOn: draft.basedOn })
            paint()
            commit()
          } }, '恢复此文稿形式的默认值'),
        ))
      }

      paint()
      return h('div', null, frag, h('div', { style: { marginTop: '8px' } }, status))
    }

    /* ───────────────────────── ④ 检查栏：规范检查分组 UI ───────────────────────── */

    function academicStateForProject() {
      const pid = S.data.project ? S.data.project.id : ''
      if (S.transient.acUiState.projectId !== pid) {
        S.transient.acUiState.projectId = pid
        S.transient.acUiState.ignored = {}
        S.transient.acUiState.collapsed = {}
        S.transient.acUiState.checked = {}
      }
      return S.transient.acUiState
    }

    function acIssueKey(it) { return `${it.ruleId}|${it.title}|${it.location || ''}` }

    function runClientAcademicChecks(profileOverride, opts = {}) {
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
        for (const it of res.issues) it.revisionStatus = revisionStatusOfAcademic(it)
        const st = academicStateForProject()
        const hidden = it => !!st.ignored[acIssueKey(it)] || revisionIsHandledStatus(it.revisionStatus)
        const visible = res.issues.filter(it => !hidden(it))
        if (opts && opts.includeHandled) return { ...res, allIssues: res.issues, hiddenCount: res.issues.length - visible.length }
        const groups = res.groups.map(g => ({ ...g, items: g.items.filter(it => !hidden(it)) })).filter(g => g.items.length)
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

    function acIssueAction(it, opts = {}) {
      const st = academicStateForProject()
      if (it.action === 'project-settings') return () => { closeModal(true); openSettingsPanel('project-info') }
      if (it.action === 'style-profile') return () => { closeModal(true); openSettingsPanel('style-profile') }
      if (it.action === 'refs') return () => {
        if (opts.onModalClose) opts.onModalClose()
        if (S.ui.mode === 'body') { S.ui.bodyRightTab = 'refs'; if (rootEl && rootEl.querySelector('[data-region="body-checks"]')) refreshRegion('body-checks'); else render() }
        else openSettingsPanel('project-info')
      }
      if (it.action === 'export-preview') return () => { closeModal(true); openExportModal({ scope: 'all' }) }
      if (it.action === 'text-lint') return () => { openTextLintModal() }
      if (it.action === 'checklist' || it.sectionKey) return null
      if (it.action === 'locate' && it.chapterId) return () => {
        if (opts.onModalClose) opts.onModalClose()
        if (S.ui.mode === 'body') {
          bodyJumpTo(it.chapterId)
        } else {
          try { selectChapter(it.chapterId) } catch { /* ignore */ }
        }
      }
      if (it.action === 'locate') return () => { if (opts.onModalClose) opts.onModalClose(); if (S.ui.mode === 'body') toast('问题位于全稿范围，请滚动全稿或按章节查看') }
      return null
    }

    const AC_SEV_TEXT = { block: '阻塞 · 导出前必须处理', warn: '提醒 · 建议定稿前处理', info: '提示 · 供核对' }
    const AC_ACT_LABEL = {
      'project-settings': '去项目信息',
      'style-profile': '去导出格式',
      'refs': '去文献池',
      'export-preview': '打开导出预览',
      'text-lint': '打开文字体检',
    }
    const AC_ACT_HINT = {
      'project-settings': '去 设置 → 项目信息 修改',
      'style-profile': '去 设置 → 导出格式 修改',
      'refs': '去 ④ 全稿右栏「文献」处理',
      'export-preview': '去 导出预览 核对',
      'text-lint': '用上方「本机文字体检」逐条定位',
      'checklist': '核对无误后勾选「已核对这一项」',
      'locate': '全稿范围问题，请在正文中通读确认',
    }

    /** 行尾快捷按钮文案：能直接定位的写「定位」，其余只作说明的不重复按钮（避免和「查看」混淆）。 */
    function acIssueActionLabel(it) {
      if (it.action === 'locate') return it.chapterId ? '定位' : ''
      if (it.action === 'checklist' || it.sectionKey) return ''
      return AC_ACT_LABEL[it.action] || ''
    }

    /** 问题说明弹窗：只读提示类问题不强行“一键修复”，讲清是什么、为什么、去哪里改，再给去处按钮或人工确认勾选。 */
    function openAcademicIssueDetail(it, opts = {}) {
      const st = academicStateForProject()
      const isCheck = it.action === 'checklist' || !!it.sectionKey
      const actionLabel = acIssueActionLabel(it)
      const runAction = actionLabel ? acIssueAction(it, opts) : null
      const groupLabel = (typeof AC_GROUP_LABEL === 'object' && AC_GROUP_LABEL && AC_GROUP_LABEL[it.group]) || ''
      const detail = String(it.detail || '').trim() || '这一条是只读提示，不需要在写作台里逐项修改，定稿前核对即可。'
      const hintText = AC_ACT_HINT[it.action] || ''
      const confirmChk = isCheck
        ? h('label', { class: 'wd-ac-detail-check' },
            h('input', { type: 'checkbox', checked: !!st.checked[it.ruleId], onChange: e => { st.checked[it.ruleId] = !!e.target.checked; if (opts.rerender) opts.rerender() } }),
            ' 已核对这一项')
        : null
      showModal({
        title: groupLabel ? `规范检查 · ${groupLabel}` : '规范检查',
        width: 520,
        content: h('div', { class: 'wd-ac-detail', dataset: { acRule: it.ruleId } },
          h('div', { class: 'wd-ac-detail-head' },
            acSeverityIcon(it.severity),
            h('span', { class: 'wd-ac-detail-sev ' + (AC_SEV_CLASS[it.severity] || 'is-info') }, AC_SEV_TEXT[it.severity] || '提示'),
          ),
          h('div', { class: 'wd-ac-detail-title' }, it.title),
          it.location ? h('div', { class: 'wd-ac-detail-loc' }, '位置：' + it.location) : null,
          h('div', { class: 'wd-ac-detail-body' }, detail),
          hintText ? h('div', { class: 'wd-ac-detail-hint' }, hintText) : null,
          confirmChk,
        ),
        footer: [
          h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, '知道了'),
          (() => {
            const mk = /^structure\.abstract\./.test(it.ruleId) ? 'abstract' : /^structure\.keywords\./.test(it.ruleId) ? 'keywords' : ''
            if (!mk) return null
            return h('button', { class: 'wd-btn wd-btn-sm wd-meta-ai-btn', type: 'button', dataset: { acAiMeta: mk }, title: 'AI 生成' + (mk === 'abstract' ? '摘要' : '关键词') + '草稿（预览确认后写回）', onClick: () => { closeAllModals(); openMetaGenerateModal(mk, { reopenSettings: false }) } }, ic('spark', 13), mk === 'abstract' ? 'AI 生成摘要' : 'AI 生成关键词')
          })(),
          actionLabel && runAction
            ? h('button', { class: 'wd-btn wd-btn-primary', type: 'button', dataset: { acDetailGo: '1' }, onClick: () => { closeAllModals(); runAction() } }, actionLabel)
            : null,
        ],
      })
    }

    function acIssueRow(it, opts = {}) {
      const compact = !!opts.compact
      const st = academicStateForProject()
      const isCheck = it.action === 'checklist' || it.sectionKey
      const checked = !!st.checked[it.ruleId]
      const action = acIssueAction(it, opts)
      const canLocate = it.action === 'locate' && !!it.chapterId && !!action
      // 整行点击：能直接定位的一键跳到正文（行尾也有「定位」）；其余（去设置 / 只需提醒 / 人工确认）打开说明弹窗。
      const openRow = canLocate ? action : () => openAcademicIssueDetail(it, opts)
      const openDetail = () => openAcademicIssueDetail(it, opts)
      return h('div', { class: 'wd-ac-issue ' + (AC_SEV_CLASS[it.severity] || 'is-info') + (compact ? ' is-compact' : ''), dataset: { acRule: it.ruleId } },
        acSeverityIcon(it.severity),
        h('button', {
          class: 'wd-ac-issue-main', type: 'button',
          dataset: { acOpen: canLocate ? 'locate' : 'detail' },
          title: canLocate ? `跳到正文位置${it.location ? '：' + it.location : ''}` : '查看这条提示的说明与处理方式',
          onClick: openRow,
        },
          h('span', { class: 'wd-ac-issue-title' }, it.title),
          it.location ? h('span', { class: 'wd-ac-issue-loc' }, it.location) : null,
          !compact && it.detail ? h('span', { class: 'wd-ac-issue-detail' }, it.detail) : null,
        ),
        h('div', { class: 'wd-ac-issue-actions' },
          isCheck ? h('label', { class: 'wd-ac-checkmark', title: '人工确认项' }, h('input', { type: 'checkbox', checked, onChange: e => { st.checked[it.ruleId] = e.target.checked } }), ' 已确认') : null,
          canLocate ? h('button', { class: 'wd-linkbtn', type: 'button', dataset: { acAct: 'locate' }, onClick: action }, '定位') : null,
          !canLocate && !isCheck ? h('button', { class: 'wd-linkbtn', type: 'button', dataset: { acAct: 'detail' }, title: '查看说明与处理方式', onClick: openDetail }, '查看') : null,
          !opts.noIgnore ? h('button', {
            class: 'wd-linkbtn', type: 'button', dataset: { acAct: 'ignore' },
            title: '忽略这一条（写入项目修订清单，不再重复报警；可在修订清单恢复）',
            onClick: e => {
              if (e && e.stopPropagation) e.stopPropagation()
              revisionSetAcademicStatus(it, 'ignored', {
                onChanged: () => {
                  if (opts.rerender) opts.rerender()
                  if (rootEl && rootEl.querySelector('[data-region="body-checks"]')) refreshRegion('body-checks')
                  try { refreshInlineLintMarksForEditors() } catch { /* ignore */ }
                },
              })
            },
          }, '忽略') : null,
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
          h('div', { class: 'wd-ac-modal-sum' }, `导出格式：${profile.name || '未命名'} · 阻塞 ${res.counts.block || 0} · 提醒 ${res.counts.warn || 0} · 提示 ${res.counts.info || 0}`),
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
          h('button', { class: 'wd-btn wd-btn-sm', type: 'button', onClick: () => { closeModal(true); openSettingsPanel('style-profile') } }, ic('settings', 12), '编辑导出格式…'),
          h('span', { class: 'grow' }),
          h('button', { class: 'wd-btn', type: 'button', onClick: () => { paint(); if (rootEl && rootEl.querySelector('[data-region="body-checks"]')) refreshRegion('body-checks') } }, ic('refresh', 13), '重新检查'),
          h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, '关闭'),
        ],
      })
    }

    /** ④ 全文检查栏内的「规范检查」区块（只读历史能力：按维度折叠、可定位 / 忽略）。 */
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
        h('button', { class: 'wd-linkbtn', type: 'button', title: '编辑项目导出格式（版式 / 引用 / 注释）', onClick: () => { openSettingsPanel('style-profile') } }, '导出格式'),
        h('button', { class: 'wd-linkbtn', type: 'button', title: '按类别查看全部规范检查问题', onClick: () => openAcademicChecksModal('all') }, '查看全部'),
      )
      const kids = [head,
        h('div', { class: 'wd-ac-profile-line', title: styleProfileSummaryLine(profile) }, `${profile.name || '未命名导出格式'} · ${profile.genre || ''} · 阻塞 ${res.counts.block || 0} · 提醒 ${res.counts.warn || 0} · 提示 ${res.counts.info || 0}${res.hiddenCount ? ` · 已忽略 ${res.hiddenCount}` : ''}`),
      ]
      if (!res.groups.length) {
        kids.push(h('div', { class: 'wd-side-ok' }, ic('check', 12), h('span', null, '导出格式下的结构、引文、格式与投稿清单检查均无问题')))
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
        h('div', { class: 'wd-wp-hint' }, '近似样张；分页、表格换行和脚注位置以 Word 最终显示为准。'),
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
          h('span', { class: 'wd-form-hint', style: { marginRight: 'auto' } }, '请在 Word / Pages 中打开最终 DOCX 确认分页与字体。'),
          h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, '关闭'),
        ],
      })
    }
