    /* ───────────────────────── actions: AI generate / continue / revise / polish ───────────────────────── */

    /** 选区浮条的 AI 改写预设：只改默认指令，结果仍然走同一个修订接口和预览面板。 */
    const AI_REVISE_PRESETS = {
      academic: { label: '更学术', instruction: '在不改变原意、事实和引用标记的前提下，使表达更符合学术书面语，删去口语化、空泛和重复的措辞。' },
      concise: { label: '压缩', instruction: '在不改变原意、事实和引用标记的前提下，压缩冗余表达，使文字更简洁（约减少 20%–30% 字数）。' },
      expand: { label: '扩写', instruction: '在不改变原意、不编造事实或文献的前提下，补充必要的解释、限定或过渡，使论证更充分（适度扩写，避免注水）。' },
      argue: { label: '加强论证', instruction: '在不改变原意、事实和引用标记的前提下，加强论证：明确论断与理由 / 证据之间的关系，补足必要的推理衔接，不编造材料。' },
      flow: { label: '改善衔接', instruction: '在不改变原意、事实和引用标记的前提下，改善句子与段落之间的衔接，去除重复和生硬过渡。' },
    }

    function aiModelLabel() {
      const m = S.ui.model
      if (!m || !m.model) return '未选择模型'
      const hit = (S.data.models || []).find(x => x && x.provider === m.provider && x.model === m.model)
      return (hit && (hit.name || hit.model)) || m.model
    }

    /** 补充要求按章节隔离：切到另一章时不会把上一章的要求带过去。 */
    function getAiInstructionForChapter(chapterId) {
      return S.transient.aiInstructionChapterId === chapterId ? String(S.transient.aiInstruction || '') : ''
    }

    function setAiInstructionForChapter(chapterId, value) {
      S.transient.aiInstructionChapterId = chapterId || ''
      S.transient.aiInstruction = String(value || '')
    }

    /** 从一段文字里统计每个 [[cite:key]] 的出现次数（用于修订前后的引用增删提示）。 */
    function citationKeyCounts(text) {
      const map = new Map()
      const raw = String(text || '')
      const re = /\[\[cite:([^\]]+)\]\]/g
      let m
      while ((m = re.exec(raw))) {
        const keys = citationMarkerParts(m[1]).keys
        for (const key of keys) if (key) map.set(key, (map.get(key) || 0) + 1)
      }
      return map
    }

    /** 修订前后的引用变化：保留 / 丢失 / 新增数量 + 引用键清单，以及输出中不在可用文献池 / 未分配给本章的键。 */
    function citationDeltaStats(beforeText, afterText, chapterId) {
      const before = citationKeyCounts(beforeText)
      const after = citationKeyCounts(afterText)
      let kept = 0
      const lost = []
      const added = []
      for (const [key, n] of before) {
        const keep = Math.min(n, after.get(key) || 0)
        kept += keep
        if (n > keep) lost.push(key)
      }
      for (const [key, n] of after) {
        const extra = n - Math.min(n, before.get(key) || 0)
        if (extra > 0) added.push(key)
      }
      const refs = (S.data.refs || []).filter(r => r && r.status !== 'missing')
      const pool = new Set(refs.map(r => r.key))
      const hit = findChapter(S.data.outline || [], chapterId)
      const assignedKeys = expandCitationKeys(hit && hit.node && hit.node.refKeys)
      const assigned = assignedKeys.length ? new Set(assignedKeys) : null
      const unknown = []
      for (const key of after.keys()) {
        if (!pool.has(key) || (assigned && !assigned.has(key))) unknown.push(key)
      }
      return { kept, lost, added, unknown, beforeTotal: [...before.values()].reduce((a, b) => a + b, 0), afterTotal: [...after.values()].reduce((a, b) => a + b, 0) }
    }

    /** 生成期间正文里的原选段是否已经无法安全定位：此时预览和应用都提示并退为插入 / 另存新章。 */
    function previewSelectionStale(p) {
      if (!p || p.kind !== 'revise') return false
      if (!p.selection) return false
      const hit = findChapter(S.data.outline || [], p.chapterId)
      if (!hit) return true
      const cur = String(hit.node.draft || '')
      return cur !== String(p.draftAtRequest || '') && cur.indexOf(p.selection) < 0
    }

    /** 预览字数标签：修订显示「原 → 新（±N）」；生成 / 续写显示当前结果字数。 */
    function previewCountLabel(p, text) {
      const next = countWords(text || '')
      if (p && p.kind === 'revise') {
        const old = countWords(p.selection || '')
        const delta = next - old
        return `${old} → ${next} 字（${delta > 0 ? '+' : ''}${delta}）`
      }
      return `${next} 字`
    }

    /** 把服务端 start 事件里的 scope 或修订上下文整理成预览面板可展示的「本次参考」。 */
    function previewContextInfo(p) {
      const m = p && p.context
      if (!m) return null
      const model = p.modelLabel || aiModelLabel()
      const lines = []
      if (m.kind === 'revise') {
        lines.push(`章节：${p.chapterTitle || '未命名章节'}`)
        lines.push(`选段：${m.selectionChars || 0} 字；前文 ${m.contextBeforeChars || 0} 字、后文 ${m.contextAfterChars || 0} 字`)
        lines.push(`模型：${model}`)
        return { summary: `选段 ${m.selectionChars || 0} 字 · 前文 ${m.contextBeforeChars || 0} 字 / 后文 ${m.contextAfterChars || 0} 字 · 模型 ${model}`, lines }
      }
      const bits = []
      if (m.planIncluded) bits.push('本节规划 ✓')
      if (m.outlineIncluded) bits.push('作者提纲 ✓')
      if (m.lengthHint) bits.push(`约 ${m.lengthHint} 字`)
      if (m.requirementIncluded) bits.push(m.inheritedRequirement ? '写作要求（继承）✓' : '写作要求 ✓')
      if (m.prevTailIncluded) bits.push('前一节结尾 ✓')
      bits.push(`关联笔记 ${m.notesSent || 0}/${m.notesTotal || 0}${m.notesTitledOnly ? `（${m.notesTitledOnly} 条仅标题）` : ''}`)
      bits.push(`可用文献 ${m.refsTotal || 0} 篇`)
      bits.push(`模型 ${model}`)
      lines.push(`章节：${p.chapterTitle || '未命名章节'}`)
      lines.push(`本节规划：${m.planIncluded ? '已带入' : '未填写（未带入）'}`)
      if (m.outlineIncluded) lines.push(`作者确认的段落提纲：已带入（${m.outlineChars || 0} 字）`)
      if (m.lengthHint) lines.push(`篇幅要求：约 ${m.lengthHint} 字`)
      lines.push(`写作要求：${m.requirementIncluded ? (m.inheritedRequirement ? '继承自上级要求' : '已填写') : '未填写'}`)
      lines.push(`上一部分结尾：${m.prevTailIncluded ? '已带入（仅作衔接参考）' : '无'}`)
      lines.push(`关联笔记：送入 ${m.notesSent || 0}/${m.notesTotal || 0} 条${m.notesTitledOnly ? `；因篇幅预算另有 ${m.notesTitledOnly} 条仅列标题` : ''}`)
      lines.push(`可用文献：${m.refsTotal || 0} 篇${m.refsRestricted ? `（本章指定范围；项目池内共 ${m.refsPoolTotal || 0} 篇）` : ''}`)
      lines.push(`模型：${model}`)
      return { summary: bits.join(' · '), lines }
    }

    /** AI 浮层里的「本次参考」预览：按当前章节与大纲估算，最终以生成请求 start 事件返回的清单为准。 */
    function aiChapterContextInfo(chapterId) {
      const hit = findChapter(S.data.outline || [], chapterId)
      if (!hit) return null
      const node = hit.node
      const chapters = S.data.outline || []
      const noteIds = scopeNoteIds(chapters, chapterId, 'down')
      const knownNotes = new Set((S.data.notes || []).map(n => n.id))
      const noteCount = noteIds.filter(id => knownNotes.has(id)).length
      const eff = effectiveRequirement(chapters, chapterId)
      const flat = flattenOutline(chapters)
      const idx = flat.findIndex(x => x.node.id === chapterId)
      let prevTail = false
      for (let i = idx - 1; i >= 0; i--) {
        if (String(flat[i].node.draft || '').trim()) { prevTail = true; break }
      }
      const refs = (S.data.refs || []).filter(r => r && r.status !== 'missing')
      const assignedKeys = expandCitationKeys(node && node.refKeys)
      const restricted = assignedKeys.length > 0
      const refsAvail = restricted ? refs.filter(r => assignedKeys.includes(r.key)).length : refs.length
      return {
        planIncluded: !!(String(node.plan || '').trim() || String(node.planDoc ? 'doc' : '').trim() || String(node.gist || '').trim()),
        requirementIncluded: !!String(eff.requirement || '').trim(),
        inheritedRequirement: !!eff.inheritedFrom,
        prevTailIncluded: prevTail,
        notesTotal: noteCount,
        notesSent: noteCount,
        notesTitledOnly: 0,
        refsTotal: refsAvail,
        refsRestricted: restricted,
        refsPoolTotal: refs.length,
      }
    }

    /** 轻量词句级差异：按中文单字 / 英文单词 / 引用标记 / 空白切分，返回 [{ t:'same'|'del'|'add', s }]。 */
    function diffDisplayTokens(a, b) {
      const A = String(a || '').match(/\[[^\]\n]{1,24}\]|\[\[cite:[^\]\n]+\]\]|[A-Za-z0-9]+|\s+|[\s\S]/g) || []
      const B = String(b || '').match(/\[[^\]\n]{1,24}\]|\[\[cite:[^\]\n]+\]\]|[A-Za-z0-9]+|\s+|[\s\S]/g) || []
      const n = A.length
      const m = B.length
      if (!n || !m || n * m > 900000) {
        let pre = 0
        while (pre < n && pre < m && A[pre] === B[pre]) pre++
        let suf = 0
        while (suf < n - pre && suf < m - pre && A[n - 1 - suf] === B[m - 1 - suf]) suf++
        const out = []
        if (pre) out.push({ t: 'same', s: A.slice(0, pre).join('') })
        if (pre < n - suf) out.push({ t: 'del', s: A.slice(pre, n - suf).join('') })
        if (pre < m - suf) out.push({ t: 'add', s: B.slice(pre, m - suf).join('') })
        if (suf) out.push({ t: 'same', s: A.slice(n - suf).join('') })
        return out
      }
      const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1))
      for (let i = n - 1; i >= 0; i--) {
        for (let j = m - 1; j >= 0; j--) {
          dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
        }
      }
      const ops = []
      let i = 0
      let j = 0
      while (i < n && j < m) {
        if (A[i] === B[j]) { ops.push({ t: 'same', s: A[i] }); i++; j++ }
        else if (dp[i + 1][j] >= dp[i][j + 1]) { ops.push({ t: 'del', s: A[i] }); i++ }
        else { ops.push({ t: 'add', s: B[j] }); j++ }
      }
      while (i < n) ops.push({ t: 'del', s: A[i++] })
      while (j < m) ops.push({ t: 'add', s: B[j++] })
      const merged = []
      for (const op of ops) {
        const last = merged[merged.length - 1]
        if (last && last.t === op.t) last.s += op.s
        else merged.push({ ...op })
      }
      return merged
    }

    function updatePreviewText() {
      const el = els.previewText
      if (!el || !S.transient.preview) return
      const p = S.transient.preview
      el.textContent = formatCitationPreviewText(p.text, p.chapterId, previewFullDraft(p))
      el.parentElement.scrollTop = el.parentElement.scrollHeight
      if (els.previewCount) els.previewCount.textContent = previewCountLabel(p, p.showPrev && p.prev ? p.prev.text : p.text)
    }

    function previewLabel(p) {
      if (!p) return ''
      if (p.kind === 'generate') return p.mode === 'continue' ? 'AI 续写' : 'AI 生成初稿'
      if (p.presetLabel) return `AI ${p.presetLabel}`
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
      if (node.doc) {
        try {
          const nextDoc = normalizeRichDoc(markdownToRichDoc(text))
          node.doc = nextDoc
          const entry = S.transient.richChapterEditors && S.transient.richChapterEditors.get ? S.transient.richChapterEditors.get(node.id) : null
          if (entry && entry.handle && typeof entry.handle.replaceDoc === 'function') {
            try {
              // 走事务写入：保留编辑器撤销栈，应用后 ⌘Z 仍能退回应用前
              entry.handle.replaceDoc(nextDoc)
              node.draft = text
              node.doc = nextDoc
              // 事务会重建引用节点 DOM：按当前引用样式重新渲染引用文本（GB/T 编号 / APA 作者—年份）
              hydrateRichMedia(entry.handle.view && entry.handle.view.dom)
            } catch { /* ignore */ }
          } else if (entry && entry.handle && typeof entry.handle.setDoc === 'function') {
            try {
              entry.handle.setDoc(nextDoc)
              hydrateRichMedia(entry.handle.view && entry.handle.view.dom)
            } catch { /* ignore */ }
          }
        } catch { /* keep draft-only fallback */ }
      }
      // 写入后显式把本章登记为激活正文编辑器并重绘工具条（③ 单节 / ③ 子树 / ④ 全稿同一路径）
      try { syncRichToolbarForChapter(node.id) } catch { /* ignore */ }
      try { scheduleInlineLintRefreshForChapter(node.id, 0) } catch { /* ignore */ }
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
        const ok = await confirmDialog({ title: 'AI 重写本章', message: `本章已有 ${chapterWords(hit.node)} 字草稿。\n生成的内容会先显示在预览区，不会直接覆盖现有草稿；确认后可以选择「替换本章 / 插入到光标 / 追加到末尾 / 另存为新章节」。`, confirmText: '开始生成' })
        if (!ok) return null
      }
      const prev = opts.regenerate ? snapshotPrev(S.transient.preview) : null
      S.transient.previewMin = false
      const outline = String(opts.outline || '').trim().slice(0, 1500)
      const lengthHint = opts.lengthHint ? String(opts.lengthHint) : ''
      const p = {
        kind: 'generate', mode, chapterId, chapterTitle: hit.node.title, text: '', streaming: true, error: null, issues: [], wordCount: 0,
        instruction: opts.instruction || '', outline, lengthHint, prev, showPrev: false, final: null,
        context: null, modelLabel: aiModelLabel(), diffView: 'split',
      }
      if (S.transient.abort) { try { S.transient.abort.abort() } catch { /* ignore */ } }
      const ctrl = new AbortController()
      S.transient.preview = p
      S.transient.abort = ctrl
      const isCurrent = () => S.transient.preview === p
      refreshRegions(['center'])
      try {
        await postSse(`/projects/${S.data.project.id}/chapters/${chapterId}/generate`, {
          provider: S.ui.model.provider, model: S.ui.model.model, mode, instruction: opts.instruction || '',
          ...(outline ? { outline } : {}), ...(lengthHint ? { lengthHint } : {}),
        }, ctrl.signal, evt => {
          if (!isCurrent()) return
          if (evt.type === 'start') {
            // 本次参考清单：预览面板展示（替代原先只在截断时弹 toast 的做法）
            p.context = evt.scope || null
            if (evt.model) p.modelLabel = evt.model
          } else if (evt.type === 'delta') {
            p.text += evt.text || ''
            updatePreviewText()
          } else if (evt.type === 'done') {
            p.final = evt
          } else if (evt.type === 'error') {
            throw new Error(evt.message || '模型生成失败')
          }
        })
        if (!isCurrent()) return null
        p.streaming = false
        const final = p.final
        if (final) {
          p.text = final.text ?? p.text
          p.issues = final.issues || []
          p.wordCount = final.wordCount ?? countWords(p.text)
        }
        p.final = null
        refreshRegions(['center'])
        return p.text || ''
      } catch (e) {
        if (!isCurrent()) return null
        p.streaming = false
        p.final = null
        if (e && e.name === 'AbortError') {
          p.aborted = true
          refreshRegions(['center'])
          return p.text || ''
        }
        p.error = e?.message || String(e)
        refreshRegions(['center'])
        return null
      } finally {
        if (S.transient.abort === ctrl) S.transient.abort = null
      }
    }

    function stopGeneration() {
      if (S.transient.abort) {
        try { S.transient.abort.abort() } catch { /* ignore */ }
      }
    }

    /** mode: 'revise'（按修改要求改写选段）| 'polish'（默认润色指令，不需要要求）。opts.instruction 优先，其次 opts.preset，再其次本章在 ✦ AI 浮层里填的要求。 */
    async function reviseSelection(mode = 'revise', opts = {}) {
      if (!S.data.project || !requireModel()) return
      if (S.transient.preview && S.transient.preview.streaming) { toast('请等待当前生成完成', 'warn'); return }
      const sel = opts.sel || S.transient.sel
      if (!sel || sel.chapterId !== S.ui.selectedChapterId || !sel.text || !sel.text.trim()) {
        toast('请先在草稿中选中要修改的文字', 'warn')
        return
      }
      const presetKey = opts.preset && AI_REVISE_PRESETS[opts.preset] ? opts.preset : ''
      const preset = presetKey ? AI_REVISE_PRESETS[presetKey] : null
      const fallbackInstruction = getAiInstructionForChapter(sel.chapterId)
      const instruction = mode === 'polish' ? ''
        : String(opts.instruction !== undefined ? opts.instruction : (preset ? preset.instruction : fallbackInstruction)).trim()
      if (mode !== 'polish' && !instruction) {
        // 没有修改要求：就地弹出输入框（工具条内），不再提示去填一个可能根本不存在的「AI 指示」框
        openRevisePrompt(sel)
        return
      }
      const hit = findChapter(S.data.outline, sel.chapterId)
      if (!hit) return
      const prev = opts.regenerate ? snapshotPrev(S.transient.preview) : null
      const contextBefore = sel.draft.slice(Math.max(0, sel.start - 400), sel.start)
      const contextAfter = sel.draft.slice(sel.end, sel.end + 200)
      S.transient.previewMin = false
      const p = {
        kind: 'revise', mode, chapterId: sel.chapterId, chapterTitle: hit.node.title,
        streaming: true, error: null, text: '',
        selection: sel.text, start: sel.start, end: sel.end, draftAtRequest: sel.draft, instruction, prev, showPrev: false, final: null,
        preset: presetKey, presetLabel: preset ? preset.label : '',
        context: { kind: 'revise', selectionChars: sel.text.length, contextBeforeChars: contextBefore.length, contextAfterChars: contextAfter.length },
        modelLabel: aiModelLabel(), diffView: 'inline',
      }
      if (S.transient.abort) { try { S.transient.abort.abort() } catch { /* ignore */ } }
      const ctrl = new AbortController()
      S.transient.preview = p
      S.transient.abort = ctrl
      const isCurrent = () => S.transient.preview === p
      refreshRegions(['center'])
      try {
        await postSse(`/projects/${S.data.project.id}/revise`, {
          provider: S.ui.model.provider, model: S.ui.model.model,
          selection: sel.text, instruction,
          chapterTitle: hit.node.title,
          contextBefore,
          contextAfter,
          stream: true,
        }, ctrl.signal, evt => {
          if (!isCurrent()) return
          if (evt.type === 'delta') {
            p.text += evt.text || ''
            updatePreviewText()
          } else if (evt.type === 'done') {
            p.final = evt
          } else if (evt.type === 'error') {
            throw new Error(evt.message || '模型修订失败')
          }
        })
        if (!isCurrent()) return
        p.streaming = false
        if (p.final && typeof p.final.text === 'string') p.text = p.final.text
        p.final = null
        refreshRegions(['center'])
      } catch (e) {
        if (!isCurrent()) return
        p.streaming = false
        p.final = null
        if (e && e.name === 'AbortError') {
          p.aborted = true
        } else {
          p.error = e?.message || String(e)
        }
        refreshRegions(['center'])
      } finally {
        if (S.transient.abort === ctrl) S.transient.abort = null
      }
    }

    /** Re-run the last request, keeping its result for comparison. */
    function regeneratePreview() {
      const p = S.transient.preview
      if (!p || p.streaming) return
      if (p.kind === 'generate') {
        startGenerate(p.chapterId, { mode: p.mode, instruction: p.instruction, outline: p.outline || '', lengthHint: p.lengthHint || '', regenerate: true })
      } else {
        const sel = { chapterId: p.chapterId, start: p.start, end: p.end, text: p.selection, draft: p.draftAtRequest }
        reviseSelection(p.mode === 'polish' ? 'polish' : 'revise', { regenerate: true, sel, instruction: p.instruction, preset: p.preset || '' })
      }
    }

    /**
     * how: 'replace'（生成/续写＝替换本章；修订＝替换选段）| 'insert'（插入到光标）| 'append'（追加到末尾）| 'newChapter'（另存为新章节）
     * 所有应用方式在写入前统一建快照（有正文或另存新章时），成功后 toast 带「撤销」。
     */
    async function applyPreview(how = 'replace') {
      const p = S.transient.preview
      if (!p || p.streaming || !p.text || p._applying) return
      const text = p.showPrev && p.prev ? p.prev.text : p.text
      if (!text) return
      const hit = findChapter(S.data.outline, p.chapterId)
      if (!hit) { toast('章节已不存在', 'err'); S.transient.preview = null; refreshRegions(['center']); return }
      const node = hit.node
      const isRevise = p.kind === 'revise'
      const staleSel = previewSelectionStale(p)
      if (isRevise && how === 'replace' && staleSel) {
        toast('原选段已变化，不能直接替换；请改用插入、追加或另存。', 'warn')
        return
      }
      // 同步上锁：flushSave / 引用确认 / 快照 POST 期间按钮仍可点，双击不能应用两次
      p._applying = true
      try {
      if (isRevise) {
        const delta = citationDeltaStats(p.selection, text, p.chapterId)
        if (delta.lost.length || delta.unknown.length) {
          const parts = []
          if (delta.lost.length) parts.push(`丢失引用：${delta.lost.join('、')}`)
          if (delta.unknown.length) parts.push(`出现不可用或不在本章范围的引用：${delta.unknown.join('、')}`)
          const ok = await confirmDialog({
            title: '引用变化确认',
            message: `这次修改会改变引用标记：\n${parts.join('\n')}\n\n确认仍要应用吗？可以先去预览里检查，或重新生成。`,
            confirmText: '仍然应用', cancelText: '返回检查', danger: true,
          })
          if (!ok) return
        }
      }
      const sourceChapterId = p.chapterId
      try { await flushSave() } catch { /* ignore */ }
      try {
        // 等 flushSave / 引用确认期间，章节可能已被恢复、导入替换或换了项目：节点必须是当前大纲里的同一个对象
        const hitBefore = findChapter(S.data.outline, sourceChapterId)
        if (!hitBefore || hitBefore.node !== node || !S.data.project) { toast('章节已发生变化，请重新生成预览后再应用', 'warn'); return }
        const hadContent = String(node.draft || '').trim().length > 0
        // 统一快照：所有应用方式写前都先留一份版本（空章首次写入也留，保证提示条始终能撤销）
        // 快照失败即中止写入——宁可让用户重试，也不能交出没有回退路径的正文
        const reason = isRevise ? 'before-revise' : (how === 'newChapter' || hadContent ? 'before-generate' : 'before-generate-empty')
        let snapshotId = null
        try {
          const r = await api(`/projects/${S.data.project.id}/versions`, { method: 'POST', body: { reason } })
          S.data.versions = r.versions || S.data.versions
          snapshotId = (r.version && r.version.id) || null
        } catch (e) {
          toast('未能保存历史版本，已取消写入：' + (e && e.message ? e.message : String(e)), 'err')
          return
        }
        if (!snapshotId) { toast('未能保存历史版本，已取消写入', 'err'); return }
        // 快照请求在途时用户可能继续输入，或大纲被别的操作换掉：写入前一刻重新定位节点并重新采样最新正文
        const hitNow = findChapter(S.data.outline, sourceChapterId)
        if (!hitNow || hitNow.node !== node || !S.data.project) { toast('应用前章节已发生变化，未写入；请重新生成预览后再应用', 'warn'); return }
        const cur = String(node.draft || '')
        const undoToast = () => ({ duration: 9000, action: { label: '撤销', onClick: () => { undoAiApply(snapshotId, sourceChapterId) } } })
        if (how === 'newChapter') {
          const suffix = isRevise ? '修订稿' : p.mode === 'continue' ? '续写' : 'AI 稿'
          const created = newChapter(`${node.title}（${suffix}）`)
          aiWriteChapterDraft(created, text)
          hitNow.siblings.splice(hitNow.index + 1, 0, created)
          S.ui.selectedChapterId = created.id
          S.transient.preview = null
          S.transient.sel = null
          await saveOutlineNow()
          refreshChapterView()
          refreshRichCitationsInDom()
          try { syncRichToolbarForChapter(created.id) } catch { /* ignore */ }
          toast(`已另存为新章节「${created.title}」`, '', undoToast())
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
        refreshRichCitationsInDom()
        try { S.transient.activeRichBodyId = node.id; syncRichToolbarForChapter(node.id) } catch { /* ignore */ }
        toast(how === 'append' ? '已追加到本章末尾'
          : how === 'insert' ? '已插入到光标处'
            : how === 'replaceBlock' ? '已替换这一段'
              : isRevise ? '已应用修订（修改前状态已保存为历史版本）'
                : hadContent ? '已替换本章草稿（原草稿已保存为历史版本）'
                  : '已写入本章草稿（写入前状态已保存为历史版本，可撤销）', '', undoToast())
      } catch (e) {
        toast('应用失败：' + e.message, 'err')
      }
      } finally { p._applying = false }
    }

    /** 撤销一次 AI 应用：恢复到应用前创建的快照（版本恢复本身会再留一份 before-restore 记录）。 */
    /** 挂接类 AI 应用共用：先落盘，再建 before-links 版本快照，返回快照 id。 */
    async function createBeforeLinksSnapshot() {
      try { await flushSave() } catch { /* ignore */ }
      const snap = await api(`/projects/${S.data.project.id}/versions`, { method: 'POST', body: { reason: 'before-links' } })
      S.data.versions = snap.versions || S.data.versions
      return (snap.version && snap.version.id) || null
    }

    async function undoAiApply(snapshotId, sourceChapterId) {
      if (!snapshotId || !S.data.project) return
      try {
        // 撤销会整份替换大纲：先把待保存的本地修改落盘，保存失败就中止，避免覆盖未保存内容
        if (!(await flushSave())) { toast('当前修改尚未保存成功，已取消撤销', 'err'); return }
        const r = await api(`/projects/${S.data.project.id}/versions/${snapshotId}/restore`, { method: 'POST', body: {} })
        // 版本恢复会换掉整棵大纲；先释放正在编辑的 ProseMirror 实例，重绘后才会按恢复后的章节重新挂载，
        // 否则界面仍停在撤销前的文字、后续输入写进旧节点丢失。
        releaseLiveRichChapterEditors()
        setOutlineData(r.chapters || S.data.outline)
        clearWordCountCache()
        markOutlineSynced()
        if (typeof r.revision === 'number') S.data.outlineRevision = r.revision
        S.data.versions = r.versions || S.data.versions
        S.transient.preview = null
        S.transient.sel = null
        setSaveState('saved')
        const flat = flatten(S.data.outline)
        if (sourceChapterId && findChapter(S.data.outline, sourceChapterId)) S.ui.selectedChapterId = sourceChapterId
        else if (!S.ui.selectedChapterId || !findChapter(S.data.outline, S.ui.selectedChapterId)) S.ui.selectedChapterId = flat.length ? flat[0].node.id : null
        refreshChapterView()
        if (S.ui.mode === 'library' && S.ui.noteView === 'board') { try { boardRefresh() } catch { /* ignore */ } }
        { try { boardPlanPaintChrome() } catch { /* ignore */ } }
        refreshRichCitationsInDom()
        toast('已撤销本次 AI 修改，恢复到应用前状态')
      } catch (e) {
        toast('撤销失败：' + (e && e.message ? e.message : String(e)), 'err')
      }
    }

    /* ── 本节 AI 检查（只读审稿）：从 ✦ AI 浮层进入，问题列表可定位、可转成修订预览 ── */
