    /* ───────────────────────── actions: files（本地文件 → 直接转笔记） ───────────────────────── */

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

    /** 本地文件支持转笔记的类型（批次 5 #12）：Word(.docx) / Markdown / 纯文本 / PDF / 图片；先按扩展名判断，再看 MIME。 */
    const LOCAL_FILE_IMPORT_ACCEPT = '.docx,.md,.markdown,.txt,.pdf,image/*'
    /** 从其他文件窗口拖入文档时只识别 Word(.docx) / TXT / Markdown / 图片（不含 PDF）。 */
    const LOCAL_FILE_DRAG_KINDS = ['docx', 'markdown', 'txt', 'image']
    const LOCAL_FILE_DRAG_HINT = 'Word / TXT / Markdown / 图片'
    function localFileImportKind(file) {
      const name = String((file && file.name) || '').toLowerCase()
      const mime = String((file && file.type) || '').toLowerCase()
      if (/\.(png|jpe?g|gif|webp|bmp|svg|heic|heif|tiff?)$/.test(name) || /^image\//.test(mime)) return 'image'
      if (/\.pdf$/.test(name) || mime === 'application/pdf') return 'pdf'
      if (/\.docx$/.test(name) || mime.includes('wordprocessingml')) return 'docx'
      if (/\.(md|markdown)$/.test(name) || mime === 'text/markdown') return 'markdown'
      if (/\.txt$/.test(name) || mime === 'text/plain') return 'txt'
      return ''
    }

    function pickFiles(folder = false) {
      if (!S.data.project || S.transient._importingFiles) return
      const input = h('input', { type: 'file', multiple: true, style: { display: 'none' } })
      if (folder) {
        input.setAttribute('webkitdirectory', '')
        input.setAttribute('directory', '')
        input.webkitdirectory = true
      } else {
        input.setAttribute('accept', LOCAL_FILE_IMPORT_ACCEPT)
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

    const LOCAL_IMPORT_CONCURRENCY = 3

    /**
     * 把选中的本地文件逐个转成笔记（不再先归档为「资料」）：
     *   1) raw-upload 上传原文件（服务端同时提取 docx/md/txt/pdf 文字；图片原图保留在项目内部附件）
     *   2) pdf 无文字层 → 判为失败并给出「无法直接提取文字，请粘贴摘录」提示
     *   3) 图片 → POST /notes/from-image；其余 → POST /notes/from-file
     * 全部结束后刷新笔记与内部文件列表，切到素材·笔记·收件箱，并提示「已导入 N 条笔记 / 查看收件箱」。
     */
    async function importFileList(fileList, fromFolder = false, opts = {}) {
      if (!S.data.project || S.transient._importingFiles) return
      const projectId = S.data.project.id
      const sameProject = () => !!(S.data.project && S.data.project.id === projectId)
      const allowedKinds = Array.isArray(opts && opts.allowKinds) && opts.allowKinds.length ? new Set(opts.allowKinds) : null
      const supportHint = (opts && opts.supportHint) || 'Word / Markdown / 文本 / PDF / 图片'
      const items = []
      let skipped = 0
      const skippedNames = []
      for (const f of fileList) {
        if (isIgnoredLocalFile(f)) continue
        const rel = fromFolder ? (f.webkitRelativePath || f.name) : f.name
        const kind = localFileImportKind(f)
        if (!kind || (allowedKinds && !allowedKinds.has(kind))) { skipped++; if (skippedNames.length < 3) skippedNames.push(f.name || rel); continue }
        items.push({ file: f, relPath: rel, kind })
      }
      if (!items.length) {
        toast(skipped ? `没有可导入的文件（支持 ${supportHint}）：${skippedNames.join('、')}${skipped > skippedNames.length ? ' 等' : ''}` : '没有可导入的文件', 'warn')
        return
      }
      S.transient._importingFiles = true
      const beforeNoteIds = new Set((S.data.notes || []).map(n => n.id))
      let cancelled = false
      const controllers = new Set()
      const progress = { done: 0, total: items.length, name: items[0].relPath, cancelling: false, cancel: null }
      progress.cancel = () => {
        if (cancelled) return
        cancelled = true
        progress.cancelling = true
        progress.name = '正在取消…'
        for (const ac of controllers) { try { ac.abort() } catch { /* ignore */ } }
        refreshProgress()
      }
      S.transient.importProgress = progress
      const note = progressToast({ title: `正在转为笔记 0/${items.length}`, onCancel: () => progress.cancel() })
      function refreshProgress() {
        note.update(progress.done, progress.total, `正在转为笔记 ${progress.done}/${progress.total}\n${progress.name}`)
      }
      refreshProgress()
      let ok = 0
      const failures = []
      let lastNoteId = null
      let next = 0
      const worker = async () => {
        while (next < items.length && !cancelled) {
          const it = items[next++]
          progress.name = it.relPath
          refreshProgress()
          const ac = new AbortController()
          controllers.add(ac)
          try {
            const up = await uploadFileRaw(it.file, it.relPath, ac.signal, projectId)
            const rec = (up && up.file) || up
            if (!rec || !rec.id) throw new Error('服务端没有返回文件记录')
            // 上传返回时已点取消：不再创建笔记（服务端对同一文件也有幂等保护，避免取消瞬间的重复落盘）
            if (cancelled || ac.signal.aborted) return
            if (sameProject()) {
              if (!Array.isArray(S.data.files)) S.data.files = []
              if (!S.data.files.some(f => f.id === rec.id)) S.data.files.push(rec)
            }
            if (it.kind === 'pdf' && !rec.hasText) throw new Error('无法直接提取文字（可能是扫描版），请粘贴摘录')
            const endpoint = it.kind === 'image' ? 'from-image' : 'from-file'
            const r = await api(`/projects/${projectId}/notes/${endpoint}`, { method: 'POST', body: { fileId: rec.id }, signal: ac.signal })
            if (!r || !r.note || !r.note.id) throw new Error('服务端没有返回笔记')
            if (sameProject()) {
              if (typeof S.cache !== 'undefined') {
                S.cache.noteFull = S.cache.noteFull || {}
                S.cache.noteFull[r.note.id] = r.note
              }
              lastNoteId = r.note.id
            }
            ok++
          } catch (e) {
            if (cancelled || (e && e.name === 'AbortError')) return
            failures.push(`${it.relPath}：${(e && e.message) || String(e)}`)
          } finally {
            controllers.delete(ac)
            progress.done++
            refreshProgress()
          }
        }
      }
      try {
        await Promise.all(Array.from({ length: Math.min(LOCAL_IMPORT_CONCURRENCY, items.length) }, () => worker()))
        if (cancelled) await new Promise(r => setTimeout(r, 300))
        if (sameProject()) {
          const [nr, fr] = await Promise.all([
            api(`/projects/${projectId}/notes?summary=1`),
            api(`/projects/${projectId}/files`),
          ])
          if (sameProject()) {
            setNotesData((nr && nr.notes) || S.data.notes || [])
            S.data.files = (fr && fr.files) || S.data.files || []
          }
        }
      } catch (e) {
        if (sameProject()) failures.push('刷新笔记列表失败：' + ((e && e.message) || String(e)))
      } finally {
        S.transient._importingFiles = false
        S.transient.importProgress = null
        note.dismiss()
      }
      if (!sameProject()) {
        if (ok) toast(`已在原项目导入 ${ok} 条笔记`)
        return
      }
      const newNotes = (S.data.notes || []).filter(n => n && !beforeNoteIds.has(n.id))
      const landed = Math.max(ok, newNotes.length)
      if (cancelled) {
        toast(landed ? `已取消：${landed} 条笔记已导入，其余未导入` : '已取消导入', landed ? '' : 'warn')
        refreshChapterView()
        return
      }
      if (!landed) {
        toast(failures.length ? `导入失败：${failures[0]}` : '没有导入任何笔记', failures.length ? 'err' : 'warn')
        refreshChapterView()
        if (S.transient.importPanelRepaint) { try { S.transient.importPanelRepaint() } catch { /* ignore */ } }
        return
      }
      // 导入完成：关闭导入中心，切到素材·笔记·收件箱
      try { closeModal(true) } catch { /* ignore */ }
      S.ui.noteScope = 'inbox'
      if (currentSeg() !== 'inbox') setSeg('inbox')
      else render()
      const parts = [`已导入 ${landed} 条笔记`]
      if (skipped) parts.push(`跳过 ${skipped} 个不支持的文件`)
      if (failures.length) parts.push(`${failures.length} 条失败（${failures[0]}）`)
      const msg = parts.join('；')
      const action = { label: '查看收件箱', onClick: () => {
        S.ui.noteScope = 'inbox'
        if (currentSeg() !== 'inbox') setSeg('inbox')
        else render()
        if (lastNoteId) { try { openLibDetail('note', lastNoteId) } catch { /* ignore */ } }
      } }
      toast(msg, failures.length ? 'warn' : '', { action })
    }

    async function uploadFileRaw(file, relPath, signal, projectId) {
      const pid = projectId || (S.data.project && S.data.project.id)
      if (!pid) return
      const qs = new URLSearchParams({ name: file.name, relPath: relPath || file.name, mime: file.type || '' })
      const url = `${BASE}/projects/${pid}/files/raw-upload?${qs.toString()}`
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
