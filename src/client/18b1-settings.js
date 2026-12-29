      function buildAppearance() {
        const frag = h('div')
        const langCur = appPref('uiLanguage', 'auto')
        const langOptions = [
          { id: 'auto', nativeName: '' },
          { id: 'zh-CN', nativeName: '简体中文' },
          { id: 'en', nativeName: 'English' },
        ]
        const langSel = h('select', { class: 'wd-input wd-select wd-no-i18n', dataset: { appLanguageSel: '1' }, 'aria-label': tr('settings.language'), title: tr('settings.languageHint') },
          langOptions.map(l => h('option', { value: l.id }, l.id === 'auto' ? tr('settings.languageAuto') : l.nativeName)),
        )
        langSel.value = (langCur === 'en' || langCur === 'zh-CN') ? langCur : 'auto'
        langSel.addEventListener('change', () => {
          setUiLanguage(langSel.value)
          render()
          try { closeModal(true) } catch { /* ignore */ }
          openSettingsPanel('appearance', { focusRow: 'appearance.language' })
        })
        frag.appendChild(sec('', [
          row(tr('settings.language'), '', langSel, 'appearance.language'),
        ]))
        const cur = WD_PAPER_THEME_VALUES.includes(S.ui.paperTheme) ? S.ui.paperTheme : 'xuan'
        const SERIF_PV = '"Songti SC", "STSong", "Noto Serif CJK SC", "SimSun", serif'
        // 纸色（批次 8）：每张卡片是一枚小纸片预览（画布 + 纸面 + 示例字），一眼看出纸色与正文字体
        const papers = [
          ['xuan', tr('paper.xuan'), tr('settings.softWarmWhiteSerifBody'), '#E9E3D6', '#FCFAF4', '#2B261F', true],
          ['warm', tr('paper.warm'), tr('settings.creamPaperSansSerifBody'), '#E3D8BF', '#FAF3E3', '#2B261F', false],
          ['ivory', tr('paper.ivory'), tr('settings.crispCoolWhiteSansSerif'), '#E6E8E3', '#FDFDFB', '#24211D', false],
          ['bamboo', tr('paper.bamboo'), tr('settings.paleCeladonPaperSerifBody'), '#D8E2DA', '#F3F7F2', '#232A24', true],
          ['lotus', tr('paper.lotus'), tr('settings.paleRosePaperSerifBody'), '#E5D5CE', '#FBF4F1', '#2B2321', true],
          ['gujuan', tr('paper.gujuan'), tr('settings.teaBrownBookPaperSerif'), '#DACBAA', '#F6EFDD', '#2E2718', true],
          ['ink', tr('paper.ink'), tr('settings.darkPaperSerifBody'), '#171614', '#24221F', '#ECE8E1', true],
          ['nightblue', tr('paper.nightblue'), tr('settings.deepBlueNightSerifBody'), '#171C22', '#1F252D', '#E6EAF0', true],
        ]
        frag.appendChild(sec(tr('settings.label2'), [
          h('div', { class: 'wd-look-themes', role: 'radiogroup', 'aria-label': tr('settings.label2') },
            papers.map(([k, label, hint, canvas, bg, ink, serif]) => h('button', {
              class: 'wd-look-theme' + (cur === k ? ' is-active' : ''), type: 'button', role: 'radio',
              'aria-checked': String(cur === k), dataset: { lookTheme: k }, title: tr(label) + ' — ' + tr(hint),
              onClick: () => { setPaperTheme(k); renderPanel() },
            },
              h('span', { class: 'wd-look-paper', style: { background: canvas } },
                h('span', { class: 'wd-look-paper-sheet', style: { background: bg, color: ink, fontFamily: serif ? SERIF_PV : 'inherit' } }, tr('settings.paperAa')),
              ),
              h('b', null, tr(label)), h('span', { class: 'wd-look-theme-hint' }, tr(hint)))),
          ),
        ]))
        const modes = [
          ['auto-time', tr('settings.autoTime'), tr('settings.xuanPaperDayInkNight'), 'linear-gradient(135deg, #FCFAF4 50%, #24221F 50%)'],
          ['auto', tr('paper.followHost'), tr('settings.followsDSHLightDarkXuan'), 'linear-gradient(135deg, #E9E3D6 50%, #171614 50%)'],
        ]
        frag.appendChild(sec(tr('settings.lightDarkMode'), [
          h('div', { class: 'wd-look-modes', role: 'radiogroup', 'aria-label': tr('settings.lightDarkMode') },
            modes.map(([k, label, hint, swatch]) => h('button', {
              class: 'wd-look-mode' + (cur === k ? ' is-active' : ''), type: 'button', role: 'radio',
              'aria-checked': String(cur === k), dataset: { lookMode: k }, title: tr(label) + ' — ' + tr(hint),
              onClick: () => { setPaperTheme(k); renderPanel() },
            }, h('i', { class: 'wd-look-swatch', style: { background: swatch } }),
              h('span', { class: 'wd-look-mode-t' }, h('b', null, tr(label)), h('span', null, tr(hint))))),
          ),
        ]))

        const densityCur = appPref('uiDensity', 'comfortable') === 'compact' ? 'compact' : 'comfortable'
        frag.appendChild(sec(tr('settings.interface'), [
          h('div', { class: 'wd-density-opts', role: 'radiogroup', 'aria-label': tr('settings.label3') },
            ([['comfortable', tr('settings.comfortable'), tr('settings.defaultSpacingControlHeight')], ['compact', tr('settings.compact'), tr('settings.tighterSpacingShowMoreOnce')]].map(([k, label, hint]) => h('button', {
              class: 'wd-density-opt' + (densityCur === k ? ' is-active' : ''), type: 'button', role: 'radio',
              'aria-checked': String(densityCur === k), dataset: { lookDensity: k },
              onClick: () => { setUiDensity(k); renderPanel() },
            }, h('b', null, tr(label)), h('span', null, tr(hint))))),
          ),
        ]))

        const indentCk = sw(S.ui.firstLineIndent !== false, { appearanceIndentCk: '1' }, tr('settings.label4'))
        indentCk.addEventListener('change', () => { setAppearancePref('firstLineIndent', indentCk.checked); noteSaved(tr('settings.appearanceSaved')) })
        const grainCk = sw(S.ui.paperGrain !== false, { appearanceGrainCk: '1' }, tr('settings.label5'))
        grainCk.addEventListener('change', () => { setAppearancePref('paperGrain', grainCk.checked); noteSaved(tr('settings.appearanceSaved')) })
        frag.appendChild(sec(tr('settings.paper'), [
          row(tr('settings.label4'), '', indentCk, 'appearance.indent'),
          row(tr('settings.label5'), '', grainCk, 'appearance.grain'),
        ]))
        return frag
      }

      /* ───────────── 写作习惯 ───────────── */

      function buildWriting() {
        const frag = h('div')

        const startupSel = h('select', { class: 'wd-input', dataset: { appStartupSel: '1' }, 'aria-label': tr('settings.label6') },
          h('option', { value: 'home' }, tr('settings.writingDeskHomeProjectList')),
          h('option', { value: 'lastProject' }, tr('settings.reopenLastEditedProject')),
        )
        startupSel.value = appPref('startup', 'home') === 'lastProject' ? 'lastProject' : 'home'
        startupSel.addEventListener('change', () => {
          saveAppPrefs({ startup: startupSel.value === 'lastProject' ? 'lastProject' : 'home' })
          noteSaved(tr('settings.startupSettingsSaved'))
        })

        const shellCk = sw(appPref('shellOverlay', true) !== false, { appShellOverlayCk: '1' }, tr('settings.label7'))
        shellCk.addEventListener('change', () => {
          const on = !!shellCk.checked
          setShellOverlay(on)
          noteSaved(tr('settings.writingHabitsSaved'))
        })

        const delaySel = h('select', { class: 'wd-input', dataset: { appAutoSaveSel: '1' }, 'aria-label': tr('settings.label8') },
          h('option', { value: '700' }, tr('settings.msRecommendedBarelyNoticeable')),
          h('option', { value: '1500' }, tr('settings.s')),
          h('option', { value: '3000' }, tr('settings.sFewerWrites')),
        )
        delaySel.value = String([700, 1500, 3000].includes(Number(appPref('autoSaveDelay', 700))) ? Number(appPref('autoSaveDelay', 700)) : 700)
        delaySel.addEventListener('change', () => {
          saveAppPrefs({ autoSaveDelay: Number(delaySel.value) || 700 })
          noteSaved(tr('settings.autosaveDelaySaved'))
        })

        const sqCk = sw(appPref('smartQuotes', true) !== false, { appSmartQuotes: '1' }, tr('settings.label9'))
        sqCk.addEventListener('change', () => { saveAppPrefs({ smartQuotes: !!sqCk.checked }); noteSaved(tr('settings.smartQuotesSaved')) })

        const targetIn = numInput(Number(appPref('defaultChapterTarget', 0)) || 0, { appDefaultChapterTarget: '1' }, 0, 1000000, 500)
        targetIn.style.maxWidth = '130px'
        wireNumber(targetIn, v => { saveAppPrefs({ defaultChapterTarget: v }); noteSaved(tr('settings.editorDefaultSettingsSaved')); return true }, { min: 0, max: 1000000, fallback: 0 })

        frag.appendChild(sec(tr('settings.startup'), [
          row(tr('settings.label6'), '', startupSel, 'writing.startup'),
          row(tr('settings.label7'), '', shellCk, 'writing.shell'),
        ]))

        frag.appendChild(sec(tr('settings.savingEditing'), [
          row(tr('settings.label8'), '', delaySel, 'writing.autoSaveDelay'),
          row(tr('settings.label9'), '', sqCk, 'writing.smartQuotes'),
          row(tr('settings.label10'), '', targetIn, 'writing.defaultChapterTarget'),
        ]))

        const hideInboxCk = sw(appPref('writingHideInbox', false) === true, { appWritingHideInboxCk: '1' }, tr('settings.label12'))
        hideInboxCk.addEventListener('change', () => {
          saveAppPrefs({ writingHideInbox: !!hideInboxCk.checked })
          if (S.ui.mode === 'library' && S.ui.noteView === 'board') { try { refreshRegion('lib') } catch { /* ignore */ } }
          noteSaved(hideInboxCk.checked ? tr('settings.unprocessedNotesAreExcludedBody') : tr('settings.offWritingSideShowsAll'))
        })
        frag.appendChild(sec(tr('settings.writingMaterials'), [
          row(tr('settings.label12'), tr('settings.affectsOnlyNoteCandidatesOutline'), hideInboxCk, 'writing.hideInbox'),
        ]))

        const paragraphCk = sw(appPref('focusParagraph', true) !== false, { appFocusParagraphCk: '1' }, tr('settings.enableParagraphFocusDefault'))
        const afterFocus = () => {
          focusInvalidatePrefsCache()
          { try { syncFocusDock() } catch { /* ignore */ } }
          noteSaved(tr('settings.focusModeDefaultSaved'))
        }
        paragraphCk.addEventListener('change', () => { saveAppPrefs({ focusParagraph: !!paragraphCk.checked }); afterFocus() })
        frag.appendChild(sec(tr('settings.focusModeDefaults'), [
          row(tr('settings.label11'), '', paragraphCk, 'writing.focusParagraph'),
        ]))
        return frag
      }

      /* ───────────── 检查与规范 ───────────── */

      function buildChecks() {
        const frag = h('div')
        const presetSel = h('select', { class: 'wd-input', dataset: { appDefaultStylePreset: '1' }, 'aria-label': tr('settings.label13') })
        presetSel.appendChild(h('option', { value: '' }, tr('settings.autoProjectGenreDefault')))
        if (typeof STYLE_PRESETS !== 'undefined') for (const pr of STYLE_PRESETS) presetSel.appendChild(h('option', { value: pr.id }, pr.label))
        const curPreset = String(appPref('defaultStylePreset', '') || '')
        presetSel.value = (typeof STYLE_PRESETS !== 'undefined' && STYLE_PRESETS.some(p => p.id === curPreset)) ? curPreset : ''
        presetSel.addEventListener('change', () => {
          const preset = presetSel.value && typeof STYLE_PRESETS !== 'undefined' && STYLE_PRESETS.some(p => p.id === presetSel.value) ? presetSel.value : ''
          saveAppPrefs({ defaultStylePreset: preset })
          noteSaved(tr('settings.conventionsChecksSaved'))
        })
        frag.appendChild(sec(tr('settings.label32'), [
          row(tr('settings.label13'), '', presetSel, 'checks.defaultStylePreset'),
        ]))

        const rules0 = appPref('lintRules', { terminology: true, punctuation: true, typo: true }) || {}
        const ruleCks = {}
        const saveRules = () => {
          const next = {}
          for (const key of ['terminology', 'punctuation', 'typo']) next[key] = ruleCks[key] ? !!ruleCks[key].checked : true
          saveAppPrefs({ lintRules: next })
          textLintReset()
          noteSaved(tr('settings.conventionsChecksSaved'))
        }
        const mkRule = (key, label, tip) => {
          const cb = sw(rules0[key] !== false, { appLintRule: key }, label)
          cb.title = tip || ''
          cb.addEventListener('change', saveRules)
          ruleCks[key] = cb
          return row(label, tip || '', cb, 'checks.lintRule.' + key)
        }
        const ignoreIn = h('textarea', { class: 'wd-input wd-form-textarea', rows: 3, dataset: { appLintIgnoreWords: '1' }, placeholder: tr('settings.oneIgnoredWordPerLine') })
        ignoreIn.value = (Array.isArray(appPref('lintIgnoreWords', [])) ? appPref('lintIgnoreWords', []) : []).join('\n')
        wireText(ignoreIn, v => {
          const words = String(v || '').split(/\n|[,，;；]/).map(x => x.trim()).filter(Boolean).slice(0, 200)
          saveAppPrefs({ lintIgnoreWords: words })
          textLintReset()
          noteSaved(tr('settings.conventionsChecksSaved'))
          return true
        })

        frag.appendChild(sec(tr('settings.localTextLint'), [
          mkRule('terminology', tr('settings.label14'), tr('settings.checkPreferredSpellingsUsingProject')),
          mkRule('punctuation', tr('settings.label15'), tr('settings.mixedEnglishChinesePunctuationDuplicate')),
          mkRule('typo', tr('settings.label16'), tr('settings.examplesIncludeObviousRepetitionsLike')),
          h('div', { class: 'wd-set-field', dataset: { settingKey: 'checks.ignoreWords' } },
            h('label', null, tr('settings.ignoredWordsOnePerLine'), resetGlyph('lintIgnoreWords', tr('settings.label17'))),
            ignoreIn,
          ),
        ]))

        if (S.data.project) {
          frag.appendChild(sec(tr('home.wcCurrentProject'), [
            h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { checksOpenTerminology: '1' }, onClick: () => go('terminology') }, ic('book', 13), tr('settings.preferredTerms')),
          ]))
        }
        return frag
      }

      /* ───────────── 助手（应用默认） ───────────── */

      function buildAssistant() {
        const frag = h('div')
        const models = Array.isArray(S.data.models) ? S.data.models : []
        const appModel = appPref('aiDefaultModel', null)
        const appTone = String(appPref('aiTone', '') || '')
        const appTerms = String(appPref('aiTerminology', '') || '')

        const appModelSel = h('select', { class: 'wd-input', dataset: { appAiModelSel: '1' }, 'aria-label': tr('settings.appDefaultModel') })
        appModelSel.appendChild(h('option', { value: '' }, tr('settings.notFixedFollowLastChoice')))
        const appSeen = new Set([''])
        for (const m of models) {
          const v = modelValue(m)
          if (appSeen.has(v)) continue
          appSeen.add(v)
          appModelSel.appendChild(h('option', { value: v }, m.name === m.model ? m.model : `${m.name} · ${m.model}`))
        }
        if (appModel && appModel.provider && appModel.model) {
          const v = modelValue(appModel)
          if (!appSeen.has(v)) appModelSel.appendChild(h('option', { value: v }, (tr('settings.currentAppDefault', { model: (appModel.model) }))))
          appModelSel.value = v
        } else appModelSel.value = ''
        appModelSel.addEventListener('change', () => {
          let chosen = null
          if (appModelSel.value) {
            const hit = models.find(m => modelValue(m) === appModelSel.value)
            chosen = hit ? { provider: hit.provider, model: hit.model } : (appModel ? { provider: appModel.provider, model: appModel.model } : null)
          }
          saveAppPrefs({ aiDefaultModel: chosen })
          noteSaved(tr('settings.appDefaultModelSaved'))
        })

        const appToneIn = h('textarea', { class: 'wd-input wd-form-textarea', rows: 2, maxlength: '500', dataset: { appAiToneInput: '1' }, placeholder: tr('settings.appDefaultToneEG') })
        appToneIn.value = appTone
        const appTermIn = h('textarea', { class: 'wd-input wd-form-textarea', rows: 2, maxlength: '1000', dataset: { appAiTerminologyInput: '1' }, placeholder: tr('settings.appDefaultTerminologyEG') })
        appTermIn.value = appTerms

        let aiLastTone = appTone
        let aiLastTerms = appTerms
        let aiSyncTimer = 0
        let aiSyncing = false
        let aiSyncAgain = false
        async function syncAppAiText() {
          if (aiSyncing) { aiSyncAgain = true; return }
          const tone = String(appToneIn.value || '').slice(0, 500)
          const terms = String(appTermIn.value || '').slice(0, 1000)
          if (tone === aiLastTone && terms === aiLastTerms) return
          const prevTone = aiLastTone
          const prevTerms = aiLastTerms
          aiLastTone = tone; aiLastTerms = terms
          saveAppPrefs({ aiTone: tone, aiTerminology: terms })
          aiSyncing = true
          try {
            await api('/data/settings', { method: 'PATCH', body: { aiTone: tone, aiTerminology: terms } })
            try { data = await api('/data/status') } catch { /* ignore */ }
            noteSaved(tr('settings.appLevelAIDefaultsSaved'))
          } catch (err) {
            // 服务端同步失败：回退已同步基线，下次失焦 / 修改会重发，不把失败当成已同步
            aiLastTone = prevTone
            aiLastTerms = prevTerms
            setStatus(tr('settings.localPreferencesSavedButSyncing') + ((err && err.message) || tr('settings.unknownError')), 'wd-warn-text')
          }
          aiSyncing = false
          if (aiSyncAgain) { aiSyncAgain = false; syncAppAiText() }
        }
        const focusFlush = () => { clearTimeout(aiSyncTimer); syncAppAiText() }
        for (const ta of [appToneIn, appTermIn]) {
          ta.addEventListener('input', () => { clearTimeout(aiSyncTimer); aiSyncTimer = setTimeout(syncAppAiText, 400) })
          ta.addEventListener('change', focusFlush)
          ta.addEventListener('blur', focusFlush)
        }

        frag.appendChild(sec(tr('settings.appDefault'), [
          row(tr('settings.label19'), '', appModelSel, 'assistant.defaultModel'),
          h('div', { class: 'wd-set-field', dataset: { settingKey: 'assistant.tone' } }, h('label', null, tr('settings.defaultAcademicToneMaxChars'), resetGlyph('aiTone', tr('settings.label20'))), appToneIn),
          h('div', { class: 'wd-set-field', dataset: { settingKey: 'assistant.terminology' } }, h('label', null, tr('settings.defaultTerminologyNamesMaxChars'), resetGlyph('aiTerminology', tr('settings.label21'))), appTermIn),
        ]))

        const autoReadCk = sw(appPref('assistantAutoRead', true) !== false, { appAiAutoRead: '1' }, tr('settings.label22'))
        const appRetainCk = sw(appPref('aiRetainChats', true) !== false, { appAiRetainChats: '1' }, tr('settings.label23'))
        const assistantV2Ck = sw(appPref('assistantWorkspaceV2', true) !== false, { appAiWorkspaceV2: '1' }, tr('settings.label24'))
        autoReadCk.addEventListener('change', () => {
          saveAppPrefs({ assistantAutoRead: !!autoReadCk.checked })
          noteSaved(autoReadCk.checked ? tr('settings.autoReadEnabledReadOnly') : tr('settings.autoReadDisabledConfirmationIs'))
        })
        appRetainCk.addEventListener('change', () => {
          saveAppPrefs({ aiRetainChats: !!appRetainCk.checked })
          patchDataSettings({ aiRetainChats: !!appRetainCk.checked }, tr('settings.appLevelAIDefaultsSaved'))
        })
        assistantV2Ck.addEventListener('change', () => {
          saveAppPrefs({ assistantWorkspaceV2: !!assistantV2Ck.checked })
          try { assistantV2PrefChanged(!!assistantV2Ck.checked) } catch { /* ignore */ }
          noteSaved(tr('settings.assistantWorkspaceSettingsSaved'))
        })

        frag.appendChild(sec(tr('settings.contextPrivacy'), [
          row(tr('settings.label22'), tr('settings.readOnlyLimitedThisProject'), autoReadCk, 'assistant.autoRead'),
          row(tr('settings.label23'), '', appRetainCk, 'assistant.retainChats'),
          row(tr('settings.label24'), '', assistantV2Ck, 'assistant.workspaceV2'),
        ]))

        // 本地向量服务（只存地址 / 模型）：写作台只连本机 OpenAI 兼容 /v1/embeddings 服务，不打包模型；
        // 向量库改由「当前项目 → 语义向量库」手动建立 / 更新，对话不再自动触发向量化。
        const embDefaults = { endpoint: 'http://127.0.0.1:1234', model: 'text-embedding-qwen3-embedding-0.6b' }
        const embCfg = (data && data.settings) || {}
        const embEndpointIn = h('input', { class: 'wd-input', type: 'text', maxlength: '300', spellcheck: 'false', autocomplete: 'off', dataset: { appEmbeddingEndpoint: '1' }, placeholder: embDefaults.endpoint })
        embEndpointIn.value = embCfg.embeddingEndpoint || embDefaults.endpoint
        wireText(embEndpointIn, v => {
          const ep = String(v || '').trim()
          if (!ep) { setStatus(tr('settings.enterLocalEmbeddingServiceURL'), 'wd-err-text'); return false }
          return patchDataSettings({ embeddingEndpoint: ep }, tr('settings.localEmbeddingServiceURLSaved'))
        }, 600)
        const embModelIn = h('input', { class: 'wd-input', type: 'text', maxlength: '160', spellcheck: 'false', autocomplete: 'off', dataset: { appEmbeddingModel: '1' }, placeholder: embDefaults.model })
        embModelIn.value = embCfg.embeddingModel || embDefaults.model
        wireText(embModelIn, v => {
          const mdl = String(v || '').trim()
          if (!mdl) { setStatus(tr('settings.enterLocalEmbeddingModelName'), 'wd-err-text'); return false }
          return patchDataSettings({ embeddingModel: mdl }, tr('settings.localEmbeddingModelNameSaved'))
        }, 600)
        const embTestOut = h('span', { class: 'wd-form-hint', dataset: { appEmbeddingTestResult: '1' }, 'aria-live': 'polite' }, '')
        const embTestBtn = h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { appEmbeddingTest: '1' } }, tr('settings.testConnection'))
        embTestBtn.addEventListener('click', async () => {
          embTestBtn.disabled = true
          embTestOut.className = 'wd-form-hint'
          embTestOut.textContent = tr('settings.testingLocalEmbeddingService')
          try {
            const r = await api('/embedding/test', { method: 'POST', body: { endpoint: String(embEndpointIn.value || '').trim(), model: String(embModelIn.value || '').trim() } })
            if (r && r.ok) {
              embTestOut.className = 'wd-form-hint wd-ok-text'
              embTestOut.textContent = (tr('settings.connectedDimsMs', { model: (r.model || ''), dim: (r.dim), latencyMs: (r.latencyMs) }))
            } else {
              embTestOut.className = 'wd-form-hint wd-err-text'
              embTestOut.textContent = tr('settings.connectionFailed', { r: (((r && r.error) || tr('settings.unknownError'))) })
            }
          } catch (e) {
            embTestOut.className = 'wd-form-hint wd-err-text'
            embTestOut.textContent = tr('settings.connectionFailed2', { e: (((e && e.message) || tr('settings.unknownError'))) })
          }
          embTestBtn.disabled = false
        })
        const embPanelChildren = [
          h('div', { class: 'wd-set-field', dataset: { settingKey: 'assistant.embeddingEndpoint' } }, h('label', null, tr('settings.localEmbeddingServiceURLLocal')), embEndpointIn),
          h('div', { class: 'wd-set-field', dataset: { settingKey: 'assistant.embeddingModel' } }, h('label', null, tr('settings.label27')), embModelIn),
          h('div', { class: 'wd-set-inline' }, embTestBtn, embTestOut),
        ]
        if (S.data.project) {
          embPanelChildren.push(h('div', { class: 'wd-set-inline' },
            h('button', { class: 'wd-btn wd-btn-sm wd-btn-ghost', type: 'button', dataset: { assistantOpenProjectEmbedding: '1' }, onClick: () => go('embedding') }, tr('settings.vectorStore')),
          ))
        }
        embPanelChildren.push(h('p', { class: 'wd-form-hint' }, tr('settings.storesOnlyURLModelName')))
        frag.appendChild(sec(tr('settings.label25'), embPanelChildren))
        frag.appendChild(sec(tr('settings.tasksHistory'), [
          h('div', { class: 'wd-set-inline' },
            h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { aiOpenTasks: '1' }, onClick: () => { openAiTasksModal() } }, ic('spark', 13), tr('settings.aiTaskLog')),
          ),
        ]))
        if (S.data.project) {
          frag.appendChild(h('div', { class: 'wd-set-inline' },
            h('button', { class: 'wd-btn wd-btn-sm wd-btn-ghost', type: 'button', dataset: { assistantOpenProjectAi: '1' }, onClick: () => go('project-ai') }, tr('settings.aiPreferences')),
          ))
        }
        return frag
      }

      /* ───────────── 导出 ───────────── */

      function buildExport() {
        const frag = h('div')
        const fmtSel = h('select', { class: 'wd-input', dataset: { appExportFormat: '1' } },
          h('option', { value: 'docx' }, tr('settings.wordDOCXPrimary')),
          h('option', { value: 'md' }, tr('settings.markdownPrimary')),
        )
        fmtSel.value = appPref('exportFormat', 'docx') === 'md' ? 'md' : 'docx'
        fmtSel.addEventListener('change', () => { saveAppPrefs({ exportFormat: fmtSel.value === 'md' ? 'md' : 'docx' }); noteSaved(tr('settings.defaultExportSettingsSaved')) })
        const scopeSel = h('select', { class: 'wd-input', dataset: { appExportScope: '1' } },
          h('option', { value: 'all' }, tr('nav.stepBody')),
          h('option', { value: 'current' }, tr('settings.currentSection')),
          h('option', { value: 'selected' }, tr('settings.selectedSections')),
        )
        scopeSel.value = ['all', 'current', 'selected'].includes(appPref('exportScope', 'all')) ? appPref('exportScope', 'all') : 'all'
        scopeSel.addEventListener('change', () => { saveAppPrefs({ exportScope: ['all', 'current', 'selected'].includes(scopeSel.value) ? scopeSel.value : 'all' }); noteSaved(tr('settings.defaultExportSettingsSaved')) })

        const useProfileCk = sw(appPref('exportUseProfile', true) !== false, { appExportUseProfile: '1' }, tr('settings.formatUsingExportFormatDefault'))
        useProfileCk.addEventListener('change', () => { saveAppPrefs({ exportUseProfile: !!useProfileCk.checked }); noteSaved(tr('settings.defaultExportSettingsSaved')) })
        const tocCk = sw(appPref('exportToc', true) !== false, { appExportToc: '1' }, tr('settings.generateTOCDefault'))
        tocCk.addEventListener('change', () => { saveAppPrefs({ exportToc: !!tocCk.checked }); noteSaved(tr('settings.defaultExportSettingsSaved')) })
        const pageCk = sw(appPref('exportPageNumbers', true) !== false, { appExportPageNumbers: '1' }, tr('settings.generateFooterPageNumbersDefault'))
        pageCk.addEventListener('change', () => { saveAppPrefs({ exportPageNumbers: !!pageCk.checked }); noteSaved(tr('settings.defaultExportSettingsSaved')) })
        const openCk = sw(appPref('exportOpenAfter', false) === true, { appExportOpenAfter: '1' }, tr('settings.label37'))
        openCk.addEventListener('change', () => { saveAppPrefs({ exportOpenAfter: !!openCk.checked }); noteSaved(tr('settings.defaultExportSettingsSaved')) })

        const tplSel = h('select', { class: 'wd-input', dataset: { appExportTemplate: '1' } },
          h('option', { value: 'standard' }, tr('settings.standardManuscript')),
          h('option', { value: 'thesis' }, tr('settings.thesis')),
          h('option', { value: 'manuscript' }, tr('settings.journalSubmission')),
        )
        const prefTpl = appPref('exportTemplate', 'standard')
        tplSel.value = ['standard', 'thesis', 'manuscript'].includes(prefTpl) ? prefTpl : 'standard'
        tplSel.addEventListener('change', () => { saveAppPrefs({ exportTemplate: ['standard', 'thesis', 'manuscript'].includes(tplSel.value) ? tplSel.value : 'standard' }); noteSaved(tr('settings.defaultExportSettingsSaved')) })

        frag.appendChild(sec(tr('settings.defaultFormatScope'), [
          row(tr('settings.label32'), '', fmtSel, 'export.format'),
          row(tr('settings.label33'), '', scopeSel, 'export.scope'),
        ]))
        frag.appendChild(sec(tr('settings.defaultWordLayout'), [
          row(tr('settings.label34'), '', useProfileCk, 'export.useProfile'),
          row(tr('settings.label35'), '', tocCk, 'export.toc'),
          row(tr('settings.label36'), '', pageCk, 'export.pageNumbers'),
        ]))
        frag.appendChild(sec(tr('settings.afterExport'), [
          row(tr('settings.label37'), '', openCk, 'export.openAfter'),
        ]))
        frag.appendChild(h('details', { class: 'wd-set-adv' },
          h('summary', null, tr('settings.advancedLegacyTemplateUsedWhen')),
          h('div', { class: 'wd-set-field' }, tplSel),
        ))
        frag.appendChild(h('div', { class: 'wd-set-inline' },
          h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { appExportOpenModal: '1' }, onClick: () => { if (!S.data.project) { toast(tr('settings.openWritingProjectFirst'), 'warn'); return } closeModal(true); openExportModal({}) } }, ic('download', 13), tr('settings.tryExport')),
        ))
        return frag
      }

      /* ───────────── 当前项目 · 项目信息 ───────────── */
