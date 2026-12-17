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

    const CJK_RE = /[\u3400-\u9fff\uf900-\ufaff]/g
    function countWords(text) {
      if (!text) return 0
      const plain = String(text).replace(/\[\[cite:[^\]]*\]\]/g, ' ').replace(/```[\s\S]*?```/g, ' ').replace(/[#>*_`~]/g, ' ')
      const cjk = (plain.match(CJK_RE) || []).length
      const latin = (plain.replace(CJK_RE, ' ').match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g) || []).length
      return cjk + latin
    }

    function flatten(nodes, depth = 0, path = []) {
      const out = []
      for (const node of nodes || []) {
        const here = [...path, node.title]
        out.push({ node, depth, path: here })
        if (node.children?.length) out.push(...flatten(node.children, depth + 1, here))
      }
      return out
    }

    /**
     * 在章节树里按 id 找节点。返回 { node, parent, siblings, index }：
     * siblings 是节点所在的那一层数组，index 是节点在 siblings 里的下标。
     * （index 必须用本层循环的 i；早先误用了形参默认值 -1，导致
     *   新建同级 / 上移下移 / 拖拽 / 删除都作用在错误的章节上。）
     */
    function findChapter(nodes, id, parent = null) {
      for (let i = 0; i < (nodes || []).length; i++) {
        const node = nodes[i]
        if (node.id === id) return { node, parent, siblings: nodes, index: i }
        if (node.children?.length) {
          const hit = findChapter(node.children, id, node)
          if (hit) return hit
        }
      }
      return null
    }

    function newChapter(title = '新章节') {
      return { id: 'c_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8), title, requirement: '', targetWords: 0, draft: '', noteIds: [], fileIds: [], refKeys: [], children: [] }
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

    function parseMarkdownHeadings(markdown) {
      const lines = String(markdown || '').replace(/\r\n?/g, '\n').split('\n')
      const root = []
      const stack = []
      let fence = false
      for (const raw of lines) {
        if (/^\s*(```|~~~)/.test(raw)) { fence = !fence; continue }
        if (fence) continue
        const m = raw.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/)
        if (!m) continue
        const level = m[1].length
        const node = newChapter(m[2].trim())
        while (stack.length && stack[stack.length - 1].level >= level) stack.pop()
        if (!stack.length) root.push(node)
        else stack[stack.length - 1].node.children.push(node)
        stack.push({ level, node })
      }
      return root
    }

    function splitCiteKeys(raw) {
      return String(raw || '').split(/[,，;；\s]+/).map(s => s.trim()).filter(Boolean)
    }

    /** 某个笔记 / 资料被哪些章节关联（用于「已用于 N 章」标记）。 */
    function usageOf(kind, id) {
      const key = kind === 'note' ? 'noteIds' : 'fileIds'
      const out = []
      for (const x of flatten(S.outline)) {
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
