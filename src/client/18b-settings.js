    /* ───────────────────────── 设置中心（4 组 13 面板） ───────────────────────── */

    function gitSyncMessage(r) {
      if (!r) return '没有返回同步结果'
      if (r.skipped) return r.reason || '已跳过本次同步'
      if (r.ok) {
        if (r.committed && r.pushed) return `已提交 ${r.commit || ''} 并推送到 GitHub`
        if (r.pushed) return '已推送到 GitHub（没有新的改动需要提交）'
        if (r.committed) return `已在本地提交 ${r.commit || ''}（自动推送已关闭，未推送到 GitHub）`
        return '没有新的改动，也无需推送'
      }
      if (r.pushError) return '已提交到本地，但推送失败：' + r.pushError
      return '同步失败：' + (r.error || r.pushError || '未知错误')
    }

    function gitLogLine(entry) {
      const kindLabel = { commit: '提交', push: entry.ok ? '推送成功' : '推送失败', init: '初始化本地仓库', 'repo-create': '创建私有仓库', error: '同步异常' }[entry.kind] || entry.kind || '记录'
      const main = entry.kind === 'commit'
        ? (entry.message || '') + (entry.commit ? `（${entry.commit}）` : '') + (entry.files != null ? ` · ${entry.files} 项改动` : '')
        : entry.kind === 'push'
          ? (entry.ok ? `提交 ${entry.commit || ''} · 分支 ${entry.branch || ''}` : (entry.error || '推送失败'))
          : entry.kind === 'repo-create'
            ? `${entry.repo || ''}（私有仓库）`
            : entry.kind === 'init'
              ? `分支 ${entry.branch || 'main'}`
              : (entry.error || '')
      return h('div', { class: 'wd-git-logline' },
        h('span', { class: 't' }, fmtTime(entry.at) || ''),
        h('span', { class: 'k' + (entry.kind === 'push' && entry.ok === false || entry.kind === 'error' ? ' is-err' : '') }, kindLabel),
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

    /** 左侧导航：4 组 13 面板。每项 = [面板 id, 标题]。 */
    const SETTINGS_PANEL_GROUPS = [
      { id: 'desk', label: '写作台', items: [
        ['appearance', '外观'],
        ['writing', '写作习惯'],
        ['checks', '检查与规范'],
        ['assistant', '助手'],
        ['export', '导出'],
        ['fulltext', '文献全文'],
      ] },
      { id: 'project', label: '当前项目', items: [
        ['project-info', '项目信息'],
        ['style-profile', '导出格式'],
        ['terminology', '统一用词'],
        ['project-ai', 'AI 偏好'],
      ] },
      { id: 'data', label: '数据', items: [['backup', '备份与同步']] },
      { id: 'other', label: '其他', items: [['shortcuts', '快捷键'], ['about', '关于与诊断']] },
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
      'writing.focusTypewriter': 'focusTypewriter',
      'writing.focusDim': 'focusDim',
      'checks.defaultStylePreset': 'defaultStylePreset',
      'checks.lintRule.terminology': 'lintRules',
      'checks.lintRule.punctuation': 'lintRules',
      'checks.lintRule.typo': 'lintRules',
      'checks.ignoreWords': 'lintIgnoreWords',
      'assistant.defaultModel': 'aiDefaultModel',
      'assistant.tone': 'aiTone',
      'assistant.terminology': 'aiTerminology',
      'assistant.sendNotes': 'aiSendNotes',
      'assistant.sendFullText': 'aiSendFullText',
      'assistant.retainChats': 'aiRetainChats',
      'assistant.workspaceV2': 'assistantWorkspaceV2',
      'export.format': 'exportFormat',
      'export.scope': 'exportScope',
      'export.useProfile': 'exportUseProfile',
      'export.toc': 'exportToc',
      'export.pageNumbers': 'exportPageNumbers',
      'export.openAfter': 'exportOpenAfter',
    }
    const SETTINGS_PROJECT_PANELS = { 'project-info': 1, 'style-profile': 1, terminology: 1, 'project-ai': 1 }
    let lastSettingsPanel = ''
    /** 设置搜索索引：面板 + 行标签 / 关键词（小写匹配用中文原串）。 */
    const SETTINGS_SEARCH_ENTRIES = [
      { panel: 'appearance', label: '界面语言', text: '语言 English 中文 界面语言 language', key: 'appearance.language' },
      { panel: 'appearance', label: '纸面主题', text: '宣纸衬线 暖纸 灯下墨 时段自动 跟随宿主 主题 纸面 深色 浅色 字体' },
      { panel: 'appearance', label: '界面密度', text: '舒适 紧凑 密度 间距' },
      { panel: 'appearance', label: '正文首行缩进 2 字符', text: '首行缩进 缩进', key: 'appearance.indent' },
      { panel: 'appearance', label: '纸纹微噪点', text: '纸纹 噪声 纹理', key: 'appearance.grain' },
      { panel: 'writing', label: '启动时打开', text: '启动 首页 上次项目', key: 'writing.startup' },
      { panel: 'writing', label: '自动收起 DSH 侧栏', text: '占满窗口 侧栏 收起 全宽', key: 'writing.shell' },
      { panel: 'writing', label: '自动保存延迟', text: '自动保存 延迟 保存', key: 'writing.autoSaveDelay' },
      { panel: 'writing', label: '智能引号', text: '引号 标点 弯引号', key: 'writing.smartQuotes' },
      { panel: 'writing', label: '新建章节默认目标字数', text: '目标字数 章节 字数', key: 'writing.defaultChapterTarget' },
      { panel: 'writing', label: '居中滚动（打字机）', text: '专注 打字机 居中 滚动', key: 'writing.focusTypewriter' },
      { panel: 'writing', label: '弱化其他段落', text: '专注 弱化 段落 降噪', key: 'writing.focusDim' },
      { panel: 'checks', label: '默认导出格式预设', text: '导出 格式 预设 默认 Style Profile 模板', key: 'checks.defaultStylePreset' },
      { panel: 'checks', label: '术语不一致', text: '文字体检 术语 规则', key: 'checks.lintRule.terminology' },
      { panel: 'checks', label: '中文标点与重复标点', text: '文字体检 标点 规则', key: 'checks.lintRule.punctuation' },
      { panel: 'checks', label: '常见重复用字', text: '文字体检 用字 重复 规则', key: 'checks.lintRule.typo' },
      { panel: 'checks', label: '忽略词', text: '文字体检 忽略词 lintIgnoreWords', key: 'checks.ignoreWords' },
      { panel: 'checks', label: '统一用词', text: '术语 词汇 统一用词 glossary terminology' },
      { panel: 'assistant', label: '默认模型', text: '助手 AI 模型 默认', key: 'assistant.defaultModel' },
      { panel: 'assistant', label: '默认学术语气', text: '助手 AI 语气 学术 默认', key: 'assistant.tone' },
      { panel: 'assistant', label: '默认术语与人名偏好', text: '助手 AI 术语 人名 偏好', key: 'assistant.terminology' },
      { panel: 'assistant', label: '默认发送挂接笔记', text: '助手 笔记 上下文 隐私', key: 'assistant.sendNotes' },
      { panel: 'assistant', label: '默认发送全稿正文', text: '助手 全稿 正文 上下文 隐私', key: 'assistant.sendFullText' },
      { panel: 'assistant', label: 'AI 对话历史随项目保存', text: '对话 历史 保存 隐私', key: 'assistant.retainChats' },
      { panel: 'assistant', label: '项目级助手工作区', text: '工作区 助手 回退 旧入口', key: 'assistant.workspaceV2' },
      { panel: 'assistant', label: 'AI 任务记录', text: '任务 记录 模型调用' },
      { panel: 'export', label: '默认导出格式', text: '导出 word docx markdown md 格式', key: 'export.format' },
      { panel: 'export', label: '默认导出范围', text: '导出 范围 全稿 当前章节 所选章节', key: 'export.scope' },
      { panel: 'export', label: '按项目导出格式排版', text: '导出 排版 Word 格式 exportUseProfile', key: 'export.useProfile' },
      { panel: 'export', label: '自动目录', text: '导出 目录 toc', key: 'export.toc' },
      { panel: 'export', label: '页脚页码', text: '导出 页码 页脚', key: 'export.pageNumbers' },
      { panel: 'export', label: '导出后自动打开', text: '导出 打开 自动', key: 'export.openAfter' },
      { panel: 'export', label: '旧模板', text: '导出 模板 标准 学位论文 投稿稿件' },
      { panel: 'fulltext', label: '自动准备文献全文', text: '全文 文献 PDF EPUB 自动 准备 后台 零点击 文字层 派生 Markdown 缓存', key: 'fulltext.autoPrepare' },
      { panel: 'fulltext', label: '扫描版识别', text: '全文 文献 PDF 扫描版 OCR 识别 自动 本机 tesseract 离线 免费 云端 DeepSeek 仅文字层 不上传 MinerU 外部 CLI 复杂版式', key: 'fulltext.engine' },
      { panel: 'fulltext', label: 'DeepSeek OCR API Key', text: 'DeepSeek OCR API Key 密钥 sk 上传 识别 清除 测试连接', key: 'fulltext.apiKey' },
      { panel: 'fulltext', label: '清理全文缓存', text: '全文 缓存 派生 derived 清理 磁盘 占用 统计 重建', key: 'fulltext.cache' },
      { panel: 'fulltext', label: '检索增强（向量检索）', text: '向量检索 Embedding 语义召回 混合召回 RRF Ollama OpenAI 兼容 bge-m3 端点 模型 API Key 测试连接 默认关', key: 'fulltext.embedding' },
      { panel: 'fulltext', label: 'MinerU 路径（外部 CLI）', text: 'MinerU mineru magic-pdf 外部 CLI 可执行文件 路径 复杂版式 PDF 识别 免费', key: 'fulltext.mineruPath' },
      { panel: 'project-info', label: '题名', text: '题目 项目名称 标题 name' },
      { panel: 'project-info', label: '副标题', text: 'subtitle' },
      { panel: 'project-info', label: '作者', text: '作者 author 机构 单位' },
      { panel: 'project-info', label: '摘要', text: '摘要 abstract 概述' },
      { panel: 'project-info', label: '关键词', text: '关键词 keywords 主题词' },
      { panel: 'project-info', label: '基金 / 项目资助', text: '基金 资助 funding' },
      { panel: 'project-info', label: '计划完成日期', text: '日期 计划 due' },
      { panel: 'project-info', label: '文体 / 写作类型', text: '文体 类型 docKind' },
      { panel: 'project-info', label: '全书目标字数', text: '目标字数 target' },
      { panel: 'project-info', label: '默认引用样式', text: '引用 样式 APA GB/T 7714' },
      { panel: 'project-info', label: '同步时包含 Zotero 子集合中的文献', text: 'Zotero 子集合 文献', key: 'project-info.includeSubcollections' },
      { panel: 'project-info', label: '标记为重要项目', text: '重要 置顶', key: 'project-info.important' },
      { panel: 'project-info', label: '立即同步文献', text: 'Zotero 同步 文献' },
      { panel: 'project-info', label: '归档项目', text: '归档 只读' },
      { panel: 'project-info', label: '移到回收站', text: '删除 回收站' },
      { panel: 'style-profile', label: '导出格式', text: 'Style Profile 导出格式 Word 排版 字体 字号 行距 页边距 引用样式 注释 目录 行号 预设' },
      { panel: 'terminology', label: '项目统一用词', text: '术语 统一用词 统一术语 误写 变体' },
      { panel: 'project-ai', label: '项目默认模型', text: 'AI 模型 项目 覆盖', key: 'project-ai.model' },
      { panel: 'project-ai', label: '长期学术语气', text: 'AI 语气 项目 覆盖' },
      { panel: 'project-ai', label: '术语与人名偏好', text: 'AI 术语 人名 项目 覆盖' },
      { panel: 'backup', label: '自动滚动备份', text: '备份 自动 本机', key: 'backup.autoBackup' },
      { panel: 'backup', label: '手动导出默认包含资料原件', text: '导出 资料 原件 includeFiles', key: 'backup.includeFiles' },
      { panel: 'backup', label: '手动导出默认加密备份包', text: '加密 备份 口令 encrypt', key: 'backup.encrypt' },
      { panel: 'backup', label: '首页显示备份健康提醒', text: '健康 提醒 备份 首页', key: 'backup.healthReminder' },
      { panel: 'backup', label: '备份保留策略', text: '保留 份数 天数 回收站 超期', key: 'backup.retention' },
      { panel: 'backup', label: '备份与恢复', text: '备份包 校验 恢复 pre-restore' },
      { panel: 'backup', label: 'Git / GitHub 云备份', text: 'GitHub git 云备份 私有仓库 推送 同步', key: 'backup.git' },
      { panel: 'backup', label: '创建私有仓库', text: 'GitHub 仓库 创建' },
      { panel: 'backup', label: '从 GitHub 覆盖恢复', text: 'GitHub 恢复 覆盖 换机' },
      { panel: 'shortcuts', label: '快捷键', text: '快捷键 改键 组合键 键盘' },
      { panel: 'about', label: '关于与诊断', text: '版本 诊断 数据目录' },
      { panel: 'about', label: '应用设置导入导出', text: '导入 导出 设置 JSON' },
      { panel: 'about', label: '重置布局偏好', text: '布局 重置 侧栏 宽度' },
      { panel: 'about', label: '清理缓存', text: '缓存 清理' },
    ]


    function settingsNormalizePanel(id) {
      const v = SETTINGS_PANEL_ALIASES[id] || id
      return v && SETTINGS_PANEL_LABELS[v] ? v : ''
    }

    // 设置面板先开，慢状态后台刷新：缓存用于首帧，Promise 只用来合并并发刷新。
    let settingsGitCache = null
    let settingsDataCache = null
    let settingsOcrCache = null
    let settingsGitErrorCache = ''
    let settingsMetaUI = null
    let settingsMetaPending = null

    function scheduleSettingsMetaWarm() {
      if (settingsMetaPending) return settingsMetaPending
      settingsMetaPending = new Promise(resolve => {
        const run = async () => {
          const [gr, dr] = await Promise.allSettled([api('/git/status'), api('/data/status')])
          const git = gr.status === 'fulfilled' ? gr.value : null
          const data = dr.status === 'fulfilled' ? dr.value : null
          const err = gr.status === 'rejected' ? ((gr.reason && gr.reason.message) || '读取 Git 状态失败') : ''
          if (git) { settingsGitCache = git; settingsGitErrorCache = '' }
          else if (err) settingsGitErrorCache = err
          if (data) settingsDataCache = data
          if (settingsMetaUI) { try { settingsMetaUI(git, data, err, false) } catch { /* ignore */ } }
          if (!(S.data.models && S.data.models.length)) {
            try {
              const mr = await api('/models', { timeout: 8000 })
              const list = typeof normalizeModels === 'function' ? normalizeModels(mr && mr.models) : ((mr && mr.models) || [])
              if (list.length) {
                S.data.models = list
                if (settingsMetaUI) { try { settingsMetaUI(null, null, '', true) } catch { /* ignore */ } }
              }
            } catch { /* 模型列表读取失败时仍可填写偏好 */ }
          }
          settingsMetaPending = null
          resolve()
        }
        const start = () => { run().catch(() => { settingsMetaPending = null; resolve() }) }
        // 先让浏览器画出一帧（模态框即时可见），再读可能较慢的 Git / 数据状态。
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => { setTimeout(start, 0) })
        else setTimeout(start, 0)
      })
      return settingsMetaPending
    }

    function openSettingsPanel(tab, opts) {
      showSettingsPanel(settingsGitCache, settingsDataCache, tab, settingsGitErrorCache, opts || null)
      scheduleSettingsMetaWarm()
    }

    function showSettingsPanel(initialGit, initialData, initialTab, initialGitError, initialOpts) {
      let git = initialGit || null
      let data = initialData || {}
      let gitError = initialGitError || ''
      let panel = settingsNormalizePanel(initialTab) || lastSettingsPanel || 'appearance'
      if (!S.data.project && SETTINGS_PROJECT_PANELS[panel]) panel = 'appearance'
      if (!SETTINGS_PANEL_LABELS[panel]) panel = 'appearance'
      lastSettingsPanel = panel
      let repoName = 'writing-desk-data'
      let remoteDraft = git && git.remoteUrl ? git.remoteUrl : ''
      let branchDraft = git && git.branch ? git.branch : 'main'
      let autoPushDraft = git ? git.autoPush !== false : true
      let includeFilesDraft = git ? git.includeFiles !== false : true
      let statusTimer = 0
      const panelScroll = {}
      let searchQuery = ''
      let searchInput = null
      // 文献全文 / OCR 设置（服务端存储，自动保存；面板打开时懒加载）。
      let ocrSettings = settingsOcrCache
      let ocrSettingsError = ''
      let ocrDerived = null
      let ocrLoading = false
      let ocrLoadedOnce = false
      let ocrTestBusy = false
      let ocrTestResult = null
      // 向量检索（P2，默认关）：独立设置文件 <dataDir>.embedding-settings.json
      let embedSettings = null
      let embedSettingsError = ''
      let embedTestBusy = false
      let embedTestResult = null

      const statusEl = h('span', { class: 'wd-set-status', role: 'status', 'aria-live': 'polite' }, tr('所有更改自动保存'))
      const sideEl = h('div', { class: 'wd-set-side', role: 'navigation', 'aria-label': tr('设置分类') })
      const mainEl = h('div', { class: 'wd-set-main' })
      const centerEl = h('div', { class: 'wd-set' }, sideEl, mainEl)

      function setStatus(text, cls) {
        if (!statusEl) return
        statusEl.textContent = typeof translateText === 'function' ? translateText(text || '所有更改自动保存') : (text || '所有更改自动保存')
        statusEl.className = 'wd-set-status' + (cls ? ' ' + cls : '')
        clearTimeout(statusTimer)
        if (!cls || cls === 'wd-ok-text') {
          statusTimer = setTimeout(() => {
            statusEl.textContent = tr('所有更改自动保存'); statusEl.className = 'wd-set-status'
          }, 3600)
        }
      }
      function noteSaved(text) { setStatus(text || tr('已保存'), 'wd-ok-text') }

      /** 设置行：左标签 + 至多一行说明，右侧控件。 */
      function row(label, desc, ctl, key, reset) {
        const titleNode = h('div', { class: 'wd-set-row-t' }, label)
        const prefKey = key && SETTING_KEY_TO_PREF[key]
        const doReset = reset || (prefKey ? () => resetAppPref(prefKey, label) : null)
        if (doReset) titleNode.appendChild(h('button', {
          class: 'wd-set-reset', type: 'button', title: '恢复默认', 'aria-label': '恢复默认：' + label,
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
          class: 'wd-set-reset', type: 'button', title: '恢复默认', 'aria-label': '恢复默认：' + label,
          dataset: { settingReset: prefKey },
          onClick: ev => { if (ev) { ev.preventDefault(); ev.stopPropagation() } resetAppPref(prefKey, label) },
        }, '↺')
      }

      function applyPrefSideEffect(key, val) {
        if (key === 'paperTheme') {
          S.ui.paperTheme = val
          if (typeof applyAppearance === 'function') applyAppearance()
          if (typeof applyHostTheme === 'function') applyHostTheme()
        } else if (key === 'uiLanguage') {
          const loc = typeof normalizeLocale === 'function' ? normalizeLocale(val) : (val === 'en' ? 'en' : 'zh-CN')
          if (typeof setLocale === 'function') setLocale(loc)
          if (typeof applyLocaleDom === 'function') applyLocaleDom()
          if (typeof applyAppearance === 'function') applyAppearance()
          if (typeof render === 'function') render()
        } else if (key === 'firstLineIndent' || key === 'paperGrain') {
          S.ui[key] = val !== false
          if (typeof applyAppearance === 'function') applyAppearance()
        } else if (key === 'uiDensity') {
          if (typeof applyDensityDom === 'function') applyDensityDom()
        } else if (key === 'shellOverlay') {
          if (typeof setShellOverlay === 'function') setShellOverlay(val !== false)
        } else if (key === 'focusTypewriter' || key === 'focusDim') {
          if (typeof focusInvalidatePrefsCache === 'function') focusInvalidatePrefsCache()
          if (typeof syncFocusDock === 'function') { try { syncFocusDock() } catch { /* ignore */ } }
        } else if (key === 'defaultStylePreset' || key === 'lintRules' || key === 'lintIgnoreWords') {
          if (typeof textLintReset === 'function') textLintReset()
        } else if (key === 'assistantWorkspaceV2') {
          if (typeof assistantV2PrefChanged === 'function') assistantV2PrefChanged(val === true)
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
        if (JSON.stringify(prev) === JSON.stringify(def)) { noteSaved('已是默认值'); return false }
        saveAppPrefs({ [key]: def })
        try { applyPrefSideEffect(key, def) } catch { /* ignore */ }
        const text = '已恢复默认：' + (label || key)
        noteSaved(text)
        toast(text, '', { action: { label: '撤销', onClick: () => {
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
            setStatus((e && e.message) || '保存失败', 'wd-err-text')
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
        const commit = async () => {
          clearTimeout(timer); timer = 0
          const v = read()
          if (v === last || busy) return
          busy = true
          try {
            const ok = await saver(v)
            if (ok !== false) { last = v; if (String(input.value) !== String(v)) input.value = String(v) }
          } catch (e) {
            setStatus((e && e.message) || '保存失败', 'wd-err-text')
          }
          busy = false
        }
        input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(commit, 400) })
        input.addEventListener('change', commit)
        input.addEventListener('blur', commit)
        return input
      }

      /** 本地应用偏好（同步 localStorage）——立即写，不需要保存按钮。 */
      function prefChecked(ck, key, after) {
        ck.addEventListener('change', () => {
          saveAppPrefs({ [key]: !!ck.checked })
          if (after) { try { after(!!ck.checked) } catch { /* ignore */ } }
          noteSaved('已保存')
        })
        return ck
      }

      /** /data/settings 局部 PATCH，成功后刷新 data 并提示。 */
      async function patchDataSettings(patch, okMsg) {
        try {
          const r = await api('/data/settings', { method: 'PATCH', body: patch })
          if (r && r.settings) data = { ...data, settings: r.settings }
          try { data = await api('/data/status') } catch { /* keep old */ }
          settingsDataCache = data
          noteSaved(okMsg || '已保存')
          if (typeof refreshBackupHealth === 'function') { try { refreshBackupHealth() } catch { /* ignore */ } }
          return true
        } catch (e) {
          setStatus((e && e.message) || '保存失败', 'wd-err-text')
          return false
        }
      }

      async function reloadGit(statusText, cls) {
        try { git = await api('/git/status'); gitError = '' } catch (e) { gitError = e.message || '读取 Git 状态失败' }
        if (git) {
          settingsGitCache = git
          remoteDraft = git.remoteUrl || ''
          branchDraft = git.branch || 'main'
          autoPushDraft = git.autoPush !== false
          includeFilesDraft = git.includeFiles !== false
        }
        renderPanel()
        if (statusText) setStatus(statusText, cls)
      }

      async function reloadAll(statusText, cls) {
        try { git = await api('/git/status'); gitError = '' } catch (e) { gitError = e.message || '读取 Git 状态失败' }
        try { data = await api('/data/status') } catch { /* keep old */ }
        if (git) {
          settingsGitCache = git
          remoteDraft = git.remoteUrl || ''
          branchDraft = git.branch || 'main'
          autoPushDraft = git.autoPush !== false
          includeFilesDraft = git.includeFiles !== false
        }
        if (data) settingsDataCache = data
        renderPanel()
        if (statusText) setStatus(statusText, cls)
        if (typeof refreshBackupHealth === 'function') refreshBackupHealth()
      }

      async function doSyncNow(btn) {
        if (btn) btn.disabled = true
        setStatus('正在提交并推送到 GitHub…')
        try {
          const r = await api('/git/sync', { method: 'POST', body: {} })
          if (r.status) git = r.status
          else { try { git = await api('/git/status') } catch { /* ignore */ } }
          if (git) settingsGitCache = git
          renderPanel()
          const msg = gitSyncMessage(r)
          setStatus(msg + (r.warning ? `；${r.warning}` : ''), r.ok ? (r.warning ? 'wd-warn-text' : 'wd-ok-text') : 'wd-err-text')
          if (r.ok) toast(r.committed ? (r.pushed ? '已提交并推送到 GitHub' : '已提交到本地（自动推送已关闭）') : '没有新的改动需要提交')
          else toast(msg, 'err')
          if (typeof refreshBackupHealth === 'function') refreshBackupHealth()
        } catch (e) {
          setStatus(e.message || '同步失败', 'wd-err-text')
          toast(e.message || '同步失败', 'err')
        }
        if (btn) btn.disabled = false
      }

      /* ───────────── 外观 ───────────── */

      function buildAppearance() {
        const frag = h('div')
        const langCur = appPref('uiLanguage', 'zh-CN') === 'en' ? 'en' : 'zh-CN'
        const langSel = h('select', { class: 'wd-input wd-select', dataset: { appLanguageSel: '1' }, 'aria-label': tr('界面语言') },
          (typeof I18N_LOCALES !== 'undefined' ? I18N_LOCALES : [{ id: 'zh-CN', label: '简体中文' }, { id: 'en', label: 'English' }]).map(l => h('option', { value: l.id }, l.label)),
        )
        langSel.value = langCur
        langSel.addEventListener('change', () => {
          const v = typeof normalizeLocale === 'function' ? normalizeLocale(langSel.value) : (langSel.value === 'en' ? 'en' : 'zh-CN')
          if (typeof setUiLanguage === 'function') setUiLanguage(v)
          else { saveAppPrefs({ uiLanguage: v }); if (typeof setLocale === 'function') setLocale(v) }
          if (typeof render === 'function') render()
          try { closeModal(true) } catch { /* ignore */ }
          if (typeof openSettingsPanel === 'function') openSettingsPanel('appearance', { focusRow: 'appearance.language' })
        })
        frag.appendChild(sec(tr('界面语言'), [
          row(tr('界面语言'), '', langSel, 'appearance.language'),
        ]))
        const cur = ['warm', 'xuan', 'ink', 'auto-time', 'auto'].includes(S.ui.paperTheme) ? S.ui.paperTheme : 'xuan'
        const themes = [
          ['auto-time', '时段自动', '白天宋体纸 · 夜间深色纸', 'linear-gradient(135deg, #FFFCF4 50%, #24221F 50%)'],
          ['xuan', '宣纸衬线', '更浅的宣纸 + 宋体正文', '#FFFCF4'],
          ['warm', '暖纸', '暖纸 + 黑体正文', '#FFFDF9'],
          ['ink', '灯下墨', '深色纸面', '#24221F'],
          ['auto', '跟随宿主', '跟随 DSH 的明暗', 'linear-gradient(135deg, #F1EDE6 50%, #24221F 50%)'],
        ]
        frag.appendChild(sec('纸面主题', [
          h('div', { class: 'wd-look-themes', role: 'radiogroup', 'aria-label': '纸面主题' },
            themes.map(([k, label, hint, swatch]) => h('button', {
              class: 'wd-look-theme' + (cur === k ? ' is-active' : ''), type: 'button', role: 'radio',
              'aria-checked': String(cur === k), dataset: { lookTheme: k }, title: hint,
              onClick: () => { setPaperTheme(k); renderPanel() },
            }, h('i', { class: 'wd-look-swatch', style: { background: swatch } }), h('b', null, label), h('span', null, hint))),
          ),
        ]))

        const densityCur = appPref('uiDensity', 'comfortable') === 'compact' ? 'compact' : 'comfortable'
        frag.appendChild(sec('界面', [
          h('div', { class: 'wd-density-opts', role: 'radiogroup', 'aria-label': '界面密度' },
            [['comfortable', '舒适', '默认间距与控件高度'], ['compact', '紧凑', '收紧界面间距，同屏信息更多（不改纸面排版与导出）']].map(([k, label, hint]) => h('button', {
              class: 'wd-density-opt' + (densityCur === k ? ' is-active' : ''), type: 'button', role: 'radio',
              'aria-checked': String(densityCur === k), dataset: { lookDensity: k },
              onClick: () => { if (typeof setUiDensity === 'function') setUiDensity(k); renderPanel() },
            }, h('b', null, label), h('span', null, hint))),
          ),
        ]))

        const indentCk = sw(S.ui.firstLineIndent !== false, { appearanceIndentCk: '1' }, '正文首行缩进 2 字符')
        indentCk.addEventListener('change', () => { setAppearancePref('firstLineIndent', indentCk.checked); noteSaved('外观已保存') })
        const grainCk = sw(S.ui.paperGrain !== false, { appearanceGrainCk: '1' }, '纸纹微噪点')
        grainCk.addEventListener('change', () => { setAppearancePref('paperGrain', grainCk.checked); noteSaved('外观已保存') })
        frag.appendChild(sec('纸面', [
          row('正文首行缩进 2 字符', '', indentCk, 'appearance.indent'),
          row('纸纹微噪点', '', grainCk, 'appearance.grain'),
        ]))
        return frag
      }

      /* ───────────── 写作习惯 ───────────── */

      function buildWriting() {
        const frag = h('div')

        const startupSel = h('select', { class: 'wd-input', dataset: { appStartupSel: '1' }, 'aria-label': '启动时打开' },
          h('option', { value: 'home' }, '写作台首页（项目列表）'),
          h('option', { value: 'lastProject' }, '自动打开上次编辑的项目'),
        )
        startupSel.value = appPref('startup', 'home') === 'lastProject' ? 'lastProject' : 'home'
        startupSel.addEventListener('change', () => {
          saveAppPrefs({ startup: startupSel.value === 'lastProject' ? 'lastProject' : 'home' })
          noteSaved('启动设置已保存')
        })

        const shellCk = sw(appPref('shellOverlay', true) !== false, { appShellOverlayCk: '1' }, '自动收起 DSH 侧栏')
        shellCk.addEventListener('change', () => {
          const on = !!shellCk.checked
          if (typeof setShellOverlay === 'function') setShellOverlay(on)
          else { saveAppPrefs({ shellOverlay: on }); S.ui.shellOverlay = on; if (typeof applyShellOverlayDom === 'function') applyShellOverlayDom() }
          noteSaved('写作习惯已保存')
        })

        const delaySel = h('select', { class: 'wd-input', dataset: { appAutoSaveSel: '1' }, 'aria-label': '自动保存延迟' },
          h('option', { value: '700' }, '700 毫秒（推荐，几乎无感）'),
          h('option', { value: '1500' }, '1.5 秒'),
          h('option', { value: '3000' }, '3 秒（更少写入）'),
        )
        delaySel.value = String([700, 1500, 3000].includes(Number(appPref('autoSaveDelay', 700))) ? Number(appPref('autoSaveDelay', 700)) : 700)
        delaySel.addEventListener('change', () => {
          saveAppPrefs({ autoSaveDelay: Number(delaySel.value) || 700 })
          noteSaved('自动保存延迟已保存')
        })

        const sqCk = sw(appPref('smartQuotes', true) !== false, { appSmartQuotes: '1' }, '智能引号')
        sqCk.addEventListener('change', () => { saveAppPrefs({ smartQuotes: !!sqCk.checked }); noteSaved('智能引号已保存') })

        const targetIn = numInput(Number(appPref('defaultChapterTarget', 0)) || 0, { appDefaultChapterTarget: '1' }, 0, 1000000, 500)
        targetIn.style.maxWidth = '130px'
        wireNumber(targetIn, v => { saveAppPrefs({ defaultChapterTarget: v }); noteSaved('编辑器默认设置已保存'); return true }, { min: 0, max: 1000000, fallback: 0 })

        frag.appendChild(sec('启动', [
          row('启动时打开', '', startupSel, 'writing.startup'),
          row('自动收起 DSH 侧栏', '', shellCk, 'writing.shell'),
        ]))

        frag.appendChild(sec('保存与编辑', [
          row('自动保存延迟', '', delaySel, 'writing.autoSaveDelay'),
          row('智能引号', '', sqCk, 'writing.smartQuotes'),
          row('新建章节默认目标字数', '', targetIn, 'writing.defaultChapterTarget'),
        ]))

        const twCk = sw(appPref('focusTypewriter', false) === true, { appFocusTypewriterCk: '1' }, '默认开启居中滚动（打字机）')
        const dimCk = sw(appPref('focusDim', true) !== false, { appFocusDimCk: '1' }, '默认开启弱化其他段')
        const afterFocus = () => {
          if (typeof focusInvalidatePrefsCache === 'function') focusInvalidatePrefsCache()
          if (typeof syncFocusDock === 'function') { try { syncFocusDock() } catch { /* ignore */ } }
          noteSaved('专注模式默认已保存')
        }
        twCk.addEventListener('change', () => { saveAppPrefs({ focusTypewriter: !!twCk.checked }); afterFocus() })
        dimCk.addEventListener('change', () => { saveAppPrefs({ focusDim: !!dimCk.checked }); afterFocus() })
        frag.appendChild(sec('专注模式默认', [
          row('居中滚动（打字机）', '', twCk, 'writing.focusTypewriter'),
          row('弱化其他段落', '', dimCk, 'writing.focusDim'),
        ]))
        return frag
      }

      /* ───────────── 检查与规范 ───────────── */

      function buildChecks() {
        const frag = h('div')
        const presetSel = h('select', { class: 'wd-input', dataset: { appDefaultStylePreset: '1' }, 'aria-label': '默认导出格式预设' })
        presetSel.appendChild(h('option', { value: '' }, '按项目体裁自动推导（默认）'))
        if (typeof STYLE_PRESETS !== 'undefined') for (const pr of STYLE_PRESETS) presetSel.appendChild(h('option', { value: pr.id }, pr.label))
        const curPreset = String(appPref('defaultStylePreset', '') || '')
        presetSel.value = (typeof STYLE_PRESETS !== 'undefined' && STYLE_PRESETS.some(p => p.id === curPreset)) ? curPreset : ''
        presetSel.addEventListener('change', () => {
          const preset = presetSel.value && typeof STYLE_PRESETS !== 'undefined' && STYLE_PRESETS.some(p => p.id === presetSel.value) ? presetSel.value : ''
          saveAppPrefs({ defaultStylePreset: preset })
          noteSaved('规范与检查设置已保存')
        })
        frag.appendChild(sec('默认导出格式', [
          row('默认导出格式预设', '', presetSel, 'checks.defaultStylePreset'),
        ]))

        const rules0 = appPref('lintRules', { terminology: true, punctuation: true, typo: true }) || {}
        const ruleCks = {}
        const saveRules = () => {
          const next = {}
          for (const key of ['terminology', 'punctuation', 'typo']) next[key] = ruleCks[key] ? !!ruleCks[key].checked : true
          saveAppPrefs({ lintRules: next })
          if (typeof textLintReset === 'function') textLintReset()
          noteSaved('规范与检查设置已保存')
        }
        const mkRule = (key, label, tip) => {
          const cb = sw(rules0[key] !== false, { appLintRule: key }, label)
          cb.title = tip || ''
          cb.addEventListener('change', saveRules)
          ruleCks[key] = cb
          return row(label, tip || '', cb, 'checks.lintRule.' + key)
        }
        const ignoreIn = h('textarea', { class: 'wd-input wd-form-textarea', rows: 3, dataset: { appLintIgnoreWords: '1' }, placeholder: '每行一个忽略词；命中问题标题 / 说明 / 命中文本的条目不再报出。例如：研究研究' })
        ignoreIn.value = (Array.isArray(appPref('lintIgnoreWords', [])) ? appPref('lintIgnoreWords', []) : []).join('\n')
        wireText(ignoreIn, v => {
          const words = String(v || '').split(/\n|[,，;；]/).map(x => x.trim()).filter(Boolean).slice(0, 200)
          saveAppPrefs({ lintIgnoreWords: words })
          if (typeof textLintReset === 'function') textLintReset()
          noteSaved('规范与检查设置已保存')
          return true
        })

        frag.appendChild(sec('本机文字体检', [
          mkRule('terminology', '术语不一致', '按项目统一用词检查统一用法'),
          mkRule('punctuation', '中文标点与重复标点', '例如英文标点混用、重复标点'),
          mkRule('typo', '常见重复用字', '例如「的的」「了了」这类明显重复'),
          h('div', { class: 'wd-set-field', dataset: { settingKey: 'checks.ignoreWords' } },
            h('label', null, '忽略词（每行一个）', resetGlyph('lintIgnoreWords', '忽略词')),
            ignoreIn,
          ),
        ]))

        if (S.data.project) {
          frag.appendChild(sec('当前项目', [
            h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { checksOpenTerminology: '1' }, onClick: () => go('terminology') }, ic('book', 13), '管理当前项目统一用词…'),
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

        const appModelSel = h('select', { class: 'wd-input', dataset: { appAiModelSel: '1' }, 'aria-label': '应用默认模型' })
        appModelSel.appendChild(h('option', { value: '' }, '不固定（跟随上次选择 / 启发式）'))
        const appSeen = new Set([''])
        for (const m of models) {
          const v = modelValue(m)
          if (appSeen.has(v)) continue
          appSeen.add(v)
          appModelSel.appendChild(h('option', { value: v }, m.name === m.model ? m.model : `${m.name} · ${m.model}`))
        }
        if (appModel && appModel.provider && appModel.model) {
          const v = modelValue(appModel)
          if (!appSeen.has(v)) appModelSel.appendChild(h('option', { value: v }, `${appModel.model}（当前应用默认）`))
          appModelSel.value = v
        } else appModelSel.value = ''
        appModelSel.addEventListener('change', () => {
          let chosen = null
          if (appModelSel.value) {
            const hit = models.find(m => modelValue(m) === appModelSel.value)
            chosen = hit ? { provider: hit.provider, model: hit.model } : (appModel ? { provider: appModel.provider, model: appModel.model } : null)
          }
          saveAppPrefs({ aiDefaultModel: chosen })
          noteSaved('应用默认模型已保存')
        })

        const appToneIn = h('textarea', { class: 'wd-input wd-form-textarea', rows: 2, maxlength: '500', dataset: { appAiToneInput: '1' }, placeholder: '应用默认语气，例如：严谨、克制的中文学术书面语。' })
        appToneIn.value = appTone
        const appTermIn = h('textarea', { class: 'wd-input wd-form-textarea', rows: 2, maxlength: '1000', dataset: { appAiTerminologyInput: '1' }, placeholder: '应用默认术语偏好，例如：统一使用「异化 / 归化」。' })
        appTermIn.value = appTerms

        let aiLastTone = appTone
        let aiLastTerms = appTerms
        let aiSyncTimer = 0
        async function syncAppAiText() {
          const tone = String(appToneIn.value || '').slice(0, 500)
          const terms = String(appTermIn.value || '').slice(0, 1000)
          if (tone === aiLastTone && terms === aiLastTerms) return
          aiLastTone = tone; aiLastTerms = terms
          saveAppPrefs({ aiTone: tone, aiTerminology: terms })
          try {
            await api('/data/settings', { method: 'PATCH', body: { aiTone: tone, aiTerminology: terms } })
            try { data = await api('/data/status') } catch { /* ignore */ }
            noteSaved('应用级 AI 默认设置已保存（跨项目生效，服务端已同步）')
          } catch (err) {
            setStatus('本机偏好已保存，但同步服务端失败：' + ((err && err.message) || '未知错误'), 'wd-warn-text')
          }
        }
        const focusFlush = () => { clearTimeout(aiSyncTimer); syncAppAiText() }
        for (const ta of [appToneIn, appTermIn]) {
          ta.addEventListener('input', () => { clearTimeout(aiSyncTimer); aiSyncTimer = setTimeout(syncAppAiText, 400) })
          ta.addEventListener('change', focusFlush)
          ta.addEventListener('blur', focusFlush)
        }

        frag.appendChild(sec('应用默认', [
          row('默认模型', '', appModelSel, 'assistant.defaultModel'),
          h('div', { class: 'wd-set-field', dataset: { settingKey: 'assistant.tone' } }, h('label', null, '默认学术语气（最多 500 字）', resetGlyph('aiTone', '默认学术语气')), appToneIn),
          h('div', { class: 'wd-set-field', dataset: { settingKey: 'assistant.terminology' } }, h('label', null, '默认术语与人名偏好（最多 1000 字）', resetGlyph('aiTerminology', '默认术语与人名偏好')), appTermIn),
        ]))

        const appNotesCk = sw(appPref('aiSendNotes', true) !== false, { appAiSendNotes: '1' }, '默认发送挂接笔记')
        const appFullCk = sw(appPref('aiSendFullText', true) !== false, { appAiSendFullText: '1' }, '默认发送全稿正文')
        const appRetainCk = sw(appPref('aiRetainChats', true) !== false, { appAiRetainChats: '1' }, 'AI 对话历史随项目保存')
        const assistantV2Ck = sw(appPref('assistantWorkspaceV2', true) !== false, { appAiWorkspaceV2: '1' }, '项目级助手工作区')
        appNotesCk.addEventListener('change', () => { saveAppPrefs({ aiSendNotes: !!appNotesCk.checked }); noteSaved('上下文默认已保存') })
        appFullCk.addEventListener('change', () => { saveAppPrefs({ aiSendFullText: !!appFullCk.checked }); noteSaved('上下文默认已保存') })
        appRetainCk.addEventListener('change', () => {
          saveAppPrefs({ aiRetainChats: !!appRetainCk.checked })
          patchDataSettings({ aiRetainChats: !!appRetainCk.checked }, '应用级 AI 默认设置已保存（跨项目生效，服务端已同步）')
        })
        assistantV2Ck.addEventListener('change', () => {
          saveAppPrefs({ assistantWorkspaceV2: !!assistantV2Ck.checked })
          try { if (typeof assistantV2PrefChanged === 'function') assistantV2PrefChanged(!!assistantV2Ck.checked) } catch { /* ignore */ }
          noteSaved('助手工作区设置已保存')
        })

        frag.appendChild(sec('上下文与隐私', [
          row('默认发送挂接笔记', '', appNotesCk, 'assistant.sendNotes'),
          row('默认发送全稿正文', '', appFullCk, 'assistant.sendFullText'),
          row('AI 对话历史随项目保存', '', appRetainCk, 'assistant.retainChats'),
          row('项目级助手工作区', '', assistantV2Ck, 'assistant.workspaceV2'),
        ]))
        frag.appendChild(sec('任务与记录', [
          h('div', { class: 'wd-set-inline' },
            h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { aiOpenTasks: '1' }, onClick: () => { if (typeof openAiTasksModal === 'function') openAiTasksModal() } }, ic('spark', 13), '查看 AI 任务记录…'),
          ),
        ]))
        if (S.data.project) {
          frag.appendChild(h('div', { class: 'wd-set-inline' },
            h('button', { class: 'wd-btn wd-btn-sm wd-btn-ghost', type: 'button', dataset: { assistantOpenProjectAi: '1' }, onClick: () => go('project-ai') }, '当前项目的 AI 偏好 →'),
          ))
        }
        return frag
      }

      /* ───────────── 导出 ───────────── */

      function buildExport() {
        const frag = h('div')
        const fmtSel = h('select', { class: 'wd-input', dataset: { appExportFormat: '1' } },
          h('option', { value: 'docx' }, 'Word（DOCX，主按钮）'),
          h('option', { value: 'md' }, 'Markdown（主按钮）'),
        )
        fmtSel.value = appPref('exportFormat', 'docx') === 'md' ? 'md' : 'docx'
        fmtSel.addEventListener('change', () => { saveAppPrefs({ exportFormat: fmtSel.value === 'md' ? 'md' : 'docx' }); noteSaved('导出默认设置已保存') })
        const scopeSel = h('select', { class: 'wd-input', dataset: { appExportScope: '1' } },
          h('option', { value: 'all' }, '全稿'),
          h('option', { value: 'current' }, '当前章节'),
          h('option', { value: 'selected' }, '所选章节'),
        )
        scopeSel.value = ['all', 'current', 'selected'].includes(appPref('exportScope', 'all')) ? appPref('exportScope', 'all') : 'all'
        scopeSel.addEventListener('change', () => { saveAppPrefs({ exportScope: ['all', 'current', 'selected'].includes(scopeSel.value) ? scopeSel.value : 'all' }); noteSaved('导出默认设置已保存') })

        const useProfileCk = sw(appPref('exportUseProfile', true) !== false, { appExportUseProfile: '1' }, '默认按导出格式排版')
        useProfileCk.addEventListener('change', () => { saveAppPrefs({ exportUseProfile: !!useProfileCk.checked }); noteSaved('导出默认设置已保存') })
        const tocCk = sw(appPref('exportToc', true) !== false, { appExportToc: '1' }, '默认生成自动目录')
        tocCk.addEventListener('change', () => { saveAppPrefs({ exportToc: !!tocCk.checked }); noteSaved('导出默认设置已保存') })
        const pageCk = sw(appPref('exportPageNumbers', true) !== false, { appExportPageNumbers: '1' }, '默认生成页脚页码')
        pageCk.addEventListener('change', () => { saveAppPrefs({ exportPageNumbers: !!pageCk.checked }); noteSaved('导出默认设置已保存') })
        const openCk = sw(appPref('exportOpenAfter', false) === true, { appExportOpenAfter: '1' }, '导出后自动打开')
        openCk.addEventListener('change', () => { saveAppPrefs({ exportOpenAfter: !!openCk.checked }); noteSaved('导出默认设置已保存') })

        const tplSel = h('select', { class: 'wd-input', dataset: { appExportTemplate: '1' } },
          h('option', { value: 'standard' }, '标准文稿'),
          h('option', { value: 'thesis' }, '学位论文'),
          h('option', { value: 'manuscript' }, '投稿稿件'),
        )
        const prefTpl = appPref('exportTemplate', 'standard')
        tplSel.value = ['standard', 'thesis', 'manuscript'].includes(prefTpl) ? prefTpl : 'standard'
        tplSel.addEventListener('change', () => { saveAppPrefs({ exportTemplate: ['standard', 'thesis', 'manuscript'].includes(tplSel.value) ? tplSel.value : 'standard' }); noteSaved('导出默认设置已保存') })

        frag.appendChild(sec('默认格式与范围', [
          row('默认导出格式', '', fmtSel, 'export.format'),
          row('默认导出范围', '', scopeSel, 'export.scope'),
        ]))
        frag.appendChild(sec('默认 Word 排版', [
          row('按项目导出格式排版', '', useProfileCk, 'export.useProfile'),
          row('自动目录', '', tocCk, 'export.toc'),
          row('页脚页码', '', pageCk, 'export.pageNumbers'),
        ]))
        frag.appendChild(sec('导出之后', [
          row('导出后自动打开', '', openCk, 'export.openAfter'),
        ]))
        frag.appendChild(h('details', { class: 'wd-set-adv' },
          h('summary', null, '高级：取消「按导出格式」时使用的旧模板'),
          h('div', { class: 'wd-set-field' }, tplSel),
        ))
        frag.appendChild(h('div', { class: 'wd-set-inline' },
          h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { appExportOpenModal: '1' }, onClick: () => { if (!S.data.project) { toast('请先打开一个写作项目', 'warn'); return } closeModal(true); if (typeof openExportModal === 'function') openExportModal({}) } }, ic('download', 13), '打开导出弹窗试用…'),
        ))
        return frag
      }

      /* ───────────── 当前项目 · 项目信息 ───────────── */

      function buildProjectInfo() {
        const frag = h('div')
        const proj = S.data.project
        if (!proj) return h('div', { class: 'wd-data-note' }, '当前没有打开写作项目。请先进入项目再查看项目信息。')
        const archived = !!proj.archivedAt
        const meta = proj.meta || {}
        const mkInput = (value, placeholder, dataset, extra = {}) => h('input', { class: 'wd-input', value: value || '', placeholder: placeholder || '', dataset, disabled: archived, ...extra })

        // 局部 PATCH：只提交当前字段；成功后回写 S.data.project / 统计 / 标题。
        async function patchProject(body, msg) {
          const cur = S.data.project
          if (!cur) return false
          try {
            const r = await api(`/projects/${cur.id}`, { method: 'PATCH', body })
            const fresh = r && r.project
            if (fresh) {
              S.data.project = { ...S.data.project, ...fresh }
              if (Array.isArray(S.data.projects)) S.data.projects = S.data.projects.map(x => x && x.id === cur.id ? { ...x, ...fresh } : x)
            }
            if (r && r.stats) S.data.stats = r.stats
            if ((Object.prototype.hasOwnProperty.call(body, 'name') || Object.prototype.hasOwnProperty.call(body, 'subtitle') || Object.prototype.hasOwnProperty.call(body, 'titleEn')) && typeof syncProjectTitleDom === 'function') syncProjectTitleDom()
            noteSaved(msg || '项目设置已保存')
            return true
          } catch (err) {
            setStatus((err && err.message) || '保存项目设置失败', 'wd-err-text')
            return false
          }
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
        const enIn = mkInput(proj.titleEn, '可选；整书导出时追加在中文题名之后', { projectTitleEnInput: '1' })
        wireText(enIn, v => patchProject({ titleEn: String(v || '').trim() }, '项目设置已保存'))
        const authorIn = mkInput(meta.author, '如：陈林', { projectAuthorInput: '1' })
        wireText(authorIn, v => patchProject({ meta: { author: String(v || '').trim() } }, '项目设置已保存'))
        const affIn = mkInput(meta.affiliation, '如：西南交通大学外国语学院', { projectAffiliationInput: '1' })
        wireText(affIn, v => patchProject({ meta: { affiliation: String(v || '').trim() } }, '项目设置已保存'))
        // #2 关键词 chip 输入：回车 / 逗号 / 分号 / 失焦添加，点 × 移除；底层仍存成「；」分隔字符串（与导出、现有检查兼容）
        let kwList = (typeof metaKeywordsList === 'function' ? metaKeywordsList(meta.keywords) : String(meta.keywords || '').split(/[;；,，、]/).map(x => x.trim()).filter(Boolean))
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
          const pieces = (typeof metaKeywordsList === 'function' ? metaKeywordsList(raw) : raw.split(/[;；,，、]/).map(x => x.trim()).filter(Boolean))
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
          if (e.key === 'Enter' || e.key === ',' || e.key === '，' || e.key === ';' || e.key === '；') { e.preventDefault(); addKwFromInput() }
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
            h('div', { class: 'wd-set-row-d' }, '摘要与关键词会用于导出前置部分与规范检查；AI 生成只给草稿，采用前可逐字修改。'),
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
        frag.appendChild(sec('Zotero', [h('div', { class: 'wd-set-inline' }, syncBtn)]))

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
        return typeof buildStyleProfileSettingsTab === 'function'
          ? buildStyleProfileSettingsTab()
          : h('div', { class: 'wd-data-note' }, '导出格式组件未加载。')
      }

      function buildTerminology() {
        const proj = S.data.project
        const frag = h('div')
        const termCount = () => (typeof textLintTermsOfProject === 'function'
          ? textLintTermsOfProject().length
          : (Array.isArray(S.data.project?.terminology) ? S.data.project.terminology.length : 0))
        const countEl = h('div', { class: 'wd-set-termcount' }, `已设置 ${termCount()} 条统一写法`)
        const openBtn = h('button', { class: 'wd-btn wd-btn-primary', type: 'button', dataset: { aiOpenTerminology: '1' }, onClick: () => {
          if (typeof openTerminologyModal !== 'function') return
          openTerminologyModal({
            onSaved: list => {
              const n = Array.isArray(list) ? list.length : 0
              countEl.textContent = `已设置 ${n} 条统一写法`
              openBtn.textContent = `管理统一用词（${n} 条）…`
              noteSaved(`项目统一用词已保存（${n} 条）`)
            },
          })
        } }, ic('book', 13), `管理统一用词（${termCount()} 条）…`)
        frag.appendChild(h('div', { class: 'wd-data-sub' }, '只检查你指定的固定写法：例如统一写「用户研究」，不要写成「使用者研究」。④ 全稿的「检查」会提示不一致，AI 写作时也会沿用；不会自动改稿，没有要统一的写法就留空。'))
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
          const cur = S.data.project
          if (!cur) return false
          try {
            const r = await api(`/projects/${cur.id}`, { method: 'PATCH', body })
            const fresh = r && r.project
            if (fresh) {
              S.data.project = { ...S.data.project, ...fresh }
              if (Array.isArray(S.data.projects)) S.data.projects = S.data.projects.map(x => x && x.id === cur.id ? { ...x, ...fresh } : x)
            }
            noteSaved(okText || 'AI 偏好已保存')
            if (typeof refreshRegion === 'function') { try { refreshRegion('topbar') } catch { /* ignore */ } }
            return true
          } catch (err) {
            setStatus((err && err.message) || '保存 AI 偏好失败', 'wd-err-text')
            return false
          }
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
            try { localStorage.setItem(MODEL_KEY, JSON.stringify(S.ui.model)) } catch { /* ignore */ }
            if (typeof refreshRegion === 'function') { try { refreshRegion('topbar') } catch { /* ignore */ } }
          })
        })

        const toneIn = h('textarea', { class: 'wd-input wd-form-textarea', rows: 3, maxlength: '500', dataset: { aiToneInput: '1' } })
        toneIn.value = proj.aiTone || ''
        toneIn.placeholder = appTone ? `留空则继承应用默认：${appTone.slice(0, 40)}…` : '例如：严谨、克制的中文学术书面语；结论明确，避免空泛形容词与口水话。'
        wireText(toneIn, v => patchAiField({ aiTone: String(v || '') }, 'AI 偏好已保存'))
        const termIn = h('textarea', { class: 'wd-input wd-form-textarea', rows: 4, maxlength: '1000', dataset: { aiTerminologyInput: '1' } })
        termIn.value = proj.aiTerminology || ''
        termIn.placeholder = appTerms ? `留空则继承应用默认：${appTerms.slice(0, 40)}…` : '例如：统一使用「异化 / 归化」；人名译名以译本版权页为准；引用格式只写作者与页码。'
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
                if (typeof refreshBackupHealth === 'function') refreshBackupHealth()
              } catch (err) { setStatus((err && err.message) || '自动备份失败', 'wd-err-text') }
              btn.disabled = false
            } }, ic('history', 13), '立即备份'),
          ),
        ))

        frag.appendChild(sec('本机自动备份', (() => {
          const autoCk = sw(settings.autoBackup !== false, { appAutoBackupCk: '1' }, '自动滚动备份')
          autoCk.addEventListener('change', () => patchDataSettings({ autoBackup: !!autoCk.checked }, '本机备份设置已保存'))
          const filesCk = sw(settings.includeFiles !== false, { appBackupIncludeFilesCk: '1' }, '手动导出默认包含资料原件')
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
            row('手动导出默认包含资料原件', '', filesCk, 'backup.includeFiles'),
            row('手动导出默认加密备份包', '', encryptCk, 'backup.encrypt'),
            row('首页显示备份健康提醒', '', healthCk, 'backup.healthReminder'),
            h('div', { class: 'wd-set-sec-t wd-set-subsec' }, '备份保留策略'),
            h('div', { class: 'wd-set-numgrid' },
              h('label', null, '自动备份保留最近 ', keepRecent, ' 份'),
              h('label', null, '普通项目每日保留 ', keepDays, ' 天'),
              h('label', null, '重要项目每日保留 ', impDays, ' 天'),
              h('label', null, '回收站超期提示 ', trashDays, ' 天（0 = 不提示，仅提示、不自动删除）'),
            ),
          ]
        })()))

        /* ── Git / GitHub 云备份 ── */
        const g = git || {}
        const gh = g.gh || {}
        const st = g.state || {}
        const configured = !!g.configured
        const ghText = !gh.available
          ? '未检测到 GitHub CLI（gh）。请先在本机安装 gh，或在 GitHub 网页手动创建私有仓库后把地址填到下方。'
          : gh.authenticated
            ? `已登录 GitHub CLI：${gh.login || '已认证'}（凭证由系统钥匙串 / gh 管理，写作台不保存 Token）`
            : '检测到 gh，但尚未登录。请先在终端执行 gh auth login，再回到这里创建或连接仓库。'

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
              : '配置后，有改动时自动 commit + push（最多每 10 分钟一次）；项目「版本提交」默认立即 commit + push。'),
          ),
          configured ? h('div', { class: 'acts' },
            h('button', { class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', dataset: { gitSyncBtn: '1' }, onClick: e => doSyncNow(e.currentTarget) }, ic('refresh', 13), '立即提交并推送'),
          ) : null,
        ))
        if (configured) {
          const last = st.lastPushAt ? `最近成功推送：${fmtTime(st.lastPushAt)}` : '尚未成功推送过'
          const lastCommit = st.lastCommit ? ` · 最近提交 ${st.lastCommit}${st.lastMessage ? '「' + st.lastMessage + '」' : ''}` : ''
          gitKids.push(h('div', { class: 'wd-data-sub' }, last + lastCommit + (st.lastError ? ` · 异常：${st.lastError}` : '')))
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
        gitKids.push(h('div', { class: 'wd-data-sub' }, '在已登录的 GitHub 账号下创建同名仓库；如果仓库已存在，只有私有仓库会被重新连接，公开仓库会被拒绝。'))

        gitKids.push(h('div', { class: 'wd-data-section-t' }, '方式二：连接已有的 GitHub 私有仓库'))
        const remoteInput = h('input', { class: 'wd-input', placeholder: 'https://github.com/owner/repo.git 或 owner/repo', value: remoteDraft, dataset: { gitRemoteInput: '1' } })
        remoteInput.addEventListener('input', () => { remoteDraft = remoteInput.value })
        const branchInput = h('input', { class: 'wd-input wd-input-sm wd-set-branch', value: branchDraft, placeholder: 'main', dataset: { gitBranchInput: '1' } })
        branchInput.addEventListener('input', () => { branchDraft = branchInput.value })
        const autoPushCk = sw(autoPushDraft, { gitAutoPushCk: '1' }, '自动推送到 GitHub')
        autoPushCk.addEventListener('change', () => { autoPushDraft = autoPushCk.checked })
        const includeFilesCk = sw(includeFilesDraft, { gitIncludeFilesCk: '1' }, '同步资料原件')
        includeFilesCk.addEventListener('change', () => { includeFilesDraft = includeFilesCk.checked })
        gitKids.push(h('div', { class: 'wd-set-field' }, h('label', null, '远程仓库地址'), remoteInput))
        gitKids.push(h('div', { class: 'wd-set-field wd-set-branch-row' }, h('label', null, '分支'), branchInput))
        gitKids.push(h('label', { class: 'wd-set-check' }, autoPushCk, ' 自动推送到 GitHub（版本提交和自动备份默认 commit + push；关闭后只做本地 commit）'))
        gitKids.push(h('label', { class: 'wd-set-check' }, includeFilesCk, ' 同步资料原件（项目 files/ 下上传的 PDF、图片等；单个文件超过 45MB 会自动跳过并提示）'))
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
              if (typeof refreshBackupHealth === 'function') refreshBackupHealth()
            } catch (err) {
              setStatus(err.message || '保存 Git 配置失败', 'wd-err-text')
              toast(err.message || '保存 Git 配置失败', 'err')
            }
            btn.disabled = false
          } }, ic('check', 13), '保存并连接'),
          configured ? h('button', { class: 'wd-btn wd-btn-danger', type: 'button', dataset: { gitDisconnectBtn: '1' }, onClick: async () => {
            const ok = await confirmDialog({
              title: '停止 Git / GitHub 备份？',
              message: '会停止自动提交和推送并解除远程绑定；不会删除本机的 .git 历史，也不会删除 GitHub 上的私有仓库。之后可随时重新连接。',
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
          '只允许私有仓库：连接公开仓库会被拒绝；凭证通过 gh / 系统钥匙串管理，不写入设置或日志。远程有新提交时只会停止并提示，永不 force push、不会自动合并 JSON 数据。')))

        if (Array.isArray(g.log) && g.log.length) {
          gitKids.push(h('details', { class: 'wd-set-adv' },
            h('summary', null, `最近 Git 同步记录（${g.log.length}）`),
            h('div', { class: 'wd-git-log' }, g.log.slice(0, 12).map(gitLogLine)),
          ))
        }

        const restoreKids = []
        restoreKids.push(h('div', { class: 'wd-data-sub' },
          '把指定 GitHub 私有仓库的最新提交 clone 到本机并覆盖当前全部写作数据（项目 / 章节 / 笔记 / 版本 / 设置）。覆盖前会把当前数据整目录移到新数据目录的 backups/pre-restore-git/<时间戳>/；需要输入确认文字，恢复后页面会自动重新载入。'))
        {
          const restoreRemoteInput = h('input', { class: 'wd-input', placeholder: 'owner/repo 或 https://github.com/owner/repo.git', value: remoteDraft || '', dataset: { gitRestoreRemote: '1' } })
          const restoreBranchInput = h('input', { class: 'wd-input wd-input-sm wd-set-branch', value: branchDraft || 'main', placeholder: 'main', dataset: { gitRestoreBranch: '1' } })
          const restoreBtn = h('button', { class: 'wd-btn wd-btn-danger', type: 'button', dataset: { gitRestoreBtn: '1' }, onClick: async () => {
            const url = String(restoreRemoteInput.value || '').trim()
            const br = String(restoreBranchInput.value || '').trim() || 'main'
            if (!url) { setStatus('请先填写要恢复的 GitHub 私有仓库地址', 'wd-err-text'); toast('请先填写要恢复的仓库地址', 'warn'); return }
            const ok = await confirmTypedDialog({
              title: '从 GitHub 覆盖恢复',
              message: `将把 ${url}（分支 ${br}）clone 到本机，并覆盖当前全部写作数据。覆盖前当前数据会整目录保留到 backups/pre-restore-git/ 里。请确认这个仓库是你要恢复的那一个。`,
              expected: '覆盖恢复',
              confirmText: '覆盖恢复',
              hint: '请输入「覆盖恢复」确认。恢复完成后页面会重新载入。',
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
        frag.appendChild(h('div', { class: 'wd-data-note', style: { marginTop: '8px' } }, ic('warn', 14), h('span', null, '实测提示：覆盖壳内 ⌘/、⌘K、⌘N 会被 DSH 宿主优先响应（⌘/ 弹宿主快捷键面板、⌘N 新建会话切走写作台、⌘K 无响应）；改键时优先用带 ⌥ 的组合（默认备用键 ⌥⌘/、⌥⌘K、⌥1–⌥4 仍可用）。⌘W / ⌘Q 是 macOS 关窗 / 退出快捷键，不建议占用。')))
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
        try { localStorage.setItem(APP_PREFS_KEY, JSON.stringify(clean)) } catch { /* ignore */ }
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
        try { if (typeof setPaperTheme === 'function') setPaperTheme(clean.paperTheme) } catch { /* ignore */ }
        try { if (typeof applyDensityDom === 'function') applyDensityDom() } catch { /* ignore */ }
        try { if (typeof focusInvalidatePrefsCache === 'function') focusInvalidatePrefsCache() } catch { /* ignore */ }
        const prevShell = S.ui.shellOverlay !== false
        const nextShell = clean.shellOverlay !== false
        if (prevShell !== nextShell && typeof setShellOverlay === 'function') { try { setShellOverlay(nextShell) } catch { /* ignore */ } }
        else { try { if (typeof render === 'function') render() } catch { /* ignore */ } }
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
          appPrefs: typeof readAppPrefs === 'function' ? readAppPrefs() : null,
          project: S.data.project ? { id: S.data.project.id, name: S.data.project.name, docKind: S.data.project.meta && S.data.project.meta.docKind, styleProfile: !!S.data.project.styleProfile } : null,
          counts: {
            projects: (S.data.projects || []).length,
            chapters: typeof flattenOutline === 'function' ? flattenOutline(S.data.outline || []).length : 0,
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
          h('div', { class: 'wd-data-sub' }, `项目 ${diag.counts.projects} · 章节 ${diag.counts.chapters} · 笔记 ${diag.counts.notes} · 资料 ${diag.counts.files} · 文献 ${diag.counts.refs} · 版本 ${diag.counts.versions} · 模型 ${diag.counts.models}`),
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
          h('div', { class: 'wd-data-sub' }, '把本机应用偏好（外观、界面密度、编辑器、规范检查、导出默认、AI 默认、快捷键）与服务端设置（备份与 AI 语气 / 术语）打包成 JSON；换机或重装后可导入恢复。不包含正文、笔记、文献或任何密钥。'),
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
              if (typeof downloadBlob === 'function') downloadBlob(new Blob([JSON.stringify(pack, null, 2)], { type: 'application/json' }), 'writing-desk-app-settings.json')
              toast('应用设置已导出（writing-desk-app-settings.json）')
            } catch (e) { toast('导出设置失败：' + ((e && e.message) || '未知错误'), 'err') }
          } }, ic('download', 12), '导出应用设置 JSON'),
          h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { appSettingsImportBtn: '1' }, onClick: () => { try { importInput.click() } catch { /* ignore */ } } }, ic('note', 12), '导入应用设置…'),
        ))
        frag.appendChild(h('div', { class: 'wd-data-sub' }, '导入后：外观主题 / 界面密度 / 窗口壳立即生效；导出默认、智能引号、快捷键、AI 默认与检查规则在对应功能下一次读取时生效。'))

        frag.appendChild(sec('重置与清理', [
          h('div', { class: 'wd-set-actions' },
            h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { appAboutResetLayout: '1' }, onClick: async () => {
              const ok = await confirmDialog({ title: '重置布局偏好？', message: '会把四个视图的侧栏开关与宽度恢复默认（清除 writing-desk:layout）。不会改动任何文稿、笔记或外观主题。', confirmText: '重置布局' })
              if (!ok) return
              try { localStorage.removeItem('writing-desk:layout') } catch { /* ignore */ }
              S.ui.leftOpen = true; S.ui.rightOpen = true; S.ui.outlineWidth = 260; S.ui.rightWidth = 320
              noteSaved('布局偏好已重置（侧栏开关与宽度恢复默认）')
              toast('布局偏好已重置')
              if (typeof render === 'function') { try { render() } catch { /* ignore */ } }
            } }, ic('refresh', 12), '重置布局偏好'),
            h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { appAboutClearCache: '1' }, onClick: async () => {
              const ok = await confirmDialog({ title: '清理客户端缓存？', message: '会清空已缓存的笔记全文、文件文本与模型列表缓存；不影响磁盘上的项目数据，下次打开时会自动重新读取。', confirmText: '清理缓存' })
              if (!ok) return
              S.cache.noteFull = {}; S.cache.fileText = {}; S.cache.candidateCount = null
              try { if (typeof MODELS_CACHE_KEY !== 'undefined') localStorage.removeItem(MODELS_CACHE_KEY) } catch { /* ignore */ }
              noteSaved('客户端缓存已清理')
              toast('客户端缓存已清理')
              if (typeof render === 'function') { try { render() } catch { /* ignore */ } }
            } }, ic('trash', 12), '清理缓存'),
          ),
        ]))
        frag.appendChild(h('div', { class: 'wd-data-note' }, ic('warn', 14), h('span', null, '快捷键速查：左下角设置菜单 →「快捷键…」；排障时先复制上面的诊断信息，再描述复现步骤。')))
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
        if (groups.writing) take(['startup', 'autoSaveDelay', 'shellOverlay', 'focusTypewriter', 'focusDim', 'smartQuotes', 'defaultChapterTarget'])
        if (groups.checks) take(['defaultStylePreset', 'lintRules', 'lintIgnoreWords'])
        if (groups.assistant) take(['aiDefaultModel', 'aiTone', 'aiTerminology', 'aiSendNotes', 'aiSendFullText', 'aiRetainChats', 'assistantWorkspaceV2'])
        if (groups.export) take(['exportFormat', 'exportScope', 'exportUseProfile', 'exportTemplate', 'exportToc', 'exportPageNumbers', 'exportOpenAfter'])
        if (groups.shortcuts) take(['shortcutOverrides'])
        if (!Object.keys(patch).length) return
        const prevShell = S.ui.shellOverlay !== false
        saveAppPrefs(patch)
        if (groups.appearance) {
          S.ui.paperTheme = patch.paperTheme
          S.ui.firstLineIndent = patch.firstLineIndent !== false
          S.ui.paperGrain = patch.paperGrain !== false
          if (typeof applyAppearance === 'function') applyAppearance()
          if (typeof applyHostTheme === 'function') applyHostTheme()
          if (typeof applyDensityDom === 'function') applyDensityDom()
        }
        if (groups.writing) {
          if (typeof focusInvalidatePrefsCache === 'function') focusInvalidatePrefsCache()
          if (typeof syncFocusDock === 'function') { try { syncFocusDock() } catch { /* ignore */ } }
          if (prevShell !== (patch.shellOverlay !== false) && typeof setShellOverlay === 'function') setShellOverlay(patch.shellOverlay !== false)
        }
        if (groups.checks && typeof textLintReset === 'function') textLintReset()
        if (groups.assistant) {
          try { if (typeof assistantV2PrefChanged === 'function') assistantV2PrefChanged(patch.assistantWorkspaceV2 === true) } catch { /* ignore */ }
          patchDataSettings({ aiTone: patch.aiTone || '', aiTerminology: patch.aiTerminology || '', aiRetainChats: patch.aiRetainChats !== false }, '已恢复默认设置')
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
        lastSettingsPanel = next
        if (next === 'fulltext') ocrLoadedOnce = false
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

      /* ───────────── 文献全文（P1：OCR 设置 / 隐私与计费 / 磁盘） ───────────── */

      const OCR_DEFAULTS = Object.freeze({
        engine: 'auto',
        baseUrl: 'https://api.deepseek.com',
        purpose: 'text_recognition',
        batchPages: 24,
        concurrency: 2,
        confirmMode: 'each',
        mineruPath: '',
      })
      const EMBED_DEFAULTS = Object.freeze({ enabled: false, baseUrl: 'http://127.0.0.1:11434', model: 'bge-m3' })

      async function loadFulltextSettings() {
        if (ocrLoading) return
        ocrLoading = true
        try {
          const r = await api('/fulltext/settings')
          if (r && typeof r === 'object') {
            ocrSettings = r
            settingsOcrCache = r
            if (typeof fulltextNoteOcrSettings === 'function') { try { fulltextNoteOcrSettings(r) } catch { /* ignore */ } }
            ocrSettingsError = ''
          }
        } catch (e) {
          ocrSettingsError = (e && e.message) || '读取 OCR 设置失败'
        }
        try { ocrDerived = await api('/derived/status') } catch { /* 磁盘统计非关键 */ }
        try {
          const e = await api('/embedding/settings')
          if (e && typeof e === 'object') { embedSettings = e; embedSettingsError = '' }
        } catch (e) { embedSettingsError = (e && e.message) || '读取向量检索设置失败' }
        ocrLoading = false
        ocrLoadedOnce = true
        const ae = document.activeElement
        const editing = ae && mainEl.contains(ae) && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)
        if (panel === 'fulltext' && !editing) renderPanel()
      }

      async function saveOcrPatch(patch, okMsg, opts) {
        try {
          const r = await api('/fulltext/settings', { method: 'PUT', body: patch })
          if (r && typeof r === 'object') {
            ocrSettings = r
            settingsOcrCache = r
            if (typeof fulltextNoteOcrSettings === 'function') { try { fulltextNoteOcrSettings(r) } catch { /* ignore */ } }
          }
          noteSaved(okMsg || '已保存')
          if (opts && opts.rerender) renderPanel()
          return true
        } catch (e) {
          setStatus((e && e.message) || '保存失败', 'wd-err-text')
          return false
        }
      }

      async function saveEmbedPatch(patch, okMsg, opts) {
        try {
          const r = await api('/embedding/settings', { method: 'PUT', body: patch })
          if (r && typeof r === 'object') { embedSettings = r; embedSettingsError = '' }
          noteSaved(okMsg || '已保存')
          if (opts && opts.rerender) renderPanel()
          return true
        } catch (e) {
          setStatus((e && e.message) || '保存失败', 'wd-err-text')
          return false
        }
      }

      /** 服务端 OCR 设置的逐项 ↺：写回默认值（API Key 走 clearKey 清除）。 */
      function ocrResetFn(field, label) {
        return async () => {
          const patch = field === 'apiKey' ? { clearKey: true } : { [field]: OCR_DEFAULTS[field] }
          const ok = await saveOcrPatch(patch, '已恢复默认：' + label, { rerender: true })
          if (ok) toast('已恢复默认：' + label)
        }
      }

      function ocrResetGlyph(field, label, key) {
        return h('button', {
          class: 'wd-set-reset', type: 'button', title: '恢复默认', 'aria-label': '恢复默认：' + label,
          dataset: { settingReset: key },
          onClick: ev => { if (ev) { ev.preventDefault(); ev.stopPropagation() } ocrResetFn(field, label)() },
        }, '↺')
      }

/* ───────────── 文献全文（2.0：默认零配置；只留 3 行 + 高级折叠） ───────────── */

      function buildFulltext() {
        if (!ocrLoadedOnce && !ocrLoading) setTimeout(() => { loadFulltextSettings() }, 0)
        const frag = h('div')
        const s = ocrSettings || null
        const engine = s ? s.engine : OCR_DEFAULTS.engine
        const purpose = s ? s.purpose : OCR_DEFAULTS.purpose
        const confirmMode = s ? s.confirmMode : OCR_DEFAULTS.confirmMode
        const batchPages = s ? s.batchPages : OCR_DEFAULTS.batchPages
        const concurrency = s ? s.concurrency : OCR_DEFAULTS.concurrency
        const baseUrl = s ? s.baseUrl : OCR_DEFAULTS.baseUrl
        if (ocrSettingsError) {
          frag.appendChild(h('div', { class: 'wd-data-note wd-err-text', dataset: { ocrLoadError: '1' } },
            ic('warn', 14), h('span', null, '读取 OCR 设置失败：' + ocrSettingsError + '（以下显示默认值）')))
        }

        const localInfo = s && s.localOcr && typeof s.localOcr === 'object' ? s.localOcr : null
        const localAvailable = localInfo ? localInfo.available === true : false
        const localStatusText = localInfo == null
          ? '本机 OCR 检测：读取中…（需要本机安装 poppler 的 pdftoppm 与 tesseract）'
          : (localInfo.available
            ? `本机 OCR 可用 · tesseract 已就绪${localInfo.version ? '（' + localInfo.version + '）' : ''}${Array.isArray(localInfo.langs) && localInfo.langs.length ? ' · 语言包 ' + localInfo.langs.join('、') : ''}`
            : `本机 OCR 不可用（${localInfo.tesseract ? '已找到 tesseract' : '未找到 tesseract'}、${localInfo.pdftoppm ? '已找到 pdftoppm' : '未找到 pdftoppm'}）；装好后重启即可`)
        const mineruInfo = s && s.mineru && typeof s.mineru === 'object' ? s.mineru : null
        const mineruConfigured = Boolean(mineruInfo && mineruInfo.configured)
        const mineruAvailable = Boolean(mineruInfo && mineruInfo.available)
        const mineruStatusText = mineruInfo == null
          ? 'MinerU 检测：读取中…（外部 CLI，不随写作台安装）'
          : !mineruInfo.configured
            ? 'MinerU 未配置（可选）：外部 CLI（mineru / magic-pdf），不随写作台安装。填好可执行文件路径后才会在扫描版识别方式里出现。'
            : mineruInfo.available
              ? `MinerU 可用 · ${mineruInfo.name || 'mineru'}${mineruInfo.version ? '（' + mineruInfo.version + '）' : ''}`
              : `MinerU 不可用${mineruInfo.message ? '（' + mineruInfo.message + '）' : ''}`
        const hasKey = !!(s && s.hasKey)
        const keyEnv = !!(s && s.keySource === 'env')
        const keyStatusText = hasKey
          ? `已配置 · ${(s && s.keyMasked) || '••••'}${keyEnv ? '（来自环境变量 DEEPSEEK_API_KEY）' : ''}`
          : '未配置：扫描版若选云端识别，会在这里就地请你粘贴一次 Key'
        const keyPlaceholder = hasKey ? ((s && s.keyMasked) || '已配置') : 'sk-…'

        // ── 1. 自动准备文献全文（客户端偏好，默认开） ──
        const autoPrepCk = sw(typeof fulltextAutoPrepareEnabled === 'function' ? fulltextAutoPrepareEnabled() : true, { ftAutoPrepareCk: '1' }, '自动准备文献全文')
        autoPrepCk.addEventListener('change', () => {
          const on = !!autoPrepCk.checked
          try { saveAppPrefs({ autoPrepareFulltext: on }) } catch { /* ignore */ }
          noteSaved(on ? '已开启：打开项目后自动准备文字层与 EPUB 全文' : '已关闭自动准备；需要时可在文献详情里手动提取')
          if (on && typeof fulltextSchedulePrepare === 'function') { try { fulltextSchedulePrepare({ delayMs: 200, force: true }) } catch { /* ignore */ } }
        })

        // ── 2. 扫描版识别策略（唯一的「选择题」，默认自动） ──
        const engineSel = h('select', { class: 'wd-input', dataset: { ocrEngineSel: '1' }, 'aria-label': '扫描版识别' },
          h('option', { value: 'auto' }, '自动（推荐）'),
          h('option', { value: 'local-ocr', disabled: !localAvailable }, '仅本机（tesseract，离线免费）'),
          h('option', { value: 'deepseek' }, 'DeepSeek 云端（按页计费，需 Key）'),
          (mineruConfigured || engine === 'mineru') ? h('option', { value: 'mineru', disabled: !mineruAvailable }, 'MinerU（外部 CLI）') : null,
          h('option', { value: 'text-layer-only' }, '关闭（只取文字层，不识别扫描版）'),
        )
        engineSel.value = engine
        engineSel.addEventListener('change', async () => {
          const ok = await saveOcrPatch({ engine: engineSel.value }, '扫描版识别方式已保存', { rerender: true })
          if (!ok && s) engineSel.value = s.engine
        })

        // ── 3. 缓存 ──
        const ds = ocrDerived
        const derivedText = ds
          ? `已缓存 ${Number(ds.fulltextCount) || 0} 篇 · 约 ${typeof fmtSize === 'function' ? fmtSize(Number(ds.bytes) || 0) : ((Number(ds.bytes) || 0) + ' B')}（可随时清理并自动重建）`
          : '正在统计磁盘占用…'
        const cleanBtn = h('button', {
          class: 'wd-btn wd-btn-sm', type: 'button', dataset: { ocrCleanCache: '1' },
          onClick: async () => {
            const ok = await confirmDialog({
              title: '清理全文缓存', danger: true, confirmText: '清理',
              message: '将删除写作台内全部派生全文与检索索引（derived/）。原文件仍在 Zotero，文字层 / EPUB 会在后台自动重建；OCR 过的文献需重新识别（会重新计费）。',
            })
            if (!ok) return
            try {
              await api('/derived', { method: 'DELETE' })
              toast('已清理全文缓存')
              try { ocrDerived = await api('/derived/status') } catch { /* ignore */ }
              if (typeof fulltextInvalidateProjectCaches === 'function' && S.data.project) fulltextInvalidateProjectCaches(S.data.project.id)
              if (panel === 'fulltext') renderPanel()
              if (typeof fulltextSchedulePrepare === 'function') { try { fulltextSchedulePrepare({ delayMs: 400, force: true }) } catch { /* ignore */ } }
            } catch (e) {
              toast('清理失败：' + ((e && e.message) || e), 'err')
            }
          },
        }, '清理')

        // 主面板：3 行（自动准备 / 扫描版识别 / 缓存）
        const mainRows = [
          row('自动准备文献全文', '打开项目或同步 Zotero 后，后台把有文字层的 PDF 与 EPUB 自动转成写作台内的 Markdown 底稿（derived/，不进备份与 Git）；扫描版不会自动识别。', autoPrepCk, 'fulltext.autoPrepare'),
          row('扫描版识别', `默认「自动」：本机 tesseract 可用就用本机（离线免费）；否则若配了云端 Key 会先请你确认再上传；都没有时，扫描版文献里会出现「识别此篇…」。${localAvailable ? '' : '（本机未检测到 tesseract / pdftoppm）'}`, engineSel, 'fulltext.engine', ocrResetFn('engine', '扫描版识别')),
          row('缓存', derivedText, cleanBtn, 'fulltext.cache'),
        ]
        // 选了 DeepSeek 但还没配 Key：就在这一行下面就地出现一个 Key 输入框（不让用户去别处找）
        if (engine === 'deepseek' && !hasKey) {
          const keyInMain = h('input', {
            class: 'wd-input', type: 'password', autocomplete: 'off', placeholder: '粘贴 DeepSeek API Key（sk-…）',
            'aria-label': 'DeepSeek OCR API Key', dataset: { ocrKeyInputMain: '1' },
          })
          const saveMainKey = h('button', {
            class: 'wd-btn wd-btn-sm', type: 'button', dataset: { ocrKeySaveMain: '1' },
            onClick: async () => {
              const val = String(keyInMain.value || '').trim()
              if (!val) return
              await saveOcrPatch({ apiKey: val }, 'API Key 已保存并已自动测试连接', { rerender: true })
            },
          }, '保存并连接')
          mainRows.push(h('div', { class: 'wd-set-row', dataset: { settingKey: 'fulltext.apiKeyMain' } },
            h('div', { class: 'wd-set-row-main' },
              h('div', { class: 'wd-set-row-t' }, 'DeepSeek OCR API Key'),
              h('div', { class: 'wd-set-row-d' }, '保存时会自动做一次鉴权探活（不上传文件、不扣费）。Key 存在本机，不进项目与备份。'),
            ),
            h('div', { class: 'wd-set-row-ctl' }, keyInMain, saveMainKey),
          ))
        }
        frag.appendChild(sec('文献全文', mainRows))

        // ── 高级（通常不用改）：把实现细节全部折叠在这里 ──
        const confirmSel = h('select', { class: 'wd-input', dataset: { ocrConfirmSel: '1' }, 'aria-label': '上传前确认' },
          h('option', { value: 'each' }, '每次确认（推荐）'),
          h('option', { value: 'project' }, '本项目不再提示'),
        )
        confirmSel.value = confirmMode
        confirmSel.addEventListener('change', () => { saveOcrPatch({ confirmMode: confirmSel.value }, '确认方式已保存') })

        const purposeSel = h('select', { class: 'wd-input', dataset: { ocrPurposeSel: '1' }, 'aria-label': 'OCR 识别模式' },
          h('option', { value: 'text_recognition' }, '纯文本（text_recognition）'),
          h('option', { value: 'rich_layout_recognition' }, '富版面（rich_layout_recognition · 两栏重排）'),
        )
        purposeSel.value = purpose
        purposeSel.addEventListener('change', () => { saveOcrPatch({ purpose: purposeSel.value }, '识别模式已保存') })

        const mineruPathIn = h('input', {
          class: 'wd-input', type: 'text', value: (s && s.mineruPath) || '', placeholder: '/opt/homebrew/bin/mineru 或 magic-pdf（留空不用）',
          'aria-label': 'MinerU 可执行文件路径', dataset: { ocrMineruPath: '1' },
        })
        wireText(mineruPathIn, v => saveOcrPatch({ mineruPath: String(v || '').trim() }, 'MinerU 路径已保存', { rerender: true }), { delay: 600 })

        const keyInput = h('input', {
          class: 'wd-input', type: 'password', autocomplete: 'off', placeholder: keyPlaceholder,
          'aria-label': 'DeepSeek OCR API Key', dataset: { ocrKeyInput: '1' },
        })
        wireText(keyInput, async v => {
          const val = String(v || '').trim()
          if (!val) return true
          return saveOcrPatch({ apiKey: val }, 'API Key 已保存', { rerender: true })
        }, { delay: 500 })

        const baseUrlIn = h('input', {
          class: 'wd-input', type: 'url', value: baseUrl, placeholder: OCR_DEFAULTS.baseUrl,
          'aria-label': 'DeepSeek OCR Base URL', dataset: { ocrBaseUrlInput: '1' },
        })
        wireText(baseUrlIn, v => saveOcrPatch({ baseUrl: String(v || '').trim() }, 'Base URL 已保存'))

        const batchIn = numInput(batchPages, { ocrBatchPages: '1' }, 5, 50, 1)
        batchIn.style.maxWidth = '110px'
        wireNumber(batchIn, v => saveOcrPatch({ batchPages: v }, '每批页数已保存'), { min: 5, max: 50, fallback: OCR_DEFAULTS.batchPages })

        const concIn = numInput(concurrency, { ocrConcurrency: '1' }, 1, 4, 1)
        concIn.style.maxWidth = '110px'
        wireNumber(concIn, v => saveOcrPatch({ concurrency: v }, '并发数已保存'), { min: 1, max: 4, fallback: OCR_DEFAULTS.concurrency })

        const clearKeyBtn = hasKey && !keyEnv
          ? h('button', {
              class: 'wd-btn wd-btn-sm', type: 'button', dataset: { ocrKeyClear: '1' },
              onClick: async () => {
                const ok = await saveOcrPatch({ clearKey: true }, 'API Key 已清除', { rerender: true })
                if (ok) toast('已清除 DeepSeek OCR API Key')
              },
            }, '清除')
          : null

        const testBtn = h('button', {
          class: 'wd-btn wd-btn-sm', type: 'button', dataset: { ocrTestBtn: '1' },
          disabled: ocrTestBusy || !hasKey,
          onClick: async () => {
            ocrTestBusy = true; ocrTestResult = null
            renderPanel()
            try {
              const r = await api('/fulltext/ocr/test', { method: 'POST', body: {} })
              ocrTestResult = { ok: !!(r && r.ok), message: (r && r.message) || (r && r.ok ? '连接正常' : '连接失败') }
            } catch (e) {
              ocrTestResult = { ok: false, message: (e && e.message) || '测试失败' }
            }
            ocrTestBusy = false
            if (panel === 'fulltext') renderPanel()
          },
        }, ocrTestBusy ? '测试中…' : '测试连接')

        const advKids = [
          h('div', { class: 'wd-set-row-d', dataset: { ocrIntro: '1' } },
            '这些是识别引擎的细节，通常不用改。默认值已按「先本机、再云端、失败可续跑」调好；只有走代理、换模型网关或手动指定外部 CLI 时才需要动。'),
          row('上传前确认', '每次云端识别前弹出确认（显示页数与预计费用）；本机与 MinerU 不上传，不需要确认。', confirmSel, 'fulltext.confirmMode', ocrResetFn('confirmMode', '上传前确认')),
          row('DeepSeek OCR API Key', keyStatusText, h('div', { class: 'wd-set-row-ctl' }, keyInput, clearKeyBtn), 'fulltext.apiKey', ocrResetFn('apiKey', 'DeepSeek OCR API Key')),
          row('DeepSeek OCR Base URL', '默认 https://api.deepseek.com；仅在走代理或网关时修改。', baseUrlIn, 'fulltext.baseUrl', ocrResetFn('baseUrl', 'DeepSeek OCR Base URL')),
          row('OCR 识别模式', '纯文本：只要文字；富版面：保留版式并自动重排两栏（更慢）。', purposeSel, 'fulltext.purpose', ocrResetFn('purpose', 'OCR 识别模式')),
          row('每批页数', '每批上传的页数（5–50，默认 24）；超时的批会自动对半拆开重试。', batchIn, 'fulltext.batchPages', ocrResetFn('batchPages', '每批页数')),
          row('OCR 并发数', '同时识别的批次数（1–4，默认 2）。', concIn, 'fulltext.concurrency', ocrResetFn('concurrency', 'OCR 并发数')),
          row('测试 DeepSeek OCR 连接', '只做一次鉴权探活（GET /models），不上传文件、不扣费。',
            h('div', { class: 'wd-set-row-ctl' }, ocrTestResult
              ? h('span', { class: 'wd-set-row-d ' + (ocrTestResult.ok ? 'wd-ok-text' : 'wd-err-text'), dataset: { ocrTestResult: '1' } }, ocrTestResult.message)
              : null, testBtn),
            'fulltext.test'),
          h('div', { class: 'wd-set-row-d', dataset: { ocrLocalStatus: '1' } }, localStatusText),
          row('MinerU 路径（可选）', '外部 MinerU CLI 的可执行文件路径（mineru 2.x 或 magic-pdf 1.x）；留空即不启用。写作台不会下载或内嵌 MinerU。', mineruPathIn, 'fulltext.mineruPath', ocrResetFn('mineruPath', 'MinerU 路径')),
          h('div', { class: 'wd-set-row-d', dataset: { ocrMineruStatus: '1' } }, mineruStatusText),
          h('div', { class: 'wd-set-row-d', dataset: { ocrPrivacyNote: '1' } },
            '隐私与计费：只有你确认上传（或已勾「以后扫描版都用这个」并选择 DeepSeek 云端）时，才会把 PDF 按批上传到 Base URL（默认 api.deepseek.com）；本机与 MinerU 绝不发起网络请求。云端按 1.5 元 / 1000 页计费，失败或超时的批次不计费；文字只用于生成写作台内的派生全文，不会写回 Zotero。'),
        ]

        // 向量检索（实验 · 默认关）：留在高级折叠里，接口与缓存不变
        {
          const em = embedSettings && typeof embedSettings === 'object' ? Object.assign({}, EMBED_DEFAULTS, embedSettings) : Object.assign({}, EMBED_DEFAULTS)
          const embToggle = h('input', { type: 'checkbox', dataset: { embedEnabled: '1' }, 'aria-label': '启用向量检索' })
          embToggle.checked = !!em.enabled
          embToggle.addEventListener('change', async () => {
            const ok = await saveEmbedPatch({ enabled: !!embToggle.checked }, embToggle.checked ? '向量检索已开启' : '向量检索已关闭')
            if (!ok) embToggle.checked = !embToggle.checked
          })
          const embBaseIn = h('input', { class: 'wd-input', type: 'url', value: em.baseUrl || EMBED_DEFAULTS.baseUrl, placeholder: EMBED_DEFAULTS.baseUrl, 'aria-label': '向量端点地址', dataset: { embedBaseUrl: '1' } })
          wireText(embBaseIn, v => saveEmbedPatch({ baseUrl: String(v || '').trim() }, '向量端点已保存'))
          const embModelIn = h('input', { class: 'wd-input', type: 'text', value: em.model || EMBED_DEFAULTS.model, placeholder: EMBED_DEFAULTS.model, 'aria-label': '向量模型名', dataset: { embedModel: '1' } })
          wireText(embModelIn, v => saveEmbedPatch({ model: String(v || '').trim() }, '向量模型已保存'))
          const embKeyIn = h('input', {
            class: 'wd-input', type: 'password', autocomplete: 'off',
            placeholder: em.hasKey ? (em.keyMasked || '已配置') : '可留空（本地 Ollama 不需要）',
            'aria-label': '向量端点 API Key', dataset: { embedKey: '1' },
          })
          wireText(embKeyIn, async v => {
            const val = String(v || '').trim()
            if (!val) return true
            return saveEmbedPatch({ apiKey: val }, '向量端点 API Key 已保存', { rerender: true })
          }, { delay: 500 })
          const embKeyClear = em.hasKey ? h('button', {
            class: 'wd-btn wd-btn-sm', type: 'button', dataset: { embedKeyClear: '1' },
            onClick: async () => { const ok = await saveEmbedPatch({ clearKey: true }, '向量端点 API Key 已清除', { rerender: true }); if (ok) toast('已清除向量端点 API Key') },
          }, '清除') : null
          const embTestBtn = h('button', {
            class: 'wd-btn wd-btn-sm', type: 'button', dataset: { embedTestBtn: '1' }, disabled: embedTestBusy,
            onClick: async () => {
              embedTestBusy = true; embedTestResult = null
              renderPanel()
              try {
                const r = await api('/embedding/test', { method: 'POST', body: {} })
                embedTestResult = { ok: !!(r && r.ok), message: (r && r.message) || (r && r.ok ? '连接正常' : '连接失败') }
              } catch (e) { embedTestResult = { ok: false, message: (e && e.message) || '测试失败' } }
              embedTestBusy = false
              if (panel === 'fulltext') renderPanel()
            },
          }, embedTestBusy ? '测试中…' : '测试连接')
          advKids.push(h('details', { class: 'wd-set-adv' },
            h('summary', null, '检索增强：向量检索（实验 · 默认关）'),
            embedSettingsError ? h('div', { class: 'wd-data-note wd-err-text', dataset: { embedLoadError: '1' } }, ic('warn', 14), h('span', null, '读取向量检索设置失败：' + embedSettingsError)) : null,
            row('启用向量检索（混合召回）', '关键词检索（BM25）始终启用；打开后额外用向量找语义相近的全文段落，两路结果按 RRF 合并去重（候选预算不变）。端点不可用时自动回落到纯关键词检索，不会让检索报错。向量缓存在 derived/embeddings/（不进备份与 Git）。', embToggle, 'fulltext.embedding', async () => { await saveEmbedPatch({ enabled: false }, '向量检索已关闭', { rerender: true }) }),
            row('向量端点地址', '任何 OpenAI 兼容的 /v1/embeddings 服务：本地 Ollama 默认 http://127.0.0.1:11434（先 `ollama pull bge-m3`）；也可填 OpenAI、vLLM、LM Studio 的地址（带不带 /v1 均可）。', embBaseIn, 'fulltext.embedBaseUrl'),
            row('向量模型', '默认 bge-m3（中英双语，Ollama 通名）；改模型后向量缓存自动失效并在下次检索时重算。', embModelIn, 'fulltext.embedModel'),
            row('向量端点 API Key', '本地 Ollama 不需要；云端 OpenAI 兼容服务填 sk-…（存本机 .embedding-settings.json，权限 600，不写进项目与备份）。', h('div', { class: 'wd-set-row-ctl' }, embKeyIn, embKeyClear), 'fulltext.embedApiKey'),
            row('测试向量连接', '对一句测试文本求一次向量（不检索、不改缓存），返回模型与维数。', h('div', { class: 'wd-set-row-ctl' }, embedTestResult ? h('span', { class: 'wd-set-row-d ' + (embedTestResult.ok ? 'wd-ok-text' : 'wd-err-text'), dataset: { embedTestResult: '1' } }, embedTestResult.message) : null, embTestBtn), 'fulltext.embedTest'),
          ))
        }

        frag.appendChild(h('details', { class: 'wd-set-adv', dataset: { ocrAdvanced: '1' } },
          h('summary', null, '高级（通常不用改）：识别引擎细节 · 向量检索'),
          ...advKids,
        ))
        return frag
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
          case 'fulltext': return buildFulltext()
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
          if (typeof applyI18nDom === 'function') applyI18nDom(mainEl)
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
        if (typeof applyI18nDom === 'function') applyI18nDom(mainEl)
      }

      const overlay = showModal({
        title: tr('设置'),
        width: 920,
        content: centerEl,
        footer: [
          h('div', { class: 'wd-modal-foot-left' }, statusEl),
          h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, tr('关闭')),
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
      if (typeof applyI18nDom === 'function') applyI18nDom(overlay)
      if (initialOpts && initialOpts.focusRow) { try { focusSettingRow(String(initialOpts.focusRow)) } catch { /* ignore */ } }
      settingsMetaUI = (nextGit, nextData, nextErr, modelsChanged) => {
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
