    function renderRefsTab() {
      const navEl = h('aside', { class: 'wd-note-nav wd-ref-nav wd-scroll', 'aria-label': '文献分类' })
      const search = h('input', { class: 'wd-input', placeholder: '筛选文献（标题 / 作者 / 年份 / 类型 / 键）…', style: { flex: 1, minWidth: '100px' }, value: S.ui.refFilter, 'data-focus-key': 'filter-refs' })
      const sortSel = libSelect([['year', '年份（新→旧）'], ['yearAsc', '年份（旧→新）'], ['title', '标题']], S.ui.refSort, '排序', v => { S.ui.refSort = v; renderList() })
      const syncLbl = h('span', { class: 'wd-faint wd-ref-sync-lbl', title: S.data.project && S.data.project.lastSyncAt ? `上次同步：${fmtTime(S.data.project.lastSyncAt)}` : '尚未同步' }, S.data.project && S.data.project.lastSyncAt ? `同步于 ${fmtTime(S.data.project.lastSyncAt)}` : '尚未同步')
      const chipsHost = h('div', { class: 'wd-note-chips' })
      const filterBadge = h('span', { class: 'wd-ref-filter-n', style: { display: 'none' } }, '0')
      const filterBtn = h('button', {
        class: 'wd-btn wd-btn-sm wd-ref-filter-btn', type: 'button', dataset: { refFilterBtn: '1' },
        title: '按文献类型、主题标签筛选（可多选）', 'aria-haspopup': 'dialog', 'aria-expanded': 'false',
        onClick: () => openLibFilterPop(filterBtn, (box, refresh, foot) => renderFilterPop(box, refresh, foot)),
      }, ic('select', 13), '筛选', filterBadge, ic('down', 11))
      const syncBtn = h('button', {
        class: 'wd-btn wd-btn-sm wd-ref-sync-btn', type: 'button', dataset: { refSyncZotero: '1' },
        title: '从 Zotero 集合同步文献，并刷新集合目录与文献归属（只同步书目，不改你写的内容）',
        'aria-label': '同步 Zotero 文献',
        onClick: () => runRefSyncFromZotero(syncBtn),
      }, ic('refresh', 13), '同步')
      // 栏头右端操作簇：列表模式动作「筛选」+ 类别主操作「同步」（唯一入口；左下「＋ 导入」是全局导入中心）
      const refActions = h('div', { class: 'wd-note-actions' }, filterBtn, syncBtn)
      const listEl = h('div', { class: 'wd-left-list wd-scroll', 'data-scroll-key': 'list-refs' })
      const scopeTitle = h('span', { class: 'wd-note-scope-title' })
      const scopeCount = h('span', { class: 'wd-note-scope-count' })
      const clearBtn = h('button', { class: 'wd-linkbtn', title: '回到全部文献并清除所有筛选', onClick: () => { resetRefFilters(); paintNav(); renderList(); closeNoteNavDrawer() } }, '清除筛选')
      const navToggle = h('button', {
        class: 'wd-iconbtn wd-note-nav-toggle', type: 'button',
        title: '展开 / 收起文献导航', 'aria-label': '展开或收起文献导航',
        'aria-expanded': String(S.ui.leftOpen !== false),
        onClick: e => toggleLibNavControl(e.currentTarget),
      }, ic('rows', 14))

      // 筛选浮层内容（每次选择后重绘自身，浮层保持打开以便连续多选）
      const renderFilterPop = (box, refresh, foot) => {
        const refs = S.data.refs || []
        const typeCounts = new Map()
        for (const r of refs) {
          const k = r.itemType || ''
          typeCounts.set(k, (typeCounts.get(k) || 0) + 1)
        }
        const typeOn = new Set(S.ui.refTypeFilters || [])
        box.appendChild(h('div', { class: 'wd-filter-pop-sec' },
          h('div', { class: 'wd-filter-pop-label' }, '类型（可多选）'),
          typeCounts.size
            ? h('div', { class: 'wd-filter-pop-chips' }, ...[...typeCounts.entries()].sort((a, b) => b[1] - a[1] || refTypeLabel(a[0]).localeCompare(refTypeLabel(b[0]), 'zh')).map(([type, count]) => h('button', {
              class: 'wd-filter-chip' + (typeOn.has(type) ? ' on' : ''), type: 'button', dataset: { refType: type },
              'aria-pressed': String(typeOn.has(type)), title: `类型：${refTypeLabel(type)}（可与其它筛选叠加）`,
              onClick: () => { onPick('type', type); refresh() },
            }, h('span', null, refTypeLabel(type)), h('span', { class: 'wd-filter-chip-n' }, String(count)))))
            : h('div', { class: 'wd-faint' }, '同步文献后显示类型'),
        ))
        const tagCounts = new Map()
        for (const r of refs) {
          for (const tag of (Array.isArray(r.tags) ? r.tags : [])) {
            if (typeof tag !== 'string' || !tag) continue
            tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1)
          }
        }
        const tagOn = new Set(S.ui.refTagFilters || [])
        const shownTags = [...tagCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh')).slice(0, 30)
        // 已选中的标签即使排在 30 名之外也要显示，方便取消
        for (const t of tagOn) if (tagCounts.has(t) && !shownTags.some(([k]) => k === t)) shownTags.push([t, tagCounts.get(t)])
        box.appendChild(h('div', { class: 'wd-filter-pop-sec' },
          h('div', { class: 'wd-filter-pop-label' }, '主题标签（可多选）'),
          shownTags.length
            ? h('div', { class: 'wd-filter-pop-chips' }, ...shownTags.map(([tag, count]) => h('button', {
              class: 'wd-filter-chip' + (tagOn.has(tag) ? ' on' : ''), type: 'button', dataset: { refTag: tag },
              'aria-pressed': String(tagOn.has(tag)), title: `主题标签 #${tag}：${count} 条（多选为同时包含）`,
              onClick: () => { onPick('tag', tag); refresh() },
            }, '#' + tag, h('span', { class: 'wd-filter-chip-n' }, String(count)))))
            : h('div', { class: 'wd-faint' }, '文献还没有 Zotero 标签'),
        ))
        const activeN = typeOn.size + tagOn.size
        foot.appendChild(h('div', { class: 'wd-filter-pop-foot-inner' },
          h('span', { class: 'wd-faint' }, activeN ? `已选 ${activeN} 项` : '可多选；再点一次取消'),
          h('span', { class: 'grow' }),
          h('button', {
            class: 'wd-btn wd-btn-sm', type: 'button', disabled: !activeN, dataset: { refFilterClear: '1' },
            title: '只清除类型与标签筛选（保留范围 / 集合 / 章节）',
            onClick: () => { S.ui.refTypeFilters = []; S.ui.refTagFilters = []; paintNav(); renderList(); refresh() },
          }, '清除类型与标签'),
        ))
      }
      const updateFilterBtn = () => {
        const n = (S.ui.refTypeFilters || []).length + (S.ui.refTagFilters || []).length
        filterBadge.textContent = String(n)
        filterBadge.style.display = n ? '' : 'none'
      }

      const paintChips = () => paintFilterChips(chipsHost, refFilterChips(), () => { paintNav(); renderList(); closeNoteNavDrawer() }, { toggleDisplay: true })

      const renderList = () => {
        const top = listEl.scrollTop
        listEl.innerHTML = ''
        const visible = refVisibleRefs()
        appendChildren(listEl, [buildRefItems(visible)])
        listEl.scrollTop = top
        scopeTitle.textContent = refScopeLabel()
        scopeCount.textContent = refHasPrimaryFilter() ? `共 ${visible.length} 条` : ''
        clearBtn.style.display = refHasPrimaryFilter() ? 'inline-flex' : 'none'
        updateFilterBtn()
        paintChips()
      }

      const onPick = (kind, value) => {
        if (kind === 'collection') S.ui.refCollectionKey = S.ui.refCollectionKey === value ? '' : value
        else if (kind === 'type') {
          const cur = new Set(S.ui.refTypeFilters || [])
          if (cur.has(value)) cur.delete(value); else cur.add(value)
          S.ui.refTypeFilters = [...cur]
        } else if (kind === 'tag') {
          const cur = new Set(S.ui.refTagFilters || [])
          if (cur.has(value)) cur.delete(value); else cur.add(value)
          S.ui.refTagFilters = [...cur]
        } else if (kind === 'chapter') S.ui.refOnlyChapter = !S.ui.refOnlyChapter
        else if (kind === 'cited') S.ui.refOnlyCited = !S.ui.refOnlyCited
        paintNav()
        renderList()
        closeNoteNavDrawer()
      }

      const paintNav = () => {
        const refs = S.data.refs || []
        const nodes = refTreeNodes()
        const ctx = refContext()
        // 左栏骨架（栏头 / 四类导航 / 底部导入）由 setLibNavContent 统一装配，secs 只放当前类别的筛选区
        const secs = []

        secs.push(h('div', { class: 'wd-note-nav-sec' },
          h('div', { class: 'wd-note-nav-title' }, '范围'),
          h('button', {
            class: 'wd-note-nav-item' + (!S.ui.refCollectionKey ? ' active' : ''),
            type: 'button', dataset: { refScope: 'all' },
            title: '不限集合，显示项目文献池里的全部文献',
            onClick: () => onPick('collection', ''),
          }, h('span', { class: 'wd-note-nav-label' }, '全部文献'), h('span', { class: 'wd-note-nav-n' }, String(refs.length))),
        ))

        const collSec = h('div', { class: 'wd-note-nav-sec' }, h('div', { class: 'wd-note-nav-title' }, 'Zotero 集合'))
        if (!nodes.length) {
          collSec.appendChild(emptyState({ compact: true, title: S.data.project && S.data.project.zotero && S.data.project.zotero.collectionKey ? '同步 Zotero 后显示集合目录' : '尚未绑定 Zotero 集合' }))
        } else {
          const byParent = new Map()
          for (const node of nodes) {
            const p = node.parentKey || ''
            if (!byParent.has(p)) byParent.set(p, [])
            byParent.get(p).push(node)
          }
          const roots = byParent.get('') || []
          const rows = []
          const walk = (node, depth) => {
            const children = byParent.get(node.key) || []
            const collapsed = !!(S.ui.refCollapsed && S.ui.refCollapsed[node.key])
            const count = refs.filter(r => refInCollection(r, node.key, nodes)).length
            rows.push(h('div', { class: 'wd-ref-tree-row', style: { paddingLeft: (depth * 12) + 'px' } },
              children.length
                ? h('button', {
                  class: 'wd-ref-tree-toggle', type: 'button',
                  title: collapsed ? '展开子集合' : '折叠子集合',
                  'aria-label': collapsed ? '展开子集合' : '折叠子集合',
                  'aria-expanded': String(!collapsed),
                  onClick: e => {
                    e.stopPropagation()
                    S.ui.refCollapsed = { ...(S.ui.refCollapsed || {}), [node.key]: !collapsed }
                    saveUiPrefs()
                    paintNav()
                  },
                }, ic(collapsed ? 'right' : 'down', 12))
                : h('span', { class: 'wd-ref-tree-spacer', 'aria-hidden': 'true' }),
              h('button', {
                class: 'wd-note-nav-item' + (S.ui.refCollectionKey === node.key ? ' active' : ''),
                type: 'button', dataset: { collectionKey: node.key },
                title: (node.name || '未命名集合') + (children.length ? '（含子集合）' : ''),
                onClick: () => onPick('collection', node.key),
              }, h('span', { class: 'wd-note-nav-label' }, node.name || '未命名集合'), h('span', { class: 'wd-note-nav-n' }, String(count))),
            ))
            if (!collapsed) for (const ch of children) walk(ch, depth + 1)
          }
          for (const r of roots) walk(r, 0)
          appendChildren(collSec, rows)
        }
        secs.push(collSec)

        // 类型 / 主题标签筛选移入清单栏头「筛选」弹出的浮层（可多选、不占左栏高度），左栏只留范围 / 集合 / 所选章节
        const chapterTitle = ctx.hit && ctx.hit.node ? (ctx.hit.node.title || '未命名章节') : ''
        const chapterSec = h('div', { class: 'wd-note-nav-sec' }, h('div', { class: 'wd-note-nav-title' }, '所选章节'))
        if (ctx.hit) chapterSec.appendChild(h('div', { class: 'wd-ref-chapter-name', title: chapterTitle }, chapterTitle))
        else chapterSec.appendChild(emptyState({ compact: true, title: '先在 ② 大纲里选一个章节' }))
        chapterSec.appendChild(h('button', {
          class: 'wd-note-nav-item' + (S.ui.refOnlyChapter ? ' active' : ''),
          type: 'button', dataset: { refFlag: 'chapter' },
          disabled: !ctx.hit,
          title: ctx.hit ? `只看已加入所选章节「${chapterTitle}」可引范围的文献` : '先选一个章节',
          onClick: () => onPick('chapter'),
        }, h('span', { class: 'wd-note-nav-label' }, '可引范围'), h('span', { class: 'wd-note-nav-n' }, String(ctx.chapterKeys.size))))
        chapterSec.appendChild(h('button', {
          class: 'wd-note-nav-item' + (S.ui.refOnlyCited ? ' active' : ''),
          type: 'button', dataset: { refFlag: 'cited' },
          disabled: !ctx.hit,
          title: ctx.hit ? `只看所选章节「${chapterTitle}」正文已经引用过的文献` : '先选一个章节',
          onClick: () => onPick('cited'),
        }, h('span', { class: 'wd-note-nav-label' }, '已引用'), h('span', { class: 'wd-note-nav-n' }, String(ctx.cited.size))))
        secs.push(chapterSec)

        setLibNavContent(navEl, secs)
      }

      S.transient.libListRefresh = renderList
      S.transient.libNavRefresh = paintNav
      S.transient.libBarRefresh = null
      search.addEventListener('input', () => { S.ui.refFilter = search.value; renderList() })
      paintNav()
      renderList()
      const navBackdrop = h('div', { class: 'wd-note-nav-backdrop', 'aria-hidden': 'true', onClick: () => closeNoteNavDrawer() })
      return [
        navEl,
        navBackdrop,
        h('div', { class: 'wd-left-col wd-note-list-col wd-ref-list-col' },
          h('div', { class: 'wd-note-list-head' },
            navToggle,
            h('div', { class: 'wd-note-list-head-main' }, scopeTitle, scopeCount),
            clearBtn,
            refActions,
          ),
          h('div', { class: 'wd-left-tools wd-note-tools-row' }, search, sortSel),
          syncLbl,
          chipsHost,
          listEl,
        ),
      ]
    }

    /** 4.4 同步 Zotero 文献：栏头「同步」与文献空态主按钮共用同一动作（防重入 + busy 态）。 */
    function runRefSyncFromZotero(btn) {
      if (S.transient._syncingRefs) return
      if (btn) { btn.disabled = true; btn.classList.add('is-busy') }
      Promise.resolve(syncRefsFromZotero()).finally(() => { if (btn) { btn.disabled = false; btn.classList.remove('is-busy') } })
    }

    function buildRefItems(list = refVisibleRefs()) {
      const ctx = refContext()
      if (!list.length) {
        if (S.data.refs.length && (refHasPrimaryFilter() || S.ui.refFilter.trim())) {
          return emptyState({ icon: 'search', title: '当前筛选下还没有文献', hint: '可以在左栏取消筛选，或点上方「清除筛选」。' })
        }
        if (S.data.refs.length) return emptyState({ icon: 'search', title: '没有匹配的文献。' })
        return S.data.project && S.data.project.zotero?.collectionKey
          ? emptyState({
              icon: 'book', title: 'Zotero 集合中还没有文献',
              hint: `在 Zotero 中给集合「${S.data.project.name}」添加文献后，点下面的「同步 Zotero 集合」拉取书目（只同步书目，不改你写的内容）。`,
              action: h('button', {
                class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', dataset: { refEmptySync: '1' },
                title: '从 Zotero 集合同步文献，并刷新集合目录与文献归属',
                onClick: e => runRefSyncFromZotero((e && e.currentTarget) || null),
              }, ic('refresh', 13), '同步 Zotero 集合'),
            })
          : emptyState({ icon: 'book', title: '暂无文献。' })
      }
      const chapterTitle = ctx.hit && ctx.hit.node ? (ctx.hit.node.title || '未命名章节') : '所选章节'
      return list.map(r => {
        const workers = (r.creators || []).map(c => c.lastName || c.name || c.firstName || '').filter(Boolean)
        return h('div', {
          class: 'wd-listitem' + (isActiveLibDetail('ref', r.key) ? ' active' : ''),
          dataset: { refKey: r.key },
          onClick: () => openLibDetail('ref', r.key),
        },
          h('div', { class: 't' }, r.title || r.key),
          h('div', { class: 's' },
            h('span', null, `${workers.slice(0, 2).join(', ') || '佚名'} · ${fmtRefDate(r.date)}`),
            h('span', { class: 'wd-badge', title: r.itemType || '' }, refTypeLabel(r.itemType)),
            r.status === 'leftProject' ? h('span', { class: 'wd-badge wd-badge-warn', title: '仍在你 Zotero 的文献库里，只是不在本项目绑定的集合中；记录保留、引用不受影响；移回集合后下次同步自动恢复' }, '已移出项目集合') : null,
            r.status === 'missing' ? h('span', { class: 'wd-badge wd-badge-err', title: 'Zotero 里已查不到这条文献（可能已移入回收站或删除）；记录与引用都保留，恢复条目后下次同步自动回到正常' }, '已不在 Zotero') : null,
            r.attachmentChangedAt ? h('span', { class: 'wd-badge wd-badge-warn', title: ({ replaced: 'PDF 附件已更换：旧批注的打开链接会改为打开文献条目，不再跳旧 PDF', removed: '有附件被移除：旧批注的打开链接可能改为打开文献条目，请核对', modified: '附件大小或类型有变，可能已重新识别或增删页：已导入的批注页码可能偏移，请核对', added: '新增了附件；已导入的批注与截图不受影响' })[r.attachmentChangeKind] || '附件有变化，请核对附件与批注位置' }, r.attachmentChangeKind === 'modified' ? '附件可能有变' : '附件已变更') : null,
            ctx.cited.has(r.key) ? h('span', { class: 'wd-badge wd-badge-ok', title: `所选章节「${chapterTitle}」正文已引用这条文献` }, '已引用') : null,
            ctx.chapterKeys.has(r.key) ? h('span', { class: 'wd-badge wd-badge-accent', title: `已加入所选章节「${chapterTitle}」的可引范围` }, '章节可引') : null,
          ),
        )
      })
    }
