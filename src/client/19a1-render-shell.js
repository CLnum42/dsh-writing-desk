    /** 右侧抽屉（提交历史 / 文献详情 / AI 写作 / AI 审读）统一挂载点：写作工作区内部，与提交历史同层，不覆盖顶栏。 */
    function workspaceDrawerHost() {
      try {
        // 根节点已挂到文档时，挂进写作工作区（与提交历史同层）；未挂载的测试根节点退回 body
        const attached = typeof rootEl !== 'undefined' && rootEl && document.body && typeof document.body.contains === 'function' && document.body.contains(rootEl)
        const ws = attached && rootEl.querySelector ? rootEl.querySelector('.wd-ws') : null
        if (ws) return ws
      } catch { /* ignore */ }
      try {
        const ws = document && document.querySelector ? document.querySelector('.wd-ws') : null
        if (ws) return ws
      } catch { /* ignore */ }
      return document.body
    }

    /** AI 写作在 ②③④ 作为「临时右栏」时的宿主：写作工作区 .wd-ws（② 纲要是其中的 .wd-org）。未挂到文档（测试根节点）或所在视图不支持时返回 null。 */
    function aiwSlotHost() {
      try {
        if (!aiwIsOpenForCurrentView()) return null
        const mode = S.ui.mode
        const board = mode === 'library' && S.ui.noteView === 'board'
        if (!(mode === 'write' || mode === 'body' || board)) return null
        if (!rootEl || !document.body || typeof document.body.contains !== 'function' || !document.body.contains(rootEl)) return null
        const ws = rootEl.querySelector ? rootEl.querySelector('.wd-ws') : null
        if (!ws) return null
        if (board) return (rootEl.querySelector && rootEl.querySelector('.wd-org')) || ws
        if (ws.classList && (ws.classList.contains('write') || ws.classList.contains('body'))) return ws
        return null
      } catch { return null }
    }
    /** 是否采用「临时右栏」布局（宽窗口 ②③④ + 根节点已挂载）；窗口过窄时退回覆盖式抽屉。render 重建 DOM 期间也成立，不依赖旧 .wd-ws 节点。 */
    function aiwSlotInFlow() {
      try {
        if (!aiwIsOpenForCurrentView()) return false
        const mode = S.ui.mode
        const board = mode === 'library' && S.ui.noteView === 'board'
        if (!(mode === 'write' || mode === 'body' || board)) return false
        if (!rootEl || !document.body || typeof document.body.contains !== 'function' || !document.body.contains(rootEl)) return false
        return typeof rightSlotWidthOk === 'function' ? rightSlotWidthOk() : true
      } catch { return false }
    }
    function aiwSlotActive() { return aiwSlotInFlow() }
    function aiwRightSlotOn() { return typeof aiwSlotActive === 'function' && aiwSlotActive() }
    /** 右栏当前视觉宽度：默认右栏 / AI 写作 / 助手停靠 / 详情 / 历史全部同源（rightWidth 与同一自动压窄值）。 */
    function rightSlotWidthPx() {
      try { if (typeof paneWidthPx === 'function') return paneWidthPx('right') } catch { /* ignore */ }
      return 320
    }
    function aiwSlotWidthPx() { return rightSlotWidthPx() }
    /** 同步 AI 写作临时右栏的宽度（助手停靠拖动、分栏拖动等直接改 DOM 宽度时调用）。 */
    function syncAiWSlotWidthDom(w) {
      try {
        const host = aiwSlotHost()
        const slot = host && host.querySelector ? host.querySelector('.wd-aiw-slot') : null
        if (slot && slot.style) { slot.style.width = Math.round(w) + 'px'; slot.style.flexBasis = Math.round(w) + 'px' }
      } catch { /* ignore */ }
    }

    function renderFocusOverlay(side, content) {
      if (!S.ui.focusMode || S.ui.focusPane !== side) return null
      const label = side === 'left' ? tr('shell.paneOutline') : tr('shell.paneRight')
      return h('div', { class: 'wd-focus-overlay is-' + side, dataset: { focusOverlay: side } },
        h('button', { class: 'wd-focus-overlay-backdrop', type: 'button', title: tr('shell.collapseOverlayTitle', { pane: label }), 'aria-label': tr('shell.collapseOverlayTitle', { pane: label }), onClick: () => { S.ui.focusPane = ''; render() } }),
        h('div', { class: 'wd-focus-pane wd-pane-' + side, role: 'complementary', 'aria-label': tr('shell.focusOverlayAria', { pane: label }) }, content),
      )
    }

    /** AI 写作临时右栏的占位槽：面板 DOM 由 renderAiWritingPanel 挂进这里；与视图右栏同宽、同圆角、无遮罩。 */
    function renderAiWSlot() {
      const w = rightSlotWidthPx()
      return h('aside', { class: 'wd-aiw-slot wd-pane-right', dataset: { aiwSlot: '1' }, 'aria-label': tr('lib.detail.aiWriting'), style: { width: w + 'px', flexBasis: w + 'px' } })
    }

    /** 骨架屏（首次求值 / 切项目占位）：shell = 首页三栏壳，project = 写作台三栏壳；文字只进 aria-label，不做视觉噪音。 */
    function renderSkeleton(kind) {
      const bar = (w, extra) => h('div', { class: 'wd-skel-bar wd-w' + w + (extra ? ' ' + extra : '') })
      const col = (cls, items) => h('div', { class: 'wd-skel-col ' + cls }, items)
      if (kind === 'project') {
        return h('div', { class: 'wd-skel wd-skel-project', role: 'status', 'aria-busy': 'true', 'aria-label': tr('shell.loadingProject') },
          col('wd-skel-side', [bar(60), bar(90), bar(75), bar(85), bar(55), bar(80)]),
          col('wd-skel-main', [bar(40, 'wd-skel-h'), bar(95, 'wd-skel-gap'), bar(100), bar(88), bar(96), bar(70), bar(92), bar(85), bar(60)]),
          col('wd-skel-aside', [bar(50), bar(90), bar(85), bar(70), bar(80)]),
        )
      }
      return h('div', { class: 'wd-skel', role: 'status', 'aria-busy': 'true', 'aria-label': tr('shell.loading') },
        col('wd-skel-side', [bar(55), bar(85), bar(75), bar(80), bar(60), bar(88)]),
        col('wd-skel-main', [bar(35, 'wd-skel-h'), bar(92, 'wd-skel-gap'), bar(100), bar(85), bar(96), bar(70), bar(92)]),
        col('wd-skel-aside', [bar(50), bar(90), bar(75), bar(85), bar(65)]),
      )
    }

    function renderWorkspace() {
      if (S.transient.loadingProject) {
        return renderSkeleton('project')
      }
      if (S.ui.mode === 'library') {
        return h('div', { class: 'wd-ws lib' }, renderLibrary(), renderHistoryDrawer())
      }
      if (S.ui.mode === 'body') return renderBodyWorkspace()
      const showLeft = S.ui.leftOpen && !S.ui.focusMode
      const showRight = S.ui.rightOpen && !S.ui.focusMode
      const focusLeft = S.ui.focusMode && S.ui.focusPane === 'left'
      const focusRight = S.ui.focusMode && S.ui.focusPane === 'right'
      // 宽屏：助手接管右栏的同一个位置（不再在右栏右边再开一栏）
      const awDock = assistantV2DockedRail()
      const aiwSlot = aiwSlotInFlow()
      return h('div', { class: 'wd-ws write' + (S.ui.focusMode ? ' focus' : '') + (aiwSlot ? ' has-aiw-slot' : '') },
        // 栏开着：把手骑在分隔条上；栏收起（含专注模式）：把手贴工作区边缘——位置恒定，不再进中栏工具栏
        showLeft ? [renderOutlinePane(), renderPaneSplitter('left')] : renderPaneEdge('left'),
        h('div', { class: 'wd-center', 'data-region': 'center' }, renderEditorPane()),
        aiwSlot ? [renderPaneSplitter(awDock ? 'ai' : 'right'), renderAiWSlot()] : awDock ? [renderPaneSplitter('ai'), renderAssistantV2DockPane()] : (showRight ? [renderPaneSplitter('right'), renderMaterialsPane()] : renderPaneEdge('right')),
        S.ui.focusMode ? renderFocusOverlay('left', renderOutlinePane()) : null,
        S.ui.focusMode ? renderFocusOverlay('right', renderMaterialsPane()) : null,
        S.ui.focusMode ? renderFocusDock() : null,
        renderHistoryDrawer(),
      )
    }

    /** 首页项目行：整行可点；标题 / 关键事实 / 素材计数三层，项目菜单在右上。 */
    function homeProjectCard(p) {
      const updated = fmtTime(p.updatedAt)
      const archived = !!p.archivedAt
      const important = p.important === true
      const counts = []
      if (Number(p.refCount) > 0) counts.push(tr('home.refCount', { n: Number(p.refCount) }))
      if (Number(p.noteCount) > 0) counts.push(tr('home.noteCount', { n: Number(p.noteCount) }))
      // 批次 4 #4：项目卡节奏行改为按钮——直接打开该项目的「写作节奏与统计」弹窗，不必先进入项目
      const cardLang = p.language === 'en' ? 'en' : 'zh'
      const rhythmText = (Number(p.todayWords) > 0 ? writingCountTextFor(cardLang, 'homeToday', { words: Math.round(Number(p.todayWords)) }) : tr('home.todayNone'))
        + (Number(p.streakDays) > 0 ? ' · ' + tr('home.streakPart', { days: Number(p.streakDays) }) : '')
      const rhythm = h('button', {
        class: 'wd-proj-rhythm', type: 'button',
        dataset: { projectRhythm: p.id, region: 'project-rhythm' },
        title: tr('home.rhythmTitle'),
        onClick: e => {
          e.stopPropagation()
          openWritingStatsModal(p.id, p.name)
        },
      },
        ic('spark', 11),
        h('span', null, rhythmText),
        h('span', { class: 'wd-proj-rhythm-go' }, tr('home.statsLink')))
      const moreBtn = h('button', {
        class: 'wd-iconbtn wd-proj-more', type: 'button',
        title: tr('home.projectActionsTitle'), 'aria-label': tr('home.projectActionsAria'),
        dataset: { projectMenu: p.id },
        onClick: e => {
          e.stopPropagation()
          openMenu(e.currentTarget, [
            {
              label: important ? tr('home.unmarkImportant') : tr('home.markImportant'),
              icon: 'pin',
              checked: important,
              onClick: () => patchProjectFlag(p.id, { important: !important }, important ? tr('home.unmarkedToast') : tr('home.markedToast')),
            },
            {
              label: archived ? tr('home.unarchive') : tr('home.archive'),
              icon: 'archive',
              onClick: () => patchProjectFlag(p.id, { archivedAt: archived ? null : new Date().toISOString() }, archived ? tr('home.unarchivedToast') : tr('home.archivedToast')),
            },
            { divider: true },
            { label: tr('home.moveToTrashMenu'), icon: 'trash', onClick: () => deleteProjectFlow(p) },
          ])
        },
      }, ic('more', 15))
      return h('div', { class: 'wd-proj-wrap' + (archived ? ' archived' : '') + (important ? ' important' : ''), dataset: { projectId: p.id, projectCard: '1' } },
        h('div', {
          class: 'wd-card wd-proj-card',
          role: 'button', tabindex: '0',
          'aria-label': tr(archived ? 'home.openArchivedAria' : 'home.openProjectAria', { name: p.name }),
          onClick: () => selectProject(p.id),
          onKeydown: e => {
            if ((e.key === 'Enter' || e.key === ' ') && !e.isComposing) { e.preventDefault(); selectProject(p.id) }
          },
        },
          h('div', { class: 'wd-proj-titleline' },
            h('span', { class: 'wd-card-title' }, p.name),
            important ? h('span', { class: 'wd-proj-badge important', title: tr('home.importantBadgeTitle') }, ic('pin', 10), tr('home.importantBadge')) : null,
            archived ? h('span', { class: 'wd-proj-badge archived', title: tr('home.archivedBadgeTitle') }, tr('home.archivedBadge')) : null,
            h('span', { class: 'wd-proj-style', title: tr('home.citeStyleTitle') }, p.citationStyle === 'apa' ? 'APA 7' : 'GB/T 7714'),
          ),
          h('div', { class: 'wd-proj-meta1' },
            writingCountTextFor(cardLang, 'homeCard', { count: Math.max(0, Number(p.chapterCount) || 0), words: Math.max(0, Number(p.wordCount) || 0), updated: updated ? tr('home.updatedAt', { time: updated }) : tr('home.neverSaved') })),
          h('div', { class: 'wd-proj-meta2' },
            rhythm,
            counts.length ? h('span', { class: 'wd-proj-counts' }, counts.join(' · ')) : null,
            !archived ? h('button', {
              class: 'wd-proj-continue', type: 'button', dataset: { projectContinue: p.id },
              title: tr('home.continueTitle'),
              onClick: e => {
                e.stopPropagation()
                selectProject(p.id, { resume: true })
              },
            }, ic('pen', 11), h('span', null, tr('home.continueLast'))) : null),
        ),
        moreBtn,
      )
    }

    /** 已归档项目顶部只读横幅：后端所有写接口返回 409 PROJECT_ARCHIVED，这里给出一键取消归档。 */
    function renderArchiveBanner() {
      if (!S.data.project || !S.data.project.archivedAt) return null
      const btn = h('button', { class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', onClick: async () => {
        btn.disabled = true
        try {
          const r = await restoreArchivedProjectRequest(S.data.project.id)
          S.data.project = r.project
          toast(tr('home.unarchivedToast'))
          render()
        } catch (e) {
          btn.disabled = false
          toast(e.message || tr('home.archiveCancelFailed'), 'err')
        }
      } }, tr('home.unarchive'))
      return h('div', { class: 'wd-archive-banner', role: 'status' },
        ic('archive', 15),
        h('div', { class: 'wd-archive-banner-main' },
          h('b', null, tr('home.archiveBannerTitle')),
          h('span', null, tr('home.archiveBannerMeta', { time: fmtTime(S.data.project.archivedAt) || '—' })),
        ),
        btn,
      )
    }

    function renderHome() {
      const health = S.data.health
      const zOk = !!(health && health.zotero)
      const zPending = !health && S.transient.healthPending
      const zErr = health && health.error
      const projects = Array.isArray(S.data.projects) ? S.data.projects : []
      const active = projects.filter(p => !p.archivedAt).sort((a, b) => Number(b.important === true) - Number(a.important === true) || String(b.updatedAt).localeCompare(String(a.updatedAt)))
      const archived = projects.filter(p => !!p.archivedAt).sort((a, b) => String(b.archivedAt).localeCompare(String(a.archivedAt)))
      const dataDir = S.data.dataDir || (health && health.dataDir) || ''
      const statusCls = zPending ? ' pending' : zOk ? '' : ' off'
      const bh = S.data.backupHealth
      const showBackupHealth = !!(bh && bh.enabled !== false && bh.ok === false && Array.isArray(bh.messages) && bh.messages.length && !S.transient.backupHealthDismissed)
      const statusLabel = zPending ? tr('home.zoteroChecking') : zOk ? tr('home.zoteroConnected') : tr('home.zoteroDisconnected')
      const statusTip = zPending
        ? tr('home.zoteroTipChecking')
        : zOk
          ? tr('home.zoteroTipOk')
          : tr('home.zoteroTipOff')
      const newBtn = (cls) => h('button', { class: cls, type: 'button', title: tr('home.newProjectTitle'), onClick: openNewProjectModal }, ic('plus', 15), tr('home.newProject'))
      const hasProjects = projects.length > 0
      const subParts = [tr('home.activeCount', { n: active.length })]
      if (archived.length) subParts.push(tr('home.archivedCount', { n: archived.length }))
      return h('div', { class: 'wd-home wd-scroll', 'data-scroll-key': 'home' },
        h('div', { class: 'wd-home-inner' },
          h('div', { class: 'wd-home-headrow' },
            h('div', { class: 'wd-home-heading' },
              h('h1', null, tr('home.title')),
              h('div', { class: 'wd-home-sub' }, subParts.join(' · ')),
            ),
            h('div', { class: 'wd-home-actions' },
              h('div', { class: 'wd-home-status' + statusCls, role: 'status', title: statusTip, 'aria-label': statusTip }, h('span', { class: 'dot', 'aria-hidden': 'true' }), h('span', null, statusLabel)),
              hasProjects ? newBtn('wd-btn wd-btn-primary') : null,
            ),
          ),
          !zOk && !zPending ? h('div', { class: 'wd-home-notice', role: 'status' },
            ic('warn', 15),
            h('div', { class: 'wd-home-notice-main' },
              h('div', { class: 'wd-home-notice-t' }, tr('home.zoteroNoticeTitle')),
              h('div', { class: 'wd-home-notice-s' }, tr('home.zoteroNoticeBody') + (zErr ? tr('home.zoteroNoticeErr', { err: zErr }) : '')),
            ),
          ) : null,
          showBackupHealth ? h('div', { class: 'wd-home-health', role: 'status', dataset: { backupHealth: '1' } },
            ic('warn', 15),
            h('div', { class: 'wd-home-health-main' },
              h('div', { class: 'wd-home-health-t' }, tr('home.backupHealthTitle')),
              h('div', { class: 'wd-home-health-s' }, bh.messages.slice(0, 2).join(isEnglish() ? '; ' : '；')),
            ),
            h('button', { class: 'wd-btn wd-btn-sm', type: 'button', onClick: () => openDataPanel() }, tr('home.viewBackups')),
            h('button', { class: 'wd-iconbtn wd-home-health-x', type: 'button', title: tr('home.dismissHealthTitle'), 'aria-label': tr('home.dismissHealthAria'), onClick: (e) => { if (e && e.stopPropagation) e.stopPropagation(); S.transient.backupHealthDismissed = true; render() } }, ic('close', 12)),
          ) : null,
          h('div', { class: 'wd-wc-home-slot', dataset: { writingCalendarHome: '1' } }, renderHomeWritingCalendar()),
          !(S.transient.homeWcPending) && homeWritingActivityStale() ? (() => { void loadHomeWritingActivity(false); return null })() : null,
          active.length
            ? h('div', { class: 'wd-proj-list', dataset: { homeGroup: 'active' } }, active.map(homeProjectCard))
            : (archived.length
                ? h('div', { class: 'wd-home-group-empty' }, tr('home.noActiveOnlyArchived'))
                : h('div', { class: 'wd-home-empty' }, emptyState({
                    icon: 'folder',
                    title: tr('home.emptyTitle'),
                    hint: tr('home.emptyHint'),
                    block: true,
                    action: newBtn('wd-btn wd-btn-primary wd-btn-sm'),
                  }))),
          archived.length ? h('details', { class: 'wd-home-archived', dataset: { homeGroup: 'archived' } },
            h('summary', { class: 'wd-home-archived-sum' }, tr('home.archivedSummary', { n: archived.length })),
            h('div', { class: 'wd-proj-list is-archived' }, archived.map(homeProjectCard)),
          ) : null,
          h('div', { class: 'wd-home-foot' },
            h('span', { class: 'wd-home-path', title: dataDir ? tr('home.dataDirTitle', { dir: dataDir }) : '' }, ic('folder', 12), h('span', null, dataDir || tr('home.dataLocal'))),
            h('span', { class: 'wd-home-footlinks' },
              h('button', { class: 'wd-linkbtn', type: 'button', dataset: { homeBackupLink: '1' }, onClick: () => openDataPanel() }, tr('home.backupRestore')),
              h('span', { class: 'wd-home-footsep', 'aria-hidden': 'true' }, '·'),
              h('button', { class: 'wd-linkbtn', type: 'button', dataset: { homeSettingsLink: '1' }, onClick: () => openSettingsPanel() }, tr('common.settings')),
            ),
          ),
        ))
    }
