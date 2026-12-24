    function renderFocusOverlay(side, content) {
      if (!S.ui.focusMode || S.ui.focusPane !== side) return null
      const label = side === 'left' ? '大纲' : '右栏'
      return h('div', { class: 'wd-focus-overlay is-' + side, dataset: { focusOverlay: side } },
        h('button', { class: 'wd-focus-overlay-backdrop', type: 'button', title: '收起' + label, 'aria-label': '收起' + label, onClick: () => { S.ui.focusPane = ''; render() } }),
        h('div', { class: 'wd-focus-pane wd-pane-' + side, role: 'complementary', 'aria-label': label + '（专注覆盖面板）' }, content),
      )
    }

    function renderFocusEdges() {
      if (!S.ui.focusMode) return null
      return [
        h('button', { class: 'wd-focus-edge is-left' + (S.ui.focusPane === 'left' ? ' on' : ''), type: 'button', title: '调出大纲（⌥⌘[）', 'aria-label': '调出大纲', onClick: () => togglePane('left') }, '大纲'),
        h('button', { class: 'wd-focus-edge is-right' + (S.ui.focusPane === 'right' ? ' on' : ''), type: 'button', title: '调出右栏（⌥⌘]）', 'aria-label': '调出右栏', onClick: () => togglePane('right') }, '右栏'),
      ]
    }

    function renderWorkspace() {
      if (S.transient.loadingProject) {
        return h('div', { class: 'wd-loading' }, '正在载入项目…')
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
      return h('div', { class: 'wd-ws write' + (S.ui.focusMode ? ' focus' : '') },
        showLeft ? [renderOutlinePane(), renderPaneSplitter('left')] : renderRail('left'),
        h('div', { class: 'wd-center', 'data-region': 'center' }, renderEditorPane(), renderNotePeekDrawer()),
        awDock ? [renderPaneSplitter('ai'), renderAssistantV2DockPane()] : (showRight ? [renderPaneSplitter('right'), (S.ui.dockNote || S.ui.dockChat) ? renderDockPane() : renderMaterialsPane()] : renderRail('right')),
        S.ui.focusMode ? renderFocusEdges() : null,
        S.ui.focusMode ? renderFocusOverlay('left', renderOutlinePane()) : null,
        S.ui.focusMode ? renderFocusOverlay('right', (S.ui.dockNote || S.ui.dockChat) ? renderDockPane() : renderMaterialsPane()) : null,
        S.ui.focusMode ? renderFocusDock() : null,
        renderHistoryDrawer(),
      )
    }

    /** 首页项目行：整行可点；标题 / 关键事实 / 素材计数三层，项目菜单在右上。 */
    function homeProjectCard(p) {
      const fmtN = v => String(Math.max(0, Number(v) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
      const updated = fmtTime(p.updatedAt)
      const archived = !!p.archivedAt
      const important = p.important === true
      const counts = []
      if (Number(p.refCount) > 0) counts.push(`文献 ${fmtN(p.refCount)}`)
      if (Number(p.noteCount) > 0) counts.push(`笔记 ${fmtN(p.noteCount)}`)
      if (Number(p.annotationCount) > 0) counts.push(`批注 ${fmtN(p.annotationCount)}`)
      // 批次 4 #4：项目卡节奏行改为按钮——直接打开该项目的「写作节奏与统计」弹窗，不必先进入项目
      const rhythm = h('button', {
        class: 'wd-proj-rhythm', type: 'button',
        dataset: { projectRhythm: p.id, region: 'project-rhythm' },
        title: '查看本项目的写作节奏与统计：近 30 天柱状图、章节字数分布、写作时段偏好',
        onClick: e => {
          e.stopPropagation()
          openWritingStatsModal(p.id, p.name)
        },
      },
        ic('spark', 11),
        h('span', null, (Number(p.todayWords) > 0 ? `今日 +${fmtN(Math.round(Number(p.todayWords)))} 字` : '今日还没写')
          + (Number(p.streakDays) > 0 ? ` · 连续 ${Number(p.streakDays)} 天` : '')),
        h('span', { class: 'wd-proj-rhythm-go' }, '统计 ›'))
      const moreBtn = h('button', {
        class: 'wd-iconbtn wd-proj-more', type: 'button',
        title: '项目操作（标记重要 / 归档 / 移到回收站）', 'aria-label': '项目操作',
        dataset: { projectMenu: p.id },
        onClick: e => {
          e.stopPropagation()
          openMenu(e.currentTarget, [
            {
              label: important ? '取消重要标记' : '标记为重要',
              icon: 'pin',
              checked: important,
              onClick: () => patchProjectFlag(p.id, { important: !important }, important ? '已取消重要标记' : '已标记为重要项目'),
            },
            {
              label: archived ? '取消归档' : '归档项目',
              icon: 'archive',
              onClick: () => patchProjectFlag(p.id, { archivedAt: archived ? null : new Date().toISOString() }, archived ? '已取消归档，可以继续编辑' : '项目已归档，当前为只读'),
            },
            { divider: true },
            { label: '移到回收站…', icon: 'trash', onClick: () => deleteProjectFlow(p) },
          ])
        },
      }, ic('more', 15))
      return h('div', { class: 'wd-proj-wrap' + (archived ? ' archived' : '') + (important ? ' important' : ''), dataset: { projectId: p.id, projectCard: '1' } },
        h('div', {
          class: 'wd-card wd-proj-card',
          role: 'button', tabindex: '0',
          'aria-label': (archived ? '打开已归档项目（只读）：' : '打开项目：') + p.name,
          onClick: () => selectProject(p.id),
          onKeydown: e => {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectProject(p.id) }
          },
        },
          h('div', { class: 'wd-proj-titleline' },
            h('span', { class: 'wd-card-title' }, p.name),
            important ? h('span', { class: 'wd-proj-badge important', title: '重要项目：首页置顶，删除需输入项目名' }, ic('pin', 10), '重要') : null,
            archived ? h('span', { class: 'wd-proj-badge archived', title: '已归档项目：默认只读' }, '已归档') : null,
            h('span', { class: 'wd-proj-style', title: '引用样式' }, p.citationStyle === 'apa' ? 'APA 7' : 'GB/T 7714'),
          ),
          h('div', { class: 'wd-proj-meta1' },
            `${Math.max(0, Number(p.chapterCount) || 0)} 章 · ${fmtN(p.wordCount)} 字 · ` + (updated ? '更新于 ' + updated : '尚未保存修改')),
          h('div', { class: 'wd-proj-meta2' },
            rhythm,
            counts.length ? h('span', { class: 'wd-proj-counts' }, counts.join(' · ')) : null),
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
          toast('已取消归档，可以继续编辑')
          render()
        } catch (e) {
          btn.disabled = false
          toast(e.message || '取消归档失败', 'err')
        }
      } }, '取消归档')
      return h('div', { class: 'wd-archive-banner', role: 'status' },
        ic('archive', 15),
        h('div', { class: 'wd-archive-banner-main' },
          h('b', null, '此项目已归档，当前为只读'),
          h('span', null, `归档于 ${fmtTime(S.data.project.archivedAt) || '—'}；可阅读、导出，取消归档后才能修改内容。`),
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
      const statusLabel = zPending ? tr('正在检查 Zotero…') : zOk ? tr('Zotero 已连接') : tr('Zotero 未连接')
      const statusTip = zPending
        ? '正在检查本地 Zotero MCP 连接…'
        : zOk
          ? '本地 Zotero MCP 已连接，可以创建项目并同步文献。'
          : '未连接到本地 Zotero MCP 服务（http://127.0.0.1:23120/mcp）。请确认 Zotero 与 Zotero MCP 插件正在运行。'
      const newBtn = (cls) => h('button', { class: cls, type: 'button', title: tr('从 Zotero 或空白项目开始写作'), onClick: openNewProjectModal }, ic('plus', 15), tr('新建写作项目'))
      const hasProjects = projects.length > 0
      const subParts = [tr('{n} 个进行中', { n: active.length })]
      if (archived.length) subParts.push(tr('{n} 个已归档', { n: archived.length }))
      return h('div', { class: 'wd-home wd-scroll', 'data-scroll-key': 'home' },
        h('div', { class: 'wd-home-inner' },
          h('div', { class: 'wd-home-headrow' },
            h('div', { class: 'wd-home-heading' },
              h('h1', null, tr('写作项目')),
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
              h('div', { class: 'wd-home-notice-t' }, tr('未连接到本地 Zotero MCP 服务')),
              h('div', { class: 'wd-home-notice-s' }, '请确认 Zotero 与 Zotero MCP 插件正在运行（http://127.0.0.1:23120/mcp）。' + (zErr ? '（' + zErr + '）' : '')),
            ),
          ) : null,
          showBackupHealth ? h('div', { class: 'wd-home-health', role: 'status', dataset: { backupHealth: '1' } },
            ic('warn', 15),
            h('div', { class: 'wd-home-health-main' },
              h('div', { class: 'wd-home-health-t' }, tr('备份健康提醒')),
              h('div', { class: 'wd-home-health-s' }, bh.messages.slice(0, 2).join('；')),
            ),
            h('button', { class: 'wd-btn wd-btn-sm', type: 'button', onClick: () => openDataPanel() }, tr('查看备份')),
            h('button', { class: 'wd-iconbtn wd-home-health-x', type: 'button', title: '本次忽略提醒（可在设置 → 数据 → 备份与同步 重新开启）', 'aria-label': tr('忽略本次提醒'), onClick: (e) => { if (e && e.stopPropagation) e.stopPropagation(); S.transient.backupHealthDismissed = true; render() } }, ic('close', 12)),
          ) : null,
          h('div', { class: 'wd-wc-home-slot', dataset: { writingCalendarHome: '1' } }, renderHomeWritingCalendar()),
          !(S.transient.homeWcPending) && homeWritingActivityStale() ? (() => { void loadHomeWritingActivity(false); return null })() : null,
          active.length
            ? h('div', { class: 'wd-proj-list', dataset: { homeGroup: 'active' } }, active.map(homeProjectCard))
            : (archived.length
                ? h('div', { class: 'wd-home-group-empty' }, tr('没有进行中的项目；已归档的项目在下方，可随时取消归档。'))
                : h('div', { class: 'wd-home-empty' }, emptyState({
                    icon: 'folder',
                    title: '还没有写作项目',
                    hint: '点击「新建写作项目」开始：可以绑定 Zotero 的「写作项目」集合（文献、笔记、大纲和草稿都在项目里管理），也可以暂不绑定 Zotero、只创建本地写作项目。',
                    block: true,
                    action: newBtn('wd-btn wd-btn-primary wd-btn-sm'),
                  }))),
          archived.length ? h('details', { class: 'wd-home-archived', dataset: { homeGroup: 'archived' } },
            h('summary', { class: 'wd-home-archived-sum' }, tr('已归档 · {n}', { n: archived.length })),
            h('div', { class: 'wd-proj-list is-archived' }, archived.map(homeProjectCard)),
          ) : null,
          h('div', { class: 'wd-home-foot' },
            h('span', { class: 'wd-home-path', title: dataDir ? '本机数据目录：' + dataDir : '' }, ic('folder', 12), h('span', null, dataDir || tr('项目数据保存在本机'))),
            h('span', { class: 'wd-home-footlinks' },
              h('button', { class: 'wd-linkbtn', type: 'button', dataset: { homeBackupLink: '1' }, onClick: () => openDataPanel() }, tr('备份与恢复')),
              h('span', { class: 'wd-home-footsep', 'aria-hidden': 'true' }, '·'),
              h('button', { class: 'wd-linkbtn', type: 'button', dataset: { homeSettingsLink: '1' }, onClick: () => openSettingsPanel() }, tr('设置')),
            ),
          ),
        ))
    }
