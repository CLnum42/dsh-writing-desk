    /* ───────────────────────── ④ 全文：连续纸面（设计稿 §7） ─────────────────────────
     *
     * 草稿与正文是同一份文本的两种视图：这里不改数据模型，只换呈现——按大纲顺序把每一节的
     * draft 竖排在一张连续纸面上，标题由大纲渲染（只读），正文仍是「每节一个自己的编辑面」
     * （撤销 / 选择 / 查找都不跨节）。离开视口的节卸载编辑面、只留高度占位，滚回来再挂上。
     */

    /** 视口上下各留这么远：离开这个范围就卸载编辑面（保留占位高度），滚回来时重新挂载。 */
    const BODY_MOUNT_MARGIN = 1400
    const BODY_MIN_HEIGHT = 132            // 空节的编辑面最小高度


    function bodyMode() { return S.ui.mode === 'body' }

    function bodyFlat() { return flatten(S.data.outline || []) }

    function bodyNums() { return numberingOf(S.data.outline || []) }

    /** 章节标题自己已经带编号（如「一、引言」「第一节」「3.2 方法」）时，全文页不再叠一层派生编号。 */
    function bodyTitleHasOwnNumber(title) {
      const t = String(title || '').trim()
      return /^(?:[（(]?[一二三四五六七八九十百零〇两]+[)）、.．:：\s]|[（(]?\d+(?:\.\d+)*[)）、.．:：\s]|第[一二三四五六七八九十百零〇两\d]+[章节篇部分])/.test(t)
    }

    /** 正文视图里「当前聚焦的那一节」：优先 bodyFocusId，其次沿用写作页的选中章节。 */
    function bodyActiveId() {
      return S.transient.bodyFocusId || S.ui.selectedChapterId || null
    }

    /* —— 左栏：与 ② 大纲 / ③ 章节共用同一套大纲（同一头部 / 进度 / 行），差别只在点击行 = 跳到这一节 —— */

    /** 左栏主体（可由 refreshRegion('outline') 就地重绘）。 */
    function buildBodyOutlineRegion() {
      return [
        renderOutlineHead('write'),
        renderOutlineProgress(),
        h('div', { class: 'wd-tree wd-scroll', 'data-scroll-key': 'body-nav' },
          S.data.outline.length
            ? renderOutlineTree(S.data.outline, 0, null, { variant: 'body' })
            : emptyState({ compact: true, title: tr('editor.noSectionsYetBuildSections') }),
        ),
      ]
    }

    function renderBodyOutlineNav() {
      return h('div', { class: 'wd-outline wd-body-nav', 'data-region': 'outline', style: { width: paneWidthPx('left') + 'px' } }, buildBodyOutlineRegion())
    }

    /* —— 中栏：连续纸面 —— */

    /** 全文 / 章节上级节点聚合视图共用的章节标题（可直接改标题，随纸面滚动）。 */
    function renderFlowHeading(node, depth, num, opts = {}) {
      const tag = 'h' + Math.min(3, (depth || 0) + 1)
      const title = nodeTitle(node, depth)
      const titleInput = makeChapterTitleInput(node, {
            variant: 'body', focusKey: 'chapter-title:' + node.id,
            onFocus: () => { if (typeof opts.onFocus === 'function') { try { opts.onFocus() } catch { /* ignore */ } } },
          })
      return h(tag, { class: 'wd-body-h', dataset: { chapterId: node.id } },
        num && !bodyTitleHasOwnNumber(title) ? h('span', { class: 'wd-body-num' }, num.number) : null,
        titleInput,
      )
    }

    function renderBodyHeading(node, depth, num) {
      return renderFlowHeading(node, depth, num, {
        onFocus: () => { bodyActivate(node.id) },
      })
    }

    /**
     * 一节的内容 = 只读标题（来自大纲）+ 这一节自己的编辑面。
     * 分区宿主（data-region="body:<id>"）挂在内层：分区重绘只换这一节的内容，外层 <section> 保持不动。
     */
    function renderBodySectionInner(chapterId) {
      const hit = findChapter(S.data.outline || [], chapterId)
      if (!hit) return h('div', { class: 'wd-faint' }, tr('editor.thisSectionWasDeleted'))
      const node = hit.node
      const num = bodyNums().get(node.id)
      const mounted = S.transient.bodyMounted.has(node.id)
      return [
        renderBodyHeading(node, hit.depth, num),
        mounted
          ? renderBodySurface(node)
          : h('div', {
              class: 'wd-body-lazy',
              style: { height: (S.transient.bodyHeights.get(node.id) || BODY_MIN_HEIGHT) + 'px' },
            }, tr('editor.bodyLoadsWhenScrolledHere')),
      ]
    }

    function renderBodySection(chapterId) {
      const hit = findChapter(S.data.outline || [], chapterId)
      const mounted = S.transient.bodyMounted.has(chapterId)
      return h('section', {
        class: 'wd-body-sec' + (!hit ? ' is-gone' : mounted ? ' is-mounted' : ' is-lazy'),
        dataset: { chapterId },
      }, h('div', { class: 'wd-body-sec-in', 'data-region': 'body:' + chapterId }, renderBodySectionInner(chapterId)))
    }

    function renderBodySurface(node, opts = {}) {
      const subtree = !!opts.subtree
      // P3：全文里的每一节挂独立的 ProseMirror 编辑器（外层 section 稳定，视口懒挂载 / 卸载照旧）；
      // 章节页选中上级节点时也复用同一套「每节一个编辑面」的挂载方式（subtree 模式，不走视口懒卸载）。
      if (!richChapterFallbackReason(node)) {
        const savedHeight = subtree ? 0 : S.transient.bodyHeights.get(node.id)
        const host = h('div', {
          class: 'wd-rich-body-host', dataset: { chapterId: node.id },
          style: savedHeight ? { minHeight: savedHeight + 'px' } : {},
        })
        if (subtree) { scheduleRichSubtreeMount(node, host) }
        else scheduleRichBodyMount(node, host)
        return h('div', { class: 'wd-draft-wrap wd-body-write wd-body-write-rich' }, host)
      }
      const mirror = h('div', { class: 'wd-paper-mirror', 'aria-hidden': 'true' })
      const savedHeight = subtree ? 0 : S.transient.bodyHeights.get(node.id)
      const ta = h('textarea', {
        class: 'wd-draft wd-body-draft', spellcheck: 'false', readOnly: projectIsArchived(),
        placeholder: tr('editor.writeThisSectionBodyHere'),
        'aria-label': tr('editor.body', { title: nodeTitle(node, 0) }),
        'data-focus-key': 'draft:' + node.id,
        dataset: { chapterId: node.id },
        style: savedHeight ? { height: savedHeight + 'px' } : {},
      })
      if (projectIsArchived()) ta.readOnly = true
      mirror.dataset.chapterId = node.id
      ta.value = String(node.draft || '')
      buildPaperMirror(mirror, ta.value)

      const track = () => trackDraftSelection(node.id, ta)
      // 连续纸面不靠内滚：编辑面随内容自动撑高，整个纸面由外层滚动容器滚动
      const grow = () => {
        ta.style.height = 'auto'
        const hgt = Math.max(BODY_MIN_HEIGHT, (ta.scrollHeight || 0) + 2)
        ta.style.height = hgt + 'px'
        if (!subtree) S.transient.bodyHeights.set(node.id, hgt)
      }
      ta.addEventListener('input', () => {
        if (projectIsArchived()) { ta.value = String(node.draft || ''); return }
        node.draft = ta.value
        try { renumberChapterComments(node) } catch { /* ignore */ }
        scheduleSave()
        if (subtree) { refreshDraftMeta(); refreshChapterCommitButton(node) }
        else refreshBodyMeta(node.id)
        scheduleMirrorRefresh(node.id)
        track()
        updateCitePicker(ta)
        grow()
      })
      const onSel = () => { track(); updateCitePicker(ta) }
      ta.addEventListener('select', onSel)
      ta.addEventListener('keyup', onSel)
      ta.addEventListener('mouseup', onSel)
      ta.addEventListener('click', onSel)
      attachCommentMarkerClick(ta, node)
      ta.addEventListener('focus', () => { if (!subtree) bodyActivate(node.id); track() })
      ta.addEventListener('keydown', e => { if (citePickerKey(e, ta)) return })
      ta.addEventListener('blur', () => { blurCitePicker() })

      const wrap = h('div', { class: 'wd-draft-wrap wd-body-write' }, mirror, ta)
      setTimeout(grow, 0)
      return wrap
    }

    /**
     * 章节页选中上级节点：编辑器按大纲顺序显示「该节点 + 所有后代」的连续纸面，
     * 与全文页使用同一套标题 / 编辑面 / 统一工具条逻辑，但作用域限定在这一棵子树内。
     */
    function renderChapterSubtreeFlow(chapter) {
      const nodes = flatten(chapter ? [chapter] : [])
      const nums = bodyNums()
      const canRich = richEditorAvailable()
      const toolbar = canRich
        ? h('div', { class: 'wd-chapter-flow-bar' }, buildUnifiedBodyRichToolbar(tr('editor.sectionFormattingToolbar'), tr('editor.sectionFormattingToolbarClickAny'), { createComment: createRichChapterComment }))
        : null
      const secs = nodes.map(x => {
        const node = x.node
        return h('section', {
          class: 'wd-subtree-sec', dataset: { chapterId: node.id },
        },
          renderFlowHeading(node, x.depth, nums.get(node.id), {
            onFocus: () => { setTimeout(() => { try { syncRichSelectionBar() } catch { /* ignore */ } }, 0) },
          }),
          renderBodySurface(node, { subtree: true }),
        )
      })
      return h('div', { class: 'wd-paper wd-paper-subtree' },
        toolbar,
        h('div', { class: 'wd-subtree-scroll' },
          secs.length ? secs : emptyState({ title: tr('editor.thisSectionHasNoSubsections') }),
        ),
      )
    }

    /** 旧版全文单章「✦ AI 辅助」的目标章节解析（仅兼容保留，④ 顶栏已改为 AI 审读）。 */
    function bodyAiChapter() {
      const flat = bodyFlat()
      const activeId = bodyActiveId()
      let hit = activeId ? findChapter(S.data.outline || [], activeId) : null
      if (!hit && flat.length) hit = flat.find(x => !(x.node.children && x.node.children.length)) || flat[0]
      return hit ? hit.node : null
    }

    /** 纸面开头的文章 / 书籍标题（主标题 + 副标题）：点一下打开题名弹窗，保存后顶栏与纸面一起同步。 */
    function renderBodyTitleBlock() {
      const proj = S.data.project
      if (!proj) return null
      const sub = String(proj.subtitle || '').trim()
      const titleEl = h('button', {
        class: 'wd-book-title',
        type: 'button',
        title: proj.archivedAt ? tr('project.titleArchivedTip') : tr('editor.manuscriptTitleClickEditMain'),
        'aria-label': tr('editor.documentTitle', { name: (proj.name) }),
        dataset: { projTitle: '1' },
        onClick: () => { openProjectTitleModal() },
      }, proj.name)
      return h('div', { class: 'wd-book-head' },
        titleEl,
        h('div', { class: 'wd-book-subtitle', dataset: { projSubtitle: '1' }, hidden: !sub }, sub),
      )
    }

    function renderBodyCenter() {
      const flat = bodyFlat()
      { try { const sid = bodyActiveId() || (flat.length ? flat[0].node.id : ''); if (sid) noteWritingSession(sid) } catch { /* ignore */ } }
      const cacheKey = S.data.project && S.data.project.id ? String(S.data.project.id) : ''
      if (cacheKey !== S.transient.bodyCacheKey) {
        S.transient.bodyCacheKey = cacheKey
        S.transient.bodyMounted.clear()
        S.transient.bodyHeights.clear()
      }
      const scroller = h('div', { class: 'wd-body-scroll wd-scroll', 'data-scroll-key': 'body' },
        h('div', { class: 'wd-body-paper' },
          renderBodyTitleBlock(),
          flat.length
            ? flat.map(x => renderBodySection(x.node.id))
            : emptyState({ icon: 'file', title: tr('outline.noSectionsYet'), hint: tr('editor.buildSectionsOutlineFirstBody') }),
        ),
      )
      setTimeout(() => bodyObserve(scroller), 0)
      const totalW = flat.reduce((sum, x) => sum + chapterWords(x.node), 0)
      // 只有全部节点都设了目标字数才把「目标」加起来当全稿目标；只设了某一节时不能拿单节目标跟全稿字数并排
      const allTargeted = flat.length > 0 && flat.every(x => (Number(x.node.targetWords) || 0) > 0)
      const totalTarget = allTargeted ? flat.reduce((sum, x) => sum + (Number(x.node.targetWords) || 0), 0) : 0
      const commitReady = commitHasChanges(flat)
      const historyBar = buildRichHistoryBar(() => (activeRichBodyEntry()))
      // ④ 全文：顶栏只保留「✦ AI 审读」（只读全文审读），单章生成入口在 ③ 章节；全文仍支持选中文字 AI 改写
      const aiTrigger = buildManuscriptTriggerButton('wd-body-ai-trigger')
      if (aiTrigger && !flat.length) {
        aiTrigger.disabled = true
        aiTrigger.title = tr('editor.noSectionsYetCreateSections')
      } else if (aiTrigger && !flat.some(x => String(x.node.draft || '').trim())) {
        aiTrigger.disabled = true
        aiTrigger.title = tr('editor.noBodyReviewYetWrite')
      }
      // 全文视图只有一个统一工具条（对当前获得焦点的一节生效），并入顶栏一行
      const editToolbar = (richEditorAvailable())
        ? buildUnifiedBodyRichToolbar(tr('editor.manuscriptFormattingToolbar'), '', { createComment: createRichChapterComment })
        : null
      // 与章节页共用 buildDocTopbar：历史按钮 ｜ 格式工具条 ｜ AI 审读 + 版本提交，并为一行
      const totalBar = buildDocTopbar({
        className: 'wd-body-totalbar', leftClass: 'wd-body-total-left',
        historyBar, aiTrigger, commitReady, tools: editToolbar,
      })
      // 底栏与章节页共用 buildEditorFoot：字数 / 目标字数 + 进度条 + 引用检查数
      const foot = buildEditorFoot({ words: totalW, target: totalTarget, issues: clientIssues(), className: 'wd-body-foot', sessionTimer: true })
      return [totalBar, h('div', { class: 'wd-body-main' }, scroller, renderPreview()), foot]
    }

    /* —— 右栏：注释 / 引用 —— */

    /** 正文右栏页签：注释（首次默认，之后记忆上次）/ 引用（全稿引用清单与需处理项）；旧偏好 refs / checks 统一归到「引用」，旧「对话」归到「注释」。 */
    function bodyRightTabKey() {
      if (S.ui.bodyRightTab === 'cites' || S.ui.bodyRightTab === 'refs' || S.ui.bodyRightTab === 'checks') return 'cites'
      return 'comments'
    }

    /** 页签徽标：注释 = 注释条数；引用 = 引用篇数，另用警示徽标单独标「需处理」处数（不再把问题数当引用篇数）。 */
    function renderBodyRightTabs(model) {
      const tab = bodyRightTabKey()
      const cN = bookCommentsCount()
      const m = model || buildBodyCitationsModel()
      const refsN = m.totalRefs
      const issueN = clientIssues().total
      const btn = (key, label, n, showZero, extra, title) => h('button', {
        class: 'wd-mat-tab' + (tab === key ? ' on' : ''),
        type: 'button', role: 'tab', 'aria-selected': String(tab === key),
        dataset: { bodyRightTab: key }, title: title || null,
        onClick: () => {
          if (tab === key) return
          S.ui.bodyRightTab = key
          saveUiPrefs()
          if (rootEl && rootEl.querySelector('[data-region="body-checks"]')) refreshRegion('body-checks')
          else render()
        },
      }, h('span', { class: 'wd-mat-tab-label' }, label), (showZero || n > 0) ? h('span', { class: 'wd-mat-tab-n' }, String(n)) : null, extra || null)
      return h('div', { class: 'wd-mat-tabs wd-body-tabs', role: 'tablist', 'aria-label': tr('editor.rightPaneNotesCitations') },
        btn('comments', tr('editor.notes'), cN, true, null, tr('editor.manuscriptNotesGroupedSection')),
        btn('cites', tr('lib.material.citations'), refsN, false, issueN > 0
          ? h('span', { class: 'wd-mat-tab-warn', title: tr('editor.citationsNeedAttentionResolveThem', { n: issueN }) }, `⚠${issueN}`)
          : null, bodyCiteSummaryTitle(m)),
      )
    }

    /** 右栏内容：稳定头部（标题 + 范围）+ 页签 + 当前页签正文；切换页签不再改变标题和按钮位置。 */
    function renderBodyChecksInner() {
      const flat = bodyFlat()
      const tab = bodyRightTabKey()
      const citeModel = buildBodyCitationsModel()
      const header = renderPaneHeader({
        title: tab === 'cites' ? tr('lib.material.citations') : tr('editor.notes'),
        titleTitle: tab === 'cites' ? tr('editor.manuscriptCitationsItemsResolveReference') : tr('editor.manuscriptNotesGroupedSection'),
        scope: tr('nav.stepBody'), scopeTitle: tr('editor.scopeFullManuscriptAllSections'),
        className: 'wd-side-head',
      })
      const tabs = renderBodyRightTabs(citeModel)
      // 注释与引用页签共用同一结构：紧贴列表上方的固定「搜索框 + 操作按钮」一行（有数据时显示）+ 独立滚动卡片列表。
      // 统计数字已由页签徽标承担，工具行不再重复「共 N 条 / 篇」；输入只局部重绘列表，不重建搜索框，中文组词与光标不中断。
      if (tab === 'cites') {
        const scrollEl = h('div', { class: 'wd-rp-scroll', 'data-scroll-key': 'body-' + tab })
        const paintList = () => {
          scrollEl.innerHTML = ''
          appendChildren(scrollEl, buildBodyCitationsBody(citeModel, { query: S.transient.bodyCiteQuery || '', onClearSearch: () => bar.clear() }))
        }
        const bar = paneSearchBar({
          value: S.transient.bodyCiteQuery || '', focusKey: 'filter-body-cites',
          placeholder: tr('editor.searchAuthorTitleSection'), ariaLabel: tr('editor.searchReferencesCitedManuscript'),
          setValue: v => { S.transient.bodyCiteQuery = v }, onChange: () => paintList(),
          trailing: bodyCiteActionNodes(citeModel),
        })
        paintList()
        return [header, tabs, h('div', { class: 'wd-pane-body wd-rp-host wd-side-body' },
          citeModel.totalRefs ? bar.root : null, scrollEl)]
      }
      const activeId = bodyActiveId() || (flat.length ? flat[0].node.id : null)
      let totalCm = 0
      for (const x of flat) totalCm += chapterCommentInfo(x.node).list.length
      const scrollEl = h('div', { class: 'wd-rp-scroll', 'data-scroll-key': 'body-' + tab })
      const paintList = () => {
        const q = String(S.transient.bodyCommentQuery || '').trim()
        const view = buildBookCommentsView(q, () => bar.clear())
        scrollEl.innerHTML = ''
        appendChildren(scrollEl, [view.el])
      }
      const bar = paneSearchBar({
        value: S.transient.bodyCommentQuery || '', focusKey: 'filter-body-comments',
        placeholder: tr('editor.searchNotesQuotes'), ariaLabel: tr('editor.searchManuscriptNotes'),
        setValue: v => { S.transient.bodyCommentQuery = v }, onChange: () => paintList(),
        trailing: [paneActionBtn({
          label: tr('editor.addNote'), icon: 'plus', className: 'wd-comment-add',
          title: projectIsArchived() ? tr('editor.projectIsArchivedReadOnly') : tr('editor.insertNoteMarkerCurrentBody'),
          disabled: !activeId || projectIsArchived(),
          onClick: () => { if (activeId) createCommentAtCurrentPosition(activeId) },
        })],
      })
      paintList()
      return [header, tabs, h('div', { class: 'wd-pane-body wd-rp-host wd-side-body' },
        totalCm ? bar.root : null, scrollEl)]

    }

    /* —— 规范检查（项目总览「规范检查」页签内容）：修订清单 / 论证结构 / 规范检查 / 文字体检 / 引用需处理 / 各节状态 —— */

    /** 规范检查各区块；overview 模式按双列纸面排布，供项目总览弹层使用。 */
    function checksPanelNodes(mode) {
      const flat = bodyFlat()
      const nums = bodyNums()
      const total = flat.reduce((s, x) => s + chapterWords(x.node), 0)
      // 与正文页眉/底栏同口径：只有所有章节都设了目标才把目标之和当「全稿目标」，否则只显示实际字数
      const allTargeted = flat.length > 0 && flat.every(x => (Number(x.node.targetWords) || 0) > 0)
      const target = allTargeted ? flat.reduce((s, x) => s + (Number(x.node.targetWords) || 0), 0) : 0
      const iss = clientIssues()
      const blank = flat.filter(x => !String(x.node.draft || '').trim()).length
      const activeId = bodyActiveId() || (flat.length ? flat[0].node.id : null)
      const rows = flat.map(x => {
        const st = chapterStatus(x.node)
        const words = chapterWords(x.node)
        return h('button', {
          class: 'wd-body-stat-row' + (x.node.id === activeId ? ' on' : ''), type: 'button',
          dataset: { chapterId: x.node.id },
          style: { paddingLeft: (7 + x.depth * 12) + 'px' },
          title: (tr('editor.jump', { depth: (nodeTitle(x.node, x.depth)) })),
          onClick: () => { checksOpenChapter(x.node.id) },
        },
          h('span', { class: 'wd-body-stat-top' },
            h('span', { class: 'wd-node-num' }, nums.get(x.node.id)?.number || ''),
            h('span', { class: 'wd-body-nav-t' }, nodeTitle(x.node, x.depth)),
          ),
          h('span', { class: 'wd-body-stat-meta' },
            statusDot(x.node),
            h('span', { class: 'wd-body-stat-s' }, st.key === 'dirty' ? tr('editor.changed') : st.label),
            words ? h('span', { class: 'wd-body-stat-w' }, (writingCountText('short', { words: (words) }))) : null,
          ),
        )
      })
      const issueBlock = iss.total
        ? h('div', { class: 'wd-side-section wd-side-issues' },
            h('div', { class: 'wd-side-section-h is-warn' },
              ic('warn', 12),
              h('span', null, tr('editor.citationsResolve')),
              h('span', { class: 'wd-side-count' }, String(iss.total)),
              h('span', { class: 'grow' }),
              iss.details.length > 4 ? h('button', { class: 'wd-linkbtn', type: 'button', onClick: () => checkIssuesDialog() }, (tr('editor.viewAll', { v: (iss.details.length) }))) : null,
            ),
            h('div', { class: 'wd-side-issues-list' }, (Array.isArray(iss.items) ? iss.items : []).slice(0, 4).map(it => citeIssueRow(it))),
          )
        : h('div', { class: 'wd-side-ok' }, ic('check', 12), h('span', null, tr('editor.citationCheckPassedNoReference')))
      const summary = h('div', { class: 'wd-side-summary' },
        h('div', { class: 'wd-side-summary-top' },
          h('span', { class: 'wd-side-stat', title: target ? tr('editor.manuscriptWordsTargetWords') : tr('editor.manuscriptWordsTargetHiddenUnless') }, h('b', null, String(total)), (target ? (tr('editor.message') + (target) + writingCountText('editorUnit')) : (writingCountText('editorUnit')))),
          h('span', { class: 'grow' }),
          h('span', { class: 'wd-side-stat-muted', title: tr('editor.countedAcrossAllOutlineNodes') }, (blank ? tr('editor.secTotalAndBlank', { total: flat.length, blank }) : tr('editor.secTotalAllFilled', { total: flat.length }))),
        ),
        target ? h('div', { class: 'wd-draft-progress wd-side-progress' }, h('i', { style: { width: Math.min(100, Math.round(total / target * 100)) + '%' } })) : null,
      )
      const revBlock = renderRevisionChecklistBlock()
      const argBlock = renderArgumentStructureBlock(activeId)
      const acBlock = renderAcademicChecksBlock()
      const lintBlock = renderTextHealthBlock()
      const statusBlock = h('div', { class: 'wd-side-section wd-side-status' },
        h('div', { class: 'wd-side-section-h' }, h('span', null, tr('editor.sectionStatus'))),
        h('div', { class: 'wd-side-list' }, rows.length ? rows : emptyState({ compact: true, title: tr('outline.noSectionsYet') })),
      )
      if (mode === 'overview') {
        return [
          h('div', { class: 'wd-ov-checks-grid' },
            h('div', { class: 'wd-ov-checks-col' },
              h('div', { class: 'wd-ov-check-grouplabel' }, ic('warn', 12), h('span', null, tr('editor.qualityReview'))),
              issueBlock, acBlock, lintBlock),
            h('div', { class: 'wd-ov-checks-col' },
              h('div', { class: 'wd-ov-check-grouplabel' }, ic('bookOpen', 12), h('span', null, tr('editor.revisionsStructure'))),
              summary, revBlock, argBlock, statusBlock),
          ),
        ]
      }
      return [summary, revBlock, argBlock, acBlock, lintBlock, issueBlock, statusBlock]
    }

    /* —— 检查页 · 论证结构：第一层确定性提炼（本地、即时、不调用 AI）；第二层 AI 诊断按需 —— */

    /** 从章节正文里取第一句主题句（去掉结构化标记与 Markdown 符号）。 */
    function argumentTopicSentence(node, max = 84) {
      let t = String((node && node.draft) || '')
      t = t.replace(/\[\[[^\]]*\]\]/g, ' ')
      t = t.replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
      t = t.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      t = t.replace(/^\s{0,3}(?:#{1,6}|>|[-*+]\s|\d+[.)]\s)\s*/gm, '')
      t = t.replace(/[*_~`]/g, '').replace(/\s+/g, ' ').trim()
      if (!t) return ''
      const m = t.match(/^.{0,120}?[。！？!?]|[^。！？!?]{0,120}$/)
      let out = (m ? m[0] : t).trim()
      const cut = out.search(/[。！？!?]/)
      if (cut >= 0) out = out.slice(0, cut + 1)
      if (out.length > max) out = out.slice(0, max - 1).replace(/[，、；：,;:]?$/, '') + '…'
      return out
    }

    /** 章节正文里的引用次数（按 cite 键计数，同一标记多键记多次）。 */
    function argumentCiteCount(node) {
      let n = 0
      for (const m of String((node && node.draft) || '').matchAll(/\[\[cite:([^\]]+)\]\]/g)) {
        for (const _ of splitCiteKeys(m[1])) n++
      }
      return n
    }

    /** 章节正文里的图 / 表数量：统计结构化图题、表题与 Markdown 表格块。 */
    function argumentObjectCounts(node) {
      const d = String((node && node.draft) || '')
      let figures = 0
      let tables = 0
      figures += (d.match(/\[\[figure:/g) || []).length
      figures += (d.match(/!\[[^\]]*\]\([^)]*\)/g) || []).length
      const tableCaps = (d.match(/\[\[tablecap:/g) || []).length
      const mdTables = (d.match(/(?:^|\n)[^\n|]*\|[^\n]*\n\s*\|?\s*:?-{3,}:?\s*\|/g) || []).length
      tables = Math.max(tableCaps, mdTables)
      return { figures, tables }
    }

    /** 确定性提炼：按大纲顺序给出每节的「标题 + 字数 + 引用 + 图表 + 首句主题句」，供 10 秒回顾论证骨架。 */
    function buildArgumentStructure(outline) {
      const tree = Array.isArray(outline) ? outline : (S.data.outline || [])
      const nums = numberingOf(tree)
      const flat = flatten(tree)
      return flat.map(x => {
        const node = x.node
        const words = chapterWords(node)
        const counts = argumentObjectCounts(node)
        return {
          id: node.id,
          depth: x.depth,
          number: nums.get(node.id)?.number || '',
          title: nodeTitle(node, x.depth),
          words,
          cites: argumentCiteCount(node),
          figures: counts.figures,
          tables: counts.tables,
          hasBody: words > 0,
          topic: argumentTopicSentence(node),
        }
      })
    }

    /** 按需 AI 论证诊断：只把提示词预填进助手输入框，用户确认发送前不产生任何模型调用。 */
    function openArgumentDiagnosis(chapterId) {
      { try { dismissChecksUi() } catch { /* ignore */ } }
      const hit = chapterId ? findChapter(S.data.outline || [], chapterId) : null
      const title = hit ? (nodeTitle(hit.node, hit.depth) || tr('settings.selectedSections')) : tr('nav.stepBody')
      const prompt = buildStructureDiagnosisPrompt(title)
      if (assistantV2Enabled() && !S.ui.focusMode && typeof assistantV2State === 'object' && assistantV2State) {
        if (hit) {
          const obj = assistantV2ChapterObject(hit.node.id)
          if (obj) assistantV2State.object = obj
        }
        assistantV2State.draft = prompt
        assistantV2State.open = true
        if (!assistantV2State.workspace && !assistantV2State.loading) {
          assistantV2FetchWorkspace(S.data.project.id).then(() => { if (assistantV2State.open) render() })
        }
        render()
        toast(tr('editor.putArgumentDiagnosisQuestionsAssistant'), 'ok')
        return
      }
      {
        openAiDrawer({ prompt })
        return
      }
      toast(tr('editor.sendArgumentDiagnosisRequestAssistant'), 'warn')
    }

    function renderArgumentStructureBlock(activeId) {
      const rows = buildArgumentStructure(S.data.outline || [])
      const withBody = rows.filter(r => r.hasBody || r.words > 0).length
      const body = !rows.length
        ? emptyState({ compact: true, title: tr('editor.noSectionsYetBuildSections2') })
        : h('div', { class: 'wd-arg-list' }, (rows.map(r => {
            const meta = []
            meta.push(r.words ? writingCountText('short', { words: (r.words) }) : tr('editor.noBodyText'))
            meta.push(tr('editor.metaCitesCount', { n: r.cites }))
            if (r.figures || r.tables) meta.push(`${r.figures ? '图 ' + r.figures : ''}${r.figures && r.tables ? ' · ' : ''}${r.tables ? '表 ' + r.tables : ''}`)
            return h('button', {
              class: 'wd-arg-row' + (r.id === activeId ? ' on' : '') + (r.hasBody ? '' : ' is-empty'),
              type: 'button', dataset: { argChapter: r.id },
              style: { paddingLeft: (7 + r.depth * 12) + 'px' },
              title: r.topic ? tr('editor.jumpToTitleTopicTip', { title: r.title, topic: r.topic }) : tr('editor.jump2', { title: (r.title) }),
              onClick: () => { checksOpenChapter(r.id) },
            },
              h('span', { class: 'wd-arg-top' },
                h('span', { class: 'wd-node-num' }, r.number),
                h('span', { class: 'wd-arg-title' }, r.title),
              ),
              h('span', { class: 'wd-arg-meta' }, meta.join(' · ')),
              r.topic ? h('span', { class: 'wd-arg-topic' }, r.topic) : h('span', { class: 'wd-arg-topic is-empty' }, tr('editor.noBodyTextYet')),
            )
          })))
      return h('div', { class: 'wd-side-section wd-arg-block', dataset: { region: 'argument' } },
        h('div', { class: 'wd-side-section-h wd-arg-head' },
          ic('board', 12),
          h('span', null, tr('editor.argumentStructure')),
          h('span', { class: 'wd-side-count' }, `${withBody}/${rows.length}`),
          h('span', { class: 'grow' }),
          h('button', {
            class: 'wd-linkbtn wd-arg-ai', type: 'button',
            title: tr('editor.readOnlyDiagnosisPrefillsAssistant'),
            disabled: !rows.length,
            onClick: () => openArgumentDiagnosis(activeId || (rows[0] && rows[0].id) || null),
          }, ic('spark', 11), tr('editor.aiArgumentReview')),
        ),
        h('div', { class: 'wd-side-hint' }, tr('editor.listsEachSectionSLength')),
        body,
      )
    }

    function renderBodyChecks() {
      return h('div', {
        class: 'wd-materials wd-body-checks',
        'data-region': 'body-checks',
        style: { width: paneWidthPx('right') + 'px' },
      }, renderBodyChecksInner())
    }

    /* —— 分区重绘入口（20-render-root 的动态分区） —— */

    function renderBodyRegion(name) {
      if (name === 'body-checks') return renderBodyChecksInner()
      if (name === 'overview-checks') return overviewChecksInner(Array.isArray(S.data.outline) ? S.data.outline : [], overviewProjectTotalWords(S.data.outline || []))
      if (name.startsWith('body:')) return renderBodySectionInner(name.slice(5))
      return null
    }
