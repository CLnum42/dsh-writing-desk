    /* ───────────────────────── render: library mode (notes / files / refs) ───────────────────────── */

    function renderLibrary() {
      const tabs = [['notes', '笔记', S.notes.length], ['files', '资料', S.files.length], ['refs', '文献', S.refs.length]]
      return h('div', { class: 'wd-lib' },
        h('div', { class: 'wd-lib-nav' },
          tabs.map(([k, label, n]) => h('button', {
            class: 'wd-lib-tab' + (S.libTab === k ? ' active' : ''),
            onClick: () => { S.libTab = k; saveUiPrefs(); render() },
          }, label, h('span', { class: 'wd-lib-count' }, String(n)))),
          h('span', { class: 'grow' }),
          h('span', { class: 'wd-faint' }, '在这里整理、导入和管理材料；写作时在右侧「本章材料」按章节取用。'),
        ),
        h('div', { class: 'wd-lib-body' },
          S.libTab === 'notes' ? renderNotesTab() : S.libTab === 'files' ? renderFilesTab() : renderRefsTab(),
        ),
      )
    }

    function renderNotesTab() {
      const search = h('input', { class: 'wd-input', placeholder: '筛选笔记…', style: { flex: 1, minWidth: '90px' }, value: S.noteFilter, 'data-focus-key': 'filter-notes' })
      const listEl = h('div', { class: 'wd-left-list wd-scroll', 'data-scroll-key': 'list-notes' })
      appendChildren(listEl, [buildNoteItems()])
      search.addEventListener('input', () => {
        S.noteFilter = search.value
        listEl.innerHTML = ''
        appendChildren(listEl, [buildNoteItems()])
      })
      return h('div', { class: 'wd-left-col', style: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' } },
        h('div', { class: 'wd-left-tools' },
          search,
          h('button', { class: 'wd-btn wd-btn-sm', onClick: () => openNoteModal(null) }, ic('plus', 13), '新建'),
          h('button', { class: 'wd-btn wd-btn-sm', onClick: importZoteroNotes, title: '从 Zotero 导入阅读笔记与批注' }, ic('book', 13), '导入批注'),
        ),
        listEl,
      )
    }

    function buildNoteItems(list) {
      const q = S.noteFilter.trim().toLowerCase()
      const arr = list || S.notes.filter(n => !q || `${n.title} ${n.content}`.toLowerCase().includes(q))
      if (!arr.length) return h('div', { class: 'wd-empty' }, S.notes.length && q ? '没有匹配的笔记。' : '还没有笔记。\n可以新建 Markdown 笔记，或从 Zotero 导入阅读笔记/批注。')
      return h('div', null, arr.map(n =>
        h('div', { class: 'wd-listitem', onClick: () => openNoteModal(n.id) },
          h('div', { class: 't' }, n.title || '未命名笔记'),
          h('div', { class: 's' },
            n.kind === 'zotero-annotation' ? h('span', { class: 'wd-badge wd-badge-accent' }, 'Zotero 批注')
              : n.kind === 'zotero-note' ? h('span', { class: 'wd-badge wd-badge-accent' }, 'Zotero 笔记')
                : h('span', { class: 'wd-badge' }, '笔记'),
            isNoteTruncated(n) ? h('span', { class: 'wd-badge wd-badge-err', title: '导入时只拿到一小段内容，可能被截断' }, '内容异常') : null,
            n.edited ? h('span', { class: 'wd-badge wd-badge-warn', title: '你手动修改过，重新导入 Zotero 时会保留你的修改' }, '已修改') : null,
            (n.tags || []).slice(0, 2).map(t => h('span', null, '#' + t)),
            h('span', null, fmtTime(n.updatedAt)),
          ),
          h('div', { class: 'x' }, (n.content || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').slice(0, 90)),
        )))
    }

    function renderFilesTab() {
      const search = h('input', { class: 'wd-input', placeholder: '筛选资料…', style: { flex: 1, minWidth: '70px' }, value: S.fileFilter, 'data-focus-key': 'filter-files' })
      const listEl = h('div', { class: 'wd-left-list wd-scroll', 'data-scroll-key': 'list-files' })
      appendChildren(listEl, [buildFileItems()])
      search.addEventListener('input', () => {
        S.fileFilter = search.value
        listEl.innerHTML = ''
        appendChildren(listEl, [buildFileItems()])
      })
      const bar = S.importProgress
        ? h('div', { class: 'wd-import-bar' }, `正在导入 ${S.importProgress.done + 1}/${S.importProgress.total}：${S.importProgress.name}`)
        : null
      return h('div', { class: 'wd-left-col', style: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' } },
        h('div', { class: 'wd-left-tools', style: { flexWrap: 'wrap' } },
          search,
          h('button', { class: 'wd-btn wd-btn-sm', onClick: () => pickFiles(false), title: '上传一个或多个文件（Word/PDF/文本/图片/音频/视频）', disabled: S._importingFiles }, ic('upload', 13), '上传文件'),
          h('button', { class: 'wd-btn wd-btn-sm', onClick: () => pickFiles(true), title: '导入整个文件夹（含子文件夹）作为资料/数据来源', disabled: S._importingFiles }, ic('folder', 13), '导入文件夹'),
        ),
        bar,
        listEl,
      )
    }

    function buildFileItems() {
      const q = S.fileFilter.trim().toLowerCase()
      const list = S.files.filter(f => !q || `${f.name} ${f.relPath || ''}`.toLowerCase().includes(q))
      if (!list.length) {
        return h('div', { class: 'wd-empty' }, S.files.length ? '没有匹配的资料。' : '还没有本地资料。\n支持 Word / PDF / 纯文本 / Markdown / 图片 / 音频 / 视频等本地文件和整个文件夹：\n可点击「上传文件」或「导入文件夹」，作为资料或数据来源使用。')
      }
      return list.map(f => h('div', { class: 'wd-listitem', onClick: () => openFileModal(f.id) },
        h('div', { class: 't', title: f.relPath || f.name }, f.name),
        f.relPath && f.relPath.includes('/') ? h('div', { class: 'wd-faint', style: { fontSize: '11px', marginTop: '1px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }, title: f.relPath }, f.relPath) : null,
        h('div', { class: 's' },
          h('span', { class: 'wd-badge' }, kindLabel(f.kind)),
          h('span', null, fmtSize(f.size)),
          f.hasText || f.text ? h('span', { class: 'wd-badge wd-badge-accent' }, '已提取文字') : null,
        ),
        f.text ? h('div', { class: 'x' }, f.text.replace(/\s+/g, ' ').slice(0, 80)) : null,
      ))
    }

    function renderRefsTab() {
      const search = h('input', { class: 'wd-input', placeholder: '筛选文献…', style: { flex: 1, minWidth: '90px' }, value: S.refFilter, 'data-focus-key': 'filter-refs' })
      const listEl = h('div', { class: 'wd-left-list wd-scroll', 'data-scroll-key': 'list-refs' })
      appendChildren(listEl, [buildRefItems()])
      search.addEventListener('input', () => {
        S.refFilter = search.value
        listEl.innerHTML = ''
        appendChildren(listEl, [buildRefItems()])
      })
      return h('div', { class: 'wd-left-col', style: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' } },
        h('div', { class: 'wd-left-tools' },
          search,
          h('button', { class: 'wd-btn wd-btn-sm', onClick: syncRefsFromZotero, title: '重新从 Zotero 集合同步文献' }, ic('refresh', 13), '同步'),
        ),
        listEl,
      )
    }

    function buildRefItems() {
      const q = S.refFilter.trim().toLowerCase()
      const workers = (r) => (r.creators || []).map(c => c.lastName || c.name || c.firstName || '').filter(Boolean)
      const list = S.refs.filter(r => {
        if (!q) return true
        return `${r.title} ${workers(r).join(' ')} ${r.date} ${r.publication}`.toLowerCase().includes(q)
      })
      if (!list.length) {
        return h('div', { class: 'wd-empty' }, S.refs.length ? '没有匹配的文献。' : S.project && S.project.zotero?.collectionKey
          ? `Zotero 集合中还没有文献。\n在 Zotero 中给集合「${S.project.name}」添加文献后，点击「同步」。`
          : '暂无文献。')
      }
      return list.map(r => h('div', { class: 'wd-listitem', onClick: () => openRefModal(r.key) },
        h('div', { class: 't' }, r.title || r.key),
        h('div', { class: 's' },
          h('span', null, `${workers(r).slice(0, 2).join(', ') || '佚名'} · ${r.date || 'n.d.'}`),
          h('span', { class: 'wd-badge' }, r.itemType || '文献'),
        ),
      ))
    }
