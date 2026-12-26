/* ───────────────────────── 19zo：跨页面入口（素材详情「问助手」/ 章节「本节材料包」） ─────────────────────────
 * 素材详情：把当前这一条作为「仅这一轮」附件带入助手，直接提问。
 * 章节页：新建一轮对话并把本节正文、规划、挂接笔记/批注与限定引用文献收成范围。
 * 两个入口都只走既有动作函数：不在这里调接口、不改写业务数据。 */

    /** 素材详情可带入的纯文本（截到附件上限；没有正文时用标题兜底）。 */
    function assistantMaterialAskExcerpt(kind, id, title) {
      if (kind === 'ref') {
        const ref = (S.data.refs || []).find(r => r && r.key === id)
        if (!ref) return title || ''
        return [ref.abstractNote, ref.title].filter(Boolean).join('\n').trim() || title || ''
      }
      const n = (S.data.notes || []).find(x => x && x.id === id)
      if (!n) return title || ''
      // 批注笔记：清单里的 content 是摘要预览（可能被截断），改用条目拼出完整摘录（含页码），问助手才带得全
      if (isAnnotationBook(n)) {
        const list = (Array.isArray(n.annotations) ? n.annotations : [])
          .filter(e => e && e.state !== 'sourceDeleted')
          .map(e => `${e.page ? `p.${e.page} ` : ''}${String(e.quote || e.comment || '').replace(/\s+/g, ' ').trim()}`)
          .filter(Boolean)
        if (list.length) return list.join('\n')
      }
      const body = noteReadableText(noteText(n)).trim()
      return body || title || ''
    }

    /** 素材页「就这条问助手」：打开助手并把该素材放进「仅这一轮」，光标落在提问框。 */
    async function assistantAskAboutMaterial(kind, id) {
      if (!assistantV2Enabled()) { toast('先在「设置 → AI」里打开写作助手', 'warn'); return }
      if (!kind || !id || !S.data.project) return
      const meta = assistantMaterialClientMeta(kind, id)
      const title = (meta && meta.title) || assistantScopeResolveItem(kind, id) || '这条素材'
      const excerpt = assistantMaterialAskExcerpt(kind, id, title)
      if (!String(excerpt || '').trim()) { toast('这条素材没有可带入的文字内容', 'warn'); return }
      const pid = S.data.project.id
      await assistantStudioOpen()
      if (!S.data.project || S.data.project.id !== pid || !S.ui.assistantFull) return
      if (!assistantV2ActiveSession()) {
        await assistantStudioNewSession()
        if (!S.data.project || S.data.project.id !== pid || !S.ui.assistantFull) return
      }
      const locator = kind === 'ref' ? '文献摘要' : '素材详情'
      const ok = assistantAttachmentAdd({ sourceType: kind, sourceId: id, title, locator, excerpt }, { quiet: true })
      if (ok) toast(`已把「${title}」放进「仅这一轮」，写下你的问题即可`)
      render()
      assistantStudioFocusInput()
    }

    /** 本节材料包来源：只收本节挂接的笔记（批注 / 文献不进来源；正文与规划由写作上下文自动带入）。 */
    function assistantChapterPackScope(chapterId) {
      const hit = findChapter(S.data.outline || [], chapterId)
      if (!hit || !hit.node) return null
      const node = hit.node
      const items = []
      const notes = S.data.notes || []
      for (const noteId of (Array.isArray(node.noteIds) ? node.noteIds : [])) {
        const n = notes.find(x => x && x.id === noteId)
        if (!n || isAnnotationNote(n)) continue
        if (items.some(x => x.kind === 'note' && x.id === n.id)) continue
        if (items.length >= ASSISTANT_SCOPE_LIMIT) break
        items.push({ kind: 'note', id: n.id, role: 'search' })
      }
      if (!items.length) return null
      return { v: 1, bounded: true, items }
    }

    /** 右栏 / 章节顶栏共用的「本节材料包」按钮（样式走 .wd-aw-pack-btn；chapterId 为空时不渲染）。 */
    function assistantPackButton(chapterId, extraClass) {
      if (!chapterId) return null
      return h('button', {
        class: 'wd-aw-pack-btn' + (extraClass ? ' ' + extraClass : ''),
        type: 'button',
        title: tr('本节材料包：新建一轮对话，把本节写作上下文与挂接笔记带入助手'),
        dataset: { awChapterPack: chapterId },
        onClick: () => { void assistantOpenSectionPack(chapterId) },
      }, ic('spark', 12), h('span', null, tr('本节材料包')))
    }

    /** 章节页「本节材料包」：新建对话，写作上下文设为该章（正文 + 规划自动带入），并把挂接笔记收进来源。 */
    async function assistantOpenSectionPack(chapterId) {
      if (!assistantV2Enabled()) { toast('先在「设置 → AI」里打开写作助手', 'warn'); return }
      const hit = findChapter(S.data.outline || [], chapterId)
      if (!hit || !hit.node) { toast('当前没有可用的章节', 'warn'); return }
      const scope = assistantChapterPackScope(chapterId)
      const chapterTitle = String(hit.node.title || '未命名章节').slice(0, 60)
      const pid = S.data.project.id
      await assistantStudioOpen()
      if (!S.data.project || S.data.project.id !== pid || !S.ui.assistantFull) return
      const prevCo = assistantSessionContextOptions(assistantV2ActiveSession())
      await assistantV2NewSession()
      if (!assistantV2SameProject(pid) || !S.ui.assistantFull) return
      const packObject = assistantV2ChapterObject(chapterId)
      assistantV2State.object = packObject
      const s = assistantV2ActiveSession()
      if (!s) return
      try {
        const patch = {
          title: tr('本节材料包 · {title}', { title: chapterTitle }),
          baseRevision: assistantV2State.workspace.revision,
          context: { writing: true, webSearch: prevCo.webSearch },
          object: packObject,
          ...(scope ? { scope } : {}),
        }
        const r = await updateAssistantSessionRequest(pid, s.id, patch)
        if (assistantV2SameProject(pid) && !assistantV2State.busy && r && r.workspace) assistantV2State.workspace = r.workspace
      } catch (e) {
        toast('带入本节材料失败：' + ((e && e.message) || e), 'err')
      }
      toast(scope ? '已带入本节写作上下文，并把挂接笔记加入来源' : '已带入本节写作上下文；这一节还没有挂接笔记')
      render()
      assistantStudioFocusInput()
    }

    /** 写作上下文控件：章节 / 全稿只改当前写作上下文（自动带入，不写来源）；选到笔记对象时才把该笔记勾进来源。 */
    async function assistantStudioSetQuickObject(object) {
      if (!object) return
      assistantV2State.object = object
      assistantV2State.notice = ''
      render()
      if (typeof assistantV2PatchSessionObject === 'function') { try { await assistantV2PatchSessionObject(object) } catch { /* ignore */ } }
      const noteObj = object.kind === 'note' || object.kind === 'note-group'
      if (!noteObj) return
      if (!assistantV2State.workspace || !S.data.project) return
      let session = assistantV2ActiveSession()
      if (!session) {
        session = await assistantV2EnsureServerSession()
        if (session) render()
      }
      if (session && S.data.project && assistantV2State.workspace) await assistantScopeSyncObject(session, object)
    }
