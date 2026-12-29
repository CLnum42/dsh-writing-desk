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

      function buildProjectAi(ctx) {
        const proj = S.data.project
        const frag = h('div')
        if (!proj) return h('div', { class: 'wd-data-note' }, tr('settings.noWritingProjectIsOpen'))
        const models = Array.isArray(S.data.models) ? S.data.models : []
        const curModel = proj.model && proj.model.provider && proj.model.model ? { provider: proj.model.provider, model: proj.model.model } : null
        const baseModelValue = curModel ? modelValue(curModel) : ''
        const baseTone = String(proj.aiTone || '')
        const baseTerms = String(proj.aiTerminology || '')
        let draftModel = baseModelValue
        let draftTone = baseTone
        let draftTerms = baseTerms
        let applying = false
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

        const toneIn = h('textarea', { class: 'wd-input wd-form-textarea', rows: 3, maxlength: '500', dataset: { aiToneInput: '1' } })
        toneIn.value = baseTone
        toneIn.placeholder = appTone ? tr('settings.leaveBlankInheritAppDefault', { appTone: (appTone.slice(0, 40)) }) : tr('settings.eGRigorousRestrainedChinese')
        const termIn = h('textarea', { class: 'wd-input wd-form-textarea', rows: 4, maxlength: '1000', dataset: { aiTerminologyInput: '1' } })
        termIn.value = baseTerms
        termIn.placeholder = appTerms ? tr('settings.leaveBlankInheritAppDefault2', { appTerms: (appTerms.slice(0, 40)) }) : tr('settings.eGAlwaysUseForeignization')

        const buildPatch = () => {
          const body = {}
          if (draftModel !== baseModelValue) {
            let chosen = null
            if (draftModel) {
              const hit = models.find(m => modelValue(m) === draftModel) || (curModel && modelValue(curModel) === draftModel ? curModel : null)
              if (hit) chosen = { provider: hit.provider, model: hit.model }
            }
            body.model = chosen
          }
          if (draftTone !== baseTone) body.aiTone = draftTone
          if (draftTerms !== baseTerms) body.aiTerminology = draftTerms
          return body
        }
        const syncFooter = () => { if (ctx && typeof ctx.setFooter === 'function') ctx.setFooter({ dirty: Object.keys(buildPatch()).length > 0, apply: applyDraft, cancel: cancelDraft }) }
        const touch = () => syncFooter()
        function cancelDraft() {
          if (applying) return
          try { renderPanel({ keepStatus: true }) } catch { /* ignore */ }
        }
        async function applyDraft() {
          if (applying) return false
          const body = buildPatch()
          if (!Object.keys(body).length) { syncFooter(); return true }
          applying = true
          try {
            const ok = await patchProjectFields(body, tr('settings.aiPreferencesSaved'), {
              syncTitle: false,
              defaultOkText: tr('settings.aiPreferencesSaved'),
              failText: tr('settings.failedSaveAIPreferences'),
              refreshTopbar: true,
            })
            if (!ok) return false
            if (Object.prototype.hasOwnProperty.call(body, 'model') && body.model) {
              S.ui.model = { provider: body.model.provider, model: body.model.model }
              saveModelPref(S.ui.model)
            }
            try { renderPanel({ keepStatus: true }) } catch { /* ignore */ }
            return true
          } finally {
            applying = false
          }
        }

        modelSel.addEventListener('change', () => { draftModel = modelSel.value; touch() })
        toneIn.addEventListener('input', () => { draftTone = String(toneIn.value || ''); touch() })
        toneIn.addEventListener('change', () => { draftTone = String(toneIn.value || ''); touch() })
        termIn.addEventListener('input', () => { draftTerms = String(termIn.value || ''); touch() })
        termIn.addEventListener('change', () => { draftTerms = String(termIn.value || ''); touch() })

        frag.appendChild(sec(tr('settings.projectOverride'), [
          row(tr('settings.label56'), '', modelSel, 'project-ai.model'),
          h('div', { class: 'wd-set-field' }, h('label', null, tr('settings.longTermAcademicToneUp')), toneIn),
          h('div', { class: 'wd-set-field' }, h('label', null, tr('settings.terminologyNamePreferencesUpCharacters')), termIn),
        ]))
        syncFooter()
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
