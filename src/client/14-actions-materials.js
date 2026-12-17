    /* ───────────────────────── actions: chapter materials (notes / files / refs) ───────────────────────── */

    /** Group label for the picker: notes by their Zotero source item, files by kind. */
    function materialGroupLabel(kind, it) {
      if (kind === 'file') return kindLabel(it.kind)
      const src = it.source
      if (src && src.itemKey) {
        const ref = S.refs.find(r => r.key === src.itemKey)
        return (ref && ref.title) || `条目 ${src.itemKey}`
      }
      return '本地笔记'
    }

    /** Drag a material into the draft: refs insert a cite marker, notes/files insert an excerpt block to rewrite. */
    function startMaterialDrag(e, kind, it) {
      if (!e.dataTransfer) return
      let text = ''
      if (kind === 'ref') {
        text = `[[cite:${it.key}]]`
      } else if (kind === 'note') {
        const body = noteText(it).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim().slice(0, 200)
        text = `\n> 【摘录 · ${it.title || '笔记'}】\n> ${body || '（空）'}\n\n`
      } else {
        text = `\n> 【资料 · ${it.name}】\n> （请在此改写为正文引述）\n\n`
      }
      e.dataTransfer.effectAllowed = 'copy'
      e.dataTransfer.setData('text/plain', text)
    }

    function openLinksModal(kind) {
      const hit = findChapter(S.outline, S.selectedChapterId)
      if (!hit) return
      const chapter = hit.node
      const isNote = kind === 'note'
      const key = isNote ? 'noteIds' : 'fileIds'
      const selected = new Set(chapter[key] || [])
      const items = isNote ? S.notes : S.files
      const expanded = new Set()
      let closed = false

      const titleOf = it => (isNote ? it.title || '未命名笔记' : it.name) || ''
      const textOf = it => (isNote ? `${it.title || ''} ${noteText(it)}` : `${it.name || ''} ${it.relPath || ''}`).toLowerCase()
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
            const previewText = isNote
              ? noteText(it).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').slice(0, 140)
              : `${kindLabel(it.kind)} · ${fmtSize(it.size)}${it.relPath && it.relPath.includes('/') ? ' · ' + it.relPath : ''}`
            listEl.appendChild(h('div', { class: 'wd-pick-row' },
              cb,
              h('div', { class: 'wd-pick-main', onClick: () => { cb.checked = !cb.checked; cb.dispatchEvent(new Event('change')) } },
                h('div', { class: 'wd-pick-title' }, titleOf(it),
                  isNote ? h('span', { class: 'wd-badge', style: { marginLeft: '6px' } }, noteKindLabel(it)) : null,
                  isNote && isNoteTruncated(it) ? h('span', { class: 'wd-badge wd-badge-err', style: { marginLeft: '4px' } }, '内容异常') : null,
                  isNote && it.source && it.source.page ? h('span', { class: 'wd-faint', style: { marginLeft: '6px', fontSize: '11px' } }, `p.${it.source.page}`) : null,
                ),
                h('div', { class: 'wd-pick-x' }, previewText),
                isOpen ? h('div', { class: 'wd-pick-full' }, isNote
                  ? (it.content !== undefined ? noteText(it).replace(/<[^>]+>/g, '').trim() || '（空）' : '正在读取全文…')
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
            render()
          } }, '确定'),
        ],
      })
      renderList()
      setTimeout(() => filter.focus(), 30)
    }

    function openRefPickerModal() {
      const hit = findChapter(S.outline, S.selectedChapterId)
      if (!hit) return
      const chapter = hit.node
      const selected = new Set(chapter.refKeys || [])
      const filter = h('input', { class: 'wd-input', placeholder: '搜索文献（标题 / 作者 / 年份 / 键）…', style: { flex: 1, minWidth: 0 } })
      const countEl = h('span', { class: 'wd-faint', style: { fontSize: '11.5px', whiteSpace: 'nowrap' } })
      const listEl = h('div', { class: 'wd-pick-list wd-scroll' })
      const textOf = r => `${r.title || ''} ${(r.creators || []).map(c => `${c.lastName || ''} ${c.firstName || ''} ${c.name || ''}`).join(' ')} ${r.date || ''} ${r.publication || ''} ${r.key}`.toLowerCase()
      const shown = () => {
        const q = filter.value.trim().toLowerCase()
        return S.refs.filter(r => !q || textOf(r).includes(q))
      }
      const updateCount = () => { countEl.textContent = selected.size ? `已限定 ${selected.size} 篇` : `未限定（全部 ${S.refs.length} 篇）` }
      const renderList = () => {
        listEl.innerHTML = ''
        const list = shown()
        updateCount()
        if (!list.length) {
          listEl.appendChild(h('div', { class: 'wd-empty' }, S.refs.length ? '没有匹配的文献' : '项目文献池为空。可在「资料库 · 文献」中点击「同步」。'))
          return
        }
        for (const r of list) {
          const cb = h('input', { type: 'checkbox', checked: selected.has(r.key) })
          cb.addEventListener('change', () => { if (cb.checked) selected.add(r.key); else selected.delete(r.key); updateCount() })
          const authors = (r.creators || []).map(c => c.lastName || c.name || c.firstName || '').filter(Boolean).slice(0, 3).join(', ')
          listEl.appendChild(h('div', { class: 'wd-pick-row' },
            cb,
            h('div', { class: 'wd-pick-main', onClick: () => { cb.checked = !cb.checked; cb.dispatchEvent(new Event('change')) } },
              h('div', { class: 'wd-pick-title' }, r.title || r.key),
              h('div', { class: 'wd-pick-x' }, `${authors || '佚名'} · ${r.date || 'n.d.'} · ${r.itemType || ''} · ${r.key}`),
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
            render()
          } }, '确定'),
        ],
      })
      renderList()
      setTimeout(() => filter.focus(), 30)
    }
