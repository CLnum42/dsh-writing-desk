    /* ───────────────────────── #11 / #12 导出格式（Style Profile）与学术检查 ─────────────────────────
     * 规则引擎与预设来自 src/shared/academic-checks.js / style-profiles.js（构建时拼入同一闭包）。
     * 项目设置 → 规范与引用：编辑 / 预设 / 导入导出 / 粘贴指南提取。
     * 项目总览「规范检查」页签：规范检查分组列表（只读历史能力），可定位、忽略。
     * 导出弹窗：默认使用项目 Profile；Word 版式近似预览与 docx.js 共用 layoutTokens。 */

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

    async function styleProfileSaveToProject(profile, okMsg = tr('review.exportFormatSaved')) {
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
      try { refreshChecksSurface() } catch { /* ignore */ }
      return S.data.project
    }


    /** 当前项目 → 导出格式：只控制 Word 导出的文稿样式，不再承载投稿要求。 */
    function buildStyleProfileSettingsTab() {
      const proj = S.data.project
      const frag = h('div', { class: 'wd-set-tab wd-style-tab wd-export-format' })
      if (!proj) {
        frag.appendChild(h('div', { class: 'wd-data-note' }, ic('warn', 14), h('span', null, tr('review.noWritingProjectIsOpen'))))
        return frag
      }
      let draft = normalizeStyleProfile(styleProfileActive() || {})
      let saveTimer = 0
      let saveBusy = false
      let saveAgain = false
      const status = h('div', { class: 'wd-form-hint wd-export-format-status' }, tr('settings.allChangesAreSavedAutomatically'))

      async function saveNow() {
        clearTimeout(saveTimer)
        saveTimer = 0
        if (!S.data.project || S.data.project.id !== proj.id) return
        if (saveBusy) { saveAgain = true; return }
        saveBusy = true
        status.className = 'wd-form-hint'
        status.textContent = tr('review.savingExportFormat')
        try {
          await styleProfileSaveToProject(normalizeStyleProfile(draft), '')
          { try { applyAppearance() } catch { /* ignore */ } }
          status.className = 'wd-form-hint'
          status.textContent = tr('settings.allChangesAreSavedAutomatically')
        } catch (e) {
          status.className = 'wd-err-text'
          status.textContent = tr('review.saveFailedMsg', { error: (e && e.message) || String(e) })
        }
        saveBusy = false
        if (saveAgain) { saveAgain = false; await saveNow() }
      }
      const commit = () => { clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 500) }

      function paint() {
        frag.replaceChildren()
        frag.appendChild(h('div', { class: 'wd-set-note wd-export-format-intro', dataset: { exportFormatIntro: '1' } },
          tr('review.setsWordExportStylesOnly')))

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

        const presetNameMap = { 'zh-journal-gb7714': tr('export.presetZhJournal'), 'en-journal-manuscript': tr('export.presetEnJournal'), 'cn-grant-proposal': tr('export.presetCnGrant'), 'scholarly-monograph': tr('export.presetMonograph'), 'zh-thesis': tr('export.presetZhThesis') }
        const presetDescMap = { 'zh-journal-gb7714': tr('export.presetDescZhJournal'), 'en-journal-manuscript': tr('export.presetDescEnJournal'), 'cn-grant-proposal': tr('export.presetDescCnGrant'), 'scholarly-monograph': tr('export.presetDescMonograph'), 'zh-thesis': tr('export.presetDescZhThesis') }
        const presetSel = selIn(draft.basedOn, STYLE_PRESETS.map(p => [p.id, presetNameMap[p.id] || p.label]), { stylePresetSel: '1' }, v => {
          draft = normalizeStyleProfile({ basedOn: v })
          paint()
        })
        const presetHint = presetDescMap[draft.basedOn] || (STYLE_PRESETS.find(p => p.id === draft.basedOn) || {}).desc || ''
        const presetHintText = presetHint ? presetHint + tr('review.fineTuneBelowChangesAre') : ''
        frag.appendChild(field(tr('review.manuscriptFormat'), presetSel, presetHintText))

        const styleSel = selIn(draft.citation.style === 'apa' ? 'apa' : 'gb7714', [['gb7714', tr('review.gbTNumeric')], ['apa', tr('review.apaAuthorDate')]], { styleCitationSel: '1' }, v => {
          draft.citation.style = v
          draft.citation.inText = v === 'apa' ? 'author-date' : 'numeric'
        })
        const notesSel = selIn(['footnote', 'endnote', 'none'].includes(draft.notes.style) ? draft.notes.style : 'footnote', [['footnote', tr('review.footnoteBottomPage')], ['endnote', tr('export.endnotes')], ['none', tr('review.doNotExportNotes')]], { styleNotesSel: '1' }, v => { draft.notes.style = v })
        const numSel = selIn(['continuous', 'chapter'].includes(draft.notes.numbering) ? draft.notes.numbering : 'continuous', [['continuous', tr('review.continuousNumberingThroughout')], ['chapter', tr('review.renumberEachChapter')]], { styleNotesNumberingSel: '1' }, v => { draft.notes.numbering = v })

        frag.appendChild(sec(tr('review.citationsNotes'), [
          h('div', { class: 'wd-set-grid2' }, field(tr('home.citeStyleTitle'), styleSel), field(tr('review.noteStyle'), notesSel)),
          h('div', { class: 'wd-set-grid2' }, field(tr('review.noteNumber'), numSel)),
        ]))

        frag.appendChild(sec(tr('review.pagesLayout'), [
          h('div', { class: 'wd-set-grid2' },
            field(tr('review.paper'), selIn(draft.layout.page, [['A4', 'A4'], ['Letter', 'Letter']], { stylePageSel: '1' }, v => { draft.layout.page = v })),
            field(tr('review.pageMarginsMmTopBottom'), h('div', { class: 'wd-set-inline' },
              numIn(draft.layout.marginsMm.top, { styleMarginTop: '1' }, v => { draft.layout.marginsMm.top = v }),
              numIn(draft.layout.marginsMm.bottom, { styleMarginBottom: '1' }, v => { draft.layout.marginsMm.bottom = v }),
              numIn(draft.layout.marginsMm.left, { styleMarginLeft: '1' }, v => { draft.layout.marginsMm.left = v }),
              numIn(draft.layout.marginsMm.right, { styleMarginRight: '1' }, v => { draft.layout.marginsMm.right = v }),
            )),
          ),
          h('div', { class: 'wd-set-grid2' },
            field(tr('review.bodyFontChineseLatin'), h('div', { class: 'wd-set-inline' },
              textIn(draft.layout.body.eastAsia, { styleBodyEastAsia: '1' }, v => { draft.layout.body.eastAsia = v }),
              textIn(draft.layout.body.latin, { styleBodyLatin: '1' }, v => { draft.layout.body.latin = v }),
            )),
            field(tr('review.bodyLayout'), h('div', { class: 'wd-set-inline' },
              h('span', null, tr('review.fontSize')), numIn(draft.layout.body.sizePt, { styleBodySize: '1' }, v => { draft.layout.body.sizePt = v }, { step: '0.5' }), h('span', null, 'pt'),
              h('span', null, tr('review.lineSpacing')), numIn(draft.layout.body.lineHeight, { styleBodyLineHeight: '1' }, v => { draft.layout.body.lineHeight = v }), h('span', null, tr('review.times')),
              h('span', null, tr('review.firstLineIndent')), numIn(draft.layout.body.firstLineIndentChars, { styleBodyIndent: '1' }, v => { draft.layout.body.firstLineIndentChars = v }, { step: '1' }), h('span', null, tr('review.characters')),
            )),
          ),
        ]))

        const flags = h('div', { class: 'wd-set-stack' },
          chkIn(draft.layout.lineNumbers, { styleLineNumbers: '1' }, v => { draft.layout.lineNumbers = v }, tr('review.continuousLineNumbers')),
          chkIn(draft.layout.toc, { styleToc: '1' }, v => { draft.layout.toc = v }, tr('review.automaticTableContentsWordTOC')),
          chkIn(draft.layout.chapterPageBreak, { styleChapterPageBreak: '1' }, v => { draft.layout.chapterPageBreak = v }, tr('review.eachChapterStartsNewPage')),
          chkIn(draft.layout.referencesHanging, { styleRefsHanging: '1' }, v => { draft.layout.referencesHanging = v }, tr('review.hangingIndentReferences')),
          chkIn(draft.submission.anonymize, { styleAnonymize: '1' }, v => { draft.submission.anonymize = v }, tr('review.anonymousExportHideAuthorAffiliation')),
        )
        frag.appendChild(sec(tr('review.commonOptions'), [flags]))

        const tableRepeat = h('input', { type: 'checkbox', checked: draft.tables.repeatHeaderRow !== false, dataset: { styleTableRepeatHeader: '1' }, onChange: e => set(() => { draft.tables.repeatHeaderRow = !!e.target.checked }) })
        frag.appendChild(h('details', { class: 'wd-set-adv wd-export-format-more' },
          h('summary', null, tr('review.moreFormattingSettingsHeadingsTables')),
          h('div', { class: 'wd-style-full-body' },
            h('div', { class: 'wd-set-grid2' },
              field(tr('review.headingFontChineseLatin'), h('div', { class: 'wd-set-inline' },
                textIn(draft.layout.heading.eastAsia, { styleHeadingEastAsia: '1' }, v => { draft.layout.heading.eastAsia = v }),
                textIn(draft.layout.heading.latin, { styleHeadingLatin: '1' }, v => { draft.layout.heading.latin = v }),
                chkIn(draft.layout.heading.bold, { styleHeadingBold: '1' }, v => { draft.layout.heading.bold = v }, tr('rich.bold')),
              )),
              field(tr('review.headingFontSizePtH'), h('div', { class: 'wd-set-inline' },
                numIn(draft.layout.heading.sizes.h1, { styleH1Size: '1' }, v => { draft.layout.heading.sizes.h1 = v }, { step: '0.5' }),
                numIn(draft.layout.heading.sizes.h2, { styleH2Size: '1' }, v => { draft.layout.heading.sizes.h2 = v }, { step: '0.5' }),
                numIn(draft.layout.heading.sizes.h3, { styleH3Size: '1' }, v => { draft.layout.heading.sizes.h3 = v }, { step: '0.5' }),
              )),
            ),
            h('div', { class: 'wd-set-grid2' },
              field(tr('review.tableStyle'), selIn(draft.tables.style, [['three-line', tr('review.threeLineTable')], ['grid', tr('review.gridTable')]], { styleTableStyle: '1' }, v => { draft.tables.style = v })),
              field(tr('review.repeatHeaderAcrossPages'), h('label', { class: 'wd-set-check' }, tableRepeat, tr('review.duplicateHeader'))),
            ),
          ),
        ))

        frag.appendChild(h('div', { class: 'wd-set-actions', style: { justifyContent: 'flex-start', flexWrap: 'wrap', marginTop: '10px' } },
          h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { styleResetPreset: '1' }, onClick: () => {
            draft = normalizeStyleProfile({ basedOn: draft.basedOn })
            paint()
            commit()
          } }, tr('review.restoreDefaultsThisManuscriptFormat')),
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
      return h('span', { class: 'wd-ac-sev ' + (AC_SEV_CLASS[sev] || 'is-info'), title: { block: tr('review.blocking'), warn: tr('review.reminder'), info: tr('review.hint') }[sev] || tr('review.hint'), 'aria-label': ({ block: tr('review.blocking'), warn: tr('review.reminder'), info: tr('review.hint') }[sev] || tr('review.hint')) }, sev === 'block' ? '!' : sev === 'warn' ? '▲' : 'i')
    }

    function acIssueAction(it, opts = {}) {
      const st = academicStateForProject()
      if (it.action === 'project-settings') return () => { closeModal(true); openSettingsPanel('project-info') }
      if (it.action === 'style-profile') return () => { closeModal(true); openSettingsPanel('style-profile') }
      if (it.action === 'refs') return () => {
        if (opts.onModalClose) opts.onModalClose()
        openMaterialRefsView()
      }
      if (it.action === 'export-preview') return () => { closeModal(true); openExportModal({ scope: 'all' }) }
      if (it.action === 'text-lint') return () => { openTextLintModal() }
      if (it.action === 'checklist' || it.sectionKey) return null
      if (it.action === 'locate' && it.chapterId) return () => {
        if (opts.onModalClose) opts.onModalClose()
        checksOpenChapter(it.chapterId)
      }
      if (it.action === 'locate') return () => { if (opts.onModalClose) opts.onModalClose(); if (S.ui.mode === 'body') toast(tr('review.issueIsManuscriptWideScroll')) }
      return null
    }

    function styleProfileDisplayName(p, fallbackText) {
      const presetNames = { 'zh-journal-gb7714': tr('export.presetZhJournal'), 'en-journal-manuscript': tr('export.presetEnJournal'), 'cn-grant-proposal': tr('export.presetCnGrant'), 'scholarly-monograph': tr('export.presetMonograph'), 'zh-thesis': tr('export.presetZhThesis') }
      const pid = styleProfileDefaultPresetId(p)
      return (pid && presetNames[pid]) || (p && (p.name || p.label)) || fallbackText || tr('review.untitledExportFormat')
    }

    function acGroupDisplayLabel(g) {
      const m = { structure: 'review.groupStructure', citations: 'review.groupCitations', format: 'review.groupFormat', language: 'review.groupLanguage', submission: 'review.groupSubmission' }
      return g && m[g.key] ? tr(m[g.key]) : ((g && g.label) || '')
    }

    const AC_SEV_TEXT_KEYS = { block: 'review.blockingMustHandleBeforeExport', warn: 'review.reminderRecommendedBeforeFinalizing', info: 'review.hintVerification' }
    const AC_ACT_LABEL_KEYS = {
      'project-settings': 'review.goProjectInfo',
      'style-profile': 'review.goExportFormat',
      'refs': 'lib.material.goReferences',
      'export-preview': 'review.openExportPreview',
      'text-lint': 'review.openTextLint',
    }
    const AC_ACT_HINT_KEYS = {
      'project-settings': 'review.goSettingsProjectInfoChange',
      'style-profile': 'review.goSettingsExportFormatChange',
      'refs': 'review.handleItMaterialsReferencesTab',
      'export-preview': 'review.goExportPreviewCheck',
      'text-lint': 'review.useLocalTextLintAbove',
      'checklist': 'review.afterVerifyingCheckCheckedThis',
      'locate': 'review.wholeManuscriptIssuesReadThrough',
    }

    /** 行尾快捷按钮文案：能直接定位的写「定位」，其余只作说明的不重复按钮（避免和「查看」混淆）。 */
    function acIssueActionLabel(it) {
      if (it.action === 'locate') return it.chapterId ? tr('review.locate') : ''
      if (it.action === 'checklist' || it.sectionKey) return ''
      return AC_ACT_LABEL_KEYS[it.action] ? tr(AC_ACT_LABEL_KEYS[it.action]) : ''
    }

    /** 问题说明弹窗：只读提示类问题不强行“一键修复”，讲清是什么、为什么、去哪里改，再给去处按钮或人工确认勾选。 */
    function openAcademicIssueDetail(it, opts = {}) {
      const st = academicStateForProject()
      const isCheck = it.action === 'checklist' || !!it.sectionKey
      const actionLabel = acIssueActionLabel(it)
      const runAction = actionLabel ? acIssueAction(it, opts) : null
      const groupLabel = acGroupDisplayLabel({ key: it.group })
      const detail = String(it.detail || '').trim() || tr('review.thisIsReadOnlyNotice')
      const hintText = AC_ACT_HINT_KEYS[it.action] ? tr(AC_ACT_HINT_KEYS[it.action]) : ''
      const confirmChk = isCheck
        ? h('label', { class: 'wd-ac-detail-check' },
            h('input', { type: 'checkbox', checked: !!st.checked[it.ruleId], onChange: e => { st.checked[it.ruleId] = !!e.target.checked; if (opts.rerender) opts.rerender() } }),
            tr('review.checkedThisItem'))
        : null
      showModal({
        title: (groupLabel ? tr('review.academicGroupDetailTitle', { group: groupLabel }) : tr('review.checks')),
        width: 520,
        content: h('div', { class: 'wd-ac-detail', dataset: { acRule: it.ruleId } },
          h('div', { class: 'wd-ac-detail-head' },
            acSeverityIcon(it.severity),
            h('span', { class: 'wd-ac-detail-sev ' + (AC_SEV_CLASS[it.severity] || 'is-info') }, (AC_SEV_TEXT_KEYS[it.severity] ? tr(AC_SEV_TEXT_KEYS[it.severity]) : tr('review.hint'))),
          ),
          h('div', { class: 'wd-ac-detail-title' }, it.title),
          it.location ? h('div', { class: 'wd-ac-detail-loc' }, tr('review.locationLine', { location: it.location })) : null,
          h('div', { class: 'wd-ac-detail-body' }, detail),
          hintText ? h('div', { class: 'wd-ac-detail-hint' }, hintText) : null,
          confirmChk,
        ),
        footer: [
          h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, tr('modal.gotIt')),
          (() => {
            const mk = /^structure\.abstract\./.test(it.ruleId) ? 'abstract' : /^structure\.keywords\./.test(it.ruleId) ? 'keywords' : ''
            if (!mk) return null
            return h('button', { class: 'wd-btn wd-btn-sm wd-meta-ai-btn', type: 'button', dataset: { acAiMeta: mk }, title: (mk === 'abstract' ? tr('review.aiAbstractDraftTitle') : tr('review.aiKeywordsDraftTitle')), onClick: () => { closeAllModals(); openMetaGenerateModal(mk, { reopenSettings: false }) } }, ic('spark', 13), mk === 'abstract' ? tr('review.generateAbstractAI') : tr('settings.generateKeywordsAI'))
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
          title: (canLocate ? (it.location ? tr('review.jumpToBodyAt', { location: it.location }) : tr('review.jumpToBodyPosPlain')) : tr('review.viewThisHintSExplanation')),
          onClick: openRow,
        },
          h('span', { class: 'wd-ac-issue-title' }, it.title),
          it.location ? h('span', { class: 'wd-ac-issue-loc' }, it.location) : null,
          !compact && it.detail ? h('span', { class: 'wd-ac-issue-detail' }, it.detail) : null,
        ),
        h('div', { class: 'wd-ac-issue-actions' },
          isCheck ? h('label', { class: 'wd-ac-checkmark', title: tr('review.manualConfirmationItems') }, h('input', { type: 'checkbox', checked, onChange: e => { st.checked[it.ruleId] = e.target.checked } }), tr('review.confirmed')) : null,
          canLocate ? h('button', { class: 'wd-linkbtn', type: 'button', dataset: { acAct: 'locate' }, onClick: action }, tr('review.locate')) : null,
          !canLocate && !isCheck ? h('button', { class: 'wd-linkbtn', type: 'button', dataset: { acAct: 'detail' }, title: tr('review.viewExplanationResolution'), onClick: openDetail }, tr('review.view')) : null,
          !opts.noIgnore ? h('button', {
            class: 'wd-linkbtn', type: 'button', dataset: { acAct: 'ignore' },
            title: tr('review.ignoreThisItemAddProject'),
            onClick: e => {
              if (e && e.stopPropagation) e.stopPropagation()
              revisionSetAcademicStatus(it, 'ignored', {
                onChanged: () => {
                  if (opts.rerender) opts.rerender()
                  refreshChecksSurface()
                  try { refreshInlineLintMarksForEditors() } catch { /* ignore */ }
                },
              })
            },
          }, tr('review.ignore')) : null,
        ),
      )
    }

    function openAcademicChecksModal(initialGroup) {
      if (!S.data.project) return
      let filter = initialGroup || 'all'
      const box = h('div', { class: 'wd-ac-modal' })
      const paint = () => {
        const res = runClientAcademicChecks()
        if (!res || res.error) { box.replaceChildren(h('div', { class: 'wd-err-text' }, (tr('review.conventionCheckFailed') + (((res && res.error) || tr('settings.unknownError')))))); return }
        const defs = [['all', `${tr('review.filterAll')} ${res.counts.total}`], ...res.groups.map(g => [g.key, `${acGroupDisplayLabel(g)} ${g.items.length}`])]
        const seg = h('div', { class: 'wd-seg', role: 'group', 'aria-label': tr('review.filterConventionChecksDimension') }, ...defs.map(([k, label]) => h('button', {
          class: 'wd-seg-btn' + (filter === k ? ' on' : ''), type: 'button', 'aria-pressed': filter === k ? 'true' : 'false',
          onClick: () => { filter = k; paint() },
        }, label)))
        const profile = res.profile || styleProfileActive() || {}
        const head = h('div', { class: 'wd-ac-modal-head' },
          h('div', { class: 'wd-ac-modal-sum' }, tr('review.exportFormatBlockingWarningsNotes', { name: profile.name || tr('export.untitled'), block: res.counts.block || 0, warn: res.counts.warn || 0, info: res.counts.info || 0 })),
          h('span', { class: 'grow' }),
          seg,
        )
        const groups = filter === 'all' ? res.groups : res.groups.filter(g => g.key === filter)
        const list = h('div', { class: 'wd-ac-modal-list' },
          groups.length ? groups.map(g => h('div', { class: 'wd-ac-group' },
            h('div', { class: 'wd-ac-group-h' }, h('span', null, acGroupDisplayLabel(g)), h('span', { class: 'wd-side-count' }, String(g.items.length))),
            h('div', { class: 'wd-ac-group-list' }, g.items.map(it => acIssueRow(it, { rerender: paint, onModalClose: () => closeModal(true) }))),
          )) : h('div', { class: 'wd-side-ok' }, ic('check', 12), h('span', null, tr('review.noIssuesUnderCurrentFilter'))),
        )
        box.replaceChildren(head, list)
        }
      paint()
      showModal({
        title: tr('review.conventionChecksReadOnlyNo'),
        width: 860,
        content: box,
        footer: [
          h('button', { class: 'wd-btn wd-btn-sm', type: 'button', onClick: () => { closeModal(true); openSettingsPanel('style-profile') } }, ic('settings', 12), tr('review.editExportFormat')),
          h('span', { class: 'grow' }),
          h('button', { class: 'wd-btn', type: 'button', onClick: () => { paint(); refreshChecksSurface() } }, ic('refresh', 13), tr('review.checkAgain')),
          h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, tr('modal.gotIt')),
        ],
      })
    }

    /** ④ 全文检查栏内的「规范检查」区块（只读历史能力：按维度折叠、可定位 / 忽略）。 */
    function renderAcademicChecksBlock() {
      if (!S.data.project) return null
      const res = runClientAcademicChecks()
      if (!res || res.error) {
        return h('div', { class: 'wd-side-section wd-ac-block', dataset: { region: 'academic' } },
          h('div', { class: 'wd-side-section-h' }, ic('warn', 12), h('span', null, tr('review.checks'))),
          h('div', { class: 'wd-side-issue' }, (tr('review.conventionCheckTemporarilyUnavailable') + (((res && res.error) || tr('settings.unknownError'))))),
        )
      }
      const profile = res.profile || styleProfileActive() || {}
      const st = academicStateForProject()
      const head = h('div', { class: 'wd-side-section-h wd-ac-head' },
        h('span', null, tr('review.checks')),
        h('span', { class: 'wd-side-count' + (res.counts.total ? ' is-warn' : '') }, String(res.counts.total)),
        h('span', { class: 'grow' }),
        h('button', { class: 'wd-linkbtn', type: 'button', title: tr('review.editProjectExportFormatLayout'), onClick: () => { openSettingsPanel('style-profile') } }, tr('settings.panelExportFormat')),
        h('button', { class: 'wd-linkbtn', type: 'button', title: tr('review.viewAllConventionCheckIssues'), onClick: () => openAcademicChecksModal('all') }, tr('review.viewAll')),
      )
      const kids = [head,
        h('div', { class: 'wd-ac-profile-line', title: styleProfileSummaryLine(profile) }, tr('review.acProfileCountsLine', { name: styleProfileDisplayName(profile), genre: profile.genre || '', block: res.counts.block || 0, warn: res.counts.warn || 0, info: res.counts.info || 0, hidden: res.hiddenCount ? tr('review.ignoredSuffixCount', { n: res.hiddenCount }) : '' })),
      ]
      if (!res.groups.length) {
        kids.push(h('div', { class: 'wd-side-ok' }, ic('check', 12), h('span', null, tr('review.noIssuesStructureCitationsFormatting'))))
      } else {
        for (const g of res.groups) {
          const collapsed = !!st.collapsed[g.key]
          const showAll = !!st.collapsed['__all_' + g.key]
          const items = showAll ? g.items : g.items.slice(0, 3)
          kids.push(h('div', { class: 'wd-ac-group' + (collapsed ? ' is-collapsed' : ''), dataset: { acGroup: g.key } },
            h('button', { class: 'wd-ac-group-h', type: 'button', 'aria-expanded': String(!collapsed), onClick: () => { st.collapsed[g.key] = !collapsed; refreshChecksSurface() } },
              ic(collapsed ? 'right' : 'down', 10),
              h('span', null, acGroupDisplayLabel(g)),
              h('span', { class: 'wd-side-count' + (g.items.some(x => x.severity === 'block') ? ' is-warn' : '') }, String(g.items.length)),
            ),
            collapsed ? null : h('div', { class: 'wd-ac-group-list' },
              items.map(it => acIssueRow(it, { compact: true, onModalClose: () => closeModal(true), rerender: () => refreshChecksSurface() })),
              g.items.length > 3 ? h('button', { class: 'wd-linkbtn wd-ac-more', type: 'button', onClick: () => { st.collapsed['__all_' + g.key] = !showAll; refreshChecksSurface() } }, (showAll ? tr('home.wcCollapse') : tr('review.expandAllGroupCount', { n: g.items.length }))) : null,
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

    function wordPreviewInlineNodes(text) {
      const src = String(text || ''), out = [], re = /\[(\^\d{1,4})\]|\*\*([^*\n]+)\*\*|__([^_\n]+)__|\*([^*\n]+)\*|`([^`\n]+)`|~~([^~\n]+)~~|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g
      let last = 0, m
      while ((m = re.exec(src))) {
        if (m.index > last) out.push(src.slice(last, m.index))
        if (m[1] !== undefined) out.push(h('sup', { style: { fontSize: '0.72em', lineHeight: '0', verticalAlign: 'super' } }, m[1].slice(1)))
        else if (m[2] !== undefined) out.push(h('strong', null, m[2]))
        else if (m[3] !== undefined) out.push(h('strong', null, m[3]))
        else if (m[4] !== undefined) out.push(h('em', null, m[4]))
        else if (m[5] !== undefined) out.push(h('code', { style: { fontFamily: 'Consolas, monospace', fontSize: '0.92em' } }, m[5]))
        else if (m[6] !== undefined) out.push(h('del', null, m[6]))
        else if (m[7] !== undefined) out.push(h('a', { href: m[8], target: '_blank', rel: 'noreferrer', style: { color: 'inherit' } }, m[7]))
        last = re.lastIndex
      }
      if (last < src.length) out.push(src.slice(last))
      return out
    }

    function renderWordPreviewBlock(blk, tk, tokens) {
      if (blk.type === 'h') {
        const lvl = Math.max(1, Math.min(6, Number(blk.level) || 1))
        return h('h' + Math.min(6, lvl), { style: tk.headingStyle(lvl) }, ...wordPreviewInlineNodes(blk.text || ''))
      }
      if (blk.type === 'li') return h('div', { style: { paddingLeft: '1.6em', textIndent: '-1.2em', margin: '2px 0' } }, `${blk.ordered ? (blk.index || 1) + '.' : '•'} `, ...wordPreviewInlineNodes(blk.text || ''))
      if (blk.type === 'quote') return h('blockquote', { style: { margin: '8px 0', padding: '2px 12px', borderLeft: '3px solid #bbb', color: '#333' } }, ...wordPreviewInlineNodes(blk.text || ''))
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
          }, ...wordPreviewInlineNodes(c || ''))))),
        )
      }
      const indent = tokens.body.firstLineIndentChars > 0 ? { textIndent: `${tokens.body.firstLineIndentChars}em` } : {}
      return h('p', { style: { margin: '0 0 0.45em', textAlign: tokens.body.align === 'left' ? 'left' : 'justify', ...indent, whiteSpace: 'pre-wrap' } }, ...wordPreviewInlineNodes(blk.text || ''))
    }

    function renderWordLayoutPreviewContent(result) {
      const tokens = result.tokens || {}
      const tk = wordPreviewTokensCss(tokens)
      const warnings = Array.isArray(result.warnings) ? result.warnings : []
      const issues = result.issues || {}
      const issueLine = tr('review.checksLineWithProfile', { block: issues.block || 0, warn: issues.warn || 0, info: issues.info || 0 })
      const issueBtn = h('button', {
        class: 'wd-linkbtn', type: 'button', dataset: { wpViewChecks: '1' },
        title: tr('review.viewCheckDetails'), style: { font: 'inherit', padding: '0' },
        onClick: () => openAcademicChecksModal('all'),
      }, `${issueLine} · ${tr('review.viewCheckDetails')}`)
      const head = h('div', { class: 'wd-wp-head' },
        h('div', null,
          h('b', null, tr('review.wordPreviewTitle', { name: styleProfileDisplayName({ name: result.profileName || (result.profile && result.profile.name) || '' }, tr('review.currentStyleProfileName')) })),
          ' · ' + tr('review.wordPreviewMetaChaptersRefs', { chapters: result.chapterCount || 0, refs: result.referenceCount || 0 }) + ' · ',
          issueBtn,
        ),
        h('div', { class: 'wd-wp-hint' }, tr('review.approximatePreviewPaginationTableWrapping')),
      )
      if (warnings.length) {
        head.appendChild(h('ul', { class: 'wd-wp-warnings' }, ...warnings.map(w => h('li', null, w))))
      }
      const sheet = h('div', { class: 'wd-wp-sheet-wrap' },
        h('div', { class: 'wd-wp-sheet', style: tk.pageStyle },
          tokens.lineNumbers ? h('div', { class: 'wd-wp-linenums', style: { fontSize: tk.ptPx(9) + 'px' } }, '1\n2\n3\n4\n5\n6\n7\n8\n9\n10\n11\n12') : null,
          result.frontMatter && !(result.frontMatter.anonymize) ? h('div', { style: { marginBottom: '16px', paddingBottom: '10px', borderBottom: '1px solid #ddd' } },
            result.frontMatter.author ? h('div', { style: { textAlign: 'center', marginBottom: '4px' } }, result.frontMatter.author + (result.frontMatter.affiliation ? ' · ' + result.frontMatter.affiliation : '')) : null,
            result.frontMatter.abstract ? h('p', { style: { margin: '6px 0', fontSize: '0.92em' } }, result.language === 'en' ? `${result.frontMatter.abstractLabel || 'Abstract'}: ` : tr('review.fieldColonLine', { label: result.frontMatter.abstractLabel || defaultFrontMatterLabel('abstract'), text: '' }), result.frontMatter.abstract) : null,
            result.frontMatter.keywords ? h('p', { style: { margin: '4px 0', fontSize: '0.92em' } }, result.language === 'en' ? `${result.frontMatter.keywordsLabel || 'Keywords'}: ` : tr('review.fieldColonLine', { label: result.frontMatter.keywordsLabel || defaultFrontMatterLabel('keywords'), text: '' }), result.frontMatter.keywords) : null,
          ) : null,
          ...(Array.isArray(result.blocks) ? result.blocks : []).map(b => renderWordPreviewBlock(b, tk, tokens)),
          (Array.isArray(result.previewNotes) && result.previewNotes.length) ? h('div', { class: 'wd-wp-notes', style: { marginTop: '16px', paddingTop: '8px', borderTop: '1px solid #ddd', fontSize: '0.86em', color: '#333' } },
            h('div', { style: { fontWeight: 600, marginBottom: '4px' } }, tr('review.wordPreviewNotes')),
            ...result.previewNotes.map(n => h('div', { style: { margin: '2px 0' } }, `${n.id}. `, ...wordPreviewInlineNodes(n.body || ''))),
          ) : null,
          tokens.toc ? h('div', { style: { margin: '14px 0', padding: '8px 10px', border: '1px dashed #bbb', fontSize: '0.9em', color: '#555' } }, tr('review.autoTOCFieldRightClick')) : null,
          h('div', { style: { marginTop: '18px', paddingTop: '6px', borderTop: '1px solid #ccc', fontSize: '0.85em', color: '#555', textAlign: 'center' } }, tr('review.pageFooterNumber')),
        ),
      )
      return h('div', { class: 'wd-wp' }, head, sheet)
    }

    function openWordLayoutPreviewModal(result) {
      showModal({
        title: tr('review.wordLayoutPreviewApproximate'),
        width: 900,
        content: renderWordLayoutPreviewContent(result),
        footer: [
          h('span', { class: 'wd-form-hint', style: { marginRight: 'auto' } }, tr('review.openFinalDOCXWordPages')),
          h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, tr('modal.gotIt')),
        ],
      })
    }
