    /* ───────────────────────── render: chapter materials (right pane) ───────────────────────── */

    /** ③ 章节右栏的页签：本节规划（默认）| 本节参考 | 注释（旧偏好里的 refs / notes 落到本节规划、chats 落到本节参考；旧 AI 仅在旧助手模式保留）。 */
    function matTabNow() {
      const legacyAi = assistantV2Enabled()
      if (S.ui.matTab === 'ai' && !legacyAi) return 'ai'
      if (S.ui.matTab === 'mats') return 'mats'
      return S.ui.matTab === 'comments' ? 'comments' : 'plan'
    }

    /**
     * 继承自上级节点的材料（设计稿 §8.2）：写作时可见，但**只读**——解除关联要去原节点，
     * 免得同一条关系在两处都能改。顺序：由近及远（父、祖父…），自身已挂的不重复出现。
     */
    function inheritedMaterials(chapter) {
      const out = []
      if (!chapter) return out
      const ownNotes = new Set(chapter.noteIds || [])
      const seen = new Set()
      const nums = numberingOf(S.data.outline || [])
      for (const anc of ancestorNodes(S.data.outline || [], chapter.id)) {
        const num = nums.get(anc.id)
        const from = `${num ? num.number + ' ' : ''}${nodeTitle(anc, num ? num.depth : 0)}`
        for (const id of anc.noteIds || []) {
          if (ownNotes.has(id) || seen.has('note:' + id)) continue
          const n = S.data.notes.find(x => x.id === id)
          if (!n) continue
          seen.add('note:' + id)
          out.push({ kind: 'note', it: n, from })
        }
      }
      return out
    }

    /** 继承自上级的只读材料块：本节规划与本节日参考共用（解除关联要去原节点）。 */
    function inheritedMaterialsBlock(inherited) {
      if (!inherited || !inherited.length) return null
      return h('details', { class: 'wd-mat-inh wd-plan-inherited' },
        h('summary', { class: 'wd-mat-inh-sum' },
          h('span', { class: 'wd-mat-inh-title' }, '继承自上级'),
          h('span', { class: 'wd-mat-count' }, String(inherited.length)),
          h('span', { class: 'wd-mat-inh-sub' }, '只读'),
        ),
        h('div', { class: 'wd-mat-inh-list' },
          inherited.map(x => matItem(x.kind, x.it, { readOnly: true, from: x.from })),
        ),
      )
    }

    /** ③ 章节右栏「规划」页：复用 ② 大纲的规划稿（各节规划正文 + 写作设定 + 行内笔记链接），下方附继承自上级的只读笔记。 */
    function buildMaterialsPlanBody(chapter) {
      const sections = boardPlanSections(chapter.id)
      if (!sections.length) return emptyState({ icon: 'pen', title: '这一节还没有可显示的规划。' })
      const paper = h('div', { class: 'wd-plan-paper wd-mat-planpaper' },
        sections.map(sec => boardPlanSection(sec, { inMaterial: true })),
      )
      // 继承自上级的笔记（只读）：排除当前范围（自己 + 下级）已经展示的笔记
      const inScope = new Set()
      for (const sec of sections) for (const id of (sec.node.noteIds || [])) inScope.add(id)
      const inherited = inheritedMaterials(chapter).filter(x => !inScope.has(x.it.id))
      const out = [paper]
      const inh = inheritedMaterialsBlock(inherited)
      if (inh) out.push(inh)
      boardPlanQueueMount(paper)
      return out
    }

    /*
     * ③ 章节右栏「本节参考」：写正文时查资料的地方，按「本节语境」裁剪——
     *   找相关（跨项目检索） + 本节（含下级）挂接的笔记清单 + 继承自上级的只读材料。
     * 点条目在 ③ 右栏就地展开详情卡（见 materialsPaneChildren），不再被带去 ② 大纲；拖条目仍可插入正文。
     */
    function chapterRefMaterials(chapter) {
      const sections = boardPlanSections(chapter.id)
      const groups = []
      const inScope = new Set()
      for (const sec of sections) {
        const rows = []
        for (const n of boardColumnAll(sec.node.id)) {
          if (!n || !n.id || inScope.has(n.id)) continue
          inScope.add(n.id)
          rows.push(n)
        }
        if (rows.length) groups.push({ sec, rows })
      }
      const inherited = inheritedMaterials(chapter).filter(x => !inScope.has(x.it.id))
      const count = groups.reduce((sum, g) => sum + g.rows.length, 0) + inherited.length
      return { groups, inherited, count }
    }

    function buildChapterRefsBody(chapter) {
      const refs = chapterRefMaterials(chapter)
      const out = []
      if (typeof writingFindBlock === 'function') out.push(writingFindBlock())
      // 「找相关」会顺带搜历史对话：对话工作区没加载时按需踢一次（加载完成后就地刷新本节参考）
      if (typeof writingChatsKickLoad === 'function') { try { setTimeout(() => { writingChatsKickLoad() }, 0) } catch { /* ignore */ } }
      if (!refs.groups.length && !refs.inherited.length) {
        out.push(emptyState({ icon: 'note', title: '本节还没有挂材料', hint: '在 ② 大纲把笔记拖到章节上，或在上方「找相关」里搜全项目资料。' }))
        return out
      }
      if (refs.groups.length) {
        const many = refs.groups.length > 1
        for (const g of refs.groups) {
          if (many) {
            out.push(h('div', { class: 'wd-mat-group-h' },
              h('span', { class: 'wd-mat-group-t' }, boardColTitle(g.sec.node.id)),
              h('span', { class: 'wd-mat-count' }, String(g.rows.length)),
            ))
          }
          out.push(h('div', { class: 'wd-mat-refs' }, g.rows.map(n => matItem('note', n, { noUnlink: true }))))
        }
      }
      const inh = inheritedMaterialsBlock(refs.inherited)
      if (inh) out.push(inh)
      return out
    }

    function refAuthorsLine(r) {
      const names = (r.creators || []).map(c => c.lastName || c.name || c.firstName || '').filter(Boolean)
      return `${names.slice(0, 2).join(', ') || '佚名'} · ${r.date || 'n.d.'}`
    }

    function noteKindLabel(n) {
      return n.kind === 'zotero-annotations' ? '批注笔记' : n.kind === 'zotero-annotation' ? 'Zotero 批注' : n.kind === 'zotero-note' ? 'Zotero 笔记' : n.kind === 'file-block' ? '文件段落' : n.kind === 'ai-chat' ? 'AI 对话' : '笔记'
    }

    function unlinkMaterial(kind, id) {
      const hit = currentDraftRoot()
      if (!hit) return
      const key = kind === 'note' ? 'noteIds' : 'refKeys'
      hit.node[key] = (hit.node[key] || []).filter(x => x !== id)
      if (S.transient.matPreview && S.transient.matPreview.id === id) S.transient.matPreview = null
      scheduleSave()
      refreshChapterView()
    }

    /** 材料右栏重绘入口：章节视图刷新 materials，全文视图刷新 body-checks。 */
    function refreshMaterialPane() {
      if (S.ui.mode === 'body' && rootEl && rootEl.querySelector('[data-region="body-checks"]')) refreshRegion('body-checks')
      else refreshRegion('materials')
    }

    /** 跳到 ① 素材的「文献」页签（管理文献池；旧右栏「文献」页签去掉后的去处）。 */
    function openMaterialRefsView() {
      try { closeAllModals() } catch { /* ignore */ }
      if (S.ui.mode !== 'library') { try { setSeg('inbox') } catch { S.ui.mode = 'library'; render() } }
      S.ui.libTab = 'refs'
      S.ui.noteView = 'list'
      S.ui.libDetail = null
      S.transient.sel = null
      S.transient.preview = null
      saveUiPrefs()
      render()
    }

    /** 点击正文中的文献引用：④ 全稿跳到右栏「引用」并高亮条目；③ 章节里没有独立文献页签，改为弹出文献卡片。 */
    function activateCitationReference(rawKey) {
      const keys = splitCiteKeys(rawKey)
      const refs = S.data.refs || []
      const valid = keys.filter(k => refs.some(r => String(r.key) === k))
      if (!valid.length) { toast(`文献池里找不到这篇文献（${keys.join('、') || '空键'}）`, 'warn'); return }
      if (S.ui.mode === 'body') {
        const structural = !S.ui.rightOpen || S.ui.focusMode || S.ui.bodyPane === false
        S.transient.matPreview = null
        S.transient.matQuery = ''
        S.ui.rightOpen = true
        if (typeof S.transient.panePrefs === 'object' && S.transient.panePrefs) S.transient.panePrefs.right = true
        S.ui.focusMode = false
        S.ui.bodyPane = true
        S.ui.bodyRightTab = 'cites'
        saveUiPrefs()
        if (structural) render()
        else refreshMaterialPane()
        setTimeout(() => {
          try {
            const wanted = new Set(valid)
            const rows = rootEl ? Array.from(rootEl.querySelectorAll('.wd-cite-row')) : []
            const targets = rows.filter(el => wanted.has(el.getAttribute('data-cite-key')))
            if (!targets.length) return
            if (targets[0].scrollIntoView) targets[0].scrollIntoView({ block: 'center', behavior: 'smooth' })
            for (const el of targets) {
              el.classList.add('is-cite-target')
              setTimeout(() => { try { el.classList.remove('is-cite-target') } catch { /* ignore */ } }, 2200)
            }
          } catch { /* ignore */ }
        }, 50)
        return
      }
      if (valid.length === 1) { openRefModal(valid[0]); return }
      const rows = valid.map(k => {
        const r = refs.find(x => String(x.key) === k) || { key: k, title: k }
        return h('button', {
          class: 'wd-linkbtn wd-cite-peek-row', type: 'button',
          onClick: () => openRefModal(k),
        }, `${r.title || k} `, h('span', { class: 'wd-faint' }, `· ${refAuthorsLine(r)}`))
      })
      showModal({
        title: '本节引用文献',
        width: 480,
        content: h('div', { class: 'wd-cite-peek' }, rows),
        footer: [
          h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, '知道了'),
          h('button', { class: 'wd-btn wd-btn-primary', type: 'button', onClick: () => openMaterialRefsView() }, '去文献池'),
        ],
      })
    }

    function toggleMatPreview(kind, id) {
      if (S.transient.matPreview && S.transient.matPreview.kind === kind && S.transient.matPreview.id === id) {
        S.transient.matPreview = null
        refreshMaterialPane()
        return
      }
      S.transient.matPreview = { kind, id }
      if (kind === 'note') {
        const n = S.data.notes.find(x => x.id === id)
        if (n && n.content === undefined) {
          ensureNoteFull(id).then(note => {
            if (note && S.transient.matPreview && S.transient.matPreview.kind === 'note' && S.transient.matPreview.id === id) refreshRegion('materials')
          })
        }
      }
      refreshMaterialPane()
    }


    function matDetail(kind, it, opts = {}) {
      const body = h('div', { class: 'wd-mat-text' }, it.content === undefined ? '正在读取全文…' : (noteReadableText(noteText(it)) || '（空）'))
      const actions = [h('button', { class: 'wd-btn wd-btn-sm', onClick: () => openNoteModal(it.id) }, '打开编辑')]
      if (it.source && it.source.kind === 'file-block') actions.push(h('button', { class: 'wd-btn wd-btn-sm', title: '在原文里定位这一段（黄色标记）', onClick: () => openSourceLocateModal(it) }, ic('file', 12), '回到原文'))
      else if (it.source) actions.push(h('button', { class: 'wd-btn wd-btn-sm', onClick: () => openExternal('note', it.id) }, ic('external', 12), '在 Zotero 中打开'))
      actions.push(opts.readOnly ? null : h('button', { class: 'wd-btn wd-btn-sm wd-btn-danger', onClick: () => unlinkMaterial('note', it.id) }, '解除关联'))
      if (opts.readOnly && opts.from) actions.push(h('span', { class: 'wd-faint', title: '继承自上级节点；解除关联要去原节点' }, `来自 ${opts.from}（只读）`))
      return h('div', { class: 'wd-mat-detail' }, body, h('div', { class: 'wd-mat-actions' }, actions))
    }

    /** 读一条笔记：③ 章节里就地开在右栏「本节参考」；其他位置切到 ② 大纲右栏打开详情。 */
    function readNote(id) {
      return openDetailInBoard('note', id)
    }

    /** 这条笔记的内容是否已经出现在本章正文里（摘录块的标题，或它来源文献的引用键）。 */
    function noteCitedInDraft(chapter, note) {
      const draft = String((chapter && chapter.draft) || '')
      if (!draft.trim()) return false
      const title = String((note && note.title) || '').trim()
      if (title && draft.includes('【摘录 · ' + title)) return true
      const plain = notePlainText(noteText(note)).replace(/\s+/g, ' ')
      if (plain.length >= 6 && draft.replace(/\s+/g, ' ').includes(plain.slice(0, Math.min(plain.length, 40)))) return true
      const key = note && note.source && (note.source.itemKey || note.source.refKey)
      return !!(key && citedKeysOf(chapter).has(key))
    }

    function matItem(kind, it, opts = {}) {
      const id = it.id
      const readOnly = !!opts.readOnly
      const expanded = !!(S.transient.matPreview && S.transient.matPreview.kind === kind && S.transient.matPreview.id === id)
      const isNote = kind === 'note'
      const noteSrc = isNote ? noteSourceLabel(it) : ''
      const title = isNote ? noteCardLead(it, 90) : (it.title || it.name || '')
      const sub = isNote ? (noteSrc || noteKindLabel(it)) + (isNoteTruncated(it) ? ' · 内容异常' : '') : ''
      const preview = isNote ? noteCardPreview(it, 110) : ''
      const ch = currentChapterForLink()
      // 「用进正文没有」由正文派生，不用手工标记：笔记看摘录块标题或来源文献的 key
      const citedHere = !!ch && isNote ? noteCitedInDraft(ch, it) : false
      const canUnlink = !readOnly && !opts.noUnlink
      return h('div', { class: 'wd-mat-item' + (expanded ? ' open' : '') + (readOnly ? ' inherited' : ''), dataset: { matKind: kind, matKey: id } },
        h('div', {
          class: 'wd-mat-row' + (isNote ? ' wd-mat-note' : ''), draggable: 'true',
          title: isNote ? '点击在右栏打开这条笔记的详情；拖到正文里可插入整条笔记文字' : '拖到正文里可插入这条材料',
          onClick: () => { if (isNote) readNote(id); else toggleMatPreview(kind, id) },
          onDragstart: e => startMaterialDrag(e, kind, it),
        },
          h('div', { class: 't' }, title),
          h('div', { class: 's' },
            h('span', { class: isNote ? 'wd-mat-src' : '', title: isNote ? title : undefined }, sub),
            isNote && noteAiSummaryText(it) ? h('span', { class: 'wd-mat-tag', title: '主行是 AI 生成的内容摘要' }, 'AI 摘要') : null,
            isNote && noteAiSummaryStale(it) ? h('span', { class: 'wd-mat-tag', title: '笔记内容在生成摘要后改过，可重新生成摘要' }, '摘要待更新') : null,
            opts.from ? h('span', { class: 'wd-mat-tag', title: '继承自上级节点；解除关联要去原节点' }, `来自 ${opts.from}`) : null,
            citedHere ? h('span', { class: 'wd-mat-tag', title: '这一项的摘录或引用已经写进本章正文' }, '已引') : null),
          preview ? h('div', { class: 'x' }, preview) : null,
          // 行内操作：阅读 / 插入 / 解除，悬停或键盘聚焦时出现
          h('div', { class: 'wd-mat-rowacts', onClick: e => e.stopPropagation() },
            h('button', {
              class: 'wd-iconbtn',
              title: isNote ? '在右栏打开这条笔记的详情' : expanded ? '收起预览' : '展开预览',
              'aria-label': isNote ? '在右栏打开这条笔记的详情' : '展开或收起预览',
              onClick: e => { e.stopPropagation(); if (isNote) readNote(id); else toggleMatPreview(kind, id) },
            }, ic('eye', 13)),
            h('button', {
              class: 'wd-iconbtn',
              title: '在正文光标处插入整条笔记文字（不解析 Markdown，不带摘录符号）',
              'aria-label': '插入笔记全文',
              onClick: e => { e.stopPropagation(); insertMaterial(kind, it) },
            }, ic('link', 13)),
            canUnlink ? h('button', {
              class: 'wd-iconbtn wd-danger',
              title: '从本节材料中移除（正文不动）',
              'aria-label': '解除关联',
              onClick: e => { e.stopPropagation(); unlinkMaterial(kind, id) },
            }, ic('close', 12)) : null,
          ),
        ),
        expanded ? matDetail(kind, it, opts) : null,
      )
    }

    /** 章节右栏主体（可由 refreshRegion('materials') 就地重绘）：本节规划（默认）/ 本节参考 / 注释。 */
    function buildMaterialsBody() {
      const hit = currentDraftRoot()
      const chapter = hit ? hit.node : null
      if (!chapter) return emptyState({ icon: 'rows', title: '在左侧目录选择一个章节', hint: '这里会显示这一节的写作规划。' })
      const tab = matTabNow()
      if (tab === 'ai') return buildAiChatBody(chapter)
      if (tab === 'mats') return buildChapterRefsBody(chapter)
      if (tab === 'comments') return buildChapterCommentsBody(chapter)
      return buildMaterialsPlanBody(chapter)
    }

    function materialsHeadTitle(tab) {
      if (tab === 'ai') return 'AI 助手'
      if (tab === 'mats') return '本节参考'
      if (tab === 'plan') return '本节规划'
      return '注释'
    }
    function materialsHeadTip(tab) {
      if (tab === 'ai') return 'AI 对话：带当前章节与笔记上下文。'
      if (tab === 'mats') return '本节参考：找相关 + 本节挂的笔记 / 批注 + 继承材料；点条目在右栏打开详情，不离开本章。'
      if (tab === 'plan') return '本节规划：规划正文与行内链接；点链接在右栏打开。'
      return '当前范围的注释'
    }
    function materialsScopeLabel(chapter, tab) {
      if (tab === 'ai' && aiChatModeNow() === 'notes') return '全部笔记'
      const n = chapter && Array.isArray(chapter.children) ? chapter.children.length : 0
      return n ? `含 ${n} 个小节` : '本节'
    }
    function materialsScopeTip(chapter, tab) {
      if (tab === 'ai' && aiChatModeNow() === 'notes') return '范围：全部笔记（跨章节检索）'
      const n = chapter && Array.isArray(chapter.children) ? chapter.children.length : 0
      return n ? `范围：本节及全部下级（共 ${n} 个小节）` : '范围：本节（当前章节）'
    }

    function materialsPaneChildren() {
      const hit = currentDraftRoot()
      const chapter = hit ? hit.node : null
      const matTab = matTabNow()
      // 「本节参考」里打开的详情卡就地展开在右栏（沿用 S.ui.libDetail）：栏头标题变成返回列表按钮
      if (chapter && matTab === 'mats' && S.ui.libDetail) {
        const d = S.ui.libDetail
        const detailActs = d.kind === 'chat' ? null : libDetailHeadHost(d)
        const backToList = () => { void closeLibDetail() }
        const detailNode = renderLibDetail({ backLabel: '本节参考', headHost: detailActs, onBack: backToList })
        if (detailNode) {
          return [
            renderPaneHeader({
              title: '本节参考', titleTitle: '返回本节参考列表', titleClass: 'wd-mat-title',
              className: 'wd-side-head', onTitleClick: backToList, actions: detailActs,
            }),
            detailNode,
          ]
        }
      }
      const isPlan = matTab === 'plan'
      const isMats = matTab === 'mats'
      const isAi = matTab === 'ai'
      const headTitle = materialsHeadTitle(matTab)
      const headTip = materialsHeadTip(matTab)
      const scopeLabel = materialsScopeLabel(chapter, matTab)
      const scopeTip = materialsScopeTip(chapter, matTab)
      const head = renderPaneHeader({
        title: headTitle, titleTitle: headTip, titleClass: 'wd-mat-title',
        scope: scopeLabel, scopeTitle: scopeTip,
        // 右栏所有页签都不再重复章节名：当前节在中间编辑区标题、左侧大纲高亮和正文小节标题里已经看得见。
        className: 'wd-side-head',
        actions: (isPlan || isMats) && chapter ? assistantPackButton(chapter.id) : null,
      })
      const bodyCls = 'wd-mat-body wd-scroll' + (isPlan ? ' is-plan' : '') + (isAi ? ' is-ai' : '')
      const scrollKey = 'materials-' + matTab
      const body = chapter
        ? h('div', { class: bodyCls, 'data-scroll-key': scrollKey, 'data-region': 'materials' }, buildMaterialsBody())
        : h('div', { class: bodyCls, 'data-scroll-key': scrollKey }, buildMaterialsBody())
      // 页签：本节规划（默认，写作时的施工图）/ 本节参考（找相关 + 本节材料）/ 注释；文献统一在 ① 素材「文献」与编辑器引用选择器里管理
      let tabs = null
      if (chapter) {
        const planN = boardPlanSections(chapter.id).reduce((sum, sec) => sum + boardColumnAll(sec.node.id).length, 0)
        const tabKey = matTab
        const commentN = commentsOf(chapter).length
        const refsN = chapterRefMaterials(chapter).count
        const tabBtn = (key, label, n, tip) => h('button', {
          class: 'wd-mat-tab' + (tabKey === key ? ' on' : ''),
          type: 'button', role: 'tab', title: tip || undefined, 'data-mat-tab': key, 'aria-selected': String(tabKey === key),
          onClick: () => { if (tabKey === key) return; S.ui.matTab = key; S.transient.citePinnedKeys = []; saveUiPrefs(); refreshRegion('materials-pane'); if (key === 'mats' && typeof writingChatsKickLoad === 'function') setTimeout(() => { try { writingChatsKickLoad() } catch { /* ignore */ } }, 0) },
        }, h('span', null, label), (n === '' || n === null || n === undefined) ? null : h('span', { class: 'wd-mat-tab-n' }, String(n)))
        const showLegacyAi = !(assistantV2Enabled())
        tabs = h('div', { class: 'wd-mat-tabs', role: 'tablist', 'aria-label': '章节右栏：本节规划 / 本节参考 / 注释' + (showLegacyAi ? ' / AI' : '') },
          tabBtn('plan', '本节规划', planN, '本节规划：正文 + 行内笔记 / 批注 / 对话链接'),
          tabBtn('mats', '本节参考', refsN, '本节参考：找相关 + 本节挂的笔记 / 批注 + 继承材料'),
          tabBtn('comments', '注释', commentN, '本节注释'),
          showLegacyAi ? tabBtn('ai', 'AI', '', 'AI 对话：问这一节 / 问我的笔记') : null,
        )
      }
      return [head, tabs, body]
    }

    function renderMaterialsPane() {
      return h('aside', { class: 'wd-materials', 'data-region': 'materials-pane', style: { width: paneWidthPx('right') + 'px' } }, materialsPaneChildren())
    }

    /** 切换章节时只重绘材料列表，页签上的条数与头部上下文同步刷新（页签与头部按钮不整块重建，避免输入丢焦）。 */
    function syncMaterialsChrome() {
      const hit = currentDraftRoot()
      if (!hit || !rootEl) return
      const chapter = hit.node
      const counts = {
        plan: boardPlanSections(chapter.id).reduce((sum, sec) => sum + boardColumnAll(sec.node.id).length, 0),
        mats: chapterRefMaterials(chapter).count,
        comments: commentsOf(chapter).length,
      }
      for (const btn of rootEl.querySelectorAll('.wd-mat-tab[data-mat-tab]')) {
        const k = btn.dataset.matTab
        if (!Object.prototype.hasOwnProperty.call(counts, k)) continue
        const n = btn.querySelector('.wd-mat-tab-n')
        if (n) n.textContent = String(counts[k])
      }
      const tabNow = matTabNow()
      const titleEl = rootEl.querySelector('.wd-materials .wd-mat-title')
      if (titleEl) {
        const t = materialsHeadTitle(tabNow)
        titleEl.textContent = t
        titleEl.title = materialsHeadTip(tabNow)
      }
      const chip = rootEl.querySelector('.wd-materials .wd-scope-chip')
      if (chip) {
        chip.textContent = materialsScopeLabel(chapter, tabNow)
        chip.title = materialsScopeTip(chapter, tabNow)
      }
    }
