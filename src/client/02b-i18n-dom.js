    /* ───────────────────────── 多语言：客户端辅助（批次 6） ─────────────────────────
     * tr() = 共享运行时 t() 的别名（避免与各模块局部变量 t 重名）。
     * applyI18nDom()：英文模式下对已渲染 DOM 做展示层翻译（精确词典 + 动态规则，与 t() 共用 i18n-en.js），
     * 跳过输入框 / 可编辑正文 / 代码块；批次 7 会把剩余文案迁成显式 tr() 并加门禁。
     */
    function tr(key, vars, ctx) {
      return typeof t === 'function' ? t(key, vars, ctx) : String(key == null ? '' : key).replace(/\{(\w+)\}/g, (m, k) => (vars && Object.prototype.hasOwnProperty.call(vars, k)) ? String(vars[k]) : m)
    }

    function applyI18nDom(root) {
      try {
        if (!root || typeof getLocale !== 'function' || getLocale() !== 'en') return root
        const SKIP_TAGS = { SCRIPT: 1, STYLE: 1, CODE: 1, PRE: 1 }
        const walk = el => {
          if (!el || el.nodeType !== 1) return
          const tag = String(el.tagName || '').toUpperCase()
          if (SKIP_TAGS[tag]) return
          if (el.getAttribute) {
            for (const attr of ['title', 'aria-label', 'placeholder', 'alt']) {
              const v = el.getAttribute(attr)
              if (v && /[\u4e00-\u9fff]/.test(v)) {
                const tv = translateText(v)
                if (tv !== v) el.setAttribute(attr, tv)
              }
            }
          }
          if (tag === 'INPUT' || tag === 'TEXTAREA') return
          if (el.getAttribute && el.getAttribute('contenteditable') === 'true') return
          if (el.classList && (el.classList.contains('ProseMirror') || el.classList.contains('wd-no-i18n') || el.classList.contains('wd-wc-grid'))) return
          const kids = el.childNodes
          if (!kids) return
          for (let i = 0; i < kids.length; i++) {
            const n = kids[i]
            if (!n) continue
            if (n.nodeType === 3) {
              const v = n.nodeValue
              if (v && /[\u4e00-\u9fff]/.test(v)) {
                const tv = translateText(v)
                if (tv !== v) n.nodeValue = tv
              }
            } else if (n.nodeType === 1) walk(n)
          }
        }
        walk(root)
      } catch { /* 翻译失败不影响界面 */ }
      return root
    }
