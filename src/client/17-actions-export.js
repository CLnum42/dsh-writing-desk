    /* ───────────────────────── actions: export ───────────────────────── */

    /** 引用检查：不传 chapters 时检查整书。 */
    function clientIssues(chapters) {
      const pool = new Set(S.data.refs.filter(r => r && r.status !== 'missing').map(r => r.key))
      let missing = 0, unassigned = 0
      const details = []
      const seen = new Set()  // 与服务端 collectIssues 同口径：同一章同一文献键同一原因只计一次，避免“底栏 N 处”与检查弹窗条数不一致
      const re = /\[\[cite:([^\]]+)\]\]/g
      for (const { node } of flatten(chapters || S.data.outline)) {
        const draft = String(node.draft || '')
        let m
        re.lastIndex = 0
        while ((m = re.exec(draft))) {
          for (const key of splitCiteKeys(m[1])) {
            let reason = ''
            if (!pool.has(key)) reason = 'missing'
            else if (node.refKeys?.length && !node.refKeys.includes(key)) reason = 'unassigned'
            if (!reason) continue
            const sig = `${node.id}|${key}|${reason}`
            if (seen.has(sig)) continue
            seen.add(sig)
            if (reason === 'missing') { missing++; details.push(`「${node.title}」引用了不在文献池中的键 ${key}`) }
            else { unassigned++; details.push(`「${node.title}」引用了未分配给本章的文献 ${key}`) }
          }
        }
      }
      return { missing, unassigned, total: missing + unassigned, details }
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
        const openAfter = typeof appPref === 'function' && appPref('exportOpenAfter', false) === true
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
      if (!g) return ''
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
        if (item.staleSinceExport) badges.push(h('span', { class: 'wd-badge wd-badge-warn', title: '该章节在导出之后又在本地改过；导入会以文件内容为基准覆盖，未修改段落仍保留本地结构化内容' }, '导出后本地有修改'))
        if (item.structuredRefsAtRisk) badges.push(h('span', { class: 'wd-badge wd-badge-warn', title: '部分修改段落里的文献引用 / 交叉引用没能按导出时的显示文字还原为结构化对象，会保留为普通文字；其余引用与未修改段落保留结构化对象' }, '含结构化引用'))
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
        infoLines.push(`${m.scope === 'selected' ? '所选章节导出' : '全文导出'} · 引用样式 ${m.styleKey === 'apa' ? 'APA 7' : 'GB/T 7714-2015'} · 注释 ${m.noteStyle === 'endnote' ? '尾注' : '脚注'}`)
      } else {
        infoLines.push('未找到导出标记（可能是旧版本导出，或文末标记被删除），已按章节标题回退匹配，请核对下方章节。')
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
            h('span', null, '当前项目在导出后有新的修改。导入会以导出文件内容为基准覆盖这些修改（逐块合并：未修改段落保留当前结构化内容）；应用前仍会自动备份一份快照。我确认继续。'),
          )
        : null
      const notice = h('div', { class: 'wd-form-hint', style: { marginTop: '8px' } },
        '导入只更新文件中出现的章节，不会删除本地章节；应用前自动保存「导入外部修改前」快照，应用后生成新的版本提交并同步 Git。')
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
          S.data.outline = r.chapters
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
    function openExportModal({ scope, format } = {}) {
      if (!S.data.project) return
      const hit = S.ui.selectedChapterId ? findChapter(S.data.outline, S.ui.selectedChapterId) : null
      // #8 应用设置 · 导出默认：未显式指定范围时使用默认范围；默认格式决定主按钮
      const prefScope = ['all', 'current', 'selected'].includes(appPref('exportScope', 'all')) ? appPref('exportScope', 'all') : 'all'
      const initScope = scope || prefScope
      let mode = initScope === 'current' && !hit ? 'all' : initScope
      const defaultFormat = format === 'md' || format === 'docx' ? format : (appPref('exportFormat', 'docx') === 'md' ? 'md' : 'docx')
      // #12：默认引用样式与注释方式来自项目的投稿格式（可本次导出临时覆盖）
      const projectProfile = (typeof styleProfileActive === 'function' && styleProfileActive()) || (typeof normalizeStyleProfile === 'function' ? normalizeStyleProfile({}) : {})
      const profileCitation = projectProfile && projectProfile.citation ? projectProfile.citation.style : ''
      let styleKey = profileCitation === 'apa' || S.data.project.citationStyle === 'apa' ? 'apa' : 'gb7714'
      let noteStyle = projectProfile && projectProfile.notes && projectProfile.notes.style === 'endnote' ? 'endnote' : 'footnote'
      // DOCX 排版：默认由项目投稿格式驱动；取消勾选后退回旧三套模板（模板 + 自动目录 + 页码）
      // #8 应用设置 · 导出默认：是否按 Profile、旧模板、目录与页码默认值
      let docxUseProfile = appPref('exportUseProfile', true) !== false
      let profileChoice = '__project__'
      const prefTpl = appPref('exportTemplate', 'standard')
      let docxTemplate = ['standard', 'thesis', 'manuscript'].includes(prefTpl) ? prefTpl : 'standard'
      let docxToc = hasAppPref('exportToc') ? appPref('exportToc', true) === true : (projectProfile && projectProfile.layout ? projectProfile.layout.toc !== false : true)
      let docxPageNumbers = appPref('exportPageNumbers', true) !== false
      const savedProfiles = (() => {
        const raw = Array.isArray(S.data.project && S.data.project.styleProfiles) ? S.data.project.styleProfiles : []
        try { return raw.filter(p => p && typeof p === 'object').map(p => normalizeStyleProfile(p)) } catch { return [] }
      })()
      const profileForExport = () => {
        if (profileChoice === '__project__') return projectProfile
        if (String(profileChoice).startsWith('saved:')) {
          const hit = savedProfiles[Number(String(profileChoice).slice(6))]
          if (hit) return hit
        }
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
      const versionRow = h('div', { class: 'wd-form-row', style: { marginTop: '10px' } }, h('label', null, '版本'))
      const versionSel = h('select', { class: 'wd-input', 'aria-label': '导出哪个版本', style: { maxWidth: '420px' } }, h('option', { value: '' }, '当前文献库（最新稿件）'))
      versionRow.appendChild(versionSel)
      const seg = h('div', { class: 'wd-seg', role: 'group', 'aria-label': '导出范围' })
      const styleSeg = h('div', { class: 'wd-seg', role: 'group', 'aria-label': '引用样式' })
      const noteSeg = h('div', { class: 'wd-seg', role: 'group', 'aria-label': '注释导出方式' })
      const tplSeg = h('div', { class: 'wd-seg', role: 'group', 'aria-label': 'DOCX 排版模板' })
      const tplDesc = h('div', { class: 'wd-form-hint', style: { marginTop: '4px' } })
      const profileSel = h('select', { class: 'wd-input', dataset: { exportProfileSel: '1' }, 'aria-label': 'Word 排版投稿格式', style: { maxWidth: '320px' } })
      profileSel.appendChild(h('option', { value: '__project__' }, `当前投稿格式：${projectProfile.label || projectProfile.name || '未命名'}`))
      savedProfiles.forEach((p, i) => {
        if (p.id === projectProfile.id) return
        profileSel.appendChild(h('option', { value: 'saved:' + i }, `已保存：${p.name || '未命名'}`))
      })
      if (typeof STYLE_PRESETS !== 'undefined') {
        for (const pr of STYLE_PRESETS) profileSel.appendChild(h('option', { value: pr.id }, `临时使用预设：${pr.label}`))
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
        h('label', null, 'Word 投稿格式'),
        h('div', { style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' } },
          h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: '5px', cursor: 'pointer' } }, useProfileCb, '按投稿格式排版（推荐）'),
          profileSel,
        ),
        h('div', { class: 'wd-form-hint', style: { marginTop: '4px' } }, '勾选时字体 / 字号 / 行距 / 页边距 / 三线表 / 行号 / 匿名等全部由同一份投稿格式驱动；导出前可先看「预览 Word 版式」。取消勾选可退回下方旧模板。'),
      )
      const tplRow = h('div', { class: 'wd-form-row', style: { marginTop: '10px' } }, h('label', null, 'Word 排版模板（旧模板）'), tplSeg, tplDesc)
      const tocCb = h('input', { type: 'checkbox', checked: docxToc, onChange: e => { docxToc = !!e.target.checked } })
      const pageCb = h('input', { type: 'checkbox', checked: docxPageNumbers, onChange: e => { docxPageNumbers = !!e.target.checked } })
      const list = h('div', { class: 'wd-pick-list', style: { maxHeight: '32vh', overflow: 'auto' } })
      const summary = h('div', { class: 'wd-form-hint', style: { marginTop: '8px' } })
      const issueBox = h('div', { class: 'wd-form-hint', style: { marginTop: '6px' } })
      const previewBox = h('div', { style: { marginTop: '8px' } })
      const idsFor = () => (mode === 'all' ? null : mode === 'current' ? (hit ? [hit.node.id] : null) : [...selected])
      const emptyScope = () => { const ids = idsFor(); return ids !== null && !ids.length }

      const refresh = () => {
        seg.replaceChildren()
        ;[['all', '全文'], ['current', '当前章节'], ['selected', '所选章节']].forEach(([k, label]) => {
          seg.appendChild(h('button', {
            class: 'wd-seg-btn' + (mode === k && !versionId ? ' on' : ''),
            type: 'button',
            disabled: versionId ? true : (k === 'current' && !hit),
            title: versionId ? '按历史版本导出时固定导出该版本的整份快照' : undefined,
            'aria-pressed': mode === k && !versionId ? 'true' : 'false',
            onClick: () => { mode = k; refresh() },
          }, label))
        })
        styleSeg.replaceChildren()
        ;[['gb7714', 'GB/T 7714-2015'], ['apa', 'APA 7']].forEach(([k, label]) => {
          styleSeg.appendChild(h('button', {
            class: 'wd-seg-btn' + (styleKey === k ? ' on' : ''),
            type: 'button',
            'aria-pressed': styleKey === k ? 'true' : 'false',
            onClick: () => { styleKey = k; refresh() },
          }, label))
        })
        noteSeg.replaceChildren()
        ;[['footnote', '脚注'], ['endnote', '尾注']].forEach(([k, label]) => {
          noteSeg.appendChild(h('button', {
            class: 'wd-seg-btn' + (noteStyle === k ? ' on' : ''),
            type: 'button',
            'aria-pressed': noteStyle === k ? 'true' : 'false',
            onClick: () => { noteStyle = k; refresh() },
          }, label))
        })
        profileSel.value = profileChoice
        profileSel.disabled = !docxUseProfile
        tplRow.style.display = docxUseProfile ? 'none' : ''
        tplSeg.replaceChildren()
        ;[['standard', '标准文稿'], ['thesis', '学位论文'], ['manuscript', '投稿稿件']].forEach(([k, label]) => {
          tplSeg.appendChild(h('button', {
            class: 'wd-seg-btn' + (docxTemplate === k ? ' on' : ''),
            type: 'button',
            'aria-pressed': docxTemplate === k ? 'true' : 'false',
            onClick: () => { docxTemplate = k; refresh() },
          }, label))
        })
        tplDesc.textContent = ({
          standard: 'A4 · 页边距 2.54cm · 1.5 倍行距 · 正文宋体 12pt',
          thesis: 'A4 · 上下 2.54cm、左 3cm、右 2.5cm · 1.5 倍行距 · 正文小四宋体 + 首行缩进 2 字符 · 黑体标题',
          manuscript: 'A4 · 页边距 2.54cm · 2 倍行距 · 左对齐 · 正文宋体 / Times New Roman 12pt · 便于审稿批注',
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
                'aria-label': `导出「${node.title || '未命名章节'}」`,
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
              h('span', { class: 'wd-pick-title' }, node.title || '未命名章节'),
              h('span', { class: 'wd-node-words', style: { marginLeft: '8px' } }, words ? `${words} 字` : '空白'),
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
          summary.textContent = `将按历史版本「${versionLabel()}」导出整份快照${snap && snap.chapterCount ? `（${snap.chapterCount} 个章节` : '（'}${snap && snap.wordCount ? ` · ${snap.wordCount} 字）` : '）'}；章节与参考文献都用该版本冻结的内容，不受之后 Zotero 元信息或正文修改影响`
          issueBox.replaceChildren()
        } else if (emptyScope() || (nodes && !nodes.length)) {
          summary.textContent = '请至少勾选一个章节。'
          issueBox.replaceChildren()
        } else {
          const pool = new Set(S.data.refs.filter(r => r && r.status !== 'missing').map(r => r.key))
          const keys = new Set()
          flat.forEach(({ node }) => {
            for (const m of String(node.draft || '').matchAll(/\[\[cite:([^\]]+)\]\]/g)) splitCiteKeys(m[1]).forEach(k => keys.add(k))
          })
          const cited = [...keys].filter(k => pool.has(k)).length
          const words = flat.reduce((sum, { node }) => sum + chapterWords(node), 0)
          summary.textContent = `将导出 ${flat.length} 个章节 · 约 ${words} 字 · 正文引用 ${cited} 篇文献（参考文献按导出范围重新编号）`
          const issues = clientIssues(nodes || S.data.outline)
          issueBox.replaceChildren()
          if (!issues.total) {
            issueBox.appendChild(h('div', null, '✓ 所选范围内没有发现引用问题'))
          } else {
            issueBox.appendChild(h('div', { style: { color: 'var(--wd-error)' } }, `⚠ 发现 ${issues.total} 处引用问题（缺失文献在正文中会显示为 [?缺失文献:键]）：`))
            const ul = h('ul', { style: { margin: '4px 0 0', paddingLeft: '18px' } })
            const shown = issuesExpanded ? issues.details : issues.details.slice(0, 4)
            shown.forEach(d => ul.appendChild(h('li', null, d)))
            issueBox.appendChild(ul)
            if (issues.details.length > 4) {
              issueBox.appendChild(h('button', { class: 'wd-linkbtn', type: 'button', style: { marginLeft: '0', marginTop: '2px' }, onClick: () => { issuesExpanded = !issuesExpanded; refresh() } }, issuesExpanded ? '收起引用问题' : `展开全部 ${issues.details.length} 处`))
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
          previewBox.replaceChildren(h('div', { class: 'wd-form-hint' }, '范围或引用样式已变化，上次预览已失效，请重新点击「预览 Markdown」。'))
        }
      }

      btnPreview = h('button', { class: 'wd-btn wd-btn-sm', type: 'button', onClick: async () => {
        if (!versionId && emptyScope()) return
        const key = scopeKey()
        btnPreview.disabled = true
        previewBox.replaceChildren(h('div', { class: 'wd-form-hint' }, '正在生成预览…'))
        try {
          try { await flushSave() } catch { /* ignore */ }
          const r = await requestExport({ format: 'md', chapterIds: versionId ? null : idsFor(), styleKey, noteStyle, versionId: versionId || undefined })
          if (scopeKey() !== key) {
            // 请求在途时范围 / 样式又变了：这份预览已经不对应现在的导出内容
            previewBox.replaceChildren(h('div', { class: 'wd-form-hint' }, '范围或引用样式已变化，上次预览已失效，请重新点击「预览 Markdown」。'))
            return
          }
          previewKey = key
          const previewChildren = [
            h('div', { class: 'wd-form-hint', style: { marginBottom: '4px' } }, `预览（未下载）· ${r.filename} · 参考文献 ${r.referenceCount} 条 · 章节 ${r.chapterCount || 0} · 约 ${r.wordCount || 0} 字`),
          ]
          if (r.warnings && r.warnings.length) {
            previewChildren.push(h('div', { class: 'wd-form-hint', style: { marginBottom: '4px', color: 'var(--wd-warn)' } },
              h('div', { style: { fontWeight: 600 } }, `导出检查提醒（${r.warnings.length}）`),
              h('ul', { style: { margin: '3px 0 0', paddingLeft: '18px' } }, r.warnings.map(w => h('li', null, w)))))
          }
          previewChildren.push(h('pre', { class: 'wd-filepre', style: { maxHeight: '30vh' } }, r.markdown))
          previewBox.replaceChildren(...previewChildren)
        } catch (e) {
          previewBox.replaceChildren(h('div', { class: 'wd-err-text' }, '预览失败：' + e.message))
        } finally { btnPreview.disabled = !versionId && emptyScope() }
      } }, '预览 Markdown')

      btnWp = h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { previewWordLayout: '1' }, onClick: async () => {
        if (!versionId && emptyScope()) return
        btnWp.disabled = true
        try {
          try { await flushSave() } catch { /* ignore */ }
          const r = await api(`/projects/${S.data.project.id}/export/layout-preview`, {
            method: 'POST',
            body: {
              chapterIds: versionId ? null : idsFor(), styleKey, noteStyle,
              styleProfile: docxUseProfile ? profileForExport() : projectProfile,
            },
          })
          if (typeof openWordLayoutPreviewModal === 'function') openWordLayoutPreviewModal(r)
        } catch (e) {
          toast('Word 版式预览失败：' + ((e && e.message) || '未知错误'), 'err')
        } finally { btnWp.disabled = !versionId && emptyScope() }
      } }, ic('eye', 12), '预览 Word 版式')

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
        versionSel.replaceChildren(h('option', { value: '' }, '当前文献库（最新稿件）'))
        versionList.forEach(v => {
          const when = String(v.createdAt || '').slice(0, 16).replace('T', ' ')
          const meta = [when, v.chapterCount ? `${v.chapterCount} 节` : '', v.wordCount ? `${v.wordCount} 字` : ''].filter(Boolean).join(' · ')
          versionSel.appendChild(h('option', { value: v.id }, `${v.label || v.id}${meta ? '（' + meta + '）' : ''}`))
        })
        versionSel.value = versionId
      }).catch(() => { /* 版本列表不可用时保持“当前文献库” */ })
      const importInput = h('input', {
        type: 'file', accept: '.md,.markdown,.docx', style: { display: 'none' }, 'aria-hidden': 'true', tabIndex: '-1',
        onChange: e => { const f = e.target.files && e.target.files[0]; e.target.value = ''; analyzeImportFile(f) },
      })
      const importBtn = h('button', { class: 'wd-btn', type: 'button', title: '把导出的 Markdown / Word 文件在外部修改后的内容导回来，逐块合并并生成新版本', onClick: () => importInput.click() }, ic('upload', 13), '导入外部修改…')
      const footer = [
        h('span', { class: 'wd-form-hint', style: { marginRight: 'auto' } }, '引用样式与 Word 投稿格式只影响本次导出（项目默认在 设置 → 当前项目 → 投稿格式 保存）；外部改过的文件可从这里导回。'),
        importBtn,
        h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, '取消'),
        h('button', { class: 'wd-btn' + (defaultFormat === 'docx' ? ' wd-btn-primary' : ''), type: 'button', dataset: { exportDefaultFormat: defaultFormat }, ref: el => { btnDocx = el }, onClick: () => doExport('docx') }, ic('download', 13), '导出 Word'),
        h('button', { class: 'wd-btn' + (defaultFormat === 'md' ? ' wd-btn-primary' : ''), type: 'button', dataset: { exportDefaultFormat: defaultFormat }, ref: el => { btnMd = el }, onClick: () => doExport('md') }, ic('download', 13), '导出 Markdown'),
      ]
      refresh()
      showModal({
        title: '导出',
        width: 720,
        content: h('div', null,
          versionRow,
          h('div', { class: 'wd-form-row', style: { marginTop: '10px' } }, h('label', null, '范围'), seg),
          list,
          h('div', { class: 'wd-form-row', style: { marginTop: '10px' } }, h('label', null, '引用样式'), styleSeg),
          h('div', { class: 'wd-form-row', style: { marginTop: '10px' } }, h('label', null, '注释导出'), noteSeg),
          profileRow,
          tplRow,
          h('div', { class: 'wd-form-checkline', style: { display: 'flex', alignItems: 'center', gap: '14px', marginTop: '6px', fontSize: '12px', color: 'var(--wd-text2)' } },
            h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: '5px', cursor: 'pointer' } }, tocCb, '自动目录（Word 中右键目录 →「更新域」生成页码）'),
            h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: '5px', cursor: 'pointer' } }, pageCb, '页脚页码'),
            h('span', { style: { opacity: .7 } }, '仅影响 Word 导出'),
          ),
          summary,
          issueBox,
          h('div', { style: { marginTop: '8px', display: 'flex', gap: '8px', flexWrap: 'wrap' } }, btnPreview, btnWp),
          previewBox,
          importInput,
        ),
        footer,
      })
      // 初始焦点落在当前生效的范围按钮上（从菜单「导出当前章节… / 导出所选章节…」进来时不该停在「整书」）
      const activeScope = seg.querySelector('.wd-seg-btn.on')
      if (activeScope) { try { activeScope.focus({ preventScroll: true }) } catch { /* ignore */ } }
    }
