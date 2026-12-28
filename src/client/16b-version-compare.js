    function openVersionCompare(baseId, otherId = 'current') {
      if (!S.data.project) return
      const versionsNow = () => (Array.isArray(S.data.versions) ? S.data.versions : [])
      let baseMeta = versionsNow().find(v => v && v.id === baseId)
      if (!baseMeta) { toast('基准版本不存在', 'err'); return }
      if (otherId !== 'current' && !versionsNow().some(v => v && v.id === otherId)) otherId = 'current'
      if (otherId === baseId) otherId = 'current'

      const state = {
        baseId,
        otherId,
        base: null,
        other: null,
        loading: true,
        error: '',
        mode: 'word',
        view: 'split',
        activeId: null,
        token: 0,
        busy: false,
      }
      const shell = h('div', { class: 'wd-vcmp' })

      const metaOf = id => versionsNow().find(v => v && v.id === id) || null

      const currentOutline = () => (Array.isArray(S.data.outline) ? S.data.outline : [])
      const currentChapter = id => {
        const hit = findChapter(currentOutline(), id)
        return hit && hit.node ? hit.node : null
      }

      const reloadCurrentFromServer = async () => {
        const pid = S.data.project && S.data.project.id
        if (!pid) return
        try {
          const [outline, versions] = await Promise.all([
            api(`/projects/${pid}/outline`),
            api(`/projects/${pid}/versions`),
          ])
          setOutlineData((outline && outline.chapters) || [])
          S.data.versions = (versions && versions.versions) || versionsNow()
          if (typeof outline.revision === 'number') S.data.outlineRevision = outline.revision
          clearWordCountCache()
          markOutlineSynced()
          setSaveState('saved')
          S.transient.preview = null
          const flat = flatten(S.data.outline)
          if (!S.ui.selectedChapterId || !findChapter(S.data.outline, S.ui.selectedChapterId)) {
            S.ui.selectedChapterId = flat.length ? flat[0].node.id : null
          }
          render()
          vcmpDraw()
        } catch (e) {
          toast('重新载入当前内容失败：' + (e.message || e), 'err')
        }
      }

      const applyRestoreResult = async (r, label) => {
        if (!r || r.unchanged) {
          toast('当前内容已经与该版本一致，无需恢复')
          return
        }
        setOutlineData(r.chapters || S.data.outline)
        if (r.versions) S.data.versions = r.versions
        if (typeof r.revision === 'number') S.data.outlineRevision = r.revision
        clearWordCountCache()
        markOutlineSynced()
        setSaveState('saved')
        S.transient.preview = null
        const flat = flatten(S.data.outline)
        if (!S.ui.selectedChapterId || !findChapter(S.data.outline, S.ui.selectedChapterId)) {
          S.ui.selectedChapterId = flat.length ? flat[0].node.id : null
        }
        render()
        vcmpDraw()
        const isPara = r.scope === 'paragraph'
        const title = label || '该章'
        const msg = isPara
          ? (r.action === 'insert' ? '已补回这一段 · 整书可撤销' : '已恢复这一段 · 整书可撤销')
          : `已恢复「${title}」这一章 · 整书可撤销`
        toast(msg, '', r.beforeVersionId ? {
          duration: 10000,
          action: { label: '撤销', onClick: () => vcmpUndoPartial(r.beforeVersionId, r.revision) },
        } : undefined)
      }

      async function vcmpUndoPartial(beforeVersionId, expectedRevision) {
        try {
          if (!(await flushSave())) { toast('当前修改尚未保存成功，已取消撤销', 'err'); return }
          const body = typeof expectedRevision === 'number' ? { expectedRevision } : {}
          const r = await api(`/projects/${S.data.project.id}/versions/${encodeURIComponent(beforeVersionId)}/restore`, { method: 'POST', body })
          setOutlineData(r.chapters || S.data.outline)
          clearWordCountCache()
          markOutlineSynced()
          if (typeof r.revision === 'number') S.data.outlineRevision = r.revision
          S.data.versions = r.versions || S.data.versions
          S.transient.versionPicks = []
          setSaveState('saved')
          S.transient.preview = null
          closeAllModals()
          render()
          toast('已撤销局部恢复')
        } catch (e) {
          const conflict = e && e.code === 'VERSION_RESTORE_CONFLICT'
          toast((conflict ? '撤销已取消：' : '撤销失败：') + (e.message || e), conflict ? 'warn' : 'err')
        }
      }

      const restorePart = async ({ chapterId, scope, paragraphIndex, fromVersionId, sourceLabel, chapterTitle }) => {
        if (state.busy) return
        const curNode = currentChapter(chapterId)
        if (!curNode) {
          toast('当前大纲中已没有这个章节，无法局部恢复', 'err')
          return
        }
        const isPara = scope === 'paragraph'
        // 确认框弹出前就同步上锁：双击按钮不会叠出两个确认框、发出两次恢复
        state.busy = true
        let ok = false
        try {
          ok = await confirmDialog({
            title: isPara ? '恢复这一段？' : '恢复这一章？',
            message: isPara
              ? `将用「${sourceLabel}」中的这一段替换当前对应段落，其余段落与章节保持不动。\n恢复前会自动保存一份「恢复前自动备份」快照，之后可在历史记录里整书回滚。`
              : `将用「${sourceLabel}」中的「${chapterTitle}」替换当前这一章（含标题、正文、写作要求与注释；子章节保持当前不变）。\n恢复前会自动保存一份「恢复前自动备份」快照，之后可在历史记录里整书回滚。`,
            confirmText: isPara ? '恢复这段' : '恢复这一章',
            cancelText: '取消',
          })
        } finally {
          if (!ok) state.busy = false   // 取消 / 确认框异常关闭：立刻解锁
        }
        if (!ok) return
        try {
          if (!(await flushSave())) { toast('当前大纲尚未保存成功，已取消恢复', 'err'); return }
          const latest = currentChapter(chapterId)
          if (!latest) { toast('当前大纲中已没有这个章节，无法局部恢复', 'err'); return }
          const body = {
            chapterId,
            scope,
            fromVersionId,
            expectedDraftHash: draftFingerprint(latest.draft || ''),
          }
          if (isPara) body.paragraphIndex = paragraphIndex
          const r = await api(`/projects/${S.data.project.id}/versions/${encodeURIComponent(state.baseId)}/restore-part`, { method: 'POST', body })
          await applyRestoreResult(r, chapterTitle)
        } catch (e) {
          const conflict = e && (e.code === 'VERSION_RESTORE_CONFLICT' || e.code === 'VERSION_RESTORE_CHAPTER_MISSING' || e.status === 409)
          if (conflict) {
            toast((e.message || '当前章节已被改动') + '；已重新载入最新内容，请确认后再恢复', 'warn')
            await reloadCurrentFromServer()
          } else {
            toast('恢复失败：' + (e.message || e), 'err')
          }
        } finally {
          state.busy = false
        }
      }

      const restoreWholeBase = async () => {
        if (state.busy) return
        const bm = metaOf(state.baseId)
        if (!bm) return
        state.busy = true
        let ok = false
        try {
          ok = await confirmDialog({
            title: '恢复历史版本',
            message: `确定将大纲与草稿恢复到「${bm.label}」（${fmtTime(bm.createdAt)}）吗？\n当前状态会先自动备份（若与最新提交相同则复用已有记录），恢复后的内容会记为一次新的提交，不会删除任何历史版本。`,
            confirmText: '恢复此版本',
          })
        } finally {
          if (!ok) state.busy = false
        }
        if (!ok) return
        try {
          if (!(await flushSave())) { toast('当前大纲尚未保存成功，已取消恢复版本', 'err'); return }
          const expectedRevision = typeof S.data.outlineRevision === 'number' ? S.data.outlineRevision : null
          const r = await api(`/projects/${S.data.project.id}/versions/${encodeURIComponent(bm.id)}/restore`, { method: 'POST', body: expectedRevision !== null ? { expectedRevision } : {} })
          setOutlineData(r.chapters)
          clearWordCountCache()
          markOutlineSynced()
          if (typeof r.revision === 'number') S.data.outlineRevision = r.revision
          S.data.versions = r.versions || S.data.versions
          S.transient.versionPicks = []
          setSaveState('saved')
          S.transient.preview = null
          const flat = flatten(S.data.outline)
          if (!S.ui.selectedChapterId || !findChapter(S.data.outline, S.ui.selectedChapterId)) {
            S.ui.selectedChapterId = flat.length ? flat[0].node.id : null
          }
          closeAllModals()
          render()
          if (r.restoredUnchanged) toast('当前内容已与该版本一致，无需恢复')
          else toast('已恢复到该版本，并记录为一次新的提交')
        } catch (e) {
          const conflict = e && e.code === 'VERSION_RESTORE_CONFLICT'
          toast((conflict ? '恢复已取消：' : '恢复失败：') + (e.message || e), conflict ? 'warn' : 'err')
        } finally {
          state.busy = false
        }
      }

      const startLoad = () => {
        const token = ++state.token
        state.loading = true
        state.error = ''
        state.base = null
        state.other = null
        vcmpDraw()
        const pid = S.data.project.id
        Promise.all([
          api(`/projects/${pid}/versions/${encodeURIComponent(state.baseId)}`),
          state.otherId === 'current' ? Promise.resolve(null) : api(`/projects/${pid}/versions/${encodeURIComponent(state.otherId)}`),
        ]).then(([b, o]) => {
          if (token !== state.token) return
          state.base = b && b.version ? b.version : b
          state.other = o ? (o.version ? o.version : o) : null
          state.loading = false
          vcmpDraw()
        }).catch(e => {
          if (token !== state.token) return
          state.loading = false
          state.error = e.message || String(e)
          vcmpDraw()
        })
      }

      const scrollToChapter = id => {
        state.activeId = id
        const root = shell
        const items = root.querySelectorAll ? root.querySelectorAll('.wd-vcmp-navitem') : []
        for (const el of items) {
          const on = el.getAttribute('data-chapter-id') === id
          el.classList.toggle('active', on)
        }
        const main = root.querySelector ? root.querySelector('.wd-vcmp-main') : null
        const cards = root.querySelectorAll ? root.querySelectorAll('.wd-vcmp-ch') : []
        let target = null
        for (const el of cards) if (el.getAttribute('data-chapter-id') === id) { target = el; break }
        if (main && target && typeof main.scrollTo === 'function') {
          try { main.scrollTo({ top: Math.max(0, (target.offsetTop || 0) - 8), behavior: 'smooth' }) } catch { /* ignore */ }
        } else if (target && typeof target.scrollIntoView === 'function') {
          try { target.scrollIntoView({ block: 'start', behavior: 'smooth' }) } catch { /* ignore */ }
        }
      }

      function vcmpDraw() {
        if (!shell) return
        const all = versionsNow()
        const baseEntry = metaOf(state.baseId) || baseMeta
        const otherEntry = state.otherId === 'current' ? null : metaOf(state.otherId)
        const isSide = state.view === 'side'
        shell.className = 'wd-vcmp' + (isSide ? ' is-side' : '') + (state.mode === 'line' ? ' is-line' : '')

        const baseSel = h('select', { class: 'wd-select wd-vcmp-sel', 'data-vcmp-base': '1', 'aria-label': '基准版本' },
          all.map(v => h('option', { value: v.id }, vcmpVersionOption(v))))
        try { baseSel.value = state.baseId } catch { /* ignore */ }
        baseSel.addEventListener('change', () => {
          state.baseId = baseSel.value
          if (state.otherId !== 'current' && state.otherId === state.baseId) state.otherId = 'current'
          state.activeId = null
          startLoad()
        })
        const otherSel = h('select', { class: 'wd-select wd-vcmp-sel', 'data-vcmp-other': '1', 'aria-label': '对比对象' },
          h('option', { value: 'current' }, '当前内容'),
          all.filter(v => v.id !== state.baseId).map(v => h('option', { value: v.id }, vcmpVersionOption(v))))
        try { otherSel.value = state.otherId } catch { /* ignore */ }
        otherSel.addEventListener('change', () => {
          const id = otherSel.value
          if (id !== 'current' && id === state.baseId) { otherSel.value = state.otherId; return }
          state.otherId = id
          state.activeId = null
          startLoad()
        })

        const seg = (label, active, fn) => h('button', {
          type: 'button', class: 'wd-seg-btn' + (active ? ' on' : ''),
          onClick: fn,
        }, label)
        const bar = h('div', { class: 'wd-vcmp-bar' },
          h('div', { class: 'wd-vcmp-pick' },
            h('span', { class: 'wd-vcmp-picklabel' }, '基准'),
            baseSel,
            h('span', { class: 'wd-vcmp-arrow' }, '⟷'),
            h('span', { class: 'wd-vcmp-picklabel' }, '对比'),
            otherSel,
          ),
          h('div', { class: 'wd-vcmp-tools' },
            h('div', { class: 'wd-seg wd-vcmp-seg', role: 'group', 'aria-label': '差异粒度' },
              seg('词级', state.mode === 'word', () => { state.mode = 'word'; vcmpDraw() }),
              seg('行级', state.mode === 'line', () => { state.mode = 'line'; vcmpDraw() }),
            ),
            h('div', { class: 'wd-seg wd-vcmp-seg', role: 'group', 'aria-label': '视图' },
              seg('并排', state.view === 'side', () => { state.view = 'side'; vcmpDraw() }),
              seg('统一', state.view === 'split', () => { state.view = 'split'; vcmpDraw() }),
            ),
          ),
        )

        const notes = []
        if (baseEntry && baseEntry.note) notes.push(h('div', { class: 'wd-vcmp-note' }, h('b', null, '基准备注：'), baseEntry.note))
        if (otherEntry && otherEntry.note) notes.push(h('div', { class: 'wd-vcmp-note' }, h('b', null, '对比备注：'), otherEntry.note))

        const wrap = h('div', { class: 'wd-vcmp-wrap' }, bar)
        if (notes.length) wrap.appendChild(h('div', { class: 'wd-vcmp-notes' }, notes))

        if (state.loading) {
          wrap.appendChild(h('div', { class: 'wd-vcmp-state' }, '正在载入版本快照…'))
          shell.replaceChildren(wrap)
          return
        }
        if (state.error) {
          wrap.appendChild(h('div', { class: 'wd-vcmp-state err' }, '载入失败：' + state.error))
          shell.replaceChildren(wrap)
          return
        }
        if (!state.base) {
          wrap.appendChild(h('div', { class: 'wd-vcmp-state err' }, '版本不存在或已被清理'))
          shell.replaceChildren(wrap)
          return
        }

        const baseChs = vcmpChaptersMap(state.base.chapters || [])
        const otherChs = state.otherId === 'current'
          ? vcmpChaptersMap(currentOutline())
          : vcmpChaptersMap((state.other && state.other.chapters) || [])
        const curChs = vcmpChaptersMap(currentOutline())
        const order = []
        const seen = new Set()
        for (const item of flatten(state.base.chapters || [])) {
          const id = item && item.node && item.node.id
          if (id && !seen.has(id)) { seen.add(id); order.push(id) }
        }
        for (const item of flatten(state.otherId === 'current' ? currentOutline() : ((state.other && state.other.chapters) || []))) {
          const id = item && item.node && item.node.id
          if (id && !seen.has(id)) { seen.add(id); order.push(id) }
        }

        const changed = []
        for (const id of order) {
          const oldNode = baseChs.get(id) || null
          const newNode = otherChs.get(id) || null
          if (!vcmpNodeChanged(oldNode, newNode)) continue
          const oldDraft = oldNode ? String(oldNode.draft || '') : ''
          const newDraft = newNode ? String(newNode.draft || '') : ''
          const wordRows = vcmpTextsEqual(oldDraft, newDraft) ? [] : vdiffAlignRows(oldDraft, newDraft, { unit: 'paragraph', inline: true })
          const stats = vcmpCountRows(wordRows)
          changed.push({
            id,
            oldNode,
            newNode,
            curNode: curChs.get(id) || null,
            title: (newNode || oldNode).title || '未命名章节',
            kind: !oldNode ? 'add' : (!newNode ? 'del' : 'change'),
            meta: vcmpNodeMetaLabels(oldNode, newNode),
            oldDraft,
            newDraft,
            wordRows,
            rows: state.mode === 'word' ? wordRows : (vcmpTextsEqual(oldDraft, newDraft) ? [] : vdiffAlignRows(oldDraft, newDraft, { unit: 'line', inline: false })),
            stats,
            baseRestore: oldNode && curChs.get(id) ? vcmpChangedSourceIndexes((curChs.get(id) || {}).draft || '', oldDraft) : null,
            otherRestore: state.otherId !== 'current' && newNode && curChs.get(id) ? vcmpChangedSourceIndexes((curChs.get(id) || {}).draft || '', newDraft) : null,
          })
        }
        if (!changed.length) {
          wrap.appendChild(h('div', { class: 'wd-vcmp-state' },
            h('div', null, '两个版本内容完全一致'),
            h('div', { class: 'wd-vcmp-state-sub' }, '可切换基准 / 对比版本查看其他差异。'),
          ))
          shell.replaceChildren(wrap)
          return
        }
        if (!state.activeId || !changed.some(c => c.id === state.activeId)) state.activeId = changed[0].id

        const nav = h('div', { class: 'wd-vcmp-nav' },
          h('div', { class: 'wd-vcmp-navtitle' }, `差异章节（${changed.length}）`),
          changed.map(c => h('button', {
            type: 'button',
            class: 'wd-vcmp-navitem' + (c.id === state.activeId ? ' active' : ''),
            'data-chapter-id': c.id,
            onClick: () => scrollToChapter(c.id),
          },
            h('span', { class: 'wd-vcmp-navname' }, c.title),
            h('span', { class: 'wd-vcmp-navmeta' },
              c.kind === 'add' ? h('span', { class: 'wd-vcmp-tag add' }, '新增') : null,
              c.kind === 'del' ? h('span', { class: 'wd-vcmp-tag del' }, '已删除') : null,
              h('span', { class: 'wd-vcmp-stat add' }, `+${c.stats.added}`),
              h('span', { class: 'wd-vcmp-stat del' }, `−${c.stats.removed}`),
            ),
          )),
        )

        const main = h('div', { class: 'wd-vcmp-main', 'data-vcmp-main': '1' })
        if (isSide) {
          main.appendChild(h('div', { class: 'wd-vcmp-colheads' },
            h('div', { class: 'wd-vcmp-colhead' }, h('span', { class: 'wd-vcmp-dot old' }), `${baseEntry ? baseEntry.label : '基准版本'}`),
            h('div', { class: 'wd-vcmp-colhead' }, h('span', { class: 'wd-vcmp-dot new' }), state.otherId === 'current' ? '当前内容' : `${otherEntry ? otherEntry.label : '对比版本'}`),
          ))
        }

        const makeRestoreBtn = (which, chapterId, chapterTitle, source, pidx, sourceLabel) => h('button', {
          type: 'button', class: 'wd-vcmp-restore',
          title: which === 'base' ? '把这一段恢复为基准版本内容' : '把这一段恢复为对比版本内容',
          onClick: e => {
            if (e && typeof e.stopPropagation === 'function') e.stopPropagation()
            restorePart({ chapterId, scope: 'paragraph', paragraphIndex: pidx, fromVersionId: source.id, sourceLabel, chapterTitle })
          },
        }, '恢复这段')

        const buildChapter = c => {
          const canBaseChapter = !!(c.oldNode && c.curNode && vcmpNodeChanged(c.oldNode, c.curNode))
          const canOtherChapter = !!(state.otherId !== 'current' && c.newNode && c.curNode && vcmpNodeChanged(c.newNode, c.curNode))
          const headBtns = []
          if (canBaseChapter) headBtns.push(h('button', {
            type: 'button', class: 'wd-btn wd-btn-sm',
            onClick: () => restorePart({
              chapterId: c.id, scope: 'chapter', fromVersionId: state.baseId,
              sourceLabel: baseEntry ? baseEntry.label : '基准版本', chapterTitle: c.title,
            }),
          }, '恢复基准此章'))
          if (canOtherChapter) headBtns.push(h('button', {
            type: 'button', class: 'wd-btn wd-btn-sm',
            onClick: () => restorePart({
              chapterId: c.id, scope: 'chapter', fromVersionId: state.otherId,
              sourceLabel: otherEntry ? otherEntry.label : '对比版本', chapterTitle: c.title,
            }),
          }, '恢复对比此章'))

          const head = h('div', { class: 'wd-vcmp-chhead' },
            h('div', { class: 'wd-vcmp-chtitle' },
              h('h4', null, c.title),
              c.kind === 'add' ? h('span', { class: 'wd-vcmp-tag add' }, '新增章节') : null,
              c.kind === 'del' ? h('span', { class: 'wd-vcmp-tag del' }, '已删除章节') : null,
              h('span', { class: 'wd-vcmp-stat add' }, `+${c.stats.added}`),
              h('span', { class: 'wd-vcmp-stat del' }, `−${c.stats.removed}`),
            ),
            h('div', { class: 'wd-vcmp-chacts' }, headBtns),
          )
          const card = h('div', { class: 'wd-vcmp-ch', 'data-chapter-id': c.id }, head)
          if (c.meta && c.meta.length) {
            card.appendChild(h('div', { class: 'wd-vcmp-meta' }, `元信息差异：${c.meta.join(' / ')}`))
          }
          if (!c.rows.length) {
            if (!c.meta || !c.meta.length) card.appendChild(h('div', { class: 'wd-vcmp-sameline' }, '正文没有变化'))
            return card
          }
          if (state.mode === 'line') {
            card.appendChild(h('div', { class: 'wd-vcmp-linehint' }, '行级视图按行查看；切到「词级」可按段恢复'))
          }
          const rowsEl = h('div', { class: 'wd-vcmp-rows' })
          const makeSide = (side, row) => {
            const has = side === 'old' ? row.a !== null && row.a !== undefined : row.b !== null && row.b !== undefined
            if (!has) return h('div', { class: 'wd-vcmp-cell empty' })
            const cell = h('div', { class: 'wd-vcmp-cell ' + (side === 'old' ? 'old' : 'new') })
            let body
            if (state.mode === 'line') {
              body = h('div', { class: 'wd-vcmp-text wd-vcmp-linetext' + (row.kind === 'same' ? '' : (side === 'old' ? ' line-del' : ' line-add')) },
                side === 'old' ? (row.aText || '') : (row.bText || ''))
            } else if (row.kind === 'same') {
              body = h('div', { class: 'wd-vcmp-text' }, side === 'old' ? (row.aText || '') : (row.bText || ''))
            } else {
              const segs = row.segs || (side === 'old' ? [{ t: 'del', s: row.aText || '' }] : [{ t: 'add', s: row.bText || '' }])
              body = h('div', { class: 'wd-vcmp-text' }, vcmpSegNodes(segs, side))
            }
            cell.appendChild(body)
            if (state.mode === 'word' && row.kind !== 'same') {
              let btn = null
              if (side === 'old' && row.a !== null && row.a !== undefined && c.baseRestore && c.baseRestore.has(row.a)) {
                btn = makeRestoreBtn('base', c.id, c.title, { id: state.baseId }, row.a, baseEntry ? baseEntry.label : '基准版本')
              } else if (side === 'new' && row.b !== null && row.b !== undefined && c.otherRestore && c.otherRestore.has(row.b)) {
                btn = makeRestoreBtn('other', c.id, c.title, { id: state.otherId }, row.b, otherEntry ? otherEntry.label : '对比版本')
              }
              if (btn) { cell.classList.add('has-restore'); cell.appendChild(btn) }
            }
            return cell
          }
          for (const row of c.rows) {
            if (state.mode === 'word' && row.kind === 'same' && !isSide) {
              rowsEl.appendChild(h('div', { class: 'wd-vcmp-row same' }, h('div', { class: 'wd-vcmp-cell old' },
                h('div', { class: 'wd-vcmp-text' }, row.aText || ''))))
              continue
            }
            const oldCell = makeSide('old', row)
            const newCell = makeSide('new', row)
            if (isSide) {
              rowsEl.appendChild(h('div', { class: 'wd-vcmp-row ' + row.kind + (row.kind === 'same' ? ' same' : '') }, oldCell, newCell))
            } else if (row.kind === 'same') {
              const txt = state.mode === 'word' ? (row.aText || '') : (row.aText || '')
              rowsEl.appendChild(h('div', { class: 'wd-vcmp-row same' }, h('div', { class: 'wd-vcmp-cell old' }, h('div', { class: 'wd-vcmp-text' }, txt))))
            } else if (row.kind === 'del') {
              rowsEl.appendChild(h('div', { class: 'wd-vcmp-row del' }, oldCell))
            } else if (row.kind === 'add') {
              rowsEl.appendChild(h('div', { class: 'wd-vcmp-row add' }, newCell))
            } else {
              rowsEl.appendChild(h('div', { class: 'wd-vcmp-row change' }, oldCell, newCell))
            }
          }
          card.appendChild(rowsEl)
          return card
        }

        for (const c of changed) main.appendChild(buildChapter(c))
        const wrapBody = h('div', { class: 'wd-vcmp-body' }, nav, main)
        wrap.appendChild(wrapBody)
        shell.replaceChildren(wrap)
      }

      const footer = [
        h('button', { class: 'wd-btn wd-btn-danger', style: { marginRight: 'auto' }, onClick: restoreWholeBase }, '恢复整书为基准版本'),
        h('button', { class: 'wd-btn', onClick: () => closeModal() }, '知道了'),
      ]
      showModal({ title: '版本对比', width: 1080, content: shell, footer })
      startLoad()
    }
