    /* ───────────────────────── render: history drawer (versions) ───────────────────────── */

    let historyEsc = null

    function toggleHistory(open) {
      const next = open === undefined ? !S.ui.historyOpen : !!open
      if (next === !!S.ui.historyOpen) return
      S.ui.historyOpen = next
      if (!next) S.transient.versionPicks = []
      render()
      if (next) {
        if (!historyEsc) {
          // Esc 关闭抽屉（上面有弹窗时交给弹窗自己处理）
          historyEsc = e => {
            if (e.key !== 'Escape' || !S.ui.historyOpen || document.querySelector('.wd-overlay')) return
            e.stopPropagation()
            toggleHistory(false)
          }
          document.addEventListener('keydown', historyEsc, true)
        }
        const close = document.querySelector('.wd-drawer .wd-iconbtn')
        if (close) close.focus()
      } else {
        if (historyEsc) { document.removeEventListener('keydown', historyEsc, true); historyEsc = null }
        const btn = document.querySelector('[data-history-btn]')
        if (btn) btn.focus()
      }
    }

    function isAutoVersion(v) {
      return String(v.reason || '').startsWith('before')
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
        h('aside', { class: 'wd-drawer', role: 'dialog', 'aria-modal': 'true', 'aria-label': '历史版本' },
          h('div', { class: 'wd-drawer-head' },
            h('span', { class: 'wd-mat-title' }, '历史版本'),
            h('span', { class: 'grow' }),
            h('button', { class: 'wd-iconbtn', title: '关闭', 'aria-label': '关闭历史版本', onClick: () => toggleHistory(false) }, ic('close', 13)),
          ),
          h('div', { class: 'wd-drawer-body', 'data-region': 'history' }, renderVersionsTab()),
        ),
      )
    }

    function renderVersionsTab() {
      const all = S.data.versions || []
      const manual = all.filter(v => !isAutoVersion(v))
      const auto = all.filter(isAutoVersion)
      const filter = S.ui.versionFilter || 'all'
      const list = filter === 'manual' ? manual : filter === 'auto' ? auto : all
      const picks = (S.transient.versionPicks || []).filter(id => all.some(v => v.id === id))
      const chip = (key, label, n) => h('button', {
        class: 'wd-seg-btn' + (filter === key ? ' on' : ''),
        type: 'button',
        'aria-pressed': String(filter === key),
        onClick: () => { S.ui.versionFilter = key; refreshRegions(['history']) },
      }, `${label} ${n}`)
      return h('div', { class: 'wd-left-col', style: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' } },
        h('div', { class: 'wd-left-tools' },
          h('button', { class: 'wd-btn wd-btn-sm wd-btn-primary', onClick: createManualVersion }, ic('plus', 13), '保存当前版本'),
          h('span', { class: 'grow', style: { flex: 1 } }),
          h('div', { class: 'wd-seg', role: 'group', 'aria-label': '版本筛选' }, chip('all', '全部', all.length), chip('manual', '手动', manual.length), chip('auto', '自动', auto.length)),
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
                  h('span', null, v.label || '未命名版本'),
                ),
                h('div', { class: 's' },
                  h('span', null, fmtTime(v.createdAt)),
                  h('span', { class: 'wd-badge' }, `${v.wordCount || 0} 字`),
                  isAutoVersion(v) ? h('span', { class: 'wd-badge wd-badge-warn' }, '自动') : h('span', { class: 'wd-badge' }, '手动'),
                ),
                h('div', { class: 'x' }, `${v.writtenCount ?? '—'}/${v.chapterCount ?? '—'} 节有内容 · 点击与当前内容对比 / 恢复`),
              ))
            : h('div', { class: 'wd-empty' }, all.length ? '该筛选条件下没有版本。' : '还没有历史版本。\n每次应用 AI 生成/修订前会自动保存，也可以手动「保存当前版本」。'),
        ),
      )
    }
