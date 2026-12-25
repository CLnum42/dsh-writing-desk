    /* ───────────────────────── render: history drawer (versions) ───────────────────────── */


    function toggleHistory(open) {
      const next = open === undefined ? !S.ui.historyOpen : !!open
      if (next === !!S.ui.historyOpen) return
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
        if (picks.length >= 2) toast('最多选两个版本进行比对', 'warn')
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
      return h('div', { class: 'wd-drawer-wrap', onMousedown: e => { if (e.target === e.currentTarget) toggleHistory(false) } },
        h('aside', { class: 'wd-drawer', role: 'dialog', 'aria-modal': 'true', 'aria-label': '提交历史' },
          h('div', { class: 'wd-drawer-head' },
            h('span', { class: 'wd-mat-title' }, '提交历史'),
            h('span', { class: 'grow' }),
            h('button', { class: 'wd-iconbtn', title: '关闭', 'aria-label': '关闭提交历史', onClick: () => toggleHistory(false) }, ic('close', 13)),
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
          h('div', { class: 'wd-seg', role: 'group', 'aria-label': '版本筛选' }, chip('all', '全部', all.length), chip('commit', '提交', commits.length), chip('auto', '自动', auto.length), chip('ai', 'AI', ai.length)),
        ),
        picks.length
          ? h('div', { class: 'wd-import-bar', style: { display: 'flex', alignItems: 'center', gap: '6px', padding: '6px 10px' } },
              h('span', { style: { flex: 1 } }, picks.length === 2 ? '已选 2 个版本' : '再选一个版本进行比对'),
              picks.length === 2 ? h('button', { class: 'wd-btn wd-btn-sm wd-btn-primary', onClick: comparePickedVersions }, '互相比对') : null,
              h('button', { class: 'wd-btn wd-btn-sm', onClick: () => { S.transient.versionPicks = []; refreshRegions(['history']) } }, '清除'),
            )
          : null,
        h('div', { class: 'wd-left-list wd-scroll', 'data-scroll-key': 'list-versions' },
          list.length
            ? list.map(v => h('div', { class: 'wd-listitem', onClick: () => openVersionCompare(v.id) },
                h('div', { class: 't', style: { display: 'flex', alignItems: 'center', gap: '6px' } },
                  h('input', {
                    type: 'checkbox',
                    checked: picks.includes(v.id),
                    title: '选为比对（最多两个）',
                    'aria-label': `把「${v.label || '未命名版本'}」选为比对`,
                    onClick: e => e.stopPropagation(),
                    onChange: e => toggleVersionPick(v.id, e.target.checked),
                  }),
                  h('span', { class: 'wd-vhist-name' }, v.label || '未命名版本'),
                  h('button', {
                    type: 'button', class: 'wd-iconbtn wd-vhist-edit', title: '重命名 / 写备注',
                    'aria-label': `重命名或写备注：${v.label || '未命名版本'}`,
                    onClick: e => { if (e && typeof e.stopPropagation === 'function') e.stopPropagation(); openVersionMetaDialog(v) },
                  }, ic('pen', 12)),
                ),
                h('div', { class: 's' },
                  h('span', null, fmtTime(v.createdAt)),
                  h('span', { class: 'wd-badge' }, `${v.wordCount || 0} 字`),
                  isAiVersion(v) ? h('span', { class: 'wd-badge wd-badge-accent', title: 'AI 写入前自动保存的快照' }, 'AI') : isAutoVersion(v) ? h('span', { class: 'wd-badge wd-badge-warn' }, '自动') : (v.reason === 'commit' ? h('span', { class: 'wd-badge wd-badge-accent' }, '提交') : h('span', { class: 'wd-badge' }, '手动')),
                ),
                h('div', { class: 'x' }, `${v.writtenCount ?? '—'}/${v.chapterCount ?? '—'} 节有内容 · 点击与当前内容对比 / 恢复`),
                v.note ? h('div', { class: 'wd-vhist-note', title: v.note }, v.note) : null,
              ))
            : all.length ? emptyState({ icon: 'search', title: '该筛选条件下没有版本。' }) : emptyState({ icon: 'history', title: '还没有提交历史', hint: '写完后点「版本提交」保存整书版本，可随时对比或恢复。' }),
        ),
      )
    }
