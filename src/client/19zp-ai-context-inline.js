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
        title: item.loc ? '再选另外几节，合并进这条' : '只读这篇的某几节（就在右栏展开小节列表）',
        onClick: run(o.openDrill),
      }, item.loc ? '补选段' : '选段'))
      nodes.push(h('button', {
        class: 'wd-aw-row-menu-item', type: 'button', role: 'menuitem', dataset: { awScopeItemRole: `${item.kind}|${item.id}|${o.nextRole}` },
        title: o.nextRole === 'read' ? '不靠关键词，每轮固定送入' : '提问时按关键词从这条里筛',
        onClick: run(() => assistantScopeSetRole(session, item.kind, item.id, o.nextRole, o.locKey)),
      }, o.nextRole === 'read' ? '换为每轮都读' : '换为按问题查找'))
      nodes.push(h('button', {
        class: 'wd-aw-row-menu-item', type: 'button', role: 'menuitem', dataset: { awScopeOpen: `${item.kind}|${item.id}` },
        title: '在右栏看原文', onClick: run(o.openTitle),
      }, '看原文'))
      if (o.canReveal) nodes.push(h('button', {
        class: 'wd-aw-row-menu-item', type: 'button', role: 'menuitem', dataset: { awScopeReveal: `${item.kind}|${item.id}` },
        title: '在素材页打开这条素材并高亮', onClick: run(o.reveal),
      }, '在素材页打开'))
      nodes.push(h('button', {
        class: 'wd-aw-row-menu-item is-danger', type: 'button', role: 'menuitem', dataset: { awScopeRemove: `${item.kind}|${item.id}` },
        title: '移出本轮上下文', onClick: run(() => assistantScopeRemove(session, item.kind, item.id, o.locKey)),
      }, '移出范围'))
      return h('div', { class: 'wd-aw-row-menu', role: 'menu', dataset: { awRowMenu: `${item.kind}|${item.id}` } }, ...nodes)
    }

    /** 右栏条目内联小段面板：勾选立即保存，取消全部勾选 = 回到整篇。 */
    function assistantScopeInlinePanelNode(session, item) {
      const st = S.ui.awStudio && S.ui.awStudio.inlineLoc
      if (!st || !session || st.sessionId !== String(session.id) || st.kind !== item.kind || st.id !== item.id) return null
      const head = h('div', { class: 'wd-aw-inline-head' },
        h('span', { class: 'wd-aw-inline-headt', title: st.title || '' }, `选择要读的段落 · ${st.title || assistantScopeResolveItem(item.kind, item.id)}`),
        h('button', { class: 'wd-aw-inline-x', type: 'button', title: '收起小节列表', 'aria-label': '收起', dataset: { awInlineClose: '1' }, onClick: () => assistantScopeInlineClose() }, ic('close', 11)))
      if (st.loading) return h('div', { class: 'wd-aw-inline', dataset: { awInline: `${item.kind}|${item.id}` }, role: 'region', 'aria-label': '选择要读的段落' }, head, h('div', { class: 'wd-aw-inline-hint' }, '正在读取可拆分的小节 / 页段…'))
      if (st.error) return h('div', { class: 'wd-aw-inline', dataset: { awInline: `${item.kind}|${item.id}` }, role: 'region', 'aria-label': '选择要读的段落' }, head,
        h('div', { class: 'wd-aw-inline-hint is-warn' }, st.error),
        h('button', { class: 'wd-aw-scope-linkbtn', type: 'button', dataset: { awInlineRetry: '1' }, onClick: () => { const t = st.title; assistantScopeInlineClose(); assistantScopeInlineOpen(session, item.kind, item.id, t) } }, '重试'))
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
        const msgText = sec.from ? `消息 ${sec.from}${sec.to && sec.to !== sec.from ? '–' + sec.to : ''}` : ''
        return h('button', {
          class: 'wd-aw-inline-sec' + (on ? ' is-on' : ''), type: 'button', role: 'checkbox', 'aria-checked': on ? 'true' : 'false',
          dataset: { awInlineSec: String(sec.key) }, disabled: !!assistantV2State.busy,
          onClick: () => assistantScopeInlineToggleSection(session, item, sec),
        },
          h('span', { class: 'wd-aw-inline-check', 'aria-hidden': 'true' }, on ? '✓' : ''),
          h('span', { class: 'wd-aw-inline-main' },
            h('span', { class: 'wd-aw-inline-t' }, sec.title || '小节'),
            h('span', { class: 'wd-aw-inline-h' }, sec.head || '（无开头预览）')),
          h('span', { class: 'wd-aw-inline-meta' }, `${Number(sec.chars) || 0} 字${msgText ? ' · ' + msgText : ''}`))
      })
      return h('div', { class: 'wd-aw-inline', dataset: { awInline: `${item.kind}|${item.id}` }, role: 'region', 'aria-label': '选择要读的段落' },
        head,
        loc && !selected && st.sections.length ? h('div', { class: 'wd-aw-inline-hint is-warn' }, '当前选段与结构对不上（原文可能改动过）：重新勾选即覆盖旧选段。') : null,
        h('div', { class: 'wd-aw-inline-list' }, ...rows),
        pages > 1 ? h('div', { class: 'wd-aw-inline-pager' },
          h('button', { class: 'wd-aw-scope-linkbtn', type: 'button', dataset: { awInlinePage: 'prev' }, disabled: page <= 0, onClick: () => assistantScopeInlinePage(-1) }, '‹ 上一页'),
          h('span', null, `${page + 1} / ${pages}`),
          h('button', { class: 'wd-aw-scope-linkbtn', type: 'button', dataset: { awInlinePage: 'next' }, disabled: page >= pages - 1, onClick: () => assistantScopeInlinePage(1) }, '下一页 ›')) : null,
        h('div', { class: 'wd-aw-inline-foot' }, `已选 ${selected} 节 · 勾选立即保存；全部取消勾选 = 整篇`),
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
      if (!preset.scope || !assistantPresetItemCount(preset)) { toast('这个预设素材集是空的', 'warn'); return }
      const ok = await assistantScopePatch(session, preset.scope, { undoLabel: `套用预设「${preset.name}」` })
      if (ok) {
        toast(`已套用预设「${preset.name}」：范围 ${assistantPresetItemCount(preset)} 项`)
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
        toast('已删除预设')
        render()
      } catch (e) {
        toast('删除预设失败：' + ((e && e.message) || String(e)), 'err')
      }
    }

    function assistantPresetSaveDialog(session) {
      const sc = assistantScopePayload(session) || { v: 1, bounded: true, items: [] }
      const items = assistantScopeOfSession(session).items
      if (!items.length) { toast('当前范围是空的：先添加要长期参考的材料，再存为预设', 'warn'); return }
      const nameIn = h('input', { class: 'wd-input', type: 'text', maxlength: '40', value: `素材集 ${assistantContextPresets().length + 1}`, dataset: { awPresetName: '1' }, 'aria-label': '预设名称' })
      const doSave = async () => {
        const name = String(nameIn.value || '').trim()
        if (!name) { toast('先给预设起个名字', 'warn'); return }
        if (!S.data.project) return
        const pid = S.data.project.id
        try {
          const r = await saveAssistantContextPresetRequest(pid, { name, scope: sc, baseRevision: assistantV2State.workspace.revision })
          if (!assistantV2SameProject(pid)) return
          assistantV2State.workspace = r.workspace
          closeModal()
          toast(`已存为预设「${name}」`)
          render()
        } catch (e) {
          toast('保存预设失败：' + ((e && e.message) || String(e)), 'err')
        }
      }
      showModal({
        title: '存为预设素材集', width: 440,
        content: h('div', { class: 'wd-aw-memory-dialog' },
          h('div', { class: 'wd-data-sub' }, `把当前范围（${items.length} 项，含读法与选段）存下来，之后可一键套用到其他对话；范围以后再改不影响已存的预设。`),
          nameIn),
        footer: [h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, '取消'),
          h('button', { class: 'wd-btn wd-btn-primary', type: 'button', dataset: { awPresetSaveOk: '1' }, onClick: () => { doSave() } }, '保存预设')],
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
          h('div', { class: 'wd-aw-preset-name' }, p.name, h('span', { class: 'wd-aw-ref-kind' }, ` ${assistantPresetItemCount(p)} 项`)),
          h('div', { class: 'wd-aw-muted' }, `${p.scope && p.scope.bounded === false ? '旧版不限范围（已不再全项目检索）' : '只在本范围里找'} · 更新于 ${p.updatedAt ? fmtTime(p.updatedAt) : '—'}`)),
        h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { awPresetUse: p.id }, disabled: same(p.scope || {}, cur), onClick: () => { closeModal(); assistantPresetApply(assistantV2ActiveSession(), p) } }, same(p.scope || {}, cur) ? '已在用' : '套用'),
        h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { awPresetDel: p.id }, title: '删除这个预设（不影响会话当前范围）', onClick: async () => { await assistantPresetDelete(session, p.id); closeModal(); assistantPresetManageDialog(assistantV2ActiveSession()) } }, '删除')))
      showModal({
        title: '预设素材集', width: 520,
        content: h('div', { class: 'wd-aw-memory-dialog' },
          h('div', { class: 'wd-data-sub' }, '预设保存的是一套「范围 + 读法 + 选段」。套用后会替换当前会话的范围，可随时再改。'),
          rows.length ? h('div', { class: 'wd-aw-preset-list' }, ...rows) : h('div', { class: 'wd-aw-muted' }, '还没有保存过预设：配好范围后点「存为预设」。')),
        footer: [h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, '知道了')],
      })
    }

    /** 右栏范围区里的预设一行：素材集（套用下拉）+ 存为预设 + 管理；空范围也能套用已有预设。 */
    function assistantPresetBarNode(session) {
      const list = assistantContextPresets()
      if (!session) return null
      const hasItems = assistantScopeOfSession(session).items.length > 0
      if (!list.length && !hasItems) return null
      return h('div', { class: 'wd-aw-scope-sub wd-aw-preset-bar', dataset: { awPresetBar: '1' } },
        h('span', { class: 'wd-aw-scope-sublabel' }, '素材集'),
        list.length ? h('select', {
          class: 'wd-input wd-aw-preset-sel', dataset: { awPresetSelect: '1' }, 'aria-label': '套用预设素材集',
          onChange: e => {
            const id = e.currentTarget.value
            if (e.currentTarget) e.currentTarget.value = ''
            const p = list.find(x => x.id === id)
            if (p) assistantPresetApply(session, p)
          },
        }, h('option', { value: '' }, `套用预设（${list.length}）…`), ...list.map(p => h('option', { value: p.id }, `${p.name} · ${assistantPresetItemCount(p)} 项`))) : null,
        hasItems ? h('button', { class: 'wd-aw-preset-link', type: 'button', dataset: { awPresetSave: '1' }, title: '把当前范围命名保存，之后可一键套用', onClick: () => assistantPresetSaveDialog(session) }, '存为预设') : null,
        list.length ? h('button', { class: 'wd-aw-preset-link', type: 'button', dataset: { awPresetManage: '1' }, title: '查看 / 套用 / 删除已存预设', onClick: () => assistantPresetManageDialog(session) }, '管理') : null)
    }

