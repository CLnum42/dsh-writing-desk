    /* ───────────────────────── actions: chapter materials (notes / files / refs) ───────────────────────── */

    /** Group label for the picker: notes by their Zotero source item, files by kind. */
    function materialGroupLabel(kind, it) {
      if (kind === 'file') return kindLabel(it.kind)
      const src = it.source
      if (src && src.itemKey) {
        const ref = S.data.refs.find(r => r.key === src.itemKey)
        return (ref && ref.title) || `条目 ${src.itemKey}`
      }
      return '本地笔记'
    }

    /** 拖进正文 / 行内「插入」时写入正文的文本：文献插引用标记，笔记 / 资料插一段待改写的摘录。 */
    function materialInsertText(kind, it) {
      if (kind === 'ref') return `[[cite:${it.key}]]`
      if (kind === 'note') {
        const body = notePlainText(noteText(it)).slice(0, 200)
        return `\n> 【摘录 · ${it.title || '笔记'}】\n> ${body || '（空）'}\n\n`
      }
      return `\n> 【资料 · ${it.name}】\n> （请在此改写为正文引述）\n\n`
    }

    /** Drag a material into the draft: refs insert a cite marker, notes/files insert an excerpt block to rewrite. */
    function startMaterialDrag(e, kind, it) {
      if (!e.dataTransfer) return
      const text = materialInsertText(kind, it)
      e.dataTransfer.effectAllowed = 'copy'
      e.dataTransfer.setData('text/plain', text)
      try { e.dataTransfer.setData('application/x-wd-material', JSON.stringify({ kind, id: kind === 'ref' ? it.key : it.id })) } catch { /* ignore */ }
    }

    /** 行内「插入」：在正文光标处插入引用标记 / 摘录块（光标不在正文时追加到本章末尾）。 */
    function insertMaterial(kind, it) {
      const hit = findChapter(S.data.outline, S.ui.selectedChapterId)
      if (!hit) { toast('请先选择一个章节', 'warn'); return }
      if (kind === 'ref') { insertCitation(it.key); return }
      const chapter = hit.node
      const ta = document.querySelector('.wd-draft')
      const cur = String(chapter.draft || '')
      const focused = ta && document.activeElement === ta
      const pos = focused ? ta.selectionStart : (S.transient.caret && S.transient.caret.chapterId === chapter.id ? S.transient.caret.start : cur.length)
      const text = materialInsertText(kind, it)
      chapter.draft = cur.slice(0, pos) + text + cur.slice(pos)
      scheduleSave()
      refreshChapterView()
      const ta2 = document.querySelector('.wd-draft')
      const caret = pos + text.length
      if (ta2) {
        ta2.focus()
        ta2.setSelectionRange(caret, caret)
        S.transient.caret = { chapterId: chapter.id, start: caret, end: caret }
      }
      toast(kind === 'note' ? '已插入摘录块（改写后即可作为正文引述）' : '已插入资料占位（请改写为正文引述）')
    }

    /** 搜索即添加：把资料库里的笔记 / 资料（或已限定范围内的文献）挂到本章，不经过弹窗。 */
    function linkMaterial(kind, id) {
      const hit = findChapter(S.data.outline, S.ui.selectedChapterId)
      if (!hit) return
      const node = hit.node
      if (kind === 'ref') {
        if (!(node.refKeys || []).includes(id)) node.refKeys = [...(node.refKeys || []), id]
      } else {
        const key = kind === 'note' ? 'noteIds' : 'fileIds'
        if (!(node[key] || []).includes(id)) node[key] = [...(node[key] || []), id]
      }
      scheduleSave()
      refreshRegion('materials')
      toast(kind === 'note' ? '已关联到本章' : kind === 'file' ? '已关联到本章' : '已加入本章可引文献')
    }

    function openLinksModal(kind) {
      const hit = findChapter(S.data.outline, S.ui.selectedChapterId)
      if (!hit) return
      const chapter = hit.node
      const isNote = kind === 'note'
      const key = isNote ? 'noteIds' : 'fileIds'
      const selected = new Set(chapter[key] || [])
      const items = isNote ? S.data.notes : S.data.files
      const expanded = new Set()
      let closed = false

      const titleOf = it => (isNote ? it.title || '未命名笔记' : it.name) || ''
      const textOf = it => (isNote ? `${it.title || ''} ${notePlainText(noteText(it))}` : `${it.name || ''} ${it.relPath || ''}`).toLowerCase()
      const filter = h('input', { class: 'wd-input', placeholder: isNote ? '搜索标题或内容…' : '搜索文件名或路径…', style: { flex: 1, minWidth: 0 } })
      const countEl = h('span', { class: 'wd-faint', style: { fontSize: '11.5px', whiteSpace: 'nowrap' } })
      const listEl = h('div', { class: 'wd-pick-list wd-scroll' })
      const shown = () => {
        const q = filter.value.trim().toLowerCase()
        return items.filter(it => !q || textOf(it).includes(q))
      }
      const updateCount = () => { countEl.textContent = `已选 ${selected.size} / ${items.length}` }

      const renderList = () => {
        listEl.innerHTML = ''
        const list = shown()
        updateCount()
        if (!list.length) {
          listEl.appendChild(h('div', { class: 'wd-empty' }, items.length
            ? '没有匹配的项目。'
            : isNote ? '还没有笔记。可在「资料库 · 笔记」中新建或从 Zotero 导入。' : '还没有资料。可在「资料库 · 资料」中上传文件或导入文件夹。'))
          return
        }
        const groups = new Map()
        for (const it of list) {
          const g = materialGroupLabel(kind, it)
          if (!groups.has(g)) groups.set(g, [])
          groups.get(g).push(it)
        }
        for (const [g, arr] of groups) {
          listEl.appendChild(h('div', { class: 'wd-pick-group' }, h('span', null, g), h('span', { class: 'wd-mat-count' }, String(arr.length))))
          for (const it of arr) {
            const id = it.id
            const cb = h('input', { type: 'checkbox', checked: selected.has(id) })
            cb.addEventListener('change', () => { if (cb.checked) selected.add(id); else selected.delete(id); updateCount() })
            const isOpen = expanded.has(id)
            const usage = usageOf(kind, id)
            const previewText = isNote
              ? notePlainText(noteText(it)).slice(0, 140)
              : `${kindLabel(it.kind)} · ${fmtSize(it.size)}${it.relPath && it.relPath.includes('/') ? ' · ' + it.relPath : ''}`
            listEl.appendChild(h('div', { class: 'wd-pick-row' },
              cb,
              h('div', { class: 'wd-pick-main', onClick: () => { cb.checked = !cb.checked; cb.dispatchEvent(new Event('change')) } },
                h('div', { class: 'wd-pick-title' }, titleOf(it),
                  isNote ? h('span', { class: 'wd-badge', style: { marginLeft: '6px' } }, noteKindLabel(it)) : null,
                  isNote && isNoteTruncated(it) ? h('span', { class: 'wd-badge wd-badge-err', style: { marginLeft: '4px' } }, '内容异常') : null,
                  usage.length ? h('span', { class: 'wd-badge', style: { marginLeft: '4px' }, title: '已关联：' + usage.map(x => x.node.title || '未命名章节').join('、') }, `已用于 ${usage.length} 章`) : null,
                  isNote && it.source && it.source.page ? h('span', { class: 'wd-faint', style: { marginLeft: '6px', fontSize: '11px' } }, `p.${it.source.page}`) : null,
                ),
                h('div', { class: 'wd-pick-x' }, previewText),
                isOpen ? h('div', { class: 'wd-pick-full' }, isNote
                  ? (it.content !== undefined ? noteReadableText(noteText(it)) || '（空）' : '正在读取全文…')
                  : (it.text ? String(it.text).slice(0, 1200) : '（未提取文字）')) : null,
              ),
              isNote ? h('button', { class: 'wd-linkbtn', onClick: () => {
                if (isOpen) { expanded.delete(id); renderList(); return }
                expanded.add(id)
                renderList()
                if (it.content === undefined) ensureNoteFull(id).then(() => { if (!closed) renderList() })
              } }, isOpen ? '收起' : '预览') : null,
            ))
          }
        }
      }

      const selectShown = on => {
        for (const it of shown()) { if (on) selected.add(it.id); else selected.delete(it.id) }
        renderList()
      }
      filter.addEventListener('input', renderList)
      showModal({
        title: isNote ? '关联笔记到本章' : '关联资料到本章',
        width: 680,
        content: h('div', null,
          h('div', { class: 'wd-form-hint', style: { marginBottom: '8px' } }, 'AI 生成这一章时会参考已关联的笔记/资料；关联只影响本章，不会修改原始内容。'),
          h('div', { class: 'wd-pick-tools' },
            filter,
            h('button', { class: 'wd-btn wd-btn-sm', onClick: () => selectShown(true) }, '全选当前'),
            h('button', { class: 'wd-btn wd-btn-sm', onClick: () => selectShown(false) }, '清空'),
            countEl,
          ),
          listEl,
        ),
        footer: [
          h('button', { class: 'wd-btn', onClick: () => closeModal() }, '取消'),
          h('button', { class: 'wd-btn wd-btn-primary', onClick: () => {
            chapter[key] = [...selected]
            scheduleSave()
            closeModal(true)
            refreshChapterView()
          } }, '确定'),
        ],
      })
      renderList()
      setTimeout(() => filter.focus(), 30)
    }

    function openRefPickerModal() {
      const hit = findChapter(S.data.outline, S.ui.selectedChapterId)
      if (!hit) return
      const chapter = hit.node
      const selected = new Set(chapter.refKeys || [])
      const filter = h('input', { class: 'wd-input', placeholder: '搜索文献（标题 / 作者 / 年份 / 键）…', style: { flex: 1, minWidth: 0 } })
      const countEl = h('span', { class: 'wd-faint', style: { fontSize: '11.5px', whiteSpace: 'nowrap' } })
      const listEl = h('div', { class: 'wd-pick-list wd-scroll' })
      const textOf = r => `${r.title || ''} ${(r.creators || []).map(c => `${c.lastName || ''} ${c.firstName || ''} ${c.name || ''}`).join(' ')} ${r.date || ''} ${r.publication || ''} ${r.key}`.toLowerCase()
      const shown = () => {
        const q = filter.value.trim().toLowerCase()
        return S.data.refs.filter(r => !q || textOf(r).includes(q))
      }
      const updateCount = () => { countEl.textContent = selected.size ? `已限定 ${selected.size} 篇` : `未限定（全部 ${S.data.refs.length} 篇）` }
      const cited = citedKeysOf(chapter)
      const renderList = () => {
        listEl.innerHTML = ''
        const list = shown()
        updateCount()
        if (!list.length) {
          listEl.appendChild(h('div', { class: 'wd-empty' }, S.data.refs.length ? '没有匹配的文献' : '项目文献池为空。可在「资料库 · 文献」中点击「同步」。'))
          return
        }
        for (const r of list) {
          const cb = h('input', { type: 'checkbox', checked: selected.has(r.key) })
          cb.addEventListener('change', () => { if (cb.checked) selected.add(r.key); else selected.delete(r.key); updateCount() })
          const authors = (r.creators || []).map(c => c.lastName || c.name || c.firstName || '').filter(Boolean).slice(0, 3).join(', ')
          listEl.appendChild(h('div', { class: 'wd-pick-row' },
            cb,
            h('div', { class: 'wd-pick-main', onClick: () => { cb.checked = !cb.checked; cb.dispatchEvent(new Event('change')) } },
              h('div', { class: 'wd-pick-title' }, r.title || r.key,
                cited.has(r.key) ? h('span', { class: 'wd-badge wd-badge-ok', style: { marginLeft: '6px' }, title: '本章正文已经引用了这篇文献' }, '本章已引') : null,
              ),
              h('div', { class: 'wd-pick-x' }, `${authors || '佚名'} · ${fmtRefDate(r.date)} · ${refTypeLabel(r.itemType)} · ${r.key}`),
            ),
          ))
        }
      }
      const selectShown = on => {
        for (const r of shown()) { if (on) selected.add(r.key); else selected.delete(r.key) }
        renderList()
      }
      filter.addEventListener('input', renderList)
      showModal({
        title: '为本章分配参考文献（来自 Zotero 集合）',
        width: 680,
        content: h('div', null,
          h('div', { class: 'wd-form-hint', style: { marginBottom: '8px' } }, 'AI 生成本章时只能引用这里勾选的文献（且必须是项目 Zotero 集合内的真实条目）。不勾选任何文献时，可使用项目文献池中的全部文献。'),
          h('div', { class: 'wd-pick-tools' },
            filter,
            h('button', { class: 'wd-btn wd-btn-sm', onClick: () => selectShown(true) }, '全选当前'),
            h('button', { class: 'wd-btn wd-btn-sm', onClick: () => selectShown(false) }, '清空'),
            countEl,
          ),
          listEl,
        ),
        footer: [
          h('button', { class: 'wd-btn', onClick: () => closeModal() }, '取消'),
          h('button', { class: 'wd-btn wd-btn-primary', onClick: () => {
            chapter.refKeys = [...selected]
            scheduleSave()
            closeModal(true)
            refreshChapterView()
          } }, '确定'),
        ],
      })
      renderList()
      setTimeout(() => filter.focus(), 30)
    }

    /** 资料库批量操作：把选中的笔记 / 资料关联到章节（可多选章节，只增不删）。 */
    function openSendToChapterModal(kind) {
      if (!S.data.project) return
      const isNote = kind === 'note'
      const ids = [...(isNote ? S.transient.noteSel : S.transient.fileSel)]
      if (!ids.length) return
      const key = isNote ? 'noteIds' : 'fileIds'
      const flat = flatten(S.data.outline)
      if (!flat.length) { toast('还没有章节，先在大纲里建立章节', 'warn'); return }
      const selected = new Set()
      // 默认勾选当前章节：搜索 → 勾选 → 发送到章节… → 回车，四步就能挂上。
      if (S.ui.selectedChapterId && flat.some(x => x.node.id === S.ui.selectedChapterId)) selected.add(S.ui.selectedChapterId)
      const countEl = h('span', { class: 'wd-faint', style: { fontSize: '11.5px', whiteSpace: 'nowrap' } })
      let okBtn = null
      const listEl = h('div', { class: 'wd-pick-list wd-scroll' })
      const updateCount = () => { countEl.textContent = `已选 ${selected.size} / ${flat.length} 章` }
      const renderList = () => {
        listEl.innerHTML = ''
        updateCount()
        for (const x of flat) {
          const already = (x.node[key] || []).filter(id => ids.includes(id)).length
          const cb = h('input', { type: 'checkbox', checked: selected.has(x.node.id) })
          cb.addEventListener('change', () => { if (cb.checked) selected.add(x.node.id); else selected.delete(x.node.id); updateCount() })
          listEl.appendChild(h('div', { class: 'wd-pick-row' },
            cb,
            h('div', { class: 'wd-pick-main', onClick: () => { cb.checked = !cb.checked; cb.dispatchEvent(new Event('change')) } },
              h('div', { class: 'wd-pick-title', style: { paddingLeft: (x.depth * 14) + 'px' } }, x.node.title || '未命名章节'),
              h('div', { class: 'wd-pick-x' }, already ? `已有其中 ${already} 条` : '尚未关联'),
            ),
          ))
        }
      }
      showModal({
        title: `把 ${ids.length} 条${isNote ? '笔记' : '资料'}发送到章节`,
        width: 560,
        content: h('div', null,
          h('div', { class: 'wd-form-hint', style: { marginBottom: '8px' } }, '可多选章节，默认选中当前章节，回车即可确定。只新增关联，不会改动章节已有内容，也不会修改原始材料。'),
          h('div', { class: 'wd-pick-tools' },
            h('button', { class: 'wd-btn wd-btn-sm', onClick: () => { for (const x of flat) selected.add(x.node.id); renderList() } }, '全选'),
            h('button', { class: 'wd-btn wd-btn-sm', onClick: () => { selected.clear(); renderList() } }, '清空'),
            countEl,
          ),
          listEl,
        ),
        footer: [
          h('button', { class: 'wd-btn', onClick: () => closeModal() }, '取消'),
          h('button', { class: 'wd-btn wd-btn-primary', ref: el => { okBtn = el }, onClick: () => {
            let chapters = 0
            let linked = 0
            for (const x of flat) {
              if (!selected.has(x.node.id)) continue
              const cur = new Set(x.node[key] || [])
              const before = cur.size
              for (const id of ids) cur.add(id)
              x.node[key] = [...cur]
              linked += cur.size - before
              chapters++
            }
            if (!chapters) { toast('没有选择章节', 'warn'); return }
            if (isNote) S.transient.noteSel.clear(); else S.transient.fileSel.clear()
            scheduleSave()
            closeModal(true)
            refreshChapterView()
            toast(`已把 ${ids.length} 条${isNote ? '笔记' : '资料'}发送到 ${chapters} 个章节（新增关联 ${linked} 处）`)
          } }, '确定'),
        ],
      })
      renderList()
      setTimeout(() => { if (okBtn) okBtn.focus() }, 30)
    }

    /** 逐条移出笔记（服务端会把章节里的关联一并解除），返回 { done, failed, lastError }。 */
    async function removeNotesByIds(ids) {
      if (!S.data.project) return { done: 0, failed: 0, lastError: '' }
      if (!(await flushSave())) return { done: 0, failed: ids.length, lastError: '当前大纲尚未保存成功，请先处理保存问题' }
      let done = 0
      let failed = 0
      let lastError = ''
      for (const id of ids) {
        try {
          const r = await api(`/projects/${S.data.project.id}/notes/${id}`, { method: 'DELETE' })
          S.data.notes = S.data.notes.filter(n => n.id !== id)
          delete S.cache.noteFull[id]
          if (r && Array.isArray(r.chapters)) { S.data.outline = r.chapters; markOutlineSynced() }
          if (r && typeof r.revision === 'number') S.data.outlineRevision = r.revision
          done++
        } catch (e) { failed++; lastError = e && e.message ? e.message : String(e) }
      }
      S.transient.noteSel.clear()
      if (S.transient.matPreview && ids.includes(S.transient.matPreview.id)) S.transient.matPreview = null
      refreshChapterView()
      return { done, failed, lastError }
    }

    /** 资料库批量删除：逐条走现有删除接口（服务端会把章节里的关联一并解除）。 */
    async function batchDeleteMaterials(kind) {
      if (!S.data.project) return
      const isNote = kind === 'note'
      const ids = [...(isNote ? S.transient.noteSel : S.transient.fileSel)]
      if (!ids.length) return
      const label = isNote ? '笔记' : '资料'
      const ok = await confirmDialog({ title: `删除${label}`, message: `确定删除选中的 ${ids.length} 条${label}吗？关联它们的章节会自动解除关联。`, confirmText: '删除', danger: true })
      if (!ok) return
      if (isNote) {
        const r = await removeNotesByIds(ids)
        if (r.failed) toast(`已删除 ${r.done} 条，${r.failed} 条失败（${r.lastError}）`, 'warn')
        else toast(`已删除 ${r.done} 条笔记（原数据已备份到项目 .trash 目录）`)
        return
      }
      if (!(await flushSave())) { toast('当前大纲尚未保存成功，请先处理保存问题', 'err'); return }
      let done = 0
      let failed = 0
      let lastError = ''
      for (const id of ids) {
        try {
          const r = await api(`/projects/${S.data.project.id}/files/${id}`, { method: 'DELETE' })
          S.data.files = S.data.files.filter(f => f.id !== id)
          delete S.cache.fileText[id]
          if (r && Array.isArray(r.chapters)) { S.data.outline = r.chapters; markOutlineSynced() }
          if (r && typeof r.revision === 'number') S.data.outlineRevision = r.revision
          done++
        } catch (e) { failed++; lastError = e && e.message ? e.message : String(e) }
      }
      S.transient.fileSel.clear()
      if (S.transient.matPreview && ids.includes(S.transient.matPreview.id)) S.transient.matPreview = null
      refreshChapterView()
      if (failed) toast(`已删除 ${done} 条，${failed} 条失败（${lastError}）`, 'warn')
      else toast(`已删除 ${done} 条资料（原数据已备份到项目 .trash 目录）`)
    }

    /** 这条笔记来自候选池（Zotero 批注 / 笔记，或资料文件的某个段落）——移出项目后会回到候选池，可再次被采纳。 */
    function noteHasSourcePool(n) {
      const k = n && n.source && n.source.kind
      return k === 'zotero-annotation' || k === 'zotero-note' || k === 'file-block'
    }

    /**
     * 批量「退回候选池」：把来自 Zotero / 资料文件的笔记移出项目，它们重新出现在「挑选批注…」的候选里。
     * 本地笔记没有候选池，跳过并说明。章节里的关联一并解除（与删除同一条接口，服务端仍留 .trash 备份）。
     */
    async function batchReturnToPool() {
      if (!S.data.project) return
      const ids = [...S.transient.noteSel]
      if (!ids.length) return
      const notes = ids.map(id => S.data.notes.find(n => n.id === id)).filter(Boolean)
      const pool = notes.filter(noteHasSourcePool)
      const skip = notes.length - pool.length
      if (!pool.length) { toast('选中的都是本地笔记，没有候选池可退', 'warn'); return }
      const ok = await confirmDialog({
        title: '退回候选池',
        message: `把选中的 ${pool.length} 条笔记退回候选池？\n\n它们会从项目笔记里移出（章节里的关联一并解除），回到 Zotero / 资料的候选池：以后在「挑选批注…」里还能重新采纳，但这次打的主题不会保留。${skip ? `\n另有 ${skip} 条本地笔记没有候选池，会跳过不动。` : ''}`,
        confirmText: `退回 ${pool.length} 条`,
      })
      if (!ok) return
      const r = await removeNotesByIds(pool.map(n => n.id))
      if (r.failed && !r.done) { toast(`退回失败：${r.lastError}`, 'err'); return }
      if (r.failed) toast(`已退回 ${r.done} 条，${r.failed} 条失败（${r.lastError}）`, 'warn')
      else toast(`已把 ${r.done} 条笔记退回候选池${skip ? `（跳过 ${skip} 条本地笔记）` : ''}，可在「挑选批注…」里重新采纳`)
    }
