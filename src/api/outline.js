import { runManuscriptAudit } from '../manuscript-audit.js'
import { prepareChapterGeneration } from '../chapter-generation.js'
import { normalizeOutline, mergeOutlinePayload, normalizeComments, findChapter, flattenOutline, countWords, totalWords, totalTarget, parseMarkdownHeadings, draftFingerprint, commentFingerprint, scopeFileIds, scopeNoteIds, effectiveRequirement } from '../outline.js'
import { HttpError } from '../http.js'
import { openSse } from '../sse.js'
import { str } from '../util.js'
import { streamText } from '../llm.js'
import { applyAiPrefs, buildRevisePrompt, buildAuditPrompt, parseAuditSuggestion, buildInsightPrompt, parseInsightSuggestion, buildPlanPrompt, parsePlanText, buildOutlineAuditPrompt, parseOutlineAuditSuggestion, OUTLINE_AUDIT_KIND_LABELS } from '../prompts.js'
import { collectIssues } from '../citations.js'
import { normalizeRichDoc, richDocToMarkdown, richDocFingerprint, markdownToRichDoc } from '../shared/rich-text.js'
import { createSnapshot } from '../versions.js'
import { parseManuscriptUpload, assembleManuscriptOutline } from '../manuscript-import.js'

export function createOutlineHandlers(shared) {
  const { ctx, store, history, mustProject, mustWritableProject, getAppAiPrefs } = shared
  return {
    /* ── outline ── */
    async getOutline(id) {
      const project = mustProject(id)
      const chapters = store.getOutline(id)
      return {
        chapters,
        wordCount: totalWords(chapters),
        targetWords: totalTarget(chapters),
        revision: typeof project.outlineRevision === 'number' ? project.outlineRevision : 0,
      }
    },

    async putOutline(id, body) {
      return store.withProject(id, async () => {
        const project = mustWritableProject(id)
        const currentRevision = typeof project.outlineRevision === 'number' ? project.outlineRevision : 0
        if (typeof body.baseRevision === 'number' && body.baseRevision !== currentRevision) {
          const err = new HttpError(409, '大纲已在其他地方被修改（可能来自另一个窗口或恢复操作），请刷新项目后再编辑')
          err.code = 'OUTLINE_CONFLICT'
          err.currentRevision = currentRevision
          throw err
        }
        // 结构-only 提交（现行客户端不带正文）沿用磁盘上的草稿与注释；带正文的兼容提交仍以提交为准
        const existing = store.getOutline(id)
        const chapters = normalizeOutline(mergeOutlinePayload(body.chapters, existing))
        store.saveOutline(id, chapters)
        project.outlineRevision = currentRevision + 1
        store.saveProject(project)
        return {
          chapters,
          wordCount: totalWords(chapters),
          targetWords: totalTarget(chapters),
          revision: project.outlineRevision,
        }
      })
    },

    /**
     * 只保存一章草稿（按章保存）：baseHash 是客户端上次同步到的草稿指纹，
     * 与服务端当前草稿不一致说明这一章在别处被改过，返回 409 CHAPTER_CONFLICT。
     * 走 store.saveChapterContent 单章热路径：只碰这一章的章节文件，不再读取 / 重哈希整本书；
     * outlineRevision 是「结构修订号」，只有结构变化（PUT /outline、导入、恢复、删除联动）才递增。
     */
    async putChapterDraft(id, cid, body) {
      return store.withProject(id, async () => {
        const project = mustWritableProject(id)
        const state = store.getChapterState(id, cid)
        if (!state) throw new HttpError(404, '章节不存在')
        const current = String(state.draft || '')
        if (typeof body.baseHash === 'string' && body.baseHash !== draftFingerprint(current)) {
          const err = new HttpError(409, '这一章的草稿已在别处被修改（另一个窗口、恢复版本或导入操作），请刷新项目后再编辑')
          err.code = 'CHAPTER_CONFLICT'
          err.currentRevision = typeof project.outlineRevision === 'number' ? project.outlineRevision : 0
          throw err
        }
        const text = typeof body.draft === 'string' ? body.draft : ''
        if (history) {
          try { history.captureChapter(id, cid, { reason: 'before-edit', nextState: { draft: text, doc: null, comments: state.node.comments || [] } }) } catch { /* 历史留档失败不阻塞保存 */ }
        }
        store.saveChapterContent(id, cid, { draft: text })
        return {
          chapterId: cid,
          hash: draftFingerprint(text),
          wordCount: countWords(text),
          revision: typeof project.outlineRevision === 'number' ? project.outlineRevision : 0,
        }
      })
    },

    /** 读取一章的结构化富文本文档；还没有 JSON 的旧章节按当前 Markdown 惰性转换（不落盘，首次编辑保存才写 JSON）。 */
    async getChapterDoc(id, cid) {
      const project = mustProject(id)
      const state = store.getChapterState(id, cid)
      if (!state) throw new HttpError(404, '章节不存在')
      const current = String(state.draft || '')
      const stored = store.readChapterDoc(id, cid)
      const doc = stored ? normalizeRichDoc(stored) : markdownToRichDoc(current)
      return {
        chapterId: cid,
        doc,
        hasDoc: !!stored,
        hash: draftFingerprint(stored ? richDocToMarkdown(doc) : current),
        baseHash: draftFingerprint(current),
        wordCount: countWords(stored ? richDocToMarkdown(doc) : current),
        revision: typeof project.outlineRevision === 'number' ? project.outlineRevision : 0,
      }
    },

    /** 只保存一章的结构化富文本：同时写 chapters/<cid>.json 和派生的 Markdown 缓存（单章热路径）。 */
    async putChapterDoc(id, cid, body) {
      return store.withProject(id, async () => {
        const project = mustWritableProject(id)
        const state = store.getChapterState(id, cid)
        if (!state) throw new HttpError(404, '章节不存在')
        const current = String(state.draft || '')
        if (typeof body.baseHash === 'string' && body.baseHash !== draftFingerprint(current)) {
          const err = new HttpError(409, '这一章的正文已在别处被修改（另一个窗口、恢复版本或导入操作），请刷新项目后再编辑')
          err.code = 'CHAPTER_CONFLICT'
          err.currentRevision = typeof project.outlineRevision === 'number' ? project.outlineRevision : 0
          throw err
        }
        const doc = normalizeRichDoc(body.doc)
        const text = richDocToMarkdown(doc)
        if (history) {
          try { history.captureChapter(id, cid, { reason: 'before-edit', nextState: { draft: text, doc, comments: state.node.comments || [] } }) } catch { /* 历史留档失败不阻塞保存 */ }
        }
        store.saveChapterContent(id, cid, { doc })
        return {
          chapterId: cid,
          hash: draftFingerprint(text),
          docHash: richDocFingerprint(doc),
          wordCount: countWords(text),
          revision: typeof project.outlineRevision === 'number' ? project.outlineRevision : 0,
        }
      })
    },

    /** 只保存一章注释：小请求体，不随正文大小膨胀；注释正文改动不会重写草稿文件。 */
    async putChapterComments(id, cid, body) {
      return store.withProject(id, async () => {
        const project = mustWritableProject(id)
        const state = store.getChapterState(id, cid)
        if (!state) throw new HttpError(404, '章节不存在')
        const currentComments = Array.isArray(state.node.comments) ? state.node.comments : []
        if (typeof body.baseHash === 'string' && body.baseHash !== commentFingerprint(currentComments)) {
          const err = new HttpError(409, '这一章的注释已在别处被修改（另一个窗口或恢复操作），请刷新项目后再编辑')
          err.code = 'CHAPTER_CONFLICT'
          err.currentRevision = typeof project.outlineRevision === 'number' ? project.outlineRevision : 0
          throw err
        }
        const comments = normalizeComments(Array.isArray(body.comments) ? body.comments : [])
        if (history) {
          try {
            history.captureChapter(id, cid, {
              reason: 'before-edit',
              nextState: { draft: state.draft, doc: store.readChapterDoc(id, cid), comments },
            })
          } catch { /* 历史留档失败不阻塞保存 */ }
        }
        store.saveChapterComments(id, cid, comments)
        return {
          chapterId: cid,
          comments,
          hash: commentFingerprint(comments),
          revision: typeof project.outlineRevision === 'number' ? project.outlineRevision : 0,
        }
      })
    },

    async importOutline(id, body) {
      return store.withProject(id, async () => {
        const project = mustWritableProject(id)
        const currentRevision = typeof project.outlineRevision === 'number' ? project.outlineRevision : 0
        if (typeof body.baseRevision === 'number' && body.baseRevision !== currentRevision) {
          const err = new HttpError(409, '大纲已在其他地方被修改，请刷新项目后再导入')
          err.code = 'OUTLINE_CONFLICT'
          err.currentRevision = currentRevision
          throw err
        }
        let markdown = str(body.markdown)
        if (body.fileId) {
          const rec = store.getFiles(id).find(f => f.id === body.fileId)
          if (!rec) throw new HttpError(404, '文件不存在')
          markdown = store.getFileText(id, rec.id) || (rec.text || '')
        }
        const parsed = parseMarkdownHeadings(markdown)
        if (!parsed.length) {
          throw new HttpError(400, '没有找到标题行：Markdown 大纲需要以「# 」开头的标题，Word 需要应用了「标题 1/2/3」样式的段落')
        }
        const existing = body.mode === 'append' ? store.getOutline(id) : []
        const chapters = normalizeOutline([...existing, ...parsed])
        store.saveOutline(id, chapters)
        project.outlineRevision = currentRevision + 1
        store.saveProject(project)
        return { chapters, imported: parsed.length, wordCount: totalWords(chapters), revision: project.outlineRevision }
      })
    },

    /** 导入完整稿件（Word / Markdown）：保留标题层级、正文、脚注 → 注释；replace 前自动留 before-import 快照。 */
    async importManuscript(id, body) {
      return store.withProject(id, async () => {
        const project = mustWritableProject(id)
        const currentRevision = typeof project.outlineRevision === 'number' ? project.outlineRevision : 0
        if (typeof body.baseRevision === 'number' && body.baseRevision !== currentRevision) {
          const err = new HttpError(409, '大纲已在其他地方被修改，请刷新项目后再导入')
          err.code = 'OUTLINE_CONFLICT'
          err.currentRevision = currentRevision
          throw err
        }
        const parsed = parseManuscriptUpload(body, { docTitle: project.name || '', projectName: project.name || '' })
        const mode = body && body.mode === 'replace' ? 'replace' : 'append'
        if (mode === 'replace') {
          try { createSnapshot(store, id, { label: '导入完整稿件前自动备份', reason: 'before-import' }) } catch { /* 快照失败不阻塞导入 */ }
        }
        const existing = mode === 'append' ? store.getOutline(id) : []
        const built = assembleManuscriptOutline({ existing, parsed, mode })
        store.saveOutline(id, built.chapters)
        project.outlineRevision = currentRevision + 1
        store.saveProject(project)
        return {
          chapters: built.chapters,
          imported: built.imported,
          flattened: built.flattened,
          mode,
          stats: parsed.stats,
          warnings: parsed.warnings || [],
          filename: parsed.filename,
          format: parsed.format,
          wordCount: totalWords(built.chapters),
          revision: project.outlineRevision,
        }
      })
    },

    /**
     * 「✦ 生成核心观点」（设计稿 §5）：**只读，不落盘**。
     * 把本节点汇总范围（自身 + 后代）的笔记聚成 K 条 { claim, noteIds[2–4], reason } 交给客户端预览；
     * 用户确认后由客户端写进 chapter.storyboard（走现有 PUT /outline）。
     * 已经在计划条目 evidence 里的笔记不会再单独成一条观点。
     */
    async chapterInsights(id, cid, body) {
      const project = mustProject(id)
      const chapters = store.getOutline(id)
      const hit = findChapter(chapters, cid)
      if (!hit) throw new HttpError(404, '章节不存在')
      const byId = new Map(store.getNotes(id).map(n => [n.id, n]))
      const scoped = scopeNoteIds(chapters, cid, 'down').map(nid => byId.get(nid)).filter(Boolean)
      if (scoped.length < 2) throw new HttpError(400, '这一节（连同下级）至少要挂 2 条笔记才能生成核心观点')
      const used = new Set()
      for (const c of (hit.node.storyboard || [])) {
        for (const e of (c && c.evidence) || []) if (e && e.kind === 'note') used.add(e.id)
      }
      const { system, prompt } = buildInsightPrompt({ project, chapters, chapterId: cid, notes: scoped, usedNoteIds: used })
      const text = await streamText(ctx, {
        provider: body && body.provider,
        model: body && body.model,
        system: applyAiPrefs(system, project, getAppAiPrefs()),
        prompt,
      })
      const parsed = parseInsightSuggestion(text, scoped.length)
      const insights = parsed
        .map(p => ({
          claim: p.claim,
          noteIds: p.noteIdx.map(i => scoped[i - 1].id),
          reason: p.reason,
        }))
        // 挂的笔记全都已经在计划条目里了：这条观点没有新意，不重复生成
        .filter(x => x.noteIds.some(nid => !used.has(nid)))
      return {
        chapterId: cid,
        insights,
        notesTotal: scoped.length,
        notesUsed: insights.reduce((sum, x) => sum + x.noteIds.length, 0),
      }
    },

    /* ── AI 检查（本节审稿，只读；不写回任何数据） ── */
    async chapterAudit(id, cid, body) {
      const project = mustProject(id)
      const chapters = store.getOutline(id)
      const found = findChapter(chapters, cid)
      if (!found) throw new HttpError(404, '章节不存在')
      const draft = String(found.node.draft || '')
      if (!draft.trim()) throw new HttpError(400, '这一节还没有正文可以检查')
      const eff = effectiveRequirement(chapters, cid)
      const byId = new Map(store.getNotes(id).map(n => [n.id, n]))
      const scopedNotes = scopeNoteIds(chapters, cid, 'down').map(nid => byId.get(nid)).filter(Boolean)
      const built = buildAuditPrompt({
        project,
        chapter: found.node,
        requirement: eff.requirement || '',
        targetWords: found.node.targetWords || 0,
        draft,
        notes: scopedNotes,
      })
      const text = await streamText(ctx, {
        provider: body && body.provider,
        model: body && body.model,
        system: applyAiPrefs(built.system, project, getAppAiPrefs()),
        prompt: built.prompt,
      })
      const issues = parseAuditSuggestion(text, draft)
      return {
        chapterId: cid,
        chapterTitle: found.node.title || '',
        issues,
        wordCount: countWords(draft),
        targetWords: Number(found.node.targetWords) || 0,
        checkedAt: new Date().toISOString(),
        model: String((body && body.model) || ''),
        context: {
          draftChars: draft.length,
          notesCount: scopedNotes.length,
          promptChars: built.prompt.length,
        },
      }
    },

    /* ── ② AI 规划：根据本节及下级材料生成规划稿（只读返回，不落盘） ── */
    async chapterPlan(id, cid, body) {
      const project = mustProject(id)
      const chapters = store.getOutline(id)
      const found = findChapter(chapters, cid)
      if (!found) throw new HttpError(404, '章节不存在')
      const refs = store.getEffectiveRefs(id)
      const notes = store.getNotes(id)
      const wantedFileIds = new Set(scopeFileIds(chapters, cid, 'down'))
      const files = store.getFiles(id).map(f => {
        if (!wantedFileIds.has(f.id) || !f.hasText) return f
        try { return { ...f, text: store.getFileText(id, f.id) } } catch { return f }
      })
      const assigned = Array.isArray(found.node.refKeys) ? found.node.refKeys : []
      let allowedRefs = refs
      if (assigned.length) {
        const set = new Set(assigned)
        allowedRefs = refs.filter(r => set.has(r.key))
      }
      const built = buildPlanPrompt({
        project,
        chapters,
        chapterId: cid,
        notes,
        files,
        allowedRefs,
        instruction: str(body && body.instruction),
      })
      const raw = await streamText(ctx, {
        provider: body && body.provider,
        model: body && body.model,
        system: applyAiPrefs(built.system, project, getAppAiPrefs()),
        prompt: built.prompt,
      })
      const text = parsePlanText(raw)
      return {
        chapterId: cid,
        chapterTitle: found.node.title || '',
        text,
        wordCount: countWords(text),
        generatedAt: new Date().toISOString(),
        model: String((body && body.model) || ''),
        context: {
          ...built.stats,
          refsRestricted: assigned.length > 0,
          refsPoolTotal: refs.filter(r => r && r.status !== 'missing').length,
          promptChars: built.prompt.length,
        },
      }
    },

    /* ── ② 检查大纲与材料（只读）：确定性空材料检查 + 模型语义检查 ── */
    async outlineAudit(id, body) {
      const project = mustProject(id)
      const chapters = store.getOutline(id)
      const flat = flattenOutline(chapters)
      if (!flat.length) throw new HttpError(400, '还没有大纲可以检查')
      const notes = store.getNotes(id)
      const files = store.getFiles(id)
      const knownNoteIds = new Set(notes.map(n => n.id))
      const knownFileIds = new Set(files.map(f => f.id))
      const annotationCount = notes.filter(n => n && n.kind === 'zotero-annotation').length
      const deterministic = []
      for (const { node } of flat) {
        const nids = scopeNoteIds(chapters, node.id, 'down').filter(nid => knownNoteIds.has(nid))
        const fids = scopeFileIds(chapters, node.id, 'down').filter(fid => knownFileIds.has(fid))
        if (!nids.length && !fids.length) {
          deterministic.push({
            kind: 'empty-material',
            label: OUTLINE_AUDIT_KIND_LABELS['empty-material'],
            chapterId: node.id,
            chapterTitle: node.title || '',
            problem: '这一节连同下级还没有挂接任何笔记或资料',
            suggestion: '把相关笔记拖到这一节，或用笔记详情里的「✦ 建议挂到…」补充材料',
          })
        }
      }
      const built = buildOutlineAuditPrompt({ project, chapters, notes })
      const raw = await streamText(ctx, {
        provider: body && body.provider,
        model: body && body.model,
        system: applyAiPrefs(built.system, project, getAppAiPrefs()),
        prompt: built.prompt,
      })
      const semantic = parseOutlineAuditSuggestion(raw, { chapters, notes })
      const seen = new Set()
      const issues = [...deterministic, ...semantic].filter(i => {
        const k = `${i.kind}|${i.chapterId}|${i.noteId || ''}|${i.relatedChapterId || ''}|${i.problem || ''}`
        if (seen.has(k)) return false
        seen.add(k)
        return true
      })
      return {
        projectId: id,
        checkedAt: new Date().toISOString(),
        model: String((body && body.model) || ''),
        issues,
        context: {
          chapters: flat.length,
          notes: notes.length,
          authorNotes: Math.max(0, notes.length - annotationCount),
          annotations: annotationCount,
          promptChars: built.prompt.length,
        },
      }
    },

    /* ── ④ 全文 AI 审读（只读）：分章局部扫描 + 跨章一致性 + 确定性结构与引用检查 ── */
    async auditManuscript(id, body) {
      const project = mustProject(id)
      return runManuscriptAudit({ store, ctx, project, id, body, getAppAiPrefs })
    },

    /* ── AI generation (SSE) ── */
    async generateChapter(req, res, id, cid, body) {
      const project = mustProject(id)
      const plan = prepareChapterGeneration(store, id, project, cid, body)
      const sse = openSse(req, res)
      sse.send({ type: 'start', chapterId: cid, model: body.model || '', mode: plan.mode, scope: plan.stats || null })
      try {
        const text = await streamText(ctx, {
          provider: body.provider,
          model: body.model,
          system: applyAiPrefs(plan.built.system, project, getAppAiPrefs()),
          prompt: plan.built.prompt,
          signal: sse.signal,
          onDelta: delta => sse.send({ type: 'delta', text: delta }),
        })
        const issues = collectIssues([{ ...plan.found.node, draft: text, children: [] }], plan.refs)
        sse.send({ type: 'done', text, wordCount: countWords(text), issues })
      } catch (error) {
        sse.send({ type: 'error', message: error?.message || String(error) })
      }
      sse.close()
    },

    async revise(req, res, id, body) {
      const project = mustProject(id)
      const selection = str(body.selection)
      if (!selection.trim()) throw new HttpError(400, '请先选中要修改的文字')
      // 指示可以留空：留空时按「润色」处理（默认指令见 buildRevisePrompt）
      const instruction = str(body.instruction).trim()
      const builtRevise = buildRevisePrompt({
        chapterTitle: str(body.chapterTitle),
        selection,
        instruction,
        contextBefore: str(body.contextBefore),
        contextAfter: str(body.contextAfter),
      })
      const system = applyAiPrefs(builtRevise.system, project, getAppAiPrefs())
      const prompt = builtRevise.prompt
      const wantsStream = body.stream === true || String(req.headers?.accept || '').includes('text/event-stream')
      if (!wantsStream) {
        // 旧客户端：一次性 JSON 响应
        const text = await streamText(ctx, {
          provider: body.provider,
          model: body.model,
          system,
          prompt,
        })
        return { text: text.trim() }
      }
      const sse = openSse(req, res)
      sse.send({ type: 'start' })
      try {
        const text = await streamText(ctx, {
          provider: body.provider,
          model: body.model,
          system,
          prompt,
          signal: sse.signal,
          onDelta: delta => sse.send({ type: 'delta', text: delta }),
        })
        sse.send({ type: 'done', text: text.trim() })
      } catch (error) {
        if (sse.signal.aborted) sse.send({ type: 'aborted' })
        else sse.send({ type: 'error', message: error?.message || String(error) })
      }
      sse.close()
    },

  }
}
