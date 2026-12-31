/* ───────────────────────── ③ 章节 / ④ 全文共用的编辑器外框（顶行 + 底栏） ─────────────────────────
     *
     * 章节页与全文页在「可见的编辑器外壳」上使用同一套模块：
     *   - buildDocTopbar：最左保存 / 撤销 / 重做，最右 ✦ AI 辅助 + 版本提交；
     *   - buildEditorFoot：左下角字数 / 目标字数 + 进度条，右下角引用检查问题数（点击查看详情）。
     * 两页的差异只在上下文类名与数据来源：章节取当前章，全文取全稿汇总。
     * 正文持久化仍是「章节页整章一个 ProseMirror，全文页每节一个懒挂载 ProseMirror」，
     * 共享的是外框、工具条与交互反馈，不把整部书稿迁进一个巨型编辑器。
     */

    /** 编辑器工具栏里的专注模式开关（原先挤在顶栏导出右侧）：和文档操作在同一行。 */
    function buildFocusToolbarBtn() {
      const on = !!S.ui.focusMode
      return h('button', {
        class: 'wd-iconbtn wd-focus-toggle' + (on ? ' on' : ''), type: 'button',
        title: on ? tr('editor.exitFocusMode') : tr('editor.focusMode'),
        'aria-label': tr('editor.focusMode2'), 'aria-pressed': String(on),
        dataset: { focusBtn: '1' },
        onClick: () => {
          if (S.ui.historyOpen) toggleHistory(false)
          togglePane('focus')
        },
      }, ic('focus', 15))
    }

    /** 编辑器顶行右侧文字按钮的唯一工厂（② 大纲 / ③ 章节 / ④ 全稿共用）：
     *  tone: 'primary' 为蓝底主按钮，'secondary' 为描边次按钮；统一 13px 图标 + 文字，几何与颜色交给 .wd-doc-toolbar .wd-doc-btn。
     *  类似按钮一律走这里，不再各自 h('button') 拼类名，避免字号 / 颜色 / 内边距再漂移。 */
    function buildDocActionBtn(opts) {
      const o = opts || {}
      const cls = ['wd-btn', 'wd-btn-sm', 'wd-doc-btn', o.tone === 'primary' ? 'wd-btn-primary' : '', o.className || ''].filter(Boolean).join(' ')
      return h('button', {
        class: cls, type: 'button',
        disabled: !!o.disabled,
        title: o.title || undefined,
        'aria-label': o.ariaLabel || undefined,
        'aria-haspopup': o.haspopup || undefined,
        'aria-expanded': o.expanded === undefined ? undefined : String(!!o.expanded),
        dataset: o.dataset || undefined,
        onClick: o.onClick || undefined,
      }, o.icon ? ic(o.icon, 13) : null, h('span', { class: o.labelClass || 'wd-doc-btn-label' }, o.label))
    }

    /** 章节页 / 全文页一致的文稿级顶行：历史图标 + 专注（纯图标在左）｜ 格式工具条槽 ｜ AI 起草 + 版本提交（文字按钮在右）。
     *  左右栏开合不在这里：统一由骑在分隔条 / 贴工作区边缘的边界把手负责（见 19i 的把手渲染）。 */
    function buildDocTopbar(opts) {
      const o = opts || {}
      const ready = !!o.commitReady
      // 5.2：工具行主次槽位固定——AI 主动作是主按钮，版本提交降为描边次按钮
      const commitBtn = buildDocActionBtn({
        tone: 'secondary', icon: 'check', label: commitButtonLabel(ready), labelClass: 'wd-commit-btn-label',
        className: 'wd-commit-btn', disabled: !ready, title: commitButtonTitle(ready),
        onClick: () => openCommitDialog(),
      })
      const cls = 'wd-doc-toolbar' + (o.className ? ' ' + o.className : '')
      const leftCls = 'wd-doc-toolbar-left' + (o.leftClass ? ' ' + o.leftClass : '')
      // 左簇：历史图标（保存 / 撤销 / 重做）｜ 分隔线 ｜ 专注模式；右端：AI / 版本提交
      return h('div', { class: cls },
        h('div', { class: leftCls },
          o.historyBar || null,
          h('span', { class: 'wd-doc-sep', 'aria-hidden': 'true' }),
          buildFocusToolbarBtn(),
        ),
        h('div', { class: 'wd-doc-toolbar-tools', dataset: { docTools: '1' } }, o.tools || null),
        h('span', { class: 'grow' }),
        o.extraRight || null,
        o.aiTrigger || null,
        commitBtn,
      )
    }

    /** 把异步挂载出来的富文本工具条放进当前顶栏的槽位；找不到槽位时返回 false，由调用方自行安放。 */
    function mountDocToolbarInSlot(toolbarEl) {
      if (!toolbarEl) return false
      try {
        if (typeof rootEl === 'undefined' || !rootEl) return false
        const slot = rootEl.querySelector('.wd-doc-toolbar-tools')
        if (!slot) return false
        slot.innerHTML = ''
        slot.appendChild(toolbarEl)
        return true
      } catch { return false }
    }

    /** ③ 子树连续纸面的工具条随纸面一起构建：挪进顶栏槽位，纸内不再单独占一行。 */
    function adoptInlineDocToolbar(scope) {
      if (!scope || !scope.querySelector) return
      try {
        const slot = scope.querySelector('.wd-doc-toolbar-tools')
        const inline = scope.querySelector('.wd-chapter-flow-bar')
        if (!slot || !inline) return
        const bar = inline.querySelector('.wd-rich-toolbar')
        if (bar) slot.appendChild(bar)
        if (inline.parentNode) inline.parentNode.removeChild(inline)
      } catch { /* ignore */ }
    }

    /** 底栏字数文案（有目标时显示「当前 / 目标 字」，否则只显示「当前 字」）。 */
    function editorFootWordLabel(words, target) {
      const w = Number(words) || 0
      const t = Number(target) || 0
      return t ? writingCountText('targetProgress', { w, t }) : writingCountText('editorShort', { n: w })
    }

    /** 章节页与全文页一致的底部状态栏：字数 + 目标进度 + 引用检查数。 */
    function buildEditorFoot(opts) {
      const o = opts || {}
      const words = Number(o.words) || 0
      const target = Number(o.target) || 0
      const iss = o.issues || (clientIssues())
      const total = iss && Number(iss.total) ? Number(iss.total) : 0
      const pct = target ? Math.min(100, Math.round(words / target * 100)) : 0
      return h('div', { class: 'wd-editor-foot' + (o.className ? ' ' + o.className : '') },
        h('span', { class: 'wd-draft-words' }, editorFootWordLabel(words, target)),
        target ? h('span', { class: 'wd-draft-progress', title: tr('editor.wordTargetTitle', { target, pct }) }, h('i', { style: { width: `${pct}%` } })) : null,
        h('span', { class: 'grow' }),
        // 右组：引用检查数 → 下节入口 → 会话计时（计时最安静，固定在最右角；「下节」不再居中压住正文末行）
        h('span', pressableProps({
          class: 'wd-draft-issues wd-issue-link',
          title: tr('editor.clickViewCitationCheck'),
          style: { display: total ? '' : 'none' },
          onClick: () => { if (clientIssues().total) checkIssuesDialog() },
        }), (total ? (tr('editor.citationIssuesCheck', { total: (total) })) : '')),
        // 批次 12：下一节极简入口（不遮挡正文；原纸面吸底预览条已移除）
        o.next ? h('button', {
          class: 'wd-next-sec-mini', type: 'button',
          title: (tr('editor.nextSection2', { label: (o.next.label) })),
          dataset: { nextChapterPreview: o.next.id },
          onClick: e => { if (e && e.preventDefault) e.preventDefault(); if (typeof o.next.onClick === 'function') o.next.onClick() },
        },
          h('span', { class: 'wd-next-sec-mini-k' }, tr('editor.next')),
          h('span', { class: 'wd-next-sec-mini-t' }, o.next.label),
          ic('right', 11),
        ) : null,
        o.sessionTimer ? h('span', { class: 'wd-session-timer', 'aria-live': 'off', title: tr('editor.timeSpentThisSectionThis') }, writingSessionLabel()) : null,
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
      if (prog) prog.title = t ? tr('editor.wordTargetTitle', { target: t, pct: Math.min(100, Math.round(w / t * 100)) }) : ''
    }

    /** 就地刷新底栏引用检查数。 */
    function refreshEditorFootIssues(footEl, issues) {
      if (!footEl || !footEl.querySelector) return
      const el = footEl.querySelector('.wd-draft-issues')
      if (!el) return
      const s = issues || (clientIssues())
      const total = s && Number(s.total) ? Number(s.total) : 0
      el.textContent = (total ? (tr('editor.citationIssuesCheck', { total: (total) })) : '')
      try { el.style.display = total ? '' : 'none' } catch { /* ignore */ }
    }
