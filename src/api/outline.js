import { normalizeOutline, findChapter, countWords, totalWords, totalTarget, parseMarkdownHeadings } from '../outline.js'
import { HttpError } from '../http.js'
import { str } from '../util.js'
import { streamText } from '../llm.js'
import { buildChapterPrompt, buildRevisePrompt, buildOutlinePrompt, parseOutlineSuggestion } from '../prompts.js'
import { collectIssues } from '../citations.js'

/** Write one SSE frame; silently skips when the client already went away (stop / tab close). */
function sseSend(res, obj) {
  if (res.writableEnded || res.destroyed) return
  res.write(`data: ${JSON.stringify(obj)}\n\n`)
}

export function createOutlineHandlers(shared) {
  const { ctx, store, mustProject } = shared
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
        const project = mustProject(id)
        const currentRevision = typeof project.outlineRevision === 'number' ? project.outlineRevision : 0
        if (typeof body.baseRevision === 'number' && body.baseRevision !== currentRevision) {
          const err = new HttpError(409, '大纲已在其他地方被修改（可能来自另一个窗口或恢复操作），请刷新项目后再编辑')
          err.code = 'OUTLINE_CONFLICT'
          err.currentRevision = currentRevision
          throw err
        }
        const chapters = normalizeOutline(body.chapters)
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

    async importOutline(id, body) {
      return store.withProject(id, async () => {
        const project = mustProject(id)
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

    async suggestOutline(id, body) {
      const project = mustProject(id)
      const notes = store.getNotes(id)
      const wanted = Array.isArray(body.noteIds) && body.noteIds.length ? new Set(body.noteIds) : null
      const chosen = wanted ? notes.filter(n => wanted.has(n.id)) : notes
      const { system, prompt } = buildOutlinePrompt({
        projectName: project.name,
        instruction: str(body.instruction || body.prompt),
        notes: chosen,
      })
      const text = await streamText(ctx, {
        provider: body.provider,
        model: body.model,
        system,
        prompt,
      })
      const raw = parseOutlineSuggestion(text)
      const chapters = normalizeOutline(
        raw.map(c => ({
          title: str(c.title || c.name).trim() || '未命名章节',
          requirement: str(c.requirement || c.description || c.summary),
          targetWords: Number(c.targetWords ?? c.words ?? 0) || 0,
          children: Array.isArray(c.children) ? c.children : [],
        })),
      )
      return { chapters, rawText: text }
    },

    /* ── AI generation (SSE) ── */
    async generateChapter(req, res, id, cid, body) {
      const project = mustProject(id)
      const chapters = store.getOutline(id)
      const found = findChapter(chapters, cid)
      if (!found) throw new HttpError(404, '章节不存在')
      const refs = store.getRefs(id)
      const notes = store.getNotes(id)
      const wantedFileIds = new Set(Array.isArray(found.node.fileIds) ? found.node.fileIds : [])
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
      const mode = body.mode === 'continue' ? 'continue' : 'draft'
      const { system, prompt } = buildChapterPrompt({
        project,
        chapters,
        chapterId: cid,
        notes,
        files,
        allowedRefs,
        instruction: str(body.instruction),
        mode,
      })

      const ac = new AbortController()
      res.on('close', () => {
        if (!res.writableEnded) ac.abort()
      })
      res.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache, no-transform',
        connection: 'keep-alive',
        'x-accel-buffering': 'no',
      })
      const send = obj => sseSend(res, obj)
      send({ type: 'start', chapterId: cid, model: body.model || '', mode })
      try {
        const text = await streamText(ctx, {
          provider: body.provider,
          model: body.model,
          system,
          prompt,
          signal: ac.signal,
          onDelta: delta => send({ type: 'delta', text: delta }),
        })
        const issues = collectIssues([{ ...found.node, draft: text, children: [] }], refs)
        send({ type: 'done', text, wordCount: countWords(text), issues })
      } catch (error) {
        send({ type: 'error', message: error?.message || String(error) })
      }
      if (!res.writableEnded) res.end()
    },

    async revise(req, res, id, body) {
      mustProject(id)
      const selection = str(body.selection)
      if (!selection.trim()) throw new HttpError(400, '请先选中要修改的文字')
      // 指示可以留空：留空时按「润色」处理（默认指令见 buildRevisePrompt）
      const instruction = str(body.instruction).trim()
      const { system, prompt } = buildRevisePrompt({
        chapterTitle: str(body.chapterTitle),
        selection,
        instruction,
        contextBefore: str(body.contextBefore),
        contextAfter: str(body.contextAfter),
      })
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
      const ac = new AbortController()
      res.on('close', () => {
        if (!res.writableEnded) ac.abort()
      })
      res.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache, no-transform',
        connection: 'keep-alive',
        'x-accel-buffering': 'no',
      })
      sseSend(res, { type: 'start' })
      try {
        const text = await streamText(ctx, {
          provider: body.provider,
          model: body.model,
          system,
          prompt,
          signal: ac.signal,
          onDelta: delta => sseSend(res, { type: 'delta', text: delta }),
        })
        sseSend(res, { type: 'done', text: text.trim() })
      } catch (error) {
        if (ac.signal.aborted) sseSend(res, { type: 'aborted' })
        else sseSend(res, { type: 'error', message: error?.message || String(error) })
      }
      if (!res.writableEnded && !res.destroyed) res.end()
    },

  }
}
