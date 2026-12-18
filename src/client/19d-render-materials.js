    /* ───────────────────────── render: chapter materials (right pane) ───────────────────────── */

    function chapterMaterials(chapter) {
      const notes = (chapter.noteIds || []).map(id => S.data.notes.find(n => n.id === id)).filter(Boolean)
      const files = (chapter.fileIds || []).map(id => S.data.files.find(f => f.id === id)).filter(Boolean)
      const refKeys = chapter.refKeys || []
      const refs = refKeys.map(k => S.data.refs.find(r => r.key === k)).filter(Boolean)
      return { notes, files, refs, refLimited: refKeys.length > 0 }
    }

    function refAuthorsLine(r) {
      const names = (r.creators || []).map(c => c.lastName || c.name || c.firstName || '').filter(Boolean)
      return `${names.slice(0, 2).join(', ') || '佚名'} · ${r.date || 'n.d.'}`
    }

    function noteKindLabel(n) {
      return n.kind === 'zotero-annotation' ? 'Zotero 批注' : n.kind === 'zotero-note' ? 'Zotero 笔记' : '笔记'
    }

    function unlinkMaterial(kind, id) {
      const hit = currentDraftRoot()
      if (!hit) return
      const key = kind === 'note' ? 'noteIds' : kind === 'file' ? 'fileIds' : 'refKeys'
      hit.node[key] = (hit.node[key] || []).filter(x => x !== id)
      if (S.transient.matPreview && S.transient.matPreview.id === id) S.transient.matPreview = null
      scheduleSave()
      refreshChapterView()
    }

    function toggleMatPreview(kind, id) {
      if (S.transient.matPreview && S.transient.matPreview.kind === kind && S.transient.matPreview.id === id) {
        S.transient.matPreview = null
        refreshRegion('materials')
        return
      }
      S.transient.matPreview = { kind, id }
      if (kind === 'file') loadFileText(id)
      if (kind === 'note') {
        const n = S.data.notes.find(x => x.id === id)
        if (n && n.content === undefined) {
          ensureNoteFull(id).then(note => {
            if (note && S.transient.matPreview && S.transient.matPreview.kind === 'note' && S.transient.matPreview.id === id) refreshRegion('materials')
          })
        }
      }
      refreshRegion('materials')
    }

    async function loadFileText(fileId) {
      if (!S.data.project || S.cache.fileText[fileId] !== undefined) return
      S.cache.fileText[fileId] = null // loading
      try {
        const r = await api(`/projects/${S.data.project.id}/files/${fileId}/text`)
        S.cache.fileText[fileId] = r.text || ''
      } catch { S.cache.fileText[fileId] = '' }
      if (S.transient.matPreview && S.transient.matPreview.kind === 'file' && S.transient.matPreview.id === fileId) refreshRegion('materials')
    }

    function matDetail(kind, it) {
      const id = kind === 'ref' ? it.key : it.id
      let body = null
      const actions = []
      if (kind === 'note') {
        body = h('div', { class: 'wd-mat-text' }, it.content === undefined ? '正在读取全文…' : (noteReadableText(noteText(it)) || '（空）'))
        actions.push(h('button', { class: 'wd-btn wd-btn-sm', onClick: () => openNoteModal(it.id) }, '打开编辑'))
        if (it.source) actions.push(h('button', { class: 'wd-btn wd-btn-sm', onClick: () => openExternal('note', it.id) }, ic('external', 12), '在 Zotero 中打开'))
      } else if (kind === 'file') {
        const t = S.cache.fileText[id]
        body = h('div', { class: 'wd-mat-text' }, t === null || t === undefined ? '正在读取…' : (t.trim() ? t.slice(0, 1200) : '（没有可提取的文字）'))
        actions.push(h('button', { class: 'wd-btn wd-btn-sm', onClick: () => openFileModal(it.id) }, '打开预览'))
        actions.push(h('button', { class: 'wd-btn wd-btn-sm', onClick: () => openExternal('file', it.id) }, ic('external', 12), '用默认应用打开'))
      } else {
        body = h('div', { class: 'wd-mat-text' },
          h('div', null, refAuthorsLine(it)),
          it.publication ? h('div', { class: 'wd-faint' }, it.publication) : null,
          it.abstract ? h('div', { style: { marginTop: '4px' } }, String(it.abstract).slice(0, 400)) : null,
          h('div', { class: 'wd-faint', style: { marginTop: '4px' } }, `文献键：${it.key}`),
        )
        actions.push(h('button', { class: 'wd-btn wd-btn-sm', onClick: () => openRefModal(it.key) }, '查看详情'))
        actions.push(h('button', { class: 'wd-btn wd-btn-sm', title: '在正文光标处插入 [[cite:键]]', onClick: () => insertCitation(it.key) }, ic('link', 12), '插入引用'))
        actions.push(h('button', { class: 'wd-btn wd-btn-sm', onClick: () => openExternal('ref', it.key) }, ic('external', 12), '在 Zotero 中打开'))
      }
      actions.push(h('button', { class: 'wd-btn wd-btn-sm wd-btn-danger', onClick: () => unlinkMaterial(kind, id) }, '解除关联'))
      return h('div', { class: 'wd-mat-detail' }, body, h('div', { class: 'wd-mat-actions' }, actions))
    }

    function matItem(kind, it) {
      const id = kind === 'ref' ? it.key : it.id
      const expanded = !!(S.transient.matPreview && S.transient.matPreview.kind === kind && S.transient.matPreview.id === id)
      const title = kind === 'note' ? (it.title || '未命名笔记') : kind === 'file' ? it.name : (it.title || it.key)
      const sub = kind === 'note' ? noteKindLabel(it) + (isNoteTruncated(it) ? ' · 内容异常' : '')
        : kind === 'file' ? `${kindLabel(it.kind)} · ${fmtSize(it.size)}`
          : refAuthorsLine(it)
      const preview = kind === 'note' ? notePlainText(noteText(it)).slice(0, 80)
        : kind === 'ref' ? (it.publication || '') : ''
      const isNote = kind === 'note'
      const ch = currentChapterForLink()
      const noteList = ch ? (ch.noteIds || []).filter(x => S.data.notes.some(n => n.id === x)) : []
      const usedIn = ch && (kind === 'note' || kind === 'file') ? storyboardCardRefs(ch, kind, id) : []
      return h('div', { class: 'wd-mat-item' + (expanded ? ' open' : '') },
        h('div', {
          class: 'wd-mat-row' + (isNote ? ' wd-mat-note' : ''), draggable: 'true',
          title: isNote ? '点击速读全文；双击停靠到右栏（边读边写）；拖到正文里可插入摘录' : '点击展开预览；也可以拖到正文里插入引用/摘录',
          onClick: () => { if (isNote) openNotePeek(id, noteList); else toggleMatPreview(kind, id) },
          onDblclick: e => { if (isNote) { e.preventDefault(); pinNoteToDock(id) } },
          onDragstart: e => startMaterialDrag(e, kind, it),
        },
          h('div', { class: 't' }, title),
          h('div', { class: 's' }, sub,
            usedIn.length ? h('span', { class: 'wd-sb-used', title: '挂在段落板的这些段落卡上作为依据' }, usedIn.map(n => '段' + n).join(' ')) : null),
          preview ? h('div', { class: 'x' }, preview) : null,
          isNote ? h('button', { class: 'wd-iconbtn wd-mat-unlink', title: '从本章材料中移除', 'aria-label': '从本章材料中移除这条笔记', onClick: e => { e.stopPropagation(); unlinkMaterial('note', id) } }, ic('close', 11)) : null,
        ),
        expanded ? matDetail(kind, it) : null,
      )
    }

    function matGroup(title, count, items, kind, emptyNode) {
      const open = S.ui.matOpen[kind] !== false
      return h('div', { class: 'wd-mat-group' },
        h('button', { class: 'wd-mat-grouphead', onClick: () => { S.ui.matOpen[kind] = !open; refreshRegion('materials') } },
          ic(open ? 'down' : 'right', 12),
          h('span', null, title),
          h('span', { class: 'wd-mat-count' }, String(count)),
        ),
        open ? (items.length ? items.map(it => matItem(kind, it)) : emptyNode) : null,
      )
    }

    /** 本章材料面板主体（可由 refreshRegion('materials') 就地重绘）。 */
    function buildMaterialsBody() {
      const hit = currentDraftRoot()
      const chapter = hit ? hit.node : null
      if (!chapter) return h('div', { class: 'wd-empty' }, '在左侧大纲选择一个章节，\n这里会列出它关联的笔记、资料和可引文献。')
      const m = chapterMaterials(chapter)
      return [
        matGroup('笔记', m.notes.length, m.notes, 'note',
          h('div', { class: 'wd-mat-empty' }, '这一节还没有关联笔记。',
            h('button', { class: 'wd-linkbtn', onClick: () => openLinksModal('note') }, '添加笔记'))),
        matGroup('资料', m.files.length, m.files, 'file',
          h('div', { class: 'wd-mat-empty' }, '这一节还没有关联资料。',
            h('button', { class: 'wd-linkbtn', onClick: () => openLinksModal('file') }, '添加资料'))),
        matGroup('可引文献', m.refLimited ? m.refs.length : S.data.refs.length, m.refs, 'ref',
          m.refLimited
            ? h('div', { class: 'wd-mat-empty' }, '已限定范围，但所选文献不在当前文献池中。',
                h('button', { class: 'wd-linkbtn', onClick: () => openRefPickerModal() }, '重新选择'))
            : h('div', { class: 'wd-mat-empty' }, `未限定：本章可引用文献池全部 ${S.data.refs.length} 篇。`,
                h('button', { class: 'wd-linkbtn', onClick: () => openRefPickerModal() }, '限定范围'))),
      ]
    }

    function renderMaterialsPane() {
      const hit = currentDraftRoot()
      const chapter = hit ? hit.node : null
      const head = h('div', { class: 'wd-mat-head' },
        h('span', { class: 'wd-mat-title' }, '本章材料'),
        h('span', { class: 'grow' }),
        chapter
          ? h('button', { class: 'wd-btn wd-btn-sm', title: '添加笔记 / 资料，或限定可引文献', onClick: e => openMenu(e.currentTarget, [
              { label: '添加笔记…', icon: 'note', onClick: () => openLinksModal('note') },
              { label: '添加资料…', icon: 'file', onClick: () => openLinksModal('file') },
              { label: '限定可引文献…', icon: 'book', onClick: () => openRefPickerModal() },
            ]) }, ic('plus', 12), '添加')
          : null,
        h('button', { class: 'wd-iconbtn', title: '收起材料面板', onClick: () => togglePane('right') }, ic('close', 13)),
      )
      const body = chapter
        ? h('div', { class: 'wd-mat-body wd-scroll', 'data-scroll-key': 'materials', 'data-region': 'materials' }, buildMaterialsBody())
        : h('div', { class: 'wd-mat-body wd-scroll', 'data-scroll-key': 'materials' }, buildMaterialsBody())
      return h('aside', { class: 'wd-materials' }, head, body)
    }
