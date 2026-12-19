/* ───────────────────────── 纸面镜像层：引用胶囊 + 段落高亮 ───────────────────────── */

    /**
     * 写作态里，正文是一个连续 textarea，下面垫一层与它逐字对齐的镜像层：
     *   - 引用胶囊：把 [[cite:KEY]] 渲染成浅蓝圆角块（不改 textarea 的 value，保存 / 导出 / 引用校验全部不变）；
     *   - 段落高亮：从计划条目 / 大纲跳到某一段时，对应块高亮 1.5s。
     * 镜像层是纯装饰：不接收点击、不参与保存。textarea 的背景在任何状态下都保持透明
     * （第 16 章的 hover / focus 不透明背景会把胶囊层盖住——那正是最需要看见引用位置的时候）。
     */
    const CITE_RE = /\[\[cite:[^\[\]\n]*\]\]|\[\^\d{1,4}\]/g

    function appendWithCites(parent, text) {
      CITE_RE.lastIndex = 0
      let last = 0
      let m
      while ((m = CITE_RE.exec(text))) {
        if (m.index > last) parent.appendChild(document.createTextNode(text.slice(last, m.index)))
        parent.appendChild(h('span', { class: m[0].startsWith('[[cite:') ? 'wd-bd-cite' : 'wd-bd-comment' }, m[0]))
        last = m.index + m[0].length
      }
      if (last < text.length) parent.appendChild(document.createTextNode(text.slice(last)))
    }

    /**
     * 按块重建镜像层：块之间的空白原样作为文本节点，块本身包一层 .wd-bd-para（inline，不改变排版），
     * 块内把 [[cite:KEY]] 换成胶囊。文本内容与 textarea 的 value 逐字一致，折行才能对齐。
     */
    /** 超大章节（>20 万字符）不再按段/引用拆出成千上万个 span，退化成单文本节点：
        镜像层只做视觉对齐，纯文本节点同样能对齐折行和高度，但构建与布局成本低一个数量级。 */
    const MIRROR_PLAIN_THRESHOLD = 200000

    function buildPaperMirror(mirror, text) {
      if (!mirror) return
      mirror.textContent = ''
      const src = String(text == null ? '' : text)
      if (src.length >= MIRROR_PLAIN_THRESHOLD) {
        mirror.appendChild(document.createTextNode(src))
        mirror.appendChild(document.createTextNode('\u200b'))
        return
      }
      const blocks = parseDraftBlocks(src)
      let cursor = 0
      for (let i = 0; i < blocks.length; i++) {
        const b = blocks[i]
        if (b.start > cursor) mirror.appendChild(document.createTextNode(src.slice(cursor, b.start)))
        const span = h('span', { class: 'wd-bd-para', dataset: { blockIdx: String(i) } })
        appendWithCites(span, b.text)
        mirror.appendChild(span)
        cursor = b.end
      }
      if (cursor < src.length) mirror.appendChild(document.createTextNode(src.slice(cursor)))
      // 末尾补一个零宽字符：让以换行结尾的正文在镜像层里也占出最后一行，滚动高度才与 textarea 一致
      mirror.appendChild(document.createTextNode('\u200b'))
    }

    /** 正文滚动时让镜像层跟着滚（textarea 自己滚，镜像层是它的背景）。 */
    function syncMirrorScroll(ta) {
      const mirror = ta && ta.parentNode ? ta.parentNode.querySelector('.wd-paper-mirror') : null
      if (mirror) mirror.scrollTop = ta.scrollTop
    }

    /**
     * 按当前正文重建一次镜像层（重绘后、窗口变宽后、AI 应用后）。
     * chapterId 省略时取当前选中章节；正文连续视图里每节有自己的 textarea + 镜像层，必须按 id 配对。
     */
    function refreshPaperMirror(chapterId) {
      if (!rootEl) return
      const id = chapterId || S.ui.selectedChapterId
      const ta = (id && rootEl.querySelector(`.wd-draft[data-chapter-id="${id}"]`)) || rootEl.querySelector('.wd-draft')
      const mirror = (id && rootEl.querySelector(`.wd-paper-mirror[data-chapter-id="${id}"]`)) || rootEl.querySelector('.wd-paper-mirror')
      if (!ta || !mirror) return
      buildPaperMirror(mirror, ta.value)
      mirror.scrollTop = ta.scrollTop
    }

    const mirrorTimers = new Map()

    /** 输入时防抖重建镜像层（长章节不必每键重排一次装饰层）；每节各自计时，互不吞掉。 */
    function scheduleMirrorRefresh(chapterId) {
      const key = chapterId || '__current__'
      const prev = mirrorTimers.get(key)
      if (prev) clearTimeout(prev)
      // 大章节输入后给更长的停顿再重建装饰层，避免长文连续输入时反复整层重排
      let delay = 120
      try {
        const id = chapterId || S.ui.selectedChapterId
        const ta = id ? rootEl && rootEl.querySelector(`.wd-draft[data-chapter-id="${id}"]`) : null
        if (ta && ta.value && ta.value.length > 120000) delay = 350
      } catch { /* 用默认值 */ }
      mirrorTimers.set(key, setTimeout(() => { mirrorTimers.delete(key); refreshPaperMirror(chapterId) }, delay))
    }

    /** 从计划条目 / 大纲跳到正文某一块时高亮 1.5s，并把这一块滚进可视区。 */
    let mirrorHlTimer = null

    /** 卸载时清掉待执行的镜像重建计时器。 */
    function clearMirrorTimers() {
      for (const t of mirrorTimers.values()) clearTimeout(t)
      mirrorTimers.clear()
      if (mirrorHlTimer) { clearTimeout(mirrorHlTimer); mirrorHlTimer = null }
    }

    function highlightDraftParagraph(chapter, idx) {
      if (!rootEl || !chapter) return
      const mirror = rootEl.querySelector(`.wd-paper-mirror[data-chapter-id="${chapter.id}"]`) || rootEl.querySelector('.wd-paper-mirror')
      const ta = rootEl.querySelector(`.wd-draft[data-chapter-id="${chapter.id}"]`) || rootEl.querySelector('.wd-draft')
      const el = mirror ? mirror.querySelector(`.wd-bd-para[data-block-idx="${idx}"]`) : null
      if (!el) return
      mirror.querySelectorAll('.wd-bd-para.hl').forEach(x => x.classList.remove('hl'))
      el.classList.add('hl')
      if (ta) {
        ta.scrollTop = Math.max(0, el.offsetTop - Math.round(ta.clientHeight / 3))
        syncMirrorScroll(ta)
      }
      if (mirrorHlTimer) clearTimeout(mirrorHlTimer)
      mirrorHlTimer = setTimeout(() => { try { el.classList.remove('hl') } catch { /* ignore */ } }, 1500)
    }
