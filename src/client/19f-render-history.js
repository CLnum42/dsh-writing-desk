    /* ───────────────────────── render: history drawer (versions) ───────────────────────── */


    function toggleHistory(open) {
      const next = open === undefined ? !S.ui.historyOpen : !!open
      if (next === !!S.ui.historyOpen) return
      if (next) {
        // 右侧抽屉共用同一槽位：忙时（AI 写作生成 / 写回、助手回答中）先提示等待，不切走
        try {
          const blocked = typeof rightSlotBlockReason === 'function' ? rightSlotBlockReason('history') : ''
          if (blocked) { toast(rightSlotBlockMessage(blocked), 'warn'); return }
        } catch { /* ignore */ }
        // 打开提交历史先收起文献详情 / AI 写作 / 助手停靠
        try { if (typeof closeDetailDrawer === 'function') closeDetailDrawer() } catch { /* ignore */ }
        try { if (typeof closeAiPopover === 'function') closeAiPopover() } catch { /* ignore */ }
        try { if (S.ui.aiw && S.ui.aiw.open && typeof aiwClose === 'function') aiwClose({ silent: true }) } catch { /* ignore */ }
        try { if (typeof assistantV2State !== 'undefined' && assistantV2State.open && typeof closeAssistantV2 === 'function') closeAssistantV2() } catch { /* ignore */ }
        try { if (typeof renderAiWritingPanel === 'function') renderAiWritingPanel() } catch { /* ignore */ }
      }
      S.ui.historyOpen = next
      if (!next) S.transient.versionPicks = []
      render()
      if (next) {
        if (!S.transient.historyEsc) {
          // Esc 关闭抽屉（上面有弹窗时交给弹窗自己处理）
          S.transient.historyEsc = e => {
            if (e.key !== 'Escape' || !S.ui.historyOpen || document.querySelector('.wd-overlay')) return
            e.stopPropagation()
            toggleHistory(false)
          }
          document.addEventListener('keydown', S.transient.historyEsc, true)
        }
        const close = document.querySelector('.wd-drawer .wd-iconbtn')
        if (close) close.focus()
      } else {
        if (S.transient.historyEsc) { document.removeEventListener('keydown', S.transient.historyEsc, true); S.transient.historyEsc = null }
        const btn = document.querySelector('[data-history-btn]')
        if (btn) btn.focus()
      }
    }

    function isAutoVersion(v) {
      return String(v.reason || '').startsWith('before')
    }

    function isAiVersion(v) {
      return /^before-(generate|generate-empty|revise|full-generate|plan|links)$/.test(String(v.reason || ''))
    }

    function toggleVersionPick(id, on) {
      const picks = (S.transient.versionPicks || []).filter(x => x !== id)
      if (on) {
        if (picks.length >= 2) toast(tr('version.selectMostTwoVersionsCompare'), 'warn')
        else picks.push(id)
      }
      S.transient.versionPicks = picks
      refreshRegions(['history'])
    }

    function comparePickedVersions() {
      const metas = (S.transient.versionPicks || []).map(id => S.data.versions.find(v => v.id === id)).filter(Boolean)
      if (metas.length !== 2) return
      metas.sort((x, y) => new Date(x.createdAt) - new Date(y.createdAt))
      openVersionCompare(metas[0].id, metas[1].id)
    }

    function renderHistoryDrawer() {
      if (!S.ui.historyOpen || !S.data.project) return null
      const drawerW = typeof rightSlotWidthPx === 'function' ? rightSlotWidthPx() : 0
      return h('div', { class: 'wd-drawer-wrap', onMousedown: e => { if (e.target === e.currentTarget) toggleHistory(false) } },
        h('aside', { class: 'wd-drawer', role: 'dialog', 'aria-modal': 'true', 'aria-label': tr('shell.historyAria'), style: drawerW ? { width: drawerW + 'px' } : null },
          h('div', { class: 'wd-drawer-head' },
            h('span', { class: 'wd-mat-title' }, tr('shell.historyAria')),
            h('span', { class: 'grow' }),
            h('button', { class: 'wd-iconbtn', title: tr('modal.close'), 'aria-label': tr('version.closeCommitHistory'), onClick: () => toggleHistory(false) }, ic('close', 13)),
          ),
          h('div', { class: 'wd-drawer-body', 'data-region': 'history' }, renderVersionsTab()),
        ),
      )
    }

    function renderVersionsTab() {
      const all = S.data.versions || []
      const manual = all.filter(v => !isAutoVersion(v))
      const commits = manual.filter(v => v.reason === 'commit')
      const auto = all.filter(isAutoVersion)
      const ai = all.filter(isAiVersion)
      const filter = S.ui.versionFilter === 'manual' ? 'commit' : (S.ui.versionFilter || 'all')
      const list = filter === 'commit' ? commits : filter === 'auto' ? auto : filter === 'ai' ? ai : all
      const picks = (S.transient.versionPicks || []).filter(id => all.some(v => v.id === id))
      const chip = (key, label, n) => h('button', {
        class: 'wd-seg-btn' + (filter === key ? ' on' : ''),
        type: 'button',
        'aria-pressed': String(filter === key),
        onClick: () => { S.ui.versionFilter = key; refreshRegions(['history']) },
      }, `${label} ${n}`)
      const commitReady = commitHasChanges()
      return h('div', { class: 'wd-left-col', style: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' } },
        h('div', { class: 'wd-left-tools' },
          h('span', { title: commitButtonTitle(commitReady) },
            h('button', { class: 'wd-btn wd-btn-sm wd-btn-primary wd-commit-btn', disabled: !commitReady, title: commitButtonTitle(commitReady), onClick: () => openCommitDialog() }, ic('check', 13), h('span', { class: 'wd-commit-btn-label' }, commitButtonLabel(commitReady))),
          ),
          h('span', { class: 'grow', style: { flex: 1 } }),
          h('button', { class: 'wd-btn wd-btn-sm', type: 'button', title: tr('planver.menuHistoryDesc'), onClick: () => openPlanVersionsModal() }, tr('planver.openFromHistory')),
          h('div', { class: 'wd-seg', role: 'group', 'aria-label': tr('version.versionFilter') }, chip('all', tr('lib.material.all'), all.length), chip('commit', tr('settings.commit'), commits.length), chip('auto', tr('modal.auto'), auto.length), chip('ai', 'AI', ai.length)),
        ),
        picks.length
          ? h('div', { class: 'wd-import-bar', style: { display: 'flex', alignItems: 'center', gap: '6px', padding: '6px 10px' } },
              h('span', { style: { flex: 1 } }, picks.length === 2 ? String(tr('version.versionsSelected', { n: 2 })) : String(tr('version.selectAnotherVersionCompare'))),
              picks.length === 2 ? h('button', { class: 'wd-btn wd-btn-sm wd-btn-primary', onClick: comparePickedVersions }, tr('version.compareEachOther')) : null,
              h('button', { class: 'wd-btn wd-btn-sm', onClick: () => { S.transient.versionPicks = []; refreshRegions(['history']) } }, tr('version.clear')),
            )
          : null,
        h('div', { class: 'wd-left-list wd-scroll', 'data-scroll-key': 'list-versions' },
          list.length
            ? list.map(v => {
                const versionLabelText = String(v.label || tr('version.untitledVersion'))
                return h('div', { class: 'wd-listitem', onClick: () => openVersionCompare(v.id) },
                h('div', { class: 't', style: { display: 'flex', alignItems: 'center', gap: '6px' } },
                  h('input', {
                    type: 'checkbox',
                    checked: picks.includes(v.id),
                    title: tr('version.selectComparisonUpTwo'),
                    'aria-label': (tr('version.selectComparison', { versionLabelText: (versionLabelText) })),
                    onClick: e => e.stopPropagation(),
                    onChange: e => toggleVersionPick(v.id, e.target.checked),
                  }),
                  h('button', {
                    type: 'button', class: 'wd-vhist-name', title: versionLabelText,
                    onClick: e => { if (e && typeof e.stopPropagation === 'function') e.stopPropagation(); openVersionCompare(v.id) },
                  }, versionLabelText),
                  h('button', {
                    type: 'button', class: 'wd-iconbtn wd-vhist-edit', title: tr('version.renameEditNotes'),
                    'aria-label': (tr('version.renameAddNote', { versionLabelText: (versionLabelText) })),
                    onClick: e => { if (e && typeof e.stopPropagation === 'function') e.stopPropagation(); openVersionMetaDialog(v) },
                  }, ic('pen', 12)),
                ),
                h('div', { class: 's' },
                  h('span', null, fmtTime(v.createdAt)),
                  h('span', { class: 'wd-badge' }, writingCountText('versionWords', { wordCount: (v.wordCount || 0) })),
                  isAiVersion(v) ? h('span', { class: 'wd-badge wd-badge-accent', title: tr('version.snapshotSavedAutomaticallyBeforeAI') }, 'AI') : isAutoVersion(v) ? h('span', { class: 'wd-badge wd-badge-warn' }, tr('modal.auto')) : (v.reason === 'commit' ? h('span', { class: 'wd-badge wd-badge-accent' }, tr('settings.commit')) : h('span', { class: 'wd-badge' }, tr('version.manual2'))),
                ),
                h('div', { class: 'x' }, tr('version.bodyCoverageLine', { written: v.writtenCount ?? '—', total: v.chapterCount ?? '—' })),
                v.note ? h('div', { class: 'wd-vhist-note', title: v.note }, v.note) : null,
              ) })
            : all.length ? emptyState({ icon: 'search', title: tr('version.noVersionsUnderThisFilter') }) : emptyState({ icon: 'history', title: tr('version.noCommitHistoryYet'), hint: tr('version.afterWritingClickCommitVersion') }),
        ),
      )
    }
