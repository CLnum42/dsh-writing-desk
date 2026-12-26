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
          noteSaved(msg || '快捷键已保存')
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
          const capBtn = h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { appKeyCapture: a.id } }, '改键…')
          const resetBtn = h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { appKeyReset: a.id } }, '默认')
          const row = h('div', { class: 'wd-shortcut-row' },
            h('span', null, a.label, h('span', { class: 'wd-data-sub', style: { marginLeft: '6px', display: 'inline' } }, `默认 ${formatShortcutCombo(a.def)}`)),
            h('span', { class: 'wd-shortcut-keys' }, kbd, capBtn, resetBtn),
          )
          rows[a.id] = { kbd, reset: resetBtn, row }
          resetBtn.addEventListener('click', () => { delete draft[a.id]; paintRows(); persist('快捷键已恢复默认') })
          capBtn.addEventListener('click', () => {
            let done = false
            const finish = () => {
              if (done) return
              done = true
              capBtn.textContent = '改键…'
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
              if (!combo) { toast('这个按键不能单独作为组合键，请加 ⌘ 或 ⌥', 'warn'); return }
              const clash = SHORTCUT_ACTION_DEFS.find(x => x.id !== a.id && (draft[x.id] || x.def) === combo)
              if (clash) { toast(`与「${clash.label}」的 ${formatShortcutCombo(combo)} 冲突，请换一个组合`, 'warn'); return }
              if (combo === a.def) delete draft[a.id]
              else draft[a.id] = combo
              paintRows()
              finish()
              persist('快捷键已保存')
            }
            document.addEventListener('keydown', onKey, true)
            capBtn.textContent = '请按新组合键…（Esc 取消）'
          })
          frag.appendChild(row)
        }
        paintRows()
        frag.appendChild(h('div', { class: 'wd-data-note', style: { marginTop: '8px' } }, ic('warn', 14), h('span', null, '⌘/、⌘K、⌘B、⌘N 会被 DSH 宿主优先响应；建议改用带 ⌥ 的组合（⌥⌘/、⌥⌘K、⌃⌥B、⌃⌥F、⌥1–⌥4）；⌘W / ⌘Q 不建议占用。')))
        frag.appendChild(h('div', { class: 'wd-set-actions' },
          h('button', { class: 'wd-btn', type: 'button', dataset: { appKeysResetAll: '1' }, onClick: () => {
            saveAppPrefs({ shortcutOverrides: {} })
            for (const a of SHORTCUT_ACTION_DEFS) delete draft[a.id]
            paintRows()
            toast('快捷键已全部恢复默认')
            noteSaved('快捷键已全部恢复默认')
          } }, ic('refresh', 13), '全部恢复默认'),
        ))
        return frag
      }

      /* ───────────── 关于与诊断 ───────────── */

      async function applyAppSettingsPack(pack) {
        if (!pack || pack.app !== 'writing-desk' || pack.kind !== 'app-settings' || !pack.appPrefs || typeof pack.appPrefs !== 'object' || Array.isArray(pack.appPrefs)) {
          throw new Error('不是写作台应用设置文件（需要 kind=app-settings 的 JSON）')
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
        toast(serverSynced ? '应用设置已导入并生效' : '本机应用设置已导入（服务端设置未同步）')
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

        frag.appendChild(sec('当前环境', [
          h('div', { class: 'wd-data-sub' }, `版本：${version} · 插件：dsh-writing-desk`),
          h('div', { class: 'wd-data-sub', title: dataDir }, `数据目录：${dataDir || '（未返回）'}`),
          h('div', { class: 'wd-data-sub' }, `项目 ${diag.counts.projects} · 章节 ${diag.counts.chapters} · 笔记 ${diag.counts.notes} · 文献 ${diag.counts.refs} · 版本 ${diag.counts.versions} · 模型 ${diag.counts.models}`),
        ]))

        const ta = h('textarea', { class: 'wd-input wd-form-textarea', rows: 8, readonly: 'readonly', dataset: { appAboutDiag: '1' } })
        ta.style.fontFamily = 'var(--wd-mono)'
        ta.style.fontSize = 'var(--wd-fs-micro)'
        ta.value = diagText()
        frag.appendChild(h('details', { class: 'wd-set-adv' },
          h('summary', null, '诊断信息'),
          ta,
          h('div', { class: 'wd-set-actions' },
            h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { appAboutCopyDiag: '1' }, onClick: async () => {
              try {
                if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(diagText())
                else { ta.select(); document.execCommand('copy') }
                toast('诊断信息已复制')
              } catch { toast('复制失败，请手动选择文本框内容复制', 'warn') }
            } }, ic('note', 12), '复制诊断信息'),
            h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { appAboutDownloadDiag: '1' }, onClick: () => {
              const blob = new Blob([diagText()], { type: 'application/json' })
              const url = URL.createObjectURL(blob)
              const a = document.createElement('a')
              a.href = url; a.download = 'writing-desk-diagnostics.json'; a.style.display = 'none'
              document.body.appendChild(a); a.click(); a.remove()
              setTimeout(() => { try { URL.revokeObjectURL(url) } catch { /* ignore */ } }, 2000)
            } }, ic('download', 12), '下载诊断 JSON'),
          ),
        ))

        frag.appendChild(sec('应用设置导入导出', [
          h('div', { class: 'wd-data-sub' }, '打包本机应用偏好与服务端设置；不含正文、笔记、文献或密钥。'),
        ]))
        const importInput = h('input', { type: 'file', accept: '.json,application/json', style: { display: 'none' }, dataset: { appSettingsImportFile: '1' } })
        importInput.addEventListener('change', async () => {
          const f = importInput.files && importInput.files[0]
          if (!f) return
          try {
            const txt = await f.text()
            await applyAppSettingsPack(JSON.parse(txt))
          } catch (e) { toast('导入失败：' + ((e && e.message) || '文件格式不正确'), 'err') }
          try { importInput.value = '' } catch { /* ignore */ }
        })
        frag.appendChild(importInput)
        frag.appendChild(h('div', { class: 'wd-set-actions' },
          h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { appSettingsExportBtn: '1' }, onClick: async () => {
            try {
              let serverSettings = {}
              try { const st = await api('/data/status'); serverSettings = (st && st.settings) || {} } catch { /* ignore */ }
              const pack = { app: 'writing-desk', kind: 'app-settings', version: 1, exportedAt: new Date().toISOString(), appPrefs: readAppPrefs(), serverSettings }
              downloadBlob(new Blob([JSON.stringify(pack, null, 2)], { type: 'application/json' }), 'writing-desk-app-settings.json')
              toast('应用设置已导出（writing-desk-app-settings.json）')
            } catch (e) { toast('导出设置失败：' + ((e && e.message) || '未知错误'), 'err') }
          } }, ic('download', 12), '导出应用设置 JSON'),
          h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { appSettingsImportBtn: '1' }, onClick: () => { try { importInput.click() } catch { /* ignore */ } } }, ic('note', 12), '导入应用设置…'),
        ))
        frag.appendChild(h('div', { class: 'wd-data-sub' }, '外观、密度与窗口壳立即生效；其余设置在下次使用时生效。'))

        frag.appendChild(sec('重置与清理', [
          h('div', { class: 'wd-set-actions' },
            h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { appAboutResetLayout: '1' }, onClick: async () => {
              const ok = await confirmDialog({ title: '重置布局偏好？', message: '恢复四个视图的侧栏开关与宽度；不改动文稿、笔记和主题。', confirmText: '重置布局' })
              if (!ok) return
              try { localStorage.removeItem('writing-desk:layout') } catch { /* ignore */ }
              S.transient.panePrefs = { left: true, right: true, outlineWidth: 260, rightWidth: 320 }
              S.transient.activePaneLayoutKey = currentPaneLayoutKey()
              applyPaneLayout(S.transient.activePaneLayoutKey)
              savePaneLayoutSnapshot(S.transient.activePaneLayoutKey)
              noteSaved('布局偏好已重置（侧栏开关与宽度恢复默认）')
              toast('布局偏好已重置')
              { try { render() } catch { /* ignore */ } }
            } }, ic('refresh', 12), '重置布局偏好'),
            h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { appAboutClearCache: '1' }, onClick: async () => {
              const ok = await confirmDialog({ title: '清理缓存与检索索引？', message: '清空笔记全文、文件文本、模型列表与检索索引缓存；不影响项目数据，下次检索时重建。', confirmText: '清理缓存' })
              if (!ok) return
              S.cache.noteFull = {}; S.cache.fileText = {}; S.cache.candidateCount = null
              try { if (typeof MODELS_CACHE_KEY !== 'undefined') localStorage.removeItem(MODELS_CACHE_KEY) } catch { /* ignore */ }
              try { await api('/derived', { method: 'DELETE' }) } catch { /* 索引缓存清理失败不影响客户端缓存清理 */ }
              noteSaved('缓存与检索索引已清理')
              toast('缓存与检索索引已清理')
              { try { render() } catch { /* ignore */ } }
            } }, ic('trash', 12), '清理缓存'),
          ),
        ]))
        frag.appendChild(h('div', { class: 'wd-data-note' }, ic('warn', 14), h('span', null, '排障时先复制上方诊断信息，再描述复现步骤。')))
        return frag
      }

      /* ───────────── 导航与面板切换 ───────────── */

      function buildNav() {
        sideEl.innerHTML = ''
        const navSelect = h('select', { class: 'wd-set-navselect', 'aria-label': tr('设置分类'), dataset: { settingsPanelSelect: '1' }, onChange: e => go(e.currentTarget.value) })
        for (const g of SETTINGS_PANEL_GROUPS) {
          if (g.id === 'project' && !S.data.project) continue
          for (const [id, label] of g.items) navSelect.appendChild(h('option', { value: id }, `${tr(g.label)} · ${tr(label)}`))
        }
        navSelect.value = panel
        sideEl.appendChild(navSelect)
        for (const g of SETTINGS_PANEL_GROUPS) {
          if (g.id === 'project' && !S.data.project) continue
          const head = h('div', { class: 'wd-set-group' },
            h('span', { class: 'wd-set-group-t' }, tr(g.label)),
            g.id === 'project' ? h('span', { class: 'wd-set-group-sub', title: S.data.project ? S.data.project.name : '' }, S.data.project ? S.data.project.name : '') : null,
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
          h('button', { class: 'wd-linkbtn', type: 'button', dataset: { settingsResetAll: '1' }, onClick: () => openResetDefaultsDialog() }, tr('恢复默认设置…')),
        ))
      }

      function applyDefaultGroups(groups) {
        const patch = {}
        const take = keys => { for (const k of keys) { const v = DEFAULT_APP_PREFS[k]; patch[k] = v && typeof v === 'object' ? JSON.parse(JSON.stringify(v)) : v } }
        if (groups.appearance) take(['paperTheme', 'firstLineIndent', 'paperGrain', 'uiDensity'])
        if (groups.writing) take(['startup', 'autoSaveDelay', 'shellOverlay', 'focusParagraph', 'smartQuotes', 'defaultChapterTarget', 'writingHideInbox'])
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
          }, '已恢复默认设置')
        }
        renderPanel()
        noteSaved('已恢复默认设置')
        toast('已恢复默认设置')
      }

      function openResetDefaultsDialog() {
        const defs = [
          ['appearance', '外观', '纸面主题、界面密度、首行缩进、纸纹'],
          ['writing', '写作习惯', '启动时打开、自动保存延迟、智能引号、专注默认等'],
          ['checks', '检查与规范', '默认规范预设、文字体检规则、忽略词'],
          ['assistant', '助手', '应用默认模型 / 语气 / 术语，上下文与隐私'],
          ['export', '导出', '默认格式、范围、排版与导出后打开'],
          ['shortcuts', '快捷键', '全部恢复默认键位'],
        ]
        const boxes = {}
        const content = h('div', null,
          h('p', { class: 'wd-data-sub' }, '只重置应用偏好；不会改动项目数据、正文或备份。'),
          defs.map(([id, label, desc]) => {
            const cb = h('input', { type: 'checkbox', dataset: { settingsResetGroup: id } })
            cb.checked = true
            boxes[id] = cb
            return h('label', { class: 'wd-set-reset-group' }, cb, h('span', null, h('b', null, label), h('span', { class: 'wd-set-row-d' }, desc)))
          }),
        )
        showModal({
          title: '恢复默认设置', width: 460, content,
          footer: [
            h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, '取消'),
            h('button', { class: 'wd-btn wd-btn-primary', type: 'button', dataset: { settingsResetApply: '1' }, onClick: () => {
              const groups = {}
              for (const id of Object.keys(boxes)) groups[id] = !!boxes[id].checked
              if (!Object.keys(groups).some(k => groups[k])) return
              closeModal(true)
              applyDefaultGroups(groups)
            } }, '恢复所选项'),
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
          const blob = (e.label + ' ' + (e.text || '')).toLowerCase()
          return tokens.every(t => blob.indexOf(t) >= 0)
        })
        if (!hits.length) return h('div', { class: 'wd-set-empty' }, `没有找到匹配「${q}」的设置项。`)
        return h('div', { class: 'wd-set-results' },
          hits.slice(0, 60).map(e => h('button', {
            class: 'wd-set-result', type: 'button', dataset: { settingsResult: e.key || e.label },
            onClick: () => jumpSetting(e),
          }, h('span', { class: 'wd-set-result-t' }, e.label), h('span', { class: 'wd-set-result-p' }, SETTINGS_PANEL_LABELS[e.panel] || ''))),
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
          if ((n.textContent || '').indexOf(e.label) >= 0) { target = n.closest('.wd-set-row, .wd-set-field, .wd-set-sec, details') || n; break }
        }
        if (target) {
          try { target.scrollIntoView({ block: 'center' }) } catch { /* ignore */ }
          target.classList.add('is-found')
          setTimeout(() => { try { target.classList.remove('is-found') } catch { /* ignore */ } }, 1800)
        }
      }

      function buildPanel(id) {
        switch (id) {
          case 'appearance': return buildAppearance()
          case 'writing': return buildWriting()
          case 'checks': return buildChecks()
          case 'assistant': return buildAssistant()
          case 'export': return buildExport()
          case 'project-info': return buildProjectInfo()
          case 'style-profile': return buildStyleProfilePanel()
          case 'terminology': return buildTerminology()
          case 'project-ai': return buildProjectAi()
          case 'embedding': return buildProjectEmbeddingPanel()
          case 'backup': return buildBackup()
          case 'shortcuts': return buildShortcuts()
          case 'about': return buildAbout()
          default: return h('div', { class: 'wd-data-note' }, '未知的设置面板')
        }
      }

      function renderPanel() {
        if (!mainEl) return
        const sq = String(searchQuery || '').trim()
        const prevScroll = mainEl.querySelector('.wd-settings-panel')
        if (prevScroll && mainEl.dataset.settingsPanel === panel) panelScroll[panel] = prevScroll.scrollTop
        mainEl.innerHTML = ''
        if (sq) {
          mainEl.dataset.settingsPanel = 'search'
          mainEl.setAttribute('data-search-results', '1')
          mainEl.appendChild(h('div', { class: 'wd-set-head' },
            h('h2', { class: 'wd-set-title' }, '搜索设置'),
          ))
          const sscroll = h('div', { class: 'wd-settings-panel' }, buildSearchResults(sq))
          mainEl.appendChild(sscroll)
          syncNav()
          applyI18nDom(mainEl)
          return
        }
        mainEl.removeAttribute('data-search-results')
        mainEl.dataset.settingsPanel = panel
        mainEl.appendChild(h('div', { class: 'wd-set-head' },
          h('h2', { class: 'wd-set-title' }, SETTINGS_PANEL_LABELS[panel] || '设置'),
        ))
        const scroll = h('div', { class: 'wd-settings-panel' })
        let built
        try { built = buildPanel(panel) } catch (e) {
          built = h('div', { class: 'wd-data-note' }, ic('warn', 14), h('span', null, '设置渲染失败：' + (e && e.message ? e.message : String(e))))
        }
        appendChildren(scroll, [built])
        mainEl.appendChild(scroll)
        try { scroll.scrollTop = panelScroll[panel] || 0 } catch { /* ignore */ }
        syncNav()
        applyI18nDom(mainEl)
      }

      const overlay = showModal({
        title: tr('设置'),
        width: 920,
        content: centerEl,
        footer: [
          h('div', { class: 'wd-modal-foot-left' }, statusEl),
          h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, tr('知道了')),
        ],
      })
      const modalEl = overlay && overlay.querySelector ? overlay.querySelector('.wd-modal') : null
      if (modalEl) modalEl.classList.add('wd-settings-center-modal')
      const headEl = modalEl && modalEl.querySelector ? modalEl.querySelector('.wd-modal-head') : null
      if (headEl) {
        searchInput = h('input', { class: 'wd-input wd-set-search', type: 'search', placeholder: tr('搜索设置…'), 'aria-label': tr('搜索设置'), dataset: { settingsSearch: '1' } })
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
      applyI18nDom(overlay)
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
