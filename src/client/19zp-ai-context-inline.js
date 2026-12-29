/* ───────────────────────── 19zp：本轮上下文面板的内联选段 / 行菜单 / 预设素材集 ─────────────────────────
 * 渲染层：从 19zn 的范围行里接管「⋯」菜单与小节勾选列表；同时放预设素材集的套用 / 管理。
 * 动作在 19zg（内联展开 / 勾选 PATCH / 撤销 / 整组操作），本文件不改数据、不调接口。 */

    /** 条目「⋯」菜单：选段 / 改读法 / 看原文 / 在素材页打开 / 移出范围（一次只开一条）。 */
    function assistantScopeRowMenuNode(session, item, o) {
      const ui = S.ui.awStudio
      if (!ui || ui.rowMenu !== assistantScopeRowMenuKey(session, item)) return null
      const run = fn => e => {
        if (e && e.stopPropagation) e.stopPropagation()
        ui.rowMenu = ''
        fn()
      }
      const nodes = []
      if (o.drillable) nodes.push(h('button', {
        class: 'wd-aw-row-menu-item', type: 'button', role: 'menuitem', dataset: { awScopeMoreLoc: `${item.kind}|${item.id}` },
        title: item.loc ? tr('aiSrc.pickMoreSectionsMergeInto') : tr('aiSrc.readOnlySomeSectionsItem'),
        onClick: run(o.openDrill),
      }, item.loc ? tr('aiSrc.addSections') : tr('aiScope.excerpt2')))
      nodes.push(h('button', {
        class: 'wd-aw-row-menu-item', type: 'button', role: 'menuitem', dataset: { awScopeItemRole: `${item.kind}|${item.id}|${o.nextRole}` },
        title: o.nextRole === 'read' ? tr('aiSrc.sentEveryTurnWithoutKeyword') : tr('aiSrc.filteredByKeywordsWhenYou'),
        onClick: run(() => assistantScopeSetRole(session, item.kind, item.id, o.nextRole, o.locKey)),
      }, o.nextRole === 'read' ? tr('aiSrc.switchAlwaysRead') : tr('aiSrc.switchFindByQuestion')))
      nodes.push(h('button', {
        class: 'wd-aw-row-menu-item', type: 'button', role: 'menuitem', dataset: { awScopeOpen: `${item.kind}|${item.id}` },
        title: tr('aiSrc.viewOriginalTextRightPane'), onClick: run(o.openTitle),
      }, tr('aiSrc.viewText')))
      if (o.canReveal) nodes.push(h('button', {
        class: 'wd-aw-row-menu-item', type: 'button', role: 'menuitem', dataset: { awScopeReveal: `${item.kind}|${item.id}` },
        title: tr('aiSrc.openItemMaterialPageHighlight'), onClick: run(o.reveal),
      }, tr('aiSrc.openMaterial')))
      nodes.push(h('button', {
        class: 'wd-aw-row-menu-item is-danger', type: 'button', role: 'menuitem', dataset: { awScopeRemove: `${item.kind}|${item.id}` },
        title: tr('aiSrc.removeFromTurnSContext'), onClick: run(() => assistantScopeRemove(session, item.kind, item.id, o.locKey)),
      }, tr('aiSrc.removeFromScope')))
      return h('div', { class: 'wd-aw-row-menu', role: 'menu', dataset: { awRowMenu: `${item.kind}|${item.id}` } }, ...nodes)
    }

    /** 右栏条目内联小段面板：勾选立即保存，取消全部勾选 = 回到整篇。 */
    function assistantScopeInlinePanelNode(session, item) {
      const st = S.ui.awStudio && S.ui.awStudio.inlineLoc
      if (!st || !session || st.sessionId !== String(session.id) || st.kind !== item.kind || st.id !== item.id) return null
      const head = h('div', { class: 'wd-aw-inline-head' },
        h('span', { class: 'wd-aw-inline-headt', title: st.title || '' }, tr('aiSrc.chooseSectionsRead', { v1: (st.title || assistantScopeResolveItem(item.kind, item.id)) })),
        h('button', { class: 'wd-aw-inline-x', type: 'button', title: tr('aiSrc.collapseSectionList'), 'aria-label': tr('home.wcCollapse'), dataset: { awInlineClose: '1' }, onClick: () => assistantScopeInlineClose() }, ic('close', 11)))
      if (st.loading) return h('div', { class: 'wd-aw-inline', dataset: { awInline: `${item.kind}|${item.id}` }, role: 'region', 'aria-label': tr('aiSrc.chooseSectionsRead2') }, head, h('div', { class: 'wd-aw-inline-hint' }, tr('aiPick.readingSelectableSubsectionsPages')))
      if (st.error) return h('div', { class: 'wd-aw-inline', dataset: { awInline: `${item.kind}|${item.id}` }, role: 'region', 'aria-label': tr('aiSrc.chooseSectionsRead2') }, head,
        h('div', { class: 'wd-aw-inline-hint is-warn' }, st.error),
        h('button', { class: 'wd-aw-scope-linkbtn', type: 'button', dataset: { awInlineRetry: '1' }, onClick: () => { const t = st.title; assistantScopeInlineClose(); assistantScopeInlineOpen(session, item.kind, item.id, t) } }, tr('ai.retry')))
      const loc = item.loc || null
      const ranges = loc && Array.isArray(loc.ranges) ? loc.ranges : []
      const msgs = loc && Array.isArray(loc.msgs) ? loc.msgs : []
      const isChat = item.kind === 'chat'
      const isOn = sec => isChat
        ? msgs.some(m => Number(m[0]) === Number(sec.from) && Number(m[1]) === Number(sec.to))
        : ranges.some(r => Number(r.start) === Number(sec.start) && Number(r.end) === Number(sec.end))
      const selected = (st.sections || []).filter(isOn).length
      const page = Math.max(0, Number(st.page) || 0)
      const pages = Math.max(1, Math.ceil((st.sections || []).length / 40))
      const visible = (st.sections || []).slice(page * 40, page * 40 + 40)
      const rows = visible.map(sec => {
        const on = isOn(sec)
        const msgText = sec.from ? tr('aiSrc.messages', { from: (sec.from), v2: (sec.to && sec.to !== sec.from ? '–' + sec.to : '') }) : ''
        return h('button', {
          class: 'wd-aw-inline-sec' + (on ? ' is-on' : ''), type: 'button', role: 'checkbox', 'aria-checked': on ? 'true' : 'false',
          dataset: { awInlineSec: String(sec.key) }, disabled: !!assistantV2State.busy,
          onClick: () => assistantScopeInlineToggleSection(session, item, sec),
        },
          h('span', { class: 'wd-aw-inline-check', 'aria-hidden': 'true' }, on ? '✓' : ''),
          h('span', { class: 'wd-aw-inline-main' },
            h('span', { class: 'wd-aw-inline-t' }, sec.title || tr('aiScope.subsectionLabel')),
            h('span', { class: 'wd-aw-inline-h' }, sec.head || tr('aiSrc.noOpeningPreview'))),
          h('span', { class: 'wd-aw-inline-meta' }, tr('aiSrc.chars3', { v1: (Number(sec.chars) || 0), v2: (msgText ? ' · ' + msgText : '') })))
      })
      return h('div', { class: 'wd-aw-inline', dataset: { awInline: `${item.kind}|${item.id}` }, role: 'region', 'aria-label': tr('aiSrc.chooseSectionsRead2') },
        head,
        loc && !selected && st.sections.length ? h('div', { class: 'wd-aw-inline-hint is-warn' }, tr('aiSrc.currentExcerptsDoNotMatch')) : null,
        h('div', { class: 'wd-aw-inline-list' }, ...rows),
        pages > 1 ? h('div', { class: 'wd-aw-inline-pager' },
          h('button', { class: 'wd-aw-scope-linkbtn', type: 'button', dataset: { awInlinePage: 'prev' }, disabled: page <= 0, onClick: () => assistantScopeInlinePage(-1) }, tr('aiSrc.previousPage')),
          h('span', null, `${page + 1} / ${pages}`),
          h('button', { class: 'wd-aw-scope-linkbtn', type: 'button', dataset: { awInlinePage: 'next' }, disabled: page >= pages - 1, onClick: () => assistantScopeInlinePage(1) }, tr('aiSrc.nextPage'))) : null,
        h('div', { class: 'wd-aw-inline-foot' }, tr('aiSrc.sectionsSelectedChecksSaveImmediately', { selected: (selected) })),
      )
    }

    /* ── 预设素材集 ── */

    function assistantContextPresets() {
      const ws = assistantV2State.workspace
      return ws && Array.isArray(ws.contextPresets) ? ws.contextPresets : []
    }

    function assistantPresetItemCount(p) {
      return p && p.scope && Array.isArray(p.scope.items) ? p.scope.items.length : 0
    }

    async function assistantPresetApply(session, preset) {
      if (!session || !preset) return
      if (!preset.scope || !assistantPresetItemCount(preset)) { toast(tr('aiSrc.presetCollectionIsEmpty'), 'warn'); return }
      const ok = await assistantScopePatch(session, preset.scope, { undoLabel: tr('aiSrc.applyPreset', { name: (preset.name) }) })
      if (ok) {
        toast(tr('aiSrc.appliedPresetItemsScope', { name: (preset.name), v2: (assistantPresetItemCount(preset)) }))
        assistantScopeSchedulePreview(assistantV2ActiveSession(), 80)
        render()
      }
    }

    async function assistantPresetDelete(session, presetId) {
      if (!S.data.project) return
      const pid = S.data.project.id
      try {
        const r = await deleteAssistantContextPresetRequest(pid, presetId, { baseRevision: assistantV2State.workspace.revision })
        if (!assistantV2SameProject(pid)) return
        assistantV2State.workspace = r.workspace
        toast(tr('aiSrc.presetDeleted'))
        render()
      } catch (e) {
        toast(tr('aiSrc.failedDeletePreset', { v1: (((e && e.message) || String(e))) }), 'err')
      }
    }

    function assistantPresetSaveDialog(session) {
      const sc = assistantScopePayload(session) || { v: 1, bounded: true, items: [] }
      const items = assistantScopeOfSession(session).items
      if (!items.length) { toast(tr('aiSrc.currentScopeIsEmptyAdd'), 'warn'); return }
      const nameIn = h('input', { class: 'wd-input', type: 'text', maxlength: '40', value: `素材集 ${assistantContextPresets().length + 1}`, dataset: { awPresetName: '1' }, 'aria-label': tr('aiSrc.presetName') })
      const doSave = async () => {
        const name = String(nameIn.value || '').trim()
        if (!name) { toast(tr('aiSrc.givePresetNameFirst'), 'warn'); return }
        if (!S.data.project) return
        const pid = S.data.project.id
        try {
          const r = await saveAssistantContextPresetRequest(pid, { name, scope: sc, baseRevision: assistantV2State.workspace.revision })
          if (!assistantV2SameProject(pid)) return
          assistantV2State.workspace = r.workspace
          closeModal()
          toast(tr('aiSrc.savedPreset', { name: (name) }))
          render()
        } catch (e) {
          toast(tr('aiSrc.failedSavePreset', { v1: (((e && e.message) || String(e))) }), 'err')
        }
      }
      showModal({
        title: tr('aiSrc.saveAsPresetCollection'), width: 440,
        content: h('div', { class: 'wd-aw-memory-dialog' },
          h('div', { class: 'wd-data-sub' }, tr('aiSrc.saveCurrentScopeItemsRead', { n: (items.length) })),
          nameIn),
        footer: [h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, tr('common.cancel')),
          h('button', { class: 'wd-btn wd-btn-primary', type: 'button', dataset: { awPresetSaveOk: '1' }, onClick: () => { doSave() } }, tr('aiSrc.savePreset'))],
      })
      try { nameIn.focus && nameIn.focus() } catch { /* ignore */ }
    }

    function assistantPresetManageDialog(session) {
      const list = assistantContextPresets()
      const sc = assistantScopeOfSession(session)
      const cur = assistantScopePayload(session) || { v: 1, bounded: true, items: [] }
      const same = (scope, scn) => JSON.stringify(scope.items || []) === JSON.stringify(scn.items || []) && (scope.bounded !== false) === (scn.bounded !== false)
      const rows = list.map(p => h('div', { class: 'wd-aw-preset-row', dataset: { awPresetRow: p.id } },
        h('div', { class: 'wd-aw-preset-meta' },
          h('div', { class: 'wd-aw-preset-name' }, p.name, h('span', { class: 'wd-aw-ref-kind' }, tr('aiSrc.items', { v1: (assistantPresetItemCount(p)) }))),
          h('div', { class: 'wd-aw-muted' }, tr('aiSrc.updated', { v1: (p.scope && p.scope.bounded === false ? tr('aiScope.legacyUnboundedScopeNoLonger') : tr('aiScope.searchOnlyScope')), v2: (p.updatedAt ? fmtTime(p.updatedAt) : '—') }))),
        h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { awPresetUse: p.id }, disabled: same(p.scope || {}, cur), onClick: () => { closeModal(); assistantPresetApply(assistantV2ActiveSession(), p) } }, same(p.scope || {}, cur) ? tr('aiSrc.inUse') : tr('aiSrc.apply')),
        h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { awPresetDel: p.id }, title: tr('aiSrc.deletePresetDoesNotAffect'), onClick: async () => { await assistantPresetDelete(session, p.id); closeModal(); assistantPresetManageDialog(assistantV2ActiveSession()) } }, tr('lib.material.delete'))))
      showModal({
        title: tr('aiSrc.presetCollections'), width: 520,
        content: h('div', { class: 'wd-aw-memory-dialog' },
          h('div', { class: 'wd-data-sub' }, tr('aiSrc.presetStoresScopeReadModes')),
          rows.length ? h('div', { class: 'wd-aw-preset-list' }, ...rows) : h('div', { class: 'wd-aw-muted' }, tr('aiSrc.noPresetsSavedYetConfigure'))),
        footer: [h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, tr('modal.gotIt'))],
      })
    }

    /** 右栏范围区里的预设一行：素材集（套用下拉）+ 存为预设 + 管理；空范围也能套用已有预设。 */
    function assistantPresetBarNode(session) {
      const list = assistantContextPresets()
      if (!session) return null
      const hasItems = assistantScopeOfSession(session).items.length > 0
      if (!list.length && !hasItems) return null
      return h('div', { class: 'wd-aw-scope-sub wd-aw-preset-bar', dataset: { awPresetBar: '1' } },
        h('span', { class: 'wd-aw-scope-sublabel' }, tr('aiSrc.collection')),
        list.length ? h('select', {
          class: 'wd-input wd-aw-preset-sel', dataset: { awPresetSelect: '1' }, 'aria-label': tr('aiSrc.applyPresetCollection'),
          onChange: e => {
            const id = e.currentTarget.value
            if (e.currentTarget) e.currentTarget.value = ''
            const p = list.find(x => x.id === id)
            if (p) assistantPresetApply(session, p)
          },
        }, h('option', { value: '' }, tr('aiSrc.applyPreset2', { n: (list.length) })), ...list.map(p => h('option', { value: p.id }, tr('aiSrc.items2', { name: (p.name), v2: (assistantPresetItemCount(p)) })))) : null,
        hasItems ? h('button', { class: 'wd-aw-preset-link', type: 'button', dataset: { awPresetSave: '1' }, title: tr('aiSrc.nameSaveCurrentScopeOne'), onClick: () => assistantPresetSaveDialog(session) }, tr('aiSrc.saveAsPreset')) : null,
        list.length ? h('button', { class: 'wd-aw-preset-link', type: 'button', dataset: { awPresetManage: '1' }, title: tr('aiSrc.viewApplyDeleteSavedPresets'), onClick: () => assistantPresetManageDialog(session) }, tr('aiSrc.manage')) : null)
    }

