    /* ───────────────────────── 本机文字体检 + 统一用词（#5 第二批） ─────────────────────────
     *
     * 只读、不调用 AI：POST /projects/:id/lint 逐章扫描「术语不一致 / 中文标点 / 常见重复用字」。
     * ④ 全文右栏「检查」页签顶部显示体检摘要与 Top 问题，点击可跳到 ③ 章节并选中对应文字；
     * 统一用词（project.terminology）在弹窗里维护，保存后立刻重跑体检，也会作为 AI 术语偏好注入提示词。
     */


    function textLintTermsOfProject() {
      try { return normalizeTerminology(S.data.project && S.data.project.terminology) } catch { return [] }
    }

    function textLintCurrent() {
      const pid = S.data.project && S.data.project.id
      return pid && S.cache.textLintState && S.cache.textLintState.projectId === pid ? S.cache.textLintState : null
    }

    /** 未过滤修订状态的原始体检结果（应用规则 / 忽略词后）；修订清单用它统计全部条目。 */
    function textLintRawResult() {
      const st = textLintCurrent()
      return st ? (st.rawResult || st.result || null) : null
    }

    /** 供界面计数 / 列表使用：把已忽略 / 已解决条目从体检结果里去掉，不重复报警。 */
    function textLintVisibleResult() {
      const raw = textLintRawResult()
      if (!raw) return null
      const all = Array.isArray(raw.issues) ? raw.issues : []
      const issues = all.filter(it => !revisionIsHandledStatus(revisionStatusOfLint(it)))
      const hidden = all.length - issues.length
      if (!hidden) return raw
      const counts = { terminology: 0, punctuation: 0, typo: 0 }
      for (const it of issues) if (it && it.category && counts[it.category] != null) counts[it.category]++
      return { ...raw, issues, counts, total: issues.length, hiddenCount: hidden }
    }

    /** #8 应用设置：按体检规则开关与忽略词过滤结果，并重算 counts / total。 */
    function textLintApplyPrefs(res) {
      if (!res || typeof res !== 'object') return res
      const rules = appPref('lintRules', { terminology: true, punctuation: true, typo: true })
      const ignore = (appPref('lintIgnoreWords', [])).map(x => String(x || '').trim().toLowerCase()).filter(Boolean)
      const issues = (Array.isArray(res.issues) ? res.issues : []).filter(it => {
        const cat = it && it.category
        if (cat && rules && rules[cat] === false) return false
        if (ignore.length) {
          const hay = `${it.match || ''} ${it.problem || ''} ${it.suggestion || ''} ${it.quote || ''}`.toLowerCase()
          if (ignore.some(w => hay.includes(w))) return false
        }
        return true
      })
      const counts = { terminology: 0, punctuation: 0, typo: 0 }
      for (const it of issues) if (it && it.category && counts[it.category] != null) counts[it.category]++
      return { ...res, issues, counts, total: issues.length }
    }

    /** 设置里的体检规则 / 忽略词变更后调用：让下一次进入检查页重新体检。 */
    function textLintReset() {
      S.cache.textLintState = null
      try { if (S.ui.mode === 'body') refreshRegion('body-checks') } catch { /* ignore */ }
    }

    /** 运行本机体检（force 时即使已有结果也重跑）。完成后刷新 ④ 检查页与已打开的弹窗。 */
    function runTextLint() {
      if (!S.data.project || S.ui.view !== 'project') return Promise.resolve(null)
      const pid = S.data.project.id
      const prev = textLintCurrent()
      S.cache.textLintState = { projectId: pid, loading: true, result: prev ? prev.result : null, rawResult: prev ? (prev.rawResult || prev.result || null) : null, error: '' }
      const paint = () => {
        try { if (S.transient.textLintModalBody) paintTextLintModal() } catch { /* ignore */ }
        try { if (S.ui.mode === 'body' && S.ui.view === 'project') refreshRegion('body-checks') } catch { /* ignore */ }
      }
      setTimeout(paint, 0)
      return runTextLintRequest(pid).then(r => {
        if (!S.data.project || S.data.project.id !== pid) return null
        const filtered = textLintApplyPrefs(r || null)
        S.cache.textLintState = { projectId: pid, loading: false, result: filtered, rawResult: filtered, error: '' }
        paint()
        return filtered
      }).catch(e => {
        if (!S.data.project || S.data.project.id !== pid) return null
        S.cache.textLintState = { projectId: pid, loading: false, result: prev ? prev.result : null, rawResult: prev ? (prev.rawResult || prev.result || null) : null, error: (e && e.message) || String(e) }
        paint()
        return null
      })
    }

    function ensureTextLintLoaded() {
      const cur = textLintCurrent()
      if (cur) return
      if (!S.data.project || S.ui.mode !== 'body') return
      runTextLint()
    }

    /** 跳到某条体检问题所在的章节并选中问题文字（复用命令面板的正文定位）。 */
    function jumpToTextLintIssue(issue) {
      if (!issue || !issue.chapterId) return
      { try { closeModal(true) } catch { /* ignore */ } }
      // 在 ④ 全稿里点体检条目：留在全稿视图，定位到该节并选中具体命中文字；只有 ③ 章节视图才切到章节编辑器
      if (S.ui.mode === 'body' && bodyJumpToLintIssue(issue)) return
      const needle = issue.match || issue.quote || ''
      quickJumpGoBodyHit({ id: issue.chapterId, needle })
    }

    function textLintIssueRow(issue, compact) {
      const chap = String(issue.chapterTitle || '').trim()
      return h('button', {
        class: 'wd-lint-row' + (compact ? ' is-compact' : ''), type: 'button',
        dataset: { chapterId: issue.chapterId || '', lintCategory: issue.category || '' },
        title: `${chap ? '跳到「' + chap + '」：' : ''}${issue.problem}${issue.suggestion ? '\n建议：' + issue.suggestion : ''}`,
        onClick: () => jumpToTextLintIssue(issue),
      },
        h('span', { class: 'wd-lint-row-top' },
          h('span', { class: 'wd-lint-tag is-' + (issue.category || 'typo') }, issue.categoryLabel || '问题'),
          chap ? h('span', { class: 'wd-lint-chap' }, chap) : null,
          h('span', { class: 'wd-lint-match' }, issue.match ? `「${issue.match}」` : ''),
        ),
        h('span', { class: 'wd-lint-problem' }, issue.problem),
        issue.suggestion ? h('span', { class: 'wd-lint-suggest' }, '→ ' + issue.suggestion) : null,
        issue.quote && !compact ? h('span', { class: 'wd-lint-quote' }, issue.quote) : null,
      )
    }

    /** ④ 全文 · 右栏「检查」页签顶部的本机体检块。 */
    function renderTextHealthBlock() {
      if (!S.data.project) return null
      ensureTextLintLoaded()
      const st = textLintCurrent()
      const res = textLintVisibleResult()
      const loading = !!(st && st.loading)
      const termsCount = res && typeof res.termsCount === 'number' ? res.termsCount : textLintTermsOfProject().length
      const head = h('div', { class: 'wd-side-section-h wd-lint-head' },
        ic('check', 12),
        h('span', null, '本机文字体检'),
        res ? h('span', { class: 'wd-side-count' + (res.total ? ' is-warn' : '') }, String(res.total || 0)) : null,
        h('span', { class: 'grow' }),
        h('button', { class: 'wd-linkbtn', type: 'button', title: '管理统一用词：统一术语与常见异体 / 误写', onClick: () => openTerminologyModal() }, `统一用词${termsCount ? ' ' + termsCount : ''}`),
        h('button', { class: 'wd-linkbtn', type: 'button', disabled: loading, title: '重新运行本机体检（只读，不调用 AI）', onClick: () => runTextLint() }, loading ? '体检中…' : '重新体检'),
      )
      const kids = [head]
      if (st && st.error) {
        kids.push(h('div', { class: 'wd-side-issues-list' }, h('div', { class: 'wd-side-issue' }, `体检失败：${st.error}`)))
      } else if (!res) {
        kids.push(h('div', { class: 'wd-lint-hint' }, loading ? '正在体检全稿正文（术语 / 标点 / 用字）…' : '进入本页后会自动做一次只读体检'))
      } else if (!res.total) {
        kids.push(h('div', { class: 'wd-side-ok' }, ic('check', 12), h('span', null,
          termsCount ? '未发现术语不一致、中文标点或重复用字问题' : '未发现标点或重复用字问题；还没有统一用词，可点「统一用词」添加统一译名')))
      } else {
        const top = res.issues.slice(0, 4)
        kids.push(h('div', { class: 'wd-side-issues-list wd-lint-list' }, top.map(it => textLintIssueRow(it, true))))
        if (res.issues.length > top.length) {
          kids.push(h('div', { class: 'wd-lint-more' },
            h('button', { class: 'wd-linkbtn', type: 'button', onClick: () => openTextLintModal() }, `查看全部 ${res.issues.length} 处`),
            h('span', { class: 'wd-lint-more-hint' }, `术语 ${res.counts.terminology || 0} · 标点 ${res.counts.punctuation || 0} · 用字 ${res.counts.typo || 0}`),
          ))
        }
      }
      return h('div', { class: 'wd-side-section wd-side-lint', dataset: { region: 'text-lint' }, 'data-region': 'text-lint' }, kids)
    }

    /** 全部体检结果弹窗（可按类别筛选，点击问题跳转定位）。 */
    function openTextLintModal() {
      S.ui.textLintFilter = 'all'
      const box = h('div', { class: 'wd-lint-modal' })
      let st = textLintCurrent()
      if (!st || !st.result || st.error) runTextLint()
      showModal({
        title: '本机文字体检',
        width: 820,
        content: box,
        footer: [
          h('button', { class: 'wd-btn', type: 'button', onClick: () => openTerminologyModal() }, '管理统一用词…'),
          h('button', { class: 'wd-btn wd-btn-primary', type: 'button', onClick: () => { runTextLint(); } }, ic('refresh', 13), '重新体检'),
          h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, '关闭'),
        ],
        onClose: () => { S.transient.textLintModalBody = null },
      })
      S.transient.textLintModalBody = box
      paintTextLintModal()
    }

    function paintTextLintModal() {
      const box = S.transient.textLintModalBody
      if (!box) return
      const st = textLintCurrent()
      const res = textLintVisibleResult()
      const loading = !!(st && st.loading)
      const seg = h('div', { class: 'wd-seg', role: 'group', 'aria-label': '按类别筛选体检问题' })
      const counts = (res && res.counts) || {}
      const defs = [['all', `全部 ${res ? res.total : 0}`], ['terminology', `用词 ${counts.terminology || 0}`], ['punctuation', `标点 ${counts.punctuation || 0}`], ['typo', `用字 ${counts.typo || 0}`]]
      for (const [k, label] of defs) {
        seg.appendChild(h('button', {
          class: 'wd-seg-btn' + (S.ui.textLintFilter === k ? ' on' : ''), type: 'button', 'aria-pressed': S.ui.textLintFilter === k ? 'true' : 'false',
          onClick: () => { S.ui.textLintFilter = k; paintTextLintModal() },
        }, label))
      }
      const head = h('div', { class: 'wd-lint-modal-head' },
        seg,
        h('span', { class: 'wd-form-hint' }, loading ? '正在体检…' : (res ? `检查了 ${res.checkedChapters || 0} 节有正文的章节 · 共 ${res.wordCount || 0} 字 · 统一用词 ${res.termsCount || 0} 条` : '')),
        h('span', { class: 'grow' }),
        h('button', { class: 'wd-btn wd-btn-sm', type: 'button', onClick: () => openTerminologyModal() }, '编辑统一用词…'),
      )
      let main
      if (!res) {
        main = h('div', { class: 'wd-lint-empty' }, loading ? '正在扫描全稿正文…' : (st && st.error ? `体检失败：${st.error}` : '还没有体检结果'))
      } else {
        const list = S.ui.textLintFilter === 'all' ? res.issues : res.issues.filter(x => x.category === S.ui.textLintFilter)
        if (!list.length) {
          main = h('div', { class: 'wd-lint-empty' }, S.ui.textLintFilter === 'all' ? '全稿未发现术语、标点或重复用字问题。' : '这一类没有问题。')
        } else {
          main = h('div', { class: 'wd-lint-modal-list' }, list.map(it => textLintIssueRow(it, false)))
        }
      }
      box.replaceChildren(h('div', { class: 'wd-lint-modal-inner' },
        h('div', { class: 'wd-form-hint', style: { marginBottom: '8px' } }, '检查术语不一致、标点与重复用字；点击条目可跳到正文定位。不调用 AI，不自动改稿。'),
        head, main))
    }

    /** 统一用词编辑弹窗：每行 = 统一术语 + 常见异体 / 误写（逗号分隔）+ 备注。opts.onSaved(list) 在保存成功后回调。 */
    function openTerminologyModal(opts) {
      if (!S.data.project) return
      const onSaved = opts && typeof opts.onSaved === 'function' ? opts.onSaved : null
      const draft = textLintTermsOfProject().map(t => ({ term: t.term, variants: t.variants.join('，'), note: t.note || '' }))
      const rows = h('div', { class: 'wd-term-rows' })
      const status = h('div', { class: 'wd-form-hint' })
      const addRow = (row) => {
        const r = row || { term: '', variants: '', note: '' }
        const inp = (val, ph, key, width) => h('input', { class: 'wd-input', type: 'text', value: val || '', placeholder: ph, style: { minWidth: width || '0' }, dataset: { termField: key } })
        const termIn = inp(r.term, '统一写法，如：翻译研究', 'term', '150px')
        const varIn = inp(r.variants, '要避免的写法，逗号分隔', 'variants')
        const noteIn = inp(r.note, '备注（可选）', 'note', '160px')
        const del = h('button', { class: 'wd-iconbtn', type: 'button', title: '删除这一条', 'aria-label': '删除这一条统一用词', onClick: () => rowEl.remove() }, ic('trash', 12))
        const rowEl = h('div', { class: 'wd-term-row' }, termIn, varIn, noteIn, del)
        rows.appendChild(rowEl)
        return termIn
      }
      draft.forEach(r => addRow(r))
      if (!draft.length) addRow(null)
      const addBtn = h('button', { class: 'wd-btn wd-btn-sm', type: 'button', style: { marginTop: '6px' }, onClick: () => { const el = addRow(null); try { el.focus() } catch { /* ignore */ } } }, ic('plus', 12), '添加一条')
      const saveBtn = h('button', { class: 'wd-btn wd-btn-primary', type: 'button' }, '保存统一用词')
      let modalOverlay = null
      saveBtn.addEventListener('click', async () => {
        const pid = S.data.project && S.data.project.id
        if (!pid) return
        const payload = []
        for (const rowEl of rows.querySelectorAll('.wd-term-row')) {
          const term = String((rowEl.querySelector('[data-term-field="term"]') || {}).value || '').trim()
          const variants = String((rowEl.querySelector('[data-term-field="variants"]') || {}).value || '').trim()
          const note = String((rowEl.querySelector('[data-term-field="note"]') || {}).value || '').trim()
          if (!term) continue
          payload.push({ term, variants, note })
        }
        saveBtn.disabled = true
        status.className = 'wd-form-hint'
        status.textContent = '正在保存…'
        try {
          const r = await saveTerminologyRequest(pid, payload)
          const top = topModal()
          if (!S.data.project || S.data.project.id !== pid) {
            if (modalOverlay && top && top.overlay === modalOverlay) closeModal(true)
            return
          }
          if (r && r.project) S.data.project = r.project
          else if (S.data.project) S.data.project.terminology = normalizeTerminology(payload)
          if (r && r.stats) S.data.stats = r.stats
          if (modalOverlay && top && top.overlay === modalOverlay) closeModal(true)
          S.cache.textLintState = null
          runTextLint()
          if (onSaved) {
            const nextTerms = r && r.project && r.project.terminology ? r.project.terminology : payload
            try { onSaved(Array.isArray(nextTerms) ? nextTerms : payload) } catch { /* ignore */ }
          }
          toast(`统一用词已保存（${payload.length} 条），已重新体检`)
        } catch (e) {
          const top = topModal()
          if (!S.data.project || S.data.project.id !== pid) {
            if (modalOverlay && top && top.overlay === modalOverlay) closeModal(true)
            return
          }
          status.className = 'wd-err-text'
          status.textContent = '保存失败：' + ((e && e.message) || String(e))
          saveBtn.disabled = false
        }
      })
      modalOverlay = showModal({
        title: '统一用词',
        width: 860,
        guard: true,
        content: h('div', null,
          h('div', { class: 'wd-form-hint', style: { marginBottom: '8px' } }, '每行一条：统一写法 + 要避免的写法；体检会提示，AI 写作时沿用。不会自动改稿。'),
          rows,
          addBtn,
          status,
        ),
        footer: [h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, '取消'), saveBtn],
      })
    }
