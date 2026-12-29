/* ───────────────────────── 19zk1：助手引用悬浮预览（借鉴 Gemini Notebook） ─────────────────────────
 * 鼠标悬浮（或键盘聚焦）对话里的 [R#] 引用链接时不点击就弹出预览浮层：
 * 标题 / 类型与位置 / 被引用的摘录，右下角「查看来源」按钮再把这条引用在右侧预览卡中打开。
 * 浮层挂 body，纳入 WD_TOKEN_SCOPE；渲染时由 render() 统一关闭，避免残留。 */

    function assistantCitePopClose() {
      try {
        document.querySelectorAll('.wd-aw-cite-pop').forEach(el => {
          try { if (el && typeof el._wdCitePopClean === 'function') el._wdCitePopClean() } catch { /* ignore */ }
          try { if (el && typeof el.remove === 'function') el.remove() } catch { /* ignore */ }
        })
      } catch { /* ignore */ }
    }

    function assistantCitePopNode(ref, onOpen) {
      const kind = assistantV2RefKindLabel(ref.sourceType, ref.sourceType === 'chat' ? tr('awsp.chatLabel') : tr('awsp.sourceFallback'))
      const title = String((ref && (ref.title || ref.sourceId)) || tr('awsp.untitledSource'))
      const loc = typeof assistantRefLocLabel === 'function' ? assistantRefLocLabel(ref.locator) : String((ref && ref.locator) || '')
      const display = typeof assistantRefExcerptDisplay === 'function'
        ? assistantRefExcerptDisplay(ref)
        : String((ref && ref.excerpt) || '').trim()
      const excerpt = display.length > 900 ? display.slice(0, 900) + '…' : display
      const metaBits = [kind]
      if (loc) metaBits.push(loc)
      if (ref && ref.sourceId && ref.sourceType === 'chat' && !ref.title) metaBits.push(tr('aiRef.pastConversation'))
      const pop = h('div', { class: 'wd-aw-cite-pop', role: 'dialog', 'aria-label': tr('aiRef.citationPreview'), dataset: { awCitePop: '1' } },
        h('div', { class: 'wd-aw-cite-pop-head' },
          h('div', { class: 'wd-aw-cite-pop-kicker' }, metaBits.join(' · ')),
          h('div', { class: 'wd-aw-cite-pop-title' }, title)),
        h('div', { class: 'wd-aw-cite-pop-body' }, excerpt || tr('aiRef.citationHasNoPreviewableExcerpt')),
        h('div', { class: 'wd-aw-cite-pop-foot' },
          h('button', {
            class: 'wd-btn wd-btn-sm wd-aw-cite-pop-open', type: 'button', dataset: { awCitePopOpen: '1' },
            title: tr('aiRef.openOriginalNoteChatCitation'),
            onClick: e => { if (e && e.stopPropagation) e.stopPropagation(); onOpen() },
          }, tr('aiRef.viewSource'))))
      return pop
    }

    function assistantCitePopPlace(pop, trigger) {
      const r = trigger && typeof trigger.getBoundingClientRect === 'function'
        ? trigger.getBoundingClientRect()
        : { left: 16, right: 16, top: 16, bottom: 16 }
      const vw = (typeof window !== 'undefined' && window.innerWidth) || 1200
      const vh = (typeof window !== 'undefined' && window.innerHeight) || 800
      const w = pop.offsetWidth || 352
      const hgt = pop.offsetHeight || 220
      let left = Number(r.left) || 8
      if (left + w > vw - 8) left = Math.max(8, vw - w - 8)
      if (left < 8) left = 8
      let top = (Number(r.bottom) || 0) + 8
      if (top + hgt > vh - 8) top = Math.max(8, (Number(r.top) || 0) - hgt - 8)
      pop.style.left = Math.round(left) + 'px'
      pop.style.top = Math.round(top) + 'px'
    }

    /** 给引用 chip 绑定悬浮 / 聚焦预览；鼠标可从 chip 移入浮层去点「查看来源」。 */
    function assistantCiteHoverBind(chip, ref) {
      let pop = null
      let showTimer = null
      let hideTimer = null
      let offListeners = null

      function clearShow() { if (showTimer) { clearTimeout(showTimer); showTimer = null } }
      function clearHide() { if (hideTimer) { clearTimeout(hideTimer); hideTimer = null } }
      function detach() {
        if (offListeners) { try { offListeners() } catch { /* ignore */ } offListeners = null }
      }
      function hide() {
        clearShow(); clearHide()
        detach()
        if (pop) { const p = pop; pop = null; try { p.remove() } catch { /* ignore */ } }
      }
      function show() {
        clearHide(); clearShow()
        showTimer = setTimeout(() => {
          showTimer = null
          const connected = chip.isConnected !== undefined ? chip.isConnected : !!chip.parentElement
          if (!connected || pop) return
          assistantCitePopClose()
          pop = assistantCitePopNode(ref, () => {
            const trig = chip
            hide()
            assistantV2OpenRefPreview(ref, trig)
          })
          pop.addEventListener('mouseenter', clearHide)
          pop.addEventListener('mouseleave', () => { clearHide(); hideTimer = setTimeout(hide, 160) })
          document.body.appendChild(pop)
          assistantCitePopPlace(pop, chip)
          const onScroll = e => {
            const t = e && e.target
            if (pop && t && (t === pop || (pop.contains && pop.contains(t)))) return
            hide()
          }
          document.addEventListener('scroll', onScroll, true)
          if (typeof window !== 'undefined') window.addEventListener('resize', onScroll)
          offListeners = () => {
            document.removeEventListener('scroll', onScroll, true)
            if (typeof window !== 'undefined') window.removeEventListener('resize', onScroll)
          }
          pop._wdCitePopClean = () => { clearShow(); clearHide(); detach() }
        }, 90)
      }

      chip.addEventListener('mouseenter', show)
      chip.addEventListener('mouseleave', () => {
        clearShow(); clearHide(); hideTimer = setTimeout(hide, 160)
      })
      chip.addEventListener('focus', show)
      chip.addEventListener('blur', () => { clearShow(); clearHide(); hideTimer = setTimeout(hide, 120) })
      chip.addEventListener('click', hide)
    }