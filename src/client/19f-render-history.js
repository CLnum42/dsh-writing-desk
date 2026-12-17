    /* ───────────────────────── render: history drawer (versions) ───────────────────────── */

    function toggleHistory(open) {
      S.historyOpen = open === undefined ? !S.historyOpen : !!open
      render()
    }

    function renderHistoryDrawer() {
      if (!S.historyOpen || !S.project) return null
      return h('div', { class: 'wd-drawer-wrap', onMousedown: e => { if (e.target === e.currentTarget) toggleHistory(false) } },
        h('aside', { class: 'wd-drawer', role: 'dialog', 'aria-label': '历史版本' },
          h('div', { class: 'wd-drawer-head' },
            h('span', { class: 'wd-mat-title' }, '历史版本'),
            h('span', { class: 'grow' }),
            h('button', { class: 'wd-iconbtn', title: '关闭', onClick: () => toggleHistory(false) }, ic('close', 13)),
          ),
          h('div', { class: 'wd-drawer-body' }, renderVersionsTab()),
        ),
      )
    }

    function renderVersionsTab() {
      return h('div', { class: 'wd-left-col', style: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' } },
        h('div', { class: 'wd-left-tools' },
          h('button', { class: 'wd-btn wd-btn-sm wd-btn-primary', onClick: createManualVersion }, ic('plus', 13), '保存当前版本'),
        ),
        h('div', { class: 'wd-left-list wd-scroll', 'data-scroll-key': 'list-versions' },
          S.versions.length
            ? S.versions.map(v => h('div', { class: 'wd-listitem', onClick: () => openVersionCompare(v.id) },
                h('div', { class: 't' }, v.label || '未命名版本'),
                h('div', { class: 's' },
                  h('span', null, fmtTime(v.createdAt)),
                  h('span', { class: 'wd-badge' }, `${v.wordCount || 0} 字`),
                  v.reason && v.reason.startsWith('before') ? h('span', { class: 'wd-badge wd-badge-warn' }, '自动') : null,
                ),
                h('div', { class: 'x' }, `${v.writtenCount ?? '—'}/${v.chapterCount ?? '—'} 节有内容 · 点击对比 / 恢复`),
              ))
            : h('div', { class: 'wd-empty' }, '还没有历史版本。\n每次应用 AI 生成/修订前会自动保存，也可以手动「保存当前版本」。'),
        ),
      )
    }
