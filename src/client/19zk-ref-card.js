/* ───────────────────────── 19zk：助手引用卡片（右栏栈式只读预览） ─────────────────────────
     * 点对话里的 [R#] / 回执来源标题 / 引用链接 → 不弹模态，在当前右槽打开只读卡片；
     * 全屏工作台：右栏从「来源列表」压栈成卡片，关闭后恢复来源列表滚动位置 / 折叠 / 折叠态；
     * 停靠 / 覆盖层助手：卡片替换助手面板，头部「‹ 返回对话」或 × 回对话；
     * 卡片底部可直接「仅这一轮」「加入来源 / 移出来源」「定位原文」——不用关卡片再去找。
     * 右栏状态见 04-state.js（S.ui.awStudio.cardStack / cardRestore；assistantV2State.cardStack / cardOrigin）。 */

    const ASSISTANT_CARD_REF_LABELS = { chapter: 'aiRef.kindChapter', plan: 'aiRef.kindPlan', outline: 'aiRef.kindOutline', note: 'aiRef.kindNote', annotation: 'aiRef.kindAnnotation', ref: 'aiRef.kindRef', refFulltext: 'aiRef.kindRefFulltext', fileChunk: 'aiRef.kindFileChunk', chat: 'aiRef.kindChat' }

    /** 卡片支持的来源类型（chat 也支持；旧 refFulltext 降级为对应文献题录）。 */
    function assistantRefCardSupports(ref) {
      const t = String((ref && ref.sourceType) || '')
      return ['note', 'annotation', 'ref', 'refFulltext', 'fileChunk', 'chapter', 'plan', 'outline', 'chat'].includes(t)
    }

    /** 当前右槽能开卡片的形态：'studio' 全屏工作台 | 'dock' 停靠 / 覆盖层助手 | '' 无（回退模态预览）。 */
    function assistantCardSurface() {
      if (!S.data.project) return ''
      if (S.ui.assistantFull && assistantV2Enabled()) return 'studio'
      if (assistantV2IsOpen() && (assistantV2State.workspace || assistantV2State.loading)) return 'dock'
      return ''
    }

    function assistantCardStudioStack() { return Array.isArray(S.ui.awStudio.cardStack) ? S.ui.awStudio.cardStack : [] }
    function assistantCardDockStack() { return Array.isArray(assistantV2State.cardStack) ? assistantV2State.cardStack : [] }

    function assistantCardFocusTrigger() {
      const el = assistantV2State.cardTriggerEl
      assistantV2State.cardTriggerEl = null
      try { if (el && el.isConnected !== false && typeof el.focus === 'function') el.focus({ preventScroll: true }) } catch { /* ignore */ }
    }

    /** 工作台卡片关闭后：恢复来源列表滚动位置（整页 render 会丢 DOM，故从打开前快照恢复）。 */
    function assistantCardRestoreStudio(restore) {
      const snap = restore || null
      setTimeout(() => {
        try {
          if (!rootEl || !S.ui.assistantFull) return
          if (snap && snap.right !== false && S.ui.awStudio.right !== false) {
            const led = rootEl.querySelector('.wd-aw-st-right .wd-aw-src-body') || rootEl.querySelector('.wd-aw-led')
            if (led && snap.ledgerTop) led.scrollTop = snap.ledgerTop
          }
        } catch { /* ignore */ }
      }, 20)
    }

    /** 打开一张引用卡片。trigger 是触发元素（关闭后还焦点）。 */
    function assistantCardOpen(ref, opts = {}) {
      if (!ref || !S.data.project) return false
      const surface = assistantCardSurface()
      if (!surface) return false
      const trigger = opts.trigger || null
      if (surface === 'studio') {
        const ui = S.ui.awStudio
        const stack = assistantCardStudioStack()
        if (!stack.length) {
          let ledgerTop = 0
          try { const led = rootEl && (rootEl.querySelector('.wd-aw-st-right .wd-aw-src-body') || rootEl.querySelector('.wd-aw-led')); ledgerTop = led ? Number(led.scrollTop) || 0 : 0 } catch { /* ignore */ }
          ui.cardRestore = { right: ui.right !== false, narrow: ui.narrow || 'center', ledgerTop }
        }
        stack.push(ref)
        ui.cardStack = stack.slice(-5)
        if (ui.right === false) ui.right = true
        if (narrowStudioCols()) ui.narrow = 'right'
        assistantV2State.cardTriggerEl = trigger
        render()
        try { assistantCardAfterPaint() } catch { /* ignore */ }
        return true
      }
      // 停靠 / 覆盖层
      const st = assistantV2State
      if (st.cardOrigin !== 'dock') { st.cardStack = []; st.cardOrigin = 'dock' }
      st.cardStack = [...assistantCardDockStack(), ref].slice(-5)
      st.cardTriggerEl = trigger
      render()
      return true
    }

    /** 关闭当前卡片栈，回到之前的右栏（账本 / 对话）并还焦点。 */
    function assistantCardClose() {
      const surface = assistantCardSurface()
      if (surface === 'studio') {
        const ui = S.ui.awStudio
        const restore = ui.cardRestore || { right: true, narrow: 'center', ledgerTop: 0 }
        ui.cardStack = []
        ui.cardRestore = null
        ui.receiptMsgId = ui.receiptMsgId || ''
        ui.right = restore.right !== false
        if (narrowStudioCols()) ui.narrow = restore.narrow || 'center'
        render()
        assistantCardFocusTrigger()
        assistantCardRestoreStudio(restore)
        return
      }
      const st = assistantV2State
      st.cardStack = []
      st.cardOrigin = ''
      render()
      assistantCardFocusTrigger()
    }

    /** 返回上一张卡；栈空时等同于关闭。 */
    function assistantCardBack() {
      const surface = assistantCardSurface()
      if (surface === 'studio') {
        const ui = S.ui.awStudio
        const stack = assistantCardStudioStack()
        if (stack.length <= 1) { assistantCardClose(); return }
        ui.cardStack = stack.slice(0, -1)
        render()
        return
      }
      const st = assistantV2State
      const stack = assistantCardDockStack()
      if (stack.length <= 1) { assistantCardClose(); return }
      st.cardStack = stack.slice(0, -1)
      render()
      return
    }

    /** 高亮正文里与命中摘录相同的文字并滚到可见处（弱环境 / 找不到时静默跳过，顶部已另有命中摘录块）。 */
    function assistantCardHighlight(root, excerpt) {
      try {
        const needle = String(excerpt || '').replace(/\s+/g, ' ').trim()
        if (!root || needle.length < 8 || typeof document === 'undefined' || typeof document.createTreeWalker !== 'function') return
        const probe = needle.slice(0, Math.min(24, needle.length))
        const walker = document.createTreeWalker(root, 4 || (document.defaultView && document.defaultView.NodeFilter && document.defaultView.NodeFilter.SHOW_TEXT))
        let node = null
        let hitNode = null
        let hitAt = -1
        while ((node = walker.nextNode())) {
          const t = String(node.nodeValue || '')
          const at = t.indexOf(probe)
          if (at >= 0) { hitNode = node; hitAt = at; break }
        }
        if (!hitNode || !hitNode.parentNode) return
        const text = String(hitNode.nodeValue || '')
        const before = text.slice(0, hitAt)
        const hit = text.slice(hitAt, hitAt + Math.min(needle.length, 160))
        const after = text.slice(hitAt + hit.length)
        const mark = document.createElement('mark')
        mark.className = 'wd-aw-card-mark'
        mark.textContent = hit
        const frag = document.createDocumentFragment()
        if (before) frag.appendChild(document.createTextNode(before))
        frag.appendChild(mark)
        if (after) frag.appendChild(document.createTextNode(after))
        hitNode.parentNode.replaceChild(frag, hitNode)
        if (typeof mark.scrollIntoView === 'function') mark.scrollIntoView({ block: 'center' })
      } catch { /* ignore */ }
    }

    /** 渲染后把焦点 / 命中段处理好（仅全屏工作台右栏卡片需要）。 */
    function assistantCardAfterPaint() {
      const stack = assistantCardStudioStack()
      if (!stack.length) return
      const top = stack[stack.length - 1]
      setTimeout(() => {
        try {
          if (!rootEl || !S.ui.assistantFull) return
          const body = rootEl.querySelector('.wd-aw-card-body')
          if (body && top && top.excerpt) assistantCardHighlight(body, top.excerpt)
        } catch { /* ignore */ }
      }, 30)
    }

    /** 引用片段的命中块（卡片顶部；全量正文下面还有高亮）。 */
    function assistantCardHitBlock(ref, label) {
      const ex = assistantRefExcerptDisplay(ref)
      if (!ex) return null
      return h('div', { class: 'wd-aw-card-hit', dataset: { awCardHit: '1' } },
        h('div', { class: 'wd-aw-card-hit-k' }, label || tr('aiRef.excerptReferencedByAssistant')),
        h('div', { class: 'wd-aw-card-hit-t' }, ex),
      )
    }

    /** 笔记 / 批注卡片正文：标题元信息 + 命中摘录 + 全文（懒加载，不离开卡片）。 */
    function assistantCardNoteBody(ref) {
      const id = String(ref.sourceId || '')
      // 旧会话引用的批注是旧逐条笔记 id：迁移折叠后笔记不在了，按 legacyNoteId 从批注笔记里反查条目
      let note = (S.data.notes || []).find(n => n && n.id === id) || (ref.sourceType === 'annotation' ? annoCardById(id) : null) || null
      const isAnno = ref.sourceType === 'annotation' || !!(note && note.kind === 'zotero-annotation')
      if (note && note.content === undefined && S.cache && S.cache.noteFull && S.cache.noteFull[id]) note = { ...note, ...S.cache.noteFull[id] }
      const titleText = (note && note.title) || ref.title || (isAnno ? tr('lib.annoType.note') : tr('aiw.kindNote'))
      const body = h('div', { class: 'wd-aw-card-body wd-scroll', dataset: { awCardBody: '1' } })
      const paint = cur => {
        const kids = []
        kids.push(h('div', { class: 'wd-aw-card-ttl-row' },
          h('span', { class: 'wd-aw-ref-kind' }, isAnno ? tr('lib.annoType.note') : tr('aiw.kindNote')),
          h('div', { class: 'wd-aw-card-ttl', title: titleText }, titleText),
        ))
        if (!cur) {
          kids.push(h('div', { class: 'wd-aw-card-miss' }, tr('aiRef.originalNoteNoLongerExists')))
          body.replaceChildren(...kids)
          return
        }
        const metaBits = []
        const hitNode = findChapter && (S.data.outline || []) ? null : null
        void hitNode
        const linked = []
        try {
          for (const { node } of flattenOutline(S.data.outline || [])) if (node && Array.isArray(node.noteIds) && node.noteIds.includes(id)) linked.push(String(node.title || '').trim() || tr('outline.untitledChapter'))
        } catch { /* ignore */ }
        if (linked.length) metaBits.push(tr('aiRef.linked', { v1: (linked.slice(0, 2).join('、')), v2: ((linked.length > 2 ? tr('aiScope.moreChapters', { n: (linked.length) }) : '')) }))
        if (Array.isArray(cur.tags) && cur.tags.length) metaBits.push(tr('aiRef.tags', { v1: (cur.tags.slice(0, 4).join('、')) }))
        if (metaBits.length) kids.push(h('div', { class: 'wd-aw-card-meta' }, metaBits.join(' · ')))
        const hit = assistantCardHitBlock(ref, ref.locator ? tr('aiRef.excerptReferencedByAssistant2', { locator: (ref.locator) }) : tr('aiRef.excerptReferencedByAssistant'))
        if (hit) kids.push(hit)
        if (isNoteTruncated(cur)) kids.push(h('div', { class: 'wd-aw-card-warn' }, tr('aiRef.onlySmallPartNoteWas')))
        if (isImageNote(cur)) kids.push(buildNoteImage(cur))
        else if (cur.content === undefined) kids.push(h('div', { class: 'wd-aw-card-miss' }, tr('lib.material.loadingFullText')))
        else kids.push(h('div', { class: 'wd-aw-card-prose' }, buildNoteRendered(cur.content, cur.doc)))
        const hint = noteSourceHint(cur)
        if (hint) kids.push(h('div', { class: 'wd-aw-card-meta' }, hint))
        body.replaceChildren(...kids)
        if (cur.content !== undefined) setTimeout(() => { try { assistantCardHighlight(body, ref.excerpt) } catch { /* ignore */ } }, 30)
      }
      paint(note)
      if (note && note.content === undefined) {
        Promise.resolve(ensureNoteFull(id)).then(full => {
          if (full) paint(full)
          else paint(null)
        }).catch(() => paint(null))
      }
      if (!note) paint(null)
      return body
    }

    /** 文献卡片正文：题录 + 摘要 + 已关联的全文笔记入口（点进去压栈成笔记卡片）。 */
    function assistantCardRefBody(ref) {
      let key = String(ref.sourceId || '')
      let r = (S.data.refs || []).find(x => x && (x.key === key || x.id === key)) || null
      if (!r && ref.sourceType === 'refFulltext')r = materialPeekRefForAttachment(key)
      const box = h('div', { class: 'wd-aw-card-body wd-scroll', dataset: { awCardBody: '1' } })
      if (!r) {
        box.appendChild(h('div', { class: 'wd-aw-card-ttl-row' }, h('span', { class: 'wd-aw-ref-kind' }, tr('awsp.refKindRef')), h('div', { class: 'wd-aw-card-ttl' }, String(ref.title || tr('awsp.refKindRef')))))
        box.appendChild(h('div', { class: 'wd-aw-card-miss' }, tr('aiRef.referenceCannotBeFoundCurrent')))
        return box
      }
      key = String(r.key || r.id || '')
      const authors = (r.creators || []).map(refCreatorDisplayLine).filter(Boolean).join('; ')
      const rows = [
        [tr('settings.label41'), authors], [tr('lib.refField.date'), fmtRefDate(r.date)], [tr('awsp.sourceFallback'), r.publication || r.publisher || ''],
        [tr('aiRef.volumeIssuePages'), [r.volume, r.issue, r.pages].filter(Boolean).join(' / ')], [tr('lib.zotero.changeType'), typeof refTypeLabel === 'function' ? refTypeLabel(r.itemType) : r.itemType],
      ].filter(x => x[1])
      box.appendChild(h('div', { class: 'wd-aw-card-ttl-row' },
        h('span', { class: 'wd-aw-ref-kind' }, tr('awsp.refKindRef')),
        h('div', { class: 'wd-aw-card-ttl', title: String(r.title || '') }, String(r.title || tr('lib.material.untitledReference'))),
      ))
      if (rows.length) box.appendChild(h('div', { class: 'wd-aw-card-kv' }, ...rows.map(([k, v]) => h('div', { class: 'wd-aw-card-kvrow' }, h('span', { class: 'wd-aw-card-k' }, k), h('span', { class: 'wd-aw-card-v' }, String(v))))))
      const hit = assistantCardHitBlock(ref, tr('aiRef.excerptReferencedByAssistant'))
      if (hit) box.appendChild(hit)
      if (r.abstractNote) box.appendChild(h('div', { class: 'wd-aw-card-abs' }, h('div', { class: 'wd-aw-card-k' }, tr('settings.label42')), h('div', { class: 'wd-aw-card-prose' }, String(r.abstractNote))))
      // 全文笔记入口（标签含「全文」且来源条目匹配）
      const notes = (S.data.notes || []).filter(n => n && !isAnnotationNote(n) && Array.isArray(n.tags) && n.tags.includes('全文'))
      const linked = notes.filter(n => {
        const src = n.source || {}
        return String(src.itemKey || '') === key || String(n.refKey || '') === key || String(src.refKey || '') === key
      })
      if (linked.length) {
        box.appendChild(h('div', { class: 'wd-aw-card-sub' }, tr('aiRef.fullTextNotes', { n: (linked.length) })))
        box.appendChild(h('div', { class: 'wd-aw-card-links' }, ...linked.slice(0, 8).map(n => h('button', {
          class: 'wd-aw-card-link', type: 'button', title: tr('aiRef.openFullTextNoteReview'),
          onClick: () => { assistantCardOpen({ sourceType: 'note', sourceId: n.id, title: n.title || tr('aiRef.fullTextNote'), locator: '', excerpt: '' }, { trigger: null }) },
        }, h('span', { class: 'wd-aw-ref-kind' }, tr('aiRef.fullText')), h('span', null, String(n.title || tr('outline.untitledNote')))))))
      }
      if (Array.isArray(r.tags) && r.tags.length) box.appendChild(h('div', { class: 'wd-aw-card-meta' }, tr('aiRef.tags', { v1: (r.tags.slice(0, 6).join('、')) })))
      return box
    }

    /** 正文 / 规划 / 大纲卡片：引用片段 + 前后文（能定位到时）+ 在正文中定位（显式二跳）。 */
    function assistantCardChapterBody(ref) {
      const type = String(ref.sourceType || 'chapter')
      const hit = flattenOutline(S.data.outline || []).find(x => x && x.node && x.node.id === ref.sourceId)
      const node = hit && hit.node
      const titleText = (node && node.title) || ref.title || tr('aiScope.chapterLabel')
      const box = h('div', { class: 'wd-aw-card-body wd-scroll', dataset: { awCardBody: '1' } })
      box.appendChild(h('div', { class: 'wd-aw-card-ttl-row' },
        h('span', { class: 'wd-aw-ref-kind' }, ASSISTANT_CARD_REF_LABELS[type] ? tr(ASSISTANT_CARD_REF_LABELS[type]) : tr('aiRef.kindChapter')),
        h('div', { class: 'wd-aw-card-ttl', title: titleText }, titleText),
      ))
      if (ref.locator) box.appendChild(h('div', { class: 'wd-aw-card-meta' }, ref.locator))
      if (!node) box.appendChild(h('div', { class: 'wd-aw-card-miss' }, tr('aiRef.correspondingChapterCannotBeFound')))
      const ex = String(ref.excerpt || '').trim()
      if (ex) {
        // 从当前正文 / 规划里取前后文，让作者不用跳走也能接着读
        let source = ''
        try {
          if (type === 'chapter') source = String(node && node.draft || '')
          else if (type === 'plan') source = typeof planPlainTextOf === 'function' ? String(planPlainTextOf(node) || '') : String(node && node.plan || '')
        } catch { source = '' }
        const at = source ? source.indexOf(ex.slice(0, Math.min(40, ex.length))) : -1
        if (at >= 0) {
          const from = Math.max(0, at - 160)
          const to = Math.min(source.length, at + ex.length + 160)
          const pre = source.slice(from, at)
          const post = source.slice(at + ex.length, to)
          box.appendChild(h('div', { class: 'wd-aw-card-prose wd-aw-card-ctx' },
            pre ? h('span', { class: 'wd-aw-card-ctx-dim' }, (from > 0 ? '…' : '') + pre) : null,
            h('mark', { class: 'wd-aw-card-mark' }, ex),
            post ? h('span', { class: 'wd-aw-card-ctx-dim' }, post + (to < source.length ? '…' : '')) : null,
          ))
        } else {
          box.appendChild(assistantCardHitBlock(ref, tr('aiRef.excerptReferencedByAssistant')))
        }
      } else {
        box.appendChild(h('div', { class: 'wd-aw-card-miss' }, tr('aiRef.referenceHasNoSavedExcerpt')))
      }
      return box
    }

    /** 历史对话卡片：会话标题 + 被引用的那条消息（前后各带一条上下文）。 */
    function assistantCardChatBody(ref) {
      const sessions = (assistantV2State.workspace && Array.isArray(assistantV2State.workspace.sessions)) ? assistantV2State.workspace.sessions : []
      const sess = sessions.find(s => s && s.id === String(ref.sourceId || '')) || null
      const titleText = (sess && sess.title) || ref.title || tr('aiRef.pastChat')
      const box = h('div', { class: 'wd-aw-card-body wd-scroll', dataset: { awCardBody: '1' } })
      box.appendChild(h('div', { class: 'wd-aw-card-ttl-row' },
        h('span', { class: 'wd-aw-ref-kind' }, tr('awsp.chatLabel')),
        h('div', { class: 'wd-aw-card-ttl', title: titleText }, titleText),
      ))
      if (!sess) { box.appendChild(h('div', { class: 'wd-aw-card-miss' }, tr('aiRef.conversationNoLongerExistsMay'))); return box }
      const msgs = Array.isArray(sess.messages) ? sess.messages : []
      const m = String(ref.locator || '').match(/第\s*(\d+)\s*条/)
      const idx = m ? Math.max(0, Math.min(msgs.length - 1, Number(m[1]) - 1)) : -1
      const list = idx >= 0 ? [idx - 1, idx, idx + 1].filter(i => i >= 0 && i < msgs.length) : msgs.slice(-4).map((_, i, arr) => msgs.length - arr.length + i)
      const hit = assistantCardHitBlock(ref, tr('aiRef.excerptReferencedByAssistant3', { v1: ((ref.locator ? ' · ' + ref.locator : '')) }))
      if (hit) box.appendChild(hit)
      const wrap = h('div', { class: 'wd-aw-card-chat' })
      for (const i of list) {
        const msg = msgs[i] || {}
        wrap.appendChild(h('div', { class: 'wd-aw-card-chatmsg' + (i === idx ? ' is-hit' : '') + (msg.role === 'user' ? ' is-user' : '') },
          h('div', { class: 'wd-aw-card-chatrole' }, tr('aiRef.message', { v1: (i + 1), v2: (msg.role === 'user' ? tr('settings.label41') : tr('shell.assistantLabel')), v3: (i === idx ? tr('aiScope.cited') : '') })),
          h('div', { class: 'wd-aw-card-chattext' }, String(msg.content || '').replace(/\n+/g, '\n').slice(0, 900)),
        ))
      }
      box.appendChild(wrap)
      return box
    }

    /** 卡片底部「在素材中打开」：关卡片、让停靠的助手让位、切到素材页并选中这条笔记 / 文献。 */
    function assistantCardRevealInLibrary(kind, id) {
      assistantCardClose()
      if (typeof assistantPickerClose === 'function') assistantPickerClose()
      if (S.ui.assistantFull && typeof assistantStudioClose === 'function') assistantStudioClose()
      if (assistantV2State.open) assistantV2State.open = false
      if (S.ui.mode !== 'library' && typeof setSeg === 'function') setSeg('inbox')
      if (typeof render === 'function') render()
      try {
        const p = typeof openLibDetail === 'function' ? openLibDetail(kind, id) : null
        if (p && typeof p.catch === 'function') p.catch(() => {})
      } catch { /* ignore */ }
    }

    function assistantCardBody(ref) {
      const t = String((ref && ref.sourceType) || '')
      if (t === 'note' || t === 'annotation') return assistantCardNoteBody(ref)
      if (t === 'ref' || t === 'refFulltext') return assistantCardRefBody(ref)
      if (t === 'chapter' || t === 'plan' || t === 'outline') return assistantCardChapterBody(ref)
      if (t === 'chat') return assistantCardChatBody(ref)
      return h('div', { class: 'wd-aw-card-body' }, h('div', { class: 'wd-aw-card-miss' }, tr('aiRef.typeReferenceHasNoPreviewable')))
    }

    /** 卡片底部动作：仅这一轮 / 加入来源（已在来源可移出）；右侧定位 / 打开 / 编辑。 */
    function assistantCardFooter(ref, opts = {}) {
      const t = String(ref.sourceType || '')
      const kind = t === 'refFulltext' ? 'ref' : t
      const id = String(ref.sourceId || '')
      const session = (typeof assistantV2ActiveSession === 'function' ? assistantV2ActiveSession() : null)
      const left = []
      // 「来源」只收研究笔记；批注 / 文献 / 对话 / 写作只提供「仅这一轮」临时带入。
      const canScope = session && kind === 'note' && id
      if (canScope) {
        const sc = assistantScopeOfSession(session)
        const item = sc.items.find(x => x.kind === kind && x.id === id)
        if (item) {
          left.push(h('span', { class: 'wd-aw-card-in', dataset: { awCardInScope: '1' } }, tr('aiRef.inSources')))
          left.push(h('button', {
            class: 'wd-aw-ref-locate', type: 'button', dataset: { awCardScopeRemove: '1' }, title: tr('aiRef.removeFromConversationSSources'),
            onClick: () => assistantScopeRemove(session, kind, id),
          }, tr('aiRef.removeFromSources')))
        } else {
          left.push(h('button', {
            class: 'wd-btn wd-btn-sm', type: 'button', dataset: { awCardAddScope: 'search' }, title: tr('aiRef.addConversationSSourcesAssistant'),
            onClick: () => assistantScopeAddPicked(session, [{ sourceType: kind, sourceId: id }], 'search'),
          }, tr('aiRef.addSources')))
        }
      }
      if (typeof assistantAttachmentFromRef === 'function' && assistantAttachmentFromRef(ref) && session) {
        const st = assistantV2State
        const attached = Array.isArray(st.attachments) && st.attachments.some(a => assistantAttachmentKey(a) === assistantAttachmentKey(assistantAttachmentFromRef(ref)))
        left.push(h('button', {
          class: 'wd-btn wd-btn-sm' + (attached ? ' is-on' : ''), type: 'button', dataset: { awCardAttach: '1' }, disabled: attached,
          title: attached ? tr('aiRef.alreadyTurnOnlyClearedAutomatically') : tr('aiRef.includeExcerptOnlyNextQuestion'),
          onClick: () => { assistantAttachmentAddRef(ref); render() },
        }, attached ? tr('aiRef.turnOnly') : tr('aiRef.turnOnly2')))
      }
      const right = []
      const canLocate = ['chapter', 'plan', 'outline', 'note', 'annotation', 'ref', 'refFulltext'].includes(t) && !(t === 'refFulltext' && !materialPeekRefForAttachment(id))
      if (canLocate) {
        right.push(h('button', {
          class: 'wd-btn wd-btn-sm', type: 'button', dataset: { awCardLocate: '1' }, title: tr('aiRef.leaveCardJumpOriginalPassage'),
          onClick: () => assistantCardLocateRef(ref),
        }, tr('awsp.locateOriginal')))
      }
      if ((t === 'note' || t === 'annotation') && (S.data.notes || []).some(n => n && n.id === id && !isAnnotationBook(n))) {
        right.push(h('button', {
          class: 'wd-btn wd-btn-sm', type: 'button', dataset: { awCardEdit: '1' }, title: tr('aiRef.openNoteEditor'),
          onClick: () => { assistantCardClose(); openNoteModal(id) },
        }, tr('review.edit')))
        right.push(h('button', {
          class: 'wd-btn wd-btn-sm', type: 'button', dataset: { awCardOpenLib: '1' }, title: tr('aiRef.openNoteMaterialPage'),
          onClick: () => assistantCardRevealInLibrary('note', id),
        }, tr('aiRef.openMaterial')))
      } else if (t === 'ref' || t === 'refFulltext') {
        const key = t === 'ref' ? id : (materialPeekRefForAttachment(id) || {}).key
        if (key) right.push(h('button', {
          class: 'wd-btn wd-btn-sm', type: 'button', dataset: { awCardOpenLib: '1' }, title: tr('aiRef.openReferenceDetail'),
          onClick: () => assistantCardRevealInLibrary('ref', key),
        }, tr('aiRef.openReference')))
      } else if (t === 'chat') {
        right.push(h('button', {
          class: 'wd-btn wd-btn-sm', type: 'button', dataset: { awCardOpenChat: '1' }, title: tr('aiRef.switchConversationContinue'),
          onClick: () => { assistantCardClose(); if (S.ui.assistantFull && typeof assistantStudioPickSession === 'function') assistantStudioPickSession(id); else if (typeof assistantStudioOpen === 'function') assistantStudioOpen(id) },
        }, tr('aiRef.openChat')))
      }
      if (!left.length && !right.length) return null
      return h('div', { class: 'wd-aw-card-foot' },
        h('div', { class: 'wd-aw-card-footacts' }, ...left),
        h('span', { class: 'grow' }),
        h('div', { class: 'wd-aw-card-footacts' }, ...right),
      )
    }

    /** 卡片定位原文：全屏工作台里先退全屏再跳（保留卡片外的写作现场）；停靠助手直接调既有定位。 */
    async function assistantCardLocateRef(ref) {
      const surface = assistantCardSurface()
      if (surface === 'studio') {
        const target = Object.assign({}, ref)
        assistantCardClose()
        if (S.ui.assistantFull) assistantStudioClose()
        setTimeout(() => { try { Promise.resolve(assistantV2LocateReference(target)).catch(() => {}) } catch { /* ignore */ } }, 80)
        return
      }
      assistantCardClose()
      try { await assistantV2LocateReference(ref) } catch { /* ignore */ }
    }

    /** 引用卡片的 DOM 节点（header / body / footer）。opts = { surface, depth, onBack, onClose } */
    function assistantRefCardNode(ref, opts = {}) {
      const surface = opts.surface || 'dock'
      const depth = Math.max(1, Number(opts.depth) || 1)
      const kindLabel = ASSISTANT_CARD_REF_LABELS[String(ref.sourceType || '')] ? tr(ASSISTANT_CARD_REF_LABELS[String(ref.sourceType || '')]) : tr('aiRef.kindFallbackSource')
      const backLabel = depth > 1 ? tr('rich.previous') : (surface === 'studio' ? tr('aiRef.backScope') : tr('aiRef.backChat'))
      const onBack = typeof opts.onBack === 'function' ? opts.onBack : assistantCardBack
      const onClose = typeof opts.onClose === 'function' ? opts.onClose : assistantCardClose
      const body = assistantCardBody(ref)
      const foot = assistantCardFooter(ref, opts)
      return h('section', { class: 'wd-aw-card' + (surface === 'studio' ? ' is-studio' : ' is-dock'), dataset: { awRefCard: '1', awCardSurface: surface }, 'aria-label': tr('aiRef.referenceCard') },
        h('header', { class: 'wd-aw-card-head' },
          h('button', { class: 'wd-btn wd-btn-sm wd-aw-card-back', type: 'button', dataset: { awCardBack: '1' }, title: backLabel + '（Esc）', onClick: () => onBack() },
            ic('left', 13), h('span', null, backLabel)),
          h('span', { class: 'wd-aw-card-count', title: tr('aiRef.rightPaneCardStack') }, depth > 1 ? tr('aiRef.card', { kindLabel: (kindLabel), depth: (depth) }) : tr('aiRef.referenceCard2', { kindLabel: (kindLabel) })),
          h('button', { class: 'wd-iconbtn wd-aw-card-close', type: 'button', dataset: { awCardClose: '1' }, title: tr('aiRef.closeCardBack', { v1: ((surface === 'studio' ? tr('awsp.sources') : tr('awsp.chatLabel'))) }), 'aria-label': tr('aiRef.closeCard'), onClick: () => onClose() },
            ic('close', 14)),
        ),
        body,
        foot,
      )
    }

    /** 全屏工作台右栏的卡片列（替换账本时用，保持同样的右栏外壳与宽度）。 */
    function assistantStudioCardColumn() {
      const stack = assistantCardStudioStack()
      if (!stack.length) return null
      const top = stack[stack.length - 1]
      return h('aside', { class: 'wd-aw-st-right wd-aw-st-cardcol', dataset: { awCol: 'right', awCardCol: '1' }, 'aria-label': tr('aiRef.referenceCard') },
        assistantRefCardNode(top, { surface: 'studio', depth: stack.length }),
      )
    }

    /** 停靠 / 覆盖层助手面板的卡片形态（外壳沿用 .wd-aw-layer 与 .wd-aw-sheet）。 */
    function assistantDockCardSheetNode() {
      const stack = assistantCardDockStack()
      if (!stack.length) return null
      const top = stack[stack.length - 1]
      const overlayForm = !assistantV2DockedRail()
      const wrap = h('div', { class: 'wd-aw-sheet wd-aw-card-sheet', dataset: { awCardSheet: '1' } },
        assistantRefCardNode(top, { surface: 'dock', depth: stack.length }),
      )
      if (overlayForm) wrap.setAttribute('role', 'dialog')
      return wrap
    }