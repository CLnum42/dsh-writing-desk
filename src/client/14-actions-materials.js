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

    /** 批注摘录文本（拖入大纲 / 正文时插入的引文正文）。 */
    function annotationQuoteText(n) {
      if (!n) return ''
      const raw = noteText(n)
      let plain = ''
      try { plain = typeof noteReadableText === 'function' ? noteReadableText(raw) : notePlainText(raw) } catch { plain = notePlainText(raw) }
      return String(plain || '').replace(/^>\s?/gm, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
    }

    /** 批注对应的文献引用：key = Zotero 条目 key（文献未收录时为空串），locator = 页码；preview 为展示用引文串。 */
    function annotationCitationFor(n) {
      const src = (n && n.source) || {}
      const rawKey = String(src.itemKey || '').trim()
      const page = Number(src.page)
      const locator = Number.isFinite(page) && page > 0 ? String(page) : ''
      const refs = (S.data.refs || []).filter(r => r && r.key)
      const hasRef = !!(rawKey && refs.some(r => r.key === rawKey && r.status !== 'missing'))
      let preview = ''
      if (hasRef && typeof formatCitationPreview === 'function') {
        try {
          const styleKey = S.data.project && S.data.project.citationStyle === 'apa' ? 'apa' : 'gb7714'
          const opts = { styleKey, refs, numbers: (typeof buildCitationNumberMap === 'function' ? buildCitationNumberMap(S.data.outline || []) : new Map()) }
          preview = formatCitationPreview(rawKey, { ...opts, locator })
          // 右栏预览不显示待编号的 [?]：GB/T 项目里还没被正文引用过的文献改用作者—年份预览
          if (preview.includes('[?]')) preview = formatCitationPreview(rawKey, { ...opts, styleKey: 'apa', locator })
        } catch { preview = '' }
      }
      return { key: hasRef ? rawKey : '', locator, preview, hasRef }
    }

    /** 会话纯文本（拖入大纲时插入）：只取用户与助手消息，按「我：… / 助手：…」分段。 */
    function chatSessionInsertText(session) {
      const msgs = session && Array.isArray(session.messages) ? session.messages : []
      const out = []
      for (const m of msgs) {
        if (!m) continue
        const role = m.role === 'user' ? '我' : m.role === 'assistant' ? '助手' : ''
        if (!role) continue
        const raw = String(m.content == null ? '' : m.content).trim()
        if (!raw) continue
        let text = raw
        try { if (typeof noteReadableText === 'function') text = noteReadableText(raw) || raw } catch { /* ignore */ }
        if (text) out.push(`${role}：${text}`)
      }
      return out.join('\n\n').replace(/\n{3,}/g, '\n\n').trim()
    }

    /** 拖进正文 / 行内「插入」时写入正文的文本：文献插引用标记，笔记 / 批注 / 对话 / 资料插纯文字。 */
    function materialInsertText(kind, it) {
      if (kind === 'ref') return `[[cite:${it.key}]]`
      if (kind === 'note') {
        const raw = noteText(it)
        let plain = ''
        try { plain = noteReadableText(raw) } catch { plain = notePlainText(raw) }
        return String(plain || '').replace(/^>\s?/gm, '').replace(/\n{3,}/g, '\n\n').trim()
      }
      if (kind === 'annotation') {
        const quote = annotationQuoteText(it)
        const cite = annotationCitationFor(it)
        return String(cite.preview ? `${quote} ${cite.preview}` : quote).trim()
      }
      if (kind === 'chat') return chatSessionInsertText(it)
      return String(it.name || '').trim()
    }

    /** Drag a material into the draft: refs insert a citation, notes insert the full plain text, files insert the file name.
     * opts.effectAllowed：③ 右栏规划里的笔记链接既要能拖进正文（copy），又要在规划内调序（move），传 'copyMove'。 */
    function startMaterialDrag(e, kind, it, opts = {}) {
      if (!e.dataTransfer) return
      const text = materialInsertText(kind, it)
      e.dataTransfer.effectAllowed = (opts && opts.effectAllowed) || 'copy'
      e.dataTransfer.setData('text/plain', text)
      const id = kind === 'ref' ? it.key : it.id
      try { e.dataTransfer.setData('application/x-wd-material', JSON.stringify({ kind, id })) } catch { /* ignore */ }
      try {
        S.transient.dragMaterial = { kind, id }
        if (e.currentTarget && e.currentTarget.addEventListener) {
          e.currentTarget.addEventListener('dragend', () => {
            S.transient.dragMaterial = null
            if (typeof hideMaterialDropCaret === 'function') hideMaterialDropCaret()
          }, { once: true })
        }
      } catch { /* ignore */ }
    }

    /** 行内「插入」：在正文光标处插入引用节点 / 纯文字（光标不在正文时追加到本章末尾）。 */
    function insertMaterial(kind, it) {
      const hit = findChapter(S.data.outline, S.ui.selectedChapterId)
      if (!hit) { toast('请先选择一个章节', 'warn'); return }
      if (kind === 'ref') { insertCitation(it.key); return }
      // 批次 11：Zotero 笔记整条插入走异步助手（截图占位按需固化替换为 figure 图片块）
      if (kind === 'note' && isZoteroSourcedNote(it) && typeof insertNoteFullIntoChapter === 'function') {
        insertNoteFullIntoChapter(it, { chapter: hit.node })
        return
      }
      const chapter = hit.node
      const text = materialInsertText(kind, it)
      if (!text) { toast(kind === 'note' ? '这条笔记没有可插入的文字' : '这条资料没有可插入的文件名', 'warn'); return }
      const handle = typeof richHandleForMaterial === 'function' ? richHandleForMaterial(chapter) : null
      if (handle && typeof insertRichEditorPlainText === 'function' && insertRichEditorPlainText(handle, text)) {
        scheduleSave()
        try { handle.focus() } catch { /* ignore */ }
        toast(kind === 'note' ? `已插入笔记全文（${text.length} 字）· ⌘Z 可撤销` : '已插入资料名称')
        return
      }
      insertDraftText(chapter, text)
      toast(kind === 'note' ? `已插入笔记全文（${text.length} 字）· ⌘Z 可撤销` : '已插入资料名称')
    }

    /** 搜索即添加：把素材页里的笔记 / 资料（或已限定范围内的文献）挂到本章，不经过弹窗。 */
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

    function openLinksModal(kind, nodeId, opts = {}) {
      const hit = findChapter(S.data.outline, nodeId || S.ui.selectedChapterId)
      if (!hit) return
      const chapter = hit.node
      const isNote = kind === 'note'
      const planMode = !!(opts && opts.planMode && isNote)
      const key = isNote ? 'noteIds' : 'fileIds'
      const selected = new Set(chapter[key] || [])
      const items = isNote ? S.data.notes : S.data.files
      const expanded = new Set()
      let closed = false

      const titleOf = it => (isNote ? noteCardLead(it, 70) : it.name) || ''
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
          listEl.appendChild(items.length
            ? emptyState({ compact: true, icon: 'search', title: '没有匹配的项目。' })
            : emptyState({ compact: true, icon: isNote ? 'note' : 'book', title: isNote ? '还没有笔记。可在「笔记」视图中新建或从 Zotero 导入。' : '还没有资料。可在素材页的「资料」页签点「导入文件」或「＋ 导入」。' }))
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
              ? (noteCardPreview(it, 140) || noteSourceLabel(it) || '')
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
      const targetName = chapter.title ? `「${chapter.title}」` : '本章'
      showModal({
        title: isNote ? `关联笔记到${targetName}` : `关联资料到${targetName}`,
        width: 680,
        content: h('div', null,
          h('div', { class: 'wd-form-hint', style: { marginBottom: '8px' } }, planMode
            ? '勾选的笔记会作为笔记链接插入大纲规划稿的当前光标位置，也可以继续从右栏拖入；取消勾选会移除对应的笔记链接（笔记本身保留）。'
            : '关联只影响这一节，不会修改笔记/资料的原始内容；在章节右栏的「规划」里也能继续调整笔记链接。'),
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
            const prev = new Set(chapter[key] || [])
            const next = [...selected]
            chapter[key] = next
            scheduleSave()
            closeModal(true)
            if (planMode && typeof opts.onApplied === 'function') {
              opts.onApplied({
                added: next.filter(id => !prev.has(id)),
                removed: [...prev].filter(id => !selected.has(id)),
                selected: next,
              })
            } else refreshChapterView()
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
          listEl.appendChild(S.data.refs.length ? emptyState({ compact: true, icon: 'search', title: '没有匹配的文献' }) : emptyState({ compact: true, icon: 'book', title: '项目文献池为空。可在「笔记」视图的「引用」里点击「同步」。' }))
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

    /** 素材页批量操作：把选中的笔记 / 资料关联到章节（可多选章节，只增不删）。 */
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

    /** 解析批量标签输入：中英文逗号分隔，去掉开头的 # 和重复项。 */
    function parseNoteTagInput(raw) {
      const seen = new Set()
      const out = []
      for (const part of String(raw || '').split(/[,，]/)) {
        const t = part.trim().replace(/^#+/, '').trim()
        if (!t || seen.has(t)) continue
        seen.add(t)
        out.push(t)
      }
      return out
    }

    /** 批量「标为已整理 / 移回收件箱」：逐条 PUT processedAt，成功后清空勾选并整体重绘笔记区。 */
    async function batchSetNotesProcessed(notes, processed) {
      if (!S.data.project || !notes.length) return
      if (typeof flushLibDetailNote === 'function') {
        const ok = await flushLibDetailNote()
        if (!ok) { toast('当前笔记保存失败，请先处理后再标记', 'err'); return }
      }
      let ok = 0
      let failed = 0
      let lastError = ''
      for (const n of notes) {
        try {
          await setNoteProcessed(n.id, processed)
          ok++
        } catch (err) { failed++; lastError = err && err.message ? err.message : String(err) }
      }
      S.transient.noteSel.clear()
      refreshChapterView()
      if (typeof refreshRegion === 'function') refreshRegion('lib')
      if (failed) toast(`已更新 ${ok} 条，${failed} 条失败（${lastError}）`, 'warn')
      else toast(processed ? `已标为已整理 ${ok} 条` : `已移回收件箱 ${ok} 条`)
    }

    /** 批量「打标签」：只改所选笔记的 tags（逐条 PUT /notes/:id），不改标题和正文。 */
    function batchEditNoteTags() {
      if (!S.data.project) return
      const ids = [...S.transient.noteSel]
      if (!ids.length) return
      const notes = ids.map(id => S.data.notes.find(n => n.id === id)).filter(Boolean)
      if (!notes.length) return
      const tagCounts = new Map()
      for (const n of S.data.notes || []) {
        for (const t of new Set(Array.isArray(n.tags) ? n.tags.filter(Boolean) : [])) tagCounts.set(t, (tagCounts.get(t) || 0) + 1)
      }
      const allTags = [...tagCounts].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]), 'zh')).map(x => x[0])
      const input = h('input', { class: 'wd-input', type: 'text', placeholder: '输入标签，用逗号分隔（如：研究方法, 理论框架）', 'data-focus-key': 'batch-note-tags' })
      const replaceCb = h('input', { type: 'checkbox' })
      const suggestions = h('div', { class: 'wd-tag-suggest' })
      for (const t of allTags.slice(0, 40)) {
        suggestions.appendChild(h('button', {
          class: 'wd-tag-chip',
          type: 'button',
          title: `加入标签 #${t}`,
          onClick: () => {
            const cur = parseNoteTagInput(input.value)
            if (!cur.includes(t)) cur.push(t)
            input.value = cur.join(', ')
            input.focus()
          },
        }, '#' + t))
      }
      showModal({
        title: `给 ${ids.length} 条笔记打标签`,
        width: 540,
        content: h('div', { class: 'wd-form-col' },
          h('div', { class: 'wd-form-row' },
            h('div', { class: 'wd-form-label' }, '标签'),
            input,
          ),
          h('label', { class: 'wd-picker-check', style: { marginBottom: '8px' } }, replaceCb, '替换这些笔记原有的标签（不勾选 = 只追加）'),
          allTags.length ? h('div', { class: 'wd-form-row' },
            h('div', { class: 'wd-form-label' }, '项目里已有的标签（点击加入）'),
            suggestions,
          ) : null,
          h('div', { class: 'wd-form-hint' }, '只改所选笔记的标签，不改标题和正文。勾选「替换」并留空可清空这些笔记的标签。'),
        ),
        footer: [
          h('button', { class: 'wd-btn', onClick: () => closeModal() }, '取消'),
          h('button', {
            class: 'wd-btn wd-btn-primary',
            onClick: async e => {
              const add = parseNoteTagInput(input.value)
              const replace = !!replaceCb.checked
              if (!add.length && !replace) { toast('请输入要添加的标签（或勾选「替换」来清空标签）', 'warn'); return }
              const btn = e.currentTarget
              if (btn && btn.disabled) return
              if (btn) btn.disabled = true
              try {
                if (typeof flushLibDetailNote === 'function') {
                  const ok = await flushLibDetailNote()
                  if (!ok) { toast('当前笔记保存失败，请先处理后再打标签', 'err'); return }
                }
                let done = 0
                let changed = 0
                let failed = 0
                let lastError = ''
                for (const n of notes) {
                  const cur = Array.isArray(n.tags) ? n.tags.filter(Boolean) : []
                  let next
                  if (replace) next = [...add]
                  else {
                    const set = new Set(cur)
                    for (const t of add) set.add(t)
                    next = [...set]
                  }
                  const same = next.length === cur.length && next.every(t => cur.includes(t))
                  if (same) { done++; continue }
                  try {
                    const r = await api(`/projects/${S.data.project.id}/notes/${n.id}`, { method: 'PUT', body: { tags: next } })
                    const updated = r && r.note ? r.note : null
                    if (updated) {
                      const idx = S.data.notes.findIndex(x => x.id === n.id)
                      if (idx >= 0) S.data.notes[idx] = updated
                      S.cache.noteFull[n.id] = updated
                      if (typeof syncLibDetailNoteTags === 'function') syncLibDetailNoteTags(n.id, updated.tags || next)
                    } else {
                      n.tags = next
                      const full = S.cache.noteFull[n.id]
                      if (full && typeof full === 'object') full.tags = next
                      if (typeof syncLibDetailNoteTags === 'function') syncLibDetailNoteTags(n.id, next)
                    }
                    changed++
                    done++
                  } catch (err) { failed++; lastError = err && err.message ? err.message : String(err) }
                }
                S.transient.noteSel.clear()
                closeModal(true)
                refreshChapterView()
                if (failed) toast(`已更新 ${done} 条，${failed} 条失败（${lastError}）`, 'warn')
                else toast(`已为 ${done} 条笔记${replace ? '更新' : '添加'}标签${add.length ? '：' + add.map(t => '#' + t).join(' ') : '（已清空）'}`)
              } catch (err) {
                toast('打标签失败：' + (err && err.message ? err.message : String(err)), 'err')
              } finally {
                if (btn) btn.disabled = false
              }
            },
          }, '确定'),
        ],
      })
      setTimeout(() => input.focus(), 30)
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

    /** 素材页批量删除：逐条走现有删除接口（服务端会把章节里的关联一并解除）。 */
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

    /** 这条笔记来自可重新导入的来源（Zotero 批注 / 笔记，或资料文件的某个段落）——移出项目后可在「导入」面板重新导入。 */
    function noteHasSourcePool(n) {
      const k = n && n.source && n.source.kind
      return k === 'zotero-annotation' || k === 'zotero-note' || k === 'file-block'
    }

    /**
     * 批量「退回未导入」：把来自 Zotero / 本机文件的笔记移出项目，以后可在「导入」面板重新挑选导入。
     * 本地手写笔记没有可退回的来源，跳过并说明。章节里的关联一并解除（与删除同一条接口，服务端仍留 .trash 备份）。
     */
    async function batchReturnToPool() {
      if (!S.data.project) return
      const ids = [...S.transient.noteSel]
      if (!ids.length) return
      const notes = ids.map(id => S.data.notes.find(n => n.id === id)).filter(Boolean)
      const pool = notes.filter(noteHasSourcePool)
      const skip = notes.length - pool.length
      if (!pool.length) { toast('选中的都是本地手写笔记，没有可退回的来源', 'warn'); return }
      const ok = await confirmDialog({
        title: '退回未导入',
        message: `把选中的 ${pool.length} 条笔记退回未导入？\n\n它们会从项目笔记里移出（章节里的关联一并解除）；Zotero 批注 / 笔记或文件段落以后可在「导入」面板重新导入。${skip ? `\n另有 ${skip} 条本地手写笔记没有可退回的来源，会跳过不动。` : ''}`,
        confirmText: `退回 ${pool.length} 条`,
      })
      if (!ok) return
      const r = await removeNotesByIds(pool.map(n => n.id))
      if (r.failed && !r.done) { toast(`退回失败：${r.lastError}`, 'err'); return }
      if (r.failed) toast(`已退回 ${r.done} 条，${r.failed} 条失败（${r.lastError}）`, 'warn')
      else toast(`已把 ${r.done} 条笔记退回未导入${skip ? `（跳过 ${skip} 条本地笔记）` : ''}，以后可在「导入」面板重新导入`)
    }

    /* ── P1d：同页高亮合并 ── */

    /**
     * 同页合并键：同一篇文献（itemKey）+ 同一附件 + 同一页的 Zotero 高亮批注；其余笔记返回 ''（不参与合并）。
     * 与服务端 note-merge.js 的 mergeKeyOf 保持一致。
     */
    function noteMergeKeyOf(n) {
      if (!n || n.kind !== 'zotero-annotation') return ''
      const src = n.source || {}
      if (src.kind !== 'zotero-annotation' || !src.itemKey) return ''
      const page = src.page
      if (page === null || page === undefined || page === '') return ''
      return `${src.itemKey}::${src.attachmentKey || ''}::${page}`
    }

    /** 从一组笔记里挑出可合并的同页分组（每组 ≥2 条，按首次出现顺序）。 */
    function mergeGroupsForNotes(notes) {
      const groups = new Map()
      for (const n of notes || []) {
        const key = noteMergeKeyOf(n)
        if (!key) continue
        if (!groups.has(key)) groups.set(key, [])
        groups.get(key).push(n)
      }
      return [...groups.values()].filter(g => g.length >= 2)
    }

    /** 当前选中的笔记里可合并的同页分组（批操作条用）。 */
    function mergeGroupsForSelection() {
      if (!S.data.notes || !S.transient.noteSel || !S.transient.noteSel.size) return []
      const sel = S.transient.noteSel
      return mergeGroupsForNotes(S.data.notes.filter(n => sel.has(n.id)))
    }

    /**
     * 批量「合并同页」：把选中笔记里每一组「同一页 ≥2 条 Zotero 高亮批注」各合并成一条（保留最早的那条）。
     * 其余笔记不动；确认框里逐组列出。合并后章节材料 / 计划条目引用由服务端改指保留的笔记。
     */
    async function batchMergeSamePage() {
      if (!S.data.project) return
      const ids = [...S.transient.noteSel]
      if (!ids.length) return
      const groups = mergeGroupsForNotes(ids.map(id => S.data.notes.find(n => n.id === id)).filter(Boolean))
      if (!groups.length) { toast('选中的笔记里没有同一页的 2 条以上 Zotero 高亮批注', 'warn'); return }
      const lines = groups.map(g => {
        const src = g[0].source || {}
        const page = src.page !== null && src.page !== undefined && src.page !== '' ? ` p.${src.page}` : ''
        return `· ${materialGroupLabel('note', g[0])}${page}：${g.length} 条 → 1 条`
      })
      const ok = await confirmDialog({
        title: '合并同页批注',
        message: `把同一页的批注合并成一条笔记？\n\n${lines.join('\n')}\n\n合并后：正文按顺序拼接，标签取并集；保留最早的那条笔记（章节材料、计划条目里的关联会自动跟过去），被合并的原笔记进回收站备份。合并后的笔记在「同步 Zotero 改动」里只对照、不会被自动覆盖。`,
        confirmText: `合并 ${groups.length} 组`,
      })
      if (!ok) return
      if (!(await flushSave())) { toast('当前大纲尚未保存成功，请先处理保存问题', 'err'); return }
      try {
        const r = await api(`/projects/${S.data.project.id}/notes/merge`, { method: 'POST', body: { noteIds: ids } })
        const merged = (r && Array.isArray(r.merged)) ? r.merged : []
        const removed = new Set()
        const keepIds = new Set()
        for (const m of merged) {
          keepIds.add(m.keepId)
          for (const id of m.removedIds || []) removed.add(id)
        }
        if (r && r.project) S.data.project = r.project
        if (r && Array.isArray(r.chapters)) { S.data.outline = r.chapters; markOutlineSynced() }
        if (r && typeof r.revision === 'number') S.data.outlineRevision = r.revision
        // 刷新笔记清单（合并后的笔记字段与顺序以服务端为准）
        try {
          const sum = await api(`/projects/${S.data.project.id}/notes?summary=1`)
          if (sum && Array.isArray(sum.notes)) S.data.notes = sum.notes
        } catch { /* 拉清单失败时保留旧清单，下次刷新会补齐 */ }
        for (const id of [...removed, ...keepIds]) delete S.cache.noteFull[id]
        S.transient.noteSel.clear()
        if (S.transient.matPreview && (removed.has(S.transient.matPreview.id) || keepIds.has(S.transient.matPreview.id))) S.transient.matPreview = null
        const d = S.ui.libDetail
        if (d && d.kind === 'note' && (removed.has(d.id) || keepIds.has(d.id))) {
          const m = merged.find(x => x.keepId === d.id || (x.removedIds || []).includes(d.id))
          S.ui.libDetail = m ? { kind: 'note', id: m.keepId } : null
          if (typeof resetLibDetail === 'function') resetLibDetail()
        }
        refreshChapterView()
        const fromCount = merged.reduce((s, m) => s + (m.count || 0), 0)
        toast(`已合并 ${merged.length} 组同页批注（${fromCount} 条 → ${merged.length} 条），原笔记已备份到回收站`)
      } catch (e) {
        toast('合并失败：' + (e && e.message ? e.message : String(e)), 'err')
      }
    }
