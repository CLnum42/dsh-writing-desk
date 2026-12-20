    /* ───────────────────────── P2 AI 辅助：批量建议归类 / 笔记要点 / 批注合并为阅读小结 ─────────────────────────
     * 原则与 P0 / P1 一致：AI 只产出候选或只读预览，任何写入都由作者确认；写入前保存版本快照，成功后 toast 可撤销。
     */

    let noteKeypointsBusy = null

    /** 给一条笔记提炼 3–5 条 AI 要点：只写 aiKeypoints，不覆盖正文，不改 updatedAt。 */
    async function generateNoteKeypoints(noteId) {
      if (!noteId || !S.data.project || noteKeypointsBusy) return false
      if (!requireModel()) return false
      noteKeypointsBusy = noteId
      try {
        if (typeof refreshRegion === 'function') refreshRegion('lib')
        const r = await api(`/projects/${S.data.project.id}/notes/${noteId}/keypoints`, {
          method: 'POST',
          body: { provider: S.ui.model && S.ui.model.provider, model: S.ui.model && S.ui.model.model },
        })
        const fresh = r && r.note
        if (fresh) {
          const idx = S.data.notes.findIndex(n => n.id === noteId)
          if (idx >= 0) S.data.notes[idx] = { ...S.data.notes[idx], ...fresh }
          S.cache.noteFull = S.cache.noteFull || {}
          if (S.cache.noteFull[noteId]) S.cache.noteFull[noteId] = { ...S.cache.noteFull[noteId], ...fresh }
        }
        if (typeof refreshRegion === 'function') { refreshRegion('lib'); refreshRegion('materials') }
        if (typeof boardPaintPool === 'function') boardPaintPool()
        toast('AI 要点已生成（只写要点，不改正文）')
        return true
      } catch (e) {
        toast('生成要点失败：' + (e && e.message ? e.message : String(e)), 'err')
        return false
      } finally {
        noteKeypointsBusy = null
        if (typeof refreshRegion === 'function') refreshRegion('lib')
      }
    }

    /* ═══════════ 未挂章节笔记批量「建议归类」 ═══════════ */

    let classifyModal = null       // { loading, fetching, busy, error, result, selected:Set('chapterId\nnoteId') }
    let classifyBodyEl = null
    let classifyConfirmBtn = null

    function classifyPairKey(chapterId, noteId) {
      return String(chapterId || '') + '\n' + String(noteId || '')
    }

    function classifySelectedPairs(st) {
      const pairs = []
      const groups = Array.isArray(st && st.result && st.result.suggestions) ? st.result.suggestions : []
      for (const g of groups) {
        for (const item of (g && g.notes) || []) {
          const key = classifyPairKey(g.chapterId, item.noteId)
          if (st.selected.has(key)) pairs.push({ chapterId: g.chapterId, noteId: item.noteId })
        }
      }
      return pairs
    }

    function runNoteClassifySuggest(opts = {}) {
      if (!S.data.project || !requireModel()) return
      if (!flattenOutline(S.data.outline || []).length) { toast('还没有大纲：先到大纲里建立章节，再让 AI 建议归类', 'warn'); return }
      classifyModal = { loading: true, fetching: false, busy: false, error: '', result: null, selected: new Set() }
      const body = h('div', { class: 'wd-audit wd-classify' })
      classifyConfirmBtn = h('button', {
        class: 'wd-btn wd-btn-primary', type: 'button', dataset: { classifyConfirm: '1' }, disabled: true,
        onClick: () => { applyClassifySuggestions() },
      }, ic('check', 13), h('span', { class: 'wd-classify-confirm-label' }, '确认挂接'))
      const overlay = showModal({
        title: 'AI 建议归类 · 未挂章节笔记',
        width: 800,
        content: body,
        footer: [
          h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal(true) }, '取消'),
          classifyConfirmBtn,
        ],
        onClose: () => { classifyModal = null; classifyBodyEl = null; classifyConfirmBtn = null },
      })
      classifyBodyEl = body
      paintClassifyModal()
      executeNoteClassifySuggest()
    }

    async function executeNoteClassifySuggest() {
      const st = classifyModal
      if (!st || st.fetching || st.busy || !S.data.project || !requireModel()) return
      st.fetching = true
      st.loading = true
      st.error = ''
      paintClassifyModal()
      try {
        const r = await api(`/projects/${S.data.project.id}/notes/classify-suggestions`, {
          method: 'POST',
          body: { provider: S.ui.model.provider, model: S.ui.model.model },
        })
        if (classifyModal !== st) return
        st.result = r || { suggestions: [] }
        st.selected = new Set()
        for (const g of (st.result.suggestions || [])) {
          for (const item of (g && g.notes) || []) st.selected.add(classifyPairKey(g.chapterId, item.noteId))
        }
        st.loading = false
        st.error = ''
      } catch (e) {
        if (classifyModal !== st) return
        st.loading = false
        st.error = (e && e.message) || String(e)
      } finally {
        if (classifyModal === st) {
          st.fetching = false
          paintClassifyModal()
        }
      }
    }

    function paintClassifyModal() {
      const st = classifyModal
      if (!st || !classifyBodyEl) return
      const nSel = st.selected ? st.selected.size : 0
      if (classifyConfirmBtn) {
        classifyConfirmBtn.disabled = !!(st.loading || st.fetching || st.busy || st.error || !st.result || !nSel)
        const lbl = classifyConfirmBtn.querySelector ? classifyConfirmBtn.querySelector('.wd-classify-confirm-label') : null
        if (lbl) lbl.textContent = st.busy ? '挂接中…' : `确认挂接 ${nSel} 条`
      }
      if (st.loading && !st.result) {
        classifyBodyEl.replaceChildren(
          h('div', { class: 'wd-audit-loading' }, ic('spark', 14), 'AI 正在阅读全书大纲与未挂章节的笔记，给出建议挂接…'),
          h('div', { class: 'wd-form-hint' }, '只读生成候选，不会自动挂接、不会改动正文。'),
        )
        return
      }
      if (st.error && !st.result) {
        classifyBodyEl.replaceChildren(
          h('div', { class: 'wd-audit-err' }, '生成建议失败：' + st.error),
          h('div', { class: 'wd-form-hint' }, '大纲、笔记和关联都没有被改动。可以重试，或关闭后手动挂接。'),
          h('div', { class: 'wd-classify-retry-row' }, h('button', {
            class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', dataset: { classifyRetry: '1' },
            onClick: () => { executeNoteClassifySuggest() },
          }, ic('refresh', 12), '重试')),
        )
        return
      }
      const r = st.result || {}
      const groups = Array.isArray(r.suggestions) ? r.suggestions : []
      const selectedPairs = classifySelectedPairs(st)
      const meta = h('div', { class: 'wd-audit-meta' },
        `未挂章节候选 ${r.unlinkedTotal != null ? r.unlinkedTotal : (r.considered || 0)} 条 · 本次考虑 ${r.considered || 0} 条 · 已匹配 ${r.matched || 0} 条 · 模型 ${aiModelLabel()}`,
      )
      const hint = h('div', { class: 'wd-form-hint' },
        '以下是 AI 给出的候选归类（只读生成候选，确认前不会写入），默认全部勾选。确认后只把所选笔记挂到对应章节，不改动正文、不解除已有挂接；写入前会自动保存版本快照，可撤销。',
      )
      const trunc = r.truncated ? h('div', { class: 'wd-ms-warn' }, `未挂笔记较多，本次只取前 ${r.considered || 0} 条送给模型；确认挂接后可再次生成，处理剩余笔记。`) : null
      const err = st.error ? h('div', { class: 'wd-audit-err' }, '挂接失败：' + st.error) : null
      if (!groups.length) {
        classifyBodyEl.replaceChildren(meta, hint, trunc, err, h('div', { class: 'wd-empty' }, '没有找到可以归类到现有章节的未挂笔记。'))
        return
      }
      const rows = groups.map(g => {
        const keys = (g.notes || []).map(x => classifyPairKey(g.chapterId, x.noteId))
        const picked = keys.filter(k => st.selected.has(k)).length
        const groupCb = h('input', {
          type: 'checkbox', checked: keys.length > 0 && picked === keys.length,
          title: '全选该章节下的建议', 'aria-label': `全选挂到「${g.chapterTitle || '未命名章节'}」的建议`,
          onClick: e => { if (e && e.stopPropagation) e.stopPropagation() },
          onChange: e => {
            const on = !!(e.target && e.target.checked)
            for (const k of keys) { if (on) st.selected.add(k); else st.selected.delete(k) }
            paintClassifyModal()
          },
        })
        groupCb.indeterminate = picked > 0 && picked < keys.length
        const items = (g.notes || []).map(item => {
          const key = classifyPairKey(g.chapterId, item.noteId)
          const checked = st.selected.has(key)
          const cb = h('input', {
            type: 'checkbox', checked,
            'aria-label': `把「${item.title || '未命名笔记'}」挂到「${g.chapterTitle || '未命名章节'}」`,
            onClick: e => { if (e && e.stopPropagation) e.stopPropagation() },
            onChange: e => {
              const on = !!(e.target && e.target.checked)
              if (on) st.selected.add(key); else st.selected.delete(key)
              paintClassifyModal()
            },
          })
          return h('div', { class: 'wd-classify-row' + (checked ? ' is-checked' : ''), dataset: { classifyNote: item.noteId, classifyChapter: g.chapterId } },
            cb,
            h('div', { class: 'wd-classify-row-body' },
              h('div', { class: 'wd-classify-title' }, item.title || '未命名笔记'),
              item.preview ? h('div', { class: 'wd-classify-preview' }, item.preview) : null,
              h('div', { class: 'wd-classify-reason' }, ic('spark', 11), ' ' + (item.reason || 'AI 认为该笔记与本章相关')),
            ),
          )
        })
        return h('div', { class: 'wd-classify-group', dataset: { classifyGroup: g.chapterId } },
          h('div', { class: 'wd-classify-group-head' },
            groupCb,
            h('span', { class: 'wd-classify-chapter' }, g.chapterTitle || '未命名章节'),
            g.path && g.path !== g.chapterTitle ? h('span', { class: 'wd-classify-path' }, g.path) : null,
            h('span', { class: 'wd-mat-count' }, `${picked}/${keys.length}`),
          ),
          h('div', { class: 'wd-classify-group-items' }, items),
        )
      })
      classifyBodyEl.replaceChildren(meta, hint, trunc, err, h('div', { class: 'wd-classify-list' }, rows))
    }

    /** 应用所选归类建议：before-links 快照 → 只追加关联（note_ref / noteIds），不改正文。 */
    async function applyClassifySuggestions() {
      const st = classifyModal
      if (!st || st.busy || st.loading || st.fetching || st.error || !st.result || !S.data.project) return false
      const pairs = classifySelectedPairs(st)
      if (!pairs.length) { toast('请先勾选要挂接的建议', 'warn'); return false }
      st.busy = true
      st.error = ''
      paintClassifyModal()
      try {
        const targets = []
        let skipped = 0
        for (const pair of pairs) {
          const hit = findChapter(S.data.outline || [], pair.chapterId)
          if (!hit) { skipped++; continue }
          const cur = Array.isArray(hit.node.noteIds) ? hit.node.noteIds : []
          if (cur.includes(pair.noteId)) { skipped++; continue }
          targets.push(pair)
        }
        if (!targets.length) {
          st.busy = false
          st.error = '所选的笔记已经挂在对应章节，无需重复挂接'
          paintClassifyModal()
          toast('所选笔记已经挂过对应章节了，无需重复挂接', 'warn')
          return false
        }
        try { await flushSave() } catch { /* ignore */ }
        const snap = await api(`/projects/${S.data.project.id}/versions`, { method: 'POST', body: { reason: 'before-links' } })
        S.data.versions = snap.versions || S.data.versions
        const snapshotId = (snap.version && snap.version.id) || null
        let added = 0
        for (const pair of targets) {
          const hit = findChapter(S.data.outline || [], pair.chapterId)
          if (!hit) { skipped++; continue }
          let ok = false
          try {
            if (typeof boardPlanAppendNoteRef === 'function') ok = !!boardPlanAppendNoteRef(pair.chapterId, pair.noteId, 'board')
          } catch { ok = false }
          if (!ok) {
            // 无规划编辑器 / 测试环境兜底：直接给 planDoc 追加 note_ref，并同步 node.noteIds
            let doc = boardPlanEnsureDoc(hit.node)
            const refIds = boardPlanRefIdsFromDoc(doc)
            if (!refIds.includes(pair.noteId)) {
              const last = doc.content[doc.content.length - 1]
              const refNode = { type: 'note_ref', attrs: boardPlanNoteAttrs(pair.noteId) }
              if (last && last.type === 'paragraph') {
                const content = Array.isArray(last.content) ? last.content.slice() : []
                if (content.length) content.push({ type: 'hard_break' })
                content.push(refNode)
                doc = normalizeRichDoc({ ...doc, content: [...doc.content.slice(0, -1), { ...last, content }] })
              } else doc = normalizeRichDoc({ ...doc, content: [...(doc.content || []), { type: 'paragraph', content: [refNode] }] })
              boardPlanCommitDoc(pair.chapterId, doc)
            }
          }
          added++
        }
        if (!added) {
          st.busy = false
          st.error = '没有可挂接的笔记（章节可能已被删除）'
          paintClassifyModal()
          toast('没有可挂接的笔记', 'warn')
          return false
        }
        await saveOutlineNow()
        if (typeof boardPlanPaintChrome === 'function') boardPlanPaintChrome()
        if (S.ui.mode === 'library' && S.ui.noteView === 'board') {
          if (typeof boardRefresh === 'function') boardRefresh()
        } else if (typeof refreshChapterView === 'function') {
          refreshChapterView()
        }
        if (classifyModal === st) closeModal(true)
        const opts = snapshotId
          ? { duration: 9000, action: { label: '撤销', onClick: () => { undoAiApply(snapshotId, null) } } }
          : {}
        toast(`已挂接 ${added} 条笔记（未改动正文）${skipped ? `，跳过 ${skipped} 条已有挂接` : ''}`, 'ok', opts)
        return { added, skipped, snapshotId }
      } catch (e) {
        if (classifyModal === st) {
          st.busy = false
          st.error = (e && e.message) || String(e)
          paintClassifyModal()
        }
        toast('挂接失败：' + ((e && e.message) || String(e)), 'err')
        return false
      }
    }

    /* ═══════════ 批注多选：合并为阅读小结（只读预览 → 确认后新建笔记，不改原批注） ═══════════ */

    let readingSummaryModal = null   // { annotationIds, loading, fetching, busy, error, result, title, content }
    let readingBodyEl = null
    let readingCancelBtn = null
    let readingRegenBtn = null
    let readingConfirmBtn = null

    function selectedAnnotationIds() {
      const ids = []
      for (const id of (S.transient.annoSel || [])) {
        const n = (S.data.notes || []).find(x => x && x.id === id)
        if (n && typeof isAnnotationNote === 'function' && isAnnotationNote(n)) ids.push(id)
      }
      return ids
    }

    function runAnnoReadingSummary() {
      if (!S.data.project) return
      const ids = selectedAnnotationIds()
      if (ids.length < 2) { toast('请先至少选择 2 条批注，再合并为阅读小结', 'warn'); return }
      if (ids.length > 20) { toast('一次最多合并 20 条批注，请减少选择后再试', 'warn'); return }
      if (!requireModel()) return
      readingSummaryModal = {
        annotationIds: ids, loading: true, fetching: false, busy: false,
        error: '', result: null, title: '', content: '',
      }
      const body = h('div', { class: 'wd-audit wd-reading' })
      readingCancelBtn = h('button', { class: 'wd-btn', type: 'button', dataset: { readingCancel: '1' }, onClick: () => closeModal(true) }, '取消')
      readingRegenBtn = h('button', {
        class: 'wd-btn', type: 'button', dataset: { readingRegen: '1' }, disabled: true,
        onClick: () => { executeReadingSummary() },
      }, ic('refresh', 13), h('span', { class: 'wd-reading-regen-label' }, '重新生成'))
      readingConfirmBtn = h('button', {
        class: 'wd-btn wd-btn-primary', type: 'button', dataset: { readingConfirm: '1' }, disabled: true,
        onClick: () => { confirmReadingSummary() },
      }, ic('check', 13), h('span', { class: 'wd-reading-confirm-label' }, '确认创建笔记'))
      showModal({
        title: '合并为阅读小结 · 预览',
        width: 780,
        content: body,
        footer: [readingCancelBtn, readingRegenBtn, readingConfirmBtn],
        onClose: () => { readingSummaryModal = null; readingBodyEl = null; readingCancelBtn = null; readingRegenBtn = null; readingConfirmBtn = null },
      })
      readingBodyEl = body
      paintReadingSummaryModal()
      executeReadingSummary()
    }

    async function executeReadingSummary() {
      const st = readingSummaryModal
      if (!st || st.fetching || st.busy || !S.data.project || !requireModel()) return
      st.fetching = true
      st.loading = true
      st.error = ''
      paintReadingSummaryModal()
      try {
        const r = await api(`/projects/${S.data.project.id}/notes/reading-summary`, {
          method: 'POST',
          body: { provider: S.ui.model.provider, model: S.ui.model.model, annotationIds: st.annotationIds.slice() },
        })
        if (readingSummaryModal !== st) return
        st.result = r || {}
        st.title = String((r && r.title) || '阅读小结')
        st.content = String((r && r.content) || '')
        st.loading = false
        st.error = ''
      } catch (e) {
        if (readingSummaryModal !== st) return
        st.loading = false
        st.error = (e && e.message) || String(e)
      } finally {
        if (readingSummaryModal === st) {
          st.fetching = false
          paintReadingSummaryModal()
        }
      }
    }

    function updateReadingSummaryFooter() {
      const st = readingSummaryModal
      if (!st) return
      const busy = !!(st.busy || st.loading || st.fetching)
      if (readingCancelBtn) readingCancelBtn.disabled = !!st.busy
      if (readingRegenBtn) {
        readingRegenBtn.disabled = busy
        const lbl = readingRegenBtn.querySelector ? readingRegenBtn.querySelector('.wd-reading-regen-label') : null
        if (lbl) lbl.textContent = st.fetching && st.result ? '生成中…' : '重新生成'
      }
      if (readingConfirmBtn) {
        const ok = !busy && !!st.result && !!String(st.title || '').trim() && !!String(st.content || '').trim()
        readingConfirmBtn.disabled = !ok
        const lbl = readingConfirmBtn.querySelector ? readingConfirmBtn.querySelector('.wd-reading-confirm-label') : null
        if (lbl) lbl.textContent = st.busy ? '创建中…' : '确认创建笔记'
      }
    }

    function paintReadingSummaryModal() {
      const st = readingSummaryModal
      if (!st || !readingBodyEl) return
      updateReadingSummaryFooter()
      if (st.loading && !st.result) {
        readingBodyEl.replaceChildren(
          h('div', { class: 'wd-audit-loading' }, ic('spark', 14), `AI 正在阅读选中的 ${st.annotationIds.length} 条批注，合并为阅读小结…`),
          h('div', { class: 'wd-form-hint' }, '仅生成预览，不会修改或删除任何批注；确认后才会新建一条笔记。'),
        )
        return
      }
      if (st.error && !st.result) {
        readingBodyEl.replaceChildren(
          h('div', { class: 'wd-audit-err' }, '生成阅读小结失败：' + st.error),
          h('div', { class: 'wd-form-hint' }, '原批注和笔记均未改动。可以点「重新生成」再试一次。'),
        )
        return
      }
      const r = st.result || {}
      const meta = h('div', { class: 'wd-audit-meta' },
        `基于 ${r.count || st.annotationIds.length} 条批注 · 模型 ${aiModelLabel()}${st.fetching ? ' · 重新生成中…' : ''}`,
      )
      const hint = h('div', { class: 'wd-form-hint wd-reading-hint' },
        '仅生成预览，不会修改或删除任何批注；确认后新建一条独立笔记（不会替换批注）。创建前可以先修改标题与正文。',
      )
      const err = st.error ? h('div', { class: 'wd-audit-err' }, '重新生成失败（保留上次结果）：' + st.error) : null
      const titleIn = h('input', {
        class: 'wd-input wd-reading-title', type: 'text', value: st.title || '',
        placeholder: '阅读小结标题', 'aria-label': '阅读小结标题', dataset: { readingTitle: '1' },
        onInput: e => { if (readingSummaryModal) { readingSummaryModal.title = String((e.target && e.target.value) || ''); updateReadingSummaryFooter() } },
      })
      const contentIn = h('textarea', {
        class: 'wd-input wd-form-textarea wd-reading-textarea', rows: 12,
        placeholder: '阅读小结正文', 'aria-label': '阅读小结正文', dataset: { readingContent: '1' },
        onInput: e => { if (readingSummaryModal) { readingSummaryModal.content = String((e.target && e.target.value) || ''); updateReadingSummaryFooter() } },
      })
      contentIn.value = st.content || ''
      readingBodyEl.replaceChildren(
        meta, hint, err,
        h('label', { class: 'wd-form-label', for: 'wd-reading-title-input' }, '笔记标题'),
        titleIn,
        h('label', { class: 'wd-form-label', for: 'wd-reading-content-input' }, '阅读小结正文（可修改）'),
        contentIn,
      )
      updateReadingSummaryFooter()
    }

    async function confirmReadingSummary() {
      const st = readingSummaryModal
      if (!st || st.busy || st.loading || st.fetching || !st.result || !S.data.project) return null
      const titleEl = readingBodyEl && readingBodyEl.querySelector ? readingBodyEl.querySelector('[data-reading-title]') : null
      const contentEl = readingBodyEl && readingBodyEl.querySelector ? readingBodyEl.querySelector('[data-reading-content]') : null
      if (titleEl) st.title = String(titleEl.value || '')
      if (contentEl) st.content = String(contentEl.value || '')
      const title = String(st.title || '').trim()
      const content = String(st.content || '').trim()
      if (!title || !content) {
        toast('标题和正文都不能为空，请填写后再创建笔记', 'warn')
        updateReadingSummaryFooter()
        return null
      }
      st.busy = true
      st.error = ''
      paintReadingSummaryModal()
      try {
        const r = await api(`/projects/${S.data.project.id}/notes`, { method: 'POST', body: { title, content } })
        const note = r && r.note
        if (!note || !note.id) throw new Error('服务端没有返回新建的笔记')
        S.data.notes.unshift(note)
        S.cache.noteFull = S.cache.noteFull || {}
        S.cache.noteFull[note.id] = note
        if (S.transient.annoSel && S.transient.annoSel.clear) S.transient.annoSel.clear()
        S.transient.annoSelectMode = false
        if (readingSummaryModal === st) closeModal(true)
        S.ui.libTab = 'notes'
        S.ui.noteView = 'list'
        S.ui.noteFilter = ''
        if (typeof resetNoteSearch === 'function') resetNoteSearch()
        if (typeof openLibDetail === 'function') { try { await openLibDetail('note', note.id) } catch { /* ignore */ } }
        if (typeof refreshRegion === 'function') refreshRegion('lib')
        toast('已创建阅读小结笔记（原批注未改动）', 'ok')
        return note
      } catch (e) {
        if (readingSummaryModal === st) {
          st.busy = false
          st.error = (e && e.message) || String(e)
          paintReadingSummaryModal()
        }
        toast('创建阅读小结笔记失败：' + ((e && e.message) || String(e)), 'err')
        return null
      }
    }
