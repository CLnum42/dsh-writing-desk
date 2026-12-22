    /* ───────────────────────── actions: files ───────────────────────── */

    function kindLabel(kind) {
      switch (kind) {
        case 'docx': return 'Word'
        case 'doc': return 'Word'
        case 'image': return '图片'
        case 'markdown': return 'Markdown'
        case 'txt': return '文本'
        case 'pdf': return 'PDF'
        case 'audio': return '音频'
        case 'video': return '视频'
        default: return (kind || '文件').toString().toUpperCase()
      }
    }

    function isIgnoredLocalFile(f) {
      const rel = f.webkitRelativePath || f.name || ''
      const parts = rel.split('/')
      const base = parts[parts.length - 1] || ''
      if (!base) return true
      if (base === '.DS_Store' || base === 'Thumbs.db' || /^~\$/.test(base) || base.startsWith('.')) return true
      if (parts.some(p => p === '.git' || p === 'node_modules' || p === '.Trash' || p === '__MACOSX')) return true
      return false
    }

    function pickFiles(folder = false) {
      if (!S.data.project || S.transient._importingFiles) return
      const input = h('input', { type: 'file', multiple: true, style: { display: 'none' } })
      if (folder) {
        input.setAttribute('webkitdirectory', '')
        input.setAttribute('directory', '')
        input.webkitdirectory = true
      }
      document.body.appendChild(input)
      input.addEventListener('change', async () => {
        const list = [...input.files]
        input.remove()
        if (!list.length) return
        await importFileList(list, folder)
      })
      input.click()
    }

    const UPLOAD_CONCURRENCY = 3

    async function importFileList(fileList, fromFolder) {
      if (!S.data.project || S.transient._importingFiles) return
      const items = []
      for (const f of fileList) {
        if (isIgnoredLocalFile(f)) continue
        const rel = fromFolder ? (f.webkitRelativePath || f.name) : f.name
        items.push({ file: f, relPath: rel })
      }
      if (!items.length) { toast('没有可导入的文件', 'warn'); return }
      S.transient._importingFiles = true
      const beforeIds = new Set((S.data.files || []).map(f => f.id))
      let cancelled = false
      const controllers = new Set()
      const progress = { done: 0, total: items.length, name: items[0].relPath, cancelling: false, cancel: null }
      progress.cancel = () => {
        if (cancelled) return
        cancelled = true
        progress.cancelling = true
        progress.name = '正在取消…'
        for (const ac of controllers) { try { ac.abort() } catch { /* ignore */ } }
        refresh()
      }
      S.transient.importProgress = progress
      const note = progressToast({ title: `正在上传文件 0/${items.length}`, onCancel: () => progress.cancel() })
      const refresh = () => {
        note.update(progress.done, progress.total, `正在上传文件 ${progress.done}/${progress.total}\n${progress.name}`)
      }
      refresh()
      let ok = 0
      const failures = []
      let next = 0
      const worker = async () => {
        while (next < items.length && !cancelled) {
          const it = items[next++]
          progress.name = it.relPath
          refresh()
          const ac = new AbortController()
          controllers.add(ac)
          try {
            await uploadFileRaw(it.file, it.relPath, ac.signal)
            ok++
          } catch (e) {
            if (cancelled || (e && e.name === 'AbortError')) return
            failures.push(`${it.relPath}：${e.message}`)
          } finally {
            controllers.delete(ac)
            progress.done++
            refresh()
          }
        }
      }
      try {
        await Promise.all(Array.from({ length: Math.min(UPLOAD_CONCURRENCY, items.length) }, () => worker()))
        // 取消后给服务端一点时间把已断开的在途请求收尾；提示里的“已导入”数以最终列表为准。
        if (cancelled) await new Promise(r => setTimeout(r, 400))
        const r = await api(`/projects/${S.data.project.id}/files`)
        S.data.files = r.files || []
      } catch (e) {
        toast('刷新资料列表失败：' + e.message, 'err')
      } finally {
        S.transient._importingFiles = false
        S.transient.importProgress = null
        note.dismiss()
        refreshChapterView()
      }
      const landedNew = (S.data.files || []).filter(f => !beforeIds.has(f.id))
      if (cancelled) {
        const landed = Math.max(ok, landedNew.length)
        toast(landed ? `已取消：${landed} 个文件已上传归档，其余未上传` : '已取消上传', landed ? '' : 'warn')
      } else if (landedNew.length) {
        const hint = landedNew.some(f => f && (['docx', 'markdown', 'txt'].includes(f.kind) || f.kind === 'image'))
          ? '，可在列表中整份导入为笔记或挑选段落'
          : '，可在「资料」页签里预览、导入为笔记或删除'
        toast(`已上传 ${landedNew.length} 个文件${hint}${failures.length ? `；${failures.length} 个失败（${failures[0]}）` : ''}`, failures.length ? 'warn' : '')
      } else if (failures.length) toast(`上传失败：${failures[0]}`, 'err')
      // 导入面板开着时刷新文件列表（本次上传的排最前）；不再自动跳进挑选面板。
      if (typeof importPanelRepaint === 'function' || importPanelRepaint) { try { if (importPanelRepaint) importPanelRepaint() } catch { /* ignore */ } }
    }

    /** 删除项目归档文件（移入 .trash 备份），并刷新本地列表与大纲关联。 */
    async function deleteProjectFile(fileId) {
      const r = await api(`/projects/${S.data.project.id}/files/${fileId}`, { method: 'DELETE' })
      S.data.files = (S.data.files || []).filter(f => f.id !== fileId)
      if (r && Array.isArray(r.chapters)) { S.data.outline = r.chapters; markOutlineSynced() }
      if (r && typeof r.revision === 'number') S.data.outlineRevision = r.revision
      S.transient.fileSel.delete(fileId)
      refreshChapterView()
      return r
    }

    async function uploadFileRaw(file, relPath, signal) {
      if (!S.data.project) return
      const qs = new URLSearchParams({ name: file.name, relPath: relPath || file.name, mime: file.type || '' })
      const url = `${BASE}/projects/${S.data.project.id}/files/raw-upload?${qs.toString()}`
      let res
      try {
        res = await fetch(url, { method: 'POST', body: file, credentials: 'same-origin', signal })
      } catch (e) {
        if (e && e.name === 'AbortError') throw e
        throw new Error('网络错误或文件过大')
      }
      if (!res.ok) {
        let msg = ''
        try {
          const txt = await res.text()
          try { const j = JSON.parse(txt); msg = j.error || j.message || txt } catch { msg = txt }
        } catch { /* ignore */ }
        throw new Error(msg || `上传失败（${res.status}）`)
      }
      return res.json()
    }

    function fileRawUrl(file) {
      return `${BASE}/projects/${S.data.project.id}/files/${file.id}/raw`
    }

    function openFileModal(fileId) {
      const file = S.data.files.find(f => f.id === fileId)
      if (!file) return
      const body = h('div', null)
      const status = h('span', { class: 'wd-form-hint' })
      if (file.kind === 'image') {
        const wrap = h('div', { class: 'wd-mediawrap' }, '加载图片中…')
        body.appendChild(wrap)
        api(`/projects/${S.data.project.id}/files/${file.id}/raw`, { raw: true })
          .then(res => res.blob())
          .then(blob => {
            const url = URL.createObjectURL(blob)
            wrap.innerHTML = ''
            wrap.appendChild(h('img', { src: url, alt: file.name }))
          })
          .catch(e => { wrap.textContent = '图片加载失败：' + e.message })
      } else if (file.kind === 'audio') {
        const wrap = h('div', { class: 'wd-mediawrap' })
        wrap.appendChild(h('audio', { controls: true, preload: 'metadata', src: fileRawUrl(file) }))
        body.appendChild(wrap)
      } else if (file.kind === 'video') {
        const wrap = h('div', { class: 'wd-mediawrap' })
        wrap.appendChild(h('video', { controls: true, preload: 'metadata', src: fileRawUrl(file) }))
        body.appendChild(wrap)
      } else if (file.kind === 'pdf') {
        const wrap = h('iframe', { class: 'wd-pdfwrap', src: fileRawUrl(file), title: file.name })
        body.appendChild(wrap)
        if (file.hasText || file.text) {
          body.appendChild(h('div', { class: 'wd-form-hint', style: { marginTop: '8px' } }, '已提取 PDF 文字，可用于导入章节大纲；如需完整阅读或批注，请点击「用默认应用打开」。'))
        }
      } else if (file.kind === 'docx' || file.kind === 'markdown' || file.kind === 'txt' || file.kind === 'doc' || file.hasText || file.text) {
        const hasText = Boolean(file.hasText || file.text)
        body.appendChild(h('div', { class: 'wd-form-hint', style: { marginBottom: '6px' } },
          hasText ? `已提取的可编辑文字（${fmtSize(file.size)}）—— 可用于导入大纲或复制片段到笔记：` : `文件类型：${kindLabel(file.kind)}（未提取文字，可用默认应用打开查看）`))
        const pre = h('pre', { class: 'wd-filepre' }, file.text || (hasText ? '加载文字中…' : '（无文字内容）'))
        body.appendChild(pre)
        if (!file.text && file.id && hasText) {
          api(`/projects/${S.data.project.id}/files/${file.id}/text`)
            .then(r => { pre.textContent = r.text || '（无文字内容）' })
            .catch(e => { pre.textContent = '读取文字失败：' + e.message })
        }
      } else {
        body.appendChild(h('div', { class: 'wd-form-hint' }, `文件类型：${kindLabel(file.kind)}（${fmtSize(file.size)}），不支持内置预览，请点击「用默认应用打开」查看。`))
      }
      const canOutline = file.kind === 'docx' || file.kind === 'markdown' || file.kind === 'txt' || (file.kind === 'pdf' && Boolean(file.hasText || file.text))
      const footer = [
        h('button', { class: 'wd-btn wd-btn-danger', style: { marginRight: 'auto' }, onClick: async () => {
          const ok = await confirmDialog({ title: '删除资料', message: `确定删除资料「${file.name}」吗？`, confirmText: '删除', danger: true })
          if (!ok) return
          try {
            const r = await api(`/projects/${S.data.project.id}/files/${file.id}`, { method: 'DELETE' })
            S.data.files = S.data.files.filter(f => f.id !== file.id)
            if (r && Array.isArray(r.chapters)) { S.data.outline = r.chapters; markOutlineSynced() }
            if (r && typeof r.revision === 'number') S.data.outlineRevision = r.revision
            closeAllModals()
            refreshChapterView()
            toast('资料已删除（原文件已备份到项目 .trash 目录）')
          } catch (e) { status.textContent = e.message; status.className = 'wd-err-text' }
        } }, '删除'),
        status,
        canOutline ? h('button', { class: 'wd-btn', onClick: async () => {
          try {
            if (!(await flushSave())) { status.textContent = '当前大纲尚未保存成功，请先处理保存问题'; status.className = 'wd-err-text'; return }
            const r = await api(`/projects/${S.data.project.id}/outline/import`, { method: 'POST', body: { fileId: file.id, mode: S.data.outline.length ? 'append' : 'replace', baseRevision: S.data.outlineRevision } })
            S.data.outline = r.chapters
            markOutlineSynced()
            if (typeof r.revision === 'number') S.data.outlineRevision = r.revision
            setSaveState('saved')
            closeModal(true)
            refreshChapterView()
            toast(`已从资料导入 ${r.imported} 个章节`)
          } catch (e) {
            status.textContent = e.message
            status.className = 'wd-err-text'
            if (e && e.code === 'OUTLINE_CONFLICT') { try { const latest = await api(`/projects/${S.data.project.id}/outline`); S.data.outline = latest.chapters || []; S.data.outlineRevision = latest.revision || 0; markOutlineSynced(); refreshChapterView() } catch { /* ignore */ } }
          }
        } }, '导入为章节大纲') : null,
        h('button', { class: 'wd-btn', onClick: () => openExternal('file', file.id) }, ic('external', 13), '用默认应用打开'),
        h('button', { class: 'wd-btn', onClick: () => closeModal() }, '关闭'),
      ]
      showModal({ title: file.name, width: 760, content: body, footer })
    }
