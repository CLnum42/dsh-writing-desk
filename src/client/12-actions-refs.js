    /* ───────────────────────── actions: refs ───────────────────────── */

    const REF_TYPE_LABELS = {
      journalArticle: '期刊论文',
      magazineArticle: '杂志文章',
      newspaperArticle: '报纸文章',
      book: '图书',
      bookSection: '图书章节',
      conferencePaper: '会议论文',
      thesis: '学位论文',
      report: '报告',
      webpage: '网页',
      manuscript: '手稿',
      letter: '信件',
      interview: '访谈',
      presentation: '演示文稿',
      computerProgram: '软件',
      dataset: '数据集',
      document: '文档',
      standard: '标准',
      patent: '专利',
      encyclopediaArticle: '百科条目',
      dictionaryEntry: '词典条目',
      artwork: '艺术作品',
      audioRecording: '录音',
      videoRecording: '视频',
      podcast: '播客',
      blogPost: '博客文章',
      forumPost: '论坛帖子',
      preprint: '预印本',
      annotation: '批注',
      note: '笔记',
      attachment: '附件',
    }

    function refTypeLabel(itemType) {
      return REF_TYPE_LABELS[itemType] || itemType || '文献'
    }

    /** Zotero 日期原样可能是 2017 / 2017-5 / 2017-5-1 / 2017-05-01 12:00:00，统一成 2017 / 2017-05 / 2017-05-01。 */
    /** 引用左栏的 Zotero 集合树（项目同步时落盘的扁平先序节点：{ key, name, parentKey, depth }）。 */
    function refTreeNodes() {
      const p = S.data.project
      return p && Array.isArray(p.zoteroTree) ? p.zoteroTree.filter(x => x && x.key) : []
    }

    /** 某集合在项目集合树里的整棵子树键集（含自己与全部后代）。 */
    function refCollectionSubtreeKeys(key, nodes = refTreeNodes()) {
      const set = new Set([key])
      let changed = true
      while (changed) {
        changed = false
        for (const n of nodes) {
          if (n.parentKey && set.has(n.parentKey) && !set.has(n.key)) { set.add(n.key); changed = true }
        }
      }
      return set
    }

    /** 文献是否属于某个集合（含其子集合）；key 为空表示不限集合。 */
    function refInCollection(ref, key, nodes = refTreeNodes()) {
      if (!key) return true
      const keys = Array.isArray(ref && ref.collectionKeys) ? ref.collectionKeys : []
      if (!keys.length) return false
      const set = refCollectionSubtreeKeys(key, nodes)
      return keys.some(k => set.has(k))
    }

    /** 集合在树里的完整路径名（根到该集合，用 / 连接）。 */
    function refCollectionPath(key, nodes = refTreeNodes()) {
      const chain = []
      let cur = nodes.find(n => n.key === key)
      let guard = 0
      while (cur && guard++ < 30) {
        chain.unshift(cur.name || '未命名集合')
        cur = cur.parentKey ? nodes.find(n => n.key === cur.parentKey) : null
      }
      return chain.join(' / ')
    }

    function fmtRefDate(date) {
      const s = String(date || '').trim()
      if (!s) return 'n.d.'
      let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s)
      if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`
      m = /^(\d{4})[-/.](\d{1,2})$/.exec(s)
      if (m) return `${m[1]}-${m[2].padStart(2, '0')}`
      m = /^(\d{4})/.exec(s)
      if (m) return m[1]
      return s
    }

    function refYear(ref) {
      const m = /(\d{4})/.exec(String((ref && ref.date) || ''))
      return m ? Number(m[1]) : 0
    }

    function openRefModal(refKey) {
      const ref = S.data.refs.find(r => r.key === refKey)
      if (!ref) return
      const authors = (ref.creators || []).map(refCreatorDisplayLine).filter(Boolean).join('; ')
      const row = (k, v) => (v ? h('div', { class: 'row' }, h('span', { class: 'k' }, k), String(v)) : null)
      const ovFields = ref.localOverrides ? Object.keys(ref.localOverrides) : []
      let collPaths = []
      try {
        const nodes = refTreeNodes()
        collPaths = (Array.isArray(ref.collectionKeys) ? ref.collectionKeys : []).map(k => refCollectionPath(k, nodes)).filter(Boolean)
      } catch { collPaths = [] }
      const archived = projectIsArchived()
      showModal({
        title: '文献详情',
        width: 620,
        content: h('div', { class: 'wd-refdetail' },
          ref.status === 'leftProject' ? h('div', { class: 'wd-form-hint' }, '已移出项目集合；记录与引用保留，移回后下次同步自动恢复。') : null,
          ref.status === 'missing' ? h('div', { class: 'wd-form-hint', style: { color: 'var(--wd-error)' } }, 'Zotero 里已查不到；记录与引用保留，恢复条目后下次同步自动恢复。') : null,
          ovFields.length ? h('div', { class: 'wd-form-hint' }, '本地已修正：' + ovFields.map(f => REF_OVERRIDE_LABELS[f] || f).join('、') + '；引用与导出以修正值为准，清空可恢复。') : null,
          ref.attachmentChangedAt ? h('div', { class: 'wd-form-hint' }, '附件有变化，已导入批注的页码或定位可能需要核对。') : null,
          row('标题：', ref.title),
          row('作者：', authors),
          row('年份：', fmtRefDate(ref.date)),
          row('来源：', ref.publication || ref.publisher),
          row('卷期页：', [ref.volume, ref.issue, ref.pages].filter(Boolean).join(' / ')),
          row('类型：', refTypeLabel(ref.itemType)),
          row('DOI：', ref.DOI),
          row('Zotero 键：', ref.key),
          collPaths.length ? row('所属集合：', collPaths.join('；')) : null,
          row('标签：', (ref.tags || []).join('；')),
          ref.abstractNote ? h('div', { class: 'row', style: { marginTop: '8px' } }, h('span', { class: 'k' }, '摘要：'), h('div', null, ref.abstractNote)) : null,
        ),
        footer: [
          h('button', { class: 'wd-btn', onClick: () => closeModal() }, '知道了'),
          h('button', {
            class: 'wd-btn', type: 'button', disabled: archived,
            title: archived ? '项目已归档，当前为只读' : '修正这篇文献在写作台里的引用字段（不会写回 Zotero）',
            onClick: () => { closeModal(); setTimeout(() => { try { openRefOverrideModal(ref) } catch { /* ignore */ } }, 0) },
          }, ic('pen', 13), ovFields.length ? `修正引用字段（${ovFields.length}）` : '修正引用字段'),
          h('span', { class: 'grow' }),
          h('button', { class: 'wd-btn wd-btn-primary', onClick: () => openExternal('ref', ref.key) }, ic('external', 13), '在 Zotero 中打开'),
        ],
      })
    }

    const REF_OVERRIDE_LABELS = REF_OVERRIDE_FIELD_LABELS
    const REF_OVERRIDE_FIELDS = REF_OVERRIDE_FIELD_ORDER

    /** 覆盖字段的 Zotero 原值展示文本（作者 / 标签的数组换成分号一行，便于阅读）。 */
    function refOverrideHintText(field, value) {
      if (field === 'itemType') return value ? refTypeLabel(String(value)) : '（空）'
      const s = overrideDisplayValue(field, value)
      return String(s).replace(/\s*\n\s*/g, '；') || '（空）'
    }

    /** P2 本地元数据修正：逐字段修改引用信息（不写回 Zotero），留空保存 = 恢复 Zotero 原值。
     *  支持全部书目字段：作者每行一位（外文「姓, 名」）、类型下拉、标签分号分隔、摘要多行。 */
    function openRefOverrideModal(ref) {
      if (!ref) return
      const controls = new Map()
      const box = h('div', { class: 'wd-form' })
      for (const field of REF_OVERRIDE_FIELDS) {
        const ov = !!(ref.localOverrides && Object.prototype.hasOwnProperty.call(ref.localOverrides, field))
        const label = REF_OVERRIDE_LABELS[field]
        let control
        let initialValue = ''
        if (field === 'itemType') {
          control = h('select', { class: 'wd-input', 'aria-label': label })
          const cur = String(ref.itemType || '')
          control.appendChild(h('option', { value: cur }, cur ? refTypeLabel(cur) : '（未设置）'))
          for (const t of Object.keys(REF_TYPE_LABELS)) if (t !== cur) control.appendChild(h('option', { value: t }, refTypeLabel(t)))
          control.value = cur
          initialValue = cur
        } else if (field === 'creators') {
          const originalCreators = Array.isArray(ref[field]) ? ref[field] : []
          const initialCreators = parseOverrideCreators(overrideDisplayValue(field, originalCreators), originalCreators)
          control = h('textarea', { class: 'wd-input', rows: '3', 'aria-label': label, placeholder: '每行一位作者；外文写「姓, 名」，中文直接写姓名' })
          control.value = overrideDisplayValue(field, ref[field])
          initialValue = initialCreators
          const typesWrap = h('div', { class: 'wd-creator-types' })
          let typeSelects = []
          let creatorTypes = initialCreators.map(c => c.creatorType || 'author')
          const paintTypes = () => {
            typesWrap.innerHTML = ''
            typeSelects = []
            const lines = String(control.value || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean)
            lines.forEach((line, i) => {
              const cur = creatorTypes[i] || 'author'
              const sel = h('select', { class: 'wd-input', 'aria-label': `第 ${i + 1} 位作者类型` })
              const opts = REF_CREATOR_TYPE_OPTIONS.slice()
              if (!opts.some(o => o.value === cur)) opts.push({ value: cur, label: cur })
              for (const o of opts) sel.appendChild(h('option', { value: o.value }, o.label))
              sel.value = cur
              sel.addEventListener('change', () => { creatorTypes[i] = sel.value })
              typeSelects.push(sel)
              typesWrap.appendChild(h('div', { class: 'wd-creator-type-row' },
                h('span', { class: 'wd-creator-type-name' }, `${i + 1}. ${line}`), sel))
            })
          }
          control.addEventListener('input', () => {
            creatorTypes = typeSelects.map(s => s.value)
            paintTypes()
          })
          paintTypes()
          controls.set(field, {
            el: control, initial: initialCreators, extra: typesWrap,
            read: () => {
              const lines = String(control.value || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean)
              return parseOverrideCreators(lines.join('\n'), typeSelects.map(s => ({ creatorType: s.value })))
            },
          })
        } else if (field === 'abstractNote') {
          control = h('textarea', { class: 'wd-input', rows: '4', 'aria-label': label, placeholder: ov ? '留空恢复 Zotero 原值' : '与 Zotero 一致' })
          control.value = overrideDisplayValue(field, ref[field])
          initialValue = control.value
        } else if (field === 'tags') {
          control = h('input', { class: 'wd-input', type: 'text', 'aria-label': label, placeholder: '多个标签用分号分隔' })
          control.value = overrideDisplayValue(field, ref[field])
          initialValue = control.value
        } else {
          control = h('input', { class: 'wd-input', type: 'text', 'aria-label': label, placeholder: ov ? '留空恢复 Zotero 原值' : '与 Zotero 一致' })
          control.value = overrideDisplayValue(field, ref[field])
          initialValue = control.value
        }
        if (!controls.has(field)) controls.set(field, { el: control, initial: initialValue })
        const helper = field === 'creators' ? '每行一位；外文写「姓, 名」，中文写姓名。'
          : field === 'tags' ? '多个标签用分号（；）分隔。'
            : ''
        box.appendChild(h('div', { class: 'wd-form-row' },
          h('label', { title: label }, label),
          h('div', { style: { flex: '1' } },
            control,
            controls.get(field).extra || null,
            helper ? h('div', { class: 'wd-form-hint' }, helper) : null,
            ov ? h('div', { class: 'wd-form-hint' }, 'Zotero 原值：' + refOverrideHintText(field, (ref.localOverrideOriginals || {})[field]) + ' · 本地已修正，' + (field === 'itemType' ? '选回原值保存即恢复' : '留空保存即恢复')) : null,
          ),
        ))
      }
      showModal({
        title: '修正引用字段',
        width: 640,
        content: h('div', null,
          h('div', { class: 'wd-form-hint', style: { marginBottom: '8px' } }, '本地修正只影响引用、参考文献与导出，不写回 Zotero。'),
          box,
        ),
        footer: [
          h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, '取消'),
          h('button', { class: 'wd-btn wd-btn-primary', type: 'button', onClick: async () => {
            const pid = S.data.project && S.data.project.id
            if (!pid) return
            let n = 0
            try {
              for (const field of REF_OVERRIDE_FIELDS) {
                const c = controls.get(field)
                const val = c.read ? c.read() : String(c.el.value == null ? '' : c.el.value).trim()
                const same = Array.isArray(val)
                  ? JSON.stringify(val) === JSON.stringify(c.initial)
                  : val === String(c.initial == null ? '' : c.initial).trim()
                if (same) continue
                const value = Array.isArray(val) ? (val.length ? val : null) : (val === '' ? null : val)
                await api(`/projects/${pid}/refs/${encodeURIComponent(ref.key)}/override`, { method: 'PATCH', body: { field, value } })
                n++
              }
            } catch (e) { toast('保存修正失败：' + e.message, 'err'); return }
            if (!n) { toast('没有改动'); return }
            try {
              const r = await api(`/projects/${pid}/refs`)
              S.data.refs = r.refs || S.data.refs
              refreshChapterView()
              refreshRegion('lib')
            } catch { /* ignore */ }
            closeModal()
            toast(`已保存 ${n} 项本地修正（不写回 Zotero）`)
          } }, '保存修正'),
        ],
      })
    }

    /** Insert [[cite:KEY]] at the draft caret (falls back to the end of the chapter). */
    function insertCitation(key) {
      const hit = findChapter(S.data.outline, S.ui.selectedChapterId)
      if (!hit) { toast('请先选择一个章节', 'warn'); return }
      const chapter = hit.node
      const marker = `[[cite:${key}]]`
      let addedToPool = false
      if (Array.isArray(chapter.refKeys) && chapter.refKeys.length && !expandCitationKeys(chapter.refKeys).includes(key)) {
        chapter.refKeys = [...chapter.refKeys, key]
        addedToPool = true
      }
      const handle = richHandleForMaterial(chapter)
      if (handle && insertRichEditorMarker(handle, 'citation', { key })) {
        scheduleSave()
        try { refreshRichCitationsInDom() } catch { /* ignore */ }
        try { handle.focus() } catch { /* ignore */ }
      } else {
        insertDraftText(chapter, marker)
      }
      toast(addedToPool ? '已插入引用，并加入本章可引文献' : '已插入引用')
    }

    const REF_FIELD_LABELS = {
      title: '题名', itemType: '类型', creators: '作者', date: '年份', publication: '出版信息', publicationTitle: '期刊',
      publisher: '出版社', place: '出版地', volume: '卷', issue: '期', pages: '页码', DOI: 'DOI', url: '链接',
      abstractNote: '摘要', tags: '标签', citationKey: '引用键', shortTitle: '短题名', language: '语言',
    }

    function formatRefDiffValue(field, value) {
      if (value == null || value === '') return '（空）'
      if (field === 'itemType') return refTypeLabel(String(value)) || String(value)
      if (Array.isArray(value)) {
        const parts = value.map(v => {
          if (v == null) return ''
          if (typeof v === 'string') return v
          if (typeof v === 'object') return v.name || [v.lastName, v.firstName].filter(Boolean).join(', ') || v.firstName || ''
          return String(v)
        }).filter(Boolean)
        return parts.length ? parts.join('、') : '（空）'
      }
      const text = String(value).replace(/\s+/g, ' ').trim()
      if (!text) return '（空）'
      return text.length > 80 ? text.slice(0, 80) + '…' : text
    }

    function refSyncChangeTotal(c) {
      if (!c) return 0
      return ['added', 'updated', 'moved', 'leftProject', 'missing', 'restored', 'attachments'].reduce((n, k) => n + ((c[k] || []).length), 0)
    }

    /** 文献同步结果弹窗：字段级元信息 diff、移出集合 / 已不在 Zotero / 恢复 / 新增（方案 P0 口径）。 */
    function openRefSyncResultModal(r) {
      const c = r.changes || {}
      const stat = (n, text, cls) => n ? h('span', { class: 'wd-sync-stat' + (cls ? ' ' + cls : '') }, h('b', null, String(n)), ' ', text) : null
      const titleRow = it => h('div', { class: 'wd-sync-inline' }, h('span', { class: 'wd-sync-title' }, it.title || it.key))
      const sec = (title, items, render) => (items && items.length)
        ? h('div', { class: 'wd-sync-sec' },
          h('div', { class: 'wd-sync-sec-title' }, `${title}（${items.length}）`),
          ...items.slice(0, 30).map(render),
          items.length > 30 ? h('div', { class: 'wd-faint' }, `…共 ${items.length} 条，仅列出前 30 条`) : null)
        : null
      const body = h('div', { class: 'wd-sync' },
        h('div', { class: 'wd-sync-stats' },
          stat((c.added || []).length, '条新增', 'accent'),
          stat((c.updated || []).length, '条元信息有更新', 'accent'),
          stat((c.moved || []).length, '条集合归属变化'),
          stat((c.leftProject || []).length, '条已移出项目集合', 'warn'),
          stat((c.missing || []).length, '条已不在 Zotero', 'err'),
          stat((c.restored || []).length, '条恢复'),
          stat((c.attachments || []).length, '条附件有变化', 'warn'),
          stat(c.unchanged || 0, '条一致'),
        ),
        h('div', { class: 'wd-form-hint' }, '书目元数据以 Zotero 为准，已自动跟随；引用与导出按最新文献渲染。'),
        sec('元信息更新', c.updated, it => {
          const diffs = it.fieldDiffs || null
          const fields = it.fields || []
          const diffLines = diffs ? fields.filter(f => diffs[f]).map(f => `${REF_FIELD_LABELS[f] || f}：${formatRefDiffValue(f, diffs[f].from)} → ${formatRefDiffValue(f, diffs[f].to)}`) : []
          return h('div', null,
            h('div', { class: 'wd-sync-inline' },
              h('span', { class: 'wd-sync-title' }, it.title || it.key), ' · ',
              h('span', { class: 'wd-faint' }, diffLines.length ? `${fields.length} 个字段有变化` : fields.map(f => REF_FIELD_LABELS[f] || f).join('、'))),
            diffLines.length ? h('div', { class: 'wd-form-hint' }, diffLines.join('；')) : null)
        }),
        sec('新增', c.added, titleRow),
        sec('集合归属变化', c.moved, it => h('div', { class: 'wd-sync-inline' },
          h('span', { class: 'wd-sync-title' }, it.title || it.key), ' · ',
          h('span', { class: 'wd-faint' }, `${(it.from || []).length} 个集合 → ${(it.to || []).length} 个集合`))),
        sec('附件变化', c.attachments, it => {
          const d = it.details || {}
          const bits = []
          for (const a of d.removed || []) bits.push(`移除：${a.filename || a.title || a.key}`)
          for (const a of d.added || []) bits.push(`新增：${a.filename || a.title || a.key}`)
          for (const a of d.modified || []) {
            const size = a.before && a.after && a.before.size && a.after.size && a.before.size !== a.after.size
              ? `（${a.before.size} → ${a.after.size} 字节）` : ''
            bits.push(`变更：${a.filename || a.title || a.key}${size}`)
          }
          return h('div', null,
            h('div', { class: 'wd-sync-inline' },
              h('span', { class: 'wd-sync-title' }, it.title || it.key), ' · ',
              h('span', { class: 'wd-faint' }, ({ replaced: 'PDF 附件已更换', removed: '有附件被移除', modified: '附件有变化', added: '新增了附件' })[it.kind] || '附件有变化')),
            bits.length ? h('div', { class: 'wd-form-hint' }, bits.join('；')) : null,
          )
        }),
        (c.attachments || []).length ? h('div', { class: 'wd-form-hint' }, '附件更换可能让旧批注定位失效；已导入批注请在笔记同步面板核验。') : null,
        (c.leftProject || []).length ? h('div', { class: 'wd-sync-sec' },
          h('div', { class: 'wd-sync-sec-title' }, `已移出项目集合（${c.leftProject.length}）`),
          h('div', { class: 'wd-form-hint' }, '仍在 Zotero 文献库，只是移出了本项目集合；引用不受影响，移回后同步恢复。'),
          ...c.leftProject.slice(0, 30).map(titleRow)) : null,
        (c.missing || []).length ? h('div', { class: 'wd-sync-sec' },
          h('div', { class: 'wd-sync-sec-title' }, `已不在 Zotero（${c.missing.length}）`),
          h('div', { class: 'wd-form-hint' }, 'Zotero 里已查不到；记录与引用保留，恢复条目后同步恢复。'),
          ...c.missing.slice(0, 30).map(titleRow)) : null,
        sec('恢复在项目集合中', c.restored, titleRow),
        (c.unverified || []).length ? h('div', { class: 'wd-sync-sec' },
          h('div', { class: 'wd-sync-sec-title' }, `这次没能核验（${c.unverified.length}）`),
          h('div', { class: 'wd-form-hint' }, 'Zotero 暂未返回状态，按「已移出项目集合」处理，下次同步再核验。'),
          ...c.unverified.slice(0, 30).map(titleRow)) : null,
      )
      showModal({ title: '文献同步结果', width: 680, content: body, footer: [h('button', { class: 'wd-btn wd-btn-primary', onClick: () => closeModal() }, '知道了')] })
    }

    async function syncRefsFromZotero() {
      if (!S.data.project || S.transient._syncingRefs) return
      // 未绑定 Zotero 集合的本地项目：直接拦截，不写 lastSyncAt、不提示“已同步 0 条”的假成功
      if (!(S.data.project.zotero && S.data.project.zotero.collectionKey)) {
        toast('本项目未绑定 Zotero 集合，无法同步文献；请在新建项目时选择要绑定的 Zotero 集合', 'warn')
        return
      }
      S.transient._syncingRefs = true
      const pid = S.data.project.id
      toast('正在同步 Zotero 文献…')
      try {
        const r = await api(`/projects/${pid}/sync`, { method: 'POST', body: {} })
        // 远程同步可能要几十秒：返回时已经换了项目 / 回到首页，就不能把旧项目的文献写进当前项目（或对 null 赋值报「同步失败」）
        if (!S.data.project || S.data.project.id !== pid) return
        S.data.refs = r.refs || []
        S.data.project.lastSyncAt = r.lastSyncAt
        if (Array.isArray(r.zoteroTree)) S.data.project.zoteroTree = r.zoteroTree
        if (S.ui.refCollectionKey && !S.data.project.zoteroTree.some(n => n.key === S.ui.refCollectionKey)) S.ui.refCollectionKey = ''
        refreshChapterView()
        if (refSyncChangeTotal(r.changes)) openRefSyncResultModal(r)
        else toast(`已同步 ${r.count} 条文献${r.incremental ? '（增量检查：无改动）' : (r.changes ? '，没有变化' : '')}`)
      } catch (e) { if (S.data.project && S.data.project.id === pid) toast('同步失败：' + e.message, 'err') } finally { S.transient._syncingRefs = false }
    }
