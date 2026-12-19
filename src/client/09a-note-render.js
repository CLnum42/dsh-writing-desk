/* ───────────────────────── 笔记内容渲染：纯文本 / 轻 Markdown / Zotero HTML ───────────────────────── */

    /*
     * 笔记正文有三种来源，渲染层统一处理，界面上不该出现原始标签或 HTML 实体：
     *   1. 新导入的 Zotero 笔记 / 批注：已是纯文本或「轻 Markdown」（### 标题、**粗体**、- 列表、> 引用）；
     *   2. 旧版导入、尚未重新导入的 Zotero 笔记：正文仍是 Zotero 的 HTML（<p> <h3> <strong> …）；
     *   3. 本地 Markdown 笔记。
     * 预览行一律走 notePlainText()（去标签、解码实体、去 Markdown 记号）；
     * 正文阅读区走 buildNoteRendered()：HTML 白名单净化后渲染，Markdown 转成 HTML 再渲染。
     */

    const NOTE_HTML_RE = /^\s*<(?:[a-zA-Z][a-zA-Z0-9]*[\s/>]|!--|!doctype)/i
    const NOTE_ENTITIES = {
      nbsp: ' ', ensp: ' ', emsp: ' ', thinsp: ' ',
      lt: '<', gt: '>', amp: '&', quot: '"', apos: "'",
      mdash: '—', ndash: '–', hellip: '…', middot: '·', bull: '•',
      lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»',
      copy: '©', reg: '®', deg: '°', times: '×',
    }
    const NOTE_ALLOW_TAGS = new Set([
      'P', 'DIV', 'SECTION', 'SPAN', 'BR', 'HR', 'STRONG', 'B', 'EM', 'I', 'U', 'S', 'DEL', 'INS',
      'SUB', 'SUP', 'MARK', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
      'UL', 'OL', 'LI', 'BLOCKQUOTE', 'PRE', 'CODE',
      'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'TD', 'TH', 'CAPTION',
      'DL', 'DT', 'DD', 'FIGURE', 'FIGCAPTION', 'A',
    ])
    const NOTE_DROP_TAGS = new Set([
      'SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'LINK', 'META', 'BASE', 'TEMPLATE', 'NOSCRIPT',
      'FORM', 'INPUT', 'BUTTON', 'SELECT', 'TEXTAREA', 'OPTION', 'PROGRESS', 'METER',
      'SVG', 'MATH', 'CANVAS', 'VIDEO', 'AUDIO', 'SOURCE', 'TRACK', 'PICTURE', 'IMG',
    ])

    function noteLooksHtml(s) {
      return NOTE_HTML_RE.test(String(s == null ? '' : s))
    }

    function decodeNoteEntities(s) {
      const str = String(s == null ? '' : s)
      if (!str || str.indexOf('&') < 0) return str
      return str.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, g) => {
        if (g[0] === '#') {
          const hex = g[1] === 'x' || g[1] === 'X'
          const n = hex ? parseInt(g.slice(2), 16) : Number(g.slice(1))
          return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m
        }
        const v = NOTE_ENTITIES[g.toLowerCase()]
        return v === undefined ? m : v
      })
    }

    /** HTML 正文 → 单行纯文本（不解析 DOM，只按块级边界留空格）。 */
    function noteHtmlToPlain(html) {
      let s = String(html || '')
      if (!noteLooksHtml(s)) return s
      s = s
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
        .replace(/<img\b[^>]*>/gi, ' [图片] ')
        .replace(/<br\s*\/?>/gi, ' ')
        .replace(/<\/?(?:p|div|section|article|h[1-6]|li|ul|ol|blockquote|pre|tr|td|th|table|figure|figcaption|dl|dt|dd|header|footer|main|aside)\b[^>]*>/gi, ' ')
        .replace(/<[^>]+>/g, '')
      return decodeNoteEntities(s)
    }

    /** 列表摘要 / 搜索用的纯文本：去标签、解码实体、去掉轻 Markdown 记号。 */
    function notePlainText(content) {
      let s = noteLooksHtml(content) ? noteHtmlToPlain(content) : decodeNoteEntities(content)
      s = s
        .replace(/^[ \t]*(#{1,6}|>+|[-*+]|\d+[.)])[ \t]+/gm, '')
        .replace(/\[([^\]\n]+)\]\((?:https?:\/\/|mailto:)[^)\s]+\)/g, '$1')
        .replace(/[*_`~]{1,3}/g, '')
      return s.replace(/\s+/g, ' ').trim()
    }

    /** 小面板里的多行阅读文本：保留换行，去标签 / 解码实体 / 去掉 Markdown 记号。 */
    function noteReadableText(content) {
      const raw = String(content == null ? '' : content)
      if (noteLooksHtml(raw)) return noteHtmlToPlain(raw)
      return decodeNoteEntities(raw)
        .replace(/^[ \t]*(#{1,6}|>+)[ \t]+/gm, '')
        .replace(/^[ \t]*[-*+][ \t]+/gm, '· ')
        .replace(/\[([^\]\n]+)\]\((?:https?:\/\/|mailto:)[^)\s]+\)/g, '$1')
        .replace(/[*_`~]{1,3}/g, '')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
    }

    function escapeNoteHtml(s) {
      return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
    }

    /** 白名单净化：丢弃危险标签，未知标签拆掉外壳保留文字，属性只留链接 href / 表格 colspan。 */
    function sanitizeNoteFragment(html) {
      let doc
      try { doc = new DOMParser().parseFromString(String(html || ''), 'text/html') } catch { return document.createTextNode(notePlainText(html)) }
      const out = document.createDocumentFragment()
      const walk = (src, dst) => {
        for (const node of Array.from(src.childNodes)) {
          if (node.nodeType === 3) { dst.appendChild(document.createTextNode(node.nodeValue)); continue }
          if (node.nodeType !== 1) continue
          const tag = node.tagName.toUpperCase()
          if (NOTE_DROP_TAGS.has(tag)) continue
          if (!NOTE_ALLOW_TAGS.has(tag)) { walk(node, dst); continue }
          const el = document.createElement(tag.toLowerCase())
          if (tag === 'A') {
            const href = node.getAttribute('href') || ''
            if (/^(https?:|mailto:)/i.test(href.trim())) {
              el.setAttribute('href', href.trim())
              el.setAttribute('target', '_blank')
              el.setAttribute('rel', 'noopener noreferrer')
            }
          } else if (tag === 'TD' || tag === 'TH') {
            const cs = node.getAttribute('colspan') || ''
            if (/^\d{1,2}$/.test(cs)) el.setAttribute('colspan', cs)
          }
          walk(node, el)
          dst.appendChild(el)
        }
      }
      walk(doc.body, out)
      return out
    }

    /** 行内 Markdown（输入已转义）：`code`、**粗体**、*斜体*、[文字](http 链接)。 */
    function noteInlineMd(escaped) {
      return escaped
        .replace(/`([^`\n]+)`/g, '<code>$1</code>')
        .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
        .replace(/__([^_\n]+)__/g, '<strong>$1</strong>')
        .replace(/(^|[^*\w])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>')
        .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
    }

    /** 轻 Markdown → HTML 字符串（先转义再套行内规则，所以不会带进任意 HTML）。 */
    function markdownLiteToHtml(md) {
      const lines = String(md || '').replace(/\r\n?/g, '\n').split('\n')
      const out = []
      let para = []
      let quote = []
      let list = null   // { type: 'ul' | 'ol', items: string[] }
      let code = null   // 代码块行缓冲
      const flushPara = () => { if (para.length) { out.push('<p>' + para.map(noteInlineMd).join('<br>') + '</p>'); para = [] } }
      const flushQuote = () => { if (quote.length) { out.push('<blockquote>' + quote.map(noteInlineMd).join('<br>') + '</blockquote>'); quote = [] } }
      const flushList = () => {
        if (list) { out.push(`<${list.type}>` + list.items.map(i => '<li>' + noteInlineMd(i) + '</li>').join('') + `</${list.type}>`); list = null }
      }
      const flushAll = () => { flushPara(); flushQuote(); flushList() }
      for (const rawLine of lines) {
        const line = rawLine.replace(/\s+$/, '')
        if (code !== null) {
          if (/^\s*```/.test(line)) {
            out.push('<pre><code>' + escapeNoteHtml(code.join('\n')) + '</code></pre>')
            code = null
          } else code.push(rawLine)
          continue
        }
        if (/^\s*```/.test(line)) { flushAll(); code = []; continue }
        if (!line.trim()) { flushAll(); continue }
        let m
        if ((m = /^(#{1,6})\s+(.*)$/.exec(line))) {
          flushAll()
          const level = Math.min(6, m[1].length + 0)
          out.push(`<h${level}>` + noteInlineMd(escapeNoteHtml(m[2])) + `</h${level}>`)
          continue
        }
        if (/^\s*(?:---+|\*\*\*+|___+)\s*$/.test(line)) { flushAll(); out.push('<hr>'); continue }
        if ((m = /^\s*>\s?(.*)$/.exec(line))) {
          flushPara(); flushList()
          quote.push(noteInlineMd(escapeNoteHtml(m[1])))
          continue
        }
        if ((m = /^\s*[-*+]\s+(.*)$/.exec(line))) {
          flushPara(); flushQuote()
          if (!list || list.type !== 'ul') { flushList(); list = { type: 'ul', items: [] } }
          list.items.push(noteInlineMd(escapeNoteHtml(m[1])))
          continue
        }
        if ((m = /^\s*\d+[.)]\s+(.*)$/.exec(line))) {
          flushPara(); flushQuote()
          if (!list || list.type !== 'ol') { flushList(); list = { type: 'ol', items: [] } }
          list.items.push(noteInlineMd(escapeNoteHtml(m[1])))
          continue
        }
        flushList(); flushQuote()
        para.push(noteInlineMd(escapeNoteHtml(line.trim())))
      }
      if (code !== null) out.push('<pre><code>' + escapeNoteHtml(code.join('\n')) + '</code></pre>')
      flushAll()
      return out.join('')
    }

    /** 把笔记正文渲染进给定容器（阅读视图）：优先用富文本文档，旧数据退回 Markdown / HTML。 */
    function renderNoteInto(box, content, doc) {
      box.innerHTML = ''
      if (doc && typeof doc === 'object' && !richDocIsEmpty(doc)) {
        const html = richDocToDisplayHtml(doc)
        if (html.trim()) { box.innerHTML = html; if (typeof hydrateRichMedia === 'function') hydrateRichMedia(box); else if (typeof hydrateRichMath === 'function') hydrateRichMath(box); return }
      }
      const raw = String(content == null ? '' : content)
      if (!raw.trim()) { box.appendChild(h('div', { class: 'wd-note-empty' }, '（这条笔记没有正文）')); return }
      if (noteLooksHtml(raw)) {
        box.appendChild(sanitizeNoteFragment(raw))
      } else {
        const tpl = document.createElement('template')
        tpl.innerHTML = markdownLiteToHtml(raw)
        box.appendChild(tpl.content)
      }
    }

    function buildNoteRendered(content, doc) {
      const box = h('div', { class: 'wd-note-rich' + (doc ? ' wd-note-richdoc' : '') })
      renderNoteInto(box, content, doc)
      return box
    }

    /** 图片笔记的图片容器：原图要带鉴权取，所以走 api raw → blob URL。 */
    function buildNoteImage(note, extraClass) {
      const src = (note && note.source) || {}
      const wrap = h('div', { class: 'wd-mediawrap wd-note-image' + (extraClass ? ' ' + extraClass : '') }, '加载图片中…')
      if (!S.data.project || !src.fileId) { wrap.textContent = '这条图片笔记的图片找不到了'; return wrap }
      api(`/projects/${S.data.project.id}/files/${src.fileId}/raw`, { raw: true })
        .then(res => res.blob())
        .then(blob => {
          const url = URL.createObjectURL(blob)
          wrap.innerHTML = ''
          wrap.appendChild(h('img', { src: url, alt: src.fileName || '图片' }))
        })
        .catch(e => { wrap.textContent = '图片加载失败：' + (e && e.message ? e.message : e) })
      return wrap
    }

    const isImageNote = note => !!(note && ((note.source && note.source.kind === 'image-file') || note.kind === 'image-note'))