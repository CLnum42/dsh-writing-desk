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
      const retryTail = r.retryScheduled ? '（已安排自动重试）' : ''
      if (r.pushError) return '已提交到本地，但推送失败：' + r.pushError + retryTail
      return '同步失败：' + (r.error || r.pushError || '未知错误') + retryTail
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

    /** 左侧导航：4 组 13 面板。每项 = [面板 id, 标题]。 */
    const SETTINGS_PANEL_GROUPS = [
      { id: 'desk', label: '写作台', items: [
        ['appearance', '外观'],
        ['writing', '写作习惯'],
        ['checks', '检查与规范'],
        ['assistant', '助手'],
        ['export', '导出'],
      ] },
      { id: 'project', label: '当前项目', items: [
        ['project-info', '项目信息'],
        ['style-profile', '导出格式'],
        ['terminology', '统一用词'],
        ['project-ai', 'AI 偏好'],
        ['embedding', '语义向量库'],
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
      'writing.focusParagraph': 'focusParagraph',
      'writing.hideInbox': 'writingHideInbox',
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
    /** 设置搜索索引：面板 + 行标签 / 关键词（小写匹配用中文原串）。 */
    const SETTINGS_SEARCH_ENTRIES = [
      { panel: 'appearance', label: '界面语言', text: '语言 English 中文 界面语言 language', key: 'appearance.language' },
      { panel: 'appearance', label: '纸色', text: '纸色 纸面主题 宣纸 暖纸 象牙白 竹青 藕荷 古卷 灯下墨 夜读蓝 时段自动 跟随宿主 主题 纸面 深色 浅色 字体' },
      { panel: 'appearance', label: '界面密度', text: '舒适 紧凑 密度 间距' },
      { panel: 'appearance', label: '正文首行缩进 2 字符', text: '首行缩进 缩进', key: 'appearance.indent' },
      { panel: 'appearance', label: '纸纹微噪点', text: '纸纹 噪声 纹理', key: 'appearance.grain' },
      { panel: 'writing', label: '启动时打开', text: '启动 首页 上次项目', key: 'writing.startup' },
      { panel: 'writing', label: '自动收起 DSH 侧栏', text: '占满窗口 侧栏 收起 全宽', key: 'writing.shell' },
      { panel: 'writing', label: '自动保存延迟', text: '自动保存 延迟 保存', key: 'writing.autoSaveDelay' },
      { panel: 'writing', label: '智能引号', text: '引号 标点 弯引号', key: 'writing.smartQuotes' },
      { panel: 'writing', label: '新建章节默认目标字数', text: '目标字数 章节 字数', key: 'writing.defaultChapterTarget' },
      { panel: 'writing', label: '段落聚焦', text: '专注 段落 聚焦 高亮 降噪', key: 'writing.focusParagraph' },
      { panel: 'writing', label: '未整理不进正文候选', text: '未整理 收件箱 候选 写作 笔记池 规划稿 正文候选', key: 'writing.hideInbox' },
      { panel: 'checks', label: '默认导出格式预设', text: '导出 格式 预设 默认 Style Profile 模板', key: 'checks.defaultStylePreset' },
      { panel: 'checks', label: '术语不一致', text: '文字体检 术语 规则', key: 'checks.lintRule.terminology' },
      { panel: 'checks', label: '中文标点与重复标点', text: '文字体检 标点 规则', key: 'checks.lintRule.punctuation' },
      { panel: 'checks', label: '常见重复用字', text: '文字体检 用字 重复 规则', key: 'checks.lintRule.typo' },
      { panel: 'checks', label: '忽略词', text: '文字体检 忽略词 lintIgnoreWords', key: 'checks.ignoreWords' },
      { panel: 'checks', label: '统一用词', text: '术语 词汇 统一用词 glossary terminology' },
      { panel: 'assistant', label: '默认模型', text: '助手 AI 模型 默认', key: 'assistant.defaultModel' },
      { panel: 'assistant', label: '默认学术语气', text: '助手 AI 语气 学术 默认', key: 'assistant.tone' },
      { panel: 'assistant', label: '默认术语与人名偏好', text: '助手 AI 术语 人名 偏好', key: 'assistant.terminology' },
      { panel: 'assistant', label: '助手自动读取项目内材料', text: '助手 自动读取 延伸阅读 权限 上下文 隐私', key: 'assistant.autoRead' },
      { panel: 'assistant', label: 'AI 对话历史随项目保存', text: '对话 历史 保存 隐私', key: 'assistant.retainChats' },
      { panel: 'assistant', label: '项目级助手工作区', text: '工作区 助手 回退 旧入口', key: 'assistant.workspaceV2' },
      { panel: 'assistant', label: '本地向量服务', text: '本地 embedding 向量 语义检索 LM Studio Ollama 模型 server', },
      { panel: 'assistant', label: '本地向量服务地址', text: 'embedding 端点 endpoint 地址 1234 LM Studio', key: 'assistant.embeddingEndpoint' },
      { panel: 'assistant', label: '向量模型名', text: 'embedding 模型 model 名称', key: 'assistant.embeddingModel' },
      { panel: 'embedding', label: '语义向量库', text: '向量库 向量化 embedding 语义检索 建库 手动 素材 笔记 状态' },
      { panel: 'embedding', label: '建立 / 更新向量库', text: '建立 更新 重建 重算 进度 中止' },
      { panel: 'embedding', label: '删除向量库', text: '删除 清空 移除 向量库' },
      { panel: 'assistant', label: 'AI 任务记录', text: '任务 记录 模型调用' },
      { panel: 'export', label: '默认导出格式', text: '导出 word docx markdown md 格式', key: 'export.format' },
      { panel: 'export', label: '默认导出范围', text: '导出 范围 全稿 当前章节 所选章节', key: 'export.scope' },
      { panel: 'export', label: '按项目导出格式排版', text: '导出 排版 Word 格式 exportUseProfile', key: 'export.useProfile' },
      { panel: 'export', label: '自动目录', text: '导出 目录 toc', key: 'export.toc' },
      { panel: 'export', label: '页脚页码', text: '导出 页码 页脚', key: 'export.pageNumbers' },
      { panel: 'export', label: '导出后自动打开', text: '导出 打开 自动', key: 'export.openAfter' },
      { panel: 'export', label: '旧模板', text: '导出 模板 标准 学位论文 投稿稿件' },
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
      { panel: 'backup', label: '手动导出默认包含项目附件原件', text: '导出 项目附件 原件 includeFiles', key: 'backup.includeFiles' },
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

    function scheduleSettingsMetaWarm() {
      if (S.transient.settingsMetaPending) return S.transient.settingsMetaPending
      S.transient.settingsMetaPending = new Promise(resolve => {
        const run = async () => {
          const [gr, dr] = await Promise.allSettled([api('/git/status'), api('/data/status')])
          const git = gr.status === 'fulfilled' ? gr.value : null
          const data = dr.status === 'fulfilled' ? dr.value : null
          const err = gr.status === 'rejected' ? ((gr.reason && gr.reason.message) || '读取 Git 状态失败') : ''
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

      const statusEl = h('span', { class: 'wd-set-status', role: 'status', 'aria-live': 'polite' }, tr('所有更改自动保存'))
      const sideEl = h('div', { class: 'wd-set-side', role: 'navigation', 'aria-label': tr('设置分类') })
      const mainEl = h('div', { class: 'wd-set-main' })
      const centerEl = h('div', { class: 'wd-set' }, sideEl, mainEl)

      function setStatus(text, cls) {
        if (!statusEl) return
        statusEl.textContent = translateText(text || '所有更改自动保存')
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
        } else if (key === 'writingHideInbox') {
          if (S.ui.mode === 'library' && S.ui.noteView === 'board') { try { refreshRegion('lib') } catch { /* ignore */ } }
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
            setStatus((e && e.message) || '保存失败', 'wd-err-text')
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
          S.cache.settingsDataCache = data
          noteSaved(okMsg || '已保存')
          { try { refreshBackupHealth() } catch { /* ignore */ } }
          return true
        } catch (e) {
          setStatus((e && e.message) || '保存失败', 'wd-err-text')
          return false
        }
      }

      async function reloadGit(statusText, cls) {
        try { git = await api('/git/status'); gitError = '' } catch (e) { gitError = e.message || '读取 Git 状态失败' }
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
        try { git = await api('/git/status'); gitError = '' } catch (e) { gitError = e.message || '读取 Git 状态失败' }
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
        setStatus('正在提交并推送到 GitHub…')
        try {
          const r = await api('/git/sync', { method: 'POST', body: {} })
          if (r.status) git = r.status
          else { try { git = await api('/git/status') } catch { /* ignore */ } }
          if (git) S.cache.settingsGitCache = git
          renderPanel()
          const msg = gitSyncMessage(r)
          setStatus(msg + (r.warning ? `；${r.warning}` : ''), r.ok ? (r.warning ? 'wd-warn-text' : 'wd-ok-text') : 'wd-err-text')
          if (r.ok) toast(r.committed ? (r.pushed ? '已提交并推送到 GitHub' : '已提交到本地（自动推送已关闭）') : '没有新的改动需要提交')
          else toast(msg, 'err', r.retryScheduled ? { action: { label: '重试推送', onClick: () => { doSyncNow() } } } : {})
          refreshBackupHealth()
        } catch (e) {
          setStatus(e.message || '同步失败', 'wd-err-text')
          toast(e.message || '同步失败', 'err')
        }
        if (btn) btn.disabled = false
      }

      /* ───────────── 外观 ───────────── */
