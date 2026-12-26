/* ── 19g-render-lib-detail 第 4 段：右栏详情卡片的紧凑化零件（批次 13） ──
     *  1) 合并两层头部：详情自己的操作（来源胶囊 / AI / ⋯）挂进外层面板的 actions 宿主；返回并入栏头标题；
     *  2) AI 摘要 + AI 要点合成一枚「✦ AI ▾」菜单入口；
     *  3) 摘要与要点合成一条单行 AI 信息条（<details> 折叠），不再各占一行。 */

    /** 外层面板头里的「详情操作」宿主；class 沿用 wd-note-head / wd-anno-head 以复用来源胶囊等既有样式。 */
    function libDetailHeadHost(d) {
      let extra = ''
      if (d && d.kind === 'note') {
        const n = (S.data.notes || []).find(x => x && x.id === d.id)
        extra = n && isAnnotationNote(n) ? ' wd-anno-head' : ' wd-note-head'
      } else if (d && d.kind === 'ref') extra = ' wd-ref-head'
      return h('div', { class: 'wd-pane-detail-acts' + extra })
    }


    /** 素材详情头的「问助手」按钮（笔记 / 批注 / 文献统一）：把这一条放进「仅这一轮」。 */
    function materialAskButton(kind, id, title) {
      return h('button', {
        class: 'wd-btn wd-btn-sm wd-aw-ask-btn', type: 'button', title,
        dataset: { awAskMaterial: kind + '|' + id },
        onClick: () => { void assistantAskAboutMaterial(kind, id) },
      }, ic('spark', 12), '问助手')
    }

    /** 头部「✦ AI ▾」菜单：生成 / 刷新摘要与要点，替代原来并排的两枚 ✦ 图标按钮。 */
    function noteAiMenuButton(o) {
      return h('button', {
        class: 'wd-iconbtn wd-note-ai-menu-btn',
        type: 'button',
        title: 'AI 工具：生成 / 刷新摘要与要点（只写独立字段，不改正文）',
        'aria-label': 'AI 工具（摘要 / 要点）',
        'aria-haspopup': 'menu',
        onClick: e => {
          const items = [
            { label: o.aiBusy ? 'AI 摘要生成中…' : (o.hasSummary ? (o.aiStale ? '刷新 AI 摘要（正文已更新）' : '刷新 AI 摘要') : '生成 AI 摘要'), icon: 'spark', disabled: !o.canSummary || !!o.aiBusy, onClick: o.onSummary },
            { label: o.kpBusy ? 'AI 要点提炼中…' : (o.kpCount ? (o.kpStale ? '刷新 AI 要点（正文已更新）' : '刷新 AI 要点') : '提炼 AI 要点'), icon: 'spark', disabled: !o.canKeypoints || !!o.kpBusy, onClick: o.onKeypoints },
          ]
          openMenu(e.currentTarget, items, 'right')
        },
      }, ic('spark', 14), h('span', { class: 'wd-note-ai-menu-t' }, 'AI'), ic('down', 10))
    }

    /** 单行 AI 信息条：有摘要或要点时才出现；点开后才显示全文 / 要点列表与刷新按钮。 */
    function buildNoteAIStrip(o) {
      const hasSum = !!o.aiText
      const hasKp = !!(o.kpItems && o.kpItems.length)
      if (!hasSum && !hasKp) return null
      const sumTag = hasSum ? h('span', { class: 'wd-note-aisum-tag', title: '清单卡片主行显示的就是这段 AI 内容摘要（只写摘要，不改正文）' }, ic('spark', 11), 'AI 摘要') : null
      const kpTag = h('span', { class: 'wd-note-aisum-tag', title: 'AI 从正文提炼的 3–5 条要点，保存在独立字段中，不覆盖正文' }, ic('spark', 11), 'AI 要点')
      const kpPreview = (o.kpItems && o.kpItems[0]) ? (o.kpItems.length + ' 条 · ' + String(o.kpItems[0]).slice(0, 56)) : ''
      return h('details', { class: 'wd-note-aibloc' + ((o.aiStale || o.kpStale) ? ' is-stale' : '') },
        h('summary', { class: 'wd-note-aisum-head', title: hasSum ? '展开 / 收起 AI 摘要与要点' : '展开 / 收起 AI 要点' },
          hasSum ? sumTag : kpTag,
          hasSum
            ? (o.aiStale ? h('span', { class: 'wd-note-aisum-stale', title: '生成摘要后正文或标题又改过，可展开后刷新' }, '待更新') : null)
            : (o.kpStale ? h('span', { class: 'wd-note-aisum-stale', title: '生成要点后正文或标题又改过，可展开后刷新' }, '待更新') : null),
          h('span', { class: 'wd-note-aisum-preview' }, hasSum ? o.aiText : kpPreview),
          hasSum && hasKp ? h('span', { class: 'wd-note-aisum-kpn', title: '同一行收起；展开可看 ' + o.kpItems.length + ' 条 AI 要点' }, ic('spark', 10), '要点 ' + o.kpItems.length) : null,
        ),
        h('div', { class: 'wd-note-aibloc-body' },
          hasSum ? h('div', { class: 'wd-note-aisum-body' },
            h('div', { class: 'wd-note-aisum-text' }, o.aiText),
            h('div', { class: 'wd-note-aisum-acts' },
              h('button', {
                class: 'wd-btn wd-btn-sm wd-btn-ghost wd-note-aisum-refresh',
                type: 'button',
                disabled: !!o.aiBusy,
                title: '重新生成 AI 摘要（只写摘要，不改正文）',
                onClick: o.onSummary,
              }, ic('refresh', 11), o.aiBusy ? '生成中…' : '刷新'),
            ),
          ) : null,
          hasKp ? h('div', { class: 'wd-note-keypoints-body' },
            h('ol', { class: 'wd-note-keypoints-list' }, o.kpItems.map(t => h('li', null, t))),
            h('div', { class: 'wd-note-keypoints-acts' },
              h('button', {
                class: 'wd-btn wd-btn-sm wd-btn-ghost wd-note-keypoints-refresh',
                type: 'button',
                disabled: !!o.kpBusy,
                title: '重新提炼 AI 要点（只写要点，不改正文）',
                onClick: o.onKeypoints,
              }, ic('refresh', 11), o.kpBusy ? '生成中…' : '刷新要点'),
              o.kpTime ? h('span', { class: 'wd-note-keypoints-time' }, '生成于 ' + fmtTime(o.kpTime) + (o.kpModel ? ' · ' + o.kpModel : '')) : null,
            ),
          ) : null,
        ),
      )
    }