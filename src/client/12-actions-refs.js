    /* ───────────────────────── actions: refs ───────────────────────── */

    function openRefModal(refKey) {
      const ref = S.refs.find(r => r.key === refKey)
      if (!ref) return
      const authors = (ref.creators || []).map(c => (c.lastName && c.firstName ? `${c.lastName} ${c.firstName}` : c.lastName || c.name || c.firstName || '')).filter(Boolean).join('; ')
      const row = (k, v) => (v ? h('div', { class: 'row' }, h('span', { class: 'k' }, k), String(v)) : null)
      showModal({
        title: '文献详情',
        width: 620,
        content: h('div', { class: 'wd-refdetail' },
          row('标题：', ref.title),
          row('作者：', authors),
          row('年份：', ref.date),
          row('来源：', ref.publication || ref.publisher),
          row('卷期页：', [ref.volume, ref.issue, ref.pages].filter(Boolean).join(' / ')),
          row('类型：', ref.itemType),
          row('DOI：', ref.DOI),
          row('Zotero 键：', ref.key),
          row('标签：', (ref.tags || []).join('；')),
          ref.abstractNote ? h('div', { class: 'row', style: { marginTop: '8px' } }, h('span', { class: 'k' }, '摘要：'), h('div', null, ref.abstractNote)) : null,
        ),
        footer: [
          h('button', { class: 'wd-btn', onClick: () => closeModal() }, '关闭'),
          h('button', { class: 'wd-btn wd-btn-primary', onClick: () => openExternal('ref', ref.key) }, ic('external', 13), '在 Zotero 中打开'),
        ],
      })
    }

    /** Insert [[cite:KEY]] at the draft caret (falls back to the end of the chapter). */
    function insertCitation(key) {
      const hit = findChapter(S.outline, S.selectedChapterId)
      if (!hit) { toast('请先选择一个章节', 'warn'); return }
      const chapter = hit.node
      const ta = document.querySelector('.wd-draft')
      const cur = String(chapter.draft || '')
      const focused = ta && document.activeElement === ta
      const pos = focused ? ta.selectionStart : (S.caret && S.caret.chapterId === chapter.id ? S.caret.start : cur.length)
      const marker = `[[cite:${key}]]`
      chapter.draft = cur.slice(0, pos) + marker + cur.slice(pos)
      let addedToPool = false
      if (Array.isArray(chapter.refKeys) && chapter.refKeys.length && !chapter.refKeys.includes(key)) {
        chapter.refKeys = [...chapter.refKeys, key]
        addedToPool = true
      }
      scheduleSave()
      render()
      const ta2 = document.querySelector('.wd-draft')
      const caret = pos + marker.length
      if (ta2) {
        ta2.focus()
        ta2.setSelectionRange(caret, caret)
        S.caret = { chapterId: chapter.id, start: caret, end: caret }
      }
      toast(addedToPool ? '已插入引用，并加入本章可引文献' : '已插入引用')
    }

    async function syncRefsFromZotero() {
      if (!S.project || S._syncingRefs) return
      S._syncingRefs = true
      toast('正在同步 Zotero 文献…')
      try {
        const r = await api(`/projects/${S.project.id}/sync`, { method: 'POST', body: {} })
        S.refs = r.refs || []
        S.project.lastSyncAt = r.lastSyncAt
        render()
        toast(`已同步 ${r.count} 条文献`)
      } catch (e) { toast('同步失败：' + e.message, 'err') } finally { S._syncingRefs = false }
    }
