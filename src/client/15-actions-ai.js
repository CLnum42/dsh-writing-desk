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
        const keys = typeof citationMarkerParts === 'function' ? citationMarkerParts(m[1]).keys : String(m[1] || '').split(/[,，;；\s]+/).filter(Boolean)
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
      const assigned = hit && Array.isArray(hit.node.refKeys) && hit.node.refKeys.length ? new Set(hit.node.refKeys) : null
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
      if (m.filesTotal) bits.push(`资料 ${m.filesSent || 0}/${m.filesTotal}`)
      bits.push(`可用文献 ${m.refsTotal || 0} 篇`)
      bits.push(`模型 ${model}`)
      lines.push(`章节：${p.chapterTitle || '未命名章节'}`)
      lines.push(`本节规划：${m.planIncluded ? '已带入' : '未填写（未带入）'}`)
      if (m.outlineIncluded) lines.push(`作者确认的段落提纲：已带入（${m.outlineChars || 0} 字）`)
      if (m.lengthHint) lines.push(`篇幅要求：约 ${m.lengthHint} 字`)
      lines.push(`写作要求：${m.requirementIncluded ? (m.inheritedRequirement ? '继承自上级要求' : '已填写') : '未填写'}`)
      lines.push(`上一部分结尾：${m.prevTailIncluded ? '已带入（仅作衔接参考）' : '无'}`)
      lines.push(`关联笔记：送入 ${m.notesSent || 0}/${m.notesTotal || 0} 条${m.notesTitledOnly ? `；因篇幅预算另有 ${m.notesTitledOnly} 条仅列标题` : ''}`)
      if (m.filesTotal) lines.push(`关联资料：送入正文 ${m.filesSent || 0}/${m.filesTotal} 份${m.filesOther ? `；${m.filesOther} 份仅登记` : ''}${m.filesSkipped ? `；${m.filesSkipped} 份超出篇幅预算未送入` : ''}`)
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
      const noteIds = typeof scopeNoteIds === 'function' ? scopeNoteIds(chapters, chapterId, 'down') : []
      const knownNotes = new Set((S.data.notes || []).map(n => n.id))
      const noteCount = noteIds.filter(id => knownNotes.has(id)).length
      const fileIds = typeof scopeFileIds === 'function' ? scopeFileIds(chapters, chapterId, 'down') : []
      const knownFiles = new Set((S.data.files || []).map(f => f.id))
      const fileCount = fileIds.filter(id => knownFiles.has(id)).length
      const eff = typeof effectiveRequirement === 'function' ? effectiveRequirement(chapters, chapterId) : { requirement: node.requirement || '' }
      const flat = flattenOutline(chapters)
      const idx = flat.findIndex(x => x.node.id === chapterId)
      let prevTail = false
      for (let i = idx - 1; i >= 0; i--) {
        if (String(flat[i].node.draft || '').trim()) { prevTail = true; break }
      }
      const refs = (S.data.refs || []).filter(r => r && r.status !== 'missing')
      const restricted = Array.isArray(node.refKeys) && node.refKeys.length > 0
      const refsAvail = restricted ? refs.filter(r => node.refKeys.includes(r.key)).length : refs.length
      return {
        planIncluded: !!(String(node.plan || '').trim() || String(node.planDoc ? 'doc' : '').trim() || String(node.gist || '').trim()),
        requirementIncluded: !!String(eff.requirement || '').trim(),
        inheritedRequirement: !!eff.inheritedFrom,
        prevTailIncluded: prevTail,
        notesTotal: noteCount,
        notesSent: noteCount,
        notesTitledOnly: 0,
        filesTotal: fileCount,
        filesSent: fileCount,
        filesOther: 0,
        filesSkipped: 0,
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
      el.textContent = typeof formatCitationPreviewText === 'function'
        ? formatCitationPreviewText(p.text, p.chapterId, previewFullDraft(p))
        : (p.text || '')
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
      if (node.doc && typeof markdownToRichDoc === 'function' && typeof normalizeRichDoc === 'function') {
        try {
          const nextDoc = normalizeRichDoc(markdownToRichDoc(text))
          node.doc = nextDoc
          const entry = typeof richChapterEditors !== 'undefined' && typeof richChapterEditors.get === 'function' ? richChapterEditors.get(node.id) : null
          if (entry && entry.handle && typeof entry.handle.setDoc === 'function') {
            try {
              entry.handle.setDoc(nextDoc)
              // setDoc 会重建引用节点 DOM：按当前引用样式重新渲染引用文本（GB/T 编号 / APA 作者—年份）
              if (typeof hydrateRichMedia === 'function') hydrateRichMedia(entry.handle.view && entry.handle.view.dom)
            } catch { /* ignore */ }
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
        const ok = await confirmDialog({ title: 'AI 重写本章', message: `本章已有 ${chapterWords(hit.node)} 字草稿。\n生成的内容会先显示在预览区，不会直接覆盖现有草稿；确认后可以选择「替换本章 / 插入到光标 / 追加到末尾 / 另存为新章节」。`, confirmText: '开始生成' })
        if (!ok) return null
      }
      const prev = opts.regenerate ? snapshotPrev(S.transient.preview) : null
      S.transient.previewMin = false
      const outline = String(opts.outline || '').trim().slice(0, 1500)
      const lengthHint = opts.lengthHint ? String(opts.lengthHint) : ''
      S.transient.preview = {
        kind: 'generate', mode, chapterId, chapterTitle: hit.node.title, text: '', streaming: true, error: null, issues: [], wordCount: 0,
        instruction: opts.instruction || '', outline, lengthHint, prev, showPrev: false, final: null,
        context: null, modelLabel: aiModelLabel(), diffView: 'split',
      }
      S.transient.abort = new AbortController()
      refreshRegions(['center'])
      try {
        await postSse(`/projects/${S.data.project.id}/chapters/${chapterId}/generate`, {
          provider: S.ui.model.provider, model: S.ui.model.model, mode, instruction: opts.instruction || '',
          ...(outline ? { outline } : {}), ...(lengthHint ? { lengthHint } : {}),
        }, S.transient.abort.signal, evt => {
          if (!S.transient.preview) return
          if (evt.type === 'start') {
            // 本次参考清单：预览面板展示（替代原先只在截断时弹 toast 的做法）
            S.transient.preview.context = evt.scope || null
            if (evt.model) S.transient.preview.modelLabel = evt.model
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
      S.transient.preview = {
        kind: 'revise', mode, chapterId: sel.chapterId, chapterTitle: hit.node.title,
        streaming: true, error: null, text: '',
        selection: sel.text, start: sel.start, end: sel.end, draftAtRequest: sel.draft, instruction, prev, showPrev: false, final: null,
        preset: presetKey, presetLabel: preset ? preset.label : '',
        context: { kind: 'revise', selectionChars: sel.text.length, contextBeforeChars: contextBefore.length, contextAfterChars: contextAfter.length },
        modelLabel: aiModelLabel(), diffView: 'inline',
      }
      refreshRegions(['center'])
      S.transient.abort = new AbortController()
      try {
        await postSse(`/projects/${S.data.project.id}/revise`, {
          provider: S.ui.model.provider, model: S.ui.model.model,
          selection: sel.text, instruction,
          chapterTitle: hit.node.title,
          contextBefore,
          contextAfter,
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
      if (!p || p.streaming || !p.text) return
      const text = p.showPrev && p.prev ? p.prev.text : p.text
      if (!text) return
      const hit = findChapter(S.data.outline, p.chapterId)
      if (!hit) { toast('章节已不存在', 'err'); S.transient.preview = null; refreshRegions(['center']); return }
      const node = hit.node
      const isRevise = p.kind === 'revise'
      const staleSel = previewSelectionStale(p)
      if (isRevise && how === 'replace' && staleSel) {
        toast('原选段已在正文中发生变化，无法安全替换；请改用「插入到光标」「追加到末尾」或「另存为新章节」', 'warn')
        return
      }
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
        const cur = String(node.draft || '')
        const hadContent = cur.trim().length > 0
        // 统一快照：有现有正文（追加 / 插入 / 替换 / 替换一段）或要另存新章时，写前先留一份版本
        let snapshotId = null
        if (hadContent || how === 'newChapter') {
          const reason = isRevise ? 'before-revise' : 'before-generate'
          const r = await api(`/projects/${S.data.project.id}/versions`, { method: 'POST', body: { reason } })
          S.data.versions = r.versions || S.data.versions
          snapshotId = (r.version && r.version.id) || null
        }
        const undoToast = () => {
          if (!snapshotId) return {}
          return { duration: 9000, action: { label: '撤销', onClick: () => { undoAiApply(snapshotId, sourceChapterId) } } }
        }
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
          if (typeof refreshRichCitationsInDom === 'function') refreshRichCitationsInDom()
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
        if (typeof refreshRichCitationsInDom === 'function') refreshRichCitationsInDom()
        toast(how === 'append' ? '已追加到本章末尾'
          : how === 'insert' ? '已插入到光标处'
            : how === 'replaceBlock' ? '已替换这一段'
              : isRevise ? '已应用修订（修改前状态已保存为历史版本）'
              : '已替换本章草稿' + (hadContent ? '（原草稿已保存为历史版本）' : ''), '', undoToast())
      } catch (e) {
        toast('应用失败：' + e.message, 'err')
      }
    }

    /** 撤销一次 AI 应用：恢复到应用前创建的快照（版本恢复本身会再留一份 before-restore 记录）。 */
    async function undoAiApply(snapshotId, sourceChapterId) {
      if (!snapshotId || !S.data.project) return
      try {
        const r = await api(`/projects/${S.data.project.id}/versions/${snapshotId}/restore`, { method: 'POST', body: {} })
        S.data.outline = r.chapters || S.data.outline
        if (typeof clearWordCountCache === 'function') clearWordCountCache()
        if (typeof markOutlineSynced === 'function') markOutlineSynced()
        if (typeof r.revision === 'number') S.data.outlineRevision = r.revision
        S.data.versions = r.versions || S.data.versions
        S.transient.preview = null
        S.transient.sel = null
        if (typeof setSaveState === 'function') setSaveState('saved')
        const flat = flatten(S.data.outline)
        if (sourceChapterId && findChapter(S.data.outline, sourceChapterId)) S.ui.selectedChapterId = sourceChapterId
        else if (!S.ui.selectedChapterId || !findChapter(S.data.outline, S.ui.selectedChapterId)) S.ui.selectedChapterId = flat.length ? flat[0].node.id : null
        refreshChapterView()
        if (typeof boardRefresh === 'function' && S.ui.mode === 'library' && S.ui.noteView === 'board') { try { boardRefresh() } catch { /* ignore */ } }
        if (typeof boardPlanPaintChrome === 'function') { try { boardPlanPaintChrome() } catch { /* ignore */ } }
        if (typeof refreshRichCitationsInDom === 'function') refreshRichCitationsInDom()
        toast('已撤销本次 AI 修改，恢复到应用前状态')
      } catch (e) {
        toast('撤销失败：' + (e && e.message ? e.message : String(e)), 'err')
      }
    }

    /* ── 本节 AI 检查（只读审稿）：从 ✦ AI 浮层进入，问题列表可定位、可转成修订预览 ── */

    let auditBodyEl = null

    function runSectionAudit(chapterId) {
      if (typeof assistantV2TakeoverLegacyTask === 'function' && assistantV2TakeoverLegacyTask('section', chapterId)) return
      if (!S.data.project || !requireModel()) return
      const hit = findChapter(S.data.outline || [], chapterId)
      if (!hit) return
      if (!String(hit.node.draft || '').trim()) { toast('这一节还没有正文可以检查；先写一段或生成初稿再检查', 'warn'); return }
      if (typeof closeAiPopover === 'function') closeAiPopover()
      S.transient.aiAudit = { chapterId, loading: true, error: null, result: null }
      openSectionAuditModal(chapterId)
      executeSectionAudit(chapterId)
    }

    function openSectionAuditModal(chapterId) {
      const hit = findChapter(S.data.outline || [], chapterId)
      const title = (hit && hit.node.title) || '未命名章节'
      const overlay = showModal({
        title: `本节 AI 检查：${title}`,
        width: 720,
        content: h('div', { class: 'wd-audit' }),
        footer: [
          h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, '关闭'),
          h('button', {
            class: 'wd-btn wd-btn-primary', type: 'button',
            onClick: () => { const st = S.transient.aiAudit; if (st && st.loading) return; executeSectionAudit(chapterId) },
          }, ic('refresh', 13), '重新检查'),
        ],
        onClose: () => { auditBodyEl = null; S.transient.aiAudit = null },
      })
      auditBodyEl = overlay.querySelector('.wd-modal-body')
      paintSectionAudit()
    }

    async function executeSectionAudit(chapterId) {
      if (!S.data.project || !requireModel()) return
      S.transient.aiAudit = { chapterId, loading: true, error: null, result: null }
      paintSectionAudit()
      try {
        const r = await api(`/projects/${S.data.project.id}/chapters/${chapterId}/audit`, {
          method: 'POST', body: { provider: S.ui.model.provider, model: S.ui.model.model },
        })
        if (!S.transient.aiAudit || S.transient.aiAudit.chapterId !== chapterId) return
        S.transient.aiAudit = { chapterId, loading: false, error: null, result: { ...(r || {}), modelLabel: aiModelLabel() } }
      } catch (e) {
        if (!S.transient.aiAudit || S.transient.aiAudit.chapterId !== chapterId) return
        S.transient.aiAudit = { chapterId, loading: false, error: (e && e.message) || String(e), result: null }
      }
      paintSectionAudit()
    }

    function paintSectionAudit() {
      if (!auditBodyEl) return
      const st = S.transient.aiAudit
      if (!st) { auditBodyEl.replaceChildren(h('div', { class: 'wd-empty' }, '还没有检查结果')); return }
      const hit = findChapter(S.data.outline || [], st.chapterId)
      const title = (hit && hit.node.title) || '未命名章节'
      if (st.loading) {
        auditBodyEl.replaceChildren(h('div', { class: 'wd-audit-loading' }, ic('spark', 14), `AI 正在通读「${title}」并核对论证、结构、语言与引用…`))
        return
      }
      if (st.error) {
        auditBodyEl.replaceChildren(
          h('div', { class: 'wd-audit-err' }, '检查失败：' + st.error),
          h('div', { class: 'wd-form-hint' }, '不会改动任何正文。可以点「重新检查」再试一次，或关闭后继续写作。'),
        )
        return
      }
      const r = st.result || {}
      const issues = Array.isArray(r.issues) ? r.issues : []
      const meta = h('div', { class: 'wd-audit-meta' },
        `检查范围：本章正文 ${r.wordCount || 0} 字` + (r.targetWords ? `（目标 ${r.targetWords} 字）` : '')
        + ` · 参考挂接笔记 ${(r.context && r.context.notesCount) || 0} 条 · 模型 ${r.modelLabel || r.model || aiModelLabel()}`,
      )
      const hint = h('div', { class: 'wd-form-hint' }, '只读检查，不会改动正文。点「定位」跳到原句；点「生成修改建议」会把该选段送入修订预览，确认后才会写入。')
      if (!issues.length) {
        auditBodyEl.replaceChildren(meta, hint, h('div', { class: 'wd-empty' }, '没有发现需要处理的问题。AI 检查仅供参考，仍建议通读一遍。'))
        return
      }
      const rows = issues.map((issue, i) => h('div', { class: 'wd-audit-item' },
        h('div', { class: 'wd-audit-item-head' },
          h('span', { class: 'wd-badge wd-badge-accent' }, issue.categoryLabel || issue.category || '问题'),
          h('span', { class: 'wd-audit-idx' }, String(i + 1)),
        ),
        h('div', { class: 'wd-audit-quote' }, `「${issue.quote || ''}」`),
        issue.problem ? h('div', { class: 'wd-audit-problem' }, issue.problem) : null,
        issue.suggestion ? h('div', { class: 'wd-audit-suggestion' }, '建议：' + issue.suggestion) : null,
        h('div', { class: 'wd-audit-actions' },
          h('button', { class: 'wd-btn wd-btn-sm', type: 'button', onClick: () => locateAuditIssue(st.chapterId, issue) }, '定位'),
          h('button', { class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', onClick: () => applyAuditIssueAsRevision(st.chapterId, issue) }, ic('spark', 12), '生成修改建议'),
        ),
      ))
      auditBodyEl.replaceChildren(meta, hint, h('div', { class: 'wd-audit-list' }, rows))
    }

    /** 在章节正文里选中并滚动到 issue.quote 所在位置（富文本与旧 textarea 都支持）。 */
    function locateAuditIssue(chapterId, issue) {
      const hit = findChapter(S.data.outline || [], chapterId)
      if (!hit) { toast('章节已不存在', 'err'); return }
      closeAllModals()
      if (S.ui.mode !== 'write' && typeof setMode === 'function') setMode('write')
      if (S.ui.selectedChapterId !== chapterId) {
        S.ui.selectedChapterId = chapterId
        S.transient.sel = null
        if (typeof refreshChapterView === 'function') refreshChapterView()
      }
      const quote = String(issue.quote || '')
      const start = Number(issue.start) || 0
      const end = Number(issue.end) || (start + quote.length)
      setTimeout(() => {
        let done = false
        if (typeof richChapterEditors !== 'undefined' && richChapterEditors) {
          const entry = richChapterEditors.get(chapterId)
          const view = entry && entry.handle && entry.handle.view
          if (view && view.state && view.state.doc) {
            try {
              let found = null
              view.state.doc.descendants((node, pos) => {
                if (found) return false
                if (node && node.isText && node.text) {
                  const i = node.text.indexOf(quote)
                  if (i >= 0) found = { from: pos + i, to: pos + i + quote.length }
                }
                return true
              })
              const SelCtor = view.state.selection && view.state.selection.constructor
              if (found && SelCtor && typeof SelCtor.create === 'function') {
                view.dispatch(view.state.tr.setSelection(SelCtor.create(view.state.doc, found.from, found.to)).scrollIntoView())
                try { if (entry.handle.focus) entry.handle.focus() } catch { /* ignore */ }
                try {
                  const at = view.domAtPos ? view.domAtPos(found.from) : null
                  const node = at && at.node
                  const el = node && (node.nodeType === 1 ? node : node.parentElement)
                  if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'center' })
                } catch { /* ignore */ }
                done = true
              }
            } catch { /* fall through to textarea */ }
          }
        }
        if (!done && typeof draftTextareaOf === 'function') {
          const ta = draftTextareaOf(chapterId)
          if (ta) {
            try {
              ta.focus()
              ta.setSelectionRange(Math.max(0, start), Math.max(0, end))
              const cur = findChapter(S.data.outline || [], chapterId)
              if (cur) S.transient.sel = { chapterId, start, end, text: quote, draft: String(cur.node.draft || '') }
              if (ta.scrollIntoView) ta.scrollIntoView({ block: 'center' })
            } catch { /* ignore */ }
          }
        }
      }, 100)
    }

    /** 把一条审稿问题转成修订请求：只把该 quote 选段送入预览，确认后才写入。 */
    function applyAuditIssueAsRevision(chapterId, issue) {
      const hit = findChapter(S.data.outline || [], chapterId)
      if (!hit) { toast('章节已不存在', 'err'); return }
      const draft = String(hit.node.draft || '')
      const quote = String(issue.quote || '')
      const start = draft.indexOf(quote)
      if (start < 0) { toast('原句已在正文中变化，无法定位；请重新检查后再试', 'warn'); return }
      closeAllModals()
      if (S.ui.mode !== 'write' && typeof setMode === 'function') setMode('write')
      if (S.ui.selectedChapterId !== chapterId) {
        S.ui.selectedChapterId = chapterId
        if (typeof refreshChapterView === 'function') refreshChapterView()
      }
      const sel = { chapterId, start, end: start + quote.length, text: quote, draft }
      S.transient.sel = sel
      const instruction = `针对以下审稿问题修改这个选段；除问题所指之处，尽量保持原意、事实和原引用标记不变：\n问题：${issue.problem || '按审稿建议改进'}\n修改建议：${issue.suggestion || '在不改变原意与引用标记的前提下改进表达'}`
      setTimeout(() => { reviseSelection('revise', { sel, instruction }) }, 100)
    }
