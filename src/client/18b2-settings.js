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
          noteSaved(okText || opts.defaultOkText || tr('settings.projectSettingsSaved'))
          if (opts.refreshTopbar) { try { refreshRegion('topbar') } catch { /* ignore */ } }
          return true
        } catch (err) {
          setStatus((err && err.message) || opts.failText || tr('settings.failedSaveProjectSettings'), 'wd-err-text')
          return false
        }
      }

      function buildProjectInfo() {
        const frag = h('div')
        const proj = S.data.project
        if (!proj) return h('div', { class: 'wd-data-note' }, tr('settings.noProjectIsOpenEnter'))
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
          if (!val) { setStatus(tr('settings.titleCannotBeEmpty'), 'wd-err-text'); nameIn.value = S.data.project.name || ''; return false }
          if (val === (S.data.project.name || '')) return false
          return patchProject({ name: val }, tr('settings.projectSettingsSaved'))
        }, { delay: 500 })
        const subIn = mkInput(proj.subtitle, tr('settings.optional'), { projectSubtitleInput: '1' })
        wireText(subIn, v => patchProject({ subtitle: String(v || '').trim() }, tr('settings.projectSettingsSaved')))
        const authorIn = mkInput(meta.author, tr('settings.eGChenLin'), { projectAuthorInput: '1' })
        wireText(authorIn, v => patchProject({ meta: { author: String(v || '').trim() } }, tr('settings.projectSettingsSaved')))
        const affIn = mkInput(meta.affiliation, tr('settings.eGSchoolForeignLanguages'), { projectAffiliationInput: '1' })
        wireText(affIn, v => patchProject({ meta: { affiliation: String(v || '').trim() } }, tr('settings.projectSettingsSaved')))
        // #2 关键词 chip 输入：回车 / 逗号 / 分号 / 失焦添加，点 × 移除；底层仍存成「；」分隔字符串（与导出、现有检查兼容）
        let kwList = (metaKeywordsList(meta.keywords))
        const kwChips = h('div', { class: 'wd-kw-chips', dataset: { projectKeywordsChips: '1' } })
        const kwIn = mkInput('', tr('settings.typeKeywordPressEnter'), { projectKeywordsInput: '1' })
        kwIn.className = 'wd-input wd-kw-entry'
        kwIn.disabled = archived
        const paintKwChips = () => {
          kwChips.innerHTML = ''
          for (const kw of kwList) {
            const x = h('button', { class: 'wd-kw-x', type: 'button', title: tr('settings.removeThisKeyword'), 'aria-label': tr('settings.removeKeyword', { kw: (kw) }), disabled: archived, dataset: { projectKeywordRemove: kw }, onClick: () => { kwList = kwList.filter(k => k !== kw); paintKwChips(); void commitKw() } }, '×')
            kwChips.appendChild(h('span', { class: 'wd-kw-chip', dataset: { projectKeywordChip: kw } }, h('span', null, kw), x))
          }
          if (!kwList.length) kwChips.appendChild(h('span', { class: 'wd-kw-empty' }, tr('settings.noKeywordsYet')))
        }
        const commitKw = async () => {
          const val = kwList.join('；')
          if (val === String((S.data.project && S.data.project.meta && S.data.project.meta.keywords) || '')) return
          return patchProject({ meta: { keywords: val } }, tr('settings.projectSettingsSaved'))
        }
        const addKwFromInput = () => {
          const raw = String(kwIn.value || '')
          const pieces = (metaKeywordsList(raw))
          let changed = false
          for (const kw of pieces) {
            if (!kw) continue
            if (kwList.some(k => k.toLowerCase() === kw.toLowerCase())) continue
            if (kwList.length >= 12) { toast(tr('settings.upKeywords'), 'warn'); break }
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
        const absIn = h('textarea', { class: 'wd-textarea wd-project-abstract', rows: '5', placeholder: tr('settings.writeItYourselfClickAI'), dataset: { projectAbstractInput: '1' }, disabled: archived })
        absIn.value = String(meta.abstract || '')
        wireText(absIn, v => patchProject({ meta: { abstract: String(v || '').trim() } }, tr('settings.projectSettingsSaved')), { delay: 600 })
        const mkAiMeta = (kind, label) => h('button', {
          class: 'wd-btn wd-btn-sm wd-meta-ai-btn', type: 'button', dataset: { metaGenerate: kind }, disabled: archived,
          title: kind === 'abstract' ? tr('settings.aiReadsSectionBodyDraft') : kind === 'keywords' ? tr('settings.aiDraftsKeywordsTitleSections') : tr('settings.aiReadsSectionBodyDraft2'),
          onClick: () => openMetaGenerateModal(kind, { reopenSettings: true }),
        }, ic('spark', 13), label)
        const fundIn = mkInput(meta.funding, tr('settings.optionalFundingProjectNameNumber'), { projectFundingInput: '1' })
        wireText(fundIn, v => patchProject({ meta: { funding: String(v || '').trim() } }, tr('settings.projectSettingsSaved')))
        const dueIn = mkInput(meta.dueDate, '', { projectDueDateInput: '1' }, { type: 'date' })
        wireText(dueIn, v => patchProject({ meta: { dueDate: String(v || '').trim() } }, tr('settings.projectSettingsSaved')))
        const targetIn = h('input', { class: 'wd-input wd-input-num', type: 'number', min: '0', step: '1000', value: String(Number(meta.projectTargetWords) || 0), dataset: { projectTargetWordsInput: '1' }, disabled: archived })
        targetIn.style.maxWidth = '180px'
        wireNumber(targetIn, v => patchProject({ meta: { projectTargetWords: Math.max(0, Number(v) || 0) } }, tr('settings.projectSettingsSaved')), { min: 0, max: 50000000, fallback: 0 })
        const docKindOpts = [
          { value: '', labelKey: 'settings.notSpecified' },
          { value: '学术论文', labelKey: 'settings.journalArticleChineseEnglish' },
          { value: '学术专著', labelKey: 'settings.academicMonograph' },
          { value: '基金申报书', labelKey: 'settings.grantProjectProposal' },
          { value: '研究报告', labelKey: 'settings.researchReport' },
          { value: '学位论文', labelKey: 'settings.thesis' },
          { value: '其他', labelKey: 'settings.groupOther' },
        ]
        const kindSel = h('select', { class: 'wd-input', dataset: { projectDocKindSel: '1' }, disabled: archived },
          ...docKindOpts.map(o => h('option', { value: o.value }, tr(o.labelKey))),
        )
        kindSel.value = docKindOpts.some(o => o.value === (meta.docKind || '')) ? (meta.docKind || '') : ''
        kindSel.addEventListener('change', () => patchProject({ meta: { docKind: kindSel.value } }, tr('settings.projectSettingsSaved')))
        const styleSel = h('select', { class: 'wd-input', disabled: archived },
          h('option', { value: 'gb7714' }, tr('project.styleGbOption')),
          h('option', { value: 'apa' }, 'APA 7'),
        )
        styleSel.value = proj.citationStyle || 'gb7714'
        styleSel.addEventListener('change', () => patchProject({ citationStyle: styleSel.value }, tr('settings.projectSettingsSaved')))
        const includeChk = sw(!!proj.zotero?.includeSubcollections, { projectIncludeSubcollections: '1' }, tr('settings.label49'))
        includeChk.disabled = archived
        includeChk.addEventListener('change', () => patchProject({ includeSubcollections: !!includeChk.checked }, tr('settings.projectSettingsSaved')))
        const importantChk = sw(proj.important === true, { projectImportant: '1' }, tr('settings.label50'))
        importantChk.disabled = archived
        importantChk.addEventListener('change', () => patchProject({ important: !!importantChk.checked }, tr('settings.projectSettingsSaved')))

        if (archived) frag.appendChild(h('div', { class: 'wd-data-note' }, ic('archive', 14), h('span', null, tr('settings.thisProjectIsArchivedRead'))))
        frag.appendChild(sec(tr('settings.titleAuthor'), [
          projectLanguageReadonlyField(proj),
          h('div', { class: 'wd-set-field' }, h('label', null, tr('settings.titleAlsoProjectName')), nameIn),
          h('div', { class: 'wd-set-field' }, h('label', null, tr('project.fieldSubtitle')), subIn),
          h('div', { class: 'wd-set-grid2' },
            h('div', { class: 'wd-set-field' }, h('label', null, tr('settings.label41')), authorIn),
            h('div', { class: 'wd-set-field' }, h('label', null, tr('settings.affiliation')), affIn),
          ),
        ]))
        frag.appendChild(sec(tr('settings.abstractKeywords'), [
          h('div', { class: 'wd-set-field' },
            h('label', { class: 'wd-meta-field-label' }, h('span', null, tr('settings.label42')),
              h('span', { class: 'wd-meta-ai-acts' },
                mkAiMeta('both', tr('settings.generateAbstractKeywordsAI')),
                mkAiMeta('abstract', tr('settings.abstractOnly')),
              )),
            absIn,
            h('div', { class: 'wd-set-row-d' }, tr('settings.usedExportFrontMatterConvention')),
          ),
          h('div', { class: 'wd-set-field' },
            h('label', { class: 'wd-meta-field-label' }, h('span', null, tr('settings.keywordsSubjectTerms')),
              h('span', { class: 'wd-meta-ai-acts' }, mkAiMeta('keywords', tr('settings.generateKeywordsAI'))),
            ),
            h('div', { class: 'wd-kw-editor' }, kwChips, kwIn),
            h('div', { class: 'wd-set-row-d' }, tr('settings.pressEnterCommaAddClick')),
          ),
        ]))
        frag.appendChild(sec(tr('settings.genreGoals'), [
          h('div', { class: 'wd-set-grid2' },
            h('div', { class: 'wd-set-field' }, h('label', null, tr('settings.label46')), kindSel),
            h('div', { class: 'wd-set-field' }, h('label', null, tr('settings.label47')), targetIn),
          ),
          h('div', { class: 'wd-set-field' }, h('label', null, tr('settings.fundingProjectSupportOptional')), fundIn),
        ]))
        const curMeanings = proj.colorMeanings && typeof proj.colorMeanings === 'object' ? proj.colorMeanings : {}
        const meaningInputs = MATERIAL_COLOR_MEANING_PALETTE.map(({ hex, label }) => {
          const inp = mkInput(curMeanings[hex] || '', tr('settings.optionalMeaningEGCore'), { projectColorMeaningInput: '1', colorHex: hex }, { maxlength: '40' })
          wireText(inp, v => {
            const next = { ...(S.data.project && S.data.project.colorMeanings || {}) }
            const val = String(v || '').trim().slice(0, 40)
            if (val) next[hex] = val
            else delete next[hex]
            return patchProject({ colorMeanings: next }, tr('settings.colorMeaningsSaved'))
          }, { delay: 500 })
          return h('div', { class: 'wd-set-field', dataset: { colorMeaningRow: hex } },
            h('label', { class: 'wd-color-meaning-label' }, colorSwatch(hex, 10), label), inp)
        })
        frag.appendChild(sec(tr('settings.annotationColorMeaningsOptional'), [
          h('div', { class: 'wd-set-row-d' }, tr('settings.writeOptionalOneLineMeaning')),
          h('div', { class: 'wd-set-grid2' }, ...meaningInputs),
        ]))
        frag.appendChild(sec(tr('settings.schedulingStyle'), [
          h('div', { class: 'wd-set-grid2' },
            h('div', { class: 'wd-set-field' }, h('label', null, tr('settings.label45')), dueIn),
            h('div', { class: 'wd-set-field' }, h('label', null, tr('settings.label48')), styleSel),
          ),
          row(tr('settings.label49'), '', includeChk, 'project-info.includeSubcollections'),
          row(tr('settings.label50'), '', importantChk, 'project-info.important'),
        ]))

        const syncBtn = h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { projectSyncNowBtn: '1' }, disabled: archived, onClick: async e => {
          const btn = e.currentTarget
          btn.disabled = true
          setStatus(tr('settings.syncingZoteroReferences'))
          try {
            const r = await api(`/projects/${proj.id}/sync`, { method: 'POST', body: {} })
            S.data.refs = r.refs || []
            S.data.project.lastSyncAt = r.lastSyncAt
            setStatus(tr('settings.syncedReferences', { count: (r.count) }), 'wd-ok-text')
            toast(tr('settings.syncedReferences', { count: (r.count) }))
          } catch (err) {
            setStatus(tr('settings.syncFailed') + ((err && err.message) || tr('settings.unknownError')), 'wd-err-text')
          }
          btn.disabled = false
        } }, ic('refresh', 13), tr('settings.label51'))

        let zChecking = false
        const zInfo = h('div', { class: 'wd-zotero-info' })
        const zCard = h('div', { class: 'wd-zotero-card', dataset: { zoteroConnRow: '1', zoteroStatus: 'pending' } }, zInfo)
        const paintZoteroConn = () => {
          const hh = S.data.health, pending = zChecking || (!hh && S.transient.healthPending), ok = !!(hh && hh.zotero)
          const st = pending ? 'pending' : ok ? 'ok' : 'off'
          const label = pending ? tr('settings.checkingZoteroMCP') : ok ? tr('settings.zoteroMCPConnected') : tr('settings.zoteroMCPNotConnected')
          const detail = pending ? tr('settings.confirmingLocalServiceStatus') : ok ? tr('settings.localServiceCreateProjectsSync') : tr('settings.localServiceNotDetected') + (hh && hh.error ? '（' + hh.error + '）' : '') + tr('settings.checkThatZoteroZoteroMCP')
          zInfo.innerHTML = ''
          zInfo.appendChild(h('span', { class: 'wd-zotero-dot', 'aria-hidden': 'true' }))
          zInfo.appendChild(h('div', { class: 'wd-zotero-main' }, h('div', { class: 'wd-zotero-title' }, label), h('div', { class: 'wd-zotero-sub' }, detail)))
          zCard.dataset.zoteroStatus = st
          zRecheck.disabled = zChecking
        }
        const zRecheck = h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { zoteroRecheckBtn: '1' }, title: tr('settings.reDetectZoteroMCP'), onClick: async () => {
          if (zChecking) return
          zChecking = true; paintZoteroConn(); setStatus(tr('settings.detectingZoteroMCPConnection'))
          try { S.data.health = await api('/health', { timeout: 6000 }) } catch (err) { S.data.health = { ok: false, zotero: false, error: err && err.name === 'TimeoutError' ? tr('settings.connectionTimedOut') : (err && err.message) || tr('settings.connectionFailed3') } }
          zChecking = false; paintZoteroConn()
          const ok = !!(S.data.health && S.data.health.zotero)
          setStatus(ok ? tr('settings.zoteroMCPConnected') : tr('settings.zoteroMCPNotConnected'), ok ? 'wd-ok-text' : 'wd-err-text')
        } }, ic('refresh', 13), tr('settings.detectAgain'))
        zCard.appendChild(h('div', { class: 'wd-zotero-acts' }, zRecheck, syncBtn))
        paintZoteroConn()
        frag.appendChild(sec('Zotero', [zCard]))

        const archiveBtn = h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { projectArchiveBtn: '1' }, onClick: async () => {
          if (!archived) {
            const ok = await confirmDialog({
              title: tr('home.archive'),
              message: (tr('settings.archivingMovesItActiveHome', { name: (proj.name) })),
              confirmText: tr('home.archive'),
            })
            if (!ok) return
          }
          try {
            const r = await api(`/projects/${proj.id}`, { method: 'PATCH', body: { archivedAt: archived ? null : new Date().toISOString() } })
            S.data.project = r.project
            closeModal(true)
            render()
            toast(archived ? tr('home.unarchivedToast') : tr('home.archivedToast'))
          } catch (e) { setStatus(e.message || tr('project.operationFailed'), 'wd-err-text') }
        } }, archived ? tr('home.unarchive') : tr('home.archive'))
        const renameFolderBtn = projectFolderRenameButton(proj, archived)
        const deleteBtn = h('button', { class: 'wd-btn wd-btn-sm wd-btn-danger', type: 'button', dataset: { projectTrashBtn: '1' }, onClick: async () => {
          await deleteProjectFlow({ ...proj, ...(S.data.stats || {}) }, { current: true })
        } }, tr('project.moveToTrashConfirm'))
        frag.appendChild(sec(tr('settings.actions'), [
          h('div', { class: 'wd-set-inline' }, archiveBtn, renameFolderBtn, deleteBtn),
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
        const countEl = h('div', { class: 'wd-set-termcount' }, (tr('settings.preferredSpellingsSet', { termCount: (termCount()) })))
        const openBtn = h('button', { class: 'wd-btn wd-btn-primary', type: 'button', dataset: { aiOpenTerminology: '1' }, onClick: () => {
          openTerminologyModal({
            onSaved: list => {
              const n = Array.isArray(list) ? list.length : 0
              countEl.textContent = (tr('settings.preferredSpellingsSet2', { n: (n) }))
              openBtn.textContent = (tr('settings.managePreferredTerms', { n: (n) }))
              noteSaved(tr('settings.projectPreferredTermsSaved', { n: (n) }))
            },
          })
        } }, ic('book', 13), (tr('settings.managePreferredTerms2', { termCount: (termCount()) })))
        frag.appendChild(h('div', { class: 'wd-data-sub' }, tr('settings.checkOnlySpecifiedUsageManuscript')))
        frag.appendChild(sec(tr('settings.label18'), [
          countEl,
          h('div', { class: 'wd-set-inline' }, openBtn),
        ]))
        return frag
      }

      function buildProjectAi() {
        const proj = S.data.project
        const frag = h('div')
        if (!proj) return h('div', { class: 'wd-data-note' }, tr('settings.noWritingProjectIsOpen'))
        const models = Array.isArray(S.data.models) ? S.data.models : []
        const curModel = proj.model && proj.model.provider && proj.model.model ? { provider: proj.model.provider, model: proj.model.model } : null
        const appTone = String(appPref('aiTone', '') || '')
        const appTerms = String(appPref('aiTerminology', '') || '')
        const modelSel = h('select', { class: 'wd-input', dataset: { aiModelSel: '1' }, 'aria-label': tr('settings.label56') })
        modelSel.appendChild(h('option', { value: '' }, tr('settings.inheritAppDefaultFollowCurrent')))
        const seen = new Set([''])
        for (const m of models) {
          const v = modelValue(m)
          if (seen.has(v)) continue
          seen.add(v)
          modelSel.appendChild(h('option', { value: v }, m.name === m.model ? m.model : `${m.name} · ${m.model}`))
        }
        if (curModel) {
          const v = modelValue(curModel)
          if (!seen.has(v)) modelSel.appendChild(h('option', { value: v }, (tr('settings.currentProjectValue', { model: (curModel.model) }))))
          modelSel.value = v
        } else modelSel.value = ''

        async function patchAiField(body, okText) {
          return patchProjectFields(body, okText, {
            syncTitle: false,
            defaultOkText: tr('settings.aiPreferencesSaved'),
            failText: tr('settings.failedSaveAIPreferences'),
            refreshTopbar: true,
          })
        }

        modelSel.addEventListener('change', () => {
          let chosen = null
          if (modelSel.value) {
            const hit = models.find(m => modelValue(m) === modelSel.value) || curModel
            if (hit) chosen = { provider: hit.provider, model: hit.model }
          }
          patchAiField({ model: chosen }, tr('settings.aiPreferencesSaved')).then(ok => {
            if (!ok || !chosen) return
            S.ui.model = { provider: chosen.provider, model: chosen.model }
            saveModelPref(S.ui.model)
            { try { refreshRegion('topbar') } catch { /* ignore */ } }
          })
        })

        const toneIn = h('textarea', { class: 'wd-input wd-form-textarea', rows: 3, maxlength: '500', dataset: { aiToneInput: '1' } })
        toneIn.value = proj.aiTone || ''
        toneIn.placeholder = appTone ? tr('settings.leaveBlankInheritAppDefault', { appTone: (appTone.slice(0, 40)) }) : tr('settings.eGRigorousRestrainedChinese')
        wireText(toneIn, v => patchAiField({ aiTone: String(v || '') }, tr('settings.aiPreferencesSaved')))
        const termIn = h('textarea', { class: 'wd-input wd-form-textarea', rows: 4, maxlength: '1000', dataset: { aiTerminologyInput: '1' } })
        termIn.value = proj.aiTerminology || ''
        termIn.placeholder = appTerms ? tr('settings.leaveBlankInheritAppDefault2', { appTerms: (appTerms.slice(0, 40)) }) : tr('settings.eGAlwaysUseForeignization')
        wireText(termIn, v => patchAiField({ aiTerminology: String(v || '') }, tr('settings.aiPreferencesSaved')))

        frag.appendChild(sec(tr('settings.projectOverride'), [
          row(tr('settings.label56'), '', modelSel, 'project-ai.model'),
          h('div', { class: 'wd-set-field' }, h('label', null, tr('settings.longTermAcademicToneUp')), toneIn),
          h('div', { class: 'wd-set-field' }, h('label', null, tr('settings.terminologyNamePreferencesUpCharacters')), termIn),
        ]))
        return frag
      }

      /* ───────────── 数据 · 备份与同步 ───────────── */

      function buildBackup() {
        const frag = h('div')
        const settings = data.settings || {}

        const dataDir = data.dataDir || S.data.dataDir || ''
        const lastAuto = data.lastAutoAt ? fmtTime(data.lastAutoAt) : tr('settings.noneYet')
        const sumT = h('div', { class: 'wd-set-summary-t' }, tr('settings.dataDirectory'), h('code', null, dataDir || '—'))
        const sumS = h('div', { class: 'wd-set-summary-s' }, tr('settings.usedLastAutomaticBackup', { fmtSize: (fmtSize(data.totalBytes || 0)), lastAuto: (lastAuto), data: ((data.autoCount ? tr('settings.automaticBackups', { autoCount: (data.autoCount) }) : '')) }))
        frag.appendChild(h('div', { class: 'wd-set-summary' },
          h('div', { class: 'wd-set-summary-main' }, sumT, sumS),
          h('div', { class: 'wd-set-summary-acts' },
            h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { dataLocationChange: '1' }, onClick: () => openChangeLocationModal() }, ic('folder', 13), tr('settings.changeLocation')),
            h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { backupOpenPanel: '1' }, onClick: () => { closeModal(true); openDataPanel() } }, ic('save', 13), tr('settings.backupRestore')),
            (h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { backupRunNow: '1' }, onClick: async e => {
              const btn = e.currentTarget
              btn.disabled = true
              setStatus(tr('settings.generatingAutomaticBackup'))
              try {
                const r = await api('/backups/auto-run', { method: 'POST', body: { force: true } })
                if (r.skipped) setStatus(tr('settings.noAutomaticBackupYet') + (r.reason || tr('settings.skipped')), 'wd-warn-text')
                else if (r.created && r.created.length) setStatus(tr('settings.generatedAutomaticBackups', { v: (r.created.length) }) + (r.errors && r.errors.length ? tr('settings.itemsFailed', { v: (r.errors.length) }) : ''), 'wd-ok-text')
                else setStatus(tr('settings.projectContentUnchangedNoNew'))
                try { data = await api('/data/status') } catch { /* ignore */ }
                refreshBackupHealth()
              } catch (err) { setStatus((err && err.message) || tr('settings.automaticBackupFailed'), 'wd-err-text') }
              btn.disabled = false
            } }, ic('history', 13), tr('settings.backUpNow'))),
          ),
        ))

        if (S.data.dataLocation) appendLocationMeta(S.data.dataLocation, frag)
        frag.appendChild(sec(tr('settings.localAutomaticBackup'), (() => {
          const autoCk = sw(settings.autoBackup !== false, { appAutoBackupCk: '1' }, tr('settings.label59'))
          autoCk.addEventListener('change', () => patchDataSettings({ autoBackup: !!autoCk.checked }, tr('settings.localBackupSettingsSaved')))
          const filesCk = sw(settings.includeFiles !== false, { appBackupIncludeFilesCk: '1' }, tr('settings.label60'))
          filesCk.addEventListener('change', () => patchDataSettings({ includeFiles: !!filesCk.checked }, tr('settings.localBackupSettingsSaved')))
          const encryptCk = sw(settings.encryptBackups === true, { appBackupEncryptCk: '1' }, tr('settings.label61'))
          encryptCk.addEventListener('change', () => patchDataSettings({ encryptBackups: !!encryptCk.checked }, tr('settings.localBackupSettingsSaved')))
          const healthCk = sw(settings.healthReminder !== false, { appHealthReminderCk: '1' }, tr('settings.label62'))
          healthCk.addEventListener('change', () => patchDataSettings({ healthReminder: !!healthCk.checked }, tr('settings.localBackupSettingsSaved')))

          const keepRecent = wireNumber(numInput(settings.autoKeepRecent != null ? settings.autoKeepRecent : 24, { appAutoKeepRecent: '1' }, 5, 200, 1), v => patchDataSettings({ autoKeepRecent: v }, tr('settings.localBackupSettingsSaved')), { min: 5, max: 200, fallback: 24 })
          const keepDays = wireNumber(numInput(settings.autoKeepDays != null ? settings.autoKeepDays : 14, { appAutoKeepDays: '1' }, 1, 365, 1), v => patchDataSettings({ autoKeepDays: v }, tr('settings.localBackupSettingsSaved')), { min: 1, max: 365, fallback: 14 })
          const impDays = wireNumber(numInput(settings.importantKeepDays != null ? settings.importantKeepDays : 30, { appImportantKeepDays: '1' }, 1, 365, 1), v => patchDataSettings({ importantKeepDays: v }, tr('settings.localBackupSettingsSaved')), { min: 1, max: 365, fallback: 30 })
          const trashDays = wireNumber(numInput(settings.trashRetentionDays != null ? settings.trashRetentionDays : 0, { appTrashRetentionDays: '1' }, 0, 3650, 1), v => patchDataSettings({ trashRetentionDays: v }, tr('settings.localBackupSettingsSaved')), { min: 0, max: 3650, fallback: 0 })
          return [
            row(tr('settings.label59'), '', autoCk, 'backup.autoBackup'),
            row(tr('settings.label60'), '', filesCk, 'backup.includeFiles'),
            row(tr('settings.label61'), '', encryptCk, 'backup.encrypt'),
            row(tr('settings.label62'), '', healthCk, 'backup.healthReminder'),
            h('div', { class: 'wd-set-sec-t wd-set-subsec' }, tr('settings.label63')),
            h('div', { class: 'wd-set-numgrid' },
              h('label', null, tr('settings.keepLatestAutomaticBackups'), keepRecent, tr('settings.copies')),
              h('label', null, tr('settings.dailyRetentionNormalProjects'), keepDays, tr('settings.days')),
              h('label', null, tr('settings.dailyRetentionImportantProjects'), impDays, tr('settings.days')),
              h('label', null, tr('settings.trashRetentionNotice'), trashDays, tr('settings.daysNeverNotifyNeverAuto')),
            ),
          ]
        })()))

        /* ── Git / GitHub 云备份 ── */
        const g = git || {}
        const gh = g.gh || {}
        const st = g.state || {}
        const configured = !!g.configured
        const ghText = !gh.available
          ? tr('settings.githubCLIGhNotDetected')
          : gh.authenticated
            ? tr('settings.signedGitHubCLICredentialsManaged', { login: (gh.login || tr('settings.authenticated')) })
            : tr('settings.githubCLIIsNotSigned')

        const gitKids = []
        if (gitError) gitKids.push(h('div', { class: 'wd-data-note' }, ic('warn', 14), h('span', null, gitError)))
        gitKids.push(h('div', { class: 'wd-git-statusbar' + (configured ? (st.lastError ? ' is-err' : ' is-ok') : '') },
          h('div', { class: 'main' },
            h('div', { class: 't' }, ((configured ? (tr('settings.connected', { g: (g.githubSlug ? ' · ' + g.githubSlug : '') })) : (tr('settings.gitCloudBackupIsNot'))))),
            h('div', { class: 's' }, (configured ? ([
                  tr('settings.branch', { branch: (g.branch || 'main') }),
                  g.repoInitialized ? tr('settings.localRepositoryInitialized') : tr('settings.localRepositoryNotInitialized'),
                  g.ahead != null ? tr('settings.commitsPush', { ahead: (g.ahead) }) : '',
                  g.behind ? tr('settings.remoteIsCommitsAheadWill', { behind: (g.behind) }) : '',
                  g.dirty != null ? tr('settings.uncommittedChanges', { dirty: (g.dirty) }) : '',
                ].filter(Boolean).join(' · ')) : (tr('settings.autoCommitPushChangesProject')))),
          ),
          configured ? h('div', { class: 'acts' },
            h('button', {
              class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', dataset: { gitSyncBtn: '1' },
              title: st.lastError ? tr('settings.lastSyncFailedClickRetry') : tr('settings.commitLocalChangesPushGitHub'),
              onClick: e => doSyncNow(e.currentTarget),
            }, ic('refresh', 13), st.lastError ? tr('settings.retryPush') : tr('settings.commitPush')),
          ) : null,
        ))
        if (configured) {
          const last = st.lastPushAt ? tr('settings.lastSuccessfulPush', { lastPushAt: (fmtTime(st.lastPushAt)) }) : tr('settings.noSuccessfulPushYet')
          const lastCommit = st.lastCommit ? tr('settings.lastCommit', { lastCommit: (st.lastCommit), st: (st.lastMessage ? '「' + st.lastMessage + '」' : '') }) : ''
          const retryNote = st.nextRetryAt
            ? tr('settings.autoRetry', { nextRetryAt: (fmtTime(st.nextRetryAt)), st: (st.retryCount ? tr('settings.attempt', { retryCount: (st.retryCount) }) : '') })
            : (st.lastError && /不会强制覆盖/.test(st.lastError) ? tr('settings.resolveRemoteCommitManuallyThen') : '')
          gitKids.push(h('div', { class: 'wd-data-sub' }, tr('settings.message', { part: (last + lastCommit + (st.lastError ? tr('settings.error', { lastError: (st.lastError) }) : '') + retryNote) })))
        }
        gitKids.push(h('div', { class: 'wd-data-sub' }, ghText))

        gitKids.push(h('div', { class: 'wd-data-section-t' }, tr('settings.optionCreateNewGitHubPrivate')))
        const repoInput = h('input', { class: 'wd-input', placeholder: tr('settings.repositoryNameEGWriting'), value: repoName })
        repoInput.addEventListener('input', () => { repoName = repoInput.value })
        const createBtn = h('button', { class: 'wd-btn wd-btn-primary', type: 'button', dataset: { gitCreateRepoBtn: '1' }, onClick: async () => {
          createBtn.disabled = true
          setStatus(tr('settings.creatingPrivateRepoGitHubPushing'))
          try {
            const r = await api('/git/repo', { method: 'POST', body: { name: repoName.trim() || 'writing-desk-data' } })
            const sm = gitSyncMessage(r.sync)
            await reloadAll(tr('settings.createdPrivateRepository', { repo: (r.repo || ''), sm: (sm) }), r.sync && r.sync.ok ? 'wd-ok-text' : 'wd-warn-text')
            toast(r.sync && r.sync.ok ? tr('settings.githubPrivateRepositoryCreatedFirst') : tr('settings.repositoryCreatedButFirstPush'))
          } catch (e) {
            setStatus(e.message || tr('settings.failedCreatePrivateRepository'), 'wd-err-text')
            toast(e.message || tr('settings.failedCreatePrivateRepository'), 'err')
          }
          createBtn.disabled = false
        } }, ic('plus', 13), tr('settings.createPrivateRepo'))
        gitKids.push(h('div', { class: 'wd-set-inline' }, repoInput, createBtn))
        gitKids.push(h('div', { class: 'wd-data-sub' }, tr('settings.createsPrivateRepositorySameName')))

        gitKids.push(h('div', { class: 'wd-data-section-t' }, tr('settings.optionConnectExistingGitHubPrivate')))
        const remoteInput = h('input', { class: 'wd-input', placeholder: tr('settings.httpsGithubComOwnerRepo'), value: remoteDraft, dataset: { gitRemoteInput: '1' } })
        remoteInput.addEventListener('input', () => { remoteDraft = remoteInput.value })
        const branchInput = h('input', { class: 'wd-input wd-input-sm wd-set-branch', value: branchDraft, placeholder: 'main', dataset: { gitBranchInput: '1' } })
        branchInput.addEventListener('input', () => { branchDraft = branchInput.value })
        const autoPushCk = sw(autoPushDraft, { gitAutoPushCk: '1' }, tr('settings.autoPushGitHub'))
        autoPushCk.addEventListener('change', () => { autoPushDraft = autoPushCk.checked })
        const includeFilesCk = sw(includeFilesDraft, { gitIncludeFilesCk: '1' }, tr('settings.syncProjectAttachments'))
        includeFilesCk.addEventListener('change', () => { includeFilesDraft = includeFilesCk.checked })
        gitKids.push(h('div', { class: 'wd-set-field' }, h('label', null, tr('settings.remoteRepositoryURL')), remoteInput))
        gitKids.push(h('div', { class: 'wd-set-field wd-set-branch-row' }, h('label', null, tr('settings.branch2')), branchInput))
        gitKids.push(h('label', { class: 'wd-set-check' }, autoPushCk, tr('settings.autoPushGitHubWhenOff')))
        gitKids.push(h('label', { class: 'wd-set-check' }, includeFilesCk, tr('settings.syncOriginalProjectAttachmentsFiles')))
        const saveRow = h('div', { class: 'wd-set-actions' },
          h('button', { class: 'wd-btn wd-btn-primary', type: 'button', dataset: { gitSaveBtn: '1' }, onClick: async e => {
            const btn = e.currentTarget
            btn.disabled = true
            setStatus(tr('settings.savingGitConfigVerifyingPrivate'))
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
              const sm = r.sync ? gitSyncMessage(r.sync) : tr('settings.gitSettingsSaved')
              const bad = !!(r.sync && !r.sync.ok && !r.sync.committed && !r.sync.pushed) || !!(r.sync && r.sync.pushError)
              setStatus(sm, bad ? 'wd-err-text' : (r.sync && r.sync.warning ? 'wd-warn-text' : 'wd-ok-text'))
              toast(bad ? tr('settings.settingsSavedButFirstSync') : tr('settings.gitSettingsSaved'), bad ? 'warn' : '')
              refreshBackupHealth()
            } catch (err) {
              setStatus(err.message || tr('settings.failedSaveGitSettings'), 'wd-err-text')
              toast(err.message || tr('settings.failedSaveGitSettings'), 'err')
            }
            btn.disabled = false
          } }, ic('check', 13), tr('settings.saveConnect')),
          configured ? h('button', { class: 'wd-btn wd-btn-danger', type: 'button', dataset: { gitDisconnectBtn: '1' }, onClick: async () => {
            const ok = await confirmDialog({
              title: tr('settings.stopGitGitHubBackup'),
              message: tr('settings.stopsAutomaticCommitPushUnbinds'),
              confirmText: tr('settings.stopBackup'),
              danger: true,
            })
            if (!ok) return
            setStatus(tr('settings.stoppingGitBackup'))
            try {
              await api('/git/settings', { method: 'PUT', body: { remoteUrl: '', enabled: false } })
              await reloadAll(tr('settings.gitCloudBackupStoppedLocal'))
              toast(tr('settings.gitCloudBackupStopped'))
            } catch (err) {
              setStatus(err.message || tr('settings.failedStop'), 'wd-err-text')
            }
          } }, tr('settings.disconnect')) : null,
        )
        gitKids.push(saveRow)
        gitKids.push(h('div', { class: 'wd-data-note' }, ic('warn', 14), h('span', null,
          tr('settings.privateRepositoriesOnlyCredentialsAre'))))

        if (Array.isArray(g.log) && g.log.length) {
          gitKids.push(h('details', { class: 'wd-set-adv' },
            h('summary', null, (tr('settings.recentGitSyncHistory', { v: (g.log.length) }))),
            h('div', { class: 'wd-git-log' }, g.log.slice(0, 12).map(gitLogLine)),
          ))
        }

        const restoreKids = []
        restoreKids.push(h('div', { class: 'wd-data-sub' },
          tr('settings.clonesLatestCommitSpecifiedPrivate')))
        {
          const restoreRemoteInput = h('input', { class: 'wd-input', placeholder: tr('settings.ownerRepoHttpsGithubCom'), value: remoteDraft || '', dataset: { gitRestoreRemote: '1' } })
          const restoreBranchInput = h('input', { class: 'wd-input wd-input-sm wd-set-branch', value: branchDraft || 'main', placeholder: 'main', dataset: { gitRestoreBranch: '1' } })
          const restoreBtn = h('button', { class: 'wd-btn wd-btn-danger', type: 'button', dataset: { gitRestoreBtn: '1' }, onClick: async () => {
            const url = String(restoreRemoteInput.value || '').trim()
            const br = String(restoreBranchInput.value || '').trim() || 'main'
            if (!url) { setStatus(tr('settings.enterGitHubPrivateRepositoryURL'), 'wd-err-text'); toast(tr('settings.enterRepositoryURLRestoreFirst'), 'warn'); return }
            const ok = await confirmTypedDialog({
              title: tr('settings.label67'),
              message: (tr('settings.willCloneBranchLocallyOverwrite', { url: (url), br: (br) })),
              expected: tr('settings.overwriteRestorePhrase'),
              confirmText: tr('settings.overwriteRestorePhrase'),
              hint: tr('settings.overwriteRestorePhraseHint', { phrase: tr('settings.overwriteRestorePhrase') }),
            })
            if (!ok) return
            restoreBtn.disabled = true
            setStatus(tr('settings.cloningRestoringGitHubDoNot'))
            try {
              const r = await api('/git/restore', { method: 'POST', body: { remoteUrl: url, branch: br } })
              setStatus(tr('settings.restoredProjectsGitHubPreviousData', { projectCount: (r.projectCount), preRestorePath: (r.preRestorePath || 'backups/pre-restore-git/') }), 'wd-ok-text')
              toast(tr('settings.restoredProjectsGitHub', { projectCount: (r.projectCount) }))
              setTimeout(() => { try { location.reload() } catch { /* ignore */ } }, 900)
            } catch (err) {
              restoreBtn.disabled = false
              setStatus((err && err.message) || tr('settings.restoreGitHubFailed'), 'wd-err-text')
              toast((err && err.message) || tr('settings.restoreGitHubFailed'), 'err')
            }
          } }, ic('refresh', 13), tr('settings.restoreGitHub'))
          restoreKids.push(h('div', { class: 'wd-set-field' }, h('label', null, tr('settings.repositoryRestoreDefaultsCurrentConnection')), restoreRemoteInput))
          restoreKids.push(h('div', { class: 'wd-set-field wd-set-branch-row' }, h('label', null, tr('settings.branch2')), restoreBranchInput))
          restoreKids.push(h('div', { class: 'wd-set-actions' }, restoreBtn))
        }
        gitKids.push(h('details', { class: 'wd-set-adv wd-set-danger' },
          h('summary', null, tr('settings.dangerousActionSwitchDeviceOverwrite')),
          ...restoreKids,
        ))

        frag.appendChild(sec(tr('settings.label65'), gitKids))
        return frag
      }

      /* ───────────── 快捷键 ───────────── */
