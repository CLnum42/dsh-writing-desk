      function buildShortcuts() {
        const frag = h('div')
        const draft = { ...shortcutOverridesMap() }
        const rows = {}
        const cleanDraft = () => {
          const clean = {}
          for (const a of SHORTCUT_ACTION_DEFS) {
            const v = draft[a.id] ? normalizeShortcutCombo(draft[a.id]) : ''
            if (v && v !== a.def) clean[a.id] = v
          }
          return clean
        }
        const persist = msg => {
          saveAppPrefs({ shortcutOverrides: cleanDraft() })
          noteSaved(msg || tr('settings.shortcutsSaved'))
        }
        const paintRows = () => {
          for (const a of SHORTCUT_ACTION_DEFS) {
            const r = rows[a.id]
            if (!r) continue
            r.kbd.textContent = formatShortcutCombo(draft[a.id] || a.def)
            r.reset.disabled = !draft[a.id]
            r.row.classList.toggle('is-custom', !!draft[a.id])
          }
        }
        for (const a of SHORTCUT_ACTION_DEFS) {
          const kbd = h('kbd', { class: 'wd-kbd', dataset: { appKeyKbd: a.id } })
          const capBtn = h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { appKeyCapture: a.id } }, tr('settings.rebind'))
          const resetBtn = h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { appKeyReset: a.id } }, tr('settings.default'))
          const row = h('div', { class: 'wd-shortcut-row' },
            h('span', null, a.label, h('span', { class: 'wd-data-sub', style: { marginLeft: '6px', display: 'inline' } }, (tr('settings.default2', { def: (formatShortcutCombo(a.def)) })))),
            h('span', { class: 'wd-shortcut-keys' }, kbd, capBtn, resetBtn),
          )
          rows[a.id] = { kbd, reset: resetBtn, row }
          resetBtn.addEventListener('click', () => { delete draft[a.id]; paintRows(); persist(tr('settings.shortcutRestoredDefault')) })
          capBtn.addEventListener('click', () => {
            let done = false
            const finish = () => {
              if (done) return
              done = true
              capBtn.textContent = tr('settings.rebind')
              document.removeEventListener('keydown', onKey, true)
            }
            const onKey = ev => {
              if (done) return
              // 改键中弹窗被关掉（点关闭 / 点遮罩）：摘掉监听、不吞按键，避免下一次真实按键被当成改键输入
              if (row && document.body && document.body.contains && !document.body.contains(row)) { finish(); return }
              ev.preventDefault()
              ev.stopPropagation()
              if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation()
              if (ev.key === 'Escape' && !ev.metaKey && !ev.altKey && !ev.shiftKey && !ev.ctrlKey) { finish(); return }
              if (['Shift', 'Alt', 'Meta', 'Control', 'CapsLock'].includes(ev.key)) return
              const combo = eventShortcutCombo(ev)
              if (!combo) { toast(tr('settings.thisKeyCannotBeShortcut'), 'warn'); return }
              const clash = SHORTCUT_ACTION_DEFS.find(x => x.id !== a.id && (draft[x.id] || x.def) === combo)
              if (clash) { toast(tr('settings.conflictsChooseAnotherCombination', { label: (clash.label), formatShortcutCombo: (formatShortcutCombo(combo)) }), 'warn'); return }
              if (combo === a.def) delete draft[a.id]
              else draft[a.id] = combo
              paintRows()
              finish()
              persist(tr('settings.shortcutsSaved'))
            }
            document.addEventListener('keydown', onKey, true)
            capBtn.textContent = tr('settings.pressNewShortcutEscCancel')
          })
          frag.appendChild(row)
        }
        paintRows()
        frag.appendChild(h('div', { class: 'wd-data-note', style: { marginTop: '8px' } }, ic('warn', 14), h('span', null, tr('settings.kBNAreHandled'))))
        frag.appendChild(h('div', { class: 'wd-set-actions' },
          h('button', { class: 'wd-btn', type: 'button', dataset: { appKeysResetAll: '1' }, onClick: () => {
            saveAppPrefs({ shortcutOverrides: {} })
            for (const a of SHORTCUT_ACTION_DEFS) delete draft[a.id]
            paintRows()
            toast(tr('settings.allShortcutsRestoredDefaults'))
            noteSaved(tr('settings.allShortcutsRestoredDefaults'))
          } }, ic('refresh', 13), tr('settings.restoreAllDefaults')),
        ))
        return frag
      }

      /* ───────────── 关于与诊断 ───────────── */

      async function applyAppSettingsPack(pack) {
        if (!pack || pack.app !== 'writing-desk' || pack.kind !== 'app-settings' || !pack.appPrefs || typeof pack.appPrefs !== 'object' || Array.isArray(pack.appPrefs)) {
          throw new Error(tr('settings.notWritingDeskAppSettings'))
        }
        const clean = readAppPrefs(pack.appPrefs)
        // 不把别的设备 / 别的包里的「上次打开的项目」带进来
        clean.lastProjectId = S.data.project && S.data.project.id ? S.data.project.id : ''
        replaceAppPrefs(clean)
        let serverSynced = false
        if (pack.serverSettings && typeof pack.serverSettings === 'object' && !Array.isArray(pack.serverSettings)) {
          const patch = {}
          for (const k of ['autoBackup', 'includeFiles', 'autoKeepRecent', 'autoKeepDays', 'importantKeepDays', 'healthReminder', 'trashRetentionDays', 'encryptBackups', 'aiTone', 'aiTerminology']) {
            if (Object.prototype.hasOwnProperty.call(pack.serverSettings, k)) patch[k] = pack.serverSettings[k]
          }
          if (Object.keys(patch).length) {
            try { await api('/data/settings', { method: 'PATCH', body: patch }); serverSynced = true } catch { serverSynced = false }
          } else serverSynced = true
        }
        try { setPaperTheme(clean.paperTheme) } catch { /* ignore */ }
        try { applyDensityDom() } catch { /* ignore */ }
        try { focusInvalidatePrefsCache() } catch { /* ignore */ }
        const prevShell = S.ui.shellOverlay !== false
        const nextShell = clean.shellOverlay !== false
        if (prevShell !== nextShell) { try { setShellOverlay(nextShell) } catch { /* ignore */ } }
        else { try { render() } catch { /* ignore */ } }
        toast(serverSynced ? tr('settings.appSettingsImportedApplied') : tr('settings.localAppSettingsImportedServer'))
      }

      function buildAbout() {
        const frag = h('div')
        const version = (S.data.health && S.data.health.version) || '0.1.0'
        const dataDir = S.data.dataDir || (S.data.health && S.data.health.dataDir) || data.backupsDir || ''
        const diag = {
          app: 'writing-desk', version,
          dataDir,
          localStorageKeys: (() => { try { return Object.keys(localStorage).filter(k => k.startsWith('writing-desk:')).sort() } catch { return [] } })(),
          appPrefs: readAppPrefs(),
          project: S.data.project ? { id: S.data.project.id, name: S.data.project.name, docKind: S.data.project.meta && S.data.project.meta.docKind, styleProfile: !!S.data.project.styleProfile } : null,
          counts: {
            projects: (S.data.projects || []).length,
            chapters: flattenOutline(S.data.outline || []).length,
            notes: (S.data.notes || []).length,
            files: (S.data.files || []).length,
            refs: (S.data.refs || []).length,
            versions: (S.data.versions || []).length,
            models: (S.data.models || []).length,
          },
          plugins: 'dsh-writing-desk',
          generatedAt: new Date().toISOString(),
        }
        const diagText = () => JSON.stringify(diag, null, 2)

        frag.appendChild(sec(tr('settings.currentEnvironment'), [
          h('div', { class: 'wd-data-sub' }, (tr('settings.versionPluginDshWritingDesk', { version: (version) }))),
          h('div', { class: 'wd-data-sub', title: dataDir }, (tr('settings.dataFolder', { dataDir: (dataDir || tr('settings.notReturned')) }))),
          h('div', { class: 'wd-data-sub' }, (tr('settings.projectsSectionsNotesReferencesVersions', { projects: (diag.counts.projects), chapters: (diag.counts.chapters), notes: (diag.counts.notes), refs: (diag.counts.refs), versions: (diag.counts.versions), models: (diag.counts.models) }))),
        ]))

        const ta = h('textarea', { class: 'wd-input wd-form-textarea', rows: 8, readonly: 'readonly', dataset: { appAboutDiag: '1' } })
        ta.style.fontFamily = 'var(--wd-mono)'
        ta.style.fontSize = 'var(--wd-fs-micro)'
        ta.value = diagText()
        frag.appendChild(h('details', { class: 'wd-set-adv' },
          h('summary', null, tr('settings.diagnostics')),
          ta,
          h('div', { class: 'wd-set-actions' },
            h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { appAboutCopyDiag: '1' }, onClick: async () => {
              try {
                if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(diagText())
                else { ta.select(); document.execCommand('copy') }
                toast(tr('settings.diagnosticsCopied'))
              } catch { toast(tr('settings.copyFailedSelectTextBox'), 'warn') }
            } }, ic('note', 12), tr('settings.copyDiagnostics')),
            h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { appAboutDownloadDiag: '1' }, onClick: () => {
              const blob = new Blob([diagText()], { type: 'application/json' })
              const url = URL.createObjectURL(blob)
              const a = document.createElement('a')
              a.href = url; a.download = 'writing-desk-diagnostics.json'; a.style.display = 'none'
              document.body.appendChild(a); a.click(); a.remove()
              setTimeout(() => { try { URL.revokeObjectURL(url) } catch { /* ignore */ } }, 2000)
            } }, ic('download', 12), tr('settings.downloadJSON')),
          ),
        ))

        frag.appendChild(sec(tr('settings.label70'), [
          h('div', { class: 'wd-data-sub' }, tr('settings.packagesLocalAppPreferencesServer')),
        ]))
        const importInput = h('input', { type: 'file', accept: '.json,application/json', style: { display: 'none' }, dataset: { appSettingsImportFile: '1' } })
        importInput.addEventListener('change', async () => {
          const f = importInput.files && importInput.files[0]
          if (!f) return
          try {
            const txt = await f.text()
            await applyAppSettingsPack(JSON.parse(txt))
          } catch (e) { toast(tr('settings.importFailed') + ((e && e.message) || tr('settings.incorrectFileFormat')), 'err') }
          try { importInput.value = '' } catch { /* ignore */ }
        })
        frag.appendChild(importInput)
        frag.appendChild(h('div', { class: 'wd-set-actions' },
          (h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { appSettingsExportBtn: '1' }, onClick: async () => {
            try {
              let serverSettings = {}
              try { const st = await api('/data/status'); serverSettings = (st && st.settings) || {} } catch { /* ignore */ }
              const pack = { app: 'writing-desk', kind: 'app-settings', version: 1, exportedAt: new Date().toISOString(), appPrefs: readAppPrefs(), serverSettings }
              downloadBlob(new Blob([JSON.stringify(pack, null, 2)], { type: 'application/json' }), 'writing-desk-app-settings.json')
              toast(tr('settings.appSettingsExportedWritingDesk'))
            } catch (e) { toast(tr('settings.failedSaveExportSettings') + ((e && e.message) || tr('settings.unknownError')), 'err') }
          } }, ic('download', 12), tr('settings.exportSettings'))),
          h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { appSettingsImportBtn: '1' }, onClick: () => { try { importInput.click() } catch { /* ignore */ } } }, ic('note', 12), tr('settings.importSettings')),
        ))
        frag.appendChild(h('div', { class: 'wd-data-sub' }, tr('settings.appearanceDensityWindowShellApply')))

        frag.appendChild(sec(tr('settings.resetCleanup'), [
          h('div', { class: 'wd-set-actions' },
            h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { appAboutResetLayout: '1' }, onClick: async () => {
              const ok = await confirmDialog({ title: tr('settings.resetLayoutPreferences'), message: tr('settings.restoresSidebarTogglesWidthsAll'), confirmText: tr('settings.resetLayout') })
              if (!ok) return
              try { localStorage.removeItem('writing-desk:layout') } catch { /* ignore */ }
              S.transient.panePrefs = { left: true, right: true, outlineWidth: 260, rightWidth: 320 }
              S.transient.activePaneLayoutKey = currentPaneLayoutKey()
              applyPaneLayout(S.transient.activePaneLayoutKey)
              savePaneLayoutSnapshot(S.transient.activePaneLayoutKey)
              noteSaved(tr('settings.layoutPreferencesResetSidebarToggles'))
              toast(tr('settings.layoutPreferencesReset'))
              { try { render() } catch { /* ignore */ } }
            } }, ic('refresh', 12), tr('settings.label71')),
            h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { appAboutClearCache: '1' }, onClick: async () => {
              const ok = await confirmDialog({ title: tr('settings.clearCacheSearchIndex'), message: tr('settings.clearsNoteFullTextFile'), confirmText: tr('settings.label72') })
              if (!ok) return
              invalidateNoteFullCache(); S.cache.fileText = {}; S.cache.candidateCount = null
              try { if (typeof MODELS_CACHE_KEY !== 'undefined') localStorage.removeItem(MODELS_CACHE_KEY) } catch { /* ignore */ }
              try { await api('/derived', { method: 'DELETE' }) } catch { /* 索引缓存清理失败不影响客户端缓存清理 */ }
              noteSaved(tr('settings.cacheSearchIndexCleared'))
              toast(tr('settings.cacheSearchIndexCleared'))
              { try { render() } catch { /* ignore */ } }
            } }, ic('trash', 12), tr('settings.label72')),
          ),
        ]))
        frag.appendChild(h('div', { class: 'wd-data-note' }, ic('warn', 14), h('span', null, tr('settings.whenTroubleshootingCopyDiagnosticsAbove'))))
        return frag
      }

      /* ───────────── 导航与面板切换 ───────────── */

      function buildNav() {
        sideEl.innerHTML = ''
        const navSelect = h('select', { class: 'wd-set-navselect', 'aria-label': tr('settings.settingsCategories'), dataset: { settingsPanelSelect: '1' }, onChange: e => go(e.currentTarget.value) })
        for (const g of SETTINGS_PANEL_GROUPS) {
          if (g.id === 'project' && !S.data.project) continue
          for (const [id, labelKey] of g.items) navSelect.appendChild(h('option', { value: id }, `${tr(g.labelKey)} · ${tr(labelKey)}`))
        }
        navSelect.value = panel
        sideEl.appendChild(navSelect)
        for (const g of SETTINGS_PANEL_GROUPS) {
          if (g.id === 'project' && !S.data.project) continue
          const head = h('div', { class: 'wd-set-group' },
            h('span', { class: 'wd-set-group-t' }, tr(g.labelKey)),
            g.id === 'project' ? h('span', { class: 'wd-set-group-sub', dataset: { settingsProjectName: '1' }, title: S.data.project ? S.data.project.name : '' }, S.data.project ? S.data.project.name : '') : null,
          )
          sideEl.appendChild(head)
          for (const [id, label] of g.items) {
            sideEl.appendChild(h('button', {
              class: 'wd-set-nav' + (panel === id ? ' is-active' : ''), type: 'button',
              dataset: { settingsPanel: id }, 'aria-current': panel === id ? 'page' : null,
              onClick: () => go(id),
            }, tr(label)))
          }
        }
        sideEl.appendChild(h('div', { class: 'wd-set-side-foot' },
          h('button', { class: 'wd-linkbtn', type: 'button', dataset: { settingsResetAll: '1' }, onClick: () => openResetDefaultsDialog() }, tr('settings.restoreDefaults')),
        ))
      }

      function applyDefaultGroups(groups) {
        const patch = {}
        const take = keys => { for (const k of keys) { const v = DEFAULT_APP_PREFS[k]; patch[k] = v && typeof v === 'object' ? JSON.parse(JSON.stringify(v)) : v } }
        if (groups.appearance) take(['paperTheme', 'firstLineIndent', 'paperGrain', 'uiDensity'])
        if (groups.writing) take(['startup', 'autoSaveDelay', 'shellOverlay', 'focusParagraph', 'smartQuotes', 'defaultChapterTarget'])
        if (groups.checks) take(['defaultStylePreset', 'lintRules', 'lintIgnoreWords'])
        if (groups.assistant) take(['aiDefaultModel', 'aiTone', 'aiTerminology', 'assistantAutoRead', 'aiRetainChats', 'assistantWorkspaceV2'])
        if (groups.export) take(['exportFormat', 'exportScope', 'exportUseProfile', 'exportTemplate', 'exportToc', 'exportPageNumbers', 'exportOpenAfter'])
        if (groups.shortcuts) take(['shortcutOverrides'])
        if (!Object.keys(patch).length) return
        const prevShell = S.ui.shellOverlay !== false
        saveAppPrefs(patch)
        if (groups.appearance) {
          S.ui.paperTheme = patch.paperTheme
          S.ui.firstLineIndent = patch.firstLineIndent !== false
          S.ui.paperGrain = patch.paperGrain !== false
          applyAppearance()
          applyHostTheme()
          applyDensityDom()
        }
        if (groups.writing) {
          focusInvalidatePrefsCache()
          { try { syncFocusDock() } catch { /* ignore */ } }
          if (prevShell !== (patch.shellOverlay !== false)) setShellOverlay(patch.shellOverlay !== false)
        }
        if (groups.checks) textLintReset()
        if (groups.assistant) {
          try { assistantV2PrefChanged(patch.assistantWorkspaceV2 === true) } catch { /* ignore */ }
          patchDataSettings({
            aiTone: patch.aiTone || '', aiTerminology: patch.aiTerminology || '', aiRetainChats: patch.aiRetainChats !== false,
            embeddingEndpoint: 'http://127.0.0.1:1234', embeddingModel: 'text-embedding-qwen3-embedding-0.6b',
          }, tr('settings.defaultsRestored'))
        }
        renderPanel()
        noteSaved(tr('settings.defaultsRestored'))
        toast(tr('settings.defaultsRestored'))
      }

      function openResetDefaultsDialog() {
        const defs = [
          ['appearance', tr('settings.panelAppearance'), tr('settings.paperThemeInterfaceDensityFirst')],
          ['writing', tr('settings.panelWriting'), tr('settings.openStartupAutosaveDelaySmart')],
          ['checks', tr('settings.checksConventions'), tr('settings.defaultConventionPresetsTextLint')],
          ['assistant', tr('shell.assistantLabel'), tr('settings.appDefaultModelToneTerminology')],
          ['export', tr('shell.exportAria'), tr('settings.defaultFormatScopeLayoutOpen')],
          ['shortcuts', tr('settings.label68'), tr('settings.restoreAllDefaultShortcuts')],
        ]
        const boxes = {}
        const content = h('div', null,
          h('p', { class: 'wd-data-sub' }, tr('settings.resetsAppPreferencesOnlyProject')),
          defs.map(([id, label, desc]) => {
            const cb = h('input', { type: 'checkbox', dataset: { settingsResetGroup: id } })
            cb.checked = true
            boxes[id] = cb
            return h('label', { class: 'wd-set-reset-group' }, cb, h('span', null, h('b', null, label), h('span', { class: 'wd-set-row-d' }, desc)))
          }),
        )
        showModal({
          title: tr('settings.restoreDefaults2'), width: 460, content,
          footer: [
            h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, tr('common.cancel')),
            h('button', { class: 'wd-btn wd-btn-primary', type: 'button', dataset: { settingsResetApply: '1' }, onClick: () => {
              const groups = {}
              for (const id of Object.keys(boxes)) groups[id] = !!boxes[id].checked
              if (!Object.keys(groups).some(k => groups[k])) return
              closeModal(true)
              applyDefaultGroups(groups)
            } }, tr('settings.restoreSelected')),
          ],
        })
      }

      function syncNav() {
        const searching = !!(searchQuery && String(searchQuery).trim())
        for (const b of sideEl.querySelectorAll('[data-settings-panel]')) {
          const on = !searching && b.dataset.settingsPanel === panel
          b.classList.toggle('is-active', on)
          if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current')
        }
        const ns = sideEl.querySelector('[data-settings-panel-select]')
        if (ns) ns.value = panel
      }

      function go(id) {
        const next = settingsNormalizePanel(id) || 'appearance'
        if (!S.data.project && SETTINGS_PROJECT_PANELS[next]) return
        panel = next
        S.ui.lastSettingsPanel = next
        searchQuery = ''
        if (searchInput) searchInput.value = ''
        renderPanel()
      }

      function buildSearchResults(q) {
        const ql = q.toLowerCase()
        const tokens = ql.split(/\s+/).filter(Boolean)
        const hits = SETTINGS_SEARCH_ENTRIES.filter(e => {
          const label = tr(e.labelKey)
          const blob = (label + ' ' + (e.keywords || '') + ' ' + e.labelKey).toLowerCase()
          return tokens.every(t => blob.indexOf(t) >= 0)
        })
        if (!hits.length) return h('div', { class: 'wd-set-empty' }, (tr('settings.noSettingsMatch', { q: (q) })))
        return h('div', { class: 'wd-set-results' },
          hits.slice(0, 60).map(e => {
            const label = tr(e.labelKey)
            return h('button', {
              class: 'wd-set-result', type: 'button', dataset: { settingsResult: e.key || e.labelKey },
              onClick: () => jumpSetting(e),
            }, h('span', { class: 'wd-set-result-t' }, label), h('span', { class: 'wd-set-result-p' }, tr(SETTINGS_PANEL_LABELS[e.panel] || 'common.settings')))
          }),
        )
      }

      function focusSettingRow(key) {
        if (!key) return false
        let target = null
        const all = mainEl.querySelectorAll('[data-setting-key]')
        for (const n of all) { if (n.dataset && n.dataset.settingKey === key) { target = n; break } }
        if (!target) return false
        try { target.scrollIntoView({ block: 'center' }) } catch { /* ignore */ }
        target.classList.add('is-found')
        setTimeout(() => { try { target.classList.remove('is-found') } catch { /* ignore */ } }, 1800)
        return true
      }

      function jumpSetting(e) {
        searchQuery = ''
        if (searchInput) searchInput.value = ''
        go(e.panel)
        if (e.key && focusSettingRow(e.key)) return
        let target = null
        const nodes = mainEl.querySelectorAll('.wd-set-row-t, .wd-set-field > label, .wd-set-sec-t, summary')
        for (const n of nodes) {
          if ((n.textContent || '').indexOf(tr(e.labelKey)) >= 0) { target = n.closest('.wd-set-row, .wd-set-field, .wd-set-sec, details') || n; break }
        }
        if (target) {
          try { target.scrollIntoView({ block: 'center' }) } catch { /* ignore */ }
          target.classList.add('is-found')
          setTimeout(() => { try { target.classList.remove('is-found') } catch { /* ignore */ } }, 1800)
        }
      }

      function buildPanel(id, ctx) {
        switch (id) {
          case 'appearance': return buildAppearance()
          case 'writing': return buildWriting()
          case 'checks': return buildChecks()
          case 'assistant': return buildAssistant()
          case 'export': return buildExport()
          case 'project-info': return buildProjectInfo(ctx)
          case 'style-profile': return buildStyleProfilePanel()
          case 'terminology': return buildTerminology()
          case 'project-ai': return buildProjectAi(ctx)
          case 'embedding': return buildProjectEmbeddingPanel()
          case 'backup': return buildBackup()
          case 'shortcuts': return buildShortcuts()
          case 'about': return buildAbout()
          default: return h('div', { class: 'wd-data-note' }, tr('settings.unknownSettingsPanel'))
        }
      }

      function renderPanel(opts) {
        if (!mainEl) return
        const keepStatus = !!(opts && opts.keepStatus)
        const sq = String(searchQuery || '').trim()
        const prevScroll = mainEl.querySelector('.wd-settings-panel')
        if (prevScroll && mainEl.dataset.settingsPanel === panel) panelScroll[panel] = prevScroll.scrollTop
        mainEl.innerHTML = ''
        if (sq) {
          mainEl.dataset.settingsPanel = 'search'
          mainEl.setAttribute('data-search-results', '1')
          mainEl.appendChild(h('div', { class: 'wd-set-head' },
            h('h2', { class: 'wd-set-title' }, tr('settings.searchSettings2')),
          ))
          const sscroll = h('div', { class: 'wd-settings-panel' }, buildSearchResults(sq))
          mainEl.appendChild(sscroll)
          syncNav()
          return
        }
        mainEl.removeAttribute('data-search-results')
        mainEl.dataset.settingsPanel = panel
        if (!keepStatus && statusEl) {
          const staged = panel === 'project-info' || panel === 'project-ai'
          statusEl.textContent = tr(staged ? 'settings.reviewChangesThenApply' : 'settings.allChangesAreSavedAutomatically')
          statusEl.className = 'wd-set-status'
        }
        mainEl.appendChild(h('div', { class: 'wd-set-head' },
          h('h2', { class: 'wd-set-title' }, tr(SETTINGS_PANEL_LABELS[panel] || 'common.settings')),
        ))
        const scroll = h('div', { class: 'wd-settings-panel' })
        let built
        setPanelFooter(null)
        try { built = buildPanel(panel, { setFooter: setPanelFooter }) } catch (e) {
          built = h('div', { class: 'wd-data-note' }, ic('warn', 14), h('span', null, tr('settings.settingsRenderFailed', { e: ((e && e.message ? e.message : String(e))) })))
        }
        appendChildren(scroll, [built])
        mainEl.appendChild(scroll)
        try { scroll.scrollTop = panelScroll[panel] || 0 } catch { /* ignore */ }
        syncNav()
      }

      const overlay = showModal({
        title: tr('common.settings'),
        width: 920,
        content: centerEl,
        footer: [
          h('div', { class: 'wd-modal-foot-left' }, statusEl),
          footerCancelBtn,
          footerApplyBtn,
          footerCloseBtn,
        ],
      })
      const modalEl = overlay && overlay.querySelector ? overlay.querySelector('.wd-modal') : null
      if (modalEl) modalEl.classList.add('wd-settings-center-modal')
      const headEl = modalEl && modalEl.querySelector ? modalEl.querySelector('.wd-modal-head') : null
      if (headEl) {
        searchInput = h('input', { class: 'wd-input wd-set-search', type: 'search', placeholder: tr('settings.searchSettings'), 'aria-label': tr('settings.searchSettings2'), dataset: { settingsSearch: '1' } })
        let searchRaf = 0
        searchInput.addEventListener('input', () => {
          searchQuery = searchInput.value
          // 合并同一帧里的连续按键，避免每敲一个字重建整个结果区。
          if (typeof requestAnimationFrame === 'function') {
            if (searchRaf) cancelAnimationFrame(searchRaf)
            searchRaf = requestAnimationFrame(() => { searchRaf = 0; renderPanel() })
          } else renderPanel()
        })
        headEl.insertBefore(searchInput, headEl.lastElementChild)
        const onSettingsKey = ev => {
          if (!document.body.contains(searchInput)) { try { window.removeEventListener('keydown', onSettingsKey, true) } catch { /* ignore */ } return }
          if ((ev.metaKey || ev.ctrlKey) && !ev.altKey && String(ev.key).toLowerCase() === 'f') {
            ev.preventDefault(); ev.stopPropagation()
            try { searchInput.focus(); searchInput.select() } catch { /* ignore */ }
          } else if (ev.key === 'Escape' && searchInput.value) {
            ev.preventDefault(); ev.stopPropagation()
            searchInput.value = ''; searchQuery = ''; renderPanel()
            try { searchInput.focus() } catch { /* ignore */ }
          }
        }
        try { window.addEventListener('keydown', onSettingsKey, true) } catch { /* ignore */ }
      }
      buildNav()
      renderPanel()
      if (initialOpts && initialOpts.focusRow) { try { focusSettingRow(String(initialOpts.focusRow)) } catch { /* ignore */ } }
      S.transient.settingsMetaUI = (nextGit, nextData, nextErr, modelsChanged) => {
        if (!document.body.contains(centerEl)) return
        if (nextGit) {
          git = nextGit
          gitError = ''
          remoteDraft = git.remoteUrl || ''
          branchDraft = git.branch || 'main'
          autoPushDraft = git.autoPush !== false
          includeFilesDraft = git.includeFiles !== false
        }
        if (nextData) data = nextData
        if (nextErr) gitError = nextErr
        const ae = document.activeElement
        const editing = ae && mainEl.contains(ae) && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)
        if (editing) return
        if (modelsChanged || panel === 'backup' || panel === 'about') renderPanel()
      }
      sideEl.addEventListener('keydown', ev => {
        if (['ArrowDown', 'ArrowUp', 'Home', 'End'].indexOf(ev.key) < 0) return
        const btns = Array.from(sideEl.querySelectorAll('.wd-set-nav'))
        if (!btns.length) return
        const cur = (document.activeElement && btns.indexOf(document.activeElement) >= 0) ? document.activeElement : ev.target
        let i = btns.indexOf(cur)
        if (i < 0) i = btns.indexOf(sideEl.querySelector('.wd-set-nav.is-active'))
        if (i < 0) i = 0
        let j = i
        if (ev.key === 'ArrowDown') j = (i + 1) % btns.length
        else if (ev.key === 'ArrowUp') j = (i - 1 + btns.length) % btns.length
        else if (ev.key === 'Home') j = 0
        else if (ev.key === 'End') j = btns.length - 1
        ev.preventDefault()
        try { btns[j].focus() } catch { /* ignore */ }
      })

      // 面板（或项目）在打开期间被归档 / 取消归档后，导航里「当前项目」是否存在不变（项目仍存在）。
      // 关闭后重新打开时由 showSettingsPanel 重新解析面板与数据。
    }
