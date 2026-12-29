    /* ───────────────────────── 笔记颜色：纯色块，不带语义 ───────────────────────── */

    /*
     * 颜色是跨来源统一的重点信号（Zotero 批注色、Word 高亮色、Markdown `==高亮==`）。
     * 颜色没有固定含义：只做纯色块分组与筛选，不映射章节、不做语义解释。
     * （原先和主题层放在同一个模块里；第 17 章把主题层并入大纲后，这里只留颜色。）
     */

    /** Zotero 默认高亮色 → 色名。颜色没有固定含义，只用来区分色块。 */
    const NOTE_COLOR_NAMES = { '#ffd400': 'lib.noteColor.yellow', '#ff6666': 'lib.noteColor.red', '#5fb236': 'lib.noteColor.green', '#2ea8e5': 'lib.noteColor.blue', '#a28ae5': 'lib.noteColor.purple', '#e56eee': 'lib.noteColor.pink', '#f19837': 'lib.noteColor.orange', '#aaaaaa': 'lib.noteColor.gray' }

    function noteColorOf(note) {
      const c = note && note.source && note.source.color
      return typeof c === 'string' ? c.trim().toLowerCase() : ''
    }

    function colorLabel(hex) {
      const key = String(hex || '').trim().toLowerCase()
      if (!key) return tr('lib.noteColor.none')
      return NOTE_COLOR_NAMES[key] ? tr(NOTE_COLOR_NAMES[key]) : key
    }

    /** 项目级批注颜色含义（项目设置里可选填写；空串表示没写）。 */
    function noteColorMeaningOf(hex) {
      const key = String(hex || '').trim().toLowerCase()
      const map = S.data.project && S.data.project.colorMeanings
      if (!key || !map || typeof map !== 'object') return ''
      return String(map[key] || '').trim()
    }

    /** 颜色显示名 + 可选含义（给选择器筛选筹码 / 候选行副行复用）。 */
    function noteColorDisplayOf(hex) {
      const key = String(hex || '').trim().toLowerCase()
      if (!key) return ''
      const meaning = noteColorMeaningOf(key)
      return meaning ? `${colorLabel(key)} · ${meaning}` : colorLabel(key)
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
