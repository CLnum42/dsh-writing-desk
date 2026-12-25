/* ───────────────────────── 19zk：助手引用卡片（右栏栈式只读预览） ─────────────────────────
     * 点对话里的 [R#] / 回执来源标题 / 引用链接 → 不弹模态，在当前右槽打开只读卡片；
     * 全屏工作台：右栏从「范围账本」压栈成卡片，关闭后恢复账本滚动位置 / 折叠 / 折叠态；
     * 停靠 / 覆盖层助手：卡片替换助手面板，头部「‹ 返回对话」或 × 回对话；
     * 卡片底部可直接「加入本轮」「加入范围（备查 / 必送）」「定位原文」——不用关卡片再去找。
     * 右栏状态见 04-state.js（S.ui.awStudio.cardStack / cardRestore；assistantV2State.cardStack / cardOrigin）。 */

    const ASSISTANT_CARD_SCOPE_KINDS = ['chapter', 'plan', 'note', 'annotation', 'ref', 'chat']
    const ASSISTANT_CARD_REF_LABELS = {
      chapter: '正文', plan: '规划', outline: '大纲', note: '笔记',
      annotation: '批注', ref: '文献', refFulltext: '文献全文', fileChunk: '文件片段', chat: '对话',
    }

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

    /** 工作台卡片关闭后：恢复账本滚动位置（整页 render 会丢 DOM，故从打开前快照恢复）。 */
    function assistantCardRestoreStudio(restore) {
      const snap = restore || null
      setTimeout(() => {
        try {
          if (!rootEl || !S.ui.assistantFull) return
          if (snap && snap.right !== false && S.ui.awStudio.right !== false) {
            const led = rootEl.querySelector('.wd-aw-led')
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
          try { const led = rootEl && rootEl.querySelector('.wd-aw-led'); ledgerTop = led ? Number(led.scrollTop) || 0 : 0 } catch { /* ignore */ }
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
      const ex = String((ref && ref.excerpt) || '').trim()
      if (!ex) return null
      return h('div', { class: 'wd-aw-card-hit', dataset: { awCardHit: '1' } },
        h('div', { class: 'wd-aw-card-hit-k' }, label || '助手参考的片段'),
        h('div', { class: 'wd-aw-card-hit-t' }, ex),
      )
    }

    /** 笔记 / 批注卡片正文：标题元信息 + 命中摘录 + 全文（懒加载，不离开卡片）。 */
    function assistantCardNoteBody(ref) {
      const id = String(ref.sourceId || '')
      let note = (S.data.notes || []).find(n => n && n.id === id) || null
      const isAnno = ref.sourceType === 'annotation' || !!(note && note.kind === 'zotero-annotation')
      if (note && note.content === undefined && S.cache && S.cache.noteFull && S.cache.noteFull[id]) note = { ...note, ...S.cache.noteFull[id] }
      const titleText = (note && note.title) || ref.title || (isAnno ? '批注' : '笔记')
      const body = h('div', { class: 'wd-aw-card-body wd-scroll', dataset: { awCardBody: '1' } })
      const paint = cur => {
        const kids = []
        kids.push(h('div', { class: 'wd-aw-card-ttl-row' },
          h('span', { class: 'wd-aw-ref-kind' }, isAnno ? '批注' : '笔记'),
          h('div', { class: 'wd-aw-card-ttl', title: titleText }, titleText),
        ))
        if (!cur) {
          kids.push(h('div', { class: 'wd-aw-card-miss' }, '原笔记已不存在，可能已被删除。'))
          body.replaceChildren(...kids)
          return
        }
        const metaBits = []
        const hitNode = findChapter && (S.data.outline || []) ? null : null
        void hitNode
        const linked = []
        try {
          for (const { node } of flattenOutline(S.data.outline || [])) if (node && Array.isArray(node.noteIds) && node.noteIds.includes(id)) linked.push(String(node.title || '').trim() || '未命名章节')
        } catch { /* ignore */ }
        if (linked.length) metaBits.push('挂接：' + linked.slice(0, 2).join('、') + (linked.length > 2 ? ' 等' + linked.length + ' 章' : ''))
        if (Array.isArray(cur.tags) && cur.tags.length) metaBits.push('标签：' + cur.tags.slice(0, 4).join('、'))
        if (metaBits.length) kids.push(h('div', { class: 'wd-aw-card-meta' }, metaBits.join(' · ')))
        const hit = assistantCardHitBlock(ref, ref.locator ? '助手参考的片段 · ' + ref.locator : '助手参考的片段')
        if (hit) kids.push(hit)
        if (isNoteTruncated(cur)) kids.push(h('div', { class: 'wd-aw-card-warn' }, '这条笔记在导入时只拿到一小段内容（可能被截断），内容不完整。'))
        if (isImageNote(cur)) kids.push(buildNoteImage(cur))
        else if (cur.content === undefined) kids.push(h('div', { class: 'wd-aw-card-miss' }, '正在读取全文…'))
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
        box.appendChild(h('div', { class: 'wd-aw-card-ttl-row' }, h('span', { class: 'wd-aw-ref-kind' }, '文献'), h('div', { class: 'wd-aw-card-ttl' }, String(ref.title || '文献'))))
        box.appendChild(h('div', { class: 'wd-aw-card-miss' }, '这篇文献在当前项目里找不到了，可能已被删除或移出项目集合。'))
        return box
      }
      key = String(r.key || r.id || '')
      const authors = (r.creators || []).map(refCreatorDisplayLine).filter(Boolean).join('; ')
      const rows = [
        ['作者', authors], ['年份', fmtRefDate(r.date)], ['来源', r.publication || r.publisher || ''],
        ['卷期页', [r.volume, r.issue, r.pages].filter(Boolean).join(' / ')], ['类型', typeof refTypeLabel === 'function' ? refTypeLabel(r.itemType) : r.itemType],
      ].filter(x => x[1])
      box.appendChild(h('div', { class: 'wd-aw-card-ttl-row' },
        h('span', { class: 'wd-aw-ref-kind' }, '文献'),
        h('div', { class: 'wd-aw-card-ttl', title: String(r.title || '') }, String(r.title || '未命名文献')),
      ))
      if (rows.length) box.appendChild(h('div', { class: 'wd-aw-card-kv' }, ...rows.map(([k, v]) => h('div', { class: 'wd-aw-card-kvrow' }, h('span', { class: 'wd-aw-card-k' }, k), h('span', { class: 'wd-aw-card-v' }, String(v))))))
      const hit = assistantCardHitBlock(ref, '助手参考的片段')
      if (hit) box.appendChild(hit)
      if (r.abstractNote) box.appendChild(h('div', { class: 'wd-aw-card-abs' }, h('div', { class: 'wd-aw-card-k' }, '摘要'), h('div', { class: 'wd-aw-card-prose' }, String(r.abstractNote))))
      // 全文笔记入口（标签含「全文」且来源条目匹配）
      const notes = (S.data.notes || []).filter(n => n && n.kind !== 'zotero-annotation' && Array.isArray(n.tags) && n.tags.includes('全文'))
      const linked = notes.filter(n => {
        const src = n.source || {}
        return String(src.itemKey || '') === key || String(n.refKey || '') === key || String(src.refKey || '') === key
      })
      if (linked.length) {
        box.appendChild(h('div', { class: 'wd-aw-card-sub' }, `全文笔记（${linked.length}）`))
        box.appendChild(h('div', { class: 'wd-aw-card-links' }, ...linked.slice(0, 8).map(n => h('button', {
          class: 'wd-aw-card-link', type: 'button', title: '打开这篇全文笔记（可回看助手引用的位置）',
          onClick: () => { assistantCardOpen({ sourceType: 'note', sourceId: n.id, title: n.title || '全文笔记', locator: '', excerpt: '' }, { trigger: null }) },
        }, h('span', { class: 'wd-aw-ref-kind' }, '全文'), h('span', null, String(n.title || '未命名笔记'))))))
      }
      if (Array.isArray(r.tags) && r.tags.length) box.appendChild(h('div', { class: 'wd-aw-card-meta' }, '标签：' + r.tags.slice(0, 6).join('、')))
      return box
    }

    /** 正文 / 规划 / 大纲卡片：引用片段 + 前后文（能定位到时）+ 在正文中定位（显式二跳）。 */
    function assistantCardChapterBody(ref) {
      const type = String(ref.sourceType || 'chapter')
      const hit = flattenOutline(S.data.outline || []).find(x => x && x.node && x.node.id === ref.sourceId)
      const node = hit && hit.node
      const titleText = (node && node.title) || ref.title || '章节'
      const box = h('div', { class: 'wd-aw-card-body wd-scroll', dataset: { awCardBody: '1' } })
      box.appendChild(h('div', { class: 'wd-aw-card-ttl-row' },
        h('span', { class: 'wd-aw-ref-kind' }, ASSISTANT_CARD_REF_LABELS[type] || '正文'),
        h('div', { class: 'wd-aw-card-ttl', title: titleText }, titleText),
      ))
      if (ref.locator) box.appendChild(h('div', { class: 'wd-aw-card-meta' }, ref.locator))
      if (!node) box.appendChild(h('div', { class: 'wd-aw-card-miss' }, '对应章节在当前大纲里找不到了（可能已删除或改名）。'))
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
          box.appendChild(assistantCardHitBlock(ref, '助手参考的片段'))
        }
      } else {
        box.appendChild(h('div', { class: 'wd-aw-card-miss' }, '这条参考没有保存摘录；可以点下方「在正文中定位」查看上下文。'))
      }
      return box
    }

    /** 历史对话卡片：会话标题 + 被引用的那条消息（前后各带一条上下文）。 */
    function assistantCardChatBody(ref) {
      const sessions = (assistantV2State.workspace && Array.isArray(assistantV2State.workspace.sessions)) ? assistantV2State.workspace.sessions : []
      const sess = sessions.find(s => s && s.id === String(ref.sourceId || '')) || null
      const titleText = (sess && sess.title) || ref.title || '历史对话'
      const box = h('div', { class: 'wd-aw-card-body wd-scroll', dataset: { awCardBody: '1' } })
      box.appendChild(h('div', { class: 'wd-aw-card-ttl-row' },
        h('span', { class: 'wd-aw-ref-kind' }, '对话'),
        h('div', { class: 'wd-aw-card-ttl', title: titleText }, titleText),
      ))
      if (!sess) { box.appendChild(h('div', { class: 'wd-aw-card-miss' }, '这段对话已不存在，可能已被删除。')); return box }
      const msgs = Array.isArray(sess.messages) ? sess.messages : []
      const m = String(ref.locator || '').match(/第\s*(\d+)\s*条/)
      const idx = m ? Math.max(0, Math.min(msgs.length - 1, Number(m[1]) - 1)) : -1
      const list = idx >= 0 ? [idx - 1, idx, idx + 1].filter(i => i >= 0 && i < msgs.length) : msgs.slice(-4).map((_, i, arr) => msgs.length - arr.length + i)
      const hit = assistantCardHitBlock(ref, '助手参考的片段' + (ref.locator ? ' · ' + ref.locator : ''))
      if (hit) box.appendChild(hit)
      const wrap = h('div', { class: 'wd-aw-card-chat' })
      for (const i of list) {
        const msg = msgs[i] || {}
        wrap.appendChild(h('div', { class: 'wd-aw-card-chatmsg' + (i === idx ? ' is-hit' : '') + (msg.role === 'user' ? ' is-user' : '') },
          h('div', { class: 'wd-aw-card-chatrole' }, `第 ${i + 1} 条 · ${msg.role === 'user' ? '作者' : '助手'}${i === idx ? ' · 被引用' : ''}`),
          h('div', { class: 'wd-aw-card-chattext' }, String(msg.content || '').replace(/\n+/g, '\n').slice(0, 900)),
        ))
      }
      box.appendChild(wrap)
      return box
    }

    /** 卡片底部「在素材中打开」：关卡片、让停靠的助手让位、切到素材页并选中这条笔记 / 文献。 */
    function assistantCardRevealInLibrary(kind, id) {
      assistantCardClose()
      if (assistantV2State.open) { assistantV2State.open = false; if (typeof assistantPickerClose === 'function') assistantPickerClose() }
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
      return h('div', { class: 'wd-aw-card-body' }, h('div', { class: 'wd-aw-card-miss' }, '这类参考没有可预览的内容。'))
    }

    /** 卡片底部动作：加入本轮 / 加入范围（备查·必送）/ 已在范围的读法切换；右侧定位 / 打开 / 编辑。 */
    function assistantCardFooter(ref, opts = {}) {
      const t = String(ref.sourceType || '')
      const kind = t === 'refFulltext' ? 'ref' : t
      const id = String(ref.sourceId || '')
      const session = (typeof assistantV2ActiveSession === 'function' ? assistantV2ActiveSession() : null)
      const left = []
      const canScope = session && ASSISTANT_CARD_SCOPE_KINDS.includes(kind) && id
      if (canScope) {
        const sc = assistantScopeOfSession(session)
        const item = sc.items.find(x => x.kind === kind && x.id === id)
        if (item) {
          left.push(h('span', { class: 'wd-aw-card-in', dataset: { awCardInScope: '1' } }, '已在范围'))
          for (const [v, label] of [['search', '备查'], ['read', '必送']]) {
            left.push(h('button', {
              class: 'wd-aw-rolebtn' + (item.role === v ? ' is-on' : ''), type: 'button', dataset: { awCardRole: v },
              'aria-pressed': item.role === v ? 'true' : 'false',
              title: v === 'read' ? '每轮固定送入（不靠关键词，受预算约束）' : '提问时在范围内按关键词找',
              onClick: () => { if (item.role !== v) assistantScopeSetRole(session, kind, id, v) },
            }, label))
          }
          left.push(h('button', {
            class: 'wd-aw-ref-locate', type: 'button', dataset: { awCardScopeRemove: '1' }, title: '从这个会话的范围里移除',
            onClick: () => assistantScopeRemove(session, kind, id),
          }, '移出范围'))
        } else {
          left.push(h('button', {
            class: 'wd-btn wd-btn-sm', type: 'button', dataset: { awCardAddScope: 'search' }, title: '加入会话范围：提问时在范围内检索（默认）',
            onClick: () => assistantScopeAddPicked(session, [{ sourceType: kind, sourceId: id }], 'search'),
          }, '＋ 加入范围'))
          left.push(h('button', {
            class: 'wd-btn wd-btn-sm', type: 'button', dataset: { awCardAddScope: 'read' }, title: '加入会话范围并设为必送：每轮固定送入（最多 12 项，受预算约束）',
            onClick: () => assistantScopeAddPicked(session, [{ sourceType: kind, sourceId: id }], 'read'),
          }, '＋ 必送'))
        }
      }
      if (typeof assistantAttachmentFromRef === 'function' && assistantAttachmentFromRef(ref) && session) {
        const st = assistantV2State
        const attached = Array.isArray(st.attachments) && st.attachments.some(a => assistantAttachmentKey(a) === assistantAttachmentKey(assistantAttachmentFromRef(ref)))
        left.push(h('button', {
          class: 'wd-btn wd-btn-sm' + (attached ? ' is-on' : ''), type: 'button', dataset: { awCardAttach: '1' }, disabled: attached,
          title: attached ? '这条已在「本轮附加」里，发送后自动清除' : '只给下一轮提问带上这条摘录；发送后自动清除，不改会话范围',
          onClick: () => { assistantAttachmentAddRef(ref); render() },
        }, attached ? '已在本轮' : '＋ 加入本轮'))
      }
      const right = []
      const canLocate = ['chapter', 'plan', 'outline', 'note', 'annotation', 'ref', 'refFulltext'].includes(t) && !(t === 'refFulltext' && !materialPeekRefForAttachment(id))
      if (canLocate) {
        right.push(h('button', {
          class: 'wd-btn wd-btn-sm', type: 'button', dataset: { awCardLocate: '1' }, title: '离开卡片，跳到对应的原文位置',
          onClick: () => assistantCardLocateRef(ref),
        }, '定位原文'))
      }
      if ((t === 'note' || t === 'annotation') && (S.data.notes || []).some(n => n && n.id === id)) {
        right.push(h('button', {
          class: 'wd-btn wd-btn-sm', type: 'button', dataset: { awCardEdit: '1' }, title: '打开这条笔记的编辑界面',
          onClick: () => { assistantCardClose(); openNoteModal(id) },
        }, '编辑'))
        right.push(h('button', {
          class: 'wd-btn wd-btn-sm', type: 'button', dataset: { awCardOpenLib: '1' }, title: '在素材页打开这条笔记',
          onClick: () => assistantCardRevealInLibrary('note', id),
        }, '在素材中打开'))
      } else if (t === 'ref' || t === 'refFulltext') {
        const key = t === 'ref' ? id : (materialPeekRefForAttachment(id) || {}).key
        if (key) right.push(h('button', {
          class: 'wd-btn wd-btn-sm', type: 'button', dataset: { awCardOpenLib: '1' }, title: '在文献详情里打开',
          onClick: () => assistantCardRevealInLibrary('ref', key),
        }, '在文献中打开'))
      } else if (t === 'chat') {
        right.push(h('button', {
          class: 'wd-btn wd-btn-sm', type: 'button', dataset: { awCardOpenChat: '1' }, title: '切换到这段对话继续',
          onClick: () => { assistantCardClose(); if (S.ui.assistantFull && typeof assistantStudioPickSession === 'function') assistantStudioPickSession(id); else if (typeof assistantStudioOpen === 'function') assistantStudioOpen(id) },
        }, '打开这段对话'))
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
      const kindLabel = ASSISTANT_CARD_REF_LABELS[String(ref.sourceType || '')] || '来源'
      const backLabel = depth > 1 ? '上一个' : (surface === 'studio' ? '返回范围' : '返回对话')
      const onBack = typeof opts.onBack === 'function' ? opts.onBack : assistantCardBack
      const onClose = typeof opts.onClose === 'function' ? opts.onClose : assistantCardClose
      const body = assistantCardBody(ref)
      const foot = assistantCardFooter(ref, opts)
      return h('section', { class: 'wd-aw-card' + (surface === 'studio' ? ' is-studio' : ' is-dock'), dataset: { awRefCard: '1', awCardSurface: surface }, 'aria-label': '引用卡片' },
        h('header', { class: 'wd-aw-card-head' },
          h('button', { class: 'wd-btn wd-btn-sm wd-aw-card-back', type: 'button', dataset: { awCardBack: '1' }, title: backLabel + '（Esc）', onClick: () => onBack() },
            ic('left', 13), h('span', null, backLabel)),
          h('span', { class: 'wd-aw-card-count', title: '右栏卡片栈' }, depth > 1 ? `${kindLabel} · 第 ${depth} 张` : `引用卡片 · ${kindLabel}`),
          h('button', { class: 'wd-iconbtn wd-aw-card-close', type: 'button', dataset: { awCardClose: '1' }, title: '关闭卡片（回到' + (surface === 'studio' ? '范围账本' : '对话') + '）', 'aria-label': '关闭卡片', onClick: () => onClose() },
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
      return h('aside', { class: 'wd-aw-st-right wd-aw-st-cardcol', dataset: { awCol: 'right', awCardCol: '1' }, 'aria-label': '引用卡片' },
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