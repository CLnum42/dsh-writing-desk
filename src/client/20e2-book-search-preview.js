    /** 替换预览弹窗：差异列表 + 勾选 + 应用所选 / 应用全部。 */
    function openBookReplacePreview(pid, pv, spec) {
      const rows = []
      for (const g of pv.groups || []) for (const m of g.matches || []) rows.push({ group: g, match: m })
      const selected = new Set(rows.map(x => x.match.id))
      const total = Number(pv.total) || rows.length
      const truncated = !!pv.truncated
      const pageSize = 50
      let page = 1
      let applying = false
      let stale = false
      let error = ''
      let listEl = null
      let footHint = null
      let btnApply = null
      let btnAll = null
      let pageEl = null
      let countEl = null

      const applyPayload = () => {
        if (selected.size === total && !truncated) return { all: true }
        return { selections: Array.from(selected) }
      }
      const updateFoot = () => {
        if (footHint) {
          footHint.textContent = error || (truncated
            ? tr('bookSearch.manyMatchesShowingFirstOnly', { shown: (pv.shown) })
            : tr('bookSearch.textInsideCitationsNotesCross'))
        }
        if (btnApply) {
          const n = selected.size
          btnApply.disabled = applying || stale || n === 0
          btnApply.textContent = applying ? tr('bookSearch.replacing') : (n === total && !truncated ? tr('bookSearch.replaceAllMatches', { total: (total) }) : tr('bookSearch.applySelectedMatches', { n: (n) }))
        }
        if (btnAll) {
          btnAll.disabled = applying || stale
          btnAll.textContent = tr('bookSearch.replaceAllMatches2', { total: (total) })
        }
        if (countEl) countEl.textContent = tr('bookSearch.selectedMatches', { n: (selected.size), total: (total) })
      }
      const diffNode = (m, isNew) => {
        const tag = isNew ? tr('bookSearch.afterReplacement') : tr('bookSearch.originalText')
        const mid = isNew
          ? h('mark', { class: 'wd-bs-mark' }, spec.replacement ? spec.replacement : tr('bookSearch.delete'))
          : h('mark', { class: 'wd-bs-mark' }, m.matchText)
        return h('div', { class: 'wd-bs-diff-row' + (isNew ? ' is-new' : ' is-old') },
          h('span', { class: 'wd-bs-diff-tag' }, tag),
          h('span', { class: 'wd-bs-snip' }, h('span', null, m.before || ''), mid, h('span', null, m.after || '')),
        )
      }
      const paintList = () => {
        if (!listEl) return
        const totalPages = Math.max(1, Math.ceil(rows.length / pageSize))
        if (page > totalPages) page = totalPages
        listEl.innerHTML = ''
        const start = (page - 1) * pageSize
        const pageRows = rows.slice(start, start + pageSize)
        const byChapter = new Map()
        for (const x of pageRows) {
          const key = x.group.chapterId
          if (!byChapter.has(key)) byChapter.set(key, { group: x.group, rows: [] })
          byChapter.get(key).rows.push(x)
        }
        for (const { group, rows: gr } of byChapter.values()) {
          listEl.appendChild(h('div', { class: 'wd-bs-group' },
            h('span', { class: 'wd-bs-group-t' }, (group.number ? group.number + ' · ' : '') + String(group.title || tr('quickJump.untitledSection'))),
            h('span', { class: 'wd-bs-group-n' }, tr('bookSearch.matches2', { n: (group.total || gr.length) })),
          ))
          for (const x of gr) {
            const m = x.match
            const chk = h('input', { type: 'checkbox', checked: selected.has(m.id) })
            chk.addEventListener('change', () => {
              if (chk.checked) selected.add(m.id)
              else selected.delete(m.id)
              updateFoot()
            })
            listEl.appendChild(h('label', { class: 'wd-bs-pv-row', dataset: { bsMatchId: m.id } },
              h('span', { class: 'wd-bs-pv-chk' }, chk),
              h('span', { class: 'wd-bs-pv-diff' }, diffNode(m, false), diffNode(m, true)),
            ))
          }
        }
        if (pageEl) {
          const wrap = h('div', { class: 'wd-bs-pv-footrow' })
          countEl = h('span', { class: 'wd-bs-pv-count' }, tr('bookSearch.selectedMatches', { n: (selected.size), total: (total) }))
          wrap.appendChild(countEl)
          if (totalPages > 1) {
            wrap.appendChild(h('span', { class: 'wd-bs-pager' },
              h('button', { class: 'wd-btn', type: 'button', disabled: page <= 1, onClick: () => { page--; paintList() } }, tr('review.previousPage')),
              h('span', { class: 'wd-bs-pager-info' }, tr('bookSearch.pageOf', { page: (page), totalPages: (totalPages) })),
              h('button', { class: 'wd-btn', type: 'button', disabled: page >= totalPages, onClick: () => { page++; paintList() } }, tr('review.nextPage')),
            ))
          }
          pageEl.innerHTML = ''
          pageEl.appendChild(wrap)
        }
      }
      const doApply = async payload => {
        if (applying || stale) return
        applying = true; error = ''
        updateFoot()
        try {
          const res = await api(`/projects/${pid}/search/replace/apply`, {
            method: 'POST',
            body: {
              query: spec.query, replacement: spec.replacement,
              caseSensitive: !!spec.caseSensitive, wholeWord: !!spec.wholeWord,
              baseHashes: pv.baseHashes || {}, ...payload,
            },
          })
          closeAllModals()
          applyBookReplaceResult(pid, res)
        } catch (e) {
          applying = false
          const msg = e && e.message ? e.message : String(e)
          stale = !!e && (e.code === 'SEARCH_STALE' || e.status === 409)
          error = stale ? tr('bookSearch.bodyContentChangedClosePreview') : (tr('bookSearch.replaceFailed', { msg: (msg) }))
          updateFoot()
          try { toast(error, 'err') } catch { /* ignore */ }
        }
      }
      const applyAllFlow = () => {
        if (applying || stale) return
        confirmDialog({
          title: tr('bookSearch.replaceAllMatches3'),
          message: tr('bookSearch.willReplaceAllOccurrencesBody', { total: (total), query: (spec.query), v3: (spec.replacement || tr('modal.empty')) }),
          confirmText: tr('bookSearch.replaceAllMatches2', { total: (total) }),
          cancelText: tr('bookSearch.checkAgain'),
        }).then(ok => { if (ok) doApply({ all: true }) })
      }

      const content = h('div', { class: 'wd-bs-preview' },
        h('div', { class: 'wd-bs-pv-summary' },
          tr('bookSearch.matchesAcrossSections', { total: (total), v2: (pv.totalChapters || 0) }),
          h('span', { class: 'wd-bs-pv-replace' }, '「' + spec.query + '」 → 「' + (spec.replacement || tr('modal.empty')) + '」'),
          h('span', { class: 'wd-bs-pv-note' }, tr('bookSearch.replacesBodyTextOnlyCitations2')),
        ),
        truncated ? h('div', { class: 'wd-bs-pv-warn' }, tr('bookSearch.manyMatchesShowingFirstHere', { shown: (pv.shown), total: (total) })) : null,
        h('div', { class: 'wd-bs-pv-tools' },
          h('button', {
            class: 'wd-btn', type: 'button',
            onClick: () => {
              const allShown = rows.every(x => selected.has(x.match.id))
              if (allShown) rows.forEach(x => selected.delete(x.match.id))
              else rows.forEach(x => selected.add(x.match.id))
              paintList(); updateFoot()
            },
          }, tr('bookSearch.selectAllClearShown')),
        ),
        h('div', { class: 'wd-bs-pv-list', ref: el => { listEl = el } }),
        h('div', { class: 'wd-bs-pv-bottom', ref: el => { pageEl = el } }),
      )
      const footHintEl = h('div', { class: 'wd-modal-foot-left wd-bs-pv-hint' })
      footHint = footHintEl
      btnAll = h('button', { class: 'wd-btn', type: 'button', onClick: applyAllFlow }, tr('bookSearch.replaceAllMatches2', { total: (total) }))
      btnApply = h('button', { class: 'wd-btn wd-btn-primary', type: 'button', onClick: () => doApply(applyPayload()) }, tr('bookSearch.applySelectedMatches', { n: (selected.size) }))
      showModal({
        title: tr('bookSearch.replacementPreview'),
        width: 820,
        content,
        footer: [footHintEl, truncated ? btnAll : null, h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, tr('aiw.backEditing')), btnApply].filter(Boolean),
      })
      paintList()
      updateFoot()
    }

