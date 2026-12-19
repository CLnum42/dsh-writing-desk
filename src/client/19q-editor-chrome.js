/* ───────────────────────── ③ 章节 / ④ 全文共用的编辑器外框（顶行 + 底栏） ─────────────────────────
     *
     * 章节页与全文页在「可见的编辑器外壳」上使用同一套模块：
     *   - buildDocTopbar：最左保存 / 撤销 / 重做，其后提交状态，最右 ✦ AI 辅助 + 提交版本；
     *   - buildEditorFoot：左下角字数 / 目标字数 + 进度条，右下角引用检查问题数（点击查看详情）。
     * 两页的差异只在上下文类名与数据来源：章节取当前章，全文取全书汇总。
     * 正文持久化仍是「章节页整章一个 ProseMirror，全文页每节一个懒挂载 ProseMirror」，
     * 共享的是外框、工具条与交互反馈，不把全书迁进一个巨型编辑器。
     */

    /** 顶部提交状态：圆点 + 文案（章节与全文共用；hidden 时保留节点供局部刷新）。 */
    function buildDocCommitChip(opts) {
      const o = opts || {}
      const key = o.key || 'empty'
      const dot = o.dot || h('span', { class: 'wd-dot wd-dot-' + key, 'aria-hidden': 'true' })
      return h('span', {
        class: 'wd-commit-state wd-commit-state-' + key,
        title: o.title || '',
        style: { display: o.hidden ? 'none' : '' },
      }, dot, h('span', { class: 'wd-commit-label' }, o.label || ''))
    }

    /** 章节页 / 全文页一致的文稿级顶行：左（历史按钮 + 状态），右（AI 辅助 + 提交版本）。 */
    function buildDocTopbar(opts) {
      const o = opts || {}
      const ready = !!o.commitReady
      const commitBtn = h('button', {
        class: 'wd-btn wd-btn-sm wd-btn-primary wd-commit-btn',
        type: 'button',
        disabled: !ready,
        title: commitButtonTitle(ready),
        onClick: () => openCommitDialog(),
      }, ic('check', 13), h('span', { class: 'wd-commit-btn-label' }, commitButtonLabel(ready)))
      const cls = 'wd-doc-toolbar' + (o.className ? ' ' + o.className : '')
      const leftCls = 'wd-doc-toolbar-left' + (o.leftClass ? ' ' + o.leftClass : '')
      return h('div', { class: cls },
        h('div', { class: leftCls },
          o.historyBar || null,
          o.statusEl || null,
        ),
        h('span', { class: 'grow' }),
        o.aiTrigger || null,
        commitBtn,
      )
    }

    /** 底栏字数文案（有目标时显示「当前 / 目标 字」，否则只显示「当前 字」）。 */
    function editorFootWordLabel(words, target) {
      const w = Number(words) || 0
      const t = Number(target) || 0
      return t ? `${w} / ${t} 字` : `${w} 字`
    }

    /** 章节页与全文页一致的底部状态栏：字数 + 目标进度 + 引用检查数。 */
    function buildEditorFoot(opts) {
      const o = opts || {}
      const words = Number(o.words) || 0
      const target = Number(o.target) || 0
      const iss = o.issues || (typeof clientIssues === 'function' ? clientIssues() : { total: 0 })
      const total = iss && Number(iss.total) ? Number(iss.total) : 0
      const pct = target ? Math.min(100, Math.round(words / target * 100)) : 0
      return h('div', { class: 'wd-editor-foot' + (o.className ? ' ' + o.className : '') },
        h('span', { class: 'wd-draft-words' }, editorFootWordLabel(words, target)),
        target ? h('span', { class: 'wd-draft-progress', title: `目标 ${target} 字，已完成 ${pct}%` }, h('i', { style: { width: `${pct}%` } })) : null,
        h('span', { class: 'grow' }),
        h('span', {
          class: 'wd-draft-issues wd-issue-link',
          title: '点击查看引用检查',
          style: { display: total ? '' : 'none' },
          onClick: () => { if (typeof clientIssues === 'function' && clientIssues().total) checkIssuesDialog() },
        }, total ? `⚠ ${total} 处引用需检查` : ''),
      )
    }

    /** 就地刷新底栏字数 / 进度条（不重建 DOM，不打断输入）。 */
    function refreshEditorFootWords(footEl, words, target) {
      if (!footEl || !footEl.querySelector) return
      const w = Number(words) || 0
      const t = Number(target) || 0
      const wordsEl = footEl.querySelector('.wd-draft-words')
      if (wordsEl) wordsEl.textContent = editorFootWordLabel(w, t)
      const bar = footEl.querySelector('.wd-draft-progress > i')
      if (bar) bar.style.width = t ? `${Math.min(100, Math.round(w / t * 100))}%` : '0%'
      const prog = footEl.querySelector('.wd-draft-progress')
      if (prog) prog.title = t ? `目标 ${t} 字，已完成 ${Math.min(100, Math.round(w / t * 100))}%` : ''
    }

    /** 就地刷新底栏引用检查数。 */
    function refreshEditorFootIssues(footEl, issues) {
      if (!footEl || !footEl.querySelector) return
      const el = footEl.querySelector('.wd-draft-issues')
      if (!el) return
      const s = issues || (typeof clientIssues === 'function' ? clientIssues() : { total: 0 })
      const total = s && Number(s.total) ? Number(s.total) : 0
      el.textContent = total ? `⚠ ${total} 处引用需检查` : ''
      try { el.style.display = total ? '' : 'none' } catch { /* ignore */ }
    }

    /** 就地刷新顶部提交状态（圆点 + 文案 + 可见性）。 */
    function syncDocCommitChip(el, opts) {
      if (!el) return
      const o = opts || {}
      const key = o.key || 'empty'
      el.className = 'wd-commit-state wd-commit-state-' + key
      el.title = o.title || ''
      el.style.display = o.hidden ? 'none' : ''
      const dot = el.querySelector('.wd-dot')
      if (dot) {
        dot.className = 'wd-dot wd-dot-' + key
        if (o.dotTitle) dot.title = o.dotTitle
        if (o.dotLabel) dot.setAttribute('aria-label', o.dotLabel)
      }
      const label = el.querySelector('.wd-commit-label')
      if (label) label.textContent = o.label || ''
    }