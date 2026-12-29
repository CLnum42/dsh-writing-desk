    /* ───────────────────────── 多语言：客户端辅助 ─────────────────────────
     * tr() = 共享运行时 t() 的别名（避免与各模块局部变量 t 重名），仅接受点分语义 key。
     */
    function tr(key, vars, ctx) {
      return t(key, vars, ctx)
    }

    /** 无宿主语言服务时（如独立测试）按浏览器语言推导回退界面语言（'zh-CN' | 'en'）。 */
    function browserFallbackLocale() {
      try {
        const nav = (typeof navigator !== 'undefined' && ((navigator.languages && navigator.languages[0]) || navigator.language)) || ''
        return /^zh\b/i.test(nav) ? 'zh-CN' : 'en'
      } catch { return 'en' }
    }
