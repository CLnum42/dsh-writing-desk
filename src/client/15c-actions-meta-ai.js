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
      return kind === 'abstract' ? '摘要' : kind === 'keywords' ? '关键词' : '摘要与关键词'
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
          if (!model) throw new Error('还没有选择 AI 模型：请先在顶栏选择模型再生成')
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
          error = (e && e.message) || String(e) || '生成失败'
          paint()
        }
      }

      const applyResult = async () => {
        if (!result || applying) return
        const absEl = host.querySelector('[data-meta-gen-abstract]')
        const kwEl = host.querySelector('[data-meta-gen-keywords]')
        const nextAbstract = k === 'keywords' ? '' : String((absEl ? absEl.value : result.abstract) || '').replace(/\s+/g, ' ').trim()
        const nextKeywords = k === 'abstract' ? [] : metaKeywordsList(kwEl ? kwEl.value : result.keywords.join('；'))
        if (k !== 'keywords' && !nextAbstract) { toast('摘要不能为空：可以手动编辑后再采用', 'warn'); return }
        if (k !== 'abstract' && !nextKeywords.length) { toast('至少保留一个关键词', 'warn'); return }
        const patch = {}
        if (k !== 'keywords') patch.abstract = nextAbstract.slice(0, 5000)
        if (k !== 'abstract') patch.keywords = nextKeywords.join('；').slice(0, 300)
        const oldAbs = String(meta.abstract || '').trim()
        const oldKws = metaKeywordsList(meta.keywords)
        const willOverwriteAbs = patch.abstract !== undefined && !!oldAbs && oldAbs !== patch.abstract
        const willOverwriteKw = patch.keywords !== undefined && oldKws.length && oldKws.join('；') !== patch.keywords
        if (opts.confirmOverwrite !== false && (willOverwriteAbs || willOverwriteKw)) {
          const parts = []
          if (willOverwriteAbs) parts.push('摘要')
          if (willOverwriteKw) parts.push('关键词')
          const ok = await confirmDialog({
            title: `覆盖现有${parts.join('与')}？`,
            message: `项目信息里已经有${parts.join('与')}。采用这次生成的内容会覆盖原有文字（可在覆盖后继续手动编辑或重新生成）。`,
            confirmText: '覆盖并采用', cancelText: '再改改',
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
          toast(`已采用 AI 生成的${metaKindLabel(k)}`)
          if (opts.reopenSettings !== false && typeof openSettingsPanel === 'function') {
            try { openSettingsPanel('project-info') } catch { /* ignore */ }
          } else if (rootEl && rootEl.querySelector('[data-region="body-checks"]') && typeof refreshRegion === 'function') {
            try { refreshRegion('body-checks') } catch { /* ignore */ }
          }
        } catch (e) {
          applying = false
          error = '保存失败：' + ((e && e.message) || String(e))
          paint()
        }
      }

      const paint = () => {
        host.innerHTML = ''
        if (loading) {
          host.appendChild(h('div', { class: 'wd-meta-gen-loading', dataset: { metaGenLoading: '1' } }, h('span', { class: 'wd-spin' }), `正在读全书内容生成${metaKindLabel(k)}…`))
        } else if (error && !result) {
          host.appendChild(h('div', { class: 'wd-meta-gen-err', dataset: { metaGenError: '1' } }, ic('warn', 15), h('span', null, error)))
        } else if (result) {
          const c = result.constraints || {}
          const ctx = result.context || {}
          const info = k === 'both' ? `${ctx.chapters || 0} 个章节 · 取材 ${ctx.corpusChars || 0} 字`
            : k === 'keywords' ? `${ctx.chapters || 0} 个章节 · 建议 ${c.keywordsMin || 3}–${c.keywordsMax || 5} 个`
              : `${ctx.chapters || 0} 个章节 · 建议 ${c.abstractMin || 150}–${c.abstractMax || 300} 字`
          host.appendChild(h('div', { class: 'wd-meta-gen-lead', dataset: { metaGenInfo: '1' } }, info + '。生成结果只作草稿：可以直接修改，点「采用」才会写回项目信息。'))
          if (error) host.appendChild(h('div', { class: 'wd-meta-gen-err' }, ic('warn', 14), h('span', null, error)))
          if (k !== 'keywords') {
            const abs = h('textarea', { class: 'wd-textarea wd-meta-gen-abstract', rows: 6, dataset: { metaGenAbstract: '1' }, placeholder: '摘要…' })
            abs.value = result.abstract || ''
            host.appendChild(h('div', { class: 'wd-set-field' },
              h('label', null, '摘要', h('span', { class: 'wd-meta-gen-count', dataset: { metaGenAbstractCount: '1' } }, `${abs.value.length} 字`)),
              abs,
            ))
            abs.addEventListener('input', () => {
              const cnt = host.querySelector('[data-meta-gen-abstract-count]')
              if (cnt) cnt.textContent = `${String(abs.value || '').trim().length} 字`
            })
          }
          if (k !== 'abstract') {
            const kw = h('input', { class: 'wd-input wd-meta-gen-keywords', dataset: { metaGenKeywords: '1' }, placeholder: '多个关键词用「；」分隔' })
            kw.value = (result.keywords || []).join('；')
            host.appendChild(h('div', { class: 'wd-set-field' },
              h('label', null, '关键词', h('span', { class: 'wd-meta-gen-count', dataset: { metaGenKeywordsCount: '1' } }, `${metaKeywordsList(kw.value).length} 个`)),
              kw,
            ))
            kw.addEventListener('input', () => {
              const cnt = host.querySelector('[data-meta-gen-keywords-count]')
              if (cnt) cnt.textContent = `${metaKeywordsList(kw.value).length} 个`
            })
          }
        }
        if (footHost) {
          footHost.innerHTML = ''
          const retry = h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { metaGenRetry: '1' }, onClick: () => { runGenerate() } }, ic('refresh', 13), result ? '重新生成' : '重试')
          const cancel = h('button', { class: 'wd-btn', type: 'button', dataset: { metaGenCancel: '1' }, onClick: () => { aborted = true; closeModal(true); if (opts.reopenSettings !== false && typeof openSettingsPanel === 'function') { try { openSettingsPanel('project-info') } catch { /* ignore */ } } } }, '取消')
          const adopt = h('button', { class: 'wd-btn wd-btn-primary', type: 'button', dataset: { metaGenApply: '1' }, disabled: !result || applying, onClick: () => { void applyResult() } }, applying ? '正在保存…' : (k === 'keywords' ? '采用关键词' : k === 'abstract' ? '采用摘要' : '采用摘要与关键词'))
          appendChildren(footHost, [retry, h('span', { class: 'grow' }), cancel, adopt])
        }
      }

      footHost = h('div', { class: 'wd-meta-gen-foot' })
      paint()
      try { if (typeof closeModal === 'function') closeModal(true) } catch { /* ignore */ }
      showModal({
        title: `AI 生成${metaKindLabel(k)}`,
        width: 640,
        content: host,
        footer: [footHost],
        onClose: () => { aborted = true; closeOnDone && closeOnDone() },
      })
      void runGenerate()
    }
