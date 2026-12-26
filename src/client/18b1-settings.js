      function buildAppearance() {
        const frag = h('div')
        const langCur = appPref('uiLanguage', 'zh-CN') === 'en' ? 'en' : 'zh-CN'
        const langSel = h('select', { class: 'wd-input wd-select', dataset: { appLanguageSel: '1' }, 'aria-label': tr('界面语言') },
          (typeof I18N_LOCALES !== 'undefined' ? I18N_LOCALES : [{ id: 'zh-CN', label: '简体中文' }, { id: 'en', label: 'English' }]).map(l => h('option', { value: l.id }, l.label)),
        )
        langSel.value = langCur
        langSel.addEventListener('change', () => {
          setUiLanguage(langSel.value)
          render()
          try { closeModal(true) } catch { /* ignore */ }
          openSettingsPanel('appearance', { focusRow: 'appearance.language' })
        })
        frag.appendChild(sec(tr('界面语言'), [
          row(tr('界面语言'), '', langSel, 'appearance.language'),
        ]))
        const cur = WD_PAPER_THEME_VALUES.includes(S.ui.paperTheme) ? S.ui.paperTheme : 'xuan'
        const SERIF_PV = '"Songti SC", "STSong", "Noto Serif CJK SC", "SimSun", serif'
        // 纸色（批次 8）：每张卡片是一枚小纸片预览（画布 + 纸面 + 示例字），一眼看出纸色与正文字体
        const papers = [
          ['xuan', '宣纸', '素白偏暖 · 宋体正文', '#E9E3D6', '#FCFAF4', '#2B261F', true],
          ['warm', '暖纸', '米黄纸 · 黑体正文', '#E3D8BF', '#FAF3E3', '#2B261F', false],
          ['ivory', '象牙白', '清爽冷白 · 黑体正文', '#E6E8E3', '#FDFDFB', '#24211D', false],
          ['bamboo', '竹青', '淡青绿纸 · 宋体正文', '#D8E2DA', '#F3F7F2', '#232A24', true],
          ['lotus', '藕荷', '淡粉纸 · 宋体正文', '#E5D5CE', '#FBF4F1', '#2B2321', true],
          ['gujuan', '古卷', '旧书茶褐 · 宋体正文', '#DACBAA', '#F6EFDD', '#2E2718', true],
          ['ink', '灯下墨', '深色纸面 · 宋体正文', '#171614', '#24221F', '#ECE8E1', true],
          ['nightblue', '夜读蓝', '深蓝夜色 · 宋体正文', '#171C22', '#1F252D', '#E6EAF0', true],
        ]
        frag.appendChild(sec('纸色', [
          h('div', { class: 'wd-look-themes', role: 'radiogroup', 'aria-label': '纸色' },
            papers.map(([k, label, hint, canvas, bg, ink, serif]) => h('button', {
              class: 'wd-look-theme' + (cur === k ? ' is-active' : ''), type: 'button', role: 'radio',
              'aria-checked': String(cur === k), dataset: { lookTheme: k }, title: label + '：' + hint,
              onClick: () => { setPaperTheme(k); renderPanel() },
            },
              h('span', { class: 'wd-look-paper', style: { background: canvas } },
                h('span', { class: 'wd-look-paper-sheet', style: { background: bg, color: ink, fontFamily: serif ? SERIF_PV : 'inherit' } }, '纸面 Aa'),
              ),
              h('b', null, label), h('span', { class: 'wd-look-theme-hint' }, hint))),
          ),
        ]))
        const modes = [
          ['auto-time', '时段自动', '白天宣纸 · 夜间灯下墨', 'linear-gradient(135deg, #FCFAF4 50%, #24221F 50%)'],
          ['auto', '跟随宿主', '随 DSH 明暗（亮宣纸 · 暗灯下墨）', 'linear-gradient(135deg, #E9E3D6 50%, #171614 50%)'],
        ]
        frag.appendChild(sec('明暗模式', [
          h('div', { class: 'wd-look-modes', role: 'radiogroup', 'aria-label': '明暗模式' },
            modes.map(([k, label, hint, swatch]) => h('button', {
              class: 'wd-look-mode' + (cur === k ? ' is-active' : ''), type: 'button', role: 'radio',
              'aria-checked': String(cur === k), dataset: { lookMode: k }, title: label + '：' + hint,
              onClick: () => { setPaperTheme(k); renderPanel() },
            }, h('i', { class: 'wd-look-swatch', style: { background: swatch } }),
              h('span', { class: 'wd-look-mode-t' }, h('b', null, label), h('span', null, hint)))),
          ),
        ]))

        const densityCur = appPref('uiDensity', 'comfortable') === 'compact' ? 'compact' : 'comfortable'
        frag.appendChild(sec('界面', [
          h('div', { class: 'wd-density-opts', role: 'radiogroup', 'aria-label': '界面密度' },
            [['comfortable', '舒适', '默认间距与控件高度'], ['compact', '紧凑', '收紧间距，同屏显示更多']].map(([k, label, hint]) => h('button', {
              class: 'wd-density-opt' + (densityCur === k ? ' is-active' : ''), type: 'button', role: 'radio',
              'aria-checked': String(densityCur === k), dataset: { lookDensity: k },
              onClick: () => { setUiDensity(k); renderPanel() },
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
          setShellOverlay(on)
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

        const hideInboxCk = sw(appPref('writingHideInbox', false) === true, { appWritingHideInboxCk: '1' }, '未整理不进正文候选')
        hideInboxCk.addEventListener('change', () => {
          saveAppPrefs({ writingHideInbox: !!hideInboxCk.checked })
          if (S.ui.mode === 'library' && S.ui.noteView === 'board') { try { refreshRegion('lib') } catch { /* ignore */ } }
          noteSaved(hideInboxCk.checked ? '已开启：未整理笔记不进正文候选' : '已关闭：写作侧恢复显示全部笔记')
        })
        frag.appendChild(sec('写作与素材', [
          row('未整理不进正文候选', '只影响 ② 大纲的笔记候选；① 素材仍显示全部', hideInboxCk, 'writing.hideInbox'),
        ]))

        const paragraphCk = sw(appPref('focusParagraph', true) !== false, { appFocusParagraphCk: '1' }, '默认开启段落聚焦')
        const afterFocus = () => {
          focusInvalidatePrefsCache()
          { try { syncFocusDock() } catch { /* ignore */ } }
          noteSaved('专注模式默认已保存')
        }
        paragraphCk.addEventListener('change', () => { saveAppPrefs({ focusParagraph: !!paragraphCk.checked }); afterFocus() })
        frag.appendChild(sec('专注模式默认', [
          row('段落聚焦', '', paragraphCk, 'writing.focusParagraph'),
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
          textLintReset()
          noteSaved('规范与检查设置已保存')
        }
        const mkRule = (key, label, tip) => {
          const cb = sw(rules0[key] !== false, { appLintRule: key }, label)
          cb.title = tip || ''
          cb.addEventListener('change', saveRules)
          ruleCks[key] = cb
          return row(label, tip || '', cb, 'checks.lintRule.' + key)
        }
        const ignoreIn = h('textarea', { class: 'wd-input wd-form-textarea', rows: 3, dataset: { appLintIgnoreWords: '1' }, placeholder: '每行一个忽略词，例如：研究研究' })
        ignoreIn.value = (Array.isArray(appPref('lintIgnoreWords', [])) ? appPref('lintIgnoreWords', []) : []).join('\n')
        wireText(ignoreIn, v => {
          const words = String(v || '').split(/\n|[,，;；]/).map(x => x.trim()).filter(Boolean).slice(0, 200)
          saveAppPrefs({ lintIgnoreWords: words })
          textLintReset()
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
            noteSaved('应用级 AI 默认设置已保存（跨项目生效，服务端已同步）')
          } catch (err) {
            // 服务端同步失败：回退已同步基线，下次失焦 / 修改会重发，不把失败当成已同步
            aiLastTone = prevTone
            aiLastTerms = prevTerms
            setStatus('本机偏好已保存，但同步服务端失败：' + ((err && err.message) || '未知错误'), 'wd-warn-text')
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

        frag.appendChild(sec('应用默认', [
          row('默认模型', '', appModelSel, 'assistant.defaultModel'),
          h('div', { class: 'wd-set-field', dataset: { settingKey: 'assistant.tone' } }, h('label', null, '默认学术语气（最多 500 字）', resetGlyph('aiTone', '默认学术语气')), appToneIn),
          h('div', { class: 'wd-set-field', dataset: { settingKey: 'assistant.terminology' } }, h('label', null, '默认术语与人名偏好（最多 1000 字）', resetGlyph('aiTerminology', '默认术语与人名偏好')), appTermIn),
        ]))

        const autoReadCk = sw(appPref('assistantAutoRead', true) !== false, { appAiAutoRead: '1' }, '助手自动读取项目内材料')
        const appRetainCk = sw(appPref('aiRetainChats', true) !== false, { appAiRetainChats: '1' }, 'AI 对话历史随项目保存')
        const assistantV2Ck = sw(appPref('assistantWorkspaceV2', true) !== false, { appAiWorkspaceV2: '1' }, '项目级助手工作区')
        autoReadCk.addEventListener('change', () => {
          saveAppPrefs({ assistantAutoRead: !!autoReadCk.checked })
          noteSaved(autoReadCk.checked ? '已开启自动读取（只读、有字数上限）' : '已关闭自动读取：读材料前会先确认')
        })
        appRetainCk.addEventListener('change', () => {
          saveAppPrefs({ aiRetainChats: !!appRetainCk.checked })
          patchDataSettings({ aiRetainChats: !!appRetainCk.checked }, '应用级 AI 默认设置已保存（跨项目生效，服务端已同步）')
        })
        assistantV2Ck.addEventListener('change', () => {
          saveAppPrefs({ assistantWorkspaceV2: !!assistantV2Ck.checked })
          try { assistantV2PrefChanged(!!assistantV2Ck.checked) } catch { /* ignore */ }
          noteSaved('助手工作区设置已保存')
        })

        frag.appendChild(sec('上下文与隐私', [
          row('助手自动读取项目内材料', '只读、限本项目；关闭后每次读取前先确认', autoReadCk, 'assistant.autoRead'),
          row('AI 对话历史随项目保存', '', appRetainCk, 'assistant.retainChats'),
          row('项目级助手工作区', '', assistantV2Ck, 'assistant.workspaceV2'),
        ]))

        // 本地语义检索（可选）：写作台只连本机 OpenAI 兼容 /v1/embeddings 服务，不打包模型
        const embDefaults = { endpoint: 'http://127.0.0.1:1234', model: 'text-embedding-qwen3-embedding-0.6b' }
        const embCfg = (data && data.settings) || {}
        const embCk = sw(embCfg.embeddingEnabled === true, { appEmbeddingEnabled: '1' }, '启用本地语义检索')
        embCk.addEventListener('change', async () => {
          const want = !!embCk.checked
          const ok = await patchDataSettings({ embeddingEnabled: want }, want ? '已开启本地语义检索（「搜索来源」将补充语义召回）' : '已关闭本地语义检索')
          if (!ok) embCk.checked = !want
        })
        const embEndpointIn = h('input', { class: 'wd-input', type: 'text', maxlength: '300', spellcheck: 'false', autocomplete: 'off', dataset: { appEmbeddingEndpoint: '1' }, placeholder: embDefaults.endpoint })
        embEndpointIn.value = embCfg.embeddingEndpoint || embDefaults.endpoint
        wireText(embEndpointIn, v => {
          const ep = String(v || '').trim()
          if (!ep) { setStatus('请填写本地向量服务地址（例如 http://127.0.0.1:1234）', 'wd-err-text'); return false }
          return patchDataSettings({ embeddingEndpoint: ep }, '本地向量服务地址已保存')
        }, 600)
        const embModelIn = h('input', { class: 'wd-input', type: 'text', maxlength: '160', spellcheck: 'false', autocomplete: 'off', dataset: { appEmbeddingModel: '1' }, placeholder: embDefaults.model })
        embModelIn.value = embCfg.embeddingModel || embDefaults.model
        wireText(embModelIn, v => {
          const mdl = String(v || '').trim()
          if (!mdl) { setStatus('请填写本地向量模型名（例如 text-embedding-qwen3-embedding-0.6b）', 'wd-err-text'); return false }
          return patchDataSettings({ embeddingModel: mdl }, '本地向量模型名已保存')
        }, 600)
        const embTestOut = h('span', { class: 'wd-form-hint', dataset: { appEmbeddingTestResult: '1' }, 'aria-live': 'polite' }, '')
        const embTestBtn = h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { appEmbeddingTest: '1' } }, '测试连接')
        embTestBtn.addEventListener('click', async () => {
          embTestBtn.disabled = true
          embTestOut.className = 'wd-form-hint'
          embTestOut.textContent = '正在测试本地向量服务…'
          try {
            const r = await api('/embedding/test', { method: 'POST', body: { endpoint: String(embEndpointIn.value || '').trim(), model: String(embModelIn.value || '').trim() } })
            if (r && r.ok) {
              embTestOut.className = 'wd-form-hint wd-ok-text'
              embTestOut.textContent = `连接正常 · ${r.model || ''} · ${r.dim} 维 · ${r.latencyMs} ms`
            } else {
              embTestOut.className = 'wd-form-hint wd-err-text'
              embTestOut.textContent = '连接失败：' + ((r && r.error) || '未知错误')
            }
          } catch (e) {
            embTestOut.className = 'wd-form-hint wd-err-text'
            embTestOut.textContent = '连接失败：' + ((e && e.message) || '未知错误')
          }
          embTestBtn.disabled = false
        })
        const embCacheOut = h('span', { class: 'wd-form-hint', dataset: { appEmbeddingCacheInfo: '1' } }, '向量缓存：读取中…')
        const embClearBtn = h('button', { class: 'wd-btn wd-btn-sm wd-btn-ghost', type: 'button', dataset: { appEmbeddingClearCache: '1' } }, '清理向量缓存')
        const refreshEmbCache = async () => {
          try {
            const r = await api('/embedding/status')
            const c = (r && r.cache) || { files: 0, bytes: 0 }
            embCacheOut.textContent = `向量缓存：${Number(c.files) || 0} 个文件 · ${fmtSize(Number(c.bytes) || 0)}`
          } catch { embCacheOut.textContent = '向量缓存：读取失败' }
        }
        embClearBtn.addEventListener('click', async () => {
          embClearBtn.disabled = true
          try {
            const r = await api('/embedding/cache', { method: 'DELETE' })
            noteSaved(`已清理本地向量缓存（${fmtSize(Number(r && r.bytes) || 0)}）`)
            await refreshEmbCache()
          } catch (e) {
            setStatus('清理向量缓存失败：' + ((e && e.message) || '未知错误'), 'wd-err-text')
          }
          embClearBtn.disabled = false
        })
        refreshEmbCache()
        frag.appendChild(sec('本地语义检索', [
          row('启用本地语义检索', '在「搜索来源」中补充语义召回；关键词仍是主检索，未启用或服务不可用时自动只用关键词', embCk, 'assistant.embeddingEnabled'),
          h('div', { class: 'wd-set-field', dataset: { settingKey: 'assistant.embeddingEndpoint' } }, h('label', null, '本地向量服务地址（仅支持本机）'), embEndpointIn),
          h('div', { class: 'wd-set-field', dataset: { settingKey: 'assistant.embeddingModel' } }, h('label', null, '向量模型名'), embModelIn),
          h('div', { class: 'wd-set-inline' }, embTestBtn, embTestOut),
          h('div', { class: 'wd-set-inline' }, embClearBtn, embCacheOut),
          h('p', { class: 'wd-form-hint' }, '只连接本机 OpenAI 兼容 /v1/embeddings 服务（如 LM Studio / Ollama）；全部在本机完成，不把笔记内容发到外部。首次检索会按需计算向量并缓存到 derived/embeddings（不进备份与 Git）；单条来源最多索引前 6000 字，关键词检索仍覆盖全文。'),
        ]))
        frag.appendChild(sec('任务与记录', [
          h('div', { class: 'wd-set-inline' },
            h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { aiOpenTasks: '1' }, onClick: () => { openAiTasksModal() } }, ic('spark', 13), '查看 AI 任务记录…'),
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
          h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { appExportOpenModal: '1' }, onClick: () => { if (!S.data.project) { toast('请先打开一个写作项目', 'warn'); return } closeModal(true); openExportModal({}) } }, ic('download', 13), '打开导出弹窗试用…'),
        ))
        return frag
      }

      /* ───────────── 当前项目 · 项目信息 ───────────── */
