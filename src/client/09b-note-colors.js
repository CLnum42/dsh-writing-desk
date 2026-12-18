    /* ───────────────────────── 笔记颜色：纯色块，不带语义 ───────────────────────── */

    /*
     * 颜色是跨来源统一的重点信号（Zotero 批注色、Word 高亮色、Markdown `==高亮==`）。
     * 颜色没有固定含义：只做纯色块分组与筛选，不映射章节、不做语义解释。
     * （原先和主题层放在同一个模块里；第 17 章把主题层并入大纲后，这里只留颜色。）
     */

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
