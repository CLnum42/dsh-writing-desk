/* ───────────────────────── 19zo：跨页面入口（素材详情「问助手」/ 本章挂接笔记带入来源） ─────────────────────────
 * 素材详情：把当前这一条作为「仅这一轮」附件带入助手，直接提问。
 * 章节：助手右栏来源面板把本节挂接的「我的笔记」一键加入来源（正文 / 规划仍由写作上下文自动带入）。
 * 只走既有动作函数：不在这里调接口、不改写业务数据。 */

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

    /** 素材页「就这条问助手」：打开右侧助手并把该素材挂进「仅这一轮」；不预先建空会话，发送时再建。 */
    async function assistantAskAboutMaterial(kind, id) {
      if (!assistantV2Enabled()) { toast(tr('aiSrc.turnWritingAssistantSettingsAI'), 'warn'); return }
      if (!kind || !id || !S.data.project) return
      const meta = assistantMaterialClientMeta(kind, id)
      const title = (meta && meta.title) || assistantScopeResolveItem(kind, id) || tr('aiSrc.thisItem')
      const excerpt = assistantMaterialAskExcerpt(kind, id, title)
      if (!String(excerpt || '').trim()) { toast(tr('aiSrc.itemHasNoTextContent'), 'warn'); return }
      const pid = S.data.project.id
      if (S.ui.assistantFull) {
        assistantV2StartFreshDraft()
        const okFull = assistantAttachmentAdd({ sourceType: kind, sourceId: id, title, locator: ASSISTANT_ENTRY_LOCATOR_MATERIAL, excerpt }, { quiet: true })
        if (okFull) toast(tr('aiSrc.addedTurnOnlyJustType', { title: (title) }))
        render()
        assistantStudioFocusInput()
        return
      }
      const opened = await assistantV2OpenSide()
      if (!opened || !S.data.project || S.data.project.id !== pid || S.ui.assistantFull) return
      // 从素材详情「就这条问助手」开启一段新对话草稿，不接进旧对话的上下文
      assistantV2StartFreshDraft()
      const locator = kind === 'ref' ? ASSISTANT_ENTRY_LOCATOR_REF : ASSISTANT_ENTRY_LOCATOR_MATERIAL
      const ok = assistantAttachmentAdd({ sourceType: kind, sourceId: id, title, locator, excerpt }, { quiet: true })
      if (ok) toast(tr('aiSrc.addedTurnOnlyJustType', { title: (title) }))
      render()
      if (typeof assistantDockFocusInput === 'function') assistantDockFocusInput()
    }

    /** 本章挂接的「我的笔记」来源条目：只收可进 AI 来源的我的笔记；正文与规划由写作上下文自动带入。 */
    function assistantChapterLinkedItems(chapterId) {
      const hit = findChapter(S.data.outline || [], chapterId)
      if (!hit || !hit.node) return []
      const node = hit.node
      const items = []
      const notes = S.data.notes || []
      for (const noteId of (Array.isArray(node.noteIds) ? node.noteIds : [])) {
        const n = notes.find(x => x && x.id === noteId)
        if (!n || !assistantSourceNoteEligible(n)) continue
        if (items.some(x => x.kind === 'note' && x.id === n.id)) continue
        if (items.length >= ASSISTANT_SCOPE_LIMIT) break
        items.push({ kind: 'note', id: n.id, role: 'search' })
      }
      return items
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
