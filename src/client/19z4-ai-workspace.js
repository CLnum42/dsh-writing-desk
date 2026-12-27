    /** 停靠 / 覆盖层助手面板：有引用卡片时替换为卡片形态（头部「返回对话」或 × 回对话）。 */
    function assistantV2SheetOrCardNode() {
      if (assistantV2State.cardOrigin === 'dock' && Array.isArray(assistantV2State.cardStack) && assistantV2State.cardStack.length) {
        return assistantDockCardSheetNode()
      }
      return assistantV2SheetNode()
    }

    function assistantV2SheetNode() {
      const st = assistantV2State
      const ws = st.workspace
      const session = assistantV2ActiveSession()
      const object = assistantV2CurrentObject()
      let sessionSel = null
      if ((ws.sessions || []).length) {
        sessionSel = h('select', { class: 'wd-aw-select wd-aw-session-select', 'aria-label': '切换助手会话', dataset: { awSessionSelect: '1' }, onChange: e => assistantV2SetActiveSession(e.currentTarget.value) })
        for (const s of ws.sessions) sessionSel.appendChild(h('option', { value: s.id }, `${s.title || '新对话'} · ${(s.messages || []).length} 条`))
        sessionSel.value = ws.activeSessionId || ''
      }
      const head = h('div', { class: 'wd-aw-head' },
        h('div', { class: 'wd-aw-title' }, ic('spark', 15), h('span', null, '助手')),
        sessionSel,
        h('div', { class: 'wd-aw-head-actions' },
          h('button', { class: 'wd-iconbtn wd-aw-new', type: 'button', title: '新会话', 'aria-label': '新会话', dataset: { awNew: '1' }, disabled: !ws || !!st.busy || st.loading, onClick: () => assistantV2NewSession() }, ic('plus', 14)),
          h('button', { class: 'wd-iconbtn wd-aw-close', type: 'button', title: '关闭助手（Esc）', 'aria-label': '关闭助手', dataset: { awClose: '1' }, onClick: () => closeAssistantV2() }, ic('close', 14)),
        ),
      )
      const body = [head]
      if (st.loading && !ws) body.push(h('div', { class: 'wd-aw-state' }, '正在读取助手工作区…'))
      else if (st.error && !ws) body.push(h('div', { class: 'wd-aw-state is-error' },
        h('div', null, '读取助手工作区失败：' + st.error),
        h('button', { class: 'wd-btn wd-btn-sm', type: 'button', onClick: () => { assistantV2FetchWorkspace(S.data.project.id).then(() => render()) } }, '重试'),
      ))
      else if (!ws) body.push(h('div', { class: 'wd-aw-state' }, '助手工作区尚未加载。'))
      else if (!session && st.busy) {
        // 首次点任务（例如 ④「AI 审读」）：会话还没建好但任务已在跑，必须给出进行中状态，不能显示空态引导
        body.push(h('div', { class: 'wd-aw-state wd-aw-state-empty', dataset: { awBusyFirst: '1' } },
          h('div', { class: 'wd-aw-empty-t', role: 'status' }, assistantV2BusyText() || '助手正在处理…'),
          h('div', { class: 'wd-aw-empty-s' }, '任务完成后会在这里出现成果卡，不用再点一次。'),
        ))
      }
      else if (!session) {
        body.push(h('div', { class: 'wd-aw-state wd-aw-state-empty' },
          h('div', { class: 'wd-aw-empty-t' }, '从当前写作步骤开始'),
          h('div', { class: 'wd-aw-empty-s' }, '新建会话会以当前位置为「本次对象」；切换视图不会换会话。'),
          h('div', { class: 'wd-aw-state-actions' },
            h('button', { class: 'wd-btn wd-btn-primary', type: 'button', dataset: { awNewFirst: '1' }, disabled: !!st.busy, onClick: () => assistantV2NewSession() }, ic('plus', 12), '新建会话'),
            h('button', { class: 'wd-btn wd-btn-sm', type: 'button', onClick: () => { assistantV2State.open = false; render() } }, '先不用助手'),
          ),
        ))
      } else {
        const objectOptions = assistantV2ObjectOptions()
        const objectSel = h('select', { class: 'wd-aw-select wd-aw-object-select', 'aria-label': '本次对象', title: '本次对象：决定助手回答时参照的写作范围', dataset: { awObjectSelect: '1' }, onChange: e => {
          const picked = objectOptions.find(o => o.value === e.currentTarget.value)
          if (picked) { assistantV2State.object = picked.object; assistantV2State.notice = ''; render(); if (typeof assistantV2PatchSessionObject === 'function') assistantV2PatchSessionObject(picked.object) }
        } })
        for (const o of objectOptions) objectSel.appendChild(h('option', { value: o.value }, o.label))
        objectSel.value = assistantV2ObjectValue(object)
        // 切了写作步骤之后对象可能还停在上一节 / 全文：给一个一键「用当前」，把本次对象设为当前步骤的默认。
        const defObj = assistantV2DefaultObject()
        const followBtn = defObj && assistantV2ObjectValue(defObj) !== assistantV2ObjectValue(object)
          ? h('button', {
              class: 'wd-iconbtn wd-aw-object-follow', type: 'button', dataset: { awObjectFollow: '1' },
              title: `用当前：把本次对象设为当前步骤的默认（${assistantV2ObjectLabel(defObj)}）`, 'aria-label': '用当前（把本次对象设为当前步骤的默认）',
              onClick: () => { assistantV2State.object = defObj; assistantV2State.notice = ''; render(); if (typeof assistantV2PatchSessionObject === 'function') assistantV2PatchSessionObject(defObj) },
            }, ic('check', 13))
          : null
        body.push(h('div', { class: 'wd-aw-object-bar' },
          h('span', { class: 'wd-aw-kicker' }, '在写'),
          objectSel,
          followBtn,
          h('span', { class: 'grow' }),
          assistantV2MemoryChip(),
        ))
        if (st.busy && st.busy !== 'send' && st.busy !== 'session') {
          body.push(h('div', { class: 'wd-aw-busy', role: 'status' }, ic('refresh', 12), assistantV2BusyText()))
        }
        const list = h('div', { class: 'wd-aw-list', dataset: { awList: '1' } })
        // 本次参考：消息区顶部一条贴顶细行（有回执才出现），点开才是内联面板
        const refsRow = assistantV2RefsRow(session)
        if (refsRow) list.appendChild(refsRow)
        const msgs = Array.isArray(session.messages) ? session.messages : []
        if (!msgs.length) list.appendChild(h('div', { class: 'wd-aw-empty' },
          h('div', { class: 'wd-aw-empty-t' }, '从这个对象开始'),
          h('div', { class: 'wd-aw-suggests' }, ...assistantV2SuggestionButtons()),
          h('div', { class: 'wd-aw-empty-hint' }, '先检索项目材料，只把采用的片段（最多 6 条）交给模型。'),
        ))
        let turnRefs = []
        for (const m of msgs) {
          if (m && m.role === 'user') turnRefs = Array.isArray(m.refs) ? m.refs : []
          const ownRefs = m && m.role === 'assistant' && Array.isArray(m.refs) && m.refs.length ? m.refs : turnRefs
          list.appendChild(assistantV2RenderMessage(m, ownRefs))
        }
        const arts = (ws.artifacts || []).filter(a => a.sessionId === session.id).sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
        if (arts.length) {
          list.appendChild(h('div', { class: 'wd-aw-section-title' }, '成果', h('span', null, `${arts.length} 个`)))
          for (const a of arts) list.appendChild(assistantV2ArtifactCard(a))
        }
        if (st.busy === 'send' || st.busy === 'read') {
          list.appendChild(h('div', { class: 'wd-aw-msg is-assistant is-live', dataset: { awLiveMsg: '1' } },
            h('div', { class: 'wd-aw-text wd-aw-md wd-aw-live-text', title: '正在生成回答' }, st.streamingText || '正在整理回答…'),
          ))
        }
        if (st.busy === 'send') {
          list.appendChild(h('button', {
            class: 'wd-aw-st-jump' + (st.liveStick === false ? ' is-on' : ''), type: 'button', dataset: { awJumpLatest: '1' },
            title: '回到正在生成的最新内容', 'aria-label': '跳到最新',
            onClick: () => assistantV2JumpToLatest(),
          }, '跳到最新 ↓'))
        }
        body.push(list)
        if (assistantV2State.notice) body.push(h('div', { class: 'wd-aw-notice' }, assistantV2State.notice))
        if (assistantV2State.error) body.push(h('div', { class: 'wd-aw-error' }, assistantV2State.error))
        const input = h('textarea', {
          class: 'wd-aw-input', rows: '2', placeholder: '问助手…（输入 @ 选来源）',
          title: 'Enter 发送 · Shift+Enter 换行 · @ 选来源',
          value: assistantV2State.draft || '', dataset: { awInput: '1' }, 'aria-label': '给助手的消息',
          onInput: e => { assistantV2State.draft = e.currentTarget.value; assistantV2AutoGrowInput(e.currentTarget) },
          onKeyDown: e => {
            if (assistantV2AtKeyOpensPicker(e, assistantV2ActiveSession())) return
            if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !e.defaultPrevented) { e.preventDefault(); assistantV2Send() }
          },
        })
        const send = h('button', {
          class: 'wd-btn wd-btn-primary wd-aw-send', type: 'button', dataset: { awSend: '1' },
          disabled: !!(st.busy || assistantV2State.loading), onClick: () => assistantV2Send(),
        }, st.busy ? (st.busy === 'prepare' ? '准备中…' : st.busy === 'send' ? '生成中…' : '处理中…') : '发送')
        body.push(h('div', { class: 'wd-aw-composer' },
          assistantAttachmentChipsNode(),
          input,
          h('div', { class: 'wd-aw-composer-foot' },
            assistantV2TaskMenuButton(session, object),
            assistantSourcePillNode(session, { className: 'wd-aw-overlay-source-pill' }),
            h('span', { class: 'grow' }),
            send,
          ),
        ))
      }
      const overlayForm = !assistantV2DockedRail()
      const resizeHandle = overlayForm ? h('div', {
        class: 'wd-aw-resize', role: 'separator', 'aria-orientation': 'vertical', 'aria-label': '拖动调整助手面板宽度',
        title: '拖动调整宽度；双击恢复默认', tabindex: '0', dataset: { awResize: '1' },
        onPointerdown: e => startAiOverlayResize(e),
        onDblclick: () => { applyAiOverlayWidth(resizeHandle, ASSISTANT_PANE_LIMITS.def) },
        onKeydown: e => onAiOverlayHandleKey(e, resizeHandle),
      }) : null
      const sheetProps = { class: 'wd-aw-sheet', role: 'dialog', 'aria-label': '助手工作区', 'aria-modal': 'false' }
      // 覆盖层宽度走 aiWidth 偏好（与停靠形态共用）；< 640px 时不写 inline 宽度，交给 CSS 的 100vw
      if (overlayForm && (aiOverlayEditable())) sheetProps.style = { width: aiOverlayWidthPx() + 'px' }
      return h('aside', sheetProps, resizeHandle, ...body)
    }

    function renderAssistantWorkspaceLayer() {
      if (!assistantV2Enabled() || S.ui.assistantFull || !assistantV2State.open || !S.data.project) return null
      if (assistantV2State.projectId !== S.data.project.id) return null
      if (assistantV2DockedRail()) return null   // 宽屏时由工作区右栏就地渲染（见 renderAssistantV2DockPane）
      const wrap = h('div', { class: 'wd-aw-layer', dataset: { assistantV2: '1', awDocked: '0' } })
      wrap.appendChild(h('div', { class: 'wd-aw-backdrop', onClick: () => closeAssistantV2() }))
      wrap.appendChild(assistantV2SheetOrCardNode())
      assistantV2WireListScroll()
      return wrap
    }

    /** 宽屏：助手接管右栏（和原来的规划 / 文献 / 注释右栏同一个位置、同一个宽度），不再在右边再长出一栏。 */
    function renderAssistantV2DockPane() {
      if (!assistantV2DockedRail()) return null
      const wrap = h('div', { class: 'wd-aw-layer is-docked is-pane', dataset: { assistantV2: '1', awDocked: '1' }, style: { width: aiPaneWidthPx() + 'px' } }, assistantV2SheetOrCardNode())
      assistantV2WireListScroll()
      return wrap
    }

    function assistantV2RefMessage(session) {
      const msgs = session && Array.isArray(session.messages) ? session.messages : []
      // 「本次参考」只属于最近一条用户消息；更早一轮的 refs 不能冒充本轮回执。
      for (let i = msgs.length - 1; i >= 0; i--) {
        if (!msgs[i] || msgs[i].role !== 'user') continue
        return Array.isArray(msgs[i].refs) ? msgs[i] : null
      }
      return null
    }

    async function assistantV2SaveEvidenceTable() {
      const st = assistantV2State
      if (st.busy || !st.workspace || !S.data.project) return
      const pid = S.data.project.id
      const sameProject = () => !!(S.data.project && S.data.project.id === pid && assistantV2State.projectId === pid)
      const session = assistantV2ActiveSession()
      const msg = assistantV2RefMessage(session)
      const refs = msg ? msg.refs : []
      const included = refs.filter(r => r && r.included === true)
      if (!included.length) { toast('本次回执没有已采用片段，不能保存证据表', 'warn'); return }
      const msgs = session.messages || []
      const at = msgs.indexOf(msg)
      const qMsg = msgs.slice(0, at + 1).reverse().find(m => m && m.role === 'user' && String(m.content || '').trim())
      const question = String(qMsg && qMsg.content || st.lastReceipt && st.lastReceipt.query || '未写问题的证据表').trim()
      const ok = await confirmDialog({
        title: '保存证据表？',
        message: `将把本次检索的 ${included.length} 条已采用片段保存为证据表。另有 ${refs.length - included.length} 条省略片段只记数量，不写成证据。\n\n「关系」先标为「待作者判断」；只新增成果卡，不会修改正文、大纲或材料。`,
        confirmText: '保存证据表',
      })
      if (!ok || !sameProject()) return
      const receipt = st.lastReceipt && st.lastReceipt.query === question ? st.lastReceipt : null
      const rows = included.map((r, i) => ({
        id: `ev_${i + 1}`, claim: question, material: r.excerpt || '',
        source: r.title || r.sourceId || '', locator: r.locator || '', relation: '待作者判断',
        sourceType: r.sourceType || '', sourceId: r.sourceId || '', chunkId: r.chunkId || '', excerptHash: r.excerptHash || '',
      }))
      st.busy = 'evidence'; st.error = ''; st.notice = ''
      render()
      try {
        const created = await createAssistantArtifactRequest(pid, {
            sessionId: session.id, type: 'evidence_table',
            title: `证据表 · ${question.replace(/\s+/g, ' ').slice(0, 24)}`,
            payload: {
              kind: 'evidence_table', query: question, mode: 'keyword-v1',
              indexVersion: receipt ? receipt.indexVersion : '',
              columns: [
                { key: 'claim', label: '观点 / 问题' }, { key: 'material', label: '材料摘录' },
                { key: 'source', label: '来源' }, { key: 'locator', label: '位置' }, { key: 'relation', label: '关系' },
              ],
              rows, candidateCount: refs.length, omittedCount: refs.length - included.length,
              budget: receipt ? receipt.budget : null,
            },
            baseRevision: st.workspace.revision,
        })
        if (!sameProject()) return false
        st.workspace = created.workspace
        st.expandedArtifactId = created.artifact && created.artifact.id || ''
        st.notice = `已保存证据表「${created.artifact && created.artifact.title || question.slice(0, 24)}」：${rows.length} 条采用；未写回正文或材料。`
      } catch (e) {
        if (!sameProject()) return false
        st.error = (e && e.message) || String(e)
        toast('保存证据表失败：' + st.error, 'err')
      } finally {
        if (sameProject() && st.busy === 'evidence') {
          st.busy = ''
          render()
        }
      }
    }

    /* ── B2：钉住参考（会话级 pins，跨轮保留；每轮优先占「采用」预算） ── */
    const ASSISTANT_V2_PINS_LIMIT = 20

    function assistantV2PinList(session) {
      return session && Array.isArray(session.pins) ? session.pins : []
    }

    function assistantV2PinKey(p) {
      return `${(p && p.sourceType) || ''}|${(p && p.sourceId) || ''}|${(p && p.locator) || ''}`
    }

    /** 钉住只存定位信息；全文类保留「PDF 第 N 页」定位，其余不存字符偏移（每轮按当前内容重取开头）。 */
    function assistantV2PinLocatorOf(ref) {
      const m = String((ref && ref.locator) || '').match(/PDF\s*第\s*\d+\s*页/)
      return m ? m[0].replace(/\s+/g, ' ') : ''
    }

    function assistantV2PinFromRef(ref) {
      if (!ref || !ref.sourceType || !ref.sourceId) return null
      if (ref.sourceType === 'refFulltext' || ref.sourceType === 'fileChunk') return null   // 批次 5：已下线的材料类别不再允许钉住
      return { sourceType: ref.sourceType, sourceId: String(ref.sourceId), title: String(ref.title || ''), locator: assistantV2PinLocatorOf(ref) }
    }

    async function assistantV2SavePins(session, pins) {
      const st = assistantV2State
      if (!session || st.busy || !S.data.project || !st.workspace) return false
      const pid = S.data.project.id
      try {
        const r = await updateAssistantSessionRequest(pid, session.id, { pins, baseRevision: st.workspace.revision })
        if (!S.data.project || S.data.project.id !== pid || st.projectId !== pid) return false
        if (r && r.workspace) st.workspace = r.workspace
        render()
        return true
      } catch (e) {
        if (S.data.project && S.data.project.id === pid && st.projectId === pid) toast('保存钉住参考失败：' + ((e && e.message) || String(e)), 'err')
        return false
      }
    }

    async function assistantV2AddPins(session, refs) {
      if (!session) { toast('先发一个问题或新建会话，再钉住参考', 'warn'); return false }
      const cur = assistantV2PinList(session).slice()
      const seen = new Set(cur.map(assistantV2PinKey))
      let added = 0
      let full = false
      for (const ref of (Array.isArray(refs) ? refs : [])) {
        const pin = assistantV2PinFromRef(ref)
        if (!pin) continue
        const key = assistantV2PinKey(pin)
        if (seen.has(key)) continue
        if (cur.length >= ASSISTANT_V2_PINS_LIMIT) { full = true; break }
        seen.add(key)
        cur.push(pin)
        added += 1
      }
      if (!added) {
        toast(full ? `每个会话最多钉住 ${ASSISTANT_V2_PINS_LIMIT} 条参考` : '所选参考已在钉住列表里', 'warn')
        return false
      }
      const ok = await assistantV2SavePins(session, cur)
      if (ok) toast(full ? `已钉住 ${added} 条（已达上限 ${ASSISTANT_V2_PINS_LIMIT} 条，其余未加入）` : `已钉住 ${added} 条参考：之后每轮优先送入`)
      return ok
    }

    async function assistantV2RemovePin(session, pin) {
      if (!session) return false
      const next = assistantV2PinList(session).filter(p => assistantV2PinKey(p) !== assistantV2PinKey(pin))
      const ok = await assistantV2SavePins(session, next)
      if (ok) toast('已移除钉住参考：下一轮不再优先送入')
      return ok
    }

    /** 参考面板顶部「钉住」区：每条 类型 · 标题 · 移除；＋ 添加参考 打开选择器。 */
    function assistantV2PinBox(session) {
      const pins = assistantV2PinList(session)
      const addBtn = h('button', {
        class: 'wd-aw-mini-btn', type: 'button', dataset: { awPinAdd: '1' }, title: '挑选要长期参考的材料',
        onClick: () => assistantV2OpenPinPicker(),
      }, '＋ 添加参考')
      const box = h('div', { class: 'wd-aw-pinbox', dataset: { awPins: '1' } },
        h('div', { class: 'wd-aw-pinbox-head' },
          h('span', { class: 'wd-aw-sec-h' }, `钉住（${pins.length}/${ASSISTANT_V2_PINS_LIMIT}）`),
          addBtn,
        ),
      )
      if (!pins.length) {
        box.appendChild(h('div', { class: 'wd-aw-ref-hint' }, '还没有钉住参考；钉住的材料每轮都会优先送入模型。'))
        return box
      }
      box.appendChild(h('div', { class: 'wd-aw-pinlist' }, ...pins.map(p => h('div', { class: 'wd-aw-pinrow', dataset: { awPin: `${p.sourceType}|${p.sourceId}|${p.locator || ''}` } },
        h('span', { class: 'wd-aw-ref-kind' }, ASSISTANT_V2_REF_LABELS[p.sourceType] || p.sourceType || '来源'),
        h('span', { class: 'wd-aw-pin-title' }, String(p.title || p.sourceId || '未命名') + (p.locator ? ` · ${p.locator}` : '')),
        h('button', {
          class: 'wd-aw-ref-locate', type: 'button', dataset: { awPinRemove: `${p.sourceType}|${p.sourceId}|${p.locator || ''}` }, title: '移除后下一轮起不再优先送入',
          onClick: e => { if (e && e.stopPropagation) e.stopPropagation(); assistantV2RemovePin(session, p) },
        }, '移除'),
      ))))
      return box
    }

    /** 可钉住的候选（来自客户端已加载的项目数据：章节正文 / 章节规划 / 笔记来源（含批注笔记）/ 文献）。 */
    function assistantV2PinCandidates() {
      const out = []
      const seen = new Set()
      const push = (type, id, title, hint) => {
        const key = `${type}|${id}`
        if (!id || seen.has(key)) return
        seen.add(key)
        out.push({ sourceType: type, sourceId: String(id), title: String(title || '未命名'), locator: '', hint: hint || '' })
      }
      const nodes = S.data.outline || []
      const flat = flattenOutline(nodes)
      const titleMap = assistantMaterialClientTitleMap()
      const titleOf = (kind, id, fallback) => materialTitleOf(titleMap, kind, id, fallback)
      for (const item of flat) {
        const node = item && item.node
        if (!node || !node.id) continue
        if (String(node.draft || '').trim()) push('chapter', node.id, titleOf('chapter', node.id, node.title || '未命名章节'), '章节正文')
        if (String(node.plan || '').trim() || (node.planDoc && node.planDoc.type === 'doc')) push('plan', node.id, '规划 · ' + titleOf('plan', node.id, node.title || '未命名章节'), '章节规划')
      }
      for (const n of (S.data.notes || [])) {
        if (!n || !n.id || !assistantSourceNoteEligible(n)) continue
        push('note', n.id, titleOf('note', n.id, n.title || '未命名笔记'), n.kind === 'zotero-annotations' ? '文献批注' : '笔记')
      }
      for (const r of (S.data.refs || [])) {
        if (!r || !r.key || r.status === 'missing') continue
        push('ref', r.key, titleOf('ref', r.key, r.title || '未命名文献'), '文献')
      }
      return out
    }

    function assistantV2OpenPinPicker() {
      if (!S.data.project) return
      const session = assistantV2ActiveSession()
      if (!session) { toast('先发一个问题或新建会话，再钉住参考', 'warn'); return }
      const existing = new Set(assistantV2PinList(session).map(assistantV2PinKey))
      const room = Math.max(0, ASSISTANT_V2_PINS_LIMIT - existing.size)
      const all = assistantV2PinCandidates()
      const qIn = h('input', { class: 'wd-input', type: 'search', placeholder: '搜索章节 / 笔记 / 文献标题…', dataset: { awPinSearch: '1' }, 'aria-label': '搜索要钉住的参考' })
      const listBox = h('div', { class: 'wd-aw-pinpicker-list', dataset: { awPinList: '1' } })
      const picked = new Map()
      const paint = () => {
        const q = String(qIn.value || '').trim().toLowerCase()
        const rows = all.filter(x => {
          if (existing.has(`${x.sourceType}|${x.sourceId}|`)) return false
          if (!q) return true
          return `${x.title} ${x.hint} ${x.sourceId}`.toLowerCase().includes(q)
        }).slice(0, 80)
        listBox.replaceChildren(...(rows.length ? rows.map(x => {
          const key = `${x.sourceType}|${x.sourceId}`
          const ck = h('input', { type: 'checkbox', checked: picked.has(key), dataset: { awPinPick: key } })
          ck.addEventListener('change', () => { if (ck.checked) picked.set(key, x); else picked.delete(key) })
          return h('label', { class: 'wd-aw-pinpick-row' }, ck,
            h('span', { class: 'wd-aw-ref-kind' }, x.hint),
            h('span', { class: 'wd-aw-pinpick-title' }, x.title))
        }) : [h('div', { class: 'wd-aw-muted' }, q ? '没有匹配的可钉住材料' : '项目里还没有可钉住的材料')]))
      }
      qIn.addEventListener('input', paint)
      paint()
      const saveBtn = h('button', { class: 'wd-btn wd-btn-primary', type: 'button', dataset: { awPinSave: '1' }, onClick: async () => {
        const refs = [...picked.values()]
        if (!refs.length) { toast('先勾选要钉住的参考', 'warn'); return }
        saveBtn.disabled = true
        const ok = await assistantV2AddPins(session, refs)
        saveBtn.disabled = false
        if (ok) closeModal()
      } }, '钉住所选')
      showModal({
        title: '添加钉住参考', width: 640,
        content: h('div', { class: 'wd-aw-memory-dialog' },
          h('div', { class: 'wd-data-sub' }, `钉住的参考每轮优先送入模型；已钉 ${existing.size} 条，还可添加 ${room} 条。`),
          qIn, listBox),
        footer: [h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, '取消'), saveBtn],
      })
    }

    /**
     * B1-4：本次参考收进消息区顶部一条贴顶细行（无回执时不显示）：
     *   「已读 2 段 · 1,200 字 · 省略 1 ▾」→ 点开展开内联面板（逐条编号与正文 [R#] 一致 / 存为证据表）。
     */
    function assistantV2RefsRow(session) {
      const latest = assistantV2RefMessage(session)
      if (!latest) return null
      const refs = Array.isArray(latest.refs) ? latest.refs : []
      const included = refs.filter(r => r && r.included === true)
      const omitted = refs.length - included.length
      const chars = included.reduce((n, r) => n + (Number(r.chars) || 0), 0)
      const expanded = !!assistantV2State.refsOpen
      const pinCount = included.filter(r => r && r.origin === 'pin').length
      const main = refs.length
        ? `已读 ${included.length} 段 · ${chars} 字${pinCount ? ` · 钉住 ${pinCount}` : ''}${omitted ? ` · 省略 ${omitted}` : ''}`
        : '本次未命中 · 0 条'
      const row = h('div', { class: 'wd-aw-refrow' + (expanded ? ' is-open' : ''), dataset: { awRefs: '1' } },
        h('button', {
          class: 'wd-aw-refrow-toggle', type: 'button', dataset: { awRefsToggle: '1' }, 'aria-expanded': expanded ? 'true' : 'false',
          title: '本次模型使用的参考来源',
          onClick: () => { assistantV2State.refsOpen = !assistantV2State.refsOpen; render() },
        },
          h('span', { class: 'wd-aw-refrow-main' }, main),
          h('span', { class: 'wd-aw-refrow-caret', 'aria-hidden': 'true' }, expanded ? '▴' : '▾'),
        ),
      )
      if (!expanded) return row
      const panel = h('div', { class: 'wd-aw-refrow-panel', dataset: { awRefsPanel: '1' } })
      panel.appendChild(assistantV2PinBox(session))
      if (refs.length) {
        const citeNos = assistantV2RefCiteNumbers(refs)
        panel.appendChild(h('div', { class: 'wd-aw-ref-list' }, ...refs.map((r, i) => assistantV2RefNode(r, citeNos[i]))))
        panel.appendChild(h('div', { class: 'wd-aw-ref-actions' },
          h('span', { class: 'wd-aw-ref-hint' }, '标「未发送」的候选未进入模型。'),
          included.length ? h('button', {
            class: 'wd-aw-evidence-btn', type: 'button', dataset: { awEvidence: '1' }, disabled: !!assistantV2State.busy,
            onClick: e => { try { e.preventDefault(); e.stopPropagation() } catch { /* ignore */ } assistantV2SaveEvidenceTable() },
          }, '存为证据表') : null,
        ))
      } else {
        panel.appendChild(h('div', { class: 'wd-aw-ref-hint' }, '本地未命中材料，未调用模型，也不会凑答案。'))
      }
      row.appendChild(panel)
      return row
    }

    /** 输入框随内容自动增高（最多约 6 行 / 160px）；非浏览器环境忽略。 */
    function assistantV2AutoGrowInput(el) {
      if (!el || !el.style) return
      try {
        el.style.height = 'auto'
        const hgt = Math.min(160, Math.max(40, Number(el.scrollHeight) || 40))
        el.style.height = hgt + 'px'
      } catch { /* ignore */ }
    }
