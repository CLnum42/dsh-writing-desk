    /* ───────────────────────── actions: 导入完整稿件（Word / Markdown） ───────────────────────── */

    /**
     * 导入一份已经写好的完整稿件：与「导入大纲」只取标题不同，
     * 这里把标题层级、每章正文、脚注 / 尾注（→ 章节注释）一起搬进写作台。
     * 图片不随稿导入（保留图题文字并告知数量）；替换模式导入前服务端会自动留一份 before-import 快照。
     */
    function openImportManuscriptModal() {
      if (projectIsArchived()) { toast(tr('outline.projectIsArchivedReadOnly5'), 'warn'); return }
      if (!S.data.project) return
      let pickedFile = null
      const fileInput = h('input', { type: 'file', accept: '.md,.markdown,.docx', style: { display: 'none' }, 'aria-hidden': 'true', tabIndex: '-1' })
      const fileLabel = h('span', { class: 'wd-form-hint', style: { marginLeft: '8px' } }, tr('outline.noFileSelected'))
      const pickBtn = h('button', { class: 'wd-btn wd-btn-sm', type: 'button', onClick: () => fileInput.click() }, ic('upload', 13), tr('lib.import.chooseFiles2'))
      fileInput.addEventListener('change', () => {
        pickedFile = (fileInput.files && fileInput.files[0]) || null
        fileLabel.textContent = pickedFile ? tr('outline.fileSizeLabel', { name: pickedFile.name, kb: Math.max(1, Math.round(pickedFile.size / 1024)) }) : tr('outline.noFileSelected')
        if (pickedFile) ta.disabled = true
      })
      const ta = h('textarea', { class: 'wd-textarea', rows: 8, placeholder: tr('outline.manuscriptPlaceholder'), style: { width: '100%' } })
      ta.addEventListener('input', () => { if (String(ta.value || '').trim()) { pickedFile = null; fileInput.value = ''; fileLabel.textContent = tr('outline.noFileSelected'); ta.disabled = false } })
      const modeSeg = h('div', { class: 'wd-seg', role: 'group', 'aria-label': tr('outline.importMode') })
      let mode = S.data.outline.length ? 'append' : 'replace'
      const refreshMode = () => {
        modeSeg.replaceChildren()
        ;[['append', tr('outline.appendEndExistingOutline')], ['replace', tr('outline.replaceExistingOutlineAutomaticBackup')]].forEach(([k, label]) => {
          modeSeg.appendChild(h('button', {
            class: 'wd-seg-btn' + (mode === k ? ' on' : ''), type: 'button', 'aria-pressed': mode === k ? 'true' : 'false',
            disabled: k === 'append' && !S.data.outline.length,
            title: k === 'append' && !S.data.outline.length ? tr('outline.currentProjectHasNoSections') : undefined,
            onClick: () => { mode = k; refreshMode() },
          }, label))
        })
      }
      refreshMode()
      const status = h('div', { class: 'wd-form-hint' })
      const okBtn = h('button', { class: 'wd-btn wd-btn-primary', type: 'button' }, tr('outline.importManuscript'))
      okBtn.addEventListener('click', async () => {
        const hasText = String(ta.value || '').trim().length > 0
        if (!pickedFile && !hasText) {
          status.textContent = tr('outline.selectFilePasteMarkdownManuscript')
          status.className = 'wd-err-text'
          return
        }
        okBtn.disabled = true
        status.className = 'wd-form-hint'
        status.textContent = tr('outline.parsingManuscriptGeneratingSections')
        try {
          if (!(await flushSave())) { status.textContent = tr('lib.material.outlineHasNotBeenSaved'); status.className = 'wd-err-text'; okBtn.disabled = false; return }
          const body = { mode, baseRevision: S.data.outlineRevision }
          if (pickedFile) {
            body.dataBase64 = await fileToBase64(pickedFile)
            body.filename = pickedFile.name || tr('outline.manuscript')
            body.format = /\.docx$/i.test(pickedFile.name || '') ? 'docx' : 'md'
          } else {
            body.markdown = ta.value
            body.filename = tr('outline.pastedManuscriptName', { date: new Date().toISOString().slice(0, 10) }) + '.md'
            body.format = 'md'
          }
          const r = await api(`/projects/${S.data.project.id}/manuscript/import`, { method: 'POST', body })
          setOutlineData(Array.isArray(r.chapters) ? r.chapters : [])
          try { clearWordCountCache() } catch { /* ignore */ }
          try { markOutlineSynced() } catch { /* ignore */ }
          if (typeof r.revision === 'number') S.data.outlineRevision = r.revision
          try { setSaveState('saved') } catch { /* ignore */ }
          closeModal(true)
          if (!S.ui.selectedChapterId || !findChapter(S.data.outline, S.ui.selectedChapterId)) {
            const flat = flatten(S.data.outline)
            S.ui.selectedChapterId = flat.length ? flat[0].node.id : null
          }
          try { refreshChapterView() } catch { /* ignore */ }
          const st = r.stats || {}
          const parts = [tr('outline.manuscriptImportedCount', { n: r.imported || 0 }), writingCountText('short', { words: (st.words || 0) })]
          if (st.notes) parts.push(tr('outline.manuscriptNotesConverted', { n: st.notes }))
          if (r.flattened) parts.push(tr('outline.manuscriptFlattened', { n: r.flattened }))
          toast(tr('outline.manuscriptImportDone', { parts: parts.join(' · ') }))
          if (Array.isArray(r.warnings) && r.warnings.length) toast(r.warnings[0], 'warn')
        } catch (e) {
          status.textContent = (e && e.message) || String(e)
          status.className = 'wd-err-text'
          okBtn.disabled = false
        }
      })
      showModal({
        title: tr('outline.importFullManuscriptWordMarkdown'),
        width: 660,
        guard: true,
        content: h('div', null,
          h('div', { class: 'wd-form-row' }, h('label', null, tr('outline.manuscriptFile')), h('div', { style: { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '6px' } }, pickBtn, fileLabel, fileInput),
            h('div', { class: 'wd-form-hint' }, tr('outline.supportsDocxHeadingStylesMd'))),
          h('div', { class: 'wd-form-row' }, h('label', null, tr('outline.pasteMarkdownManuscriptDirectly')), ta),
          h('div', { class: 'wd-form-row' }, h('label', null, tr('outline.importMode')), modeSeg),
          status,
        ),
        footer: [h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, tr('common.cancel')), okBtn],
      })
    }
