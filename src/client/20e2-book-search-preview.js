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
            ? `匹配较多，只展示前 ${pv.shown} 处；可勾选后应用所选，或直接全部替换。`
            : '引用、注释、交叉引用、公式与代码块中的文字不会被替换。')
        }
        if (btnApply) {
          const n = selected.size
          btnApply.disabled = applying || stale || n === 0
          btnApply.textContent = applying ? '正在替换…' : (n === total && !truncated ? `替换全部（${total} 处）` : `应用所选（${n} 处）`)
        }
        if (btnAll) {
          btnAll.disabled = applying || stale
          btnAll.textContent = `全部替换（${total} 处）`
        }
        if (countEl) countEl.textContent = `已选 ${selected.size} / 共 ${total} 处`
      }
      const diffNode = (m, isNew) => {
        const tag = isNew ? '替换后' : '原文'
        const mid = isNew
          ? h('mark', { class: 'wd-bs-mark' }, spec.replacement ? spec.replacement : '（删除）')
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
            h('span', { class: 'wd-bs-group-t' }, (group.number ? group.number + ' · ' : '') + String(group.title || '（未命名章节）')),
            h('span', { class: 'wd-bs-group-n' }, `${group.total || gr.length} 处`),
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
          countEl = h('span', { class: 'wd-bs-pv-count' }, `已选 ${selected.size} / 共 ${total} 处`)
          wrap.appendChild(countEl)
          if (totalPages > 1) {
            wrap.appendChild(h('span', { class: 'wd-bs-pager' },
              h('button', { class: 'wd-btn', type: 'button', disabled: page <= 1, onClick: () => { page--; paintList() } }, '上一页'),
              h('span', { class: 'wd-bs-pager-info' }, `第 ${page} / ${totalPages} 页`),
              h('button', { class: 'wd-btn', type: 'button', disabled: page >= totalPages, onClick: () => { page++; paintList() } }, '下一页'),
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
          error = stale ? '正文内容已变化，请关闭本预览，重新搜索后再预览替换。' : ('替换失败：' + msg)
          updateFoot()
          try { toast(error, 'err') } catch { /* ignore */ }
        }
      }
      const applyAllFlow = () => {
        if (applying || stale) return
        confirmDialog({
          title: '替换全部匹配？',
          message: `将把正文中全部 ${total} 处「${spec.query}」替换为「${spec.replacement || '（空）'}」，替换前会自动备份。`,
          confirmText: `全部替换（${total} 处）`,
          cancelText: '再检查一下',
        }).then(ok => { if (ok) doApply({ all: true }) })
      }

      const content = h('div', { class: 'wd-bs-preview' },
        h('div', { class: 'wd-bs-pv-summary' },
          `共 ${total} 处，涉及 ${pv.totalChapters || 0} 章`,
          h('span', { class: 'wd-bs-pv-replace' }, '「' + spec.query + '」 → 「' + (spec.replacement || '（空）') + '」'),
          h('span', { class: 'wd-bs-pv-note' }, '只替换正文文本；引用、注释、交叉引用、公式与代码块自动跳过。'),
        ),
        truncated ? h('div', { class: 'wd-bs-pv-warn' }, `匹配较多，此处只展示前 ${pv.shown} 处（共 ${total} 处）。`) : null,
        h('div', { class: 'wd-bs-pv-tools' },
          h('button', {
            class: 'wd-btn', type: 'button',
            onClick: () => {
              const allShown = rows.every(x => selected.has(x.match.id))
              if (allShown) rows.forEach(x => selected.delete(x.match.id))
              else rows.forEach(x => selected.add(x.match.id))
              paintList(); updateFoot()
            },
          }, '全选 / 取消已显示'),
        ),
        h('div', { class: 'wd-bs-pv-list', ref: el => { listEl = el } }),
        h('div', { class: 'wd-bs-pv-bottom', ref: el => { pageEl = el } }),
      )
      const footHintEl = h('div', { class: 'wd-modal-foot-left wd-bs-pv-hint' })
      footHint = footHintEl
      btnAll = h('button', { class: 'wd-btn', type: 'button', onClick: applyAllFlow }, `全部替换（${total} 处）`)
      btnApply = h('button', { class: 'wd-btn wd-btn-primary', type: 'button', onClick: () => doApply(applyPayload()) }, `应用所选（${selected.size} 处）`)
      showModal({
        title: '替换预览',
        width: 820,
        content,
        footer: [footHintEl, truncated ? btnAll : null, h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, '返回修改'), btnApply].filter(Boolean),
      })
      paintList()
      updateFoot()
    }

