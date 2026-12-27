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
              ? `「${node.title}」引用了不在文献池中的键 ${key}`
              : `「${node.title}」引用了未分配给本章的文献 ${key}`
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
        throw new Error(msg || `导出失败（HTTP ${res.status}）`)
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
      const note = progressToast({ title: format === 'docx' ? '正在生成 Word 文档…' : '正在生成 Markdown…', onCancel: () => ac.abort() })
      try {
        const openAfter = appPref('exportOpenAfter', false) === true
        const r = await requestExport({ format, chapterIds: versionId ? null : chapterIds, styleKey, noteStyle, versionId, layout, signal: ac.signal, openAfter })
        downloadBlob(r.blob, r.filename)
        if (r.warnings.length) toast(r.warnings[0], 'warn')
        const scoped = versionId ? '（按历史版本）' : (Array.isArray(chapterIds) && chapterIds.length ? '（所选章节）' : '')
        const openedTip = r.savedPath ? '，已在项目 exports/ 下自动打开' : ''
        note.finish((format === 'docx' ? `已导出 Word 文档${scoped}` : `已导出 Markdown${scoped}（${r.referenceCount || 0} 条参考文献）`) + openedTip)
        return true
      } catch (e) {
        if (ac.signal.aborted || (e && e.name === 'AbortError')) note.finish('已取消导出', 'warn')
        else note.finish('导出失败：' + e.message, 'err')
        return false
      }
    }

    async function exportProject(format) {
      if (!S.data.project) return
      try { await flushSave() } catch { /* ignore */ }
      const issues = clientIssues()
      if (issues.total > 0) {
        const ok = await confirmDialog({
          title: '引用检查提醒',
          message: `发现 ${issues.total} 处引用问题：\n${issues.details.slice(0, 8).join('\n')}${issues.details.length > 8 ? '\n…' : ''}\n\n仍要继续导出吗？（缺失文献会在正文中显示为 [?缺失文献:键]）`,
          confirmText: '仍然导出',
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
        fr.onerror = () => reject(fr.error || new Error('读取文件失败'))
        fr.readAsDataURL(file)
      })
    }

    function gitSyncSuffix(g) {
      if (!g || g.skipped) return ''
      if (g.ok && g.pushed) return '，已同步推送到 GitHub'
      if (g.ok && g.committed && !g.pushed) return '（本地 Git 已提交，未推送到 GitHub）'
      if (g.ok) return '（GitHub 已是最新）'
      if (g.pushError) return '；但 GitHub 推送失败，稍后会自动重试：' + g.pushError
      if (g.error) return '；但 Git 同步失败：' + g.error
      return ''
    }

    /** 回导预览弹窗：展示分章差异、告警与「导出后本地又改过」确认，再应用并生成新版本。 */
    function openImportPreview(preview, upload) {
      const chapters = Array.isArray(preview.chapters) ? preview.chapters : []
      const rows = chapters.map(item => {
        const changed = item.status === 'changed'
        const badges = []
        badges.push(h('span', { class: 'wd-badge ' + (changed ? 'wd-badge-accent' : 'wd-badge-ok') }, changed ? '有修改' : '未变化'))
        if (item.staleSinceExport) badges.push(h('span', { class: 'wd-badge wd-badge-warn', title: '导出后本地又改过；导入时未改段落仍保留原结构' }, '导出后本地有修改'))
        if (item.structuredRefsAtRisk) badges.push(h('span', { class: 'wd-badge wd-badge-warn', title: '部分引用无法还原为结构化对象，将保留为普通文字' }, '含结构化引用'))
        const detail = []
        if (item.titleChanged) detail.push(`标题：「${item.title}」→「${item.importedTitle}」`)
        if (item.bodyChanged) detail.push(`改动段落 ${item.blocksChanged} 块 · 字数 ${item.deltaWords >= 0 ? '+' : ''}${item.deltaWords}（${item.oldWords} → ${item.newWords}）`)
        if (item.notesAdded || item.notesUpdated) detail.push(`注释：更新 ${item.notesUpdated || 0} 条 / 新增 ${item.notesAdded || 0} 条`)
        if (item.preservedStructured) detail.push(`保留结构化段落 ${item.preservedStructured} 块`)
        if (item.restoredStructured) detail.push(`已还原结构化引用 ${item.restoredStructured} 处`)
        if (!detail.length) detail.push('内容与导出版本一致')
        return h('div', { class: 'wd-import-preview-row', style: { padding: '8px 10px', border: '1px solid var(--wd-border-soft)', borderRadius: '8px', marginBottom: '6px', background: 'var(--wd-bg)' } },
          h('div', { style: { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '6px' } },
            h('strong', { style: { fontSize: '13px' } }, item.importedTitle || item.title || '未命名章节'),
            ...badges,
          ),
          h('div', { class: 'wd-form-hint', style: { marginTop: '4px' } }, detail.join(' · ')),
        )
      })
      const infoLines = []
      if (preview.hasMeta && preview.meta) {
        const m = preview.meta
        const when = m.exportedAt ? String(m.exportedAt).slice(0, 16).replace('T', ' ') : ''
        infoLines.push(`来源：${m.projectName || '未记录项目名'}${when ? ' · 导出时间 ' + when : ''}${m.versionId ? ' · 历史版本 ' + m.versionId : ''}`)
        infoLines.push(`${m.scope === 'selected' ? '所选章节导出' : '全稿导出'} · 引用样式 ${m.styleKey === 'apa' ? 'APA 7' : 'GB/T 7714-2015'} · 注释 ${m.noteStyle === 'endnote' ? '尾注' : '脚注'}`)
      } else {
        infoLines.push('未找到导出标记，已按章节标题匹配，请核对下方章节。')
      }
      const warnings = Array.isArray(preview.warnings) ? preview.warnings : []
      const warningBox = warnings.length
        ? h('div', { class: 'wd-form-hint', style: { marginTop: '8px', color: 'var(--wd-warn)' } },
            h('div', { style: { fontWeight: 600 } }, `导入提醒（${warnings.length}）`),
            h('ul', { style: { margin: '4px 0 0', paddingLeft: '18px' } }, warnings.map(w => h('li', null, w))))
        : null
      let staleOk = !preview.requiresStaleConfirm
      let applyBtn = null
      const syncApply = () => { if (applyBtn) applyBtn.disabled = !preview.canApply || !staleOk }
      const staleRow = preview.requiresStaleConfirm
        ? h('label', { class: 'wd-form-hint', style: { display: 'flex', alignItems: 'flex-start', gap: '8px', marginTop: '10px', padding: '8px 10px', borderRadius: '8px', background: 'var(--wd-warn-soft)', color: 'var(--wd-warn)' } },
            h('input', { type: 'checkbox', onChange: e => { staleOk = !!e.target.checked; syncApply() } }),
            h('span', null, '导出后本地有新修改；继续会以文件内容为准覆盖，未改段落保留原结构。应用前自动备份。'),
          )
        : null
      const notice = h('div', { class: 'wd-form-hint', style: { marginTop: '8px' } },
        '只更新文件中出现的章节，不删除本地章节；应用前自动备份，应用后生成新版本并同步 Git。')
      applyBtn = h('button', { class: 'wd-btn wd-btn-primary', type: 'button', ref: el => { applyBtn = el }, onClick: async () => {
        if (applyBtn.disabled) return
        applyBtn.disabled = true
        applyBtn.textContent = '正在导入…'
        try {
          if (!(await flushSave())) throw new Error('当前修改尚未保存成功')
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
          const versionLabel = (r.version && r.version.label) || '新版本'
          toast(`已导入 ${appliedCount} 个章节的外部修改，并生成新版本「${versionLabel}」${gitSyncSuffix(r.git)}`, r.git && !r.git.ok ? 'warn' : '')
        } catch (e) {
          applyBtn.disabled = false
          applyBtn.textContent = '导入并生成新版本'
          syncApply()
          toast('导入失败：' + e.message, 'err')
        }
      } }, '导入并生成新版本')
      syncApply()
      const metaLine = h('div', { class: 'wd-form-hint', style: { marginBottom: '8px' } },
        infoLines.map((line, i) => h('div', { key: i }, line)))
      const summaryLine = h('div', { style: { marginBottom: '8px', fontSize: '13px' } },
        h('strong', null, preview.filename || upload.filename || '导入文件'),
        ` · ${preview.changedCount || 0} 章有修改 · ${preview.unchangedCount || 0} 章未变化${preview.canApply ? '' : '（没有可应用的修改）'}`)
      showModal({
        title: '导入外部修改',
        width: 720,
        content: h('div', null,
          metaLine,
          summaryLine,
          h('div', { style: { maxHeight: '44vh', overflow: 'auto', paddingRight: '2px' } }, rows.length ? rows : h('div', { class: 'wd-empty' }, '没有可预览的章节')),
          warningBox,
          staleRow,
          notice,
        ),
        footer: [
          h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, '取消'),
          applyBtn,
        ],
      })
    }

    /** 选择导出的 .md / .docx 文件 → 上传预览 → 打开回导预览弹窗。 */
    async function analyzeImportFile(file) {
      if (!file) return
      if (file.size > 30 * 1024 * 1024) { toast('导入文件超过 30 MB 限制', 'err'); return }
      const filename = file.name || 'export.md'
      const fmt = /\.docx$/i.test(filename) ? 'docx' : 'md'
      const note = progressToast({ title: `正在分析「${filename}」…` })
      try {
        if (!(await flushSave())) throw new Error('当前修改尚未保存成功')
        const dataBase64 = await fileToBase64(file)
        const preview = await api(`/projects/${S.data.project.id}/export/import/preview`, {
          method: 'POST',
          body: { filename, format: fmt, dataBase64 },
        })
        note.finish('分析完成')
        const upload = { filename, format: fmt, dataBase64 }
        if (document.querySelector('.wd-overlay')) closeModal(true)
        openImportPreview(preview, upload)
      } catch (e) {
        note.finish('分析失败：' + e.message, 'err')
      }
    }

    /**
     * 导出弹窗：可选范围（整书 / 当前章节 / 所选章节）、本次引用样式，先看引用检查与 Markdown 预览，再导出。
     * 范围导出时参考文献按导出范围重新编号。
     */
