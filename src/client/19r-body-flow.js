    /* ───────────────────────── ④ 全文：连续纸面（设计稿 §7） ─────────────────────────
     *
     * 草稿与正文是同一份文本的两种视图：这里不改数据模型，只换呈现——按大纲顺序把每一节的
     * draft 竖排在一张连续纸面上，标题由大纲渲染（只读），正文仍是「每节一个自己的编辑面」
     * （撤销 / 选择 / 查找都不跨节）。离开视口的节卸载编辑面、只留高度占位，滚回来再挂上。
     */

    /** 视口上下各留这么远：离开这个范围就卸载编辑面（保留占位高度），滚回来时重新挂载。 */
    const BODY_MOUNT_MARGIN = 1400
    const BODY_MIN_HEIGHT = 132            // 空节的编辑面最小高度

    const bodyMounted = new Set()          // 已挂载编辑面的节点 id
    const bodyHeights = new Map()          // 节点 id -> 上次测到的编辑面高度（卸载后占位用）
    let bodyObserver = null                // IntersectionObserver（没有就退化为全部挂载）
    let bodyChecksTimer = null
    let bodyCacheKey = null                // 当前缓存所属项目；换项目时清空挂载 / 高度缓存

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
            : emptyState({ compact: true, title: '还没有章节：先到「大纲」里搭出章节，正文会按大纲顺序连起来。' }),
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
      const titleInput = typeof makeChapterTitleInput === 'function'
        ? makeChapterTitleInput(node, {
            variant: 'body', focusKey: 'chapter-title:' + node.id,
            onFocus: () => { if (typeof opts.onFocus === 'function') { try { opts.onFocus() } catch { /* ignore */ } } },
          })
        : h('span', { class: 'wd-body-title' }, title)
      return h(tag, { class: 'wd-body-h', dataset: { chapterId: node.id } },
        num && !bodyTitleHasOwnNumber(title) ? h('span', { class: 'wd-body-num' }, num.number) : null,
        titleInput,
      )
    }

    function renderBodyHeading(node, depth, num) {
      return renderFlowHeading(node, depth, num, {
        onFocus: () => { if (typeof bodyActivate === 'function') bodyActivate(node.id) },
      })
    }

    /**
     * 一节的内容 = 只读标题（来自大纲）+ 这一节自己的编辑面。
     * 分区宿主（data-region="body:<id>"）挂在内层：分区重绘只换这一节的内容，外层 <section> 保持不动。
     */
    function renderBodySectionInner(chapterId) {
      const hit = findChapter(S.data.outline || [], chapterId)
      if (!hit) return h('div', { class: 'wd-faint' }, '这一节已被删除')
      const node = hit.node
      const num = bodyNums().get(node.id)
      const mounted = bodyMounted.has(node.id)
      return [
        renderBodyHeading(node, hit.depth, num),
        mounted
          ? renderBodySurface(node)
          : h('div', {
              class: 'wd-body-lazy',
              style: { height: (bodyHeights.get(node.id) || BODY_MIN_HEIGHT) + 'px' },
            }, '（滚到这里时载入这一节的正文）'),
      ]
    }

    function renderBodySection(chapterId) {
      const hit = findChapter(S.data.outline || [], chapterId)
      const mounted = bodyMounted.has(chapterId)
      return h('section', {
        class: 'wd-body-sec' + (!hit ? ' is-gone' : mounted ? ' is-mounted' : ' is-lazy'),
        dataset: { chapterId },
      }, h('div', { class: 'wd-body-sec-in', 'data-region': 'body:' + chapterId }, renderBodySectionInner(chapterId)))
    }

    function renderBodySurface(node, opts = {}) {
      const subtree = !!opts.subtree
      // P3：全文里的每一节挂独立的 ProseMirror 编辑器（外层 section 稳定，视口懒挂载 / 卸载照旧）；
      // 章节页选中上级节点时也复用同一套「每节一个编辑面」的挂载方式（subtree 模式，不走视口懒卸载）。
      if (typeof richChapterFallbackReason === 'function' && !richChapterFallbackReason(node)) {
        const savedHeight = subtree ? 0 : bodyHeights.get(node.id)
        const host = h('div', {
          class: 'wd-rich-body-host', dataset: { chapterId: node.id },
          style: savedHeight ? { minHeight: savedHeight + 'px' } : {},
        })
        if (subtree) { if (typeof scheduleRichSubtreeMount === 'function') scheduleRichSubtreeMount(node, host) }
        else if (typeof scheduleRichBodyMount === 'function') scheduleRichBodyMount(node, host)
        return h('div', { class: 'wd-draft-wrap wd-body-write wd-body-write-rich' }, host)
      }
      const mirror = h('div', { class: 'wd-paper-mirror', 'aria-hidden': 'true' })
      const savedHeight = subtree ? 0 : bodyHeights.get(node.id)
      const ta = h('textarea', {
        class: 'wd-draft wd-body-draft', spellcheck: 'false',
        placeholder: '在这里写这一节的正文（Markdown）…输入 [[ 可插入文献引用',
        'aria-label': `${nodeTitle(node, 0)} 正文`,
        'data-focus-key': 'draft:' + node.id,
        dataset: { chapterId: node.id },
        style: savedHeight ? { height: savedHeight + 'px' } : {},
      })
      mirror.dataset.chapterId = node.id
      ta.value = String(node.draft || '')
      buildPaperMirror(mirror, ta.value)

      const track = () => {
        const s = ta.selectionStart
        const e = ta.selectionEnd
        S.transient.caret = { chapterId: node.id, start: s, end: e }
        if (e > s) S.transient.sel = { chapterId: node.id, start: s, end: e, text: ta.value.slice(s, e), draft: ta.value }
        else S.transient.sel = null
        updateReviseBtn()
      }
      // 连续纸面不靠内滚：编辑面随内容自动撑高，整个纸面由外层滚动容器滚动
      const grow = () => {
        ta.style.height = 'auto'
        const hgt = Math.max(BODY_MIN_HEIGHT, (ta.scrollHeight || 0) + 2)
        ta.style.height = hgt + 'px'
        if (!subtree) bodyHeights.set(node.id, hgt)
      }
      ta.addEventListener('input', () => {
        node.draft = ta.value
        scheduleSave()
        if (subtree) { if (typeof refreshDraftMeta === 'function') refreshDraftMeta(); if (typeof refreshChapterCommitButton === 'function') refreshChapterCommitButton(node) }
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
      const canRich = typeof richEditorAvailable === 'function' && richEditorAvailable()
      const toolbar = canRich && typeof buildUnifiedBodyRichToolbar === 'function'
        ? h('div', { class: 'wd-chapter-flow-bar' }, buildUnifiedBodyRichToolbar('章节格式工具', '章节格式工具：点击任意一节正文后可用'))
        : null
      const secs = nodes.map(x => {
        const node = x.node
        return h('section', {
          class: 'wd-subtree-sec', dataset: { chapterId: node.id },
        },
          renderFlowHeading(node, x.depth, nums.get(node.id), {
            onFocus: () => { if (typeof syncRichSelectionBar === 'function') setTimeout(() => { try { syncRichSelectionBar() } catch { /* ignore */ } }, 0) },
          }),
          renderBodySurface(node, { subtree: true }),
        )
      })
      return h('div', { class: 'wd-paper wd-paper-subtree' },
        toolbar,
        h('div', { class: 'wd-subtree-scroll' },
          secs.length ? secs : emptyState({ title: '这一节还没有子节点。' }),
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

    /** 纸面开头的文章 / 书籍标题（主标题 + 副标题 + 英文标题）：点一下打开题名弹窗，保存后顶栏与纸面一起同步。 */
    function renderBodyTitleBlock() {
      const proj = S.data.project
      if (!proj) return null
      const sub = String(proj.subtitle || '').trim()
      const titleEn = String(proj.titleEn || '').trim()
      const titleEl = h('button', {
        class: 'wd-book-title',
        type: 'button',
        title: proj.archivedAt ? '文章标题（项目已归档，只读）' : '文章标题（点击编辑题名：主标题 / 副标题 / 英文标题）',
        'aria-label': '文章标题：' + proj.name,
        dataset: { projTitle: '1' },
        onClick: () => { if (typeof openProjectTitleModal === 'function') openProjectTitleModal() },
      }, proj.name)
      return h('div', { class: 'wd-book-head' },
        titleEl,
        h('div', { class: 'wd-book-subtitle', dataset: { projSubtitle: '1' }, hidden: !sub }, sub),
        h('div', { class: 'wd-book-title-en', dataset: { projTitleEn: '1' }, hidden: !titleEn }, titleEn),
      )
    }

    function renderBodyCenter() {
      const flat = bodyFlat()
      const cacheKey = S.data.project && S.data.project.id ? String(S.data.project.id) : ''
      if (cacheKey !== bodyCacheKey) {
        bodyCacheKey = cacheKey
        bodyMounted.clear()
        bodyHeights.clear()
      }
      const scroller = h('div', { class: 'wd-body-scroll wd-scroll', 'data-scroll-key': 'body' },
        h('div', { class: 'wd-body-paper' },
          renderBodyTitleBlock(),
          flat.length
            ? flat.map(x => renderBodySection(x.node.id))
            : emptyState({ icon: 'file', title: '还没有章节', hint: '先到「大纲」里搭出章节，正文会按大纲顺序连起来。' }),
        ),
      )
      setTimeout(() => bodyObserve(scroller), 0)
      const totalW = flat.reduce((sum, x) => sum + chapterWords(x.node), 0)
      // 只有全部节点都设了目标字数才把「目标」加起来当全稿目标；只设了某一节时不能拿单节目标跟全稿字数并排
      const allTargeted = flat.length > 0 && flat.every(x => (Number(x.node.targetWords) || 0) > 0)
      const totalTarget = allTargeted ? flat.reduce((sum, x) => sum + (Number(x.node.targetWords) || 0), 0) : 0
      const commitReady = commitHasChanges(flat)
      const historyBar = typeof buildRichHistoryBar === 'function'
        ? buildRichHistoryBar(() => (typeof activeRichBodyEntry === 'function' ? activeRichBodyEntry() : null))
        : null
      // ④ 全文：顶栏只保留「✦ AI 审读」（只读全文审读），单章生成入口在 ③ 章节；全文仍支持选中文字 AI 改写
      const aiTrigger = typeof buildManuscriptTriggerButton === 'function'
        ? buildManuscriptTriggerButton('wd-body-ai-trigger')
        : (typeof buildAiTriggerButton === 'function' ? buildAiTriggerButton(() => bodyAiChapter(), 'wd-body-ai-trigger') : null)
      if (aiTrigger && !flat.length) {
        aiTrigger.disabled = true
        aiTrigger.title = '还没有章节：先到大纲里创建章节并写正文，再使用 AI 审读'
      } else if (aiTrigger && !flat.some(x => String(x.node.draft || '').trim())) {
        aiTrigger.disabled = true
        aiTrigger.title = '还没有正文可以审读：先到 ③ 章节写一些内容'
      }
      // 全文视图只有一个统一工具条（对当前获得焦点的一节生效），并入顶栏一行
      const editToolbar = (typeof richEditorAvailable === 'function' && richEditorAvailable() && typeof buildUnifiedBodyRichToolbar === 'function')
        ? buildUnifiedBodyRichToolbar()
        : null
      // 与章节页共用 buildDocTopbar：历史按钮 ｜ 格式工具条 ｜ AI 审读 + 版本提交，并为一行
      const totalBar = buildDocTopbar({
        className: 'wd-body-totalbar', leftClass: 'wd-body-total-left',
        historyBar, aiTrigger, commitReady, tools: editToolbar,
      })
      // 底栏与章节页共用 buildEditorFoot：字数 / 目标字数 + 进度条 + 引用检查数
      const foot = buildEditorFoot({ words: totalW, target: totalTarget, issues: clientIssues(), className: 'wd-body-foot' })
      return [totalBar, h('div', { class: 'wd-body-main' }, scroller, renderPreview()), foot]
    }

    /* —— 右栏：全稿检查 —— */

    /** 正文右栏页签：注释（首次默认，之后记忆上次）/ 文献 / 检查；badge 只显示真正需要处理的数量，0 不占视觉。 */
    function bodyRightTabKey() {
      return S.ui.bodyRightTab === 'comments' ? 'comments' : S.ui.bodyRightTab === 'refs' ? 'refs' : S.ui.bodyRightTab === 'checks' ? 'checks' : 'comments'
    }

    function renderBodyRightTabs() {
      const tab = bodyRightTabKey()
      const cN = bookCommentsCount()
      const iN = clientIssues().total
      // 文献页签与章节右栏同口径：显示文献池总数；检查只在有需处理项时显示数量（0 不占视觉）
      const refN = Array.isArray(S.data.refs) ? S.data.refs.length : 0
      const btn = (key, label, n, icon, showZero) => h('button', {
        class: 'wd-mat-tab' + (tab === key ? ' on' : ''),
        type: 'button', role: 'tab', 'aria-selected': String(tab === key),
        onClick: () => {
          if (tab === key) return
          S.ui.bodyRightTab = key
          saveUiPrefs()
          if (rootEl && rootEl.querySelector('[data-region="body-checks"]')) refreshRegion('body-checks')
          else render()
        },
      }, icon ? ic(icon, 12) : null, h('span', null, label), (showZero || n > 0) ? h('span', { class: 'wd-mat-tab-n' + (key === 'checks' ? ' is-warn' : '') }, String(n)) : null)
      return h('div', { class: 'wd-mat-tabs wd-body-tabs', role: 'tablist', 'aria-label': '右栏：注释 / 文献 / 检查' },
        btn('comments', '注释', cN, 'comment', true),
        btn('refs', '文献', refN, 'book', true),
        btn('checks', '检查', iN, 'check', false),
      )
    }

    /** 右栏内容：稳定头部 + 页签 + 当前页签正文；切换页签不再改变标题和按钮位置。 */
    function renderBodyChecksInner() {
      const flat = bodyFlat()
      const nums = bodyNums()
      const total = flat.reduce((s, x) => s + chapterWords(x.node), 0)
      // 与正文页眉/底栏同口径：只有所有章节都设了目标才把目标之和当「全稿目标」，否则只显示实际字数
      const allTargeted = flat.length > 0 && flat.every(x => (Number(x.node.targetWords) || 0) > 0)
      const target = allTargeted ? flat.reduce((s, x) => s + (Number(x.node.targetWords) || 0), 0) : 0
      const iss = clientIssues()
      // 空白节数与下方「各节状态」列表同口径：按全部节点统计，避免摘要说 2 节空白、列表却有 5 行空白
      const blank = flat.filter(x => !String(x.node.draft || '').trim()).length
      const tab = bodyRightTabKey()
      const activeId = bodyActiveId() || (flat.length ? flat[0].node.id : null)
      const tabTitle = tab === 'refs' ? '文献' : tab === 'comments' ? '注释' : '检查'
      const header = renderPaneHeader({
        title: tabTitle, titleTitle: `${tabTitle} · 全稿（检查 / 文献 / 注释）`,
        scope: '全稿', scopeTitle: '范围：全稿（当前项目所有章节）',
        className: 'wd-side-head',
        onClose: () => togglePane('right'), closeTitle: '收起右栏面板', closeKey: 'body-right',
      })
      const tabs = renderBodyRightTabs()
      let content
      if (tab === 'refs') {
        const pool = Array.isArray(S.data.refs) ? S.data.refs.filter(r => r && r.status !== 'missing') : []
        const citedSet = new Set()
        for (const x of flat) for (const k of citedKeysOf(x.node)) citedSet.add(k)
        content = pool.length
          ? h('div', { class: 'wd-side-reflist' }, buildRefSidebarSections(pool, citedSet, () => ({ readOnly: true })))
          : emptyState({ compact: true, title: '项目文献池还是空的。可在「笔记」视图的「引用」里同步 Zotero 文献。' })
      } else if (tab === 'comments') {
        const cN = bookCommentsCount()
        content = [
          h('div', { class: 'wd-side-actionrow' },
            h('span', { class: 'grow' }),
            h('button', {
              class: 'wd-linkbtn wd-mat-action', type: 'button',
              title: '在当前节光标处插入注释标记（也可在正文选中文字后用浮条「注释」）',
              disabled: !activeId,
              onClick: () => { if (activeId) createCommentAtCurrentPosition(activeId) },
            }, '+ 添加注释'),
          ),
          buildBookCommentsInner(),
        ]
      } else {
        const rows = flat.map(x => {
          const st = chapterStatus(x.node)
          const words = chapterWords(x.node)
          return h('button', {
            class: 'wd-body-stat-row' + (x.node.id === activeId ? ' on' : ''), type: 'button',
            dataset: { chapterId: x.node.id },
            style: { paddingLeft: (7 + x.depth * 12) + 'px' },
            title: `跳到「${nodeTitle(x.node, x.depth)}」`,
            onClick: () => bodyJumpTo(x.node.id),
          },
            h('span', { class: 'wd-body-stat-top' },
              h('span', { class: 'wd-node-num' }, nums.get(x.node.id)?.number || ''),
              h('span', { class: 'wd-body-nav-t' }, nodeTitle(x.node, x.depth)),
            ),
            h('span', { class: 'wd-body-stat-meta' },
              statusDot(x.node),
              h('span', { class: 'wd-body-stat-s' }, st.key === 'dirty' ? '改动' : st.label),
              words ? h('span', { class: 'wd-body-stat-w' }, `${words} 字`) : null,
            ),
          )
        })
        const issueBlock = iss.total
          ? h('div', { class: 'wd-side-section wd-side-issues' },
              h('div', { class: 'wd-side-section-h is-warn' },
                ic('warn', 12),
                h('span', null, `引用需处理`),
                h('span', { class: 'wd-side-count' }, String(iss.total)),
                h('span', { class: 'grow' }),
                iss.details.length > 4 ? h('button', { class: 'wd-linkbtn', type: 'button', onClick: () => checkIssuesDialog() }, `查看全部 ${iss.details.length} 处`) : null,
              ),
              h('div', { class: 'wd-side-issues-list' }, (Array.isArray(iss.items) ? iss.items : []).slice(0, 4).map(it => citeIssueRow(it))),
            )
          : h('div', { class: 'wd-side-ok' }, ic('check', 12), h('span', null, '引用检查正常，没有需要处理的文献问题'))
        const lintBlock = typeof renderTextHealthBlock === 'function' ? renderTextHealthBlock() : null
        const rhythmBlock = typeof renderWritingStatsCheckBlock === 'function' ? renderWritingStatsCheckBlock() : null
        const acBlock = typeof renderAcademicChecksBlock === 'function' ? renderAcademicChecksBlock() : null
        const argBlock = renderArgumentStructureBlock(activeId)
        content = [
          h('div', { class: 'wd-side-summary' },
            h('div', { class: 'wd-side-summary-top' },
              h('span', { class: 'wd-side-stat', title: target ? '全稿字数 / 全稿目标字数' : '全稿字数（未给所有章节设目标时不显示目标）' }, h('b', null, String(total)), target ? ' / ' + target + ' 字' : ' 字'),
              h('span', { class: 'grow' }),
              h('span', { class: 'wd-side-stat-muted', title: '按大纲全部节点统计，与下方列表「空白」一致' }, `${flat.length} 节${blank ? ' · ' + blank + ' 节空白' : ' · 都有正文'}`),
            ),
            target ? h('div', { class: 'wd-draft-progress wd-side-progress' }, h('i', { style: { width: Math.min(100, Math.round(total / target * 100)) + '%' } })) : null,
          ),
          rhythmBlock,
          argBlock,
          acBlock,
          lintBlock,
          issueBlock,
          h('div', { class: 'wd-side-section wd-side-status' },
            h('div', { class: 'wd-side-section-h' }, h('span', null, '各节状态')),
            h('div', { class: 'wd-side-list' }, rows.length ? rows : emptyState({ compact: true, title: '还没有章节' })),
          ),
        ]
      }
      return [
        header,
        tabs,
        h('div', { class: 'wd-pane-body wd-scroll wd-side-body', 'data-scroll-key': tab === 'comments' ? 'body-comments' : tab === 'refs' ? 'body-refs' : 'body-checks' }, content),
      ]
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
      const hit = chapterId ? findChapter(S.data.outline || [], chapterId) : null
      const title = hit ? (nodeTitle(hit.node, hit.depth) || '所选章节') : '全稿'
      const prompt = `请只读诊断「${title}」的论证结构：论点是否清楚、论据是否充分、有没有未回应的反例或竞争解释、章节之间是否递进。只给分析与定位建议，不要改写正文。`
      if (typeof assistantV2Enabled === 'function' && assistantV2Enabled() && !S.ui.focusMode && typeof assistantV2State === 'object' && assistantV2State) {
        if (hit && typeof assistantV2ChapterObject === 'function') {
          const obj = assistantV2ChapterObject(hit.node.id)
          if (obj) assistantV2State.object = obj
        }
        assistantV2State.draft = prompt
        assistantV2State.open = true
        if (!assistantV2State.workspace && !assistantV2State.loading && typeof assistantV2FetchWorkspace === 'function') {
          assistantV2FetchWorkspace(S.data.project.id).then(() => { if (assistantV2State.open) render() })
        }
        render()
        if (typeof toast === 'function') toast('已把论证诊断问题放进助手输入框，确认后发送', 'ok')
        return
      }
      if (typeof openAiDrawer === 'function') {
        openAiDrawer({ prompt })
        return
      }
      if (typeof toast === 'function') toast('请在助手中发送论证诊断请求', 'warn')
    }

    function renderArgumentStructureBlock(activeId) {
      const rows = buildArgumentStructure(S.data.outline || [])
      const withBody = rows.filter(r => r.hasBody || r.words > 0).length
      const body = !rows.length
        ? emptyState({ compact: true, title: '还没有章节：先到大纲搭出章节，再回来查看论证结构。' })
        : h('div', { class: 'wd-arg-list' }, rows.map(r => {
            const meta = []
            meta.push(r.words ? `${r.words} 字` : '未写正文')
            meta.push(`引用 ${r.cites}`)
            if (r.figures || r.tables) meta.push(`${r.figures ? '图 ' + r.figures : ''}${r.figures && r.tables ? ' · ' : ''}${r.tables ? '表 ' + r.tables : ''}`)
            return h('button', {
              class: 'wd-arg-row' + (r.id === activeId ? ' on' : '') + (r.hasBody ? '' : ' is-empty'),
              type: 'button', dataset: { argChapter: r.id },
              style: { paddingLeft: (7 + r.depth * 12) + 'px' },
              title: r.topic ? `跳到「${r.title}」\n首句：${r.topic}` : `跳到「${r.title}」`,
              onClick: () => { if (typeof bodyJumpTo === 'function') bodyJumpTo(r.id) },
            },
              h('span', { class: 'wd-arg-top' },
                h('span', { class: 'wd-node-num' }, r.number),
                h('span', { class: 'wd-arg-title' }, r.title),
              ),
              h('span', { class: 'wd-arg-meta' }, meta.join(' · ')),
              r.topic ? h('span', { class: 'wd-arg-topic' }, r.topic) : h('span', { class: 'wd-arg-topic is-empty' }, '还没有正文，暂无可提炼的主题句'),
            )
          }))
      return h('div', { class: 'wd-side-section wd-arg-block', dataset: { region: 'argument' } },
        h('div', { class: 'wd-side-section-h wd-arg-head' },
          ic('board', 12),
          h('span', null, '论证结构'),
          h('span', { class: 'wd-side-count' }, `${withBody}/${rows.length}`),
          h('span', { class: 'grow' }),
          h('button', {
            class: 'wd-linkbtn wd-arg-ai', type: 'button',
            title: '只读诊断：把论证结构诊断问题预填进助手输入框（确认发送前不调用模型）',
            disabled: !rows.length,
            onClick: () => openArgumentDiagnosis(activeId || (rows[0] && rows[0].id) || null),
          }, ic('spark', 11), 'AI 论证诊断'),
        ),
        h('div', { class: 'wd-side-hint' }, '按大纲列出各节篇幅、引用与首句主题句；点击任意一节定位正文。'),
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
      if (name.startsWith('body:')) return renderBodySectionInner(name.slice(5))
      return null
    }

    function renderBodyWorkspace() {
      const showLeft = S.ui.leftOpen && !S.ui.focusMode
      const showRight = S.ui.bodyPane !== false && S.ui.rightOpen && !S.ui.focusMode
      const awDock = typeof assistantV2DockedRail === 'function' && assistantV2DockedRail()
      return h('div', { class: 'wd-ws body' + (S.ui.focusMode ? ' focus' : '') },
        showLeft ? [renderBodyOutlineNav(), renderPaneSplitter('left')] : renderRail('left', '大纲'),
        h('div', { class: 'wd-center wd-body-center', 'data-region': 'center' }, renderBodyCenter()),
        awDock ? [renderPaneSplitter('ai'), renderAssistantV2DockPane()] : (showRight ? [renderPaneSplitter('right'), renderBodyChecks()] : renderRail('right', '检查')),
        S.ui.focusMode ? renderFocusEdges() : null,
        S.ui.focusMode ? renderFocusOverlay('left', renderBodyOutlineNav()) : null,
        S.ui.focusMode ? renderFocusOverlay('right', renderBodyChecks()) : null,
        S.ui.focusMode && typeof renderFocusDock === 'function' ? renderFocusDock() : null,
        renderHistoryDrawer(),
      )
    }

    /* —— 聚焦 / 跳转 —— */

    /** 聚焦某一节：把它设为活动节点，选区工具条 / 引用选择器 / AI 修订继续按章节工作。 */
    function bodyActivate(id) {
      if (!id) return
      if (S.ui.selectedChapterId !== id) {
        S.ui.selectedChapterId = id
        expandAncestors(id)
      }
      S.transient.bodyFocusId = id
      bodyMarkActive()
    }

    /** 只切换左栏大纲与右栏「各节状态」的高亮，不重绘（输入时不能重建 DOM）。 */
    function bodyMarkActive() {
      if (!rootEl) return
      const id = bodyActiveId()
      let found = false
      for (const row of rootEl.querySelectorAll('.wd-body-nav-row')) {
        const on = row.getAttribute('data-chapter-id') === id
        row.classList.toggle('active', on)
        if (on) found = true
      }
      // 右栏「各节状态」同样跟随当前聚焦节（只切 class，不重绘）；没有聚焦节时与渲染口径一致，回退到第一节
      let rid = id
      if (!rid) { const flat = bodyFlat(); rid = flat.length ? flat[0].node.id : null }
      for (const row of rootEl.querySelectorAll('.wd-body-checks .wd-body-stat-row')) {
        row.classList.toggle('on', row.getAttribute('data-chapter-id') === rid)
      }
      // 活动节被折叠的父节点挡住了：只重画左栏大纲（不动纸面），让这一行重新出现
      if (id && !found && rootEl.querySelector('[data-region="outline"]')) {
        try { refreshRegion('outline') } catch { /* ignore */ }
      }
    }

    function bodyJumpTo(id) {
      if (!rootEl || !id) return
      if (!bodyMounted.has(id)) { bodyMounted.add(id); bodyRemountSection(id) }
      bodyActivate(id)
      const sec = rootEl.querySelector(`.wd-body-sec[data-chapter-id="${id}"]`)
      if (sec) {
        if (typeof sec.scrollIntoView === 'function') sec.scrollIntoView({ block: 'start' })
        else { const sc = rootEl.querySelector('.wd-body-scroll'); if (sc) sc.scrollTop = sec.offsetTop || 0 }
      }
      const ta = draftTextareaOf(id)
      if (ta) { try { ta.focus({ preventScroll: true }) } catch { /* ignore */ } }
      else if (typeof focusRichBodyEditor === 'function') { try { focusRichBodyEditor(id) } catch { /* ignore */ } }
    }

    /* —— 懒挂载 ——
     *
     * 关键约束：外层 <section> 节点必须稳定，只替换内层 [data-region="body:<id>"] 的内容。
     * 之前整节 replaceWith 会让 IntersectionObserver 仍持有旧节点，旧节点离场回调把刚挂上的
     * 新节又卸载掉，形成「挂载 → 卸载 → 再挂载」的振荡：占位高度被写成 132px、滚动条跳动、
     * 正文被截断。这里改用稳定的观察目标，并在改动高度时锚定当前可见节，避免滚动位置漂移。
     */

    /** 只刷新一节的内层内容；外层 section 与观察目标保持不变。 */
    function bodyPaintSection(id) {
      if (!rootEl) return
      const sec = rootEl.querySelector(`.wd-body-sec[data-chapter-id="${id}"]`)
      if (!sec) return
      const host = sec.querySelector(`[data-region="body:${id}"]`)
      if (!host) return
      const mounted = bodyMounted.has(id)
      sec.classList.toggle('is-mounted', mounted)
      sec.classList.toggle('is-lazy', !mounted)
      if (typeof destroyRichEditors === 'function') { try { destroyRichEditors(host) } catch { /* ignore */ } }
      host.innerHTML = ''
      appendChildren(host, [renderBodySectionInner(id)])
    }

    /** 改动某节前记录第一个可见节的屏幕位置，改完后补回 scrollTop，避免挂载 / 卸载导致画面跳动。 */
    function bodyKeepScroll(change) {
      const scroller = rootEl ? rootEl.querySelector('.wd-body-scroll') : null
      if (!scroller || typeof scroller.getBoundingClientRect !== 'function') { change(); return }
      const scRect = scroller.getBoundingClientRect()
      let anchor = null
      let topBefore = null
      for (const sec of scroller.querySelectorAll('.wd-body-sec')) {
        const r = sec.getBoundingClientRect()
        if (r.bottom > scRect.top + 1) { anchor = sec; topBefore = r.top; break }
      }
      change()
      if (anchor && anchor.parentElement && topBefore !== null) {
        const delta = anchor.getBoundingClientRect().top - topBefore
        if (Math.abs(delta) > 0.5) scroller.scrollTop += delta
      }
    }

    function bodyRemountSection(id) {
      bodyPaintSection(id)
    }

    function bodyMount(id) {
      if (bodyMounted.has(id)) return
      bodyKeepScroll(() => {
        bodyMounted.add(id)
        bodyPaintSection(id)
      })
    }

    function bodyUnmount(id) {
      if (!bodyMounted.has(id) || !rootEl) return
      const sec = rootEl.querySelector(`.wd-body-sec[data-chapter-id="${id}"]`)
      // 正在这一节里打字：宁可多留一会儿，也不要把光标所在的面拆掉
      if (sec && document.activeElement && sec.contains(document.activeElement)) return
      const write = sec ? sec.querySelector('.wd-body-write') : null
      const ta = sec ? sec.querySelector('.wd-body-draft') : null
      const hgt = Math.max(write && write.offsetHeight ? write.offsetHeight : 0, ta && ta.offsetHeight ? ta.offsetHeight : 0)
      if (hgt) bodyHeights.set(id, hgt)
      bodyKeepScroll(() => {
        bodyMounted.delete(id)
        bodyPaintSection(id)
      })
    }

    function bodyMountAll() {
      let changed = false
      for (const x of bodyFlat()) if (!bodyMounted.has(x.node.id)) { bodyMounted.add(x.node.id); changed = true }
      if (!changed || !rootEl) return
      for (const x of bodyFlat()) bodyPaintSection(x.node.id)
    }

    function bodyObserve(scroller) {
      if (!rootEl || disposed || !bodyMode()) return
      if (typeof IntersectionObserver !== 'function') { bodyMountAll(); return }
      if (bodyObserver) { try { bodyObserver.disconnect() } catch { /* ignore */ } bodyObserver = null }
      bodyObserver = new IntersectionObserver(entries => {
        for (const en of entries) {
          const target = en.target
          const id = target && target.getAttribute ? target.getAttribute('data-chapter-id') : null
          if (!id) continue
          // 忽略已经被移出文档 / 已被替换的旧节点回调，避免卸载刚挂好的新编辑面
          if (typeof target.isConnected === 'boolean' && !target.isConnected) continue
          const current = rootEl ? rootEl.querySelector(`.wd-body-sec[data-chapter-id="${id}"]`) : null
          if (!current || current !== target) continue
          if (en.isIntersecting) bodyMount(id)
          else bodyUnmount(id)
        }
      }, { root: scroller, rootMargin: `${BODY_MOUNT_MARGIN}px 0px` })
      for (const sec of scroller.querySelectorAll('.wd-body-sec')) {
        try { bodyObserver.observe(sec) } catch { /* ignore */ }
      }
    }

    /* —— 就地刷新（不重建编辑面，不打断输入） —— */

    function refreshBodyMeta(chapterId, opts = {}) {
      if (!rootEl || !bodyMode()) return
      const id = chapterId || bodyActiveId()
      const hit = id ? findChapter(S.data.outline || [], id) : null
      if (hit) {
        const words = chapterWords(hit.node)
        const sec = rootEl.querySelector(`.wd-body-sec[data-chapter-id="${id}"]`)
        if (sec) {
          const w = sec.querySelector('.wd-body-words')
          if (w) w.textContent = `${words} 字`
          const dot = sec.querySelector('.wd-body-h .wd-dot')
          if (dot) setStatusDot(dot, hit.node)
        }
        const row = rootEl.querySelector(`.wd-body-nav-row[data-chapter-id="${id}"]`)
        if (row) {
          const rw = row.querySelector('.wd-body-nav-w')
          if (rw) rw.textContent = words ? `${words} 字` : ''
          const rd = row.querySelector('.wd-dot')
          if (rd) setStatusDot(rd, hit.node)
        }
      }
      if (rootEl) {
        const flatNow = bodyFlat()
        const totalW = flatNow.reduce((sum, x) => sum + chapterWords(x.node), 0)
        const allTargetedNow = flatNow.length > 0 && flatNow.every(x => (Number(x.node.targetWords) || 0) > 0)
        const totalTarget = allTargetedNow ? flatNow.reduce((sum, x) => sum + (Number(x.node.targetWords) || 0), 0) : 0
        refreshEditorFootWords(rootEl.querySelector('.wd-body-foot'), totalW, totalTarget)
        syncCommitButton(rootEl.querySelector('.wd-body-totalbar .wd-commit-btn'), commitHasChanges(flatNow))
      }
      // 引用检查 / 全稿字数要扫全部章节：防抖后刷新底栏检查数与右栏（写注释正文时跳过，避免重建卡片打断输入）
      if (opts.skipPane) return
      if (bodyChecksTimer) clearTimeout(bodyChecksTimer)
      bodyChecksTimer = setTimeout(() => {
        bodyChecksTimer = null
        if (!rootEl || disposed || !bodyMode()) return
        refreshEditorFootIssues(rootEl.querySelector('.wd-body-foot'), clientIssues())
        refreshFlowNavBadges()
        if (!rootEl.querySelector('[data-region="body-checks"]')) return
        refreshRegion('body-checks')
      }, 400)
    }

    /** 宽度变化后把所有已挂载的镜像层重新对齐一次。 */
    function refreshBodyMirrors() {
      if (!rootEl || !bodyMode()) return
      for (const x of bodyFlat()) if (bodyMounted.has(x.node.id)) refreshPaperMirror(x.node.id)
    }

    /** 插件卸载时清空正文连续视图的挂载缓存，避免重新挂载后拿旧节点 id 跳过挂载。 */
    function resetBodyRuntime() {
      if (bodyObserver) { try { bodyObserver.disconnect() } catch { /* ignore */ } bodyObserver = null }
      if (bodyChecksTimer) { clearTimeout(bodyChecksTimer); bodyChecksTimer = null }
      bodyMounted.clear()
      bodyHeights.clear()
      bodyCacheKey = null
      if (typeof clearMirrorTimers === 'function') { try { clearMirrorTimers() } catch { /* ignore */ } }
    }
