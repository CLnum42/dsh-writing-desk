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

    /** 本地引用表签名：引用表一旦变大，早期块里被清掉的 [R#] 占位要靠整篇重画补回来。 */
    function aiMdCiteSig(o) {
      const keys = []
      if (o && o.citeMap) for (const k of Object.keys(o.citeMap)) keys.push(k)
      if (o && o.memMap) for (const k of Object.keys(o.memMap)) keys.push(k)
      return keys.sort().join(',')
    }

    /** 代码块右上角「复制」：读 code 的纯文本，复制成功给一次轻提示。 */
    function aiMdWireCodeCopy(pre) {
      if (!pre || !pre.appendChild) return
      const code = (pre.children && pre.children[0]) || null
      const btn = document.createElement('button')
      btn.className = 'wd-md-copy'
      btn.type = 'button'
      btn.textContent = tr('awsp.copy')
      btn.setAttribute('aria-label', tr('aiRef.copyCode'))
      btn.addEventListener('click', e => {
        if (e && e.stopPropagation) e.stopPropagation()
        const text = code ? String(code.textContent || '') : ''
        try {
          if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(
              () => { if (typeof toast === 'function') toast(tr('aiRef.codeCopied')) },
              () => { if (typeof toast === 'function') toast(tr('awsp.copyFailed'), 'warn') },
            )
            return
          }
        } catch { /* ignore */ }
        if (typeof toast === 'function') toast(tr('awsp.copyIsNotSupportedThis'), 'warn')
      })
      pre.appendChild(btn)
    }

    /** 解析一块 HTML → 顶层节点数组，并把 [R#] / [M#] 占位换成 chip（未知编号清掉，不给假链接）。 */
    function aiMdBlockNodes(html, o) {
      const frag = aiMarkdownNodes(html)
      const marks = frag.querySelectorAll ? Array.from(frag.querySelectorAll('[data-cite]')) : []
      for (const mk of marks) {
        let replaced = false
        if (typeof o.decorateCite === 'function') replaced = !!o.decorateCite(mk, o)
        if (!replaced) { const p = mk.parentElement; if (p && p.removeChild) p.removeChild(mk); else if (mk.remove) mk.remove() }
      }
      const pres = frag.querySelectorAll ? Array.from(frag.querySelectorAll('pre.wd-md-pre')) : []
      for (const pre of pres) aiMdWireCodeCopy(pre)
      return frag.children ? Array.from(frag.children) : []
    }

    /**
     * 流式增量绘制：整篇 Markdown 按顶层块切开，只重画「和上次不一样的那段尾巴」。
     * 已经画完的块原地保留 —— 选区不会每帧被清掉（生成中也能选中复制）、代码块与表格不闪、滚动高度不抖。
     * 引用表变大时整篇重画一次（早期块里被删掉的占位要补回 chip），这种情况一轮最多发生几次。
     */
    function assistantV2FillMarkdownStreaming(el, text, o) {
      // 生成中的唯一动静是行尾光标（CSS 认这个类），正文颜色不变灰
      if (el.classList) el.classList.add('is-streaming')
      const html = renderChatMarkdown(text, { mode: 'chat', streaming: true })
      const blocks = splitMdTopBlocks(html)
      const citeSig = aiMdCiteSig(o)
      const cache = el.__awMd
      const reusable = !!cache && cache.citeSig === citeSig && cache.blocks.length <= blocks.length
      // 找「已经画完、这帧不会再变」的最长前缀：Markdown 是往后追加的，变的永远只有尾巴
      let from = 0
      if (reusable) {
        while (from < cache.blocks.length && cache.blocks[from] === blocks[from]) from++
        if (from === blocks.length) return   // 这一段没长：一个节点都不动
      }
      if (from === 0) {
        const nodes = aiMdBlockNodes(html, o)
        if (typeof el.replaceChildren === 'function') el.replaceChildren(...nodes)
        else { el.textContent = ''; for (const n of nodes) el.appendChild(n) }
      } else {
        // 砍掉「还在长的那段」旧节点，只挂新画好的尾巴
        const kids = Array.from(el.children || [])
        while (kids.length > from) {
          const last = kids.pop()
          try { el.removeChild(last) } catch { if (last && last.remove) last.remove() }
        }
        for (let i = from; i < blocks.length; i++) {
          for (const n of aiMdBlockNodes(blocks[i], o)) el.appendChild(n)
        }
      }
      el.__awMd = { blocks, citeSig }
    }

    /** 把助手回答文本（Markdown）渲染进 el；opts: { streaming, citeMap, memMap, decorateCite }。decorateCite 缺省（或返回 false）的引用占位直接去掉。 */
    function assistantV2FillMarkdown(el, text, opts) {
      if (!el) return
      const o = opts || {}
      if (o.streaming === true) { assistantV2FillMarkdownStreaming(el, text, o); return }
      if (el.classList) el.classList.remove('is-streaming')
      const nodes = aiMdBlockNodes(renderChatMarkdown(text, { mode: 'chat', streaming: false }), o)
      if (typeof el.replaceChildren === 'function') el.replaceChildren(...nodes)
      else { el.textContent = ''; for (const n of nodes) el.appendChild(n) }
      el.__awMd = null
    }
