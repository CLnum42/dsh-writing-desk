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

    function ic(name, size = 15) {
      const s = document.createElement('span')
      s.className = 'wd-ic'
      s.style.width = size + 'px'
      s.style.height = size + 'px'
      s.innerHTML = ICONS[name] || ''
      return s
    }

    function fmtTime(iso) {
      if (!iso) return ''
      const d = new Date(iso)
      if (Number.isNaN(d.getTime())) return ''
      const p = n => String(n).padStart(2, '0')
      return `${d.getMonth() + 1}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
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

    function newChapter(title = '新章节') {
      return { id: 'c_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8), title, requirement: '', targetWords: 0, draft: '', noteIds: [], fileIds: [], refKeys: [], storyboard: [], children: [] }
    }

    /** Derived chapter state: 定稿（手动）> 接近目标（≥80%）> 草稿（>0 字）> 空白。 */
    function chapterStatus(node) {
      if (node && node.done === true) return { key: 'done', label: '定稿', cls: 'wd-badge-ok' }
      const words = countWords(node && node.draft)
      if (!words) return { key: 'empty', label: '空白', cls: '' }
      const target = Number(node && node.targetWords) || 0
      if (target && words >= target * 0.8) return { key: 'near', label: '接近目标', cls: 'wd-badge-accent' }
      return { key: 'draft', label: '草稿', cls: 'wd-badge-warn' }
    }

    /** 状态点的悬停说明：把「颜色 + 状态名 + 判定依据」一次说清。 */
    const STATUS_TIP = {
      done: '已手动标记为定稿',
      near: '已达到目标字数的 80% 以上',
      draft: '已有草稿，尚未接近目标字数',
      empty: '还没有正文',
    }

    function statusTip(st) {
      return st.label + '：' + (STATUS_TIP[st.key] || '')
    }

    /** 章节状态点（8px 圆点）：空白 = 空心灰环、草稿 = 灰蓝、接近目标 = 蓝、定稿 = 绿。 */
    function statusDot(node, extraClass = '') {
      const st = chapterStatus(node)
      return h('span', {
        class: 'wd-dot wd-dot-' + st.key + (extraClass ? ' ' + extraClass : ''),
        title: statusTip(st),
        'aria-label': st.label,
      })
    }

    /** 就地把一个已有的状态点元素刷成 node 的当前状态（用于局部重绘，不重建整行）。 */
    function setStatusDot(el, node) {
      if (!el) return
      const st = chapterStatus(node)
      el.className = 'wd-dot wd-dot-' + st.key + (el.classList.contains('wd-node-dot') ? ' wd-node-dot' : '')
      el.title = statusTip(st)
      el.setAttribute('aria-label', st.label)
    }

    function splitCiteKeys(raw) {
      return String(raw || '').split(/[,，;；\s]+/).map(s => s.trim()).filter(Boolean)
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
