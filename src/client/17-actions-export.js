    /* ───────────────────────── actions: export ───────────────────────── */

    /** 引用检查：不传 chapters 时检查整书；opts.includeHandled 时连已忽略 / 已解决条目也返回（修订清单用）。 */
    function clientIssues(chapters, opts = {}) {
      const pool = new Set(S.data.refs.filter(r => r && r.status !== 'missing').map(r => r.key))
      let missing = 0, unassigned = 0
      const items = []
      const seen = new Set()  // 与服务端 collectIssues 同口径：同一章同一文献键同一原因只计一次，避免“底栏 N 处”与检查弹窗条数不一致
      const re = /\[\[cite:([^\]]+)\]\]/g
      for (const { node } of flatten(chapters || S.data.outline)) {
        const draft = String(node.draft || '')
        let m
        re.lastIndex = 0
        while ((m = re.exec(draft))) {
          const assigned = expandCitationKeys(node.refKeys)
          for (const key of splitCiteKeys(m[1])) {
            let reason = ''
            if (!pool.has(key)) reason = 'missing'
            else if (assigned.length && !assigned.includes(key)) reason = 'unassigned'
            if (!reason) continue
            const sig = `${node.id}|${key}|${reason}`
            if (seen.has(sig)) continue
            seen.add(sig)
            const text = reason === 'missing'
              ? tr('export.citesKeyWhichIsNot', { title: (node.title), key: (key) })
              : tr('export.citesReferenceWhichIsNot', { title: (node.title), key: (key) })
            // items 带上章节与文献键，总览「规范检查」页签与引用检查弹窗里每一条都能点开说明并跳到对应章节处理
            const item = { chapterId: node.id, chapterTitle: node.title || '', key, reason, text }
            if (!(opts && opts.includeHandled) && revisionIsHandledStatus(revisionStatusOfCitation(item))) continue
            if (reason === 'missing') missing++
            else unassigned++
            items.push(item)
          }
        }
      }
      return { missing, unassigned, total: missing + unassigned, details: items.map(x => x.text), items }
    }

    function downloadBlob(blob, filename) {
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = filename || 'download'
      a.style.display = 'none'
      document.body.appendChild(a)
      a.click()
      setTimeout(() => { a.remove(); URL.revokeObjectURL(url) }, 4000)
    }

    function cloneNodes(nodes) {
      return (nodes || []).map(n => ({ ...n, children: cloneNodes(n.children) }))
    }

    /** 导出范围：选中的章节连同其子章节，保持大纲顺序；ids 为空返回 null（整书）。
     *  直接复用 shared/outline-core.js 的 selectChapters（与服务端导出接口同一份实现，不再两边各写一份）。 */
    function scopeChapters(ids) {
      return selectChapters(S.data.outline, ids)
    }

    function subtreeIds(node) {
      const out = []
      const walk = n => { out.push(n.id); (n.children || []).forEach(walk) }
      walk(node)
      return out
    }

    /** 调导出接口但不下载。返回 { blob, filename, markdown?, warnings, referenceCount }。 */
    async function requestExport({ format = 'md', chapterIds = null, styleKey, noteStyle = 'footnote', versionId, layout, signal, openAfter = false } = {}) {
      const payload = { format, noteStyle }
      if (openAfter) payload.openAfter = true
      if (Array.isArray(chapterIds) && chapterIds.length) payload.chapterIds = chapterIds
      if (styleKey) payload.styleKey = styleKey
      if (versionId) payload.versionId = versionId
      if (format === 'docx' && layout && typeof layout === 'object') payload.layout = layout
      const res = await fetch(BASE + `/projects/${S.data.project.id}/export`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
        credentials: 'same-origin',
        signal,
      })
      if (!res.ok) {
        let msg = ''
        try { const j = await res.json(); msg = j.error || '' } catch { /* ignore */ }
        throw new Error(msg || tr('export.httpFailedMsg', { status: res.status }))
      }
      if (format === 'md') {
        const r = await res.json()
        return {
          blob: new Blob([r.markdown], { type: 'text/markdown;charset=utf-8' }),
          filename: r.filename || `${S.data.project.name}.md`,
          markdown: r.markdown,
          warnings: r.warnings || [],
          referenceCount: r.referenceCount || 0,
          chapterCount: r.chapterCount || 0,
          wordCount: r.wordCount || 0,
          exportId: r.exportId || '',
          exportedAt: r.exportedAt || '',
          savedPath: r.savedPath || '',
        }
      }
      const warnings = []
      const warnRaw = res.headers.get('x-writing-desk-warnings')
      if (warnRaw) { try { warnings.push(...JSON.parse(decodeURIComponent(warnRaw))) } catch { /* ignore */ } }
      const fnRaw = res.headers.get('x-writing-desk-filename')
      const savedRaw = res.headers.get('x-writing-desk-saved-path')
      const docxWarnings = warnings.slice()
      const chapterCountRaw = res.headers.get('x-writing-desk-chapter-count')
      const wordCountRaw = res.headers.get('x-writing-desk-word-count')
      return {
        blob: await res.blob(),
        filename: fnRaw ? decodeURIComponent(fnRaw) : `${S.data.project.name}.docx`,
        warnings: docxWarnings,
        referenceCount: 0,
        chapterCount: Number(chapterCountRaw) || 0,
        wordCount: Number(wordCountRaw) || 0,
        savedPath: savedRaw ? decodeURIComponent(savedRaw) : '',
      }
    }

    /** 导出并下载：带进度通知，可取消。成功返回 true。 */
    async function runExport({ format = 'md', chapterIds = null, styleKey, noteStyle = 'footnote', versionId, layout } = {}) {
      if (!S.data.project) return false
      try { await flushSave() } catch { /* ignore */ }
      const ac = new AbortController()
      const note = progressToast({ title: format === 'docx' ? tr('export.generatingWordDocument') : tr('export.generatingMarkdown'), onCancel: () => ac.abort() })
      try {
        const openAfter = appPref('exportOpenAfter', false) === true
        const r = await requestExport({ format, chapterIds: versionId ? null : chapterIds, styleKey, noteStyle, versionId, layout, signal: ac.signal, openAfter })
        downloadBlob(r.blob, r.filename)
        if (r.warnings.length) toast(r.warnings[0], 'warn')
        const scoped = versionId ? tr('export.scopeSuffixHistory') : (Array.isArray(chapterIds) && chapterIds.length ? tr('export.scopeSuffixSelected') : '')
        const openedTip = r.savedPath ? tr('export.openedAutomaticallyUnderProjectExports') : ''
        note.finish((format === 'docx' ? tr('export.exportedWordDone', { scope: scoped }) : tr('export.exportedMdDone', { scope: scoped, refs: r.referenceCount || 0 })) + openedTip)
        return true
      } catch (e) {
        if (ac.signal.aborted || (e && e.name === 'AbortError')) note.finish(tr('export.exportCancelled'), 'warn')
        else note.finish(tr('export.exportFailedMsg', { error: (e && e.message) || String(e) }), 'err')
        return false
      }
    }

    async function exportProject(format) {
      if (!S.data.project) return
      try { await flushSave() } catch { /* ignore */ }
      const issues = clientIssues()
      if (issues.total > 0) {
        const ok = await confirmDialog({
          title: tr('export.citationCheckReminder'),
          message: tr('export.citationIssuesConfirmMsg', { total: issues.total, details: issues.details.slice(0, 8).join('\n') + (issues.details.length > 8 ? '\n…' : '') }),
          confirmText: tr('export.exportAnyway'),
        })
        if (!ok) return
      }
      await runExport({ format })
    }

    async function fileToBase64(file) {
      if (file && typeof file.arrayBuffer === 'function') {
        const buf = await file.arrayBuffer()
        const bytes = new Uint8Array(buf)
        let bin = ''
        const chunk = 0x8000
        for (let i = 0; i < bytes.length; i += chunk) {
          bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk))
        }
        return btoa(bin)
      }
      return await new Promise((resolve, reject) => {
        const fr = new FileReader()
        fr.onload = () => {
          const s = String(fr.result || '')
          const idx = s.indexOf(',')
          resolve(idx >= 0 ? s.slice(idx + 1) : s)
        }
        fr.onerror = () => reject(fr.error || new Error(tr('export.failedReadFile')))
        fr.readAsDataURL(file)
      })
    }

    function gitSyncSuffix(g) {
      if (!g || g.skipped) return ''
      if (g.ok && g.pushed) return tr('export.syncedPushedGitHub')
      if (g.ok && g.committed && !g.pushed) return tr('export.localGitCommittedNotPushed')
      if (g.ok) return tr('export.githubIsUpDate')
      if (g.pushError) return tr('export.gitPushFailedSuffixMsg', { error: g.pushError })
      if (g.error) return tr('export.gitSyncFailedSuffixMsg', { error: g.error })
      return ''
    }

    /** 回导预览弹窗：展示分章差异、告警与「导出后本地又改过」确认，再应用并生成新版本。 */
    function openImportPreview(preview, upload) {
      const chapters = Array.isArray(preview.chapters) ? preview.chapters : []
      const rows = chapters.map(item => {
        const changed = item.status === 'changed'
        const badges = []
        badges.push(h('span', { class: 'wd-badge ' + (changed ? 'wd-badge-accent' : 'wd-badge-ok') }, changed ? tr('export.modified') : tr('export.unchanged')))
        if (item.staleSinceExport) badges.push(h('span', { class: 'wd-badge wd-badge-warn', title: tr('export.editedLocallyAfterExportUnchanged') }, tr('export.localFileModifiedAfterExport')))
        if (item.structuredRefsAtRisk) badges.push(h('span', { class: 'wd-badge wd-badge-warn', title: tr('export.someCitationsCannotBeRestored') }, tr('export.includesStructuredCitations')))
        const detail = []
        if (item.titleChanged) detail.push(tr('export.diffTitleChanged', { oldTitle: item.title, newTitle: item.importedTitle }))
        if (item.bodyChanged) detail.push(tr('export.diffBodyChanged', { blocks: item.blocksChanged, delta: (item.deltaWords >= 0 ? '+' : '') + item.deltaWords, oldWords: item.oldWords, newWords: item.newWords }))
        if (item.notesAdded || item.notesUpdated) detail.push(tr('export.diffNotesChanged', { updated: item.notesUpdated || 0, added: item.notesAdded || 0 }))
        if (item.preservedStructured) detail.push(tr('export.diffStructuredPreserved', { n: item.preservedStructured }))
        if (item.restoredStructured) detail.push(tr('export.diffStructuredRestored', { n: item.restoredStructured }))
        if (!detail.length) detail.push(tr('export.contentMatchesExportedVersion'))
        return h('div', { class: 'wd-import-preview-row', style: { padding: '8px 10px', border: '1px solid var(--wd-border-soft)', borderRadius: '8px', marginBottom: '6px', background: 'var(--wd-bg)' } },
          h('div', { style: { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '6px' } },
            h('strong', { style: { fontSize: '13px' } }, item.importedTitle || item.title || tr('lib.material.untitledSection')),
            ...badges,
          ),
          h('div', { class: 'wd-form-hint', style: { marginTop: '4px' } }, detail.join(' · ')),
        )
      })
      const infoLines = []
      if (preview.hasMeta && preview.meta) {
        const m = preview.meta
        const when = m.exportedAt ? String(m.exportedAt).slice(0, 16).replace('T', ' ') : ''
        infoLines.push(tr('export.importSourceProject', { name: m.projectName || tr('export.unrecordedProjectName') }) + (when ? tr('export.importSourceTime', { when }) : '') + (m.versionId ? tr('export.importSourceVersion', { id: m.versionId }) : ''))
        infoLines.push(tr('export.importScopeStyleLine', { scope: m.scope === 'selected' ? tr('export.scopeSelectedExport') : tr('export.scopeFullExport'), style: m.styleKey === 'apa' ? 'APA 7' : 'GB/T 7714-2015', notes: m.noteStyle === 'endnote' ? tr('export.endnotes') : tr('export.footnotes') }))
      } else {
        infoLines.push(tr('export.noExportMarkerFoundMatched'))
      }
      const warnings = Array.isArray(preview.warnings) ? preview.warnings : []
      const warningBox = warnings.length
        ? h('div', { class: 'wd-form-hint', style: { marginTop: '8px', color: 'var(--wd-warn)' } },
            h('div', { style: { fontWeight: 600 } }, tr('export.importWarningsTitle', { n: warnings.length })),
            h('ul', { style: { margin: '4px 0 0', paddingLeft: '18px' } }, warnings.map(w => h('li', null, w))))
        : null
      let staleOk = !preview.requiresStaleConfirm
      let applyBtn = null
      const syncApply = () => { if (applyBtn) applyBtn.disabled = !preview.canApply || !staleOk }
      const staleRow = preview.requiresStaleConfirm
        ? h('label', { class: 'wd-form-hint', style: { display: 'flex', alignItems: 'flex-start', gap: '8px', marginTop: '10px', padding: '8px 10px', borderRadius: '8px', background: 'var(--wd-warn-soft)', color: 'var(--wd-warn)' } },
            h('input', { type: 'checkbox', onChange: e => { staleOk = !!e.target.checked; syncApply() } }),
            h('span', null, tr('export.thereAreLocalEditsNewer')),
          )
        : null
      const notice = h('div', { class: 'wd-form-hint', style: { marginTop: '8px' } },
        tr('export.updatesOnlySectionsPresentFile'))
      applyBtn = h('button', { class: 'wd-btn wd-btn-primary', type: 'button', ref: el => { applyBtn = el }, onClick: async () => {
        if (applyBtn.disabled) return
        applyBtn.disabled = true
        applyBtn.textContent = tr('export.importing')
        try {
          if (!(await flushSave())) throw new Error(tr('export.currentChangesNotSavedYet'))
          const r = await api(`/projects/${S.data.project.id}/export/import/apply`, {
            method: 'POST',
            body: { filename: upload.filename, format: upload.format, dataBase64: upload.dataBase64, allowStale: staleOk },
          })
          setOutlineData(r.chapters)
          clearWordCountCache()
          markOutlineSynced()
          if (typeof r.revision === 'number') S.data.outlineRevision = r.revision
          S.data.versions = r.versions || S.data.versions
          S.transient.versionPicks = []
          setSaveState('saved')
          S.transient.preview = null
          const flat = flatten(S.data.outline)
          if (!S.ui.selectedChapterId || !findChapter(S.data.outline, S.ui.selectedChapterId)) S.ui.selectedChapterId = flat.length ? flat[0].node.id : null
          closeAllModals()
          render()
          const appliedCount = Array.isArray(r.applied) ? r.applied.length : 0
          const versionLabel = (r.version && r.version.label) || tr('export.newVersion')
          toast(tr('export.importAppliedToast', { n: appliedCount, label: versionLabel, sync: gitSyncSuffix(r.git) }), r.git && !r.git.ok ? 'warn' : '')
        } catch (e) {
          applyBtn.disabled = false
          applyBtn.textContent = tr('export.importNewVersion')
          syncApply()
          toast(tr('settings.importFailed') + e.message, 'err')
        }
      } }, tr('export.importNewVersion'))
      syncApply()
      const metaLine = h('div', { class: 'wd-form-hint', style: { marginBottom: '8px' } },
        infoLines.map((line, i) => h('div', { key: i }, line)))
      const summaryLine = h('div', { style: { marginBottom: '8px', fontSize: '13px' } },
        h('strong', null, preview.filename || upload.filename || tr('export.importFile')),
        ' · ' + tr('export.importSummaryCounts', { changed: preview.changedCount || 0, unchanged: preview.unchangedCount || 0, blocked: preview.canApply ? '' : tr('export.noApplicableChangesParen') }))
      showModal({
        title: tr('export.importExternalChanges'),
        width: 720,
        content: h('div', null,
          metaLine,
          summaryLine,
          h('div', { style: { maxHeight: '44vh', overflow: 'auto', paddingRight: '2px' } }, rows.length ? rows : h('div', { class: 'wd-empty' }, tr('export.noSectionsPreview'))),
          warningBox,
          staleRow,
          notice,
        ),
        footer: [
          h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, tr('common.cancel')),
          applyBtn,
        ],
      })
    }

    /** 选择导出的 .md / .docx 文件 → 上传预览 → 打开回导预览弹窗。 */
    async function analyzeImportFile(file) {
      if (!file) return
      if (file.size > 30 * 1024 * 1024) { toast(tr('export.importFileExceedsMBLimit'), 'err'); return }
      const filename = file.name || 'export.md'
      const fmt = /\.docx$/i.test(filename) ? 'docx' : 'md'
      const note = progressToast({ title: tr('export.analyzingFile', { name: filename }) })
      try {
        if (!(await flushSave())) throw new Error(tr('export.currentChangesNotSavedYet'))
        const dataBase64 = await fileToBase64(file)
        const preview = await api(`/projects/${S.data.project.id}/export/import/preview`, {
          method: 'POST',
          body: { filename, format: fmt, dataBase64 },
        })
        note.finish(tr('export.analysisComplete'))
        const upload = { filename, format: fmt, dataBase64 }
        if (document.querySelector('.wd-overlay')) closeModal(true)
        openImportPreview(preview, upload)
      } catch (e) {
        note.finish(tr('export.analysisFailed') + e.message, 'err')
      }
    }

    /**
     * 导出弹窗：可选范围（整书 / 当前章节 / 所选章节）、本次引用样式，先看引用检查与 Markdown 预览，再导出。
     * 范围导出时参考文献按导出范围重新编号。
     */
