    /* ───────────────────────── actions: AI generate / revise ───────────────────────── */

    function updatePreviewText() {
      const el = els.previewText
      if (!el || !S.preview) return
      el.textContent = S.preview.text || ''
      el.parentElement.scrollTop = el.parentElement.scrollHeight
      if (els.previewCount) els.previewCount.textContent = `${countWords(S.preview.text)} 字`
    }

    async function startGenerate(chapterId) {
      if (!S.project || !requireModel()) return null
      if (S.preview && S.preview.streaming) { toast('已有生成任务正在进行，请稍候或先停止', 'warn'); return null }
      const hit = findChapter(S.outline, chapterId)
      if (!hit) return null
      if (hit.node.draft && hit.node.draft.trim()) {
        const ok = await confirmDialog({ title: 'AI 生成本节初稿', message: `本章已有 ${countWords(hit.node.draft)} 字草稿。\n生成的内容会先显示在预览区，不会直接覆盖现有草稿；你需要点击「应用到本章草稿」才会替换。`, confirmText: '开始生成' })
        if (!ok) return null
      }
      S.preview = { kind: 'generate', chapterId, chapterTitle: hit.node.title, text: '', streaming: true, error: null, issues: [], wordCount: 0 }
      S.abort = new AbortController()
      render()
      try {
        const res = await fetch(BASE + `/projects/${S.project.id}/chapters/${chapterId}/generate`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ provider: S.model.provider, model: S.model.model }),
          signal: S.abort.signal,
          credentials: 'same-origin',
        })
        if (!res.ok || !res.body) {
          let msg = ''
          try { const j = await res.json(); msg = j.error || '' } catch { /* ignore */ }
          throw new Error(msg || `生成失败（HTTP ${res.status}）`)
        }
        const reader = res.body.getReader()
        const dec = new TextDecoder()
        let buf = ''
        let final = null
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          buf += dec.decode(value, { stream: true })
          let idx
          while ((idx = buf.indexOf('\n\n')) >= 0) {
            const frame = buf.slice(0, idx)
            buf = buf.slice(idx + 2)
            for (const line of frame.split('\n')) {
              if (!line.startsWith('data:')) continue
              let evt
              try { evt = JSON.parse(line.slice(5).trim()) } catch { continue }
              if (evt.type === 'delta') {
                if (!S.preview) return null
                S.preview.text += evt.text || ''
                updatePreviewText()
              } else if (evt.type === 'done') {
                final = evt
              } else if (evt.type === 'error') {
                throw new Error(evt.message || '模型生成失败')
              }
            }
          }
        }
        if (!S.preview) return null
        S.preview.streaming = false
        if (final) {
          S.preview.text = final.text ?? S.preview.text
          S.preview.issues = final.issues || []
          S.preview.wordCount = final.wordCount ?? countWords(S.preview.text)
        }
        render()
        return S.preview.text || ''
      } catch (e) {
        if (!S.preview) return null
        S.preview.streaming = false
        if (e && e.name === 'AbortError') {
          S.preview.aborted = true
          render()
          return S.preview.text || ''
        }
        S.preview.error = e?.message || String(e)
        render()
        return null
      } finally {
        S.abort = null
      }
    }

    function stopGeneration() {
      if (S.run) S.run.running = false
      if (S.abort) {
        try { S.abort.abort() } catch { /* ignore */ }
      }
    }

    async function reviseSelection() {
      if (!S.project || !requireModel()) return
      if (S.preview && S.preview.streaming) { toast('请等待当前生成完成', 'warn'); return }
      const sel = S.sel
      if (!sel || sel.chapterId !== S.selectedChapterId || !sel.text || !sel.text.trim()) {
        toast('请先在草稿中选中要修改的文字', 'warn')
        return
      }
      const instruction = await promptDialog({
        title: 'AI 修订选中文字',
        label: `修改要求（已选中 ${sel.text.length} 个字符）`,
        placeholder: '例如：改得更学术严谨、精简 30%、补一句过渡……',
        quick: ['改得更学术严谨', '精简，压缩约 30%', '补一句承上启下的过渡', '扩写，补充论证细节', '改为更通顺的书面表达'],
        confirmText: '开始修订',
      })
      if (instruction === null) return
      if (!instruction.trim()) { toast('请填写修改要求', 'warn'); return }
      const hit = findChapter(S.outline, sel.chapterId)
      if (!hit) return
      S.preview = {
        kind: 'revise', chapterId: sel.chapterId, chapterTitle: hit.node.title,
        streaming: true, error: null, text: '',
        selection: sel.text, start: sel.start, end: sel.end, draftAtRequest: sel.draft, instruction: instruction.trim(),
      }
      render()
      S.abort = new AbortController()
      try {
        const data = await api(`/projects/${S.project.id}/revise`, {
          method: 'POST',
          body: {
            provider: S.model.provider, model: S.model.model,
            selection: sel.text, instruction: instruction.trim(),
            chapterTitle: hit.node.title,
            contextBefore: sel.draft.slice(Math.max(0, sel.start - 400), sel.start),
            contextAfter: sel.draft.slice(sel.end, sel.end + 200),
          },
          signal: S.abort.signal,
        })
        if (!S.preview) return
        S.preview.text = data.text || ''
        S.preview.streaming = false
        render()
      } catch (e) {
        if (!S.preview) return
        S.preview.streaming = false
        if (e && e.name === 'AbortError') {
          S.preview.aborted = true
        } else {
          S.preview.error = e.message || String(e)
        }
        render()
      } finally {
        S.abort = null
      }
    }

    async function applyPreview() {
      const p = S.preview
      if (!p || p.streaming || !p.text) return
      const hit = findChapter(S.outline, p.chapterId)
      if (!hit) { toast('章节已不存在', 'err'); S.preview = null; render(); return }
      try {
        await flushSave()
      } catch { /* ignore */ }
      try {
        if (p.kind === 'generate') {
          const hadContent = String(hit.node.draft || '').trim().length > 0
          if (hadContent) {
            const r = await api(`/projects/${S.project.id}/versions`, { method: 'POST', body: { reason: 'before-generate' } })
            S.versions = r.versions || S.versions
          }
          hit.node.draft = p.text
          S.preview = null
          await saveOutlineNow()
          render()
          toast('已应用到本章草稿' + (hadContent ? '（原草稿已保存为历史版本）' : ''))
        } else if (p.kind === 'revise') {
          const r = await api(`/projects/${S.project.id}/versions`, { method: 'POST', body: { reason: 'before-revise' } })
          S.versions = r.versions || S.versions
          const cur = hit.node.draft || ''
          let next = null
          if (cur === p.draftAtRequest) {
            next = cur.slice(0, p.start) + p.text + cur.slice(p.end)
          } else {
            const i = cur.indexOf(p.selection)
            if (i >= 0) next = cur.slice(0, i) + p.text + cur.slice(i + p.selection.length)
          }
          if (next === null) { toast('原选段已变化，无法定位替换位置；请手动复制修订文本', 'err'); return }
          hit.node.draft = next
          S.preview = null
          await saveOutlineNow()
          render()
          toast('已应用修订（修订前状态已保存为历史版本）')
        }
      } catch (e) {
        toast('应用失败：' + e.message, 'err')
      }
    }

    async function runFullDraft() {
      if (!S.project || !requireModel()) return
      if (S.run && S.run.running) return
      const flat = flatten(S.outline)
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
        await api(`/projects/${S.project.id}/versions`, { method: 'POST', body: { reason: 'before-full-generate' } })
        S.versions = (await api(`/projects/${S.project.id}/versions`)).versions || S.versions
      } catch (e) { toast('创建版本快照失败：' + e.message, 'err'); return }
      S.run = { running: true, index: 0, total: todo.length, currentId: null, title: '' }
      let failed = false
      for (let i = 0; i < todo.length; i++) {
        if (!S.run || !S.run.running) break
        const target = todo[i].node
        if (!findChapter(S.outline, target.id)) continue
        S.run.index = i + 1
        S.run.currentId = target.id
        S.run.title = target.title
        S.selectedChapterId = target.id
        if (S.preview) S.preview = null
        render()
        const text = await startGenerate(target.id)
        if (!S.run || !S.run.running) break
        if (text && String(text).trim()) {
          const hit = findChapter(S.outline, target.id)
          if (hit && !String(hit.node.draft || '').trim()) {
            hit.node.draft = String(text).trim()
            S.preview = null
            await saveOutlineNow()
          }
        } else if (S.preview && S.preview.error) {
          failed = true
          break
        }
        render()
      }
      const stopped = S.run && !S.run.running && !failed
      S.run = null
      if (S.preview && !S.preview.error) S.preview = null
      render()
      if (failed) toast('生成出错，已停止：' + (S.preview?.error || '未知错误'), 'err')
      else toast(stopped ? '已停止生成' : '全文初稿已生成')
    }
