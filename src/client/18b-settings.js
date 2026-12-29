    /* ───────────────────────── 设置中心（4 组 13 面板） ───────────────────────── */

    function gitSyncMessage(r) {
      if (!r) return tr('settings.noSyncResultReturned')
      if (r.skipped) return r.reason || tr('settings.skippedThisSync')
      if (r.ok) {
        if (r.committed && r.pushed) return tr('settings.committedPushedGitHub', { commit: (r.commit || '') })
        if (r.pushed) return tr('settings.pushedGitHubNoNewChanges')
        if (r.committed) return tr('settings.committedLocallyAutoPushIs', { commit: (r.commit || '') })
        return tr('settings.noNewChangesNothingPush')
      }
      const retryTail = r.retryScheduled ? tr('settings.automaticRetryScheduled') : ''
      if (r.pushError) return tr('settings.committedLocallyButPushFailed') + r.pushError + retryTail
      return tr('settings.syncFailed') + (r.error || r.pushError || tr('settings.unknownError')) + retryTail
    }

    function gitLogLine(entry) {
      const kindLabel = { commit: tr('settings.commit'), push: entry.ok ? tr('settings.pushed') : tr('settings.pushFailed'), init: tr('settings.initializeLocalRepository'), 'repo-create': tr('settings.label66'), error: tr('settings.syncError') }[entry.kind] || entry.kind || tr('settings.record')
      const main = entry.kind === 'commit'
        ? (entry.message || '') + (entry.commit ? `（${entry.commit}）` : '') + (entry.files != null ? tr('settings.changedItems', { files: (entry.files) }) : '')
        : entry.kind === 'push'
          ? (entry.ok ? tr('settings.commitBranch', { commit: (entry.commit || ''), branch: (entry.branch || '') }) : (entry.error || tr('settings.pushFailed')))
          : entry.kind === 'repo-create'
            ? tr('settings.privateRepository', { repo: (entry.repo || '') })
            : entry.kind === 'init'
              ? tr('settings.branch', { branch: (entry.branch || 'main') })
              : (entry.error || '')
      return h('div', { class: 'wd-git-logline' },
        h('span', { class: 't' }, fmtTime(entry.at) || ''),
        h('span', { class: 'k' + (entry.kind === 'push' && (entry.ok === false || entry.kind === 'error') ? ' is-err' : '') }, kindLabel),
        h('span', { class: 'm' }, main),
      )
    }

    /** 旧页签 id → 新面板 id（openSettingsPanel 对旧调用保持兼容）。 */
    const SETTINGS_PANEL_ALIASES = Object.freeze({
      general: 'writing',
      look: 'appearance',
      editor: 'writing',
      checks: 'checks',
      export: 'export',
      keys: 'shortcuts',
      local: 'backup',
      git: 'backup',
      about: 'about',
      ai: 'assistant',
      project: 'project-info',
      style: 'style-profile',
    })

    /** 左侧导航：4 组 13 面板。每项 = [面板 id, 标题语义 key]。 */
    const SETTINGS_PANEL_GROUPS = [
      { id: 'desk', labelKey: 'shell.brand', items: [
        ['appearance', 'settings.panelAppearance'],
        ['writing', 'settings.panelWriting'],
        ['checks', 'settings.panelChecks'],
        ['assistant', 'shell.assistantLabel'],
        ['export', 'shell.exportAria'],
      ] },
      { id: 'project', labelKey: 'home.wcCurrentProject', items: [
        ['project-info', 'settings.panelProjectInfo'],
        ['style-profile', 'settings.panelExportFormat'],
        ['terminology', 'settings.panelTerminology'],
        ['project-ai', 'settings.panelAiPreferences'],
        ['embedding', 'settings.panelEmbedding'],
      ] },
      { id: 'data', labelKey: 'settings.groupData', items: [['backup', 'settings.panelBackupSync']] },
      { id: 'other', labelKey: 'settings.groupOther', items: [['shortcuts', 'settings.panelShortcuts'], ['about', 'settings.panelAbout']] },
    ]

    const SETTINGS_PANEL_LABELS = (() => {
      const out = {}
      for (const g of SETTINGS_PANEL_GROUPS) for (const it of g.items) out[it[0]] = it[1]
      return out
    })()


    /** 设置行 key → appPref 键（用于逐项 ↺ 恢复默认）。 */
    const SETTING_KEY_TO_PREF = {
      'appearance.language': 'uiLanguage',
      'appearance.indent': 'firstLineIndent',
      'appearance.grain': 'paperGrain',
      'writing.startup': 'startup',
      'writing.shell': 'shellOverlay',
      'writing.autoSaveDelay': 'autoSaveDelay',
      'writing.smartQuotes': 'smartQuotes',
      'writing.defaultChapterTarget': 'defaultChapterTarget',
      'writing.focusParagraph': 'focusParagraph',
      'checks.defaultStylePreset': 'defaultStylePreset',
      'checks.lintRule.terminology': 'lintRules',
      'checks.lintRule.punctuation': 'lintRules',
      'checks.lintRule.typo': 'lintRules',
      'checks.ignoreWords': 'lintIgnoreWords',
      'assistant.defaultModel': 'aiDefaultModel',
      'assistant.tone': 'aiTone',
      'assistant.terminology': 'aiTerminology',
      'assistant.autoRead': 'assistantAutoRead',
      'assistant.retainChats': 'aiRetainChats',
      'assistant.workspaceV2': 'assistantWorkspaceV2',
      'export.format': 'exportFormat',
      'export.scope': 'exportScope',
      'export.useProfile': 'exportUseProfile',
      'export.toc': 'exportToc',
      'export.pageNumbers': 'exportPageNumbers',
      'export.openAfter': 'exportOpenAfter',
    }
    const SETTINGS_PROJECT_PANELS = { 'project-info': 1, 'style-profile': 1, terminology: 1, 'project-ai': 1, embedding: 1 }
    /** 设置搜索索引：面板 + 行标签语义 key（labelKey）+ 中英关键词（keywords，仅用于搜索匹配不直接渲染）。 */
    const SETTINGS_SEARCH_ENTRIES = [
      { panel: 'appearance', labelKey: 'settings.language', key: 'appearance.language', keywords: '语言 English 中文 界面语言 language' },
      { panel: 'appearance', labelKey: 'settings.label2', keywords: '纸色 纸面主题 宣纸 暖纸 象牙白 竹青 藕荷 古卷 灯下墨 夜读蓝 时段自动 跟随宿主 主题 纸面 深色 浅色 字体' },
      { panel: 'appearance', labelKey: 'settings.label3', keywords: '舒适 紧凑 密度 间距' },
      { panel: 'appearance', labelKey: 'settings.label4', key: 'appearance.indent', keywords: '首行缩进 缩进' },
      { panel: 'appearance', labelKey: 'settings.label5', key: 'appearance.grain', keywords: '纸纹 噪声 纹理' },
      { panel: 'writing', labelKey: 'settings.label6', key: 'writing.startup', keywords: '启动 首页 上次项目' },
      { panel: 'writing', labelKey: 'settings.label7', key: 'writing.shell', keywords: '占满窗口 侧栏 收起 全宽' },
      { panel: 'writing', labelKey: 'settings.label8', key: 'writing.autoSaveDelay', keywords: '自动保存 延迟 保存' },
      { panel: 'writing', labelKey: 'settings.label9', key: 'writing.smartQuotes', keywords: '引号 标点 弯引号' },
      { panel: 'writing', labelKey: 'settings.label10', key: 'writing.defaultChapterTarget', keywords: '目标字数 章节 字数' },
      { panel: 'writing', labelKey: 'settings.label11', key: 'writing.focusParagraph', keywords: '专注 段落 聚焦 高亮 降噪' },
      { panel: 'checks', labelKey: 'settings.label13', key: 'checks.defaultStylePreset', keywords: '导出 格式 预设 默认 Style Profile 模板' },
      { panel: 'checks', labelKey: 'settings.label14', key: 'checks.lintRule.terminology', keywords: '文字体检 术语 规则' },
      { panel: 'checks', labelKey: 'settings.label15', key: 'checks.lintRule.punctuation', keywords: '文字体检 标点 规则' },
      { panel: 'checks', labelKey: 'settings.label16', key: 'checks.lintRule.typo', keywords: '文字体检 用字 重复 规则' },
      { panel: 'checks', labelKey: 'settings.label17', key: 'checks.ignoreWords', keywords: '文字体检 忽略词 lintIgnoreWords' },
      { panel: 'checks', labelKey: 'settings.label18', keywords: '术语 词汇 统一用词 glossary terminology' },
      { panel: 'assistant', labelKey: 'settings.label19', key: 'assistant.defaultModel', keywords: '助手 AI 模型 默认' },
      { panel: 'assistant', labelKey: 'settings.label20', key: 'assistant.tone', keywords: '助手 AI 语气 学术 默认' },
      { panel: 'assistant', labelKey: 'settings.label21', key: 'assistant.terminology', keywords: '助手 AI 术语 人名 偏好' },
      { panel: 'assistant', labelKey: 'settings.label22', key: 'assistant.autoRead', keywords: '助手 自动读取 延伸阅读 权限 上下文 隐私' },
      { panel: 'assistant', labelKey: 'settings.label23', key: 'assistant.retainChats', keywords: '对话 历史 保存 隐私' },
      { panel: 'assistant', labelKey: 'settings.label24', key: 'assistant.workspaceV2', keywords: '工作区 助手 回退 旧入口' },
      { panel: 'assistant', labelKey: 'settings.label25', keywords: '本地 embedding 向量 语义检索 LM Studio Ollama 模型 server' },
      { panel: 'assistant', labelKey: 'settings.label26', key: 'assistant.embeddingEndpoint', keywords: 'embedding 端点 endpoint 地址 1234 LM Studio' },
      { panel: 'assistant', labelKey: 'settings.label27', key: 'assistant.embeddingModel', keywords: 'embedding 模型 model 名称' },
      { panel: 'embedding', labelKey: 'settings.label28', keywords: '向量库 向量化 embedding 语义检索 建库 手动 素材 笔记 状态' },
      { panel: 'embedding', labelKey: 'settings.label29', keywords: '建立 更新 重建 重算 进度 中止' },
      { panel: 'embedding', labelKey: 'settings.label30', keywords: '删除 清空 移除 向量库' },
      { panel: 'assistant', labelKey: 'settings.label31', keywords: '任务 记录 模型调用' },
      { panel: 'export', labelKey: 'settings.label32', key: 'export.format', keywords: '导出 word docx markdown md 格式' },
      { panel: 'export', labelKey: 'settings.label33', key: 'export.scope', keywords: '导出 范围 全稿 当前章节 所选章节' },
      { panel: 'export', labelKey: 'settings.label34', key: 'export.useProfile', keywords: '导出 排版 Word 格式 exportUseProfile' },
      { panel: 'export', labelKey: 'settings.label35', key: 'export.toc', keywords: '导出 目录 toc' },
      { panel: 'export', labelKey: 'settings.label36', key: 'export.pageNumbers', keywords: '导出 页码 页脚' },
      { panel: 'export', labelKey: 'settings.label37', key: 'export.openAfter', keywords: '导出 打开 自动' },
      { panel: 'export', labelKey: 'settings.label38', keywords: '导出 模板 标准 学位论文 投稿稿件' },
      { panel: 'project-info', labelKey: 'settings.label39', keywords: '题目 项目名称 标题 name' },
      { panel: 'project-info', labelKey: 'settings.label40', keywords: 'subtitle' },
      { panel: 'project-info', labelKey: 'project.writingLanguageLabel', keywords: '写作语言 language English 英文 中文' },
      { panel: 'project-info', labelKey: 'settings.label41', keywords: '作者 author 机构 单位' },
      { panel: 'project-info', labelKey: 'settings.label42', keywords: '摘要 abstract 概述' },
      { panel: 'project-info', labelKey: 'settings.label43', keywords: '关键词 keywords 主题词' },
      { panel: 'project-info', labelKey: 'settings.label44', keywords: '基金 资助 funding' },
      { panel: 'project-info', labelKey: 'settings.label45', keywords: '日期 计划 due' },
      { panel: 'project-info', labelKey: 'settings.label46', keywords: '文体 类型 docKind' },
      { panel: 'project-info', labelKey: 'settings.label47', keywords: '目标字数 target' },
      { panel: 'project-info', labelKey: 'settings.label48', keywords: '引用 样式 APA GB/T 7714' },
      { panel: 'project-info', labelKey: 'settings.label49', key: 'project-info.includeSubcollections', keywords: 'Zotero 子集合 文献' },
      { panel: 'project-info', labelKey: 'settings.label50', key: 'project-info.important', keywords: '重要 置顶' },
      { panel: 'project-info', labelKey: 'settings.label51', keywords: 'Zotero 同步 文献' },
      { panel: 'project-info', labelKey: 'home.archive', keywords: '归档 只读' },
      { panel: 'project-info', labelKey: 'project.moveToTrashConfirm', keywords: '删除 回收站' },
      { panel: 'style-profile', labelKey: 'settings.panelExportFormat', keywords: 'Style Profile 导出格式 Word 排版 字体 字号 行距 页边距 引用样式 注释 目录 行号 预设' },
      { panel: 'terminology', labelKey: 'settings.label55', keywords: '术语 统一用词 统一术语 误写 变体' },
      { panel: 'project-ai', labelKey: 'settings.label56', key: 'project-ai.model', keywords: 'AI 模型 项目 覆盖' },
      { panel: 'project-ai', labelKey: 'settings.label57', keywords: 'AI 语气 项目 覆盖' },
      { panel: 'project-ai', labelKey: 'settings.label58', keywords: 'AI 术语 人名 项目 覆盖' },
      { panel: 'backup', labelKey: 'settings.label59', key: 'backup.autoBackup', keywords: '备份 自动 本机' },
      { panel: 'backup', labelKey: 'settings.label60', key: 'backup.includeFiles', keywords: '导出 项目附件 原件 includeFiles' },
      { panel: 'backup', labelKey: 'settings.label61', key: 'backup.encrypt', keywords: '加密 备份 口令 encrypt' },
      { panel: 'backup', labelKey: 'settings.label62', key: 'backup.healthReminder', keywords: '健康 提醒 备份 首页' },
      { panel: 'backup', labelKey: 'settings.label63', key: 'backup.retention', keywords: '保留 份数 天数 回收站 超期' },
      { panel: 'backup', labelKey: 'home.backupRestore', keywords: '备份包 校验 恢复 pre-restore' },
      { panel: 'backup', labelKey: 'settings.label65', key: 'backup.git', keywords: 'GitHub git 云备份 私有仓库 推送 同步' },
      { panel: 'backup', labelKey: 'settings.label66', keywords: 'GitHub 仓库 创建' },
      { panel: 'backup', labelKey: 'settings.label67', keywords: 'GitHub 恢复 覆盖 换机' },
      { panel: 'shortcuts', labelKey: 'settings.label68', keywords: '快捷键 改键 组合键 键盘' },
      { panel: 'about', labelKey: 'settings.panelAbout', keywords: '版本 诊断 数据目录' },
      { panel: 'about', labelKey: 'settings.label70', keywords: '导入 导出 设置 JSON' },
      { panel: 'about', labelKey: 'settings.label71', keywords: '布局 重置 侧栏 宽度' },
      { panel: 'about', labelKey: 'settings.label72', keywords: '缓存 清理' },
    ]


    function settingsNormalizePanel(id) {
      const v = SETTINGS_PANEL_ALIASES[id] || id
      return v && SETTINGS_PANEL_LABELS[v] ? v : ''
    }

    // 设置面板先开，慢状态后台刷新：缓存用于首帧，Promise 只用来合并并发刷新。

    function scheduleSettingsMetaWarm() {
      if (S.transient.settingsMetaPending) return S.transient.settingsMetaPending
      S.transient.settingsMetaPending = new Promise(resolve => {
        const run = async () => {
          const [gr, dr] = await Promise.allSettled([api('/git/status'), api('/data/status')])
          const git = gr.status === 'fulfilled' ? gr.value : null
          const data = dr.status === 'fulfilled' ? dr.value : null
          const err = gr.status === 'rejected' ? ((gr.reason && gr.reason.message) || tr('settings.failedReadGitStatus')) : ''
          if (git) { S.cache.settingsGitCache = git; S.cache.settingsGitErrorCache = '' }
          else if (err) S.cache.settingsGitErrorCache = err
          if (data) S.cache.settingsDataCache = data
          if (S.transient.settingsMetaUI) { try { S.transient.settingsMetaUI(git, data, err, false) } catch { /* ignore */ } }
          if (!(S.data.models && S.data.models.length)) {
            try {
              const mr = await api('/models', { timeout: 8000 })
              const list = normalizeModels(mr && mr.models)
              if (list.length) {
                S.data.models = list
                if (S.transient.settingsMetaUI) { try { S.transient.settingsMetaUI(null, null, '', true) } catch { /* ignore */ } }
              }
            } catch { /* 模型列表读取失败时仍可填写偏好 */ }
          }
          S.transient.settingsMetaPending = null
          resolve()
        }
        const start = () => { run().catch(() => { S.transient.settingsMetaPending = null; resolve() }) }
        // 先让浏览器画出一帧（模态框即时可见），再读可能较慢的 Git / 数据状态。
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => { setTimeout(start, 0) })
        else setTimeout(start, 0)
      })
      return S.transient.settingsMetaPending
    }

    function openSettingsPanel(tab, opts) {
      showSettingsPanel(S.cache.settingsGitCache, S.cache.settingsDataCache, tab, S.cache.settingsGitErrorCache, opts || null)
      scheduleSettingsMetaWarm()
    }

    function showSettingsPanel(initialGit, initialData, initialTab, initialGitError, initialOpts) {
      let git = initialGit || null
      let data = initialData || {}
      let gitError = initialGitError || ''
      let panel = settingsNormalizePanel(initialTab) || S.ui.lastSettingsPanel || 'appearance'
      if (!S.data.project && SETTINGS_PROJECT_PANELS[panel]) panel = 'appearance'
      if (!SETTINGS_PANEL_LABELS[panel]) panel = 'appearance'
      S.ui.lastSettingsPanel = panel
      let repoName = 'writing-desk-data'
      let remoteDraft = git && git.remoteUrl ? git.remoteUrl : ''
      let branchDraft = git && git.branch ? git.branch : 'main'
      let autoPushDraft = git ? git.autoPush !== false : true
      let includeFilesDraft = git ? git.includeFiles !== false : true
      let statusTimer = 0
      const panelScroll = {}
      let searchQuery = ''
      let searchInput = null

      const statusEl = h('span', { class: 'wd-set-status', role: 'status', 'aria-live': 'polite' }, tr('settings.allChangesAreSavedAutomatically'))
      const sideEl = h('div', { class: 'wd-set-side', role: 'navigation', 'aria-label': tr('settings.settingsCategories') })
      const mainEl = h('div', { class: 'wd-set-main' })
      const centerEl = h('div', { class: 'wd-set' }, sideEl, mainEl)

      // 项目设置等可暂存面板：有未应用变更时底部切换为「取消 / 应用」，无变更时仍为「知道了」。
      let footerState = null
      let footerDirty = false
      let footerBusy = false
      const setBtnHidden = (el, hidden) => {
        el.hidden = !!hidden
        if (el.style) el.style.display = hidden ? 'none' : ''
        if (hidden) { if (el.setAttribute) el.setAttribute('hidden', '') } else if (el.removeAttribute) el.removeAttribute('hidden')
      }
      const footerCancelBtn = h('button', { class: 'wd-btn', type: 'button', dataset: { settingsFooterCancel: '1' } }, tr('common.cancel'))
      const footerApplyBtn = h('button', { class: 'wd-btn wd-btn-primary', type: 'button', dataset: { settingsFooterApply: '1' } }, tr('settings.apply'))
      const footerCloseBtn = h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, tr('modal.gotIt'))
      function paintFooter() {
        const dirty = !!footerState && footerDirty
        setBtnHidden(footerCancelBtn, !dirty)
        setBtnHidden(footerApplyBtn, !dirty)
        setBtnHidden(footerCloseBtn, dirty)
        footerCancelBtn.disabled = footerBusy
        footerApplyBtn.disabled = footerBusy
      }
      function setPanelFooter(next) {
        if (!next) { footerState = null; footerDirty = false; paintFooter(); return }
        footerState = { apply: next.apply || null, cancel: next.cancel || null }
        footerDirty = !!next.dirty
        paintFooter()
      }
      footerCancelBtn.addEventListener('click', () => { if (footerBusy || !footerState || !footerState.cancel) return; footerState.cancel() })
      footerApplyBtn.addEventListener('click', async () => {
        if (footerBusy || !footerState || !footerState.apply) return
        footerBusy = true; paintFooter()
        try { await footerState.apply() } finally { footerBusy = false; paintFooter() }
      })
      paintFooter()

      function setStatus(text, cls) {
        if (!statusEl) return
        statusEl.textContent = String(text || tr('settings.allChangesAreSavedAutomatically'))
        statusEl.className = 'wd-set-status' + (cls ? ' ' + cls : '')
        clearTimeout(statusTimer)
        if (!cls || cls === 'wd-ok-text') {
          statusTimer = setTimeout(() => {
            statusEl.textContent = tr('settings.allChangesAreSavedAutomatically'); statusEl.className = 'wd-set-status'
          }, 3600)
        }
      }
      function noteSaved(text) { setStatus(text || tr('settings.saved'), 'wd-ok-text') }

      /** 设置行：左标签 + 至多一行说明，右侧控件。 */
      function row(label, desc, ctl, key, reset) {
        const titleNode = h('div', { class: 'wd-set-row-t' }, label)
        const prefKey = key && SETTING_KEY_TO_PREF[key]
        const doReset = reset || (prefKey ? () => resetAppPref(prefKey, label) : null)
        if (doReset) titleNode.appendChild(h('button', {
          class: 'wd-set-reset', type: 'button', title: tr('settings.restoreDefault2'), 'aria-label': tr('settings.restoreDefault', { label: String(label == null ? '' : label) }),
          dataset: { settingReset: prefKey || key || label },
          onClick: ev => { if (ev) { ev.preventDefault(); ev.stopPropagation() } doReset() },
        }, '↺'))
        return h('div', { class: 'wd-set-row', dataset: key ? { settingKey: key } : undefined },
          h('div', { class: 'wd-set-row-main' }, titleNode,
            desc ? h('div', { class: 'wd-set-row-d' }, desc) : null),
          h('div', { class: 'wd-set-row-ctl' }, ctl),
        )
      }

      function resetGlyph(prefKey, label) {
        return h('button', {
          class: 'wd-set-reset', type: 'button', title: tr('settings.restoreDefault2'), 'aria-label': tr('settings.restoreDefault', { label: String(label == null ? '' : label) }),
          dataset: { settingReset: prefKey },
          onClick: ev => { if (ev) { ev.preventDefault(); ev.stopPropagation() } resetAppPref(prefKey, label) },
        }, '↺')
      }

      function applyPrefSideEffect(key, val) {
        if (key === 'paperTheme') {
          S.ui.paperTheme = val
          applyAppearance()
          applyHostTheme()
        } else if (key === 'uiLanguage') {
          setUiLanguage(val)
          render()
        } else if (key === 'firstLineIndent' || key === 'paperGrain') {
          S.ui[key] = val !== false
          applyAppearance()
        } else if (key === 'uiDensity') {
          applyDensityDom()
        } else if (key === 'shellOverlay') {
          setShellOverlay(val !== false)
        } else if (key === 'focusParagraph') {
          focusInvalidatePrefsCache()
          { try { syncFocusDock() } catch { /* ignore */ } }
        } else if (key === 'defaultStylePreset' || key === 'lintRules' || key === 'lintIgnoreWords') {
          textLintReset()
        } else if (key === 'assistantWorkspaceV2') {
          assistantV2PrefChanged(val === true)
        } else if (key === 'aiTone' || key === 'aiTerminology' || key === 'aiRetainChats') {
          api('/data/settings', { method: 'PATCH', body: { aiTone: appPref('aiTone', ''), aiTerminology: appPref('aiTerminology', ''), aiRetainChats: appPref('aiRetainChats', true) } }).catch(() => {})
        }
      }

      /** 逐项 ↺：改回 DEFAULT_APP_PREFS 的默认值，toast 带撤销（撤销会恢复原值并重施副作用）。 */
      function resetAppPref(key, label) {
        if (!Object.prototype.hasOwnProperty.call(DEFAULT_APP_PREFS, key)) return false
        const prev = appPref(key)
        const dv = DEFAULT_APP_PREFS[key]
        const def = dv && typeof dv === 'object' ? JSON.parse(JSON.stringify(dv)) : dv
        if (JSON.stringify(prev) === JSON.stringify(def)) { noteSaved(tr('settings.alreadyDefault')); return false }
        saveAppPrefs({ [key]: def })
        try { applyPrefSideEffect(key, def) } catch { /* ignore */ }
        const text = tr('settings.restoredDefault', { label: String(label || key) })
        noteSaved(text)
        toast(text, '', { action: { label: tr('common.undo'), onClick: () => {
          saveAppPrefs({ [key]: prev })
          try { applyPrefSideEffect(key, prev) } catch { /* ignore */ }
          renderPanel()
        } } })
        renderPanel()
        return true
      }

      function sec(title, children) {
        return h('section', { class: 'wd-set-sec' },
          title ? h('div', { class: 'wd-set-sec-t' }, title) : null,
          children,
        )
      }

      function sw(checked, dataset, ariaLabel) {
        const el = h('input', { type: 'checkbox', class: 'wd-set-switch', dataset: dataset || undefined, 'aria-label': ariaLabel || '' })
        el.checked = !!checked
        return el
      }

      function numInput(value, dataset, min, max, step) {
        return h('input', { class: 'wd-input wd-input-num', type: 'number', min: String(min), max: String(max), step: String(step || 1), value: String(value), dataset })
      }

      /** 文本类自动保存：input 去抖 400ms，change / blur 立刻提交；值没变不发请求。 */
      function wireText(input, saver, opts) {
        const delay = opts && opts.delay != null ? opts.delay : 400
        let timer = 0
        let last = input.value
        let busy = false
        let again = false
        const commit = async () => {
          clearTimeout(timer); timer = 0
          if (busy) { again = true; return }
          const v = input.value
          if (v === last) return
          busy = true
          try {
            const ok = await saver(v)
            if (ok !== false) last = v
          } catch (e) {
            setStatus((e && e.message) || tr('shell.saveError'), 'wd-err-text')
          }
          busy = false
          if (again) { again = false; commit() }
        }
        input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(commit, delay) })
        input.addEventListener('change', commit)
        input.addEventListener('blur', commit)
        return input
      }

      /** 数字类自动保存：读取时 clamp 到 min–max，成功回写规范化后的值。 */
      function wireNumber(input, saver, opts) {
        const o = opts || {}
        const read = () => {
          let n = Number(input.value)
          if (!Number.isFinite(n)) n = o.fallback != null ? o.fallback : (o.min || 0)
          n = Math.round(n)
          if (o.min != null) n = Math.max(o.min, n)
          if (o.max != null) n = Math.min(o.max, n)
          return n
        }
        let timer = 0
        let last = read()
        let busy = false
        let again = false
        let normalizePending = false
        const commit = async (normalize) => {
          clearTimeout(timer); timer = 0
          if (normalize) normalizePending = true
          if (busy) { again = true; return }
          const v = read()
          const raw = String(input.value)
          if (v === last) {
            // 夹紧后的值没变（例如原本就在下限/上限）也要在 change / blur 时把越界显示改回实际生效值
            if (normalizePending && raw !== String(v)) input.value = String(v)
            normalizePending = false
            return
          }
          busy = true
          try {
            const ok = await saver(v)
            if (ok !== false) {
              last = v
              // 保存期间用户又改了输入框就不回写，避免把新输入覆盖成刚保存的旧值
              if (String(input.value) === raw && String(input.value) !== String(v)) input.value = String(v)
            }
          } catch (e) {
            setStatus((e && e.message) || tr('shell.saveError'), 'wd-err-text')
          }
          busy = false
          if (again) { again = false; commit(false) }
          else normalizePending = false
        }
        input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => commit(false), 400) })
        input.addEventListener('change', () => commit(true))
        input.addEventListener('blur', () => commit(true))
        return input
      }

      /** 本地应用偏好（同步 localStorage）——立即写，不需要保存按钮。 */
      function prefChecked(ck, key, after) {
        ck.addEventListener('change', () => {
          saveAppPrefs({ [key]: !!ck.checked })
          if (after) { try { after(!!ck.checked) } catch { /* ignore */ } }
          noteSaved(tr('settings.saved'))
        })
        return ck
      }

      /** /data/settings 局部 PATCH，成功后刷新 data 并提示。 */
      async function patchDataSettings(patch, okMsg) {
        try {
          const r = await api('/data/settings', { method: 'PATCH', body: patch })
          if (r && r.settings) data = { ...data, settings: r.settings }
          try { data = await api('/data/status') } catch { /* keep old */ }
          S.cache.settingsDataCache = data
          noteSaved(okMsg || tr('settings.saved'))
          { try { refreshBackupHealth() } catch { /* ignore */ } }
          return true
        } catch (e) {
          setStatus((e && e.message) || tr('shell.saveError'), 'wd-err-text')
          return false
        }
      }

      async function reloadGit(statusText, cls) {
        try { git = await api('/git/status'); gitError = '' } catch (e) { gitError = e.message || tr('settings.failedReadGitStatus') }
        if (git) {
          S.cache.settingsGitCache = git
          remoteDraft = git.remoteUrl || ''
          branchDraft = git.branch || 'main'
          autoPushDraft = git.autoPush !== false
          includeFilesDraft = git.includeFiles !== false
        }
        renderPanel()
        if (statusText) setStatus(statusText, cls)
      }

      async function reloadAll(statusText, cls) {
        try { git = await api('/git/status'); gitError = '' } catch (e) { gitError = e.message || tr('settings.failedReadGitStatus') }
        try { data = await api('/data/status') } catch { /* keep old */ }
        if (git) {
          S.cache.settingsGitCache = git
          remoteDraft = git.remoteUrl || ''
          branchDraft = git.branch || 'main'
          autoPushDraft = git.autoPush !== false
          includeFilesDraft = git.includeFiles !== false
        }
        if (data) S.cache.settingsDataCache = data
        renderPanel()
        if (statusText) setStatus(statusText, cls)
        refreshBackupHealth()
      }

      async function doSyncNow(btn) {
        if (btn) btn.disabled = true
        setStatus(tr('settings.committingPushingGitHub'))
        try {
          const r = await api('/git/sync', { method: 'POST', body: {} })
          if (r.status) git = r.status
          else { try { git = await api('/git/status') } catch { /* ignore */ } }
          if (git) S.cache.settingsGitCache = git
          renderPanel()
          const msg = gitSyncMessage(r)
          setStatus(msg + (r.warning ? `；${r.warning}` : ''), r.ok ? (r.warning ? 'wd-warn-text' : 'wd-ok-text') : 'wd-err-text')
          if (r.ok) toast(r.committed ? (r.pushed ? tr('settings.committedPushedGitHub2') : tr('settings.committedLocallyAutoPushOff')) : tr('settings.noNewChangesCommit'))
          else toast(msg, 'err', r.retryScheduled ? { action: { label: tr('settings.retryPush'), onClick: () => { doSyncNow() } } } : {})
          refreshBackupHealth()
        } catch (e) {
          setStatus(e.message || tr('settings.syncFailed2'), 'wd-err-text')
          toast(e.message || tr('settings.syncFailed2'), 'err')
        }
        if (btn) btn.disabled = false
      }

      function projectLanguageReadonlyField(proj) {
        return h('div', { class: 'wd-set-field', dataset: { projectWritingLanguageRow: '1' } },
          h('label', null, tr('project.writingLanguageLabel')),
          h('input', { class: 'wd-input', value: proj.language === 'en' ? tr('project.writingLanguageEn') : tr('project.writingLanguageZh'), disabled: true, dataset: { projectLanguageReadonly: '1' } }),
          h('div', { class: 'wd-set-row-d' }, tr('project.writingLanguageLockedHint')),
        )
      }

      /* ───────────── 外观 ───────────── */
