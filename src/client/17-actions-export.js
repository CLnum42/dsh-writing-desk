    /* ───────────────────────── actions: export ───────────────────────── */

    /** 引用检查：不传 chapters 时检查整书。 */
    function clientIssues(chapters) {
      const pool = new Set(S.data.refs.filter(r => r && r.status !== 'missing').map(r => r.key))
      let missing = 0, unassigned = 0
      const details = []
      const seen = new Set()  // 与服务端 collectIssues 同口径：同一章同一文献键同一原因只计一次，避免“底栏 N 处”与检查弹窗条数不一致
      const re = /\[\[cite:([^\]]+)\]\]/g
      for (const { node } of flatten(chapters || S.data.outline)) {
        const draft = String(node.draft || '')
        let m
        re.lastIndex = 0
        while ((m = re.exec(draft))) {
          for (const key of splitCiteKeys(m[1])) {
            let reason = ''
            if (!pool.has(key)) reason = 'missing'
            else if (node.refKeys?.length && !node.refKeys.includes(key)) reason = 'unassigned'
            if (!reason) continue
            const sig = `${node.id}|${key}|${reason}`
            if (seen.has(sig)) continue
            seen.add(sig)
            if (reason === 'missing') { missing++; details.push(`「${node.title}」引用了不在文献池中的键 ${key}`) }
            else { unassigned++; details.push(`「${node.title}」引用了未分配给本章的文献 ${key}`) }
          }
        }
      }
      return { missing, unassigned, total: missing + unassigned, details }
    }

    function downloadBlob(blob, filename) {
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = filename || 'download'
      a.style.display = 'none'
      document.body.appendChild(a)
      a.click()
      setTimeout(() => { a.remove(); URL.revokeObjectURL(url) }, 4000)
    }

    function cloneNodes(nodes) {
      return (nodes || []).map(n => ({ ...n, children: cloneNodes(n.children) }))
    }

    /** 导出范围：选中的章节连同其子章节，保持大纲顺序；ids 为空返回 null（整书）。
     *  直接复用 shared/outline-core.js 的 selectChapters（与服务端导出接口同一份实现，不再两边各写一份）。 */
    function scopeChapters(ids) {
      return selectChapters(S.data.outline, ids)
    }

    function subtreeIds(node) {
      const out = []
      const walk = n => { out.push(n.id); (n.children || []).forEach(walk) }
      walk(node)
      return out
    }

    /** 调导出接口但不下载。返回 { blob, filename, markdown?, warnings, referenceCount }。 */
    async function requestExport({ format = 'md', chapterIds = null, styleKey, noteStyle = 'footnote', versionId, signal } = {}) {
      const payload = { format, noteStyle }
      if (Array.isArray(chapterIds) && chapterIds.length) payload.chapterIds = chapterIds
      if (styleKey) payload.styleKey = styleKey
      if (versionId) payload.versionId = versionId
      const res = await fetch(BASE + `/projects/${S.data.project.id}/export`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
        credentials: 'same-origin',
        signal,
      })
      if (!res.ok) {
        let msg = ''
        try { const j = await res.json(); msg = j.error || '' } catch { /* ignore */ }
        throw new Error(msg || `导出失败（HTTP ${res.status}）`)
      }
      if (format === 'md') {
        const r = await res.json()
        return {
          blob: new Blob([r.markdown], { type: 'text/markdown;charset=utf-8' }),
          filename: r.filename || `${S.data.project.name}.md`,
          markdown: r.markdown,
          warnings: r.warnings || [],
          referenceCount: r.referenceCount || 0,
        }
      }
      const warnings = []
      const warnRaw = res.headers.get('x-writing-desk-warnings')
      if (warnRaw) { try { warnings.push(...JSON.parse(decodeURIComponent(warnRaw))) } catch { /* ignore */ } }
      const fnRaw = res.headers.get('x-writing-desk-filename')
      return { blob: await res.blob(), filename: fnRaw ? decodeURIComponent(fnRaw) : `${S.data.project.name}.docx`, warnings, referenceCount: 0 }
    }

    /** 导出并下载：带进度通知，可取消。成功返回 true。 */
    async function runExport({ format = 'md', chapterIds = null, styleKey, noteStyle = 'footnote', versionId } = {}) {
      if (!S.data.project) return false
      try { await flushSave() } catch { /* ignore */ }
      const ac = new AbortController()
      const note = progressToast({ title: format === 'docx' ? '正在生成 Word 文档…' : '正在生成 Markdown…', onCancel: () => ac.abort() })
      try {
        const r = await requestExport({ format, chapterIds: versionId ? null : chapterIds, styleKey, noteStyle, versionId, signal: ac.signal })
        downloadBlob(r.blob, r.filename)
        if (r.warnings.length) toast(r.warnings[0], 'warn')
        const scoped = versionId ? '（按历史版本）' : (Array.isArray(chapterIds) && chapterIds.length ? '（所选章节）' : '')
        note.finish(format === 'docx' ? `已导出 Word 文档${scoped}` : `已导出 Markdown${scoped}（${r.referenceCount || 0} 条参考文献）`)
        return true
      } catch (e) {
        if (ac.signal.aborted || (e && e.name === 'AbortError')) note.finish('已取消导出', 'warn')
        else note.finish('导出失败：' + e.message, 'err')
        return false
      }
    }

    async function exportProject(format) {
      if (!S.data.project) return
      try { await flushSave() } catch { /* ignore */ }
      const issues = clientIssues()
      if (issues.total > 0) {
        const ok = await confirmDialog({
          title: '引用检查提醒',
          message: `发现 ${issues.total} 处引用问题：\n${issues.details.slice(0, 8).join('\n')}${issues.details.length > 8 ? '\n…' : ''}\n\n仍要继续导出吗？（缺失文献会在正文中显示为 [?缺失文献:键]）`,
          confirmText: '仍然导出',
        })
        if (!ok) return
      }
      await runExport({ format })
    }

    /**
     * 导出弹窗：可选范围（整书 / 当前章节 / 所选章节）、本次引用样式，先看引用检查与 Markdown 预览，再导出。
     * 范围导出时参考文献按导出范围重新编号。
     */
    function openExportModal({ scope = 'all' } = {}) {
      if (!S.data.project) return
      const hit = S.ui.selectedChapterId ? findChapter(S.data.outline, S.ui.selectedChapterId) : null
      let mode = scope === 'current' && !hit ? 'all' : scope
      let styleKey = S.data.project.citationStyle === 'apa' ? 'apa' : 'gb7714'
      let noteStyle = 'footnote'
      // P1：按历史版本导出（章节与参考文献都用该版本快照里冻结的内容）
      let versionId = ''
      let versionList = []
      const selected = new Set(hit ? subtreeIds(hit.node) : [])
      let focusId = null
      let issuesExpanded = false
      const versionLabel = () => { const v = versionList.find(x => x.id === versionId); return v ? (v.label || v.id) : versionId }
      let btnMd = null, btnDocx = null, btnPreview = null
      // 上一次预览对应的「范围 + 样式」；变了就撤掉旧预览，免得照着旧内容导出新范围
      let previewKey = null
      const scopeKey = () => { const ids = idsFor(); return JSON.stringify([mode, ids ? [...ids].sort() : null, styleKey, noteStyle, versionId]) }
      const versionRow = h('div', { class: 'wd-form-row', style: { marginTop: '10px' } }, h('label', null, '版本'))
      const versionSel = h('select', { class: 'wd-input', 'aria-label': '导出哪个版本', style: { maxWidth: '420px' } }, h('option', { value: '' }, '当前文献库（最新稿件）'))
      versionRow.appendChild(versionSel)
      const seg = h('div', { class: 'wd-seg', role: 'group', 'aria-label': '导出范围' })
      const styleSeg = h('div', { class: 'wd-seg', role: 'group', 'aria-label': '引用样式' })
      const noteSeg = h('div', { class: 'wd-seg', role: 'group', 'aria-label': '注释导出方式' })
      const list = h('div', { class: 'wd-pick-list', style: { maxHeight: '32vh', overflow: 'auto' } })
      const summary = h('div', { class: 'wd-form-hint', style: { marginTop: '8px' } })
      const issueBox = h('div', { class: 'wd-form-hint', style: { marginTop: '6px' } })
      const previewBox = h('div', { style: { marginTop: '8px' } })
      const idsFor = () => (mode === 'all' ? null : mode === 'current' ? (hit ? [hit.node.id] : null) : [...selected])
      const emptyScope = () => { const ids = idsFor(); return ids !== null && !ids.length }

      const refresh = () => {
        seg.replaceChildren()
        ;[['all', '整书'], ['current', '当前章节'], ['selected', '所选章节']].forEach(([k, label]) => {
          seg.appendChild(h('button', {
            class: 'wd-seg-btn' + (mode === k && !versionId ? ' on' : ''),
            type: 'button',
            disabled: versionId ? true : (k === 'current' && !hit),
            title: versionId ? '按历史版本导出时固定导出该版本的整份快照' : undefined,
            'aria-pressed': mode === k && !versionId ? 'true' : 'false',
            onClick: () => { mode = k; refresh() },
          }, label))
        })
        styleSeg.replaceChildren()
        ;[['gb7714', 'GB/T 7714-2015'], ['apa', 'APA 7']].forEach(([k, label]) => {
          styleSeg.appendChild(h('button', {
            class: 'wd-seg-btn' + (styleKey === k ? ' on' : ''),
            type: 'button',
            'aria-pressed': styleKey === k ? 'true' : 'false',
            onClick: () => { styleKey = k; refresh() },
          }, label))
        })
        noteSeg.replaceChildren()
        ;[['footnote', '脚注'], ['endnote', '尾注']].forEach(([k, label]) => {
          noteSeg.appendChild(h('button', {
            class: 'wd-seg-btn' + (noteStyle === k ? ' on' : ''),
            type: 'button',
            'aria-pressed': noteStyle === k ? 'true' : 'false',
            onClick: () => { noteStyle = k; refresh() },
          }, label))
        })
        const ids = idsFor()
        const locked = mode !== 'selected'
        const curIds = hit ? new Set(subtreeIds(hit.node)) : new Set()
        list.replaceChildren()
        flatten(S.data.outline).forEach(({ node, depth }) => {
          const checked = ids === null ? true : mode === 'current' ? curIds.has(node.id) : selected.has(node.id)
          const partial = mode === 'selected' && !checked && subtreeIds(node).some(id => selected.has(id))
          const words = chapterWords(node)
          // 只有「所选章节」才需要复选框；整书 / 当前章节是固定范围，用勾号/空白标记代替一排不可点的禁用复选框。
          const cb = locked
            ? h('span', { class: 'wd-pick-mark' + (checked ? ' on' : ''), 'aria-hidden': 'true' }, checked ? '✓' : '')
            : h('input', {
                type: 'checkbox',
                checked,
                dataset: { id: node.id },
                'aria-label': `导出「${node.title || '未命名章节'}」`,
                ref: el => { el.indeterminate = partial },
                onChange: e => {
                  const own = subtreeIds(node)
                  if (e.target.checked) own.forEach(id => selected.add(id))
                  else own.forEach(id => selected.delete(id))
                  focusId = node.id
                  refresh()
                },
              })
          list.appendChild(h('label', { class: 'wd-pick-row' + (locked && !checked ? ' is-out' : ''), style: { paddingLeft: (6 + depth * 16) + 'px', cursor: locked ? 'default' : 'pointer' } },
            cb,
            h('span', { class: 'wd-pick-main' },
              h('span', { class: 'wd-pick-title' }, node.title || '未命名章节'),
              h('span', { class: 'wd-node-words', style: { marginLeft: '8px' } }, words ? `${words} 字` : '空白'),
            ),
          ))
        })
        if (focusId) {
          // 勾选后重绘会把复选框换掉，这里按 data-id 找回并还焦点（不依赖全局 CSS.escape）。
          // 焦点找回只是锦上添花，绝不能因为它抛错而跳过后面的摘要 / 引用检查 / 按钮状态刷新。
          try {
            const again = [...list.querySelectorAll('input[data-id]')].find(el => el.dataset.id === focusId)
            if (again) again.focus()
          } catch { /* ignore */ }
          focusId = null
        }
        const nodes = scopeChapters(ids)
        const flat = nodes ? flatten(nodes) : flatten(S.data.outline)
        // 「所选章节」一个都没勾时 scopeChapters 返回 null（整书），但导出按钮是禁用的，
        // 这里不能显示整书摘要，必须明说「请至少勾选一个章节」。
        if (versionId) {
          const snap = versionList.find(x => x.id === versionId)
          summary.textContent = `将按历史版本「${versionLabel()}」导出整份快照${snap && snap.chapterCount ? `（${snap.chapterCount} 个章节` : '（'}${snap && snap.wordCount ? ` · ${snap.wordCount} 字）` : '）'}；章节与参考文献都用该版本冻结的内容，不受之后 Zotero 元信息或正文修改影响`
          issueBox.replaceChildren()
        } else if (emptyScope() || (nodes && !nodes.length)) {
          summary.textContent = '请至少勾选一个章节。'
          issueBox.replaceChildren()
        } else {
          const pool = new Set(S.data.refs.filter(r => r && r.status !== 'missing').map(r => r.key))
          const keys = new Set()
          flat.forEach(({ node }) => {
            for (const m of String(node.draft || '').matchAll(/\[\[cite:([^\]]+)\]\]/g)) splitCiteKeys(m[1]).forEach(k => keys.add(k))
          })
          const cited = [...keys].filter(k => pool.has(k)).length
          const words = flat.reduce((sum, { node }) => sum + chapterWords(node), 0)
          summary.textContent = `将导出 ${flat.length} 个章节 · 约 ${words} 字 · 正文引用 ${cited} 篇文献（参考文献按导出范围重新编号）`
          const issues = clientIssues(nodes || S.data.outline)
          issueBox.replaceChildren()
          if (!issues.total) {
            issueBox.appendChild(h('div', null, '✓ 所选范围内没有发现引用问题'))
          } else {
            issueBox.appendChild(h('div', { style: { color: 'var(--wd-error)' } }, `⚠ 发现 ${issues.total} 处引用问题（缺失文献在正文中会显示为 [?缺失文献:键]）：`))
            const ul = h('ul', { style: { margin: '4px 0 0', paddingLeft: '18px' } })
            const shown = issuesExpanded ? issues.details : issues.details.slice(0, 4)
            shown.forEach(d => ul.appendChild(h('li', null, d)))
            issueBox.appendChild(ul)
            if (issues.details.length > 4) {
              issueBox.appendChild(h('button', { class: 'wd-linkbtn', type: 'button', style: { marginLeft: '0', marginTop: '2px' }, onClick: () => { issuesExpanded = !issuesExpanded; refresh() } }, issuesExpanded ? '收起引用问题' : `展开全部 ${issues.details.length} 处`))
            }
          }
        }
        const noScope = !versionId && emptyScope()
        if (btnMd) btnMd.disabled = noScope
        if (btnDocx) btnDocx.disabled = noScope
        if (btnPreview) btnPreview.disabled = noScope
        if (previewKey !== null && previewKey !== scopeKey()) {
          previewKey = null
          previewBox.replaceChildren(h('div', { class: 'wd-form-hint' }, '范围或引用样式已变化，上次预览已失效，请重新点击「预览 Markdown」。'))
        }
      }

      btnPreview = h('button', { class: 'wd-btn wd-btn-sm', type: 'button', onClick: async () => {
        if (!versionId && emptyScope()) return
        const key = scopeKey()
        btnPreview.disabled = true
        previewBox.replaceChildren(h('div', { class: 'wd-form-hint' }, '正在生成预览…'))
        try {
          try { await flushSave() } catch { /* ignore */ }
          const r = await requestExport({ format: 'md', chapterIds: versionId ? null : idsFor(), styleKey, noteStyle, versionId: versionId || undefined })
          if (scopeKey() !== key) {
            // 请求在途时范围 / 样式又变了：这份预览已经不对应现在的导出内容
            previewBox.replaceChildren(h('div', { class: 'wd-form-hint' }, '范围或引用样式已变化，上次预览已失效，请重新点击「预览 Markdown」。'))
            return
          }
          previewKey = key
          previewBox.replaceChildren(
            h('div', { class: 'wd-form-hint', style: { marginBottom: '4px' } }, `预览（未下载）· ${r.filename} · 参考文献 ${r.referenceCount} 条${r.warnings.length ? ' · ' + r.warnings[0] : ''}`),
            h('pre', { class: 'wd-filepre', style: { maxHeight: '30vh' } }, r.markdown),
          )
        } catch (e) {
          previewBox.replaceChildren(h('div', { class: 'wd-err-text' }, '预览失败：' + e.message))
        } finally { btnPreview.disabled = !versionId && emptyScope() }
      } }, '预览 Markdown')

      const doExport = async format => {
        if (!versionId && emptyScope()) return
        const ok = await runExport({ format, chapterIds: versionId ? null : idsFor(), styleKey, noteStyle, versionId: versionId || undefined })
        if (ok) closeModal()
      }

      versionSel.addEventListener('change', () => { versionId = versionSel.value || ''; focusId = null; previewBox.replaceChildren(); previewKey = null; refresh() })
      // 版本列表按需取；失败不影响当前文献库导出
      api(`/projects/${S.data.project.id}/versions`).then(r => {
        versionList = Array.isArray(r && r.versions) ? r.versions : []
        versionSel.replaceChildren(h('option', { value: '' }, '当前文献库（最新稿件）'))
        versionList.forEach(v => {
          const when = String(v.createdAt || '').slice(0, 16).replace('T', ' ')
          const meta = [when, v.chapterCount ? `${v.chapterCount} 节` : '', v.wordCount ? `${v.wordCount} 字` : ''].filter(Boolean).join(' · ')
          versionSel.appendChild(h('option', { value: v.id }, `${v.label || v.id}${meta ? '（' + meta + '）' : ''}`))
        })
        versionSel.value = versionId
      }).catch(() => { /* 版本列表不可用时保持“当前文献库” */ })
      const footer = [
        h('span', { class: 'wd-form-hint', style: { marginRight: 'auto' } }, '引用样式只影响本次导出，不改动项目设置。'),
        h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, '取消'),
        h('button', { class: 'wd-btn wd-btn-primary', type: 'button', ref: el => { btnDocx = el }, onClick: () => doExport('docx') }, ic('download', 13), '导出 Word'),
        h('button', { class: 'wd-btn', type: 'button', ref: el => { btnMd = el }, onClick: () => doExport('md') }, ic('download', 13), '导出 Markdown'),
      ]
      refresh()
      showModal({
        title: '导出',
        width: 720,
        content: h('div', null,
          versionRow,
          h('div', { class: 'wd-form-row', style: { marginTop: '10px' } }, h('label', null, '范围'), seg),
          list,
          h('div', { class: 'wd-form-row', style: { marginTop: '10px' } }, h('label', null, '引用样式'), styleSeg),
          h('div', { class: 'wd-form-row', style: { marginTop: '10px' } }, h('label', null, '注释导出'), noteSeg),
          summary,
          issueBox,
          h('div', { style: { marginTop: '8px' } }, btnPreview),
          previewBox,
        ),
        footer,
      })
      // 初始焦点落在当前生效的范围按钮上（从菜单「导出当前章节… / 导出所选章节…」进来时不该停在「整书」）
      const activeScope = seg.querySelector('.wd-seg-btn.on')
      if (activeScope) { try { activeScope.focus({ preventScroll: true }) } catch { /* ignore */ } }
    }
