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
        toast(landed ? `已取消：${landed} 个文件已导入，其余未导入` : '已取消导入', landed ? '' : 'warn')
      }
      else if (ok && !failures.length) toast(fromFolder ? `已导入文件夹中的 ${ok} 个文件` : `已导入 ${ok} 个文件`)
      else if (ok && failures.length) toast(`已导入 ${ok} 个文件，${failures.length} 个失败（${failures[0]}）`, 'warn')
      else if (failures.length) toast(`导入失败：${failures[0]}`, 'err')
      // 上传完直接进「挑选笔记」：从刚上传的第一份可切块文件里挑段落，采纳成笔记（不挑选也可以关掉，文件留在来源里）
      const chunkableNew = cancelled ? [] : landedNew.filter(f => f && PICKER_FILE_KINDS.includes(f.kind))
      if (chunkableNew.length) openZoteroPicker({ fileId: chunkableNew[0].id })
    }

    /* —— 导入笔记：只针对本机文件（Word / Markdown / 文本 → 各成一条完整笔记；图片 → 一条图片笔记，可改标题和说明） —— */

    const NOTE_IMPORT_TEXT_EXTS = /\.(docx|md|markdown|txt)$/i
    const NOTE_IMPORT_IMAGE_EXTS = /\.(png|jpe?g|gif|webp|bmp|svg|heic|tiff?)$/i

    function classifyLocalNoteFile(f) {
      const name = String((f && f.name) || '')
      if (NOTE_IMPORT_IMAGE_EXTS.test(name) || /^image\//i.test(String((f && f.type) || ''))) return 'image'
      if (NOTE_IMPORT_TEXT_EXTS.test(name)) return 'text'
      return ''
    }

    /** 工具条「导入笔记」：打开本机文件选择框（Word / Markdown / 文本 / 图片）。 */
    function importNotesFromLocal() {
      if (!S.data.project || S.transient._importingFiles) return
      const input = h('input', { type: 'file', multiple: true, accept: '.docx,.md,.markdown,.txt,image/*', style: { display: 'none' } })
      document.body.appendChild(input)
      input.addEventListener('change', async () => {
        const list = [...input.files]
        input.remove()
        if (!list.length) return
        await importLocalNoteFiles(list)
      })
      input.click()
    }

    /**
     * 把选中的本机文件导入为笔记：
     *   · Word（.docx）：上传后转成完整的 Markdown 文档，单独成一条笔记；
     *   · Markdown / 纯文本：全文单独成一条笔记；
     *   · 图片：上传后每张生成一条图片笔记，并直接进入编辑态（可改标题、补充说明）。
     */
    async function importLocalNoteFiles(fileList) {
      if (!S.data.project || S.transient._importingFiles) return
      const items = []
      const skipped = []
      for (const f of fileList) {
        if (isIgnoredLocalFile(f)) continue
        const role = classifyLocalNoteFile(f)
        if (role) items.push({ file: f, role })
        else skipped.push(f.name)
      }
      if (skipped.length) toast(`「导入笔记」只支持 Word / Markdown / 文本和图片，已忽略 ${skipped.length} 个文件：${skipped.slice(0, 3).join('、')}`, 'warn')
      if (!items.length) return
      S.transient._importingFiles = true
      let cancelled = false
      const controllers = new Set()
      const progress = { done: 0, total: items.length, name: items[0].file.name, cancelling: false, cancel: null }
      const note = progressToast({ title: `正在导入笔记 0/${items.length}`, onCancel: () => progress.cancel() })
      let refresh = () => {}
      progress.cancel = () => {
        if (cancelled) return
        cancelled = true
        progress.cancelling = true
        progress.name = '正在取消…'
        for (const ac of controllers) { try { ac.abort() } catch { /* ignore */ } }
        refresh()
      }
      S.transient.importProgress = progress
      refresh = () => note.update(progress.done, progress.total, `正在导入笔记 ${progress.done}/${progress.total}\n${progress.name}`)
      refresh()
      const landed = []   // { file, role }
      const failures = []
      try {
        for (const it of items) {
          if (cancelled) break
          progress.name = it.file.name
          refresh()
          const ac = new AbortController()
          controllers.add(ac)
          try {
            const r = await uploadFileRaw(it.file, it.file.name, ac.signal)
            if (r && r.file) landed.push({ file: r.file, role: it.role })
          } catch (e) {
            if (!cancelled && !(e && e.name === 'AbortError')) failures.push(`${it.file.name}：${e.message}`)
          } finally {
            controllers.delete(ac)
            progress.done++
            refresh()
          }
        }
        try {
          const r = await api(`/projects/${S.data.project.id}/files`)
          S.data.files = r.files || []
        } catch { /* 列表刷新失败不影响已上传的文件；下面用 landed 继续 */ }
      } finally {
        S.transient._importingFiles = false
        S.transient.importProgress = null
        note.dismiss()
      }
      if (cancelled) { toast('已取消导入笔记', 'warn'); refreshChapterView(); return }
      // 文本文件 / 图片 → 各自生成一条独立笔记
      const created = []
      for (const it of landed) {
        const f = it.file
        try {
          const endpoint = it.role === 'image' ? 'from-image' : 'from-file'
          const r = await api(`/projects/${S.data.project.id}/notes/${endpoint}`, { method: 'POST', body: { fileId: f.id } })
          if (r && r.note) created.push({ note: r.note, role: it.role })
        } catch (e) { failures.push(`${f.name}：${e.message}`) }
      }
      if (created.length) {
        try {
          S.data.notes = (await api(`/projects/${S.data.project.id}/notes?summary=1`)).notes || S.data.notes
        } catch { /* 列表刷新失败也能凭响应里的 note 打开 */ }
        S.cache.noteFull = {}
      }
      refreshChapterView()
      const docNotes = created.filter(x => x.role === 'text').map(x => x.note)
      const imageNotes = created.filter(x => x.role === 'image').map(x => x.note)
      if (docNotes.length || imageNotes.length) {
        const parts = []
        if (docNotes.length) parts.push(`已导入 ${docNotes.length} 条文档笔记（Word 已转为 Markdown）`)
        if (imageNotes.length) parts.push(`已导入 ${imageNotes.length} 条图片笔记`)
        if (failures.length) parts.push(`${failures.length} 个失败（${failures[0]}）`)
        toast(parts.join('，') + (imageNotes.length ? '；图片笔记可在右侧直接改标题、补充说明' : ''), failures.length ? 'warn' : '')
      } else if (failures.length) {
        toast(`导入笔记失败：${failures[0]}`, 'err')
      }
      if (created.length) {
        const first = created[0]
        openLibDetail('note', first.note.id, first.role === 'image' ? { edit: true } : {})
      }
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
