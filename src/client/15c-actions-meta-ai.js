    /* ───────────────────────── 批次 4：AI 生成项目摘要与关键词（只读预览 → 确认后写回 meta） ───────────────────────── */

    function metaKeywordsList(raw) {
      const seen = new Set()
      const out = []
      for (const piece of String(raw || '').split(/[;；,，、\n]+/)) {
        const kw = piece.replace(/^[\s"'“”‘’「」《》]+|[\s"'“”‘’「」《》]+$/g, '').trim()
        if (!kw) continue
        const k = kw.toLowerCase()
        if (seen.has(k)) continue
        seen.add(k)
        out.push(kw)
      }
      return out
    }

    function metaKindLabel(kind) {
      return kind === 'abstract' ? tr('settings.label42') : kind === 'keywords' ? tr('settings.label43') : tr('settings.abstractKeywords')
    }

    /** 打开生成预览弹窗：kind = 'both' | 'abstract' | 'keywords'。只读生成，点「采用」才 PATCH 写回项目 meta。 */
    function openMetaGenerateModal(kind = 'both', opts = {}) {
      if (!S.data.project) return
      const pid = S.data.project.id
      const k = ['abstract', 'keywords', 'both'].includes(kind) ? kind : 'both'
      const meta = (S.data.project && S.data.project.meta) || {}
      const model = S.ui.model && S.ui.model.provider && S.ui.model.model ? { provider: S.ui.model.provider, model: S.ui.model.model } : null
      let result = null
      let loading = true
      let error = ''
      let applying = false
      let aborted = false
      const host = h('div', { class: 'wd-meta-gen', dataset: { metaGenModal: k } })
      let footHost = null
      let closeOnDone = null

      const runGenerate = async () => {
        loading = true; error = ''; result = null
        paint()
        try {
          if (!model) throw new Error(tr('ai.noAIModelSelectedChoose'))
          const r = await api(`/projects/${pid}/meta/generate`, { method: 'POST', body: { kind: k, provider: model.provider, model: model.model } })
          if (aborted) return
          result = {
            abstract: String((r && r.abstract) || ''),
            keywords: Array.isArray(r && r.keywords) ? r.keywords : metaKeywordsList(r && r.meta && r.meta.keywords),
            constraints: (r && r.constraints) || {},
            context: (r && r.context) || {},
          }
          loading = false
          paint()
        } catch (e) {
          if (aborted) return
          loading = false
          error = (e && e.message) || String(e) || tr('ai.generationFailed')
          paint()
        }
      }

      const applyResult = async () => {
        if (!result || applying) return
        const absEl = host.querySelector('[data-meta-gen-abstract]')
        const kwEl = host.querySelector('[data-meta-gen-keywords]')
        const nextAbstract = k === 'keywords' ? '' : String((absEl ? absEl.value : result.abstract) || '').replace(/\s+/g, ' ').trim()
        const nextKeywords = k === 'abstract' ? [] : metaKeywordsList(kwEl ? kwEl.value : result.keywords.join('；'))
        if (k !== 'keywords' && !nextAbstract) { toast(tr('ai.abstractCannotBeEmptyEdit'), 'warn'); return }
        if (k !== 'abstract' && !nextKeywords.length) { toast(tr('ai.keepLeastOneKeyword'), 'warn'); return }
        const patch = {}
        if (k !== 'keywords') patch.abstract = nextAbstract.slice(0, 5000)
        if (k !== 'abstract') patch.keywords = nextKeywords.join('；').slice(0, 300)
        const oldAbs = String(meta.abstract || '').trim()
        const oldKws = metaKeywordsList(meta.keywords)
        const willOverwriteAbs = patch.abstract !== undefined && !!oldAbs && oldAbs !== patch.abstract
        const willOverwriteKw = patch.keywords !== undefined && oldKws.length && oldKws.join('；') !== patch.keywords
        if (opts.confirmOverwrite !== false && (willOverwriteAbs || willOverwriteKw)) {
          const parts = []
          if (willOverwriteAbs) parts.push(tr('settings.label42'))
          if (willOverwriteKw) parts.push(tr('settings.label43'))
          const ok = await confirmDialog({
            title: tr('ai.overwriteExistingTitle', { items: parts.join(tr('ai.metaAndSep')) }),
            message: tr('ai.overwriteExistingMsg', { items: parts.join(tr('ai.metaAndSep')) }),
            confirmText: tr('ai.overwriteUse'), cancelText: tr('ai.reviseAgain'),
          })
          if (!ok) return
        }
        applying = true
        paint()
        try {
          const r = await api(`/projects/${pid}`, { method: 'PATCH', body: { meta: patch } })
          const fresh = r && r.project
          if (fresh) {
            S.data.project = { ...S.data.project, ...fresh }
            if (Array.isArray(S.data.projects)) S.data.projects = S.data.projects.map(x => x && x.id === pid ? { ...x, ...fresh } : x)
          } else {
            S.data.project = { ...S.data.project, meta: { ...(S.data.project.meta || {}), ...patch } }
          }
          if (r && r.stats) S.data.stats = r.stats
          applying = false
          aborted = true
          closeModal(true)
          toast(tr('ai.adoptedKindToast', { kind: metaKindLabel(k) }))
          if (opts.reopenSettings !== false) {
            try { openSettingsPanel('project-info') } catch { /* ignore */ }
          } else if (rootEl && rootEl.querySelector('[data-region="body-checks"]')) {
            try { refreshChecksSurface() } catch { /* ignore */ }
          }
        } catch (e) {
          applying = false
          error = tr('review.saveFailed') + ((e && e.message) || String(e))
          paint()
        }
      }

      const paint = () => {
        host.innerHTML = ''
        if (loading) {
          host.appendChild(h('div', { class: 'wd-meta-gen-loading', dataset: { metaGenLoading: '1' } }, h('span', { class: 'wd-spin' }), tr('ai.readingBookToGenerateKind', { kind: metaKindLabel(k) })))
        } else if (error && !result) {
          host.appendChild(h('div', { class: 'wd-meta-gen-err', dataset: { metaGenError: '1' } }, ic('warn', 15), h('span', null, error)))
        } else if (result) {
          const c = result.constraints || {}
          const ctx = result.context || {}
          const info = k === 'both' ? tr('ai.metaInfoBoth', { chapters: ctx.chapters || 0, chars: ctx.corpusChars || 0 })
            : k === 'keywords' ? tr('ai.metaInfoKeywords', { chapters: ctx.chapters || 0, min: c.keywordsMin || 3, max: c.keywordsMax || 5 })
              : tr('ai.metaInfoAbstract', { chapters: ctx.chapters || 0, min: c.abstractMin || 150, max: c.abstractMax || 300 })
          host.appendChild(h('div', { class: 'wd-meta-gen-lead', dataset: { metaGenInfo: '1' } }, ((info) + tr('ai.generatedResultsAreDraftsOnly'))))
          if (error) host.appendChild(h('div', { class: 'wd-meta-gen-err' }, ic('warn', 14), h('span', null, error)))
          if (k !== 'keywords') {
            const abs = h('textarea', { class: 'wd-textarea wd-meta-gen-abstract', rows: 6, dataset: { metaGenAbstract: '1' }, placeholder: tr('ai.abstract') })
            abs.value = result.abstract || ''
            host.appendChild(h('div', { class: 'wd-set-field' },
              h('label', null, tr('settings.label42'), h('span', { class: 'wd-meta-gen-count', dataset: { metaGenAbstractCount: '1' } }, (tr('rich.words', { v: (abs.value.length) })))),
              abs,
            ))
            abs.addEventListener('input', () => {
              const cnt = host.querySelector('[data-meta-gen-abstract-count]')
              if (cnt) cnt.textContent = (tr('rich.words', { v: (String(abs.value || '').trim().length) }))
            })
          }
          if (k !== 'abstract') {
            const kw = h('input', { class: 'wd-input wd-meta-gen-keywords', dataset: { metaGenKeywords: '1' }, placeholder: tr('ai.separateMultipleKeywords') })
            kw.value = (result.keywords || []).join('；')
            host.appendChild(h('div', { class: 'wd-set-field' },
              h('label', null, tr('settings.label43'), h('span', { class: 'wd-meta-gen-count', dataset: { metaGenKeywordsCount: '1' } }, (tr('ai.message2', { v: (metaKeywordsList(kw.value).length) })))),
              kw,
            ))
            kw.addEventListener('input', () => {
              const cnt = host.querySelector('[data-meta-gen-keywords-count]')
              if (cnt) cnt.textContent = (tr('ai.message2', { v: (metaKeywordsList(kw.value).length) }))
            })
          }
        }
        if (footHost) {
          footHost.innerHTML = ''
          const retry = h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { metaGenRetry: '1' }, onClick: () => { runGenerate() } }, ic('refresh', 13), result ? tr('editor.regenerate') : tr('ai.retry'))
          const cancel = h('button', { class: 'wd-btn', type: 'button', dataset: { metaGenCancel: '1' }, onClick: () => { aborted = true; closeModal(true); if (opts.reopenSettings !== false) { try { openSettingsPanel('project-info') } catch { /* ignore */ } } } }, tr('common.cancel'))
          const adopt = h('button', { class: 'wd-btn wd-btn-primary', type: 'button', dataset: { metaGenApply: '1' }, disabled: !result || applying, onClick: () => { void applyResult() } }, applying ? tr('lib.detail.saving') : (k === 'keywords' ? tr('ai.useKeywords') : k === 'abstract' ? tr('ai.useAbstract') : tr('ai.useAbstractKeywords')))
          appendChildren(footHost, [retry, h('span', { class: 'grow' }), cancel, adopt])
        }
      }

      footHost = h('div', { class: 'wd-meta-gen-foot' })
      paint()
      try { closeModal(true) } catch { /* ignore */ }
      showModal({
        title: tr('ai.generateKindTitle', { kind: metaKindLabel(k) }),
        width: 640,
        content: host,
        footer: [footHost],
        onClose: () => { aborted = true; closeOnDone && closeOnDone() },
      })
      void runGenerate()
    }
