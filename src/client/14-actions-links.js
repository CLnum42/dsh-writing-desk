    /* ───────────────────────── actions: chapter links & refs ───────────────────────── */

    function openLinksModal(kind) {
      const hit = findChapter(S.outline, S.selectedChapterId)
      if (!hit) return
      const chapter = hit.node
      const filter = h('input', { class: 'wd-input', placeholder: '筛选…', style: { width: '100%', marginBottom: '6px' } })
      const listEl = h('div', { class: 'wd-note-list' })
      const key = kind === 'note' ? 'noteIds' : 'fileIds'
      const selected = new Set(chapter[key] || [])
      const items = kind === 'note' ? S.notes : S.files
      const itemId = n => n.id
      const renderList = () => {
        listEl.innerHTML = ''
        const q = filter.value.trim().toLowerCase()
        const shown = items.filter(it => !q || (it.title || it.name || '').toLowerCase().includes(q))
        if (!shown.length) { listEl.appendChild(h('div', { class: 'wd-empty' }, kind === 'note' ? '还没有笔记。可在「资料库 · 笔记」中新建或从 Zotero 导入。' : '还没有资料。可在「资料库 · 资料」中上传文件或导入文件夹。')); return }
        for (const it of shown) {
          const cb = h('input', { type: 'checkbox', checked: selected.has(itemId(it)) })
          cb.addEventListener('change', () => { if (cb.checked) selected.add(itemId(it)); else selected.delete(itemId(it)) })
          listEl.appendChild(h('label', { class: 'wd-check-row' },
            cb,
            h('span', null,
              h('span', null, kind === 'note' ? (it.title || '未命名笔记') : it.name),
              h('span', { class: 'wd-faint', style: { marginLeft: '6px', fontSize: '11px' } }, kind === 'note' ? (it.kind === 'zotero-annotation' ? 'Zotero 批注' : it.kind === 'zotero-note' ? 'Zotero 笔记' : '笔记') : (it.kind.toUpperCase())),
            )))
        }
      }
      filter.addEventListener('input', renderList)
      renderList()
      showModal({
        title: kind === 'note' ? '关联笔记到本章' : '关联资料到本章',
        width: 560,
        guard: true,
        content: h('div', null, h('div', { class: 'wd-form-hint', style: { marginBottom: '8px' } }, 'AI 生成这一章时会参考已关联的笔记/资料；关联只影响本章，不会修改原始内容。'), filter, listEl),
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
    }

    function openRefPickerModal() {
      const hit = findChapter(S.outline, S.selectedChapterId)
      if (!hit) return
      const chapter = hit.node
      const filter = h('input', { class: 'wd-input', placeholder: '筛选文献（标题 / 作者 / 年份）…', style: { width: '100%', marginBottom: '6px' } })
      const listEl = h('div', { class: 'wd-note-list', style: { maxHeight: '46vh' } })
      const selected = new Set(chapter.refKeys || [])
      const renderList = () => {
        listEl.innerHTML = ''
        const q = filter.value.trim().toLowerCase()
        const shown = S.refs.filter(r => {
          if (!q) return true
          const authors = (r.creators || []).map(c => c.lastName || '').join(' ')
          return `${r.title} ${authors} ${r.date} ${r.publication}`.toLowerCase().includes(q)
        })
        if (!shown.length) { listEl.appendChild(h('div', { class: 'wd-empty' }, S.refs.length ? '没有匹配的文献' : '项目文献池为空。可在「资料库 · 文献」中点击「同步」。')); return }
        for (const r of shown) {
          const cb = h('input', { type: 'checkbox', checked: selected.has(r.key) })
          cb.addEventListener('change', () => { if (cb.checked) selected.add(r.key); else selected.delete(r.key) })
          const authors = (r.creators || []).map(c => (c.lastName || c.name || c.firstName || '')).filter(Boolean).slice(0, 3).join(', ')
          listEl.appendChild(h('label', { class: 'wd-check-row' }, cb,
            h('span', null,
              h('span', null, r.title || r.key),
              h('div', { class: 'wd-faint', style: { fontSize: '11.5px' } }, `${authors || '佚名'} · ${r.date || 'n.d.'} · ${r.itemType || ''} · ${r.key}`),
            )))
        }
      }
      filter.addEventListener('input', renderList)
      renderList()
      showModal({
        title: '为本章分配参考文献（来自 Zotero 集合）',
        width: 640,
        guard: true,
        content: h('div', null,
          h('div', { class: 'wd-form-hint', style: { marginBottom: '8px' } }, 'AI 生成本章时只能引用这里勾选的文献（且必须是项目 Zotero 集合内的真实条目）。不勾选任何文献时，可使用项目文献池中的全部文献。'),
          filter, listEl),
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
    }
