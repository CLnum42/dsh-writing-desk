    /* ───────────────────────── render: chapter materials (right pane) ───────────────────────── */

    /** ③ 章节右栏的页签：大纲规划（默认）| 文献批注 | 正文注释（旧偏好里的 refs / mats 落到文献批注；旧 notes / chats 落到大纲规划；旧 AI 仅在旧助手模式保留）。 */
    function matTabNow() {
      const legacyAi = assistantV2Enabled()
      if (S.ui.matTab === 'ai' && !legacyAi) return 'ai'
      if (S.ui.matTab === 'lit') return 'lit'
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

    /** 继承自上级的只读材料块：大纲规划与文献批注共用（解除关联要去原节点）。 */
    function inheritedMaterialsBlock(inherited) {
      if (!inherited || !inherited.length) return null
      return h('details', { class: 'wd-mat-inh wd-plan-inherited' },
        h('summary', { class: 'wd-mat-inh-sum' },
          h('span', { class: 'wd-mat-inh-title' }, tr('lib.material.inheritedParent')),
          h('span', { class: 'wd-mat-count' }, String(inherited.length)),
          h('span', { class: 'wd-mat-inh-sub' }, tr('lib.material.readOnly')),
        ),
        h('div', { class: 'wd-mat-inh-list' },
          inherited.map(x => matItem(x.kind, x.it, { readOnly: true, from: x.from })),
        ),
      )
    }

    /** ③ 章节右栏「大纲规划」页：只读复用 ② 大纲的规划稿（各节规划正文 + 行内笔记链接），顶部是范围搜索，下方附继承自上级的只读笔记。 */
    function buildMaterialsPlanBody(chapter) {
      const sections = boardPlanSections(chapter.id)
      if (!sections.length) return emptyState({ icon: 'pen', title: tr('lib.material.noPlanShowThisSection') })
      const paper = h('div', { class: 'wd-plan-paper wd-mat-planpaper' },
        sections.map(sec => boardPlanSection(sec, { inMaterial: true, readOnly: true })),
      )
      // 继承自上级的笔记（只读）：排除当前范围（自己 + 下级）已经展示的笔记
      const inScope = new Set()
      for (const sec of sections) for (const id of (sec.node.noteIds || [])) inScope.add(id)
      const inherited = inheritedMaterials(chapter).filter(x => !inScope.has(x.it.id))
      // 本节（含下级）规划正文文字均为空时给一句引导：编辑入口只在 ② 大纲，这里只读查看
      const planEmpty = sections.every(sec => {
        try {
          const doc = boardPlanEnsureDoc(sec.node)
          return !String(richDocToPlainText(doc) || '').trim() && !boardPlanHasInlineRef(doc)
        } catch { return !String(sec.node.plan || '').trim() }
      })
      const out = []
      out.push(h('div', { class: 'wd-mat-planfind' }, planFindBlock(chapter)))
      out.push(paper)
      if (planEmpty) {
        out.push(h('div', { class: 'wd-mat-plan-empty-tip', dataset: { planEmptyTip: '1' } },
          tr('lib.material.noPlanTextThisSection')))
      }
      const inh = inheritedMaterialsBlock(inherited)
      if (inh) out.push(inh)
      boardPlanQueueMount(paper)
      return out
    }


    function refAuthorsLine(r) {
      const names = (r.creators || []).map(c => c.lastName || c.name || c.firstName || '').filter(Boolean)
      return `${names.slice(0, 2).join(', ') || tr('lib.material.anon')} · ${r.date || 'n.d.'}`
    }

    function noteKindLabel(n) {
      return tr(n.kind === 'zotero-annotations' ? tr('lib.material.referenceAnnotations') : n.kind === 'zotero-annotation' ? tr('lib.material.zoteroAnnotation') : n.kind === 'zotero-note' ? tr('lib.noteSource.zoteroNote') : n.kind === 'file-block' ? tr('lib.material.fileExcerpt') : n.kind === 'ai-chat' ? tr('lib.material.aiChats') : tr('lib.import.notes'))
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
      if (!valid.length) { toast(tr('lib.material.referenceNotFoundReferencePool', { keys: (keys.join(tr('lib.ref.listSep')) || tr('lib.material.emptyKey')) }), 'warn'); return }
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
      if (valid.length === 1) { openDetailDrawer('ref', valid[0]); return }
      const rows = valid.map(k => {
        const r = refs.find(x => String(x.key) === k) || { key: k, title: k }
        return h('button', {
          class: 'wd-linkbtn wd-cite-peek-row', type: 'button',
          onClick: () => openDetailDrawer('ref', k),
        }, `${r.title || k} `, h('span', { class: 'wd-faint' }, `· ${refAuthorsLine(r)}`))
      })
      showModal({
        title: tr('lib.material.referencesCitedThisSection'),
        width: 480,
        content: h('div', { class: 'wd-cite-peek' }, rows),
        footer: [
          h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, tr('modal.gotIt')),
          h('button', { class: 'wd-btn wd-btn-primary', type: 'button', onClick: () => openMaterialRefsView() }, tr('lib.material.goReferences')),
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
      const body = h('div', { class: 'wd-mat-text' }, it.content === undefined ? tr('lib.material.loadingFullText') : (noteReadableText(noteText(it)) || tr('modal.empty')))
      const actions = [h('button', { class: 'wd-btn wd-btn-sm', onClick: () => openNoteModal(it.id) }, tr('lib.material.openEditor'))]
      if (it.source && it.source.kind === 'file-block') actions.push(h('button', { class: 'wd-btn wd-btn-sm', title: tr('lib.material.locateThisPassageSourceYellow'), onClick: () => openSourceLocateModal(it) }, ic('file', 12), tr('lib.material.backSource')))
      else if (it.source) actions.push(h('button', { class: 'wd-btn wd-btn-sm', onClick: () => openExternal('note', it.id) }, ic('external', 12), tr('lib.ref.openZotero')))
      actions.push(opts.readOnly ? null : h('button', { class: 'wd-btn wd-btn-sm wd-btn-danger', onClick: () => unlinkMaterial('note', it.id) }, tr('lib.material.unlink')))
      if (opts.readOnly && opts.from) actions.push(h('span', { class: 'wd-faint', title: tr('lib.material.inheritedParentSectionUnlinkIt') }, (tr('lib.material.readOnly2', { from: (opts.from) }))))
      return h('div', { class: 'wd-mat-detail' }, body, h('div', { class: 'wd-mat-actions' }, actions))
    }

    /** 读一条笔记：切到 ② 大纲右栏打开统一详情卡（③ 不再内嵌笔记详情）。 */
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
      const sub = isNote ? (noteSrc || noteKindLabel(it)) + (isNoteTruncated(it) ? ' · ' + tr('lib.material.contentWarning') : '') : ''
      const preview = isNote ? noteCardPreview(it, 110) : ''
      const ch = currentChapterForLink()
      // 「用进正文没有」由正文派生，不用手工标记：笔记看摘录块标题或来源文献的 key
      const citedHere = !!ch && isNote ? noteCitedInDraft(ch, it) : false
      const canUnlink = !readOnly && !opts.noUnlink
      return h('div', { class: 'wd-mat-item' + (expanded ? ' open' : '') + (readOnly ? ' inherited' : ''), dataset: { matKind: kind, matKey: id } },
        h('div', {
          class: 'wd-mat-row' + (isNote ? ' wd-mat-note' : ''), draggable: 'true',
          title: isNote ? tr('lib.material.clickOpenThisNoteS') : tr('lib.material.dragIntoBodyInsertThis'),
          onClick: () => { if (isNote) readNote(id); else toggleMatPreview(kind, id) },
          onDragstart: e => startMaterialDrag(e, kind, it),
        },
          h('div', { class: 't' }, title),
          h('div', { class: 's' },
            h('span', { class: isNote ? 'wd-mat-src' : '', title: isNote ? title : undefined }, sub),
            isNote && noteAiSummaryText(it) ? h('span', { class: 'wd-mat-tag', title: tr('lib.material.headlineIsAIGeneratedSummary') }, tr('lib.material.aiSummary')) : null,
            isNote && noteAiSummaryStale(it) ? h('span', { class: 'wd-mat-tag', title: tr('lib.material.noteChangedAfterSummaryRegenerate') }, tr('lib.material.summaryStale')) : null,
            opts.from ? h('span', { class: 'wd-mat-tag', title: tr('lib.material.inheritedParentSectionUnlinkIt') }, (tr('lib.material.fromParentTag', { from: opts.from }))) : null,
            citedHere ? h('span', { class: 'wd-mat-tag', title: tr('lib.material.thisExcerptCitationIsAlready') }, tr('lib.material.cited')) : null),
          preview ? h('div', { class: 'x' }, preview) : null,
          // 行内操作：阅读 / 插入 / 解除，悬停或键盘聚焦时出现
          h('div', { class: 'wd-mat-rowacts', onClick: e => e.stopPropagation() },
            h('button', {
              class: 'wd-iconbtn',
              title: isNote ? tr('lib.material.openNoteDetails') : expanded ? tr('lib.material.collapsePreview') : tr('lib.material.expandPreview'),
              'aria-label': isNote ? tr('lib.material.openNoteDetails') : tr('lib.material.expandCollapsePreview'),
              onClick: e => { e.stopPropagation(); if (isNote) readNote(id); else toggleMatPreview(kind, id) },
            }, ic('eye', 13)),
            h('button', {
              class: 'wd-iconbtn',
              title: tr('lib.material.insertFullNoteTextCursor'),
              'aria-label': tr('lib.material.insertFullNote'),
              onClick: e => { e.stopPropagation(); insertMaterial(kind, it) },
            }, ic('link', 13)),
            canUnlink ? h('button', {
              class: 'wd-iconbtn wd-danger',
              title: tr('lib.material.removeThisSectionMaterialsBody'),
              'aria-label': tr('lib.material.unlink'),
              onClick: e => { e.stopPropagation(); unlinkMaterial(kind, id) },
            }, ic('close', 12)) : null,
          ),
        ),
        expanded ? matDetail(kind, it, opts) : null,
      )
    }

    /** 章节右栏主体（可由 refreshRegion('materials') 就地重绘）：大纲规划（默认）/ 文献批注 / 正文注释。 */
    function buildMaterialsBody() {
      const hit = currentDraftRoot()
      const chapter = hit ? hit.node : null
      if (!chapter) return emptyState({ icon: 'rows', title: tr('lib.material.selectSectionContentsLeft'), hint: tr('lib.material.thisSectionSWritingPlan') })
      const tab = matTabNow()
      if (tab === 'ai') return buildAiChatBody(chapter)
      if (tab === 'lit') return buildLiteratureTabBody()
      if (tab === 'comments') return buildChapterCommentsBody(chapter)
      return buildMaterialsPlanBody(chapter)
    }

    function materialsHeadTitle(tab) {
      if (tab === 'ai') return tr('shell.assistantShort')
      if (tab === 'lit') return tr('lib.material.referenceAnnotations')
      if (tab === 'plan') return tr('lib.material.outlinePlan')
      return tr('lib.material.bodyNotes')
    }
    function materialsHeadTip(tab) {
      if (tab === 'ai') return tr('lib.material.aiChatsCurrentSectionNote')
      if (tab === 'lit') return tr('lib.material.referenceAnnotationsDragReferenceInto')
      if (tab === 'plan') return tr('lib.material.outlinePlanReadThisSection')
      return tr('lib.material.bodyNotesCurrentRange')
    }
    function materialsScopeLabel(chapter, tab) {
      if (tab === 'lit') return tr('lib.material.allReferences')
      if (tab === 'ai' && aiChatModeNow() === 'notes') return tr('lib.material.allNotes')
      const n = chapter && Array.isArray(chapter.children) ? chapter.children.length : 0
      return n ? tr('lib.material.subsections', { n: (n) }) : tr('lib.material.thisSection2')
    }
    function materialsScopeTip(chapter, tab) {
      if (tab === 'lit') return tr('lib.material.scopeProjectReferenceLibraryShared')
      if (tab === 'ai' && aiChatModeNow() === 'notes') return tr('lib.material.scopeAllNotesSearchAcross')
      const n = chapter && Array.isArray(chapter.children) ? chapter.children.length : 0
      return n ? tr('lib.material.scopeThisSectionAllSubsections', { n: (n) }) : tr('lib.material.scopeThisSection')
    }

    function materialsPaneChildren() {
      const hit = currentDraftRoot()
      const chapter = hit ? hit.node : null
      const matTab = matTabNow()
      const isPlan = matTab === 'plan'
      const isAi = matTab === 'ai'
      const isLit = matTab === 'lit'
      const headTitle = materialsHeadTitle(matTab)
      const headTip = materialsHeadTip(matTab)
      const scopeLabel = materialsScopeLabel(chapter, matTab)
      const scopeTip = materialsScopeTip(chapter, matTab)
      const head = renderPaneHeader({
        title: headTitle, titleTitle: headTip, titleClass: 'wd-mat-title',
        scope: scopeLabel, scopeTitle: scopeTip,
        // 右栏所有页签都不再重复章节名：当前节在中间编辑区标题、左侧大纲高亮和正文小节标题里已经看得见。
        className: 'wd-side-head',
      })
      // 文献批注与 ② 素材池共用固定头部 + 内部滚动列表（wd-lit-host）；注释页签用通用固定工具区 + 独立滚动列表（wd-rp-host）；其余页签仍整块滚动
      const isComments = matTab === 'comments'
      const isFixedHost = isComments || isPlan
      const bodyCls = 'wd-mat-body' + (isLit ? ' wd-lit-host' : isFixedHost ? ' wd-rp-host' : ' wd-scroll') + (isPlan ? ' is-plan' : '') + (isAi ? ' is-ai' : '')
      const scrollKey = 'materials-' + matTab + (isLit && S.transient.matRefKey ? '-anno' : '')
      // 注释与规划页签的滚动宿主在内部（工具行 / 搜索行冻结在外），外层不再重复挂滚动键
      const outerScroll = isFixedHost ? {} : { 'data-scroll-key': scrollKey }
      let bodyKids = buildMaterialsBody()
      if (isPlan && Array.isArray(bodyKids)) {
        bodyKids = [bodyKids[0], h('div', { class: 'wd-mat-plan-scroll wd-scroll', 'data-scroll-key': scrollKey }, bodyKids.slice(1))]
      }
      const body = chapter
        ? h('div', { class: bodyCls, ...outerScroll, 'data-region': 'materials' }, bodyKids)
        : h('div', { class: bodyCls, ...outerScroll }, bodyKids)
      // 页签：大纲规划（默认：只读规划稿 + 范围搜索）/ 文献批注（文献列表与批注引用）/ 正文注释
      let tabs = null
      if (chapter) {
        // 「大纲规划」是规划稿而非清单，不挂数字徽标（旧徽标取挂接笔记数，易被误读成规划条数）；挂接材料数写进 title 说明
        const planN = boardPlanSections(chapter.id).reduce((sum, sec) => sum + boardColumnAll(sec.node.id).length, 0)
        const tabKey = matTab
        const commentN = commentsOf(chapter).length
        const refsN = (S.data.refs || []).length
        const tabBtn = (key, label, n, tip) => h('button', {
          class: 'wd-mat-tab' + (tabKey === key ? ' on' : ''),
          type: 'button', role: 'tab', title: tip || undefined, 'data-mat-tab': key, 'aria-selected': String(tabKey === key),
          onClick: () => {
            if (tabKey === key) return
            S.ui.matTab = key; S.transient.citePinnedKeys = []
            if (key === 'lit') { S.transient.matRefKey = ''; resetLitAnnoFilters() }
            saveUiPrefs(); refreshRegion('materials-pane')
          },
        }, h('span', { class: 'wd-mat-tab-label' }, label), (n === '' || n === null || n === undefined) ? null : h('span', { class: 'wd-mat-tab-n' }, String(n)))
        const showLegacyAi = !(assistantV2Enabled())
        tabs = h('div', { class: 'wd-mat-tabs', role: 'tablist', 'aria-label': tr('lib.material.sectionSidebarPlanAnnotationsNotes') + (showLegacyAi ? ' / AI' : '') },
          tabBtn('plan', tr('lib.material.tabPlan'), '', tr('lib.material.outlinePlanReadOnlyView', { n: planN })),
          tabBtn('lit', tr('lib.material.tabRefAnno'), refsN, tr('lib.material.referenceAnnotationsReferencesPoolDrag', { n: refsN })),
          tabBtn('comments', tr('lib.material.tabBodyNotes'), commentN, tr('lib.material.bodyNotesCurrentScope', { n: commentN })),
          showLegacyAi ? tabBtn('ai', 'AI', '', tr('lib.material.aiChatsAskThisSection')) : null,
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
        lit: (S.data.refs || []).length,
        comments: commentsOf(chapter).length,
      }
      for (const btn of rootEl.querySelectorAll('.wd-mat-tab[data-mat-tab]')) {
        const k = btn.dataset.matTab
        if (!Object.prototype.hasOwnProperty.call(counts, k)) continue
        const n = btn.querySelector('.wd-mat-tab-n')
        if (n) n.textContent = String(counts[k])
        if (k === 'plan') btn.title = tr('lib.material.outlinePlanReadOnlyView', { n: counts.plan })
        else if (k === 'lit') btn.title = tr('lib.material.referenceAnnotationsReferencesPoolDrag', { n: counts.lit })
        else if (k === 'comments') btn.title = tr('lib.material.bodyNotesCurrentScope', { n: counts.comments })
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
