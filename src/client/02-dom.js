    /* ───────────────────────── DOM 工具 ───────────────────────── */

    function appendChildren(el, children) {
      for (const c of children.flat(Infinity)) {
        if (c === null || c === undefined || c === false) continue
        el.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c)
      }
    }

    function h(tag, props, ...children) {
      const el = document.createElement(tag)
      let refFn = null
      if (props) {
        for (const [k, v] of Object.entries(props)) {
          if (v === undefined || v === null || v === false) continue
          if (k === 'ref') { if (typeof v === 'function') refFn = v; continue }
          if (k === 'class') el.className = v
          else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v)
          else if (k === 'dataset') Object.assign(el.dataset, v)
          else if (k === 'html') el.innerHTML = v
          else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v)
          else if (k === 'value') el.value = v
          else if (k === 'checked') el.checked = !!v
          else if (k === 'disabled') el.disabled = !!v
          else if (k === 'title') el.title = String(v)
          else if (k === 'type') el.type = v
          else if (k === 'placeholder') el.placeholder = v
          else el.setAttribute(k, v === true ? '' : String(v))
        }
      }
      appendChildren(el, children)
      if (refFn) { try { refFn(el) } catch { /* ignore */ } }
      return el
    }

    /**
     * 可点非按钮元素（列表行、文本入口、整块卡片主体）的键盘语义：
     * role=button + tabindex=0 + data-pressable；Enter / Space 由 document 级的 onPressableKeydown 统一触发一次 click。
     * 只用于内部不含其他交互控件的元素（含按钮 / 输入框的行请把语义挂到不含子控件的那个区域上）。
     */
    function pressableProps(props) {
      return Object.assign({ role: 'button', tabindex: '0', 'data-pressable': '1' }, props || {})
    }

    /** 委托：聚焦在 data-pressable 元素上按 Enter / Space（含老式 Spacebar 键名）触发其 click；输入法组合中不响应。 */
    function onPressableKeydown(e) {
      if (!e || e.isComposing) return
      if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Spacebar') return
      const t = e.target
      if (!t || typeof t.hasAttribute !== 'function' || !t.hasAttribute('data-pressable')) return
      if (t.disabled || (t.getAttribute && t.getAttribute('aria-disabled') === 'true')) return
      if (typeof e.preventDefault === 'function') e.preventDefault()
      if (typeof t.click === 'function') t.click()
    }

    /** 点击目标之外（包括空白背景）时回调一次；返回解绑函数。用于就地编辑框外部点击提交。 */
    function bindOutsidePointer(target, cb) {
      if (!target || typeof document === 'undefined' || typeof document.addEventListener !== 'function') return () => {}
      let off = false
      const handler = e => {
        if (off || !e) return
        const t = e.target
        if (t === target || (target.contains && typeof target.contains === 'function' && target.contains(t))) return
        try { cb(e) } catch { /* ignore */ }
      }
      try { document.addEventListener('pointerdown', handler, true) } catch { /* ignore */ }
      try { document.addEventListener('mousedown', handler, true) } catch { /* ignore */ }
      return () => {
        if (off) return
        off = true
        try { document.removeEventListener('pointerdown', handler, true) } catch { /* ignore */ }
        try { document.removeEventListener('mousedown', handler, true) } catch { /* ignore */ }
      }
    }

    function ic(name, size = 15) {
      const s = document.createElement('span')
      s.className = 'wd-ic'
      s.style.width = size + 'px'
      s.style.height = size + 'px'
      s.innerHTML = ICONS[name] || ''
      return s
    }

    /**
     * 统一空态（P4）：图标（可选）+ 标题 + 说明（可选）+ 动作（可选）。
     * opts: { icon, title, hint, action, compact, block, className }
     * - 默认：居中块（面板 / 清单 / 侧栏通用；.wd-empty）
     * - compact：行内小提示（窄栏分组里的一行灰字；.wd-empty.is-compact）
     */
    function emptyState(opts = {}) {
      const o = opts || {}
      const acts = o.action ? (Array.isArray(o.action) ? o.action : [o.action]).filter(Boolean) : []
      return h('div', { class: 'wd-empty' + (o.compact ? ' is-compact' : '') + (o.block ? ' is-block' : '') + (o.className ? ' ' + o.className : '') },
        o.icon ? ic(o.icon, o.compact ? 14 : 24) : null,
        o.title ? h('div', { class: 'wd-empty-t' }, o.title) : null,
        o.hint ? h('div', { class: 'wd-empty-s' }, o.hint) : null,
        acts.length ? h('div', { class: 'wd-empty-a' }, ...acts) : null,
      )
    }

    function fmtTime(iso) {
      if (!iso) return ''
      const d = new Date(iso)
      if (Number.isNaN(d.getTime())) return ''
      const p = n => String(n).padStart(2, '0')
      if (isEnglish()) {
        const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()]
        const year = d.getFullYear() === new Date().getFullYear() ? '' : `, ${d.getFullYear()}`
        return `${mon} ${d.getDate()}${year} ${p(d.getHours())}:${p(d.getMinutes())}`
      }
      return `${d.getMonth() + 1}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
    }

    /** 清单用轻日期：今天返回空串（不显示），今年内短日期（中文 `MM-DD` / 英文 `Dec 24`），跨年带年份。 */
    function fmtDayShort(iso) {
      if (!iso) return ''
      const d = new Date(iso)
      if (Number.isNaN(d.getTime())) return ''
      const now = new Date()
      if (d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate()) return ''
      const p = n => String(n).padStart(2, '0')
      if (isEnglish()) {
        const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()]
        return d.getFullYear() === now.getFullYear() ? `${mon} ${d.getDate()}` : `${mon} ${d.getDate()}, ${d.getFullYear()}`
      }
      const md = `${p(d.getMonth() + 1)}-${p(d.getDate())}`
      return d.getFullYear() === now.getFullYear() ? md : `${d.getFullYear()}-${md}`
    }

    function fmtSize(n) {
      if (n === undefined || n === null) return ''
      if (n < 1024) return `${n} B`
      if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
      return `${(n / 1024 / 1024).toFixed(1)} MB`
    }

    /* 章节树的纯函数 countWords / flattenOutline / findChapter 来自 src/shared/outline-core.js
       （由 scripts/build-client.mjs 拼进同一个闭包），服务端用的是同一份实现。
       客户端历史沿用的短名 flatten 在这里做别名，不再另写一份。 */
    const flatten = flattenOutline

    function newChapter(title = DEFAULT_NEW_CHAPTER_FALLBACK_TITLE) {
      // #8 应用设置：新建章节默认目标字数（0 = 不预设）
      const defTarget = Math.max(0, Math.round(Number(appPref('defaultChapterTarget', 0)) || 0))
      return { id: 'c_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8), title, requirement: '', gist: '', plan: '', targetWords: defTarget, draft: '', noteIds: [], fileIds: [], refKeys: [], storyboard: [], children: [] }
    }

    /* 按「章节 id + draft 字符串引用」缓存的派生值：输入时 draft 会被换成新字符串，旧缓存自动失效。 */
    function cachedChapterDraft(cache, node, field, compute, fallback) {
      if (!node || typeof node !== 'object') return fallback
      const text = typeof node.draft === 'string' ? node.draft : String(node.draft || '')
      if (node.id) {
        const hit = cache.get(node.id)
        if (hit && hit.src === text) return hit[field]
        const value = compute(text)
        cache.set(node.id, { src: text, [field]: value })
        return value
      }
      return compute(text)
    }

    /* 章节字数缓存：其它没变的章节不必每次在全文章节列表 / 全稿统计里重扫 500k 字。 */
    function chapterWords(node) {
      return cachedChapterDraft(S.cache.wordCountCache, node, 'words', countWords, 0)
    }
    function clearWordCountCache() { S.cache.wordCountCache.clear(); S.cache.draftHashCache.clear(); if (S.cache.planStatCache) S.cache.planStatCache.clear() }

    /* 章节规划摘要（目录行 / 进度卡共用）：字数与是否有规划。
     * 缓存带作用域键（项目 id + 章节 id + outlineRevision），内容签名（planDoc 引用 / 旧 plan 文本）变了当场重算；
     * 结构变更 / 保存后走 clearWordCountCache() 统一失效；容量上限 600，避免大项目常驻膨胀。 */
    function chapterPlanStat(node) {
      const cache = S.cache.planStatCache
      if (!node || typeof node !== 'object') return { words: 0, hasPlan: false }
      const key = ((S.data.project && S.data.project.id) || '') + '::' + (node.id || '') + '::' + (S.data.outlineRevision || 0)
      const doc = node.planDoc && typeof node.planDoc === 'object' && node.planDoc.type === 'doc' ? node.planDoc : null
      const legacy = typeof node.plan === 'string' ? node.plan : ''
      const hit = cache && cache.get(key)
      if (hit && hit.doc === doc && hit.legacy === legacy) return hit.stat
      let words = doc ? richDocWordCount(doc) : 0
      if (!words && legacy) words = countWords(legacy)
      const stat = { words, hasPlan: words > 0 }
      if (cache) {
        cache.set(key, { doc, legacy, stat })
        if (cache.size > 600) { const first = cache.keys().next().value; cache.delete(first) }
      }
      return stat
    }

    /* 正文指纹缓存：和字数缓存同策略；提交状态比较时不必对 50 万字每次都重算哈希。 */
    const EMPTY_DRAFT_HASH = draftFingerprint('')
    function chapterHash(node) {
      return cachedChapterDraft(S.cache.draftHashCache, node, 'hash', draftFingerprint, EMPTY_DRAFT_HASH)
    }

    /* 最近一次正式提交（整书快照）。自动快照（before-*）、手动快照（manual）和没有章节元数据的旧快照不充当提交基线。 */
    function isCommitVersion(v) {
      return !!v && v.reason === 'commit' && !!v.chapterMeta && typeof v.chapterMeta === 'object'
    }
    function latestCommitVersion() {
      const list = Array.isArray(S.data.versions) ? S.data.versions : []
      for (const v of list) if (isCommitVersion(v)) return v
      return null
    }

    /** 当前内容相对最近一次正式提交是否有变化（新增/删除/顺序/标题/正文，与提交摘要口径一致）。 */
    function commitHasChanges(flat) {
      const commit = latestCommitVersion()
      if (!commit) return true
      const list = flat || flatten(S.data.outline || [])
      const meta = commit.chapterMeta || {}
      const prevOrder = Array.isArray(commit.chapterOrder) ? commit.chapterOrder : Object.keys(meta)
      const seen = new Set()
      const curOrder = []
      for (const x of list) {
        const node = x.node
        if (seen.has(node.id)) continue
        seen.add(node.id)
        const cm = meta[node.id]
        if (!cm) return true
        if (String(cm.t || '') !== String(node.title || '') || cm.h !== chapterHash(node)) return true
        if ((cm.c || '') !== commentFingerprint(node.comments)) return true
        curOrder.push(node.id)
      }
      if (seen.size !== prevOrder.length) return true
      for (const id of prevOrder) if (!seen.has(id)) return true
      const oldOrder = prevOrder.filter(id => seen.has(id))
      return oldOrder.join('\u0001') !== curOrder.join('\u0001')
    }

    /** 章节状态（相对最近一次提交派生）：空白 / 已提交 / 未提交 / 有修改。 */
    function chapterStatus(node) {
      const text = node && typeof node.draft === 'string' ? node.draft : ''
      if (!text.trim()) return { key: 'empty', label: tr('board.empty'), cls: '' }
      const commit = latestCommitVersion()
      if (!commit) return { key: 'dirty', label: tr('review.statusUncommitted'), cls: 'wd-badge-warn' }
      const meta = commit.chapterMeta[node.id]
      if (meta && meta.h === chapterHash(node) && String(meta.t || '') === String(node.title || '') && (meta.c || '') === commentFingerprint(node.comments)) {
        return { key: 'committed', label: tr('review.statusCommitted'), cls: 'wd-badge-ok' }
      }
      return { key: 'dirty', label: tr('export.modified'), cls: 'wd-badge-warn' }
    }

    /** 一个节点在章节视图里实际显示的全部节点（自身 + 所有后代，先序）；叶子节点就是它自己。 */
    function chapterUnitNodes(node) {
      if (!node || typeof node !== 'object') return []
      return flatten([node]).map(x => x.node)
    }
    function chapterUnitWords(node) {
      return chapterUnitNodes(node).reduce((sum, n) => sum + chapterWords(n), 0)
    }
    function chapterUnitTarget(node) {
      return chapterUnitNodes(node).reduce((sum, n) => sum + (Number(n.targetWords) || 0), 0)
    }
    /** 上级节点在章节视图里的状态 = 整个子树的汇总状态（与编辑器里实际显示的节点集合一致）。 */
    function chapterUnitStatus(node) {
      const list = chapterUnitNodes(node)
      if (!node || list.length <= 1) return node ? chapterStatus(node) : { key: 'empty', label: tr('board.empty'), cls: '' }
      const commit = latestCommitVersion()
      const written = list.some(n => String(n.draft || '').trim())
      if (!commit) return written ? { key: 'dirty', label: tr('review.statusUncommitted'), cls: 'wd-badge-warn' } : { key: 'empty', label: tr('board.empty'), cls: '' }
      const dirty = list.some(n => {
        const st = chapterStatus(n)
        if (st.key === 'dirty') return true
        // 原先有内容、提交后被清空的节点也算有修改
        return st.key === 'empty' && !!(commit.chapterMeta && commit.chapterMeta[n.id])
      })
      if (dirty) return { key: 'dirty', label: tr('export.modified'), cls: 'wd-badge-warn' }
      return written ? { key: 'committed', label: tr('review.statusCommitted'), cls: 'wd-badge-ok' } : { key: 'empty', label: tr('board.empty'), cls: '' }
    }

    /** 状态点的悬停说明：把「颜色 + 状态名 + 判定依据」一次说清。 */
    const STATUS_TIP = {
      committed: 'common.matchesLatestCommit',
      dirty: 'common.differsFromLatestCommitUncommitted',
      empty: 'common.noBodyTextYet',
    }

    function statusTip(st) {
      return String(st.label) + (isEnglish() ? ': ' : '：') + String(tr(STATUS_TIP[st.key] || ''))
    }

    /** 章节状态点（8px 圆点）：空白 = 空心灰环、草稿 = 灰蓝、接近目标 = 蓝、定稿 = 绿。 */
    function statusDot(node, extraClass = '') {
      const st = chapterUnitStatus(node)
      return h('span', {
        class: 'wd-dot wd-dot-' + st.key + (extraClass ? ' ' + extraClass : ''),
        title: statusTip(st),
        'aria-label': String(tr(st.label)),
      })
    }

    /** 就地把一个已有的状态点元素刷成 node 的当前状态（用于局部重绘，不重建整行）。 */
    function setStatusDot(el, node) {
      if (!el) return
      const st = chapterUnitStatus(node)
      el.className = 'wd-dot wd-dot-' + st.key + (el.classList.contains('wd-node-dot') ? ' wd-node-dot' : '')
      el.title = statusTip(st)
      el.setAttribute('aria-label', st.label)
    }

    function splitCiteKeys(raw) {
      return String(raw || '').split('|')[0].split(/[,，;；\s]+/).map(s => s.trim()).filter(Boolean)
    }

    /** 某个笔记 / 资料被哪些章节关联（用于「已用于 N 章」标记）。 */
    function usageOf(kind, id) {
      const key = kind === 'note' ? 'noteIds' : 'fileIds'
      const out = []
      for (const x of flatten(S.data.outline)) {
        if ((x.node[key] || []).includes(id)) out.push(x)
      }
      return out
    }

    /** 某章正文里已经引用的文献键。 */
    function citedKeysOf(node) {
      const out = new Set()
      for (const m of String((node && node.draft) || '').matchAll(/\[\[cite:([^\]]+)\]\]/g)) {
        for (const k of splitCiteKeys(m[1])) out.add(k)
      }
      return out
    }
