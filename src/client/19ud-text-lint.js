    /* ───────────────────────── 本机文字体检 + 统一用词（#5 第二批） ─────────────────────────
     *
     * 只读、不调用 AI：POST /projects/:id/lint 逐章扫描「术语不一致 / 中文标点 / 常见重复用字」。
     * 项目总览「规范检查」页签右列显示体检摘要与 Top 问题，点击可定位（④ 留全稿 / ③ 跳章节并选中对应文字）；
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
      try { refreshChecksSurface() } catch { /* ignore */ }
    }

    /** 运行本机体检（force 时即使已有结果也重跑）。完成后刷新 ④ 检查页与已打开的弹窗。 */
    function runTextLint() {
      if (!S.data.project || S.ui.view !== 'project') return Promise.resolve(null)
      const pid = S.data.project.id
      const prev = textLintCurrent()
      S.cache.textLintState = { projectId: pid, loading: true, result: prev ? prev.result : null, rawResult: prev ? (prev.rawResult || prev.result || null) : null, error: '' }
      const paint = () => {
        try { if (S.transient.textLintModalBody) paintTextLintModal() } catch { /* ignore */ }
        try { if (S.ui.view === 'project') refreshChecksSurface() } catch { /* ignore */ }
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
      if (!S.data.project || S.ui.view !== 'project') return
      runTextLint()
    }

    /** 跳到某条体检问题所在的章节并选中问题文字（复用命令面板的正文定位）。 */
    function jumpToTextLintIssue(issue) {
      if (!issue || !issue.chapterId) return
      { try { dismissChecksUi() } catch { /* ignore */ } }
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
        title: (chap ? tr('review.lintTipJumpLine', { chap, problem: issue.problem || '' }) : String(issue.problem || '')) + (issue.suggestion ? '\n' + tr('review.suggestionLine', { suggestion: issue.suggestion }) : ''),
        onClick: () => jumpToTextLintIssue(issue),
      },
        h('span', { class: 'wd-lint-row-top' },
          h('span', { class: 'wd-lint-tag is-' + (issue.category || 'typo') }, issue.category === 'terminology' ? tr('review.catTerminology') : issue.category === 'punctuation' ? tr('review.catPunctuation') : issue.category === 'typo' ? tr('review.catTypo') : (issue.categoryLabel || tr('review.issue'))),
          chap ? h('span', { class: 'wd-lint-chap' }, chap) : null,
          h('span', { class: 'wd-lint-match' }, issue.match ? tr('review.quotedMatch', { text: issue.match }) : ''),
        ),
        h('span', { class: 'wd-lint-problem' }, issue.problem),
        issue.suggestion ? h('span', { class: 'wd-lint-suggest' }, '→ ' + issue.suggestion) : null,
        issue.quote && !compact ? h('span', { class: 'wd-lint-quote' }, issue.quote) : null,
      )
    }

    /** 项目总览「规范检查」页签右列的本机体检块。 */
    function renderTextHealthBlock() {
      if (!S.data.project) return null
      ensureTextLintLoaded()
      const st = textLintCurrent()
      const res = textLintVisibleResult()
      const loading = !!(st && st.loading)
      const termsCount = res && typeof res.termsCount === 'number' ? res.termsCount : textLintTermsOfProject().length
      const head = h('div', { class: 'wd-side-section-h wd-lint-head' },
        ic('check', 12),
        h('span', null, tr('settings.localTextLint')),
        res ? h('span', { class: 'wd-side-count' + (res.total ? ' is-warn' : '') }, String(res.total || 0)) : null,
        h('span', { class: 'grow' }),
        h('button', { class: 'wd-linkbtn', type: 'button', title: tr('review.managePreferredTermsUnifyTerminology'), onClick: () => openTerminologyModal() }, (termsCount ? tr('review.manageTermsWithCount', { n: termsCount }) : tr('review.manageTerms'))),
        h('button', { class: 'wd-linkbtn', type: 'button', disabled: loading, title: tr('review.rerunLocalCheckReadOnly'), onClick: () => runTextLint() }, loading ? tr('review.checking2') : tr('review.recheck')),
      )
      const kids = [head]
      if (st && st.error) {
        kids.push(h('div', { class: 'wd-side-issues-list' }, h('div', { class: 'wd-side-issue' }, tr('review.lintFailedMsg', { error: st.error }))))
      } else if (!res) {
        kids.push(h('div', { class: 'wd-lint-hint' }, loading ? tr('review.checkingManuscriptBodyTermsPunctuation') : tr('review.readOnlyLintCheckRuns')))
      } else if (!res.total) {
        kids.push(h('div', { class: 'wd-side-ok' }, ic('check', 12), h('span', null,
          termsCount ? tr('review.noTermInconsistenciesPunctuationIssues') : tr('review.noPunctuationRepeatedCharacterIssues'))))
      } else {
        const top = res.issues.slice(0, 4)
        kids.push(h('div', { class: 'wd-side-issues-list wd-lint-list' }, top.map(it => textLintIssueRow(it, true))))
        if (res.issues.length > top.length) {
          kids.push(h('div', { class: 'wd-lint-more' },
            h('button', { class: 'wd-linkbtn', type: 'button', onClick: () => openTextLintModal() }, (tr('editor.viewAll', { v: (res.issues.length) }))),
            h('span', { class: 'wd-lint-more-hint' }, tr('review.lintCountsLine', { terminology: res.counts.terminology || 0, punctuation: res.counts.punctuation || 0, typo: res.counts.typo || 0 })),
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
        title: tr('settings.localTextLint'),
        width: 820,
        content: box,
        footer: [
          h('button', { class: 'wd-btn', type: 'button', onClick: () => openTerminologyModal() }, tr('review.managePreferredTerms')),
          h('button', { class: 'wd-btn wd-btn-primary', type: 'button', onClick: () => { runTextLint(); } }, ic('refresh', 13), tr('review.recheck')),
          h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, tr('modal.gotIt')),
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
      const seg = h('div', { class: 'wd-seg', role: 'group', 'aria-label': tr('review.filterIssuesCategory') })
      const counts = (res && res.counts) || {}
      const defs = [['all', `${tr('review.filterAll')} ${res ? res.total : 0}`], ['terminology', `${tr('review.filterTerminology')} ${counts.terminology || 0}`], ['punctuation', `${tr('review.filterPunctuation')} ${counts.punctuation || 0}`], ['typo', `${tr('review.filterTypo')} ${counts.typo || 0}`]]
      for (const [k, label] of defs) {
        seg.appendChild(h('button', {
          class: 'wd-seg-btn' + (S.ui.textLintFilter === k ? ' on' : ''), type: 'button', 'aria-pressed': S.ui.textLintFilter === k ? 'true' : 'false',
          onClick: () => { S.ui.textLintFilter = k; paintTextLintModal() },
        }, label))
      }
      const head = h('div', { class: 'wd-lint-modal-head' },
        seg,
        h('span', { class: 'wd-form-hint' }, loading ? tr('review.checking') : (res ? tr('review.checkedSectionsBodyTextWords', { n: res.checkedChapters || 0, words: res.wordCount || 0, count: res.termsCount || 0 }) : '')),
        h('span', { class: 'grow' }),
        h('button', { class: 'wd-btn wd-btn-sm', type: 'button', onClick: () => openTerminologyModal() }, tr('review.editPreferredTerms')),
      )
      let main
      if (!res) {
        main = h('div', { class: 'wd-lint-empty' }, (loading ? (tr('review.scanningManuscriptBody')) : ((st && st.error ? tr('review.lintFailedMsg', { error: st.error }) : tr('review.noCheckResultsYet')))))
      } else {
        const list = S.ui.textLintFilter === 'all' ? res.issues : res.issues.filter(x => x.category === S.ui.textLintFilter)
        if (!list.length) {
          main = h('div', { class: 'wd-lint-empty' }, S.ui.textLintFilter === 'all' ? tr('review.noTerminologyPunctuationRepeatedCharacter') : tr('review.noIssuesThisCategory'))
        } else {
          main = h('div', { class: 'wd-lint-modal-list' }, list.map(it => textLintIssueRow(it, false)))
        }
      }
      box.replaceChildren(h('div', { class: 'wd-lint-modal-inner' },
        h('div', { class: 'wd-form-hint', style: { marginBottom: '8px' } }, tr('review.checksTerminologyInconsistencyPunctuationRepeated')),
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
        const termIn = inp(r.term, tr('review.consistentSpellingEGTranslation'), 'term', '150px')
        const varIn = inp(r.variants, tr('review.patternsAvoidCommaSeparated'), 'variants')
        const noteIn = inp(r.note, tr('review.notesOptional'), 'note', '160px')
        const del = h('button', { class: 'wd-iconbtn', type: 'button', title: tr('review.deleteThisEntry'), 'aria-label': tr('review.deleteThisPreferredSpelling'), onClick: () => rowEl.remove() }, ic('trash', 12))
        const rowEl = h('div', { class: 'wd-term-row' }, termIn, varIn, noteIn, del)
        rows.appendChild(rowEl)
        return termIn
      }
      draft.forEach(r => addRow(r))
      if (!draft.length) addRow(null)
      const addBtn = h('button', { class: 'wd-btn wd-btn-sm', type: 'button', style: { marginTop: '6px' }, onClick: () => { const el = addRow(null); try { el.focus() } catch { /* ignore */ } } }, ic('plus', 12), tr('review.addEntry'))
      const saveBtn = h('button', { class: 'wd-btn wd-btn-primary', type: 'button' }, tr('review.savePreferredTerms'))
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
        status.textContent = tr('lib.detail.saving')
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
          toast(tr('review.termsSavedRechecked', { n: payload.length }))
        } catch (e) {
          const top = topModal()
          if (!S.data.project || S.data.project.id !== pid) {
            if (modalOverlay && top && top.overlay === modalOverlay) closeModal(true)
            return
          }
          status.className = 'wd-err-text'
          status.textContent = (tr('review.saveFailed') + (((e && e.message) || String(e))))
          saveBtn.disabled = false
        }
      })
      modalOverlay = showModal({
        title: tr('settings.label18'),
        width: 860,
        guard: true,
        content: h('div', null,
          h('div', { class: 'wd-form-hint', style: { marginBottom: '8px' } }, tr('review.onePerLinePreferredSpelling')),
          rows,
          addBtn,
          status,
        ),
        footer: [h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, tr('common.cancel')), saveBtn],
      })
    }
