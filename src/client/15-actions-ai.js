    /* ───────────────────────── actions: AI generate / continue / revise / polish ───────────────────────── */

    function updatePreviewText() {
      const el = els.previewText
      if (!el || !S.transient.preview) return
      el.textContent = S.transient.preview.text || ''
      el.parentElement.scrollTop = el.parentElement.scrollHeight
      if (els.previewCount) els.previewCount.textContent = `${countWords(S.transient.preview.text)} 字`
    }

    function previewLabel(p) {
      if (!p) return ''
      if (p.kind === 'generate') return p.mode === 'continue' ? 'AI 续写' : 'AI 生成初稿'
      return p.mode === 'polish' ? 'AI 润色' : 'AI 修订'
    }

    /**
     * 把纯文本写回章节草稿，并同步富文本 doc（与 live 编辑器实例）。
     * AI 的预览 / 应用仍以 Markdown 文本为准；不这么做的话，旧文本入口写入的 draft 会在下次富文本保存时被旧的 doc 覆盖掉。
     */
    function aiWriteChapterDraft(node, nextText) {
      if (!node) return
      const text = String(nextText == null ? '' : nextText)
      node.draft = text
      if (node.doc && typeof markdownToRichDoc === 'function' && typeof normalizeRichDoc === 'function') {
        try {
          const nextDoc = normalizeRichDoc(markdownToRichDoc(text))
          node.doc = nextDoc
          const entry = typeof richChapterEditors !== 'undefined' && typeof richChapterEditors.get === 'function' ? richChapterEditors.get(node.id) : null
          if (entry && entry.handle && typeof entry.handle.setDoc === 'function') {
            try { entry.handle.setDoc(nextDoc) } catch { /* ignore */ }
          }
        } catch { /* keep draft-only fallback */ }
      }
    }

    /** Keep the finished result so a regeneration can be compared against it. */
    function snapshotPrev(p) {
      if (!p || p.streaming || p.error || !p.text) return null
      return { text: p.text, issues: p.issues || [], wordCount: p.wordCount || countWords(p.text), instruction: p.instruction || '' }
    }

    async function startGenerate(chapterId, opts = {}) {
      if (!S.data.project || !requireModel()) return null
      if (S.transient.preview && S.transient.preview.streaming) { toast('已有生成任务正在进行，请稍候或先停止', 'warn'); return null }
      const hit = findChapter(S.data.outline, chapterId)
      if (!hit) return null
      const mode = opts.mode === 'continue' ? 'continue' : 'draft'
      const hasDraft = String(hit.node.draft || '').trim().length > 0
      if (mode === 'continue' && !hasDraft) { toast('本章还没有正文，续写需要先有内容；可以先「生成初稿」', 'warn'); return null }
      if (mode === 'draft' && hasDraft && !opts.regenerate) {
        const ok = await confirmDialog({ title: 'AI 生成本节初稿', message: `本章已有 ${chapterWords(hit.node)} 字草稿。\n生成的内容会先显示在预览区，不会直接覆盖现有草稿；确认后可以选择「替换本章 / 插入到光标 / 追加到末尾 / 另存为新章节」。`, confirmText: '开始生成' })
        if (!ok) return null
      }
      const prev = opts.regenerate ? snapshotPrev(S.transient.preview) : null
      S.transient.previewMin = false
      S.transient.preview = { kind: 'generate', mode, chapterId, chapterTitle: hit.node.title, text: '', streaming: true, error: null, issues: [], wordCount: 0, instruction: opts.instruction || '', prev, showPrev: false, final: null }
      S.transient.abort = new AbortController()
      refreshRegions(['center'])
      try {
        await postSse(`/projects/${S.data.project.id}/chapters/${chapterId}/generate`, {
          provider: S.ui.model.provider, model: S.ui.model.model, mode, instruction: opts.instruction || '',
        }, S.transient.abort.signal, evt => {
          if (!S.transient.preview) return
          if (evt.type === 'start') {
            // 材料范围提示：本节 + 下级小节共 N 条，篇幅预算内只送入 M 条（设计稿 §8.2）
            const sc = evt.scope
            if (sc && sc.notesTotal > 0 && sc.notesSent < sc.notesTotal) {
              toast(`本节及下级共 ${sc.notesTotal} 条笔记，篇幅预算内送入 ${sc.notesSent} 条${sc.notesTitledOnly ? `，另 ${sc.notesTitledOnly} 条仅列标题` : ''}`)
            }
          } else if (evt.type === 'delta') {
            S.transient.preview.text += evt.text || ''
            updatePreviewText()
          } else if (evt.type === 'done') {
            S.transient.preview.final = evt
          } else if (evt.type === 'error') {
            throw new Error(evt.message || '模型生成失败')
          }
        })
        if (!S.transient.preview) return null
        S.transient.preview.streaming = false
        const final = S.transient.preview.final
        if (final) {
          S.transient.preview.text = final.text ?? S.transient.preview.text
          S.transient.preview.issues = final.issues || []
          S.transient.preview.wordCount = final.wordCount ?? countWords(S.transient.preview.text)
        }
        S.transient.preview.final = null
        refreshRegions(['center'])
        return S.transient.preview.text || ''
      } catch (e) {
        if (!S.transient.preview) return null
        S.transient.preview.streaming = false
        S.transient.preview.final = null
        if (e && e.name === 'AbortError') {
          S.transient.preview.aborted = true
          refreshRegions(['center'])
          return S.transient.preview.text || ''
        }
        S.transient.preview.error = e?.message || String(e)
        refreshRegions(['center'])
        return null
      } finally {
        S.transient.abort = null
      }
    }

    function stopGeneration() {
      if (S.transient.run) S.transient.run.running = false
      if (S.transient.abort) {
        try { S.transient.abort.abort() } catch { /* ignore */ }
      }
    }

    /** mode: 'revise'（按修改要求改写选段）| 'polish'（默认润色指令，不需要要求）。opts.instruction 优先，其次才是上次在 ✦ AI 浮层里填的要求。 */
    async function reviseSelection(mode = 'revise', opts = {}) {
      if (!S.data.project || !requireModel()) return
      if (S.transient.preview && S.transient.preview.streaming) { toast('请等待当前生成完成', 'warn'); return }
      const sel = opts.sel || S.transient.sel
      if (!sel || sel.chapterId !== S.ui.selectedChapterId || !sel.text || !sel.text.trim()) {
        toast('请先在草稿中选中要修改的文字', 'warn')
        return
      }
      const instruction = mode === 'polish' ? '' : String(opts.instruction !== undefined ? opts.instruction : (S.transient.aiInstruction || '')).trim()
      if (mode !== 'polish' && !instruction) {
        // 没有修改要求：就地弹出输入框（工具条内），不再提示去填一个可能根本不存在的「AI 指示」框
        openRevisePrompt(sel)
        return
      }
      const hit = findChapter(S.data.outline, sel.chapterId)
      if (!hit) return
      const prev = opts.regenerate ? snapshotPrev(S.transient.preview) : null
      S.transient.previewMin = false
      S.transient.preview = {
        kind: 'revise', mode, chapterId: sel.chapterId, chapterTitle: hit.node.title,
        streaming: true, error: null, text: '',
        selection: sel.text, start: sel.start, end: sel.end, draftAtRequest: sel.draft, instruction, prev, showPrev: false, final: null,
      }
      refreshRegions(['center'])
      S.transient.abort = new AbortController()
      try {
        await postSse(`/projects/${S.data.project.id}/revise`, {
          provider: S.ui.model.provider, model: S.ui.model.model,
          selection: sel.text, instruction,
          chapterTitle: hit.node.title,
          contextBefore: sel.draft.slice(Math.max(0, sel.start - 400), sel.start),
          contextAfter: sel.draft.slice(sel.end, sel.end + 200),
          stream: true,
        }, S.transient.abort.signal, evt => {
          if (!S.transient.preview) return
          if (evt.type === 'delta') {
            S.transient.preview.text += evt.text || ''
            updatePreviewText()
          } else if (evt.type === 'done') {
            S.transient.preview.final = evt
          } else if (evt.type === 'error') {
            throw new Error(evt.message || '模型修订失败')
          }
        })
        if (!S.transient.preview) return
        S.transient.preview.streaming = false
        if (S.transient.preview.final && typeof S.transient.preview.final.text === 'string') S.transient.preview.text = S.transient.preview.final.text
        S.transient.preview.final = null
        refreshRegions(['center'])
      } catch (e) {
        if (!S.transient.preview) return
        S.transient.preview.streaming = false
        S.transient.preview.final = null
        if (e && e.name === 'AbortError') {
          S.transient.preview.aborted = true
        } else {
          S.transient.preview.error = e?.message || String(e)
        }
        refreshRegions(['center'])
      } finally {
        S.transient.abort = null
      }
    }

    /** Re-run the last request, keeping its result for comparison. */
    function regeneratePreview() {
      const p = S.transient.preview
      if (!p || p.streaming) return
      if (p.kind === 'generate') {
        startGenerate(p.chapterId, { mode: p.mode, instruction: p.instruction, regenerate: true })
      } else {
        const sel = { chapterId: p.chapterId, start: p.start, end: p.end, text: p.selection, draft: p.draftAtRequest }
        reviseSelection(p.mode === 'polish' ? 'polish' : 'revise', { regenerate: true, sel, instruction: p.instruction })
      }
    }

    /**
     * how: 'replace'（生成/续写＝替换本章；修订＝替换选段）| 'insert'（插入到光标）| 'append'（追加到末尾）| 'newChapter'（另存为新章节）
     */
    async function applyPreview(how = 'replace') {
      const p = S.transient.preview
      if (!p || p.streaming || !p.text) return
      const text = p.showPrev && p.prev ? p.prev.text : p.text
      if (!text) return
      const hit = findChapter(S.data.outline, p.chapterId)
      if (!hit) { toast('章节已不存在', 'err'); S.transient.preview = null; refreshRegions(['center']); return }
      const node = hit.node
      const isRevise = p.kind === 'revise'
      try { await flushSave() } catch { /* ignore */ }
      try {
        const cur = String(node.draft || '')
        const hadContent = cur.trim().length > 0
        if (how === 'newChapter') {
          const suffix = isRevise ? '修订稿' : p.mode === 'continue' ? '续写' : 'AI 稿'
          const created = newChapter(`${node.title}（${suffix}）`)
          aiWriteChapterDraft(created, text)
          hit.siblings.splice(hit.index + 1, 0, created)
          S.ui.selectedChapterId = created.id
          S.transient.preview = null
          S.transient.sel = null
          await saveOutlineNow()
          refreshChapterView()
          toast(`已另存为新章节「${created.title}」`)
          return
        }
        if (how === 'append') {
          aiWriteChapterDraft(node, cur.trimEnd() ? `${cur.trimEnd()}\n\n${text}` : text)
        } else if (how === 'insert') {
          const pos = S.transient.caret && S.transient.caret.chapterId === node.id ? S.transient.caret.start : cur.length
          const before = cur.slice(0, pos)
          const after = cur.slice(pos)
          const sep1 = before && !before.endsWith('\n') ? '\n\n' : ''
          const sep2 = after && !after.startsWith('\n') ? '\n\n' : ''
          aiWriteChapterDraft(node, before + sep1 + text + sep2 + after)
        } else if (how === 'replaceBlock') {
          // 只替换正文光标所在的那一块（按块级切分定位；正文仍是一个连续编辑面）
          if (cur.trim()) {
            const r = await api(`/projects/${S.data.project.id}/versions`, { method: 'POST', body: { reason: 'before-revise' } })
            S.data.versions = r.versions || S.data.versions
          }
          const blocks = parseDraftBlocks(cur)
          const caretPos = S.transient.caret && S.transient.caret.chapterId === node.id ? S.transient.caret.start : null
          let bi = -1
          if (blocks.length) {
            if (caretPos != null) {
              bi = blocks.findIndex(b => caretPos >= b.start && caretPos <= b.end)
              if (bi < 0) { for (let k = blocks.length - 1; k >= 0; k--) { if (blocks[k].start <= caretPos) { bi = k; break } } }
            }
            if (bi < 0) bi = blocks.length - 1
            aiWriteChapterDraft(node, cur.slice(0, blocks[bi].start) + text + cur.slice(blocks[bi].end))
          } else {
            aiWriteChapterDraft(node, text)
          }
        } else {
          if (hadContent || isRevise) {
            const r = await api(`/projects/${S.data.project.id}/versions`, { method: 'POST', body: { reason: isRevise ? 'before-revise' : 'before-generate' } })
            S.data.versions = r.versions || S.data.versions
          }
          if (isRevise) {
            let next = null
            if (cur === p.draftAtRequest) {
              next = cur.slice(0, p.start) + text + cur.slice(p.end)
            } else {
              const i = cur.indexOf(p.selection)
              if (i >= 0) next = cur.slice(0, i) + text + cur.slice(i + p.selection.length)
            }
            if (next === null) { toast('原选段已变化，无法定位替换位置；可改用「插入到光标」或「追加到末尾」', 'err'); return }
            aiWriteChapterDraft(node, next)
          } else {
            aiWriteChapterDraft(node, text)
          }
        }
        S.transient.preview = null
        S.transient.sel = null
        await saveOutlineNow()
        refreshChapterView()
        toast(how === 'append' ? '已追加到本章末尾'
          : how === 'insert' ? '已插入到光标处'
            : how === 'replaceBlock' ? '已替换这一段'
              : isRevise ? '已应用修订（修订前状态已保存为历史版本）'
              : '已替换本章草稿' + (hadContent ? '（原草稿已保存为历史版本）' : ''))
      } catch (e) {
        toast('应用失败：' + e.message, 'err')
      }
    }

    async function runFullDraft() {
      if (!S.data.project || !requireModel()) return
      if (S.transient.run && S.transient.run.running) return
      const flat = flatten(S.data.outline)
      if (!flat.length) { toast('请先建立章节大纲', 'warn'); return }
      const todo = flat.filter(x => !String(x.node.draft || '').trim())
      if (!todo.length) { toast('所有章节都已有内容，已跳过（不会覆盖已有草稿）'); return }
      const ok = await confirmDialog({
        title: '生成全文初稿',
        message: `将按大纲顺序为 ${todo.length} 个空白章节逐节生成初稿。\n已有内容的 ${flat.length - todo.length} 个章节会被跳过，不会被覆盖。\n开始前会自动保存一个版本快照；生成过程中可随时停止。`,
        confirmText: '开始生成',
      })
      if (!ok) return
      try {
        await flushSave()
        await api(`/projects/${S.data.project.id}/versions`, { method: 'POST', body: { reason: 'before-full-generate' } })
        S.data.versions = (await api(`/projects/${S.data.project.id}/versions`)).versions || S.data.versions
      } catch (e) { toast('创建版本快照失败：' + e.message, 'err'); return }
      S.transient.run = { running: true, index: 0, total: todo.length, currentId: null, title: '' }
      const note = progressToast({ title: `正在生成全文初稿 0/${todo.length}`, cancelLabel: '停止', onCancel: () => stopGeneration() })
      let failed = false
      let thrown = null
      try {
        for (let i = 0; i < todo.length; i++) {
          if (!S.transient.run || !S.transient.run.running) break
          const target = todo[i].node
          if (!findChapter(S.data.outline, target.id)) continue
          S.transient.run.index = i + 1
          S.transient.run.currentId = target.id
          S.transient.run.title = target.title
          note.update(i, todo.length, `正在生成全文初稿 ${i + 1}/${todo.length}\n${target.title || '未命名章节'}`)
          S.ui.selectedChapterId = target.id
          if (S.transient.preview) S.transient.preview = null
          refreshChapterView()
          const text = await startGenerate(target.id)
          if (!S.transient.run || !S.transient.run.running) break
          if (text && String(text).trim()) {
            const hit = findChapter(S.data.outline, target.id)
            if (hit && !String(hit.node.draft || '').trim()) {
              aiWriteChapterDraft(hit.node, String(text).trim())
              S.transient.preview = null
              await saveOutlineNow()
            }
          } else if (S.transient.preview && S.transient.preview.error) {
            failed = true
            break
          }
          refreshChapterView()
        }
      } catch (e) {
        thrown = e
      }
      const stopped = S.transient.run && !S.transient.run.running && !failed
      S.transient.run = null
      if (S.transient.preview && !S.transient.preview.error) S.transient.preview = null
      refreshChapterView()
      if (thrown) note.finish('生成出错，已停止：' + (thrown.message || String(thrown)), 'err')
      else if (failed) note.finish('生成出错，已停止：' + (S.transient.preview?.error || '未知错误'), 'err')
      else note.finish(stopped ? '已停止生成' : '全文初稿已生成')
    }
