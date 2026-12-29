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
      }, ic('spark', 12), tr('lib.detail.askAssistant'))
    }

    /** 头部「✦ AI ▾」菜单：生成 / 刷新摘要与要点，替代原来并排的两枚 ✦ 图标按钮。 */
    function noteAiMenuButton(o) {
      return h('button', {
        class: 'wd-iconbtn wd-note-ai-menu-btn',
        type: 'button',
        title: tr('lib.detail.aiToolsGenerateRefreshSummary'),
        'aria-label': tr('lib.detail.aiToolsSummaryKeyPoints'),
        'aria-haspopup': 'menu',
        onClick: e => {
          const items = [
            { label: o.aiBusy ? tr('lib.detail.generatingAISummary') : (o.hasSummary ? (o.aiStale ? tr('lib.detail.refreshAISummaryBodyUpdated') : tr('lib.detail.refreshAISummary')) : tr('lib.detail.generateAISummary')), icon: 'spark', disabled: !o.canSummary || !!o.aiBusy, onClick: o.onSummary },
            { label: o.kpBusy ? tr('lib.detail.extractingAIKeyPoints') : (o.kpCount ? (o.kpStale ? tr('lib.detail.refreshAIKeyPointsBody') : tr('lib.detail.refreshAIKeyPoints')) : tr('lib.detail.extractAIKeyPoints')), icon: 'spark', disabled: !o.canKeypoints || !!o.kpBusy, onClick: o.onKeypoints },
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
      const sumTag = hasSum ? h('span', { class: 'wd-note-aisum-tag', title: tr('lib.detail.checklistCardSMainLine') }, ic('spark', 11), tr('lib.material.aiSummary')) : null
      const kpTag = h('span', { class: 'wd-note-aisum-tag', title: tr('lib.detail.keyPointsExtractedBodyAI') }, ic('spark', 11), tr('lib.detail.aiKeyPoints'))
      const kpPreview = (o.kpItems && o.kpItems[0]) ? (o.kpItems.length + tr('lib.detail.items') + String(o.kpItems[0]).slice(0, 56)) : ''
      return h('details', { class: 'wd-note-aibloc' + ((o.aiStale || o.kpStale) ? ' is-stale' : '') },
        h('summary', { class: 'wd-note-aisum-head', title: hasSum ? tr('lib.detail.expandCollapseAISummaryKey') : tr('lib.detail.expandCollapseAIKeyPoints') },
          hasSum ? sumTag : kpTag,
          hasSum
            ? (o.aiStale ? h('span', { class: 'wd-note-aisum-stale', title: tr('lib.detail.bodyTitleChangedAfterSummary') }, tr('lib.detail.stale')) : null)
            : (o.kpStale ? h('span', { class: 'wd-note-aisum-stale', title: tr('lib.detail.bodyTitleChangedAfterKey') }, tr('lib.detail.stale')) : null),
          h('span', { class: 'wd-note-aisum-preview' }, hasSum ? o.aiText : kpPreview),
          hasSum && hasKp ? h('span', { class: 'wd-note-aisum-kpn', title: (tr('lib.detail.collapsedOneLineExpandSee') + (o.kpItems.length) + tr('lib.detail.aiKeyPoints2')) }, ic('spark', 10), (tr('lib.detail.keyPoints') + (o.kpItems.length))) : null,
        ),
        h('div', { class: 'wd-note-aibloc-body' },
          hasSum ? h('div', { class: 'wd-note-aisum-body' },
            h('div', { class: 'wd-note-aisum-text' }, o.aiText),
            h('div', { class: 'wd-note-aisum-acts' },
              h('button', {
                class: 'wd-btn wd-btn-sm wd-btn-ghost wd-note-aisum-refresh',
                type: 'button',
                disabled: !!o.aiBusy,
                title: tr('lib.detail.regenerateAISummarySummaryOnly'),
                onClick: o.onSummary,
              }, ic('refresh', 11), o.aiBusy ? tr('lib.detail.generating') : tr('lib.detail.refresh')),
            ),
          ) : null,
          hasKp ? h('div', { class: 'wd-note-keypoints-body' },
            h('ol', { class: 'wd-note-keypoints-list' }, o.kpItems.map(t => h('li', null, t))),
            h('div', { class: 'wd-note-keypoints-acts' },
              h('button', {
                class: 'wd-btn wd-btn-sm wd-btn-ghost wd-note-keypoints-refresh',
                type: 'button',
                disabled: !!o.kpBusy,
                title: tr('lib.detail.reExtractAIKeyPoints'),
                onClick: o.onKeypoints,
              }, ic('refresh', 11), o.kpBusy ? tr('lib.detail.generating') : tr('lib.detail.refreshKeyPoints')),
              o.kpTime ? h('span', { class: 'wd-note-keypoints-time' }, (tr('lib.detail.generated') + (fmtTime(o.kpTime) + (o.kpModel ? ' · ' + o.kpModel : '')))) : null,
            ),
          ) : null,
        ),
      )
    }