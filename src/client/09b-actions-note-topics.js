    /* ───────────────────────── actions: 主题（这条笔记写到哪去） ───────────────────────── */

    /*
     * 主题是笔记之上的扁平标签层：project.topics = [{ id, name }]，note.topics = [topicId]。
     * 它只回答「这条笔记写到哪去」，层级留给大纲；颜色是另一套独立信号（纯色块，不带语义）。
     * 采纳与打标签是同一个动作：挑选面板底部选主题、资料库批量打主题，走的都是这里的接口。
     */

    /** 一键铺一套骨架主题；用户可以随手改名、删除。 */
    const TOPIC_SEED = ['研究对象', '研究方法', '理论视角', '文献综述', '案例与数据', '局限与展望']

    /** Zotero 默认高亮色 → 色名。颜色没有固定含义，只用来区分色块。 */
    const NOTE_COLOR_NAMES = {
      '#ffd400': '黄', '#ff6666': '红', '#5fb236': '绿', '#2ea8e5': '蓝',
      '#a28ae5': '紫', '#e56eee': '粉', '#f19837': '橙', '#aaaaaa': '灰',
    }

    function noteColorOf(note) {
      const c = note && note.source && note.source.color
      return typeof c === 'string' ? c.trim().toLowerCase() : ''
    }

    function colorLabel(hex) {
      const key = String(hex || '').trim().toLowerCase()
      if (!key) return '无颜色'
      return NOTE_COLOR_NAMES[key] || key
    }

    /** 一个纯色块（颜色只做视觉区分，不带语义）。 */
    function colorSwatch(hex, size = 10) {
      const key = String(hex || '').trim().toLowerCase()
      const el = h('span', { class: 'wd-swatch' + (key ? '' : ' none'), title: colorLabel(key) })
      el.style.width = size + 'px'
      el.style.height = size + 'px'
      if (key) el.style.background = key
      return el
    }

    function projectTopics() {
      const p = S.data.project
      return p && Array.isArray(p.topics) ? p.topics.filter(t => t && typeof t.id === 'string') : []
    }

    function topicById(id) {
      return projectTopics().find(t => t.id === id) || null
    }

    function noteTopicIds(note) {
      return Array.isArray(note && note.topics) ? note.topics.filter(t => typeof t === 'string') : []
    }

    /** 笔记行 / 详情里显示的主题（按项目主题顺序，最多 max 个）。 */
    function noteTopicChips(note, max = 3) {
      const ids = noteTopicIds(note)
      if (!ids.length) return []
      const out = []
      for (const t of projectTopics()) {
        if (!ids.includes(t.id)) continue
        out.push(h('span', { class: 'wd-topic-chip', title: '主题：' + t.name }, t.name))
        if (out.length >= max) break
      }
      return out
    }

    async function saveProjectTopics(next) {
      if (!S.data.project) return []
      const r = await api(`/projects/${S.data.project.id}`, { method: 'PATCH', body: { topics: next } })
      if (r && r.project) S.data.project = r.project
      return projectTopics()
    }

    async function createTopic(name) {
      const clean = String(name || '').replace(/\s+/g, ' ').trim()
      if (!clean) return null
      const hit = projectTopics().find(t => t.name === clean)
      if (hit) return hit
      const next = await saveProjectTopics([...projectTopics().map(t => ({ id: t.id, name: t.name })), { name: clean }])
      return next.find(t => t.name === clean) || null
    }

    async function renameTopic(id, name) {
      const clean = String(name || '').replace(/\s+/g, ' ').trim()
      if (!clean) return false
      await saveProjectTopics(projectTopics().map(t => ({ id: t.id, name: t.id === id ? clean : t.name })))
      return true
    }

    async function deleteTopic(id) {
      await saveProjectTopics(projectTopics().filter(t => t.id !== id).map(t => ({ id: t.id, name: t.name })))
      // 服务端已经把笔记上失效的主题剥掉；本地列表同步清一次，筛选器指向它时回到「全部」
      S.data.notes = S.data.notes.map(n => (noteTopicIds(n).includes(id) ? { ...n, topics: noteTopicIds(n).filter(x => x !== id) } : n))
      for (const nid of Object.keys(S.cache.noteFull)) {
        const full = S.cache.noteFull[nid]
        if (full && noteTopicIds(full).includes(id)) S.cache.noteFull[nid] = { ...full, topics: noteTopicIds(full).filter(x => x !== id) }
      }
      if (S.ui.noteTopicFilter === id) S.ui.noteTopicFilter = ''
    }

    async function seedTopics() {
      const cur = projectTopics()
      const have = new Set(cur.map(t => t.name))
      const add = TOPIC_SEED.filter(n => !have.has(n))
      if (!add.length) return 0
      await saveProjectTopics([...cur.map(t => ({ id: t.id, name: t.name })), ...add.map(name => ({ name }))])
      return add.length
    }

    /** 批量打 / 取消主题：只动主题，不改笔记的更新时间（否则「最近更新」排序会被打乱）。 */
    async function batchSetNoteTopics(noteIds, { add = [], remove = [] } = {}) {
      if (!S.data.project || !noteIds.length) return { changed: 0 }
      const r = await api(`/projects/${S.data.project.id}/notes/topics`, { method: 'POST', body: { noteIds, add, remove } })
      const byId = new Map((r.notes || []).map(n => [n.id, n]))
      S.data.notes = S.data.notes.map(n => (byId.has(n.id) ? { ...n, topics: byId.get(n.id).topics || [] } : n))
      for (const [id, n] of byId) {
        if (S.cache.noteFull[id]) S.cache.noteFull[id] = { ...S.cache.noteFull[id], topics: n.topics || [] }
      }
      return r
    }

    /** 给一批笔记打 / 取消主题（单条与批量共用）。 */
    function openTopicAssignModal(noteIds, opts = {}) {
      const ids = [...new Set((noteIds || []).filter(Boolean))]
      if (!ids.length || !S.data.project) return
      const notes = ids.map(id => S.data.notes.find(n => n.id === id)).filter(Boolean)
      if (!notes.length) return
      const want = { add: new Set(), remove: new Set() }
      const body = h('div', { class: 'wd-topic-assign' })
      const nameInput = h('input', { class: 'wd-input', placeholder: '新建主题（回车添加）…', style: { flex: '1', minWidth: '140px' } })
      const status = h('div', { class: 'wd-form-hint' })
      const paint = () => {
        body.innerHTML = ''
        const topics = projectTopics()
        const chips = topics.map(t => {
          const have = notes.filter(n => noteTopicIds(n).includes(t.id)).length
          const desired = want.add.has(t.id) ? 'all' : want.remove.has(t.id) ? 'none' : have === notes.length ? 'all' : have > 0 ? 'some' : 'none'
          return h('button', {
            class: 'wd-chip wd-topic-pick' + (desired === 'all' ? ' on' : '') + (desired === 'some' ? ' half' : ''),
            title: desired === 'all' ? '已选：再点一次取消'
              : desired === 'some' ? `${have}/${notes.length} 条笔记已有这个主题：点一下全部打上`
                : '点击给这些笔记打上这个主题',
            onClick: () => {
              if (desired === 'all') { want.add.delete(t.id); want.remove.add(t.id) }
              else { want.remove.delete(t.id); want.add.add(t.id) }
              paint()
            },
          }, t.name, desired === 'some' ? h('span', { class: 'wd-topic-count' }, `${have}/${notes.length}`) : null)
        })
        appendChildren(body, [
          h('div', { class: 'wd-form-hint', style: { marginBottom: '8px' } }, `给 ${notes.length} 条笔记打主题（可多选，再点一次取消）。主题只回答「这条写到哪去」，层级留给大纲。`),
          topics.length
            ? h('div', { class: 'wd-chips' }, chips)
            : h('div', { class: 'wd-empty', style: { padding: '14px 0' } }, '这个项目还没有主题。\n在下面新建一个，或点「管理主题…」铺一套骨架主题。'),
          h('div', { class: 'wd-topic-new' },
            nameInput,
            h('button', { class: 'wd-btn wd-btn-sm', onClick: addNew }, ic('plus', 12), '新建主题'),
            h('button', { class: 'wd-linkbtn', onClick: () => openTopicManager({ onClose: paint }) }, '管理主题…'),
          ),
          status,
        ])
      }
      const addNew = async () => {
        const name = nameInput.value.trim()
        if (!name) return
        try {
          const t = await createTopic(name)
          if (t) {
            want.remove.delete(t.id)
            want.add.add(t.id)
            nameInput.value = ''
            status.textContent = `已新建主题「${t.name}」，点「应用」后生效`
          }
        } catch (e) {
          status.textContent = '新建主题失败：' + (e && e.message ? e.message : String(e))
        }
        paint()
      }
      nameInput.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); addNew() }
      })
      paint()
      const apply = async () => {
        try {
          const r = await batchSetNoteTopics(ids, { add: [...want.add], remove: [...want.remove] })
          closeModal()
          toast(r.changed ? `已更新 ${r.changed} 条笔记的主题` : '主题没有变化')
          if (opts.onDone) opts.onDone()
          else refreshRegion('lib')
        } catch (e) {
          status.textContent = '保存失败：' + (e && e.message ? e.message : String(e))
        }
      }
      showModal({
        title: opts.title || `打主题（${notes.length} 条笔记）`,
        width: 520,
        content: body,
        footer: [
          h('button', { class: 'wd-btn', onClick: () => closeModal() }, '取消'),
          h('button', { class: 'wd-btn wd-btn-primary', onClick: apply }, '应用'),
        ],
      })
    }

    /** 主题管理：新建 / 改名 / 删除 / 一键铺骨架主题。 */
    function openTopicManager(opts = {}) {
      if (!S.data.project) return
      const body = h('div', { class: 'wd-topic-mgr' })
      const status = h('div', { class: 'wd-form-hint' })
      const nameInput = h('input', { class: 'wd-input', placeholder: '新主题名称…', style: { flex: '1', minWidth: '140px' } })
      const paint = () => {
        body.innerHTML = ''
        const topics = projectTopics()
        const rows = topics.map(t => {
          const input = h('input', { class: 'wd-input', value: t.name, style: { flex: '1', minWidth: '120px' } })
          const count = S.data.notes.filter(n => noteTopicIds(n).includes(t.id)).length
          const run = async (fn, okText) => {
            try { await fn(); status.textContent = okText } catch (e) { status.textContent = '操作失败：' + (e && e.message ? e.message : String(e)) }
            paint()
          }
          return h('div', { class: 'wd-topic-row' },
            input,
            h('span', { class: 'wd-faint wd-topic-n' }, `${count} 条`),
            h('button', {
              class: 'wd-btn wd-btn-sm',
              onClick: () => {
                const next = input.value.replace(/\s+/g, ' ').trim()
                if (!next) { status.textContent = '名称不能为空'; return }
                if (next === t.name) { status.textContent = '名称没有变化'; return }
                run(() => renameTopic(t.id, next), `已改名为「${next}」`)
              },
            }, '改名'),
            h('button', {
              class: 'wd-btn wd-btn-sm wd-btn-danger',
              title: '只删除主题本身：笔记不会删，只是失去这个主题',
              onClick: async () => {
                const ok = await confirmDialog({
                  title: '删除主题',
                  message: `确定删除主题「${t.name}」吗？\n${count} 条笔记会失去这个主题（笔记本身不会删）。`,
                  confirmText: '删除主题',
                  danger: true,
                })
                if (ok) run(() => deleteTopic(t.id), '已删除')
              },
            }, '删除'),
          )
        })
        appendChildren(body, [
          topics.length ? h('div', null, rows) : h('div', { class: 'wd-empty', style: { padding: '12px 0' } }, '还没有主题。'),
          h('div', { class: 'wd-topic-new' },
            nameInput,
            h('button', { class: 'wd-btn wd-btn-sm', onClick: add }, ic('plus', 12), '添加'),
          ),
          h('div', { class: 'wd-topic-new' },
            h('button', {
              class: 'wd-btn wd-btn-sm',
              title: '铺一套常用骨架主题：' + TOPIC_SEED.join(' / '),
              onClick: async () => {
                try {
                  const n = await seedTopics()
                  status.textContent = n ? `已添加 ${n} 个骨架主题` : '骨架主题都已经存在'
                } catch (e) {
                  status.textContent = '添加失败：' + (e && e.message ? e.message : String(e))
                }
                paint()
              },
            }, '铺一套骨架主题'),
            status,
          ),
        ])
      }
      const add = async () => {
        const name = nameInput.value.trim()
        if (!name) return
        try {
          const t = await createTopic(name)
          nameInput.value = ''
          status.textContent = t ? `已添加「${t.name}」` : ''
        } catch (e) {
          status.textContent = '添加失败：' + (e && e.message ? e.message : String(e))
        }
        paint()
      }
      nameInput.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); add() }
      })
      paint()
      showModal({
        title: '管理主题',
        width: 560,
        content: body,
        onClose: () => {
          if (opts.onClose) opts.onClose()
          if (!opts.keepList) refreshRegion('lib')
        },
        footer: [h('button', { class: 'wd-btn wd-btn-primary', onClick: () => closeModal() }, '完成')],
      })
    }
