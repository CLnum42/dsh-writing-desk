      /* 项目信息设置：暂存草稿 → 底部「取消 / 应用」显式提交；避免每改一个字段就立即写库、也让取消真正可回退。 */
      function buildProjectInfo(ctx) {
        const frag = h('div')
        const proj = S.data.project
        if (!proj) return h('div', { class: 'wd-data-note' }, tr('settings.noProjectIsOpenEnter'))
        const archived = !!proj.archivedAt
        const meta = proj.meta || {}
        const base = {
          name: String(proj.name || ''),
          subtitle: String(proj.subtitle || ''),
          author: String(meta.author || ''),
          affiliation: String(meta.affiliation || ''),
          keywords: String(meta.keywords || ''),
          abstract: String(meta.abstract || ''),
          funding: String(meta.funding || ''),
          dueDate: String(meta.dueDate || ''),
          targetWords: Math.max(0, Number(meta.projectTargetWords) || 0),
          docKind: String(meta.docKind || ''),
          citationStyle: proj.citationStyle === 'apa' ? 'apa' : 'gb7714',
          includeSubcollections: !!(proj.zotero && proj.zotero.includeSubcollections),
          important: proj.important === true,
          colorMeanings: { ...(proj.colorMeanings && typeof proj.colorMeanings === 'object' ? proj.colorMeanings : {}) },
        }
        let draft = JSON.parse(JSON.stringify(base))
        let applying = false
        const sameObj = (a, b) => {
          const ka = Object.keys(a || {}).sort(), kb = Object.keys(b || {}).sort()
          return ka.length === kb.length && ka.every((k, i) => k === kb[i] && a[k] === b[k])
        }
        const buildPatch = () => {
          const body = {}
          const name = String(draft.name || '').trim()
          if (name !== base.name) body.name = name
          const subtitle = String(draft.subtitle || '').trim()
          if (subtitle !== base.subtitle) body.subtitle = subtitle
          const metaPatch = {}
          for (const k of ['author', 'affiliation', 'keywords', 'abstract', 'funding', 'dueDate', 'docKind']) {
            const v = String(draft[k] || '').trim()
            if (v !== String(base[k] || '')) metaPatch[k] = v
          }
          if (draft.targetWords !== base.targetWords) metaPatch.projectTargetWords = Math.max(0, Number(draft.targetWords) || 0)
          if (Object.keys(metaPatch).length) body.meta = metaPatch
          if (draft.citationStyle !== base.citationStyle) body.citationStyle = draft.citationStyle
          if (draft.includeSubcollections !== base.includeSubcollections) body.includeSubcollections = draft.includeSubcollections
          if (draft.important !== base.important) body.important = draft.important
          if (!sameObj(draft.colorMeanings, base.colorMeanings)) body.colorMeanings = { ...draft.colorMeanings }
          return body
        }
        const isDirty = () => Object.keys(buildPatch()).length > 0
        const syncFooter = () => { if (ctx && typeof ctx.setFooter === 'function') ctx.setFooter({ dirty: isDirty(), apply: applyDraft, cancel: cancelDraft }) }
        const touch = () => syncFooter()
        function cancelDraft() {
          if (applying) return
          try { renderPanel({ keepStatus: true }) } catch { /* ignore */ }
        }
        async function applyDraft() {
          if (applying) return false
          const body = buildPatch()
          if (!Object.keys(body).length) { syncFooter(); return true }
          if (Object.prototype.hasOwnProperty.call(body, 'name') && !body.name) {
            setStatus(tr('settings.titleCannotBeEmpty'), 'wd-err-text')
            return false
          }
          applying = true
          try {
            const ok = await patchProject(body, tr('settings.projectSettingsSaved'))
            if (!ok) return false
            if (body.citationStyle) {
              // 引用样式会影响正文里的引用标记、注释与右栏引用说明：原地补刷这些展示，不重建章节编辑面
              try { refreshRichCitationsInDom() } catch { /* ignore */ }
              try { refreshMaterialViews() } catch { /* ignore */ }
            }
            try { renderPanel({ keepStatus: true }) } catch { /* ignore */ }
            return true
          } finally {
            applying = false
          }
        }

        // 局部 PATCH：只提交当前字段；成功后回写 S.data.project / 统计 / 标题。
        async function patchProject(body, msg) {
          return patchProjectFields(body, msg, { updateStats: true })
        }

        const mkInput = (value, placeholder, dataset, extra = {}) => h('input', { class: 'wd-input', value: value || '', placeholder: placeholder || '', dataset, disabled: archived, ...extra })
        const bindInput = (el, apply, events) => {
          for (const ev of events || ['input', 'change']) el.addEventListener(ev, () => { apply(el); touch() })
          return el
        }

        const nameIn = mkInput(base.name, '', { projectNameInput: '1' })
        nameIn.style.width = '100%'
        bindInput(nameIn, el => { draft.name = String(el.value || '') })
        const subIn = mkInput(base.subtitle, tr('settings.optional'), { projectSubtitleInput: '1' })
        bindInput(subIn, el => { draft.subtitle = String(el.value || '') })
        const authorIn = mkInput(base.author, tr('settings.eGChenLin'), { projectAuthorInput: '1' })
        bindInput(authorIn, el => { draft.author = String(el.value || '') })
        const affIn = mkInput(base.affiliation, tr('settings.eGSchoolForeignLanguages'), { projectAffiliationInput: '1' })
        bindInput(affIn, el => { draft.affiliation = String(el.value || '') })

        // #2 关键词 chip 输入：回车 / 逗号 / 分号 / 失焦添加，点 × 移除；底层仍存成「；」分隔字符串（与导出、现有检查兼容）
        let kwList = metaKeywordsList(base.keywords)
        const kwChips = h('div', { class: 'wd-kw-chips', dataset: { projectKeywordsChips: '1' } })
        const kwIn = mkInput('', tr('settings.typeKeywordPressEnter'), { projectKeywordsInput: '1' })
        kwIn.className = 'wd-input wd-kw-entry'
        kwIn.disabled = archived
        const syncKeywords = () => { draft.keywords = kwList.join('；'); paintKwChips(); touch() }
        const paintKwChips = () => {
          kwChips.innerHTML = ''
          for (const kw of kwList) {
            const x = h('button', { class: 'wd-kw-x', type: 'button', title: tr('settings.removeThisKeyword'), 'aria-label': tr('settings.removeKeyword', { kw: (kw) }), disabled: archived, dataset: { projectKeywordRemove: kw }, onClick: () => { kwList = kwList.filter(k => k !== kw); syncKeywords() } }, '×')
            kwChips.appendChild(h('span', { class: 'wd-kw-chip', dataset: { projectKeywordChip: kw } }, h('span', null, kw), x))
          }
          if (!kwList.length) kwChips.appendChild(h('span', { class: 'wd-kw-empty' }, tr('settings.noKeywordsYet')))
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
          if (changed) syncKeywords()
        }
        kwIn.addEventListener('keydown', e => {
          if (!e) return
          if (!e.isComposing && (e.key === 'Enter' || e.key === ',' || e.key === '，' || e.key === ';' || e.key === '；')) { e.preventDefault(); addKwFromInput() }
          else if (e.key === 'Backspace' && !String(kwIn.value || '').trim() && kwList.length) { kwList = kwList.slice(0, -1); syncKeywords() }
        })
        kwIn.addEventListener('blur', () => { if (String(kwIn.value || '').trim()) addKwFromInput() })
        paintKwChips()

        const absIn = h('textarea', { class: 'wd-textarea wd-project-abstract', rows: '5', placeholder: tr('settings.writeItYourselfClickAI'), dataset: { projectAbstractInput: '1' }, disabled: archived })
        absIn.value = base.abstract
        bindInput(absIn, el => { draft.abstract = String(el.value || '') })
        const mkAiMeta = (kind, label) => h('button', {
          class: 'wd-btn wd-btn-sm wd-meta-ai-btn', type: 'button', dataset: { metaGenerate: kind }, disabled: archived,
          title: kind === 'abstract' ? tr('settings.aiReadsSectionBodyDraft') : kind === 'keywords' ? tr('settings.aiDraftsKeywordsTitleSections') : tr('settings.aiReadsSectionBodyDraft2'),
          onClick: () => openMetaGenerateModal(kind, { reopenSettings: true }),
        }, ic('spark', 13), label)
        const fundIn = mkInput(base.funding, tr('settings.optionalFundingProjectNameNumber'), { projectFundingInput: '1' })
        bindInput(fundIn, el => { draft.funding = String(el.value || '') })
        const dueIn = mkInput(base.dueDate, '', { projectDueDateInput: '1' }, { type: 'date' })
        bindInput(dueIn, el => { draft.dueDate = String(el.value || '') })
        const targetIn = h('input', { class: 'wd-input wd-input-num', type: 'number', min: '0', step: '1000', value: String(base.targetWords), dataset: { projectTargetWordsInput: '1' }, disabled: archived })
        targetIn.style.maxWidth = '180px'
        bindInput(targetIn, el => { draft.targetWords = Math.max(0, Math.round(Number(el.value) || 0)) })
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
        kindSel.value = docKindOpts.some(o => o.value === base.docKind) ? base.docKind : ''
        kindSel.addEventListener('change', () => { draft.docKind = kindSel.value; touch() })
        const styleSel = h('select', { class: 'wd-input', dataset: { projectCitationStyleSel: '1' }, disabled: archived },
          h('option', { value: 'gb7714' }, tr('project.styleGbOption')),
          h('option', { value: 'apa' }, 'APA 7'),
        )
        styleSel.value = base.citationStyle
        styleSel.addEventListener('change', () => { draft.citationStyle = styleSel.value; touch() })
        const includeChk = sw(base.includeSubcollections, { projectIncludeSubcollections: '1' }, tr('settings.label49'))
        includeChk.disabled = archived
        includeChk.addEventListener('change', () => { draft.includeSubcollections = !!includeChk.checked; touch() })
        const importantChk = sw(base.important, { projectImportant: '1' }, tr('settings.label50'))
        importantChk.disabled = archived
        importantChk.addEventListener('change', () => { draft.important = !!importantChk.checked; touch() })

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
        const meaningInputs = MATERIAL_COLOR_MEANING_PALETTE.map(({ hex, label }) => {
          const inp = mkInput(base.colorMeanings[hex] || '', tr('settings.optionalMeaningEGCore'), { projectColorMeaningInput: '1', colorHex: hex }, { maxlength: '40' })
          bindInput(inp, el => {
            const val = String(el.value || '').trim().slice(0, 40)
            if (val) draft.colorMeanings[hex] = val
            else delete draft.colorMeanings[hex]
          })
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
        syncFooter()
        return frag
      }

