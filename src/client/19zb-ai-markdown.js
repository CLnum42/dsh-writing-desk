/* ───────────────────────── AI 回答 Markdown：HTML 字符串 → 安全 DOM 节点 ───────────────────────── */

    /*
     * shared/markdown-lite.js 的 renderChatMarkdown() 只输出固定的白名单标签（文本已逐段转义）。
     * 这里把它解析成真实 DOM 节点，而不是直接 innerHTML：
     *   1. 不把模型输出当 HTML 注入；
     *   2. 真浏览器与测试假 DOM 行为一致（假 DOM 不解析 innerHTML）。
     * 解析器只认我们自己产出的两种形态：<tag attr="value"> / </tag> / 纯文本。
     */

    const AI_MD_ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ' }

    function aiMdDecode(s) {
      return String(s == null ? '' : s).replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (m, k) => AI_MD_ENTITY[k] || m)
    }

    function aiMarkdownNodes(html) {
      const safe = String(html == null ? '' : html)
      const root = document.createDocumentFragment()
      const stack = [root]
      const re = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:\s+[a-zA-Z-]+="[^"]*")*)\s*(\/?)>|([^<]+)/g
      let m
      while ((m = re.exec(safe))) {
        if (m[5] !== undefined) {
          const t = aiMdDecode(m[5])
          if (t) stack[stack.length - 1].appendChild(document.createTextNode(t))
          continue
        }
        if (m[1] === '/') { if (stack.length > 1) stack.pop(); continue }
        const tag = m[2].toLowerCase()
        const el = document.createElement(tag)
        const are = /([a-zA-Z-]+)="([^"]*)"/g
        let am
        while ((am = are.exec(m[3] || ''))) {
          const name = am[1].toLowerCase()
          const val = aiMdDecode(am[2])
          if (name === 'class') el.className = val
          else if (name === 'href') { if (/^https?:\/\//i.test(val)) el.setAttribute('href', val) }
          else if (name === 'data-cite' || name === 'data-lang' || name === 'target' || name === 'rel' || name === 'style') el.setAttribute(name, val)
        }
        stack[stack.length - 1].appendChild(el)
        if (m[4] !== '/') stack.push(el)
      }
      return root
    }

    /** 把助手回答文本（Markdown）渲染进 el；opts: { streaming, citeMap, memMap, decorateCite }。decorateCite 缺省（或返回 false）的引用占位直接去掉。 */
    function assistantV2FillMarkdown(el, text, opts) {
      if (!el) return
      const o = opts || {}
      const html = renderChatMarkdown(text, { mode: 'chat', streaming: o.streaming === true })
      const frag = aiMarkdownNodes(html)
      if (typeof el.replaceChildren === 'function') el.replaceChildren(frag)
      else { el.textContent = ''; el.appendChild(frag) }
      // 引用占位 [R#] / [M#]：替换成可点 chip（assistantV2DecorateCitation）；未知编号 / 无来源表就清掉空占位
      const marks = el.querySelectorAll ? Array.from(el.querySelectorAll('[data-cite]')) : []
      for (const mk of marks) {
        let replaced = false
        if (typeof o.decorateCite === 'function') replaced = !!o.decorateCite(mk, o)
        if (!replaced) { const p = mk.parentElement; if (p && p.removeChild) p.removeChild(mk); else if (mk.remove) mk.remove() }
      }
    }