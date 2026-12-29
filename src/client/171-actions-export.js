/** 导出弹窗的四组分段按钮：当前选中态、禁用 / 锁定提示与点击回调统一装配。 */
function buildSegControl(host, options, current, onPick, opts = {}) {
  const locked = !!opts.locked
  host.replaceChildren()
  for (const [k, label] of options) {
    const on = !locked && current === k
    host.appendChild(h('button', {
      class: 'wd-seg-btn' + (on ? ' on' : ''),
      type: 'button',
      disabled: locked || (opts.disabledOf ? !!opts.disabledOf(k) : false),
      title: opts.titleOf ? opts.titleOf(k) : undefined,
      'aria-pressed': on ? 'true' : 'false',
      onClick: () => { onPick(k) },
    }, label))
  }
}

    function openExportModal({ scope, format } = {}) {
      if (!S.data.project) return
      const hit = S.ui.selectedChapterId ? findChapter(S.data.outline, S.ui.selectedChapterId) : null
      // #8 应用设置 · 导出默认：未显式指定范围时使用默认范围；默认格式决定主按钮
      const prefScope = ['all', 'current', 'selected'].includes(appPref('exportScope', 'all')) ? appPref('exportScope', 'all') : 'all'
      const initScope = scope || prefScope
      let mode = initScope === 'current' && !hit ? 'all' : initScope
      const defaultFormat = format === 'md' || format === 'docx' ? format : (appPref('exportFormat', 'docx') === 'md' ? 'md' : 'docx')
      // #12：默认引用样式与注释方式来自项目的导出格式（可本次导出临时覆盖）
      const projectProfile = (styleProfileActive()) || (normalizeStyleProfile({}))
      const profileCitation = projectProfile && projectProfile.citation ? projectProfile.citation.style : ''
      let styleKey = profileCitation === 'apa' || S.data.project.citationStyle === 'apa' ? 'apa' : 'gb7714'
      let noteStyle = projectProfile && projectProfile.notes && projectProfile.notes.style === 'endnote' ? 'endnote' : 'footnote'
      // DOCX 排版：默认由项目导出格式驱动；取消勾选后退回旧三套模板（模板 + 自动目录 + 页码）
      // #8 应用设置 · 导出默认：是否按 Profile、旧模板、目录与页码默认值
      let docxUseProfile = appPref('exportUseProfile', true) !== false
      let profileChoice = '__project__'
      const prefTpl = appPref('exportTemplate', 'standard')
      let docxTemplate = ['standard', 'thesis', 'manuscript'].includes(prefTpl) ? prefTpl : 'standard'
      let docxToc = hasAppPref('exportToc') ? appPref('exportToc', true) === true : (projectProfile && projectProfile.layout ? projectProfile.layout.toc !== false : true)
      let docxPageNumbers = appPref('exportPageNumbers', true) !== false
      const profileForExport = () => {
        if (profileChoice === '__project__') return projectProfile
        try { return normalizeStyleProfile({ basedOn: profileChoice }) } catch { return projectProfile }
      }
      // P1：按历史版本导出（章节与参考文献都用该版本快照里冻结的内容）
      let versionId = ''
      let versionList = []
      const selected = new Set(hit ? subtreeIds(hit.node) : [])
      let focusId = null
      let issuesExpanded = false
      const versionLabel = () => { const v = versionList.find(x => x.id === versionId); return v ? (v.label || v.id) : versionId }
      let btnMd = null, btnDocx = null, btnPreview = null, btnWp = null
      // 上一次预览对应的「范围 + 样式」；变了就撤掉旧预览，免得照着旧内容导出新范围
      let previewKey = null
      const scopeKey = () => { const ids = idsFor(); return JSON.stringify([mode, ids ? [...ids].sort() : null, styleKey, noteStyle, versionId, docxUseProfile, profileChoice]) }
      const versionRow = h('div', { class: 'wd-form-row', style: { marginTop: '10px' } }, h('label', null, tr('export.version')))
      const versionSel = h('select', { class: 'wd-input', 'aria-label': tr('export.whichVersionExport'), style: { maxWidth: '420px' } }, h('option', { value: '' }, String(tr('export.currentVersionLatestManuscript'))))
      versionRow.appendChild(versionSel)
      const seg = h('div', { class: 'wd-seg', role: 'group', 'aria-label': tr('export.exportScope') })
      const styleSeg = h('div', { class: 'wd-seg', role: 'group', 'aria-label': tr('home.citeStyleTitle') })
      const noteSeg = h('div', { class: 'wd-seg', role: 'group', 'aria-label': tr('export.noteExport') })
      const tplSeg = h('div', { class: 'wd-seg', role: 'group', 'aria-label': tr('export.docxLayoutTemplate') })
      const tplDesc = h('div', { class: 'wd-form-hint', style: { marginTop: '4px' } })
      const profileSel = h('select', { class: 'wd-input', dataset: { exportProfileSel: '1' }, 'aria-label': tr('export.wordLayoutFormat'), style: { maxWidth: '320px' } })
      const presetNameMap = { 'zh-journal-gb7714': tr('export.presetZhJournal'), 'en-journal-manuscript': tr('export.presetEnJournal'), 'cn-grant-proposal': tr('export.presetCnGrant'), 'scholarly-monograph': tr('export.presetMonograph'), 'zh-thesis': tr('export.presetZhThesis') }
      const projDefaultPresetId = styleProfileDefaultPresetId(projectProfile)
      profileSel.appendChild(h('option', { value: '__project__' }, tr('export.currentExportFormat', { name: String((projDefaultPresetId && presetNameMap[projDefaultPresetId]) || projectProfile.name || projectProfile.label || tr('export.untitled')) })))
      if (typeof STYLE_PRESETS !== 'undefined') {
        for (const pr of STYLE_PRESETS) profileSel.appendChild(h('option', { value: pr.id }, tr('export.usePresetThisExport', { name: (presetNameMap[pr.id] || pr.label) })))
      }
      profileSel.addEventListener('change', () => {
        profileChoice = profileSel.value || '__project__'
        const picked = profileForExport()
        const cite = picked && picked.citation ? picked.citation.style : ''
        styleKey = cite === 'apa' || (!cite && S.data.project.citationStyle === 'apa') ? 'apa' : 'gb7714'
        noteStyle = picked && picked.notes && picked.notes.style === 'endnote' ? 'endnote' : 'footnote'
        refresh()
      })
      const useProfileCb = h('input', { type: 'checkbox', checked: docxUseProfile, dataset: { exportUseProfile: '1' }, onChange: e => { docxUseProfile = !!e.target.checked; refresh() } })
      const profileRow = h('div', { class: 'wd-form-row', style: { marginTop: '10px' } },
        h('label', null, tr('export.wordExportFormat')),
        h('div', { style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' } },
          h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: '5px', cursor: 'pointer' } }, useProfileCb, tr('export.formatUsingExportProfileRecommended')),
          profileSel,
        ),
        h('div', { class: 'wd-form-hint', style: { marginTop: '4px' } }, tr('export.fontSpacingMarginsEtcFollow')),
      )
      const tplRow = h('div', { class: 'wd-form-row', style: { marginTop: '10px' } }, h('label', null, tr('export.wordLayoutTemplateLegacy')), tplSeg, tplDesc)
      const tocCb = h('input', { type: 'checkbox', checked: docxToc, onChange: e => { docxToc = !!e.target.checked } })
      const pageCb = h('input', { type: 'checkbox', checked: docxPageNumbers, onChange: e => { docxPageNumbers = !!e.target.checked } })
      const list = h('div', { class: 'wd-pick-list', style: { maxHeight: '32vh', overflow: 'auto' } })
      const summary = h('div', { class: 'wd-form-hint', style: { marginTop: '8px' } })
      const issueBox = h('div', { class: 'wd-form-hint', style: { marginTop: '6px' } })
      const previewBox = h('div', { style: { marginTop: '8px' } })
      const idsFor = () => (mode === 'all' ? null : mode === 'current' ? (hit ? [hit.node.id] : null) : [...selected])
      const emptyScope = () => { const ids = idsFor(); return ids !== null && !ids.length }

      const refresh = () => {
        buildSegControl(seg, [['all', tr('nav.stepBody')], ['current', tr('settings.currentSection')], ['selected', tr('settings.selectedSections')]], mode, k => { mode = k; refresh() }, {
          locked: !!versionId,
          disabledOf: k => k === 'current' && !hit,
          titleOf: () => (versionId ? tr('export.exportFullSnapshotHistoricalVersion') : undefined),
        })
        buildSegControl(styleSeg, [['gb7714', 'GB/T 7714-2015'], ['apa', 'APA 7']], styleKey, k => { styleKey = k; refresh() })
        buildSegControl(noteSeg, [['footnote', tr('export.footnotes')], ['endnote', tr('export.endnotes')]], noteStyle, k => { noteStyle = k; refresh() })
        profileSel.value = profileChoice
        profileSel.disabled = !docxUseProfile
        tplRow.style.display = docxUseProfile ? 'none' : ''
        buildSegControl(tplSeg, [['standard', tr('settings.standardManuscript')], ['thesis', tr('settings.thesis')], ['manuscript', tr('settings.journalSubmission')]], docxTemplate, k => { docxTemplate = k; refresh() })
        tplDesc.textContent = ({
          standard: tr('export.cmMarginsLineSpacingPt'),
          thesis: tr('export.cmTopBottomCmLeft'),
          manuscript: tr('export.cmMarginsLineSpacingLeft'),
        })[docxTemplate] || ''
        const ids = idsFor()
        const locked = mode !== 'selected'
        const curIds = hit ? new Set(subtreeIds(hit.node)) : new Set()
        list.replaceChildren()
        flatten(S.data.outline).forEach(({ node, depth }) => {
          const checked = ids === null ? true : mode === 'current' ? curIds.has(node.id) : selected.has(node.id)
          const partial = mode === 'selected' && !checked && subtreeIds(node).some(id => selected.has(id))
          const words = chapterWords(node)
          // 只有「所选章节」才需要复选框；整书 / 当前章节是固定范围，用勾号/空白标记代替一排不可点的禁用复选框。
          const cb = locked
            ? h('span', { class: 'wd-pick-mark' + (checked ? ' on' : ''), 'aria-hidden': 'true' }, checked ? '✓' : '')
            : h('input', {
                type: 'checkbox',
                checked,
                dataset: { id: node.id },
                'aria-label': String(tr('export.export', { title: node.title || String(tr('lib.material.untitledSection')) })),
                ref: el => { el.indeterminate = partial },
                onChange: e => {
                  const own = subtreeIds(node)
                  if (e.target.checked) own.forEach(id => selected.add(id))
                  else own.forEach(id => selected.delete(id))
                  focusId = node.id
                  refresh()
                },
              })
          list.appendChild(h('label', { class: 'wd-pick-row' + (locked && !checked ? ' is-out' : ''), style: { paddingLeft: (6 + depth * 16) + 'px', cursor: locked ? 'default' : 'pointer' } },
            cb,
            h('span', { class: 'wd-pick-main' },
              h('span', { class: 'wd-pick-title' }, node.title || String(tr('lib.material.untitledSection'))),
              h('span', { class: 'wd-node-words', style: { marginLeft: '8px' } }, (words ? (tr('outline.words', { words: (words) })) : (tr('board.empty')))),
            ),
          ))
        })
        if (focusId) {
          // 勾选后重绘会把复选框换掉，这里按 data-id 找回并还焦点（不依赖全局 CSS.escape）。
          // 焦点找回只是锦上添花，绝不能因为它抛错而跳过后面的摘要 / 引用检查 / 按钮状态刷新。
          try {
            const again = [...list.querySelectorAll('input[data-id]')].find(el => el.dataset.id === focusId)
            if (again) again.focus()
          } catch { /* ignore */ }
          focusId = null
        }
        const nodes = scopeChapters(ids)
        const flat = nodes ? flatten(nodes) : flatten(S.data.outline)
        // 「所选章节」一个都没勾时 scopeChapters 返回 null（整书），但导出按钮是禁用的，
        // 这里不能显示整书摘要，必须明说「请至少勾选一个章节」。
        if (versionId) {
          const snap = versionList.find(x => x.id === versionId)
          const snapParts = []
          if (snap && snap.chapterCount) snapParts.push(String(tr('export.sections', { n: snap.chapterCount })))
          if (snap && snap.wordCount) snapParts.push(String(tr('export.words', { n: snap.wordCount })))
          summary.textContent = String(tr('export.exportFullSnapshotHistoryVersion', { version: versionLabel(), detail: snapParts.join(' · ') }))
          issueBox.replaceChildren()
        } else if (emptyScope() || (nodes && !nodes.length)) {
          summary.textContent = String(tr('export.selectLeastOneSection'))
          issueBox.replaceChildren()
        } else {
          const pool = new Set(S.data.refs.filter(r => r && r.status !== 'missing').map(r => r.key))
          const keys = new Set()
          flat.forEach(({ node }) => {
            for (const m of String(node.draft || '').matchAll(/\[\[cite:([^\]]+)\]\]/g)) splitCiteKeys(m[1]).forEach(k => keys.add(k))
          })
          const cited = [...keys].filter(k => pool.has(k)).length
          const words = flat.reduce((sum, { node }) => sum + chapterWords(node), 0)
          summary.textContent = String(tr('export.exportingSectionsAboutWordsReferences', { sections: flat.length, words, cited }))
          const issues = clientIssues(nodes || S.data.outline)
          issueBox.replaceChildren()
          if (!issues.total) {
            issueBox.appendChild(h('div', null, String(tr('export.noCitationIssuesSelectedScope'))))
          } else {
            issueBox.appendChild(h('div', { style: { color: 'var(--wd-error)' } }, String(tr('export.citationIssuesFoundMissingReferences', { n: issues.total }))))
            const ul = h('ul', { style: { margin: '4px 0 0', paddingLeft: '18px' } })
            const shown = issuesExpanded ? issues.details : issues.details.slice(0, 4)
            shown.forEach(d => ul.appendChild(h('li', null, d)))
            issueBox.appendChild(ul)
            if (issues.details.length > 4) {
              issueBox.appendChild(h('button', { class: 'wd-linkbtn', type: 'button', style: { marginLeft: '0', marginTop: '2px' }, onClick: () => { issuesExpanded = !issuesExpanded; refresh() } }, issuesExpanded ? String(tr('export.hideIssues')) : String(tr('export.showAllOccurrences', { n: issues.details.length }))))
            }
          }
        }
        const noScope = !versionId && emptyScope()
        if (btnMd) btnMd.disabled = noScope
        if (btnDocx) btnDocx.disabled = noScope
        if (btnPreview) btnPreview.disabled = noScope
        if (btnWp) btnWp.disabled = noScope
        if (previewKey !== null && previewKey !== scopeKey()) {
          previewKey = null
          previewBox.replaceChildren(h('div', { class: 'wd-form-hint' }, String(tr('export.scopeStyleChangedPleasePreview'))))
        }
      }

      btnPreview = h('button', { class: 'wd-btn wd-btn-sm', type: 'button', onClick: async () => {
        if (!versionId && emptyScope()) return
        const key = scopeKey()
        btnPreview.disabled = true
        previewBox.replaceChildren(h('div', { class: 'wd-form-hint' }, String(tr('export.generatingPreview'))))
        try {
          try { await flushSave() } catch { /* ignore */ }
          const r = await requestExport({ format: 'md', chapterIds: versionId ? null : idsFor(), styleKey, noteStyle, versionId: versionId || undefined })
          if (scopeKey() !== key) {
            // 请求在途时范围 / 样式又变了：这份预览已经不对应现在的导出内容
            previewBox.replaceChildren(h('div', { class: 'wd-form-hint' }, String(tr('export.scopeStyleChangedPleasePreview'))))
            return
          }
          previewKey = key
          const previewChildren = [
            h('div', { class: 'wd-form-hint', style: { marginBottom: '4px' } }, String(tr('export.previewNotDownloadedReferencesSections', { file: r.filename, refs: r.referenceCount, chapters: r.chapterCount || 0, words: r.wordCount || 0 }))),
          ]
          if (r.warnings && r.warnings.length) {
            previewChildren.push(h('div', { class: 'wd-form-hint', style: { marginBottom: '4px', color: 'var(--wd-warn)' } },
              h('div', { style: { fontWeight: 600 } }, String(tr('export.exportChecksWarnings', { n: r.warnings.length }))),
              h('ul', { style: { margin: '3px 0 0', paddingLeft: '18px' } }, r.warnings.map(w => h('li', null, w)))))
          }
          previewChildren.push(h('pre', { class: 'wd-filepre', style: { maxHeight: '30vh' } }, r.markdown))
          previewBox.replaceChildren(...previewChildren)
        } catch (e) {
          previewBox.replaceChildren(h('div', { class: 'wd-err-text' }, tr('export.previewFailedMsg', { error: (e && e.message) || String(e) })))
        } finally { btnPreview.disabled = !versionId && emptyScope() }
      } }, tr('export.previewMarkdown'))

      btnWp = h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { previewWordLayout: '1' }, onClick: async () => {
        if (!versionId && emptyScope()) return
        btnWp.disabled = true
        try {
          try { await flushSave() } catch { /* ignore */ }
          const r = await api(`/projects/${S.data.project.id}/export/layout-preview`, {
            method: 'POST',
            body: {
              chapterIds: versionId ? null : idsFor(), styleKey, noteStyle, versionId: versionId || undefined,
              styleProfile: docxUseProfile ? profileForExport() : projectProfile,
            },
          })
          openWordLayoutPreviewModal(r)
        } catch (e) {
          toast(String(tr('export.wordLayoutPreviewFailed')) + ((e && e.message) || String(tr('settings.unknownError'))), 'err')
        } finally { btnWp.disabled = !versionId && emptyScope() }
      } }, ic('eye', 12), tr('export.previewWordLayout'))

      const doExport = async format => {
        if (!versionId && emptyScope()) return
        const layout = format !== 'docx' ? undefined
          : docxUseProfile ? { styleProfile: profileForExport(), toc: docxToc, pageNumbers: docxPageNumbers }
          : { template: docxTemplate, toc: docxToc, pageNumbers: docxPageNumbers }
        const ok = await runExport({ format, chapterIds: versionId ? null : idsFor(), styleKey, noteStyle, versionId: versionId || undefined, layout })
        if (ok) closeModal()
      }

      versionSel.addEventListener('change', () => { versionId = versionSel.value || ''; focusId = null; previewBox.replaceChildren(); previewKey = null; refresh() })
      // 版本列表按需取；失败不影响当前文献库导出
      api(`/projects/${S.data.project.id}/versions`).then(r => {
        versionList = Array.isArray(r && r.versions) ? r.versions : []
        versionSel.replaceChildren(h('option', { value: '' }, String(tr('export.currentVersionLatestManuscript'))))
        versionList.forEach(v => {
          const when = String(v.createdAt || '').slice(0, 16).replace('T', ' ')
          const meta = [when, v.chapterCount ? String(tr('export.sections2', { n: v.chapterCount })) : '', v.wordCount ? String(tr('export.words', { n: v.wordCount })) : ''].filter(Boolean).join(' · ')
          versionSel.appendChild(h('option', { value: v.id }, `${v.label || v.id}${meta ? '（' + meta + '）' : ''}`))
        })
        versionSel.value = versionId
      }).catch(() => { /* 版本列表不可用时保持“当前文献库” */ })
      const importInput = h('input', {
        type: 'file', accept: '.md,.markdown,.docx', style: { display: 'none' }, 'aria-hidden': 'true', tabIndex: '-1',
        onChange: e => { const f = e.target.files && e.target.files[0]; e.target.value = ''; analyzeImportFile(f) },
      })
      const importBtn = h('button', { class: 'wd-btn', type: 'button', title: tr('export.importExternallyEditedMarkdownWord'), onClick: () => importInput.click() }, ic('upload', 13), tr('export.importEdits'))
      const footer = [
        h('span', { class: 'wd-form-hint', style: { marginRight: 'auto' } }, tr('export.appliesThisExportOnlyDefaults')),
        importBtn,
        h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, tr('common.cancel')),
        h('button', { class: 'wd-btn' + (defaultFormat === 'docx' ? ' wd-btn-primary' : ''), type: 'button', dataset: { exportDefaultFormat: defaultFormat }, ref: el => { btnDocx = el }, onClick: () => doExport('docx') }, ic('download', 13), tr('export.exportWord')),
        h('button', { class: 'wd-btn' + (defaultFormat === 'md' ? ' wd-btn-primary' : ''), type: 'button', dataset: { exportDefaultFormat: defaultFormat }, ref: el => { btnMd = el }, onClick: () => doExport('md') }, ic('download', 13), tr('export.exportMarkdown')),
      ]
      refresh()
      showModal({
        title: tr('shell.exportAria'),
        width: 720,
        content: h('div', null,
          versionRow,
          h('div', { class: 'wd-form-row', style: { marginTop: '10px' } }, h('label', null, tr('lib.library.scope')), seg),
          list,
          h('div', { class: 'wd-form-row', style: { marginTop: '10px' } }, h('label', null, tr('home.citeStyleTitle')), styleSeg),
          h('div', { class: 'wd-form-row', style: { marginTop: '10px' } }, h('label', null, tr('export.noteExport2')), noteSeg),
          profileRow,
          tplRow,
          h('div', { class: 'wd-form-checkline', style: { display: 'flex', alignItems: 'center', gap: '14px', marginTop: '6px', fontSize: '12px', color: 'var(--wd-text2)' } },
            h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: '5px', cursor: 'pointer' } }, tocCb, tr('export.autoTOCUpdateFieldsWord')),
            h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: '5px', cursor: 'pointer' } }, pageCb, tr('settings.label36')),
            h('span', { style: { opacity: .7 } }, tr('export.affectsWordExportOnly')),
          ),
          summary,
          issueBox,
          h('div', { style: { marginTop: '8px', display: 'flex', gap: '8px', flexWrap: 'wrap' } }, btnPreview, btnWp),
          previewBox,
          importInput,
        ),
        footer,
      })
      // 初始焦点落在当前生效的范围按钮上（按应用设置默认范围 / 「导出当前章节 / 所选章节」入口进来时不该停在「整书」）
      const activeScope = seg.querySelector('.wd-seg-btn.on')
      if (activeScope) { try { activeScope.focus({ preventScroll: true }) } catch { /* ignore */ } }
    }
