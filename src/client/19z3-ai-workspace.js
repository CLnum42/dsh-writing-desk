    function assistantV2ChapterPlanDetail(art, payload) {
      const text = String(payload.text || '')
      return h('div', { class: 'wd-aw-art-empty' },
        h('div', { class: 'wd-aw-plan-text' }, text.slice(0, 4000) + (text.length > 4000 ? '\n…（后续见成果记录）' : '')),
        h('div', { class: 'wd-aw-art-actions' },
          h('button', {
            class: 'wd-aw-mini-btn', type: 'button', dataset: { awMakePlanProposal: '1' }, disabled: !!assistantV2State.busy,
            onClick: () => assistantV2MakePlanProposal(art),
          }, '生成规划写入提案'),
          h('span', { class: 'wd-aw-muted' }, '先生成可审阅的写入提案；确认前不改规划。'),
        ),
      )
    }

    function assistantV2ResponsePlanDetail(art, payload) {
      const tasks = Array.isArray(payload.tasks) ? payload.tasks : []
      const letter = String(payload.letter || '')
      const doneCount = tasks.filter(t => t && t.status === 'done').length
      return h('div', { class: 'wd-aw-response-plan', dataset: { awResponsePlan: '1' } },
        h('div', { class: 'wd-aw-muted' }, `审稿意见 ${String(payload.comments || '').length} 字 → ${tasks.length} 条任务 · 已完成 ${doneCount}/${tasks.length}。回应稿是待作者核对的草稿；它不会改正文，也不代表所列修改已完成。`),
        h('div', { class: 'wd-aw-response-tasks' }, ...tasks.map((task, i) => {
          const done = !!(task && task.status === 'done')
          return h('div', { class: 'wd-aw-art-issue' + (done ? ' is-done' : ''), dataset: { awResponseTask: String(i) } },
            h('div', { class: 'wd-aw-art-issue-head' },
              h('span', { class: 'wd-aw-art-tag' }, `任务 ${i + 1}`),
              h('span', { class: 'wd-aw-item-state ' + (done ? 'is-done' : 'is-pending') }, done ? '已完成' : '待处理'),
              h('button', {
                class: 'wd-aw-mini-btn', type: 'button', dataset: { awResponseTaskToggle: String(i) },
                disabled: !!assistantV2State.busy,
                onClick: () => assistantV2SetResponseTaskStatus(art, i, done ? 'pending' : 'done'),
              }, done ? '标为待办' : '标为完成'),
            ),
            h('div', null, String(task.text || '').slice(0, 3000)),
          )
        })),
        h('div', { class: 'wd-aw-art-actions' },
          h('button', {
            class: 'wd-aw-mini-btn', type: 'button', dataset: { awResponseLetter: '1' },
            disabled: !!assistantV2State.busy, onClick: () => assistantV2GenerateResponseLetter(art),
          }, letter ? '重新生成回应稿' : '生成回应稿'),
          h('span', { class: 'wd-aw-muted' }, letter ? '只替换本成果里的回应稿草稿，不改正文。' : '先生成一份可编辑的回应稿草稿。'),
        ),
        letter ? h('div', { class: 'wd-aw-response-letter wd-aw-plan-text' }, letter) : null,
      )
    }

    function assistantV2ResearchArtifactDetail(payload) {
      const points = Array.isArray(payload.points) ? payload.points : []
      const label = payload.kind === 'research_gap' ? '研究缺口' : '理论框架比较'
      return h('div', { class: 'wd-aw-research-artifact', dataset: { awResearchArtifact: payload.kind || '1' } },
        h('div', { class: 'wd-aw-muted' }, `问题：${String(payload.question || '').slice(0, 500)}`),
        points.length ? h('ol', { class: 'wd-aw-research-points' }, ...points.map(p => h('li', null, String(p).slice(0, 1200)))) : null,
        h('div', { class: 'wd-aw-plan-text' }, String(payload.answer || '').slice(0, 8000) + (String(payload.answer || '').length > 8000 ? '\n…（后续见成果记录）' : '')),
        h('div', { class: 'wd-aw-muted' }, `${label}由当前模型基于本轮检索回执生成，需作者核对；不是确定事实，不自动当证据或改正文。`),
      )
    }

    function assistantV2ArtifactDetail(art) {
      const payload = art.payload || {}
      if (payload.kind === 'evidence_table') return assistantV2EvidenceTableDetail(payload)
      if (art.type === 'response_plan') return assistantV2ResponsePlanDetail(art, payload)
      if (art.type === 'review_report' && typeof payload.kind === 'string' && payload.kind.endsWith('_audit')) return assistantV2ReviewReportDetail(art, payload)
      if (art.type === 'revision_proposal') return assistantV2RevisionProposalDetail(art, payload)
      if (art.type === 'material_digest') return assistantP2DigestDetail(art, payload)
      if (art.type === 'relation_map') return assistantP2RelationDetail(art, payload)
      if (art.type === 'structure_proposal' && payload.kind === 'chapter_structure') return assistantP2StructureDetail(art, payload)
      if (art.type === 'work_draft') return assistantP2WorkDraftDetail(art, payload)
      if (payload.kind === 'chapter_plan') return assistantV2ChapterPlanDetail(art, payload)
      if (payload.kind === 'research_gap' || payload.kind === 'framework_compare') return assistantV2ResearchArtifactDetail(payload)
      if (payload.kind === 'web_search') return assistantV2WebSearchDetail(payload)
      const issues = Array.isArray(payload.issues) ? payload.issues : []
      if (!issues.length) {
        const summary = payload.summary || payload.text || ''
        return h('div', { class: 'wd-aw-art-empty' },
          summary && payload.text
            ? h('div', { class: 'wd-aw-plan-text' }, String(summary).slice(0, 4000) + (String(summary).length > 4000 ? '\n…（后续见成果记录）' : ''))
            : (summary || '这个成果目前是空壳。'),
        )
      }
      const rows = issues.slice(0, 6).map((issue, i) => h('div', { class: 'wd-aw-art-issue' },
        h('div', { class: 'wd-aw-art-issue-head' },
          h('span', { class: 'wd-aw-art-tag' }, issue.label || issue.categoryLabel || issue.kind || issue.category || '问题'),
          h('span', null, issue.chapterTitle || issue.title || ''),
        ),
        issue.quote ? h('div', { class: 'wd-aw-art-quote' }, String(issue.quote).slice(0, 240)) : null,
        issue.problem ? h('div', null, issue.problem) : null,
        issue.suggestion ? h('div', { class: 'wd-aw-art-sug' }, '建议：' + issue.suggestion) : null,
      ))
      return h('div', { class: 'wd-aw-art-issues' }, ...rows)
    }

    function assistantV2ArtifactCard(art) {
      const open = assistantV2State.expandedArtifactId === art.id
      const issues = art.payload && Array.isArray(art.payload.issues) ? art.payload.issues : []
      const evidenceRows = art.payload && Array.isArray(art.payload.rows) ? art.payload.rows : null
      const displayStatus = assistantV2ArtifactStatus(art)
      const itemCount = Array.isArray(art.items) ? art.items.length : 0
      const openLabel = open ? '收起' : '展开'
      return h('div', { class: 'wd-aw-artifact' + (open ? ' is-open' : ''), dataset: { awArtifact: art.id } },
        h('button', {
          class: 'wd-aw-art-head', type: 'button', 'aria-expanded': String(open), dataset: { awArtifactToggle: art.id },
          onClick: () => { assistantV2State.expandedArtifactId = open ? '' : art.id; assistantV2State.scrollTop = assistantV2State.scrollTop || 0; render() },
        },
          h('span', { class: 'wd-aw-art-ic' }, ic('spark', 13)),
          h('span', { class: 'wd-aw-art-title' }, art.title || ASSISTANT_V2_ARTIFACT_LABELS[art.type] || '成果'),
          h('span', { class: 'wd-aw-art-state is-' + displayStatus }, ASSISTANT_V2_ARTIFACT_STATUS_LABELS[displayStatus] || displayStatus || '待审阅'),
          h('span', { class: 'wd-aw-art-count' }, issues.length ? `${issues.length} 项` : evidenceRows ? `${evidenceRows.length} 条证据` : art.type === 'revision_proposal' && itemCount ? `${itemCount} 条提案` : ((art.type === 'research_gap' || art.type === 'framework_compare') && art.payload && Array.isArray(art.payload.points) ? `${art.payload.points.length} 条要点` : (art.type === 'web_search' && art.payload && Array.isArray(art.payload.results) ? `${art.payload.results.length} 条结果` : (ASSISTANT_V2_ARTIFACT_LABELS[art.type] || '成果')))),
          h('span', { class: 'wd-aw-art-open' }, openLabel),
        ),
        open ? h('div', { class: 'wd-aw-art-body' },
          h('div', { class: 'wd-aw-muted' }, art.payload && art.payload.kind === 'evidence_table'
            ? `来源：关键词检索 v1 的真实回执 · ${art.payload.indexVersion || '索引版本未记录'} · 不改正文 · R4 成果卡`
            : art.type === 'response_plan'
              ? '来源：审稿意见 → 任务 → 回应稿 · 模型草稿，需作者核对 · P3'
              : (art.type === 'research_gap' || art.type === 'framework_compare')
                ? '来源：题目任务 + 本轮检索回执 → 模型结构化分析，需作者核对 · P3'
                : art.type === 'web_search'
                  ? '来源：外部网页检索（只发关键词，线索需核对）'
                : art.type === 'material_digest'
                  ? '来源：范围素材分批整理（条目卡片 + 分组摘要）· 模型整理，需作者核对 · 不改原文'
                : art.type === 'relation_map'
                  ? '来源：关联分析 · 摘录已逐字核对 · 不改正文'
                : art.type === 'structure_proposal' && art.payload && art.payload.kind === 'chapter_structure'
                  ? '来源：规划 + 规划链接材料 + 检索片段 → 结构提案 · 不改正文'
                : art.type === 'work_draft'
                  ? '来源：已确认结构 → 整节初稿 · 应用时写前快照 · 可撤销'
                : art.type === 'revision_proposal'
                  ? `来源：可审阅的写回提案 · ${art.payload && art.payload.kind === 'plan_append' ? '追加章节规划' : '替换正文选段'} · 写前建快照 · R5`
                  : art.type === 'review_report'
                    ? `来源：审阅报告 · 逐项处理不会改正文 · ${art.base && art.base.label || '审阅基线'}`
                    : `来源：旧只读检查接口保存为成果 · 不改正文 · ${art.base && art.base.label || 'R3 成果卡'}`),
          assistantV2ArtifactDetail(art),
        ) : null,
      )
    }

    function assistantV2CopyMessage(msg) {
      const text = String(msg && msg.content || '')
      if (!text.trim()) return
      try {
        if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(() => toast('已复制回答'), () => toast('复制失败', 'warn'))
          return
        }
      } catch { /* ignore */ }
      toast('当前环境不支持复制', 'warn')
    }

    /** 「存为笔记」：把这一条回答（和它前面的问题）存成一条「AI 对话」笔记，收件箱里可再整理。 */
    async function assistantV2SaveMessageAsNote(msg, sessionArg) {
      if (!S.data.project || !msg || !String(msg.content || '').trim()) return
      const pid = S.data.project.id
      const sameProject = () => !!(S.data.project && S.data.project.id === pid && assistantV2State.projectId === pid)
      const session = sessionArg || assistantV2ActiveSession()
      const msgs = session && Array.isArray(session.messages) ? session.messages : []
      const at = msgs.indexOf(msg)
      let q = ''
      for (let i = at - 1; i >= 0; i--) if (msgs[i] && msgs[i].role === 'user') { q = msgs[i].content || ''; break }
      let obj = sessionArg ? null : assistantV2CurrentObject()
      if (!obj) { for (let i = msgs.length - 1; i >= 0; i--) if (msgs[i] && msgs[i].role === 'user' && msgs[i].turn && msgs[i].turn.object) { obj = msgs[i].turn.object; break } }
      obj = obj || { kind: 'project' }
      const now = new Date()
      const pad = n => String(n).padStart(2, '0')
      const stamp = `${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`
      const title = `助手回答 · ${assistantV2ObjectLabel(obj)} · ${stamp}`.slice(0, 80)
      const content = (q ? `【问】\n${q}\n\n` : '') + `【答】\n${msg.content}`
      try {
        const r = await createNoteRequest(pid, {
          title, content, kind: 'ai-chat', tags: ['AI 对话'],
          source: { kind: 'ai-chat', scope: { mode: 'workspace', range: obj.kind }, contextRefs: [], model: (msg.model && msg.model.model) || (S.ui.model && S.ui.model.model) || '', savedAt: now.toISOString() },
        })
        if (!sameProject()) return
        if (r && r.note) {
          addNoteSummary(r.note)
          toast('已存为笔记（收件箱）')
        }
      } catch (e) { if (sameProject()) toast('存为笔记失败：' + ((e && e.message) || String(e)), 'err') }
    }

    function assistantV2RenderMessage(msg, turnRefs, opts = {}) {
      const isUser = msg.role === 'user'
      const editable = !!(opts && opts.editable)
      const onEdit = opts && typeof opts.onEdit === 'function' ? opts.onEdit : null
      const onDelete = opts && typeof opts.onDelete === 'function' ? opts.onDelete : null
      const object = msg.turn && msg.turn.object
      const body = []
      // B1-4：不再渲染每条消息的「谁」行；用户气泡的本次对象进 title，助手的模型 / 时间进操作按钮 title
      if (msg.error) body.push(h('div', { class: 'wd-aw-msg-error' }, msg.error))
      // B2-2 / 批次 3 #1：延伸阅读续读出来的回答带「续读」小标签 + 可展开的已读说明；引用编号以它自己那轮的 refs 为准
      if (!isUser && msg.origin === 'read') body.push(h('div', { class: 'wd-aw-readtag', dataset: { awReadTag: '1' }, title: '这条回答是在按需读取项目内材料后续读的（只读、有单条与总字数上限）' }, '续读 · 基于按需读取的材料'))
      if (!isUser && msg.origin === 'read') { const rs = assistantV2ReadStatus(msg); if (rs) body.push(rs) }
      // 助手消息本身不带 refs：引用编号取同一轮（同一条 user 消息）的 refs
      if (msg.content) body.push(assistantV2MessageTextNode(msg, isUser, Array.isArray(msg.refs) ? msg.refs : turnRefs))
      if (!isUser && Array.isArray(msg.readRequests) && msg.readRequests.length) body.push(assistantV2ReadCard(msg))
      // B3：消息操作行——助手回答：复制 / 存笔记；对话详情（editable）里用户与助手消息都可 编辑 / 删除
      const metaBits = []
      if (msg.editedAt) metaBits.push('已编辑 ' + (fmtTime(msg.editedAt)))
      if (msg.model && msg.model.model) metaBits.push(String(msg.model.model))
      if (msg.at) metaBits.push(fmtTime(msg.at))
      const meta = metaBits.filter(Boolean).join(' · ')
      // 全屏工作台：用户消息带参考时，给一个「本轮参考 N 条」入口，点开右栏回执段看那一轮
      if (isUser && S.ui.assistantFull && Array.isArray(msg.refs) && msg.refs.length) {
        const inc = msg.refs.filter(r => r && r.included === true).length
        body.push(h('div', { class: 'wd-aw-msg-actions' },
          h('button', {
            class: 'wd-aw-msg-act', type: 'button', dataset: { awReceiptMsg: msg.id || '' }, title: '在右栏查看这一轮模型实际读到的片段',
            onClick: () => assistantStudioPickReceipt(msg.id || ''),
          }, `本轮参考 ${inc} 条`),
        ))
      }
      const showActions = editable || (!isUser && msg.content && !msg.error)
      if (showActions && String(msg.content || '').trim()) {
        const actions = [h('button', { class: 'wd-aw-msg-act', type: 'button', dataset: { awCopy: '1' }, title: '复制这条消息' + (meta ? ' · ' + meta : ''), onClick: () => assistantV2CopyMessage(msg) }, '复制')]
        if (!isUser && !msg.error) actions.push(h('button', { class: 'wd-aw-msg-act', type: 'button', dataset: { awSaveNote: '1' }, title: '把这条回答存为一条「对话摘录」笔记（收件箱）' + (meta ? ' · ' + meta : ''), onClick: () => assistantV2SaveMessageAsNote(msg, opts && opts.session) }, '存笔记'))
        if (editable && onEdit) actions.push(h('button', { class: 'wd-aw-msg-act', type: 'button', dataset: { awMsgEdit: msg.id || '' }, title: '编辑这条消息正文' + (meta ? ' · ' + meta : ''), onClick: () => onEdit(msg) }, '编辑'))
        if (editable && onDelete) actions.push(h('button', { class: 'wd-aw-msg-act is-danger', type: 'button', dataset: { awMsgDelete: msg.id || '' }, title: '删除这条消息' + (meta ? ' · ' + meta : ''), onClick: () => onDelete(msg) }, '删除'))
        body.push(h('div', { class: 'wd-aw-msg-actions' }, ...actions))
      }
      const title = isUser && object ? '本次对象：' + assistantV2ObjectLabel(object) : (meta || undefined)
      return h('div', { class: 'wd-aw-msg ' + (isUser ? 'is-user' : 'is-assistant') + (msg.error ? ' is-error' : '') + (msg.editedAt ? ' is-edited' : ''), dataset: { awMsg: msg.id || '' }, title }, ...body)
    }

    /* ── B2-2 / 批次 3 #1：延伸阅读（默认自动读取项目内材料并续读；关掉开关或自动读取失败时退回「阅读申请」确认卡） ── */
    const ASSISTANT_V2_READ_KIND_LABELS = { chapter: '章节正文', plan: '章节规划', note: '笔记', annotation: '批注', ref: '文献', refFulltext: '旧全文引用', fileChunk: '旧资料引用' }

    function assistantV2ReadRequestLabel(req) {
      const kind = req && req.kind
      const id = String((req && req.id) || '')
      const kindLabel = ASSISTANT_V2_READ_KIND_LABELS[kind] || kind || '材料'
      let title = ''
      if (kind === 'chapter' || kind === 'plan') {
        const hit = (flattenOutline(S.data.outline || [])).find(x => x && x.node && x.node.id === id)
        title = hit && hit.node ? String(hit.node.title || '') : ''
      } else if (kind === 'note' || kind === 'annotation') {
        const n = (S.data.notes || []).find(x => x && x.id === id)
        title = n ? String(n.title || '') : ''
      } else if (kind === 'ref') {
        const r = (S.data.refs || []).find(x => x && x.key === id)
        title = r ? String(r.title || '') : ''
      }
      return `${kindLabel} · ${title || id}${req && req.locator ? ` · ${req.locator}` : ''}`
    }

    /** 续读回答下的轻状态：一行「已按需读取：… · 只读 · 共 N 字（上限 8000）」，可展开逐条看来源 / 位置 / 字数。 */
    function assistantV2ReadStatus(msg) {
      const refs = Array.isArray(msg && msg.refs) ? msg.refs.filter(r => r && r.origin === 'read') : []
      if (!refs.length) return null
      const kindOf = r => ASSISTANT_V2_READ_KIND_LABELS[r.sourceType] || r.sourceType || '材料'
      const titleOf = r => String(r.title || r.sourceId || '未命名').replace(/\s+/g, ' ').trim()
      const brief = refs.slice(0, 3).map(r => {
        const t = titleOf(r); const short = t.length > 22 ? t.slice(0, 22) + '…' : t
        return `${kindOf(r)}《${short}》${r.locator ? ' ' + String(r.locator).replace(/\s+/g, ' ').slice(0, 24) : ''}`
      }).join('、') + (refs.length > 3 ? ` 等 ${refs.length} 份` : '')
      const charsOf = r => Number(r.chars) || String(r.excerpt || '').length
      const total = refs.reduce((a, r) => a + charsOf(r), 0)
      const rows = refs.map((r, i) => h('div', { class: 'wd-aw-reads-row', dataset: { awReadsRow: String(i) } },
        h('span', { class: 'wd-aw-ref-kind' }, kindOf(r)),
        h('span', { class: 'wd-aw-reads-title' }, titleOf(r)),
        h('span', { class: 'wd-aw-reads-meta' }, `${r.locator ? String(r.locator).replace(/\s+/g, ' ').slice(0, 30) + ' · ' : ''}${charsOf(r)} 字${r.truncated ? ' · 仅送前段' : ''}`),
      ))
      return h('details', { class: 'wd-aw-readstatus', dataset: { awReadStatus: '1' } },
        h('summary', { class: 'wd-aw-readstatus-sum', title: '展开看这次按需读取了哪些材料（只读、有单条与总字数上限）' },
          `已按需读取：${brief} · 只读 · 共 ${total} 字（上限 8000）`),
        h('div', { class: 'wd-aw-readstatus-list' }, ...rows),
      )
    }

    function assistantV2ReadCard(msg) {
      const session = assistantV2ActiveSession()
      const state = msg.readState || 'pending'
      const requests = Array.isArray(msg.readRequests) ? msg.readRequests : []
      const rows = requests.map((req, i) => h('div', { class: 'wd-aw-need-row', dataset: { awNeedRow: String(i) } },
        h('span', { class: 'wd-aw-ref-kind' }, ASSISTANT_V2_READ_KIND_LABELS[req.kind] || req.kind || '材料'),
        h('span', { class: 'wd-aw-need-title' }, assistantV2ReadRequestLabel(req).replace(/^[^·]+·\s*/, '')),
      ))
      const actions = state === 'pending'
        ? h('div', { class: 'wd-aw-need-actions' },
            h('button', {
              class: 'wd-btn wd-btn-primary wd-btn-sm', type: 'button', dataset: { awNeedAccept: '1' }, disabled: !!assistantV2State.busy,
              title: '允许助手读取上面这些材料（只读、有字数上限），然后继续回答',
              onClick: () => assistantV2AcceptRead(msg, session),
            }, '允许并继续'),
            h('button', {
              class: 'wd-btn wd-btn-sm', type: 'button', dataset: { awNeedDismiss: '1' }, disabled: !!assistantV2State.busy,
              title: '跳过这次阅读申请：助手不会读取这些材料',
              onClick: () => assistantV2DismissRead(msg, session),
            }, '不用了'),
          )
        : null
      return h('div', { class: 'wd-aw-need is-' + state, dataset: { awNeed: msg.id || '', awNeedState: state } },
        h('div', { class: 'wd-aw-need-head' },
          h('span', { class: 'wd-aw-need-t' }, '阅读申请'),
          h('span', { class: 'wd-aw-need-state' }, state === 'pending' ? '等你确认：只读、有字数上限，读到的片段会作为新一轮参考' : state === 'done' ? '已读取并续读' : '已跳过：助手不会读取这些材料'),
        ),
        msg.readQuestion ? h('div', { class: 'wd-aw-need-q' }, '原因：' + String(msg.readQuestion)) : null,
        h('div', { class: 'wd-aw-need-list' }, ...rows),
        actions,
      )
    }

    function assistantV2ReadFollowQuestion(msg) {
      const q = String((msg && msg.readQuestion) || '').trim()
      return `已允许你读取申请的材料（见本次参考）。请基于这些新读到的材料，补全或修正上面的回答${q ? `（你申请读取的原因：${q.slice(0, 160)}）` : ''}；引用请用新的 [R#] 编号，没读到的内容不要编造。`
    }

    async function assistantV2DismissRead(msg, session) {
      const st = assistantV2State
      if (!msg || !msg.id || !session || st.busy || st.loading || !S.data.project) return false
      if (msg.readState && msg.readState !== 'pending') return false
      const pid = S.data.project.id
      try {
        const r = await patchAssistantMessageRequest(pid, session.id, msg.id, { readState: 'dismissed' })
        if (!S.data.project || S.data.project.id !== pid || st.projectId !== pid) return false
        if (r && r.workspace) st.workspace = r.workspace
        render()
        toast('已跳过阅读申请：助手不会读取这些材料')
        return true
      } catch (e) {
        if (S.data.project && S.data.project.id === pid && st.projectId === pid) toast('跳过阅读申请失败：' + ((e && e.message) || String(e)), 'err')
        return false
      }
    }

    async function assistantV2AcceptRead(msg, session, opts) {
      const st = assistantV2State
      const auto = !!(opts && opts.auto)
      if (!msg || !session || st.busy || st.loading || !S.data.project) return false
      if (msg.readState && msg.readState !== 'pending') return false
      const requests = Array.isArray(msg.readRequests) ? msg.readRequests : []
      if (!requests.length) return false
      if (!requireModel()) return false
      const pid = S.data.project.id
      const sameProject = () => S.data.project && S.data.project.id === pid && st.projectId === pid
      const markDone = async () => {
        if (!msg.id) return
        try {
          const patched = await patchAssistantMessageRequest(pid, session.id, msg.id, { readState: 'done' })
          if (!sameProject()) return
          if (patched && patched.workspace) st.workspace = patched.workspace
        } catch { /* ignore：阅读接口本身只读无损 */ }
      }
      st.busy = 'read'
      st.error = ''
      st.notice = ''
      render()
      let marked = false
      try {
        // 1) 手动确认：先把该条消息标成已处理（防重复点击 / 重复扣预算）；失败也不阻塞只读的阅读
        //    自动读取：等 /assistant/read 成功后再标 done，读取失败时原「阅读申请」卡原样保留，可手动允许
        if (!auto) { await markDone(); marked = true; if (!sameProject()) return false }
        // 2) 读取申请的材料（服务端按 kind 限额、校验存在性；总 ≤8000 字，超出标 omitted）
        const rd = await assistantReadRequest(pid, requests)
        if (!sameProject()) return false
        const refs = Array.isArray(rd && rd.references) ? rd.references : []
        const included = refs.filter(r => r && r.included === true)
        if (!included.length) throw new Error('申请读取的材料已不存在或不可读')
        if (auto) { await markDone(); marked = true; if (!sameProject()) return false }
        st.lastReadReceipt = rd && rd.receipt || null
        // 3) 只送新读到的片段续读（同一 turnId），引用编号以它自己那轮 refs 为准
        const sessionNow = (st.workspace.sessions || []).find(x => x.id === session.id) || session
        const payload = assistantV2ChatPayload(assistantV2CurrentObject(), sessionNow, assistantV2ReadFollowQuestion(msg), included)
        const usedModel = payload.provider && payload.model ? { provider: payload.provider, model: payload.model } : null
        const { finalText, needRequests, needQuestion } = await assistantV2CollectChatStream(pid, payload, st)
        if (!sameProject()) return false
        const turnId = msg.turnId || (msg.turn && msg.turn.id) || ''
        const reply = await postAssistantMessageRequest(pid, session.id, {
            role: 'assistant', content: finalText, turnId, status: 'done', origin: 'read', refs,
            ...(usedModel ? { model: usedModel } : {}),
            ...(needRequests.length ? { readRequests: needRequests, readState: 'pending', ...(needQuestion ? { readQuestion: needQuestion } : {}) } : {}),
            baseRevision: st.workspace.revision,
        })
        if (!sameProject()) return false
        st.workspace = reply.workspace
        st.streamingText = ''
        st.scrollTop = 1e9
        st.notice = ''
        if (auto) toast(needRequests.length ? '已自动读取材料并续读；助手又提出新的阅读申请，请在下方确认' : '已自动读取项目内材料并续读回答', 'ok')
        else toast(needRequests.length ? '已读申请材料并续读；助手又提出新的阅读申请' : '已读取申请的材料并续读回答')
        return true
      } catch (e) {
        if (!sameProject()) return false
        if (auto && !marked) {
          // 自动读取失败：降级回原「阅读申请」确认卡（不标 done），让作者手动决定
          st.notice = '自动读取没有成功，已保留回答下方的「阅读申请」，可手动允许并继续。'
          toast('自动读取没有成功，已保留阅读申请，可手动允许并继续', 'warn')
          return false
        }
        st.error = '延伸阅读失败：' + ((e && e.message) || String(e))
        toast(st.error, 'err')
        return false
      } finally {
        if (sameProject()) {
          st.busy = ''
          st.controller = null
          render()
        }
      }
    }

    function assistantV2BusyText() {
      if (assistantV2State.busy === 'retrieve') return '正在检索项目材料并生成回执…'
      if (assistantV2State.busy === 'send') return '助手正在回答…'
      if (assistantV2State.busy === 'read') return '正在读取申请的材料并续读…'
      if (assistantV2State.busy === 'section') return '正在检查本节…'
      if (assistantV2State.busy === 'outline') return '正在检查大纲…'
      if (assistantV2State.busy === 'manuscript') return '正在分章扫描并审读…'
      if (assistantV2State.busy === 'plan') return '正在生成章节规划…'
      if (assistantV2State.busy === 'evidence') return '正在保存证据表…'
      if (assistantV2State.busy === 'review') return '正在记录审阅处理…'
      if (assistantV2State.busy === 'revise') return '正在生成改写提案…'
      if (assistantV2State.busy === 'proposal') return '正在准备写入提案…'
      if (assistantV2State.busy === 'writeback') return '正在写入并创建版本快照…'
      if (assistantV2State.busy === 'undo') return '正在撤销并恢复版本…'
      if (assistantV2State.busy === 'response') return '正在起草审稿回应稿…'
      if (assistantV2State.busy === 'session') return '正在同步会话…'
      return ''
    }

    const ASSISTANT_V2_STEP_TASKS = {
      inbox: ['gap', 'framework', 'reviewer-response', 'web-search'],
      organize: ['outline', 'plan', 'gap', 'framework'],
      draft: ['section', 'plan', 'reviewer-response'],
      body: ['manuscript', 'reviewer-response', 'web-search'],
    }
    const ASSISTANT_V2_STEP_SUGGESTIONS = {
      inbox: ['这组笔记的主要观点是什么？', '这一领域还有哪些研究缺口？'],
      organize: ['这一节规划还缺什么？', '相邻章节的规划有没有重复？'],
      draft: ['这一节最薄弱的地方在哪？', '这一段的论证还缺什么证据？'],
      body: ['全稿有哪些重复或矛盾？', '各章之间的衔接哪里最生硬？'],
    }

    /** 全部任务清单（按当前步骤排序，主任务 = 步骤顺序里可用的前两项）。 */
    function assistantV2TaskList(object) {
      const busy = !!assistantV2State.busy
      const cid = assistantV2ObjectChapterId(object)
      const all = []
      if (cid) all.push({ id: 'section', label: '检查本节', onClick: () => assistantV2RunReport('section'), disabled: busy })
      if (flattenOutline(S.data.outline || []).length) all.push({ id: 'outline', label: '检查大纲', onClick: () => assistantV2RunReport('outline'), disabled: busy })
      if (flattenOutline(S.data.outline || []).some(x => String(x.node.draft || '').trim())) all.push({ id: 'manuscript', label: 'AI 审读', onClick: () => assistantV2RunReport('manuscript'), disabled: busy })
      if (cid) all.push({ id: 'plan', label: 'AI 规划', onClick: () => assistantV2RunPlan(), disabled: busy })
      all.push({ id: 'reviewer-response', label: '审稿回应', onClick: () => assistantV2OpenReviewerResponseDialog(), disabled: busy })
      all.push({ id: 'gap', label: '研究缺口', onClick: () => assistantV2ResearchPrompt('gap'), disabled: busy })
      all.push({ id: 'framework', label: '理论框架比较', onClick: () => assistantV2ResearchPrompt('framework'), disabled: busy })
      all.push({ id: 'web-search', label: '外部网页检索', onClick: () => assistantV2OpenWebSearchDialog(), disabled: busy })
      const step = currentSeg()
      const order = ASSISTANT_V2_STEP_TASKS[step] || []
      const stepOrdered = all.filter(t => order.includes(t.id)).sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
      const primaryIds = new Set(stepOrdered.slice(0, 2).map(t => t.id))
      const ordered = [...stepOrdered, ...all.filter(t => !order.includes(t.id))]
      return ordered.map(t => ({ ...t, primary: primaryIds.has(t.id) }))
    }

    /** 任务收进输入框左下的「✦ 任务 ▾」按钮：点开是浮层菜单，主任务在前（不再常驻占一整行）。 */
    function assistantV2TaskMenuButton(session, object) {
      if (!session) return null
      const tasks = assistantV2TaskList(object)
      if (!tasks.length) return null
      const open = !!assistantV2State.taskMenuOpen
      const wrap = h('div', { class: 'wd-aw-taskmenu-wrap' },
        h('button', {
          class: 'wd-aw-tasktoggle' + (open ? ' is-open' : ''), type: 'button', dataset: { awTaskToggle: '1' },
          'aria-haspopup': 'menu', 'aria-expanded': open ? 'true' : 'false', title: '本步骤的助手任务',
          onClick: () => { assistantV2State.taskMenuOpen = !assistantV2State.taskMenuOpen; render() },
        }, ic('spark', 12), h('span', null, '任务'), h('span', { class: 'wd-aw-caret', 'aria-hidden': 'true' }, '▾')),
      )
      if (open) {
        wrap.appendChild(h('div', { class: 'wd-aw-taskmenu', role: 'menu', 'aria-label': '本步骤的助手任务', dataset: { awTasks: '1' } },
          ...tasks.map(t => h('button', {
            class: 'wd-aw-task' + (t.primary ? ' is-primary' : ''), type: 'button', role: 'menuitem',
            dataset: { awTask: t.id }, disabled: t.disabled,
            onClick: () => { assistantV2State.taskMenuOpen = false; t.onClick() },
          }, t.label)),
        ))
      }
      return wrap
    }

    /** 空会话时的步骤化提问示例：点一下填入输入框，可再编辑。 */
    function assistantV2SuggestionButtons() {
      const step = currentSeg()
      const list = ASSISTANT_V2_STEP_SUGGESTIONS[step] || []
      return list.map((text, i) => h('button', {
        class: 'wd-aw-suggest', type: 'button', dataset: { awSuggest: String(i) },
        onClick: () => {
          assistantV2State.draft = text
          render()
          setTimeout(() => { try { const inp = rootEl && rootEl.querySelector('[data-aw-input]'); if (inp) inp.focus() } catch { /* ignore */ } }, 20)
        },
      }, text))
    }

    /** 助手面板的滚动位置记忆（侧层和右栏接管两种形态共用）。 */
    function assistantV2WireListScroll() {
      setTimeout(() => {
        try {
          if (!rootEl) return
          const list = rootEl.querySelector('.wd-aw-list')
          if (list) {
            list.scrollTop = assistantV2State.scrollTop || 0
            list.addEventListener('scroll', () => { assistantV2State.scrollTop = list.scrollTop; assistantV2State.liveStick = assistantV2ListStuck(list) }, { passive: true })
          }
        } catch { /* ignore */ }
      }, 0)
    }

    /** 助手工作区的面板主体：头部 / 上下文 / 消息 / 参考 / 任务 / 输入。 */
