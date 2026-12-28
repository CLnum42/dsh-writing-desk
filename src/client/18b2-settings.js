      /* 批次 R4：项目设置与 AI 偏好共用 PATCH 骨架；差异由 opts 保留。 */
      /**
       * 项目 PATCH 共用骨架：只提交当前字段；成功后回写 S.data.project / projects。
       * opts 保留项目设置与 AI 偏好两处差异：统计、标题同步、topbar 刷新、默认提示与失败文案。
       */
      async function patchProjectFields(body, okText, opts = {}) {
        const cur = S.data.project
        if (!cur) return false
        try {
          const r = await api(`/projects/${cur.id}`, { method: 'PATCH', body })
          const fresh = r && r.project
          if (fresh) {
            S.data.project = { ...S.data.project, ...fresh }
            if (Array.isArray(S.data.projects)) S.data.projects = S.data.projects.map(x => x && x.id === cur.id ? { ...x, ...fresh } : x)
          }
          if (opts.updateStats && r && r.stats) S.data.stats = r.stats
          if (opts.syncTitle !== false && (Object.prototype.hasOwnProperty.call(body, 'name') || Object.prototype.hasOwnProperty.call(body, 'subtitle'))) syncProjectTitleDom()
          noteSaved(okText || opts.defaultOkText || '项目设置已保存')
          if (opts.refreshTopbar) { try { refreshRegion('topbar') } catch { /* ignore */ } }
          return true
        } catch (err) {
          setStatus((err && err.message) || opts.failText || '保存项目设置失败', 'wd-err-text')
          return false
        }
      }

      function buildProjectInfo() {
        const frag = h('div')
        const proj = S.data.project
        if (!proj) return h('div', { class: 'wd-data-note' }, '当前没有打开写作项目。请先进入项目再查看项目信息。')
        const archived = !!proj.archivedAt
        const meta = proj.meta || {}
        const mkInput = (value, placeholder, dataset, extra = {}) => h('input', { class: 'wd-input', value: value || '', placeholder: placeholder || '', dataset, disabled: archived, ...extra })

        // 局部 PATCH：只提交当前字段；成功后回写 S.data.project / 统计 / 标题。
        async function patchProject(body, msg) {
          return patchProjectFields(body, msg, { updateStats: true })
        }

        const nameIn = mkInput(proj.name, '', { projectNameInput: '1' })
        nameIn.style.width = '100%'
        wireText(nameIn, v => {
          const val = String(v || '').trim()
          if (!val) { setStatus('题名不能为空', 'wd-err-text'); nameIn.value = S.data.project.name || ''; return false }
          if (val === (S.data.project.name || '')) return false
          return patchProject({ name: val }, '项目设置已保存')
        }, { delay: 500 })
        const subIn = mkInput(proj.subtitle, '可选', { projectSubtitleInput: '1' })
        wireText(subIn, v => patchProject({ subtitle: String(v || '').trim() }, '项目设置已保存'))
        const authorIn = mkInput(meta.author, '如：陈林', { projectAuthorInput: '1' })
        wireText(authorIn, v => patchProject({ meta: { author: String(v || '').trim() } }, '项目设置已保存'))
        const affIn = mkInput(meta.affiliation, '如：西南交通大学外国语学院', { projectAffiliationInput: '1' })
        wireText(affIn, v => patchProject({ meta: { affiliation: String(v || '').trim() } }, '项目设置已保存'))
        // #2 关键词 chip 输入：回车 / 逗号 / 分号 / 失焦添加，点 × 移除；底层仍存成「；」分隔字符串（与导出、现有检查兼容）
        let kwList = (metaKeywordsList(meta.keywords))
        const kwChips = h('div', { class: 'wd-kw-chips', dataset: { projectKeywordsChips: '1' } })
        const kwIn = mkInput('', '输入关键词后回车添加…', { projectKeywordsInput: '1' })
        kwIn.className = 'wd-input wd-kw-entry'
        kwIn.disabled = archived
        const paintKwChips = () => {
          kwChips.innerHTML = ''
          for (const kw of kwList) {
            const x = h('button', { class: 'wd-kw-x', type: 'button', title: '移除这个关键词', 'aria-label': '移除关键词 ' + kw, disabled: archived, dataset: { projectKeywordRemove: kw }, onClick: () => { kwList = kwList.filter(k => k !== kw); paintKwChips(); void commitKw() } }, '×')
            kwChips.appendChild(h('span', { class: 'wd-kw-chip', dataset: { projectKeywordChip: kw } }, h('span', null, kw), x))
          }
          if (!kwList.length) kwChips.appendChild(h('span', { class: 'wd-kw-empty' }, '还没有关键词'))
        }
        const commitKw = async () => {
          const val = kwList.join('；')
          if (val === String((S.data.project && S.data.project.meta && S.data.project.meta.keywords) || '')) return
          return patchProject({ meta: { keywords: val } }, '项目设置已保存')
        }
        const addKwFromInput = () => {
          const raw = String(kwIn.value || '')
          const pieces = (metaKeywordsList(raw))
          let changed = false
          for (const kw of pieces) {
            if (!kw) continue
            if (kwList.some(k => k.toLowerCase() === kw.toLowerCase())) continue
            if (kwList.length >= 12) { toast('关键词最多 12 个', 'warn'); break }
            kwList.push(kw.slice(0, 24)); changed = true
          }
          kwIn.value = ''
          if (changed) { paintKwChips(); void commitKw() }
        }
        kwIn.addEventListener('keydown', e => {
          if (!e) return
          if (!e.isComposing && (e.key === 'Enter' || e.key === ',' || e.key === '，' || e.key === ';' || e.key === '；')) { e.preventDefault(); addKwFromInput() }
          else if (e.key === 'Backspace' && !String(kwIn.value || '').trim() && kwList.length) { kwList = kwList.slice(0, -1); paintKwChips(); void commitKw() }
        })
        kwIn.addEventListener('blur', () => { if (String(kwIn.value || '').trim()) addKwFromInput() })
        paintKwChips()
        const absIn = h('textarea', { class: 'wd-textarea wd-project-abstract', rows: '5', placeholder: '可手动撰写，或点右上「AI 生成」根据全书内容生成草稿后修改…', dataset: { projectAbstractInput: '1' }, disabled: archived })
        absIn.value = String(meta.abstract || '')
        wireText(absIn, v => patchProject({ meta: { abstract: String(v || '').trim() } }, '项目设置已保存'), { delay: 600 })
        const mkAiMeta = (kind, label) => h('button', {
          class: 'wd-btn wd-btn-sm wd-meta-ai-btn', type: 'button', dataset: { metaGenerate: kind }, disabled: archived,
          title: kind === 'abstract' ? 'AI 通读章节与正文，生成摘要草稿（先预览，确认后才写回）' : kind === 'keywords' ? 'AI 根据题名、章节与正文提炼关键词草稿（先预览，确认后才写回）' : 'AI 通读章节与正文，一次生成摘要与关键词草稿（先预览，确认后才写回）',
          onClick: () => openMetaGenerateModal(kind, { reopenSettings: true }),
        }, ic('spark', 13), label)
        const fundIn = mkInput(meta.funding, '可选：基金项目名称与编号', { projectFundingInput: '1' })
        wireText(fundIn, v => patchProject({ meta: { funding: String(v || '').trim() } }, '项目设置已保存'))
        const dueIn = mkInput(meta.dueDate, '', { projectDueDateInput: '1' }, { type: 'date' })
        wireText(dueIn, v => patchProject({ meta: { dueDate: String(v || '').trim() } }, '项目设置已保存'))
        const targetIn = h('input', { class: 'wd-input wd-input-num', type: 'number', min: '0', step: '1000', value: String(Number(meta.projectTargetWords) || 0), dataset: { projectTargetWordsInput: '1' }, disabled: archived })
        targetIn.style.maxWidth = '180px'
        wireNumber(targetIn, v => patchProject({ meta: { projectTargetWords: Math.max(0, Number(v) || 0) } }, '项目设置已保存'), { min: 0, max: 50000000, fallback: 0 })
        const kindSel = h('select', { class: 'wd-input', dataset: { projectDocKindSel: '1' }, disabled: archived },
          h('option', { value: '' }, '未指定'),
          h('option', { value: '学术论文' }, '学术论文（中文 / 英文期刊）'),
          h('option', { value: '学术专著' }, '学术专著'),
          h('option', { value: '基金申报书' }, '基金申报书 / 课题申报'),
          h('option', { value: '研究报告' }, '研究报告'),
          h('option', { value: '学位论文' }, '学位论文'),
          h('option', { value: '其他' }, '其他'),
        )
        kindSel.value = ['', '学术论文', '学术专著', '基金申报书', '研究报告', '学位论文', '其他'].includes(meta.docKind || '') ? (meta.docKind || '') : ''
        kindSel.addEventListener('change', () => patchProject({ meta: { docKind: kindSel.value } }, '项目设置已保存'))
        const styleSel = h('select', { class: 'wd-input', disabled: archived },
          h('option', { value: 'gb7714' }, 'GB/T 7714-2015（顺序编码制）'),
          h('option', { value: 'apa' }, 'APA 7'),
        )
        styleSel.value = proj.citationStyle || 'gb7714'
        styleSel.addEventListener('change', () => patchProject({ citationStyle: styleSel.value }, '项目设置已保存'))
        const includeChk = sw(!!proj.zotero?.includeSubcollections, { projectIncludeSubcollections: '1' }, '同步时包含 Zotero 子集合中的文献')
        includeChk.disabled = archived
        includeChk.addEventListener('change', () => patchProject({ includeSubcollections: !!includeChk.checked }, '项目设置已保存'))
        const importantChk = sw(proj.important === true, { projectImportant: '1' }, '标记为重要项目')
        importantChk.disabled = archived
        importantChk.addEventListener('change', () => patchProject({ important: !!importantChk.checked }, '项目设置已保存'))

        if (archived) frag.appendChild(h('div', { class: 'wd-data-note' }, ic('archive', 14), h('span', null, '此项目已归档，当前为只读；取消归档后可恢复编辑。')))
        frag.appendChild(sec('题名与作者', [
          h('div', { class: 'wd-set-field' }, h('label', null, '题名（同时是项目名称）'), nameIn),
          h('div', { class: 'wd-set-field' }, h('label', null, '副标题（可选）'), subIn),
          h('div', { class: 'wd-set-grid2' },
            h('div', { class: 'wd-set-field' }, h('label', null, '作者'), authorIn),
            h('div', { class: 'wd-set-field' }, h('label', null, '机构 / 单位'), affIn),
          ),
        ]))
        frag.appendChild(sec('摘要与关键词', [
          h('div', { class: 'wd-set-field' },
            h('label', { class: 'wd-meta-field-label' }, h('span', null, '摘要'),
              h('span', { class: 'wd-meta-ai-acts' },
                mkAiMeta('both', 'AI 生成摘要与关键词'),
                mkAiMeta('abstract', '只生成摘要'),
              )),
            absIn,
            h('div', { class: 'wd-set-row-d' }, '用于导出前置部分与规范检查；AI 只给草稿，采用前可修改。'),
          ),
          h('div', { class: 'wd-set-field' },
            h('label', { class: 'wd-meta-field-label' }, h('span', null, '关键词 / 主题词'),
              h('span', { class: 'wd-meta-ai-acts' }, mkAiMeta('keywords', 'AI 生成关键词')),
            ),
            h('div', { class: 'wd-kw-editor' }, kwChips, kwIn),
            h('div', { class: 'wd-set-row-d' }, '回车或逗号添加，点 × 移除；建议 3–5 个，每个 2–8 个字。'),
          ),
        ]))
        frag.appendChild(sec('文体与目标', [
          h('div', { class: 'wd-set-grid2' },
            h('div', { class: 'wd-set-field' }, h('label', null, '文体 / 写作类型'), kindSel),
            h('div', { class: 'wd-set-field' }, h('label', null, '全书目标字数'), targetIn),
          ),
          h('div', { class: 'wd-set-field' }, h('label', null, '基金 / 项目资助（可选）'), fundIn),
        ]))
        const curMeanings = proj.colorMeanings && typeof proj.colorMeanings === 'object' ? proj.colorMeanings : {}
        const meaningInputs = MATERIAL_COLOR_MEANING_PALETTE.map(({ hex, label }) => {
          const inp = mkInput(curMeanings[hex] || '', '可选：一句含义，如 核心证据 / 待核对（最多 40 字）', { projectColorMeaningInput: '1', colorHex: hex }, { maxlength: '40' })
          wireText(inp, v => {
            const next = { ...(S.data.project && S.data.project.colorMeanings || {}) }
            const val = String(v || '').trim().slice(0, 40)
            if (val) next[hex] = val
            else delete next[hex]
            return patchProject({ colorMeanings: next }, '颜色含义已保存')
          }, { delay: 500 })
          return h('div', { class: 'wd-set-field', dataset: { colorMeaningRow: hex } },
            h('label', { class: 'wd-color-meaning-label' }, colorSwatch(hex, 10), label), inp)
        })
        frag.appendChild(sec('批注颜色含义（可选）', [
          h('div', { class: 'wd-set-row-d' }, '给 5 种常用批注颜色各写一句含义（可不填）；写了的颜色会在助手素材选择器里显示含义并作为筛选提示，只做提示、不改变批注本身。'),
          h('div', { class: 'wd-set-grid2' }, ...meaningInputs),
        ]))
        frag.appendChild(sec('计划与体例', [
          h('div', { class: 'wd-set-grid2' },
            h('div', { class: 'wd-set-field' }, h('label', null, '计划完成日期'), dueIn),
            h('div', { class: 'wd-set-field' }, h('label', null, '默认引用样式'), styleSel),
          ),
          row('同步时包含 Zotero 子集合中的文献', '', includeChk, 'project-info.includeSubcollections'),
          row('标记为重要项目', '', importantChk, 'project-info.important'),
        ]))

        const syncBtn = h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { projectSyncNowBtn: '1' }, disabled: archived, onClick: async e => {
          const btn = e.currentTarget
          btn.disabled = true
          setStatus('正在同步 Zotero 文献…')
          try {
            const r = await api(`/projects/${proj.id}/sync`, { method: 'POST', body: {} })
            S.data.refs = r.refs || []
            S.data.project.lastSyncAt = r.lastSyncAt
            setStatus(`已同步 ${r.count} 条文献`, 'wd-ok-text')
            toast(`已同步 ${r.count} 条文献`)
          } catch (err) {
            setStatus('同步失败：' + ((err && err.message) || '未知错误'), 'wd-err-text')
          }
          btn.disabled = false
        } }, ic('refresh', 13), '立即同步文献')

        let zChecking = false
        const zInfo = h('div', { class: 'wd-zotero-info' })
        const zCard = h('div', { class: 'wd-zotero-card', dataset: { zoteroConnRow: '1', zoteroStatus: 'pending' } }, zInfo)
        const paintZoteroConn = () => {
          const hh = S.data.health, pending = zChecking || (!hh && S.transient.healthPending), ok = !!(hh && hh.zotero)
          const st = pending ? 'pending' : ok ? 'ok' : 'off'
          const label = pending ? '正在检查 Zotero MCP…' : ok ? 'Zotero MCP 已连接' : 'Zotero MCP 未连接'
          const detail = pending ? '正在确认本地服务状态' : ok ? '本地服务 127.0.0.1:23120，可创建项目并同步文献' : '未检测到本地服务 127.0.0.1:23120' + (hh && hh.error ? '（' + hh.error + '）' : '') + '；请确认 Zotero 与 Zotero MCP 插件正在运行'
          zInfo.innerHTML = ''
          zInfo.appendChild(h('span', { class: 'wd-zotero-dot', 'aria-hidden': 'true' }))
          zInfo.appendChild(h('div', { class: 'wd-zotero-main' }, h('div', { class: 'wd-zotero-title' }, label), h('div', { class: 'wd-zotero-sub' }, detail)))
          zCard.dataset.zoteroStatus = st
          zRecheck.disabled = zChecking
        }
        const zRecheck = h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { zoteroRecheckBtn: '1' }, title: '重新检测本地 Zotero MCP 连接', onClick: async () => {
          if (zChecking) return
          zChecking = true; paintZoteroConn(); setStatus('正在检测 Zotero MCP 连接…')
          try { S.data.health = await api('/health', { timeout: 6000 }) } catch (err) { S.data.health = { ok: false, zotero: false, error: err && err.name === 'TimeoutError' ? '连接超时' : (err && err.message) || '连接失败' } }
          zChecking = false; paintZoteroConn()
          const ok = !!(S.data.health && S.data.health.zotero)
          setStatus(ok ? 'Zotero MCP 已连接' : 'Zotero MCP 未连接', ok ? 'wd-ok-text' : 'wd-err-text')
        } }, ic('refresh', 13), '重新检测')
        zCard.appendChild(h('div', { class: 'wd-zotero-acts' }, zRecheck, syncBtn))
        paintZoteroConn()
        frag.appendChild(sec('Zotero', [zCard]))

        const archiveBtn = h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { projectArchiveBtn: '1' }, onClick: async () => {
          if (!archived) {
            const ok = await confirmDialog({
              title: '归档项目',
              message: `归档「${proj.name}」后，项目会从首页「进行中的项目」移到「已归档」分组，并默认只读；可随时取消归档。`,
              confirmText: '归档项目',
            })
            if (!ok) return
          }
          try {
            const r = await api(`/projects/${proj.id}`, { method: 'PATCH', body: { archivedAt: archived ? null : new Date().toISOString() } })
            S.data.project = r.project
            closeModal(true)
            render()
            toast(archived ? '已取消归档，可以继续编辑' : '项目已归档，当前为只读')
          } catch (e) { setStatus(e.message || '操作失败', 'wd-err-text') }
        } }, archived ? '取消归档' : '归档项目')
        const deleteBtn = h('button', { class: 'wd-btn wd-btn-sm wd-btn-danger', type: 'button', dataset: { projectTrashBtn: '1' }, onClick: async () => {
          await deleteProjectFlow({ ...proj, ...(S.data.stats || {}) }, { current: true })
        } }, '移到回收站')
        frag.appendChild(sec('操作', [
          h('div', { class: 'wd-set-inline' }, archiveBtn, deleteBtn),
        ]))
        return frag
      }

      /* ───────────── 当前项目 · 导出格式 / 统一用词 / AI 偏好 ───────────── */

      function buildStyleProfilePanel() {
        return buildStyleProfileSettingsTab()
      }

      function buildTerminology() {
        const proj = S.data.project
        const frag = h('div')
        const termCount = () => (textLintTermsOfProject().length)
        const countEl = h('div', { class: 'wd-set-termcount' }, `已设置 ${termCount()} 条统一写法`)
        const openBtn = h('button', { class: 'wd-btn wd-btn-primary', type: 'button', dataset: { aiOpenTerminology: '1' }, onClick: () => {
          openTerminologyModal({
            onSaved: list => {
              const n = Array.isArray(list) ? list.length : 0
              countEl.textContent = `已设置 ${n} 条统一写法`
              openBtn.textContent = `管理统一用词（${n} 条）…`
              noteSaved(`项目统一用词已保存（${n} 条）`)
            },
          })
        } }, ic('book', 13), `管理统一用词（${termCount()} 条）…`)
        frag.appendChild(h('div', { class: 'wd-data-sub' }, '只检查指定写法：④ 全稿「检查」会提示不一致，AI 写作时沿用；不会自动改稿。'))
        frag.appendChild(sec('统一用词', [
          countEl,
          h('div', { class: 'wd-set-inline' }, openBtn),
        ]))
        return frag
      }

      function buildProjectAi() {
        const proj = S.data.project
        const frag = h('div')
        if (!proj) return h('div', { class: 'wd-data-note' }, '当前没有打开写作项目。')
        const models = Array.isArray(S.data.models) ? S.data.models : []
        const curModel = proj.model && proj.model.provider && proj.model.model ? { provider: proj.model.provider, model: proj.model.model } : null
        const appTone = String(appPref('aiTone', '') || '')
        const appTerms = String(appPref('aiTerminology', '') || '')
        const modelSel = h('select', { class: 'wd-input', dataset: { aiModelSel: '1' }, 'aria-label': '项目默认模型' })
        modelSel.appendChild(h('option', { value: '' }, '继承应用默认 / 跟随右上角当前模型'))
        const seen = new Set([''])
        for (const m of models) {
          const v = modelValue(m)
          if (seen.has(v)) continue
          seen.add(v)
          modelSel.appendChild(h('option', { value: v }, m.name === m.model ? m.model : `${m.name} · ${m.model}`))
        }
        if (curModel) {
          const v = modelValue(curModel)
          if (!seen.has(v)) modelSel.appendChild(h('option', { value: v }, `${curModel.model}（项目当前值）`))
          modelSel.value = v
        } else modelSel.value = ''

        async function patchAiField(body, okText) {
          return patchProjectFields(body, okText, {
            syncTitle: false,
            defaultOkText: 'AI 偏好已保存',
            failText: '保存 AI 偏好失败',
            refreshTopbar: true,
          })
        }

        modelSel.addEventListener('change', () => {
          let chosen = null
          if (modelSel.value) {
            const hit = models.find(m => modelValue(m) === modelSel.value) || curModel
            if (hit) chosen = { provider: hit.provider, model: hit.model }
          }
          patchAiField({ model: chosen }, 'AI 偏好已保存').then(ok => {
            if (!ok || !chosen) return
            S.ui.model = { provider: chosen.provider, model: chosen.model }
            saveModelPref(S.ui.model)
            { try { refreshRegion('topbar') } catch { /* ignore */ } }
          })
        })

        const toneIn = h('textarea', { class: 'wd-input wd-form-textarea', rows: 3, maxlength: '500', dataset: { aiToneInput: '1' } })
        toneIn.value = proj.aiTone || ''
        toneIn.placeholder = appTone ? `留空则继承应用默认：${appTone.slice(0, 40)}…` : '例如：严谨、克制的中文学术书面语。'
        wireText(toneIn, v => patchAiField({ aiTone: String(v || '') }, 'AI 偏好已保存'))
        const termIn = h('textarea', { class: 'wd-input wd-form-textarea', rows: 4, maxlength: '1000', dataset: { aiTerminologyInput: '1' } })
        termIn.value = proj.aiTerminology || ''
        termIn.placeholder = appTerms ? `留空则继承应用默认：${appTerms.slice(0, 40)}…` : '例如：统一使用「异化 / 归化」；人名译名以版权页为准。'
        wireText(termIn, v => patchAiField({ aiTerminology: String(v || '') }, 'AI 偏好已保存'))

        frag.appendChild(sec('当前项目覆盖', [
          row('项目默认模型', '', modelSel, 'project-ai.model'),
          h('div', { class: 'wd-set-field' }, h('label', null, '长期学术语气（最多 500 字）'), toneIn),
          h('div', { class: 'wd-set-field' }, h('label', null, '术语与人名偏好（最多 1000 字）'), termIn),
        ]))
        return frag
      }

      /* ───────────── 数据 · 备份与同步 ───────────── */

      function buildBackup() {
        const frag = h('div')
        const settings = data.settings || {}

        const dataDir = data.dataDir || S.data.dataDir || ''
        const lastAuto = data.lastAutoAt ? fmtTime(data.lastAutoAt) : '还没有'
        const sumT = h('div', { class: 'wd-set-summary-t' }, '数据目录 ', h('code', null, dataDir || '—'))
        const sumS = h('div', { class: 'wd-set-summary-s' }, `已用 ${fmtSize(data.totalBytes || 0)} · 最近自动备份 ${lastAuto}` + (data.autoCount ? ` · 自动备份 ${data.autoCount} 份` : ''))
        frag.appendChild(h('div', { class: 'wd-set-summary' },
          h('div', { class: 'wd-set-summary-main' }, sumT, sumS),
          h('div', { class: 'wd-set-summary-acts' },
            h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { backupOpenPanel: '1' }, onClick: () => { closeModal(true); openDataPanel() } }, ic('save', 13), '备份与恢复…'),
            h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { backupRunNow: '1' }, onClick: async e => {
              const btn = e.currentTarget
              btn.disabled = true
              setStatus('正在生成自动备份…')
              try {
                const r = await api('/backups/auto-run', { method: 'POST', body: { force: true } })
                if (r.skipped) setStatus('未生成自动备份：' + (r.reason || '已跳过'), 'wd-warn-text')
                else if (r.created && r.created.length) setStatus(`已生成 ${r.created.length} 份自动备份` + (r.errors && r.errors.length ? `；${r.errors.length} 项失败` : ''), 'wd-ok-text')
                else setStatus('项目内容没有变化，无需新增自动备份')
                try { data = await api('/data/status') } catch { /* ignore */ }
                refreshBackupHealth()
              } catch (err) { setStatus((err && err.message) || '自动备份失败', 'wd-err-text') }
              btn.disabled = false
            } }, ic('history', 13), '立即备份'),
          ),
        ))

        frag.appendChild(sec('本机自动备份', (() => {
          const autoCk = sw(settings.autoBackup !== false, { appAutoBackupCk: '1' }, '自动滚动备份')
          autoCk.addEventListener('change', () => patchDataSettings({ autoBackup: !!autoCk.checked }, '本机备份设置已保存'))
          const filesCk = sw(settings.includeFiles !== false, { appBackupIncludeFilesCk: '1' }, '手动导出默认包含项目附件原件')
          filesCk.addEventListener('change', () => patchDataSettings({ includeFiles: !!filesCk.checked }, '本机备份设置已保存'))
          const encryptCk = sw(settings.encryptBackups === true, { appBackupEncryptCk: '1' }, '手动导出默认加密备份包')
          encryptCk.addEventListener('change', () => patchDataSettings({ encryptBackups: !!encryptCk.checked }, '本机备份设置已保存'))
          const healthCk = sw(settings.healthReminder !== false, { appHealthReminderCk: '1' }, '首页显示备份健康提醒')
          healthCk.addEventListener('change', () => patchDataSettings({ healthReminder: !!healthCk.checked }, '本机备份设置已保存'))

          const keepRecent = wireNumber(numInput(settings.autoKeepRecent != null ? settings.autoKeepRecent : 24, { appAutoKeepRecent: '1' }, 5, 200, 1), v => patchDataSettings({ autoKeepRecent: v }, '本机备份设置已保存'), { min: 5, max: 200, fallback: 24 })
          const keepDays = wireNumber(numInput(settings.autoKeepDays != null ? settings.autoKeepDays : 14, { appAutoKeepDays: '1' }, 1, 365, 1), v => patchDataSettings({ autoKeepDays: v }, '本机备份设置已保存'), { min: 1, max: 365, fallback: 14 })
          const impDays = wireNumber(numInput(settings.importantKeepDays != null ? settings.importantKeepDays : 30, { appImportantKeepDays: '1' }, 1, 365, 1), v => patchDataSettings({ importantKeepDays: v }, '本机备份设置已保存'), { min: 1, max: 365, fallback: 30 })
          const trashDays = wireNumber(numInput(settings.trashRetentionDays != null ? settings.trashRetentionDays : 0, { appTrashRetentionDays: '1' }, 0, 3650, 1), v => patchDataSettings({ trashRetentionDays: v }, '本机备份设置已保存'), { min: 0, max: 3650, fallback: 0 })
          return [
            row('自动滚动备份', '', autoCk, 'backup.autoBackup'),
            row('手动导出默认包含项目附件原件', '', filesCk, 'backup.includeFiles'),
            row('手动导出默认加密备份包', '', encryptCk, 'backup.encrypt'),
            row('首页显示备份健康提醒', '', healthCk, 'backup.healthReminder'),
            h('div', { class: 'wd-set-sec-t wd-set-subsec' }, '备份保留策略'),
            h('div', { class: 'wd-set-numgrid' },
              h('label', null, '自动备份保留最近 ', keepRecent, ' 份'),
              h('label', null, '普通项目每日保留 ', keepDays, ' 天'),
              h('label', null, '重要项目每日保留 ', impDays, ' 天'),
              h('label', null, '回收站超期提示 ', trashDays, ' 天（0 = 不提示，不自动删除）'),
            ),
          ]
        })()))

        /* ── Git / GitHub 云备份 ── */
        const g = git || {}
        const gh = g.gh || {}
        const st = g.state || {}
        const configured = !!g.configured
        const ghText = !gh.available
          ? '未检测到 GitHub CLI（gh）。请先安装 gh，或在下方填入已有私有仓库地址。'
          : gh.authenticated
            ? `已登录 GitHub CLI：${gh.login || '已认证'}（由系统管理凭证，不保存 Token）`
            : '未登录 GitHub CLI。请先在终端执行 gh auth login。'

        const gitKids = []
        if (gitError) gitKids.push(h('div', { class: 'wd-data-note' }, ic('warn', 14), h('span', null, gitError)))
        gitKids.push(h('div', { class: 'wd-git-statusbar' + (configured ? (st.lastError ? ' is-err' : ' is-ok') : '') },
          h('div', { class: 'main' },
            h('div', { class: 't' }, configured ? `已连接${g.githubSlug ? ' · ' + g.githubSlug : ''}` : '尚未开启 Git 云端备份'),
            h('div', { class: 's' }, configured
              ? [
                  `分支 ${g.branch || 'main'}`,
                  g.repoInitialized ? '本地仓库已初始化' : '本地仓库未初始化',
                  g.ahead != null ? `${g.ahead} 个提交待推送` : '',
                  g.behind ? `远程领先 ${g.behind} 个提交（不会自动合并）` : '',
                  g.dirty != null ? `${g.dirty} 项未提交改动` : '',
                ].filter(Boolean).join(' · ')
              : '有改动时自动 commit + push；项目「版本提交」默认立即推送。'),
          ),
          configured ? h('div', { class: 'acts' },
            h('button', {
              class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', dataset: { gitSyncBtn: '1' },
              title: st.lastError ? '上次同步失败；点击立即重试推送' : '立即提交本地改动并推送到 GitHub',
              onClick: e => doSyncNow(e.currentTarget),
            }, ic('refresh', 13), st.lastError ? '重试推送' : '立即提交并推送'),
          ) : null,
        ))
        if (configured) {
          const last = st.lastPushAt ? `最近成功推送：${fmtTime(st.lastPushAt)}` : '尚未成功推送过'
          const lastCommit = st.lastCommit ? ` · 最近提交 ${st.lastCommit}${st.lastMessage ? '「' + st.lastMessage + '」' : ''}` : ''
          const retryNote = st.nextRetryAt
            ? ` · 将于 ${fmtTime(st.nextRetryAt)} 自动重试${st.retryCount ? `（第 ${st.retryCount} 次）` : ''}`
            : (st.lastError && /不会强制覆盖/.test(st.lastError) ? ' · 需人工处理远程提交后重试（不会自动重试）' : '')
          gitKids.push(h('div', { class: 'wd-data-sub' }, last + lastCommit + (st.lastError ? ` · 异常：${st.lastError}` : '') + retryNote))
        }
        gitKids.push(h('div', { class: 'wd-data-sub' }, ghText))

        gitKids.push(h('div', { class: 'wd-data-section-t' }, '方式一：创建新的 GitHub 私有仓库（推荐）'))
        const repoInput = h('input', { class: 'wd-input', placeholder: '仓库名，例如 writing-desk-data', value: repoName })
        repoInput.addEventListener('input', () => { repoName = repoInput.value })
        const createBtn = h('button', { class: 'wd-btn wd-btn-primary', type: 'button', dataset: { gitCreateRepoBtn: '1' }, onClick: async () => {
          createBtn.disabled = true
          setStatus('正在 GitHub 创建私有仓库并首次推送…')
          try {
            const r = await api('/git/repo', { method: 'POST', body: { name: repoName.trim() || 'writing-desk-data' } })
            const sm = gitSyncMessage(r.sync)
            await reloadAll(`已创建私有仓库 ${r.repo || ''}；${sm}`, r.sync && r.sync.ok ? 'wd-ok-text' : 'wd-warn-text')
            toast(r.sync && r.sync.ok ? 'GitHub 私有仓库已创建并完成首次备份' : '仓库已创建，但首次推送未完成，请查看提示')
          } catch (e) {
            setStatus(e.message || '创建私有仓库失败', 'wd-err-text')
            toast(e.message || '创建私有仓库失败', 'err')
          }
          createBtn.disabled = false
        } }, ic('plus', 13), '创建私有仓库并开启备份')
        gitKids.push(h('div', { class: 'wd-set-inline' }, repoInput, createBtn))
        gitKids.push(h('div', { class: 'wd-data-sub' }, '在已登录账号下创建同名私有仓库；同名公开仓库会被拒绝。'))

        gitKids.push(h('div', { class: 'wd-data-section-t' }, '方式二：连接已有的 GitHub 私有仓库'))
        const remoteInput = h('input', { class: 'wd-input', placeholder: 'https://github.com/owner/repo.git 或 owner/repo', value: remoteDraft, dataset: { gitRemoteInput: '1' } })
        remoteInput.addEventListener('input', () => { remoteDraft = remoteInput.value })
        const branchInput = h('input', { class: 'wd-input wd-input-sm wd-set-branch', value: branchDraft, placeholder: 'main', dataset: { gitBranchInput: '1' } })
        branchInput.addEventListener('input', () => { branchDraft = branchInput.value })
        const autoPushCk = sw(autoPushDraft, { gitAutoPushCk: '1' }, '自动推送到 GitHub')
        autoPushCk.addEventListener('change', () => { autoPushDraft = autoPushCk.checked })
        const includeFilesCk = sw(includeFilesDraft, { gitIncludeFilesCk: '1' }, '同步项目附件原件')
        includeFilesCk.addEventListener('change', () => { includeFilesDraft = includeFilesCk.checked })
        gitKids.push(h('div', { class: 'wd-set-field' }, h('label', null, '远程仓库地址'), remoteInput))
        gitKids.push(h('div', { class: 'wd-set-field wd-set-branch-row' }, h('label', null, '分支'), branchInput))
        gitKids.push(h('label', { class: 'wd-set-check' }, autoPushCk, ' 自动推送到 GitHub（关闭后只本地 commit）'))
        gitKids.push(h('label', { class: 'wd-set-check' }, includeFilesCk, ' 同步项目附件原件（单文件超过 45MB 自动跳过）'))
        const saveRow = h('div', { class: 'wd-set-actions' },
          h('button', { class: 'wd-btn wd-btn-primary', type: 'button', dataset: { gitSaveBtn: '1' }, onClick: async e => {
            const btn = e.currentTarget
            btn.disabled = true
            setStatus('正在保存 Git 配置并校验私有仓库…')
            try {
              const r = await api('/git/settings', {
                method: 'PUT',
                body: { remoteUrl: remoteDraft.trim(), branch: branchDraft.trim() || 'main', autoPush: autoPushDraft, includeFiles: includeFilesDraft },
              })
              if (r.settings) git = r.settings
              try { data = await api('/data/status') } catch { /* ignore */ }
              // 重新从接口取一次完整状态，保证 compose 状态字段最新
              try { git = await api('/git/status') } catch { /* keep r.settings */ }
              if (git) {
                remoteDraft = git.remoteUrl || ''
                branchDraft = git.branch || 'main'
                autoPushDraft = git.autoPush !== false
                includeFilesDraft = git.includeFiles !== false
              }
              renderPanel()
              const sm = r.sync ? gitSyncMessage(r.sync) : 'Git 配置已保存'
              const bad = !!(r.sync && !r.sync.ok && !r.sync.committed && !r.sync.pushed) || !!(r.sync && r.sync.pushError)
              setStatus(sm, bad ? 'wd-err-text' : (r.sync && r.sync.warning ? 'wd-warn-text' : 'wd-ok-text'))
              toast(bad ? '配置已保存，但首次同步未成功' : 'Git 配置已保存', bad ? 'warn' : '')
              refreshBackupHealth()
            } catch (err) {
              setStatus(err.message || '保存 Git 配置失败', 'wd-err-text')
              toast(err.message || '保存 Git 配置失败', 'err')
            }
            btn.disabled = false
          } }, ic('check', 13), '保存并连接'),
          configured ? h('button', { class: 'wd-btn wd-btn-danger', type: 'button', dataset: { gitDisconnectBtn: '1' }, onClick: async () => {
            const ok = await confirmDialog({
              title: '停止 Git / GitHub 备份？',
              message: '会停止自动提交和推送并解除远程绑定；保留本机 .git 历史和 GitHub 仓库。',
              confirmText: '停止备份',
              danger: true,
            })
            if (!ok) return
            setStatus('正在停止 Git 备份…')
            try {
              await api('/git/settings', { method: 'PUT', body: { remoteUrl: '', enabled: false } })
              await reloadAll('已停止 Git 云端备份（本地历史与远程仓库均保留）')
              toast('已停止 Git 云端备份')
            } catch (err) {
              setStatus(err.message || '停止失败', 'wd-err-text')
            }
          } }, '断开 / 停止备份') : null,
        )
        gitKids.push(saveRow)
        gitKids.push(h('div', { class: 'wd-data-note' }, ic('warn', 14), h('span', null,
          '仅支持私有仓库；凭证由 gh / 系统钥匙串管理，不写入设置或日志。远程有新提交时暂停并提示，不 force push。')))

        if (Array.isArray(g.log) && g.log.length) {
          gitKids.push(h('details', { class: 'wd-set-adv' },
            h('summary', null, `最近 Git 同步记录（${g.log.length}）`),
            h('div', { class: 'wd-git-log' }, g.log.slice(0, 12).map(gitLogLine)),
          ))
        }

        const restoreKids = []
        restoreKids.push(h('div', { class: 'wd-data-sub' },
          '把指定私有仓库的最新提交 clone 到本机并覆盖当前数据；覆盖前先备份当前数据，需输入确认文字。'))
        {
          const restoreRemoteInput = h('input', { class: 'wd-input', placeholder: 'owner/repo 或 https://github.com/owner/repo.git', value: remoteDraft || '', dataset: { gitRestoreRemote: '1' } })
          const restoreBranchInput = h('input', { class: 'wd-input wd-input-sm wd-set-branch', value: branchDraft || 'main', placeholder: 'main', dataset: { gitRestoreBranch: '1' } })
          const restoreBtn = h('button', { class: 'wd-btn wd-btn-danger', type: 'button', dataset: { gitRestoreBtn: '1' }, onClick: async () => {
            const url = String(restoreRemoteInput.value || '').trim()
            const br = String(restoreBranchInput.value || '').trim() || 'main'
            if (!url) { setStatus('请先填写要恢复的 GitHub 私有仓库地址', 'wd-err-text'); toast('请先填写要恢复的仓库地址', 'warn'); return }
            const ok = await confirmTypedDialog({
              title: '从 GitHub 覆盖恢复',
              message: `将把 ${url}（分支 ${br}）clone 到本机并覆盖当前数据；覆盖前先备份到 backups/pre-restore-git/。`,
              expected: '覆盖恢复',
              confirmText: '覆盖恢复',
              hint: '请输入「覆盖恢复」；完成后页面会重新载入。',
            })
            if (!ok) return
            restoreBtn.disabled = true
            setStatus('正在从 GitHub clone 并恢复（期间请勿编辑）…')
            try {
              const r = await api('/git/restore', { method: 'POST', body: { remoteUrl: url, branch: br } })
              setStatus(`已从 GitHub 恢复 ${r.projectCount} 个项目，旧数据备份在 ${r.preRestorePath || 'backups/pre-restore-git/'}；即将重新载入…`, 'wd-ok-text')
              toast(`已从 GitHub 恢复 ${r.projectCount} 个项目`)
              setTimeout(() => { try { location.reload() } catch { /* ignore */ } }, 900)
            } catch (err) {
              restoreBtn.disabled = false
              setStatus((err && err.message) || '从 GitHub 恢复失败', 'wd-err-text')
              toast((err && err.message) || '从 GitHub 恢复失败', 'err')
            }
          } }, ic('refresh', 13), '从 GitHub 覆盖恢复…')
          restoreKids.push(h('div', { class: 'wd-set-field' }, h('label', null, '要恢复的仓库（默认当前连接）'), restoreRemoteInput))
          restoreKids.push(h('div', { class: 'wd-set-field wd-set-branch-row' }, h('label', null, '分支'), restoreBranchInput))
          restoreKids.push(h('div', { class: 'wd-set-actions' }, restoreBtn))
        }
        gitKids.push(h('details', { class: 'wd-set-adv wd-set-danger' },
          h('summary', null, '危险操作：换机 / 从 GitHub 覆盖恢复'),
          ...restoreKids,
        ))

        frag.appendChild(sec('Git / GitHub 云备份', gitKids))
        return frag
      }

      /* ───────────── 快捷键 ───────────── */
