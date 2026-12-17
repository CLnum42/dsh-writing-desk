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
