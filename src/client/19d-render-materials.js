    /* ───────────────────────── render: chapter materials (right pane) ───────────────────────── */

    /** 「可引文献」默认只列前若干条，点「展开全部」再看剩下的（未限定时列出的是整个文献池）。 */
    const REF_PREVIEW_N = 10

    function chapterMaterials(chapter) {
      const notes = (chapter.noteIds || []).map(id => S.data.notes.find(n => n.id === id)).filter(Boolean)
      const files = (chapter.fileIds || []).map(id => S.data.files.find(f => f.id === id)).filter(Boolean)
      const refKeys = chapter.refKeys || []
      const refs = refKeys.map(k => S.data.refs.find(r => r.key === k)).filter(Boolean)
      return { notes, files, refs, refLimited: refKeys.length > 0 }
    }

    /**
     * 继承自上级节点的材料（设计稿 §8.2）：写作时可见，但**只读**——解除关联要去原节点，
     * 免得同一条关系在两处都能改。顺序：由近及远（父、祖父…），自身已挂的不重复出现。
     */
    function inheritedMaterials(chapter) {
      const out = []
      if (!chapter) return out
      const ownNotes = new Set(chapter.noteIds || [])
      const ownFiles = new Set(chapter.fileIds || [])
      const seen = new Set()
      const nums = numberingOf(S.data.outline || [])
      for (const anc of ancestorNodes(S.data.outline || [], chapter.id)) {
        const num = nums.get(anc.id)
        const from = `${num ? num.number + ' ' : ''}${nodeTitle(anc, num ? num.depth : 0)}`
        for (const id of anc.noteIds || []) {
          if (ownNotes.has(id) || seen.has('note:' + id)) continue
          const n = S.data.notes.find(x => x.id === id)
          if (!n) continue
          seen.add('note:' + id)
          out.push({ kind: 'note', it: n, from })
        }
        for (const id of anc.fileIds || []) {
          if (ownFiles.has(id) || seen.has('file:' + id)) continue
          const f = S.data.files.find(x => x.id === id)
          if (!f) continue
          seen.add('file:' + id)
          out.push({ kind: 'file', it: f, from })
        }
      }
      return out
    }

    function refAuthorsLine(r) {
      const names = (r.creators || []).map(c => c.lastName || c.name || c.firstName || '').filter(Boolean)
      return `${names.slice(0, 2).join(', ') || '佚名'} · ${r.date || 'n.d.'}`
    }

    function noteKindLabel(n) {
      return n.kind === 'zotero-annotation' ? 'Zotero 批注' : n.kind === 'zotero-note' ? 'Zotero 笔记' : n.kind === 'file-block' ? '文件段落' : '笔记'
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

    function matDetail(kind, it, opts = {}) {
      const id = kind === 'ref' ? it.key : it.id
      let body = null
      const actions = []
      if (kind === 'note') {
        body = h('div', { class: 'wd-mat-text' }, it.content === undefined ? '正在读取全文…' : (noteReadableText(noteText(it)) || '（空）'))
        actions.push(h('button', { class: 'wd-btn wd-btn-sm', onClick: () => openNoteModal(it.id) }, '打开编辑'))
        if (it.source && it.source.kind === 'file-block') actions.push(h('button', { class: 'wd-btn wd-btn-sm', title: '在原文里定位这一段（黄色标记）', onClick: () => openSourceLocateModal(it) }, ic('file', 12), '回到原文'))
        else if (it.source) actions.push(h('button', { class: 'wd-btn wd-btn-sm', onClick: () => openExternal('note', it.id) }, ic('external', 12), '在 Zotero 中打开'))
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
      actions.push(opts.readOnly ? null : h('button', { class: 'wd-btn wd-btn-sm wd-btn-danger', onClick: () => unlinkMaterial(kind, id) }, '解除关联'))
      if (opts.readOnly && opts.from) actions.push(h('span', { class: 'wd-faint', title: '继承自上级节点；解除关联要去原节点' }, `来自 ${opts.from}（只读）`))
      return h('div', { class: 'wd-mat-detail' }, body, h('div', { class: 'wd-mat-actions' }, actions))
    }

    /** 读一条笔记：材料面板开着就在右栏就地阅读（不遮正文）；面板收起 / 专注模式时退回速读浮层。 */
    function readNote(id, noteList) {
      if (S.ui.rightOpen && !S.ui.focusMode) pinNoteToDock(id)
      else openNotePeek(id, noteList)
    }

    /** 这条笔记的内容是否已经出现在本章正文里（摘录块的标题，或它来源文献的引用键）。 */
    function noteCitedInDraft(chapter, note) {
      const draft = String((chapter && chapter.draft) || '')
      if (!draft.trim()) return false
      const title = String((note && note.title) || '').trim()
      if (title && draft.includes('【摘录 · ' + title)) return true
      const key = note && note.source && (note.source.itemKey || note.source.refKey)
      return !!(key && citedKeysOf(chapter).has(key))
    }

    function matItem(kind, it, opts = {}) {
      const id = kind === 'ref' ? it.key : it.id
      const readOnly = !!opts.readOnly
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
      // 「用进正文没有」由正文派生，不用手工标记：文献看 [[cite:key]]；笔记看摘录块标题或来源文献的 key
      const citedHere = !!ch && (kind === 'ref'
        ? citedKeysOf(ch).has(id)
        : kind === 'note'
          ? noteCitedInDraft(ch, it)
          : false)
      // 未限定可引文献时，文献池里的条目本来就能用，没有「解除关联」可言；继承来的材料只读
      const canUnlink = !readOnly && (kind !== 'ref' || !!(ch && (ch.refKeys || []).length))
      return h('div', { class: 'wd-mat-item' + (expanded ? ' open' : '') + (readOnly ? ' inherited' : '') },
        h('div', {
          class: 'wd-mat-row' + (isNote ? ' wd-mat-note' : ''), draggable: 'true',
          title: isNote ? '点击在右栏阅读（边读边写）；拖到正文里可插入摘录' : '点击展开预览；也可以拖到正文里插入引用/摘录',
          onClick: () => { if (isNote) readNote(id, noteList); else toggleMatPreview(kind, id) },
          onDragstart: e => startMaterialDrag(e, kind, it),
        },
          h('div', { class: 't' }, title),
          h('div', { class: 's' }, sub,
            opts.from ? h('span', { class: 'wd-mat-tag', title: '继承自上级节点；解除关联要去原节点' }, `来自 ${opts.from}`) : null,
            citedHere ? h('span', { class: 'wd-mat-tag', title: '这一项的摘录或引用已经写进本章正文' }, '已引') : null,
            usedIn.length ? h('span', { class: 'wd-sb-used', title: '挂在这些计划条目上作为材料' }, usedIn.map(n => '段' + n).join(' ')) : null),
          preview ? h('div', { class: 'x' }, preview) : null,
          // 行内操作：三类材料统一为「阅读 / 插入 / 解除」，悬停或键盘聚焦时出现
          h('div', { class: 'wd-mat-rowacts', onClick: e => e.stopPropagation() },
            h('button', {
              class: 'wd-iconbtn',
              title: isNote ? '在右栏阅读这条笔记（边读边写）' : expanded ? '收起预览' : '展开预览',
              'aria-label': isNote ? '在右栏阅读' : '展开或收起预览',
              onClick: e => { e.stopPropagation(); if (isNote) readNote(id, noteList); else toggleMatPreview(kind, id) },
            }, ic('eye', 13)),
            h('button', {
              class: 'wd-iconbtn',
              title: kind === 'ref' ? '在正文光标处插入引用' : '在正文光标处插入摘录块（改写后作为正文引述）',
              'aria-label': kind === 'ref' ? '插入引用' : '插入摘录',
              onClick: e => { e.stopPropagation(); insertMaterial(kind, it) },
            }, ic('link', 13)),
            canUnlink ? h('button', {
              class: 'wd-iconbtn wd-danger',
              title: kind === 'ref' ? '从本节可引文献中移除' : '从本节材料中移除（正文不动）',
              'aria-label': '解除关联',
              onClick: e => { e.stopPropagation(); unlinkMaterial(kind, id) },
            }, ic('close', 12)) : null,
          ),
        ),
        expanded ? matDetail(kind, it, opts) : null,
      )
    }

    function matGroup(title, count, items, kind, emptyNode, headExtra, moreNode, renderItem) {
      const open = S.ui.matOpen[kind] !== false
      return h('div', { class: 'wd-mat-group' },
        h('div', { class: 'wd-mat-grouphead' },
          h('button', {
            class: 'wd-mat-grouptoggle', 'aria-expanded': String(open),
            onClick: () => { S.ui.matOpen[kind] = !open; refreshRegion('materials') },
          },
            ic(open ? 'down' : 'right', 12),
            h('span', null, title),
            h('span', { class: 'wd-mat-count' }, String(count)),
          ),
          headExtra || null,
        ),
        open ? (items.length ? [items.map(it => (renderItem ? renderItem(it) : matItem(kind, it))), moreNode || null] : emptyNode) : null,
      )
    }

    /** 搜索框的匹配文本：标题 + 内容 / 路径 / 作者 + 年份 + 键。 */
    function matSearchText(kind, it) {
      if (kind === 'note') return `${it.title || ''} ${notePlainText(noteText(it))}`.toLowerCase()
      if (kind === 'file') return `${it.name || ''} ${it.relPath || ''}`.toLowerCase()
      return `${it.title || ''} ${(it.creators || []).map(c => `${c.lastName || ''} ${c.firstName || ''} ${c.name || ''}`).join(' ')} ${it.date || ''} ${it.publication || ''} ${it.key}`.toLowerCase()
    }

    /** 搜索结果里的「可添加」行：点击即关联到本章，不经过弹窗。 */
    function matAddRow(kind, it) {
      const id = kind === 'ref' ? it.key : it.id
      const title = kind === 'note' ? (it.title || '未命名笔记') : kind === 'file' ? it.name : (it.title || it.key)
      const sub = kind === 'note' ? noteKindLabel(it) : kind === 'file' ? `${kindLabel(it.kind)} · ${fmtSize(it.size)}` : refAuthorsLine(it)
      return h('button', {
        class: 'wd-mat-addrow', type: 'button', title: '点击关联到本章',
        onClick: () => linkMaterial(kind, id),
      },
        h('span', { class: 't' }, title),
        h('span', { class: 's' }, sub),
        h('span', { class: 'plus' }, ic('plus', 12)),
      )
    }

    const MAT_SEARCH_LIMIT = 12

    /** 搜索模式：上半部分是资料库里「可添加」的匹配项（点击即关联），下半部分是本章已关联 / 可用的匹配项。 */
    function buildMaterialsSearch(chapter, m, q) {
      const linkedNote = new Set(chapter.noteIds || [])
      const linkedFile = new Set(chapter.fileIds || [])
      const linkedRef = new Set(chapter.refKeys || [])
      const addRows = []
      const pick = (kind, list, linked) => {
        const hits = list.filter(it => !linked.has(kind === 'ref' ? it.key : it.id) && matSearchText(kind, it).includes(q)).slice(0, MAT_SEARCH_LIMIT)
        for (const it of hits) addRows.push(matAddRow(kind, it))
      }
      pick('note', S.data.notes, linkedNote)
      pick('file', S.data.files, linkedFile)
      if (m.refLimited) pick('ref', S.data.refs, linkedRef)
      const linkedRows = []
      for (const it of m.notes) if (matSearchText('note', it).includes(q)) linkedRows.push(matItem('note', it))
      for (const it of m.files) if (matSearchText('file', it).includes(q)) linkedRows.push(matItem('file', it))
      if (m.refLimited) for (const it of m.refs) if (matSearchText('ref', it).includes(q)) linkedRows.push(matItem('ref', it))
      // 未限定时文献池里的条目本来就可用：列出来供直接插入引用，但不属于「已关联」
      const poolRows = []
      if (!m.refLimited) for (const it of S.data.refs) if (matSearchText('ref', it).includes(q)) poolRows.push(matItem('ref', it))
      const nothing = !addRows.length && !linkedRows.length && !poolRows.length
      return [
        h('div', { class: 'wd-mat-sec' }, addRows.length ? '可添加（点击即关联到本章）' : '资料库里没有匹配且未关联的项目'),
        addRows.length ? addRows : null,
        linkedRows.length ? h('div', { class: 'wd-mat-sec' }, '已关联') : null,
        linkedRows.length ? linkedRows : null,
        poolRows.length ? h('div', { class: 'wd-mat-sec' }, '可引文献（未限定，全部可用）') : null,
        poolRows.length ? poolRows.slice(0, MAT_SEARCH_LIMIT) : null,
        nothing ? h('div', { class: 'wd-mat-empty' }, '没有匹配的材料。') : null,
      ]
    }

    /** 本节资料板主体（可由 refreshRegion('materials') 就地重绘）。 */
    function buildMaterialsBody() {
      const hit = currentDraftRoot()
      const chapter = hit ? hit.node : null
      if (!chapter) return h('div', { class: 'wd-empty' }, '在左侧大纲选择一个章节，\n这里会列出它关联的笔记、资料和可引文献。')
      const m = chapterMaterials(chapter)
      const q = String(S.transient.matQuery || '').trim().toLowerCase()
      if (q) return buildMaterialsSearch(chapter, m, q)
      // 「可引文献」：限定了就列本章选中的；没限定就列整个文献池（计数与列表必须一致，之前未限定时只显示计数、列表为空）
      const refPool = m.refLimited ? m.refs : S.data.refs
      const refShown = m.refLimited || S.ui.refsShowAll === true ? refPool : refPool.slice(0, REF_PREVIEW_N)
      const refMore = m.refLimited || refPool.length <= REF_PREVIEW_N ? null
        : S.ui.refsShowAll === true
          ? h('button', { class: 'wd-mat-more', onClick: () => { S.ui.refsShowAll = false; refreshRegion('materials') } }, `收起，只看前 ${REF_PREVIEW_N} 篇`)
          : h('button', { class: 'wd-mat-more', onClick: () => { S.ui.refsShowAll = true; refreshRegion('materials') } }, `展开全部 ${refPool.length} 篇`)
      const refEmpty = m.refLimited
        ? h('div', { class: 'wd-mat-empty' }, '已限定范围，但所选文献不在当前文献池中。',
            h('button', { class: 'wd-linkbtn', onClick: () => openRefPickerModal() }, '重新选择'))
        : h('div', { class: 'wd-mat-empty' }, '项目文献池还是空的。可在「资料库 · 引用」同步 Zotero 文献。')
      const refHeadExtra = h('button', {
        class: 'wd-linkbtn',
        title: m.refLimited ? '修改本节可引用的文献范围' : `本节默认可用文献池全部 ${S.data.refs.length} 篇；可以限定为其中一部分`,
        onClick: () => openRefPickerModal(),
      }, m.refLimited ? '已限定 · 修改' : '限定范围')
      const lvl = levelName(hit.depth)
      // 笔记组 = 与整理页中栏共用的资料板卡片（设计稿 §6）：拖拽调序（写 noteOrder[节点 id]）、↑↓、
      // ✦ AI 按本节排序、单击停靠速读、拖到正文插摘录、拖到计划条目挂材料。
      const boardNotes = boardColumnAll(chapter.id)
      const boardIds = boardNotes.map(n => n.id)
      const citedNotes = boardNotes.filter(n => noteCitedInDraft(chapter, n)).length
      const inherited = inheritedMaterials(chapter)
      const ranked = boardRankOf(chapter.id)
      const busy = boardRankBusy === chapter.id
      const hasModel = !!(S.ui.model && S.ui.model.provider && S.ui.model.model)
      const rankBtn = h('button', {
        class: 'wd-iconbtn wd-board-ai' + (ranked ? ' is-on' : ''),
        type: 'button',
        title: busy ? 'AI 正在排序…'
          : boardIds.length < 2 ? `本${lvl}至少要挂 2 条笔记才能用 AI 排序`
            : !hasModel ? 'AI 排序：请先在右上角选择一个模型'
              : ranked ? `AI 已排序${boardRankWhen(ranked.at) ? `（${boardRankWhen(ranked.at)}）` : ''} · 点击重新按相关性排序（只排序并给理由，不改章节关联）`
                : `AI 排序：按本${lvl}的写作要求、计划条目和大纲排相关性顺序并给理由（只排序，不改章节关联）`,
        'aria-label': 'AI 相关性排序',
        'aria-pressed': ranked ? 'true' : 'false',
        disabled: busy || boardIds.length < 2,
        onClick: () => openBoardRankConfirm(chapter.id, boardIds.length),
      }, ic('spark', 13))
      const noteHeadExtra = h('span', { class: 'wd-mat-headextras' },
        boardNotes.length
          ? h('span', {
              class: 'wd-mat-cited',
              title: `本${lvl}挂了 ${boardNotes.length} 条笔记，其中 ${citedNotes} 条的摘录或引用已经写进正文；剩下 ${boardNotes.length - citedNotes} 条还没用上`,
            }, `已用 ${citedNotes}`)
          : null,
        boardRankUndo && boardRankOf(boardRankUndo.colKey)
          ? h('button', { class: 'wd-linkbtn', title: '恢复 AI 排序前的顺序与理由', onClick: () => boardUndoRank() }, '撤销 AI 排序')
          : null,
        rankBtn,
      )
      const noteCtx = n => ({
        selectable: false,          // 写作页右栏没有批量条，不显示勾选框
        materialDrag: true,         // 拖到正文 = 插摘录；拖到计划条目 = 挂材料；落在另一张卡片上 = 调序
        onOpen: x => readNote(x.id, boardIds),
        cited: noteCitedInDraft(chapter, n),
        usedIn: storyboardCardRefs(chapter, 'note', n.id),
        title: '单击在右栏阅读（边读边写）· 拖动调序 · 拖到正文插入摘录',
        ariaHint: '单击在右栏阅读',
        extraActions: [
          h('button', {
            class: 'wd-iconbtn', type: 'button',
            title: '在正文光标处插入摘录块（改写后作为正文引述）', 'aria-label': '插入摘录',
            onClick: e => { e.stopPropagation(); insertMaterial('note', n) },
          }, ic('link', 12)),
          h('button', {
            class: 'wd-iconbtn wd-danger', type: 'button',
            title: `从本${lvl}材料中移除（正文不动）`, 'aria-label': '解除关联',
            onClick: e => { e.stopPropagation(); unlinkMaterial('note', n.id) },
          }, ic('close', 12)),
        ],
      })
      const noteBoard = h('div', { class: 'wd-mat-board' },
        matGroup('笔记', boardNotes.length, boardNotes, 'note',
          h('div', { class: 'wd-mat-empty' }, `本${lvl}还没有关联笔记。`,
            h('button', { class: 'wd-linkbtn', onClick: () => openLinksModal('note') }, '添加笔记')),
          noteHeadExtra, null,
          n => boardCard(n, chapter.id, boardIds, noteCtx(n))),
      )
      // 拖到笔记组的空白处 = 放到本节末尾（卡片之间的落点由卡片自己处理）
      noteBoard.addEventListener('dragover', e => {
        if (!boardDrag) return
        e.preventDefault()
        boardSetMark(noteBoard, 'drop-into')
      })
      noteBoard.addEventListener('drop', e => {
        if (!boardDrag) return
        e.preventDefault()
        const dragged = boardDrag.noteId
        const fromKey = boardDrag.fromKey
        boardDrag = null
        boardClearMark()
        boardDrop(dragged, chapter.id, null, 'after', fromKey)
      })
      return [
        noteBoard,
        matGroup('资料', m.files.length, m.files, 'file',
          h('div', { class: 'wd-mat-empty' }, `本${lvl}还没有关联资料。`,
            h('button', { class: 'wd-linkbtn', onClick: () => openLinksModal('file') }, '添加资料'))),
        matGroup('可引文献', refPool.length, refShown, 'ref', refEmpty, refHeadExtra, refMore),
        // 继承自上级节点的材料：写作时可见、只读（解除关联要去原节点）
        inherited.length
          ? matGroup('继承自上级', inherited.length, inherited, 'inh', null,
              h('span', { class: 'wd-mat-cited', title: '上级节点挂的材料，本节只读可用；解除关联要去原节点' }, '只读'),
              null,
              x => matItem(x.kind, x.it, { readOnly: true, from: x.from }))
          : null,
      ]
    }

    function renderMaterialsPane() {
      const hit = currentDraftRoot()
      const chapter = hit ? hit.node : null
      const head = h('div', { class: 'wd-mat-head' },
        h('span', { class: 'wd-mat-title', title: '与「整理」页中栏是同一个资料板：拖拽调序、✦ AI 排序、单击速读都在这里做' }, '本节资料板'),
        h('span', { class: 'grow' }),
        chapter
          ? h('button', { class: 'wd-btn wd-btn-sm', title: '批量添加笔记 / 资料，或限定可引文献（搜索框也能直接添加）', onClick: e => openMenu(e.currentTarget, [
              { label: '批量添加笔记…', icon: 'note', onClick: () => openLinksModal('note') },
              { label: '批量添加资料…', icon: 'file', onClick: () => openLinksModal('file') },
              { label: '限定可引文献…', icon: 'book', onClick: () => openRefPickerModal() },
            ]) }, ic('plus', 12), '添加')
          : null,
        h('button', { class: 'wd-iconbtn', title: '收起材料面板', onClick: () => togglePane('right') }, ic('close', 13)),
      )
      // 搜索即添加：输入即筛选；「可添加」的结果点一下就关联到本章（搜索框在分区之外，重绘材料区不会丢焦点）
      const searchInput = h('input', {
        class: 'wd-input wd-mat-search', type: 'search', value: S.transient.matQuery || '',
        placeholder: '搜索本节资料板，或从资料库添加…', 'aria-label': '搜索本节资料板或从资料库添加',
        'data-focus-key': 'mat-search',
      })
      searchInput.addEventListener('input', () => { S.transient.matQuery = searchInput.value; refreshRegion('materials') })
      searchInput.addEventListener('keydown', e => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          if (searchInput.value) { searchInput.value = ''; S.transient.matQuery = ''; refreshRegion('materials') } else searchInput.blur()
        } else if (e.key === 'Enter') {
          const first = rootEl && rootEl.querySelector('.wd-mat-addrow')
          if (first) { e.preventDefault(); first.click() }
        }
      })
      const searchRow = chapter
        ? h('div', { class: 'wd-mat-searchrow' }, h('span', { class: 'wd-mat-searchic' }, ic('search', 13)), searchInput,
            S.transient.matQuery ? h('button', { class: 'wd-linkbtn', onClick: () => { S.transient.matQuery = ''; refreshRegion('materials') } }, '清除') : null)
        : null
      const body = chapter
        ? h('div', { class: 'wd-mat-body wd-scroll', 'data-scroll-key': 'materials', 'data-region': 'materials' }, buildMaterialsBody())
        : h('div', { class: 'wd-mat-body wd-scroll', 'data-scroll-key': 'materials' }, buildMaterialsBody())
      return h('aside', { class: 'wd-materials', style: { width: paneWidthPx('right') + 'px' } }, head, searchRow, body)
    }
