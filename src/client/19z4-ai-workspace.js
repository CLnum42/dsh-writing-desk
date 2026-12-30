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
        sessionSel = h('select', { class: 'wd-aw-select wd-aw-session-select', 'aria-label': tr('awsp.switchAssistantChat'), dataset: { awSessionSelect: '1' }, onChange: e => assistantV2SetActiveSession(e.currentTarget.value) })
        for (const s of ws.sessions) sessionSel.appendChild(h('option', { value: s.id }, tr('awsp.sessionOptionLabel', { title: s.title || tr('awsp.newChatDefaultLabel'), n: (s.messages || []).length })))
        sessionSel.value = ws.activeSessionId || ''
      }
      const head = h('div', { class: 'wd-aw-head' },
        h('div', { class: 'wd-aw-title' }, ic('spark', 15), h('span', null, tr('shell.assistantLabel'))),
        sessionSel,
        h('div', { class: 'wd-aw-head-actions' },
          h('button', { class: 'wd-iconbtn wd-aw-new', type: 'button', title: tr('awsp.newChat'), 'aria-label': tr('awsp.newChat'), dataset: { awNew: '1' }, disabled: !ws || !!st.busy || st.loading, onClick: () => assistantV2NewSession() }, ic('plus', 14)),
          h('button', { class: 'wd-iconbtn wd-aw-close', type: 'button', title: tr('awsp.closeAssistantEsc'), 'aria-label': tr('awsp.closeAssistant'), dataset: { awClose: '1' }, onClick: () => closeAssistantV2() }, ic('close', 14)),
        ),
      )
      const body = [head]
      if (st.loading && !ws) body.push(h('div', { class: 'wd-aw-state' }, tr('awsp.loadingAssistantWorkspace')))
      else if (st.error && !ws) body.push(h('div', { class: 'wd-aw-state is-error' },
        h('div', null, (tr('awsp.failedReadAssistantWorkspace') + (st.error))),
        h('button', { class: 'wd-btn wd-btn-sm', type: 'button', onClick: () => { assistantV2FetchWorkspace(S.data.project.id).then(() => render()) } }, tr('ai.retry')),
      ))
      else if (!ws) body.push(h('div', { class: 'wd-aw-state' }, tr('awsp.assistantWorkspaceIsNotLoaded')))
      else if (!session && st.busy) {
        // 首次点任务（例如 ④「AI 审读」）：会话还没建好但任务已在跑，必须给出进行中状态，不能显示空态引导
        body.push(h('div', { class: 'wd-aw-state wd-aw-state-empty', dataset: { awBusyFirst: '1' } },
          h('div', { class: 'wd-aw-empty-t', role: 'status' }, assistantV2BusyText() || tr('awsp.assistantIsWorking')),
          h('div', { class: 'wd-aw-empty-s' }, tr('awsp.resultCardWillAppearHere')),
        ))
      }
      else if (!session) {
        body.push(h('div', { class: 'wd-aw-state wd-aw-state-empty' },
          h('div', { class: 'wd-aw-empty-t' }, tr('awsp.startCurrentWritingStep')),
          h('div', { class: 'wd-aw-empty-s' }, tr('awsp.newChatUsesCurrentLocation')),
          h('div', { class: 'wd-aw-state-actions' },
            h('button', { class: 'wd-btn wd-btn-primary', type: 'button', dataset: { awNewFirst: '1' }, disabled: !!st.busy, onClick: () => assistantV2NewSession() }, ic('plus', 12), tr('awsp.newChat2')),
            h('button', { class: 'wd-btn wd-btn-sm', type: 'button', onClick: () => { assistantV2State.open = false; render() } }, tr('awsp.skipAssistant')),
          ),
        ))
      } else {
        const objectOptions = assistantV2ObjectOptions()
        const objectSel = h('select', { class: 'wd-aw-select wd-aw-object-select', 'aria-label': tr('awsp.thisTurnSObject2'), title: tr('awsp.thisTurnSObjectWriting'), dataset: { awObjectSelect: '1' }, onChange: e => {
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
              title: tr('awsp.useCurrentObjectDefaultTitle', { label: assistantV2ObjectLabel(defObj) }), 'aria-label': tr('awsp.useCurrentSetThisTurn'),
              onClick: () => { assistantV2State.object = defObj; assistantV2State.notice = ''; render(); if (typeof assistantV2PatchSessionObject === 'function') assistantV2PatchSessionObject(defObj) },
            }, ic('check', 13))
          : null
        body.push(h('div', { class: 'wd-aw-object-bar' },
          h('span', { class: 'wd-aw-kicker' }, tr('awsp.writing')),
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
          h('div', { class: 'wd-aw-empty-t' }, tr('awsp.startThisObject')),
          h('div', { class: 'wd-aw-suggests' }, ...assistantV2SuggestionButtons()),
          h('div', { class: 'wd-aw-empty-hint' }, tr('awsp.searchProjectMaterialsFirstSend')),
        ))
        let turnRefs = []
        for (const m of msgs) {
          if (m && m.role === 'user') turnRefs = Array.isArray(m.refs) ? m.refs : []
          const ownRefs = m && m.role === 'assistant' && Array.isArray(m.refs) && m.refs.length ? m.refs : turnRefs
          list.appendChild(assistantV2RenderMessage(m, ownRefs))
        }
        const arts = (ws.artifacts || []).filter(a => a.sessionId === session.id).sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
        if (arts.length) {
          list.appendChild(h('div', { class: 'wd-aw-section-title' }, tr('awsp.artifactFallback'), h('span', null, (tr('awsp.message', { v: (arts.length) })))))
          for (const a of arts) list.appendChild(assistantV2ArtifactCard(a))
        }
        if (st.busy === 'send' || st.busy === 'read') {
          list.appendChild(h('div', { class: 'wd-aw-msg is-assistant is-live', dataset: { awLiveMsg: '1' } },
            h('div', { class: 'wd-aw-text wd-aw-md wd-aw-live-text', title: tr('awsp.generatingAnswer') }, st.streamingText || tr('awsp.organizingAnswer')),
          ))
        }
        list.appendChild(h('button', {
          class: 'wd-aw-st-jump' + (st.liveStick === false ? ' is-on' : ''), type: 'button', dataset: { awJumpLatest: '1' },
          title: st.busy === 'send' ? tr('awsp.backLatestContentBeingGenerated') : tr('awsp.backLatestAnswer'), 'aria-label': tr('awsp.jumpLatest'),
          onClick: () => assistantV2JumpToLatest(),
        }, tr('awsp.jumpLatest2')))
        body.push(list)
        if (assistantV2State.notice) body.push(h('div', { class: 'wd-aw-notice' }, assistantV2State.notice))
        if (assistantV2State.error) body.push(h('div', { class: 'wd-aw-error' }, assistantV2State.error))
        const input = h('textarea', {
          class: 'wd-aw-input', rows: '2', placeholder: tr('awsp.askAssistantTypePickSources'),
          title: tr('awsp.enterSendShiftEnterNew'),
          value: assistantV2State.draft || '', dataset: { awInput: '1' }, 'aria-label': tr('awsp.messageAssistant'),
          onInput: e => { assistantV2State.draft = e.currentTarget.value; assistantV2AutoGrowInput(e.currentTarget) },
          onKeyDown: e => {
            if (assistantV2AtKeyOpensPicker(e, assistantV2ActiveSession())) return
            if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !e.defaultPrevented) { e.preventDefault(); assistantV2Send() }
          },
        })
        const send = h('button', {
          class: 'wd-btn wd-btn-primary wd-aw-send', type: 'button', dataset: { awSend: '1' },
          disabled: !!(st.busy || assistantV2State.loading), onClick: () => assistantV2Send(),
        }, st.busy ? (st.busy === 'prepare' ? tr('awsp.preparing') : st.busy === 'send' ? tr('lib.detail.generating') : tr('awsp.working')) : tr('awsp.send'))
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
        class: 'wd-aw-resize', role: 'separator', 'aria-orientation': 'vertical', 'aria-label': tr('awsp.dragResizeAssistantPanel'),
        title: tr('awsp.dragResizeDoubleClickReset'), tabindex: '0', dataset: { awResize: '1' },
        onPointerdown: e => startAiOverlayResize(e),
        onDblclick: () => { applyAiOverlayWidth(resizeHandle, ASSISTANT_PANE_LIMITS.def) },
        onKeydown: e => onAiOverlayHandleKey(e, resizeHandle),
      }) : null
      const sheetProps = { class: 'wd-aw-sheet', role: 'dialog', 'aria-label': tr('awsp.assistantWorkspace'), 'aria-modal': 'false' }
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
      const wrap = h('div', { class: 'wd-aw-layer is-docked is-pane', dataset: { assistantV2: '1', awDocked: '1' }, style: { width: paneWidthPx('right') + 'px' } }, assistantV2SheetOrCardNode())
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
      if (!included.length) { toast(tr('awsp.thisReceiptHasNoAdopted'), 'warn'); return }
      const msgs = session.messages || []
      const at = msgs.indexOf(msg)
      const qMsg = msgs.slice(0, at + 1).reverse().find(m => m && m.role === 'user' && String(m.content || '').trim())
      const question = String(qMsg && qMsg.content || st.lastReceipt && st.lastReceipt.query || tr('awsp.evidenceTableWithoutQuestions')).trim()
      const ok = await confirmDialog({
        title: tr('awsp.saveEvidenceTable'),
        message: tr('awsp.saveEvidenceConfirmMessage', { n: included.length, omitted: refs.length - included.length }),
        confirmText: tr('awsp.saveEvidenceTable2'),
      })
      if (!ok || !sameProject()) return
      const receipt = st.lastReceipt && st.lastReceipt.query === question ? st.lastReceipt : null
      const rows = included.map((r, i) => ({
        id: `ev_${i + 1}`, claim: question, material: r.excerpt || '',
        source: r.title || r.sourceId || '', locator: r.locator || '', relation: AI_EVIDENCE_DEFAULT_RELATION,
        sourceType: r.sourceType || '', sourceId: r.sourceId || '', chunkId: r.chunkId || '', excerptHash: r.excerptHash || '',
      }))
      st.busy = 'evidence'; st.error = ''; st.notice = ''
      render()
      try {
        const created = await createAssistantArtifactRequest(pid, {
            sessionId: session.id, type: 'evidence_table',
            title: buildAssistantEvidenceTableArtifactTitle(question),
            payload: {
              kind: 'evidence_table', query: question, mode: 'keyword-v1',
              indexVersion: receipt ? receipt.indexVersion : '',
              columns: buildAssistantEvidenceTableColumns(),
              rows, candidateCount: refs.length, omittedCount: refs.length - included.length,
              budget: receipt ? receipt.budget : null,
            },
            baseRevision: st.workspace.revision,
        })
        if (!sameProject()) return false
        st.workspace = created.workspace
        st.expandedArtifactId = created.artifact && created.artifact.id || ''
        st.notice = tr('awsp.evidenceSavedNotice', { title: (created.artifact && created.artifact.title) || question.slice(0, 24), n: rows.length })
      } catch (e) {
        if (!sameProject()) return false
        st.error = (e && e.message) || String(e)
        toast(tr('awsp.failedSaveEvidenceTable') + st.error, 'err')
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
        if (S.data.project && S.data.project.id === pid && st.projectId === pid) toast(tr('awsp.failedSavePinnedReferences') + ((e && e.message) || String(e)), 'err')
        return false
      }
    }

    async function assistantV2AddPins(session, refs) {
      if (!session) { toast(tr('awsp.sendQuestionStartChatFirst'), 'warn'); return false }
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
        toast(full ? tr('awsp.pinLimitToast', { max: ASSISTANT_V2_PINS_LIMIT }) : tr('awsp.selectedReferenceIsAlreadyPinned'), 'warn')
        return false
      }
      const ok = await assistantV2SavePins(session, cur)
      if (ok) toast(full ? tr('awsp.pinnedPartialToast', { added, max: ASSISTANT_V2_PINS_LIMIT }) : tr('awsp.pinnedAllToast', { added }))
      return ok
    }

    async function assistantV2RemovePin(session, pin) {
      if (!session) return false
      const next = assistantV2PinList(session).filter(p => assistantV2PinKey(p) !== assistantV2PinKey(pin))
      const ok = await assistantV2SavePins(session, next)
      if (ok) toast(tr('awsp.removedPinnedReferenceItWill'))
      return ok
    }

    /** 参考面板顶部「钉住」区：每条 类型 · 标题 · 移除；＋ 添加参考 打开选择器。 */
    function assistantV2PinBox(session) {
      const pins = assistantV2PinList(session)
      const addBtn = h('button', {
        class: 'wd-aw-mini-btn', type: 'button', dataset: { awPinAdd: '1' }, title: tr('awsp.pickMaterialsLongTermReference'),
        onClick: () => assistantV2OpenPinPicker(),
      }, tr('awsp.addReference'))
      const box = h('div', { class: 'wd-aw-pinbox', dataset: { awPins: '1' } },
        h('div', { class: 'wd-aw-pinbox-head' },
          h('span', { class: 'wd-aw-sec-h' }, tr('awsp.pinnedHeaderCount', { n: pins.length, max: ASSISTANT_V2_PINS_LIMIT })),
          addBtn,
        ),
      )
      if (!pins.length) {
        box.appendChild(h('div', { class: 'wd-aw-ref-hint' }, tr('awsp.noPinnedReferencesYetPinned')))
        return box
      }
      box.appendChild(h('div', { class: 'wd-aw-pinlist' }, ...pins.map(p => h('div', { class: 'wd-aw-pinrow', dataset: { awPin: `${p.sourceType}|${p.sourceId}|${p.locator || ''}` } },
        h('span', { class: 'wd-aw-ref-kind' }, assistantV2RefKindLabel(p.sourceType)),
        h('span', { class: 'wd-aw-pin-title' }, tr('settings.message', { part: (String(p.title || p.sourceId || tr('export.untitled')) + (p.locator ? ` · ${p.locator}` : '')) })),
        h('button', {
          class: 'wd-aw-ref-locate', type: 'button', dataset: { awPinRemove: `${p.sourceType}|${p.sourceId}|${p.locator || ''}` }, title: tr('awsp.afterRemovalItWillNot'),
          onClick: e => { if (e && e.stopPropagation) e.stopPropagation(); assistantV2RemovePin(session, p) },
        }, tr('awsp.remove')),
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
        out.push({ sourceType: type, sourceId: String(id), title: String(title || tr('export.untitled')), locator: '', hint: hint || '' })
      }
      const nodes = S.data.outline || []
      const flat = flattenOutline(nodes)
      const titleMap = assistantMaterialClientTitleMap()
      const titleOf = (kind, id, fallback) => materialTitleOf(titleMap, kind, id, fallback)
      for (const item of flat) {
        const node = item && item.node
        if (!node || !node.id) continue
        if (String(node.draft || '').trim()) push('chapter', node.id, titleOf('chapter', node.id, node.title || tr('lib.material.untitledSection')), tr('awsp.readKindChapter'))
        if (String(node.plan || '').trim() || (node.planDoc && node.planDoc.type === 'doc')) push('plan', node.id, tr('awsp.plan') + titleOf('plan', node.id, node.title || tr('lib.material.untitledSection')), tr('awsp.readKindPlan'))
      }
      for (const n of (S.data.notes || [])) {
        if (!n || !n.id || !assistantSourceNoteEligible(n)) continue
        push('note', n.id, titleOf('note', n.id, n.title || tr('outline.untitledNote')), n.kind === 'zotero-annotations' ? tr('lib.material.referenceAnnotations') : tr('lib.import.notes'))
      }
      for (const r of (S.data.refs || [])) {
        if (!r || !r.key || r.status === 'missing') continue
        push('ref', r.key, titleOf('ref', r.key, r.title || tr('lib.material.untitledReference')), tr('lib.material.references'))
      }
      return out
    }

    function assistantV2OpenPinPicker() {
      if (!S.data.project) return
      const session = assistantV2ActiveSession()
      if (!session) { toast(tr('awsp.sendQuestionStartChatFirst'), 'warn'); return }
      const existing = new Set(assistantV2PinList(session).map(assistantV2PinKey))
      const room = Math.max(0, ASSISTANT_V2_PINS_LIMIT - existing.size)
      const all = assistantV2PinCandidates()
      const qIn = h('input', { class: 'wd-input', type: 'search', placeholder: tr('awsp.searchSectionNoteReferenceTitle'), dataset: { awPinSearch: '1' }, 'aria-label': tr('awsp.searchReferencesPin') })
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
        }) : [h('div', { class: 'wd-aw-muted' }, q ? tr('awsp.noMatchingPinAbleMaterials') : tr('awsp.noPinAbleMaterialsProject'))]))
      }
      qIn.addEventListener('input', paint)
      paint()
      const saveBtn = h('button', { class: 'wd-btn wd-btn-primary', type: 'button', dataset: { awPinSave: '1' }, onClick: async () => {
        const refs = [...picked.values()]
        if (!refs.length) { toast(tr('awsp.firstSelectReferencesPin'), 'warn'); return }
        saveBtn.disabled = true
        const ok = await assistantV2AddPins(session, refs)
        saveBtn.disabled = false
        if (ok) closeModal()
      } }, tr('awsp.pinSelected'))
      showModal({
        title: tr('awsp.addPinnedReference'), width: 640,
        content: h('div', { class: 'wd-aw-memory-dialog' },
          h('div', { class: 'wd-data-sub' }, tr('awsp.pinDialogIntro', { pinned: existing.size, room })),
          qIn, listBox),
        footer: [h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, tr('common.cancel')), saveBtn],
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
        ? tr('awsp.readRefsSummaryBase', { n: included.length, chars })
          + (pinCount ? tr('awsp.readRefsPinnedSuffix', { n: pinCount }) : '')
          + (omitted ? tr('awsp.readRefsOmittedSuffix', { n: omitted }) : '')
        : tr('awsp.noHitsThisTimeItems')
      const row = h('div', { class: 'wd-aw-refrow' + (expanded ? ' is-open' : ''), dataset: { awRefs: '1' } },
        h('button', {
          class: 'wd-aw-refrow-toggle', type: 'button', dataset: { awRefsToggle: '1' }, 'aria-expanded': expanded ? 'true' : 'false',
          title: tr('awsp.referenceSourcesUsedModelThis'),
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
          h('span', { class: 'wd-aw-ref-hint' }, tr('awsp.candidatesMarkedNotSentDid')),
          included.length ? h('button', {
            class: 'wd-aw-evidence-btn', type: 'button', dataset: { awEvidence: '1' }, disabled: !!assistantV2State.busy,
            onClick: e => { try { e.preventDefault(); e.stopPropagation() } catch { /* ignore */ } assistantV2SaveEvidenceTable() },
          }, tr('awsp.saveTable')) : null,
        ))
      } else {
        panel.appendChild(h('div', { class: 'wd-aw-ref-hint' }, tr('awsp.noLocalMatchesModelNot')))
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
