/**
 * 客户端接线静态护栏（纯 Node，无需浏览器）：
 * 把源码当文本断言「关键跨文件接线存在 / 已移除入口确实消失」，与 academic-profile-test.mjs 的纯函数 /
 * 学术检查 / DOCX 行为测试分开，避免纯函数测试被跨文件字符串耦合绑住。
 * 用户可见行为由 client-flow-test.mjs 等行为测试覆盖；这里只守住不便直接跑 DOM 的接线与「不要回流」的移除项。
 *
 * 运行：node scripts/client-wiring-guard-test.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { readClientSource } from './client-source.mjs'
import { readEditorSource } from './editor-source.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const clientDir = path.join(root, 'src', 'client')
const read = f => readClientSource(clientDir, f)

let total = 0
let fails = 0
function check(name, cond, extra) {
  total++
  if (cond) { console.log('ok   ' + name); return }
  fails++
  console.error('FAIL ' + name + (extra !== undefined ? '\n     ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)) : ''))
}

/* ───── 1) 设置中心与导出格式 ───── */
{
  const settings = read('18b-settings.js')
  const body = read('19r-body-flow.js')
  const exp = read('17-actions-export.js')
  const mod = read('18c-style-profile.js')
  const styles = read('01d-styles-paper-rich.js')
  check('设置中心：当前项目有「导出格式」面板并渲染 buildStyleProfileSettingsTab',
    settings.includes("['style-profile', 'settings.panelExportFormat']") && settings.includes('buildStyleProfileSettingsTab()') && settings.includes('initialTab') && settings.includes("style: 'style-profile'"))
  check('导出格式页签：通用版式预设 / 字体 / 页边距 / 引用 / 注释 / 自动保存',
    ['stylePresetSel', 'styleBodySize', 'styleBodyLineHeight', 'styleMarginTop', 'styleCitationSel', 'styleNotesSel', 'stylePageSel', 'styleToc', 'styleLineNumbers', "tr('settings.allChangesAreSavedAutomatically')"].every(k => mod.includes(k)))
  check('导出格式不再有投稿要求 / 指南提取 / 多套格式 / 手动保存按钮',
    ['styleGuideText', 'styleGuideExtract', 'styleRuleToggle', 'styleIgnoreWordsInput', 'styleProfilePick', 'styleProfileCopy', 'styleProfileDelete', 'styleProfileSaveBtn'].every(k => !mod.includes(k)) && !mod.includes('对应摘要字数') && mod.includes("tr('review.setsWordExportStylesOnly')"))
  check('规范检查接入项目总览「规范检查」页签（论证结构、规范检查区块、文字体检都在；不再有写作节奏块）',
    body.includes('renderAcademicChecksBlock()') && body.includes('renderArgumentStructureBlock(activeId)') && body.includes('renderTextHealthBlock()')
      && body.includes('checksPanelNodes') && body.includes('wd-ov-checks-grid') && !body.includes('rhythmBlock') && !body.includes('renderWritingStatsCheckBlock'))
  check('规范检查块：分组折叠 / 定位 / 忽略 / 投稿清单勾选（不再提供已移除的规则开关入口）',
    ['openAcademicChecksModal', 'acIssueRow', 'acIssueAction', "tr('review.confirmed')", "tr('review.ignore')"].every(k => mod.includes(k)) && !mod.includes("'忽略本规则'") && !mod.includes('规则开关 / 粘贴指南提取'))
  check('导出弹窗默认按项目 Profile 排版，传 layout.styleProfile，并支持本次临时换预设 / 回退旧模板',
    exp.includes("appPref('exportUseProfile', true)") && exp.includes('styleProfile: profileForExport()') && exp.includes('exportProfileSel') && exp.includes('exportUseProfile') && exp.includes('template: docxTemplate'))
  check('导出弹窗：预览 Word 版式调用 layout-preview 并打开近似样张弹窗',
    exp.includes('/export/layout-preview') && exp.includes('openWordLayoutPreviewModal') && mod.includes('wordPreviewTokensCss') && mod.includes("tr('review.wordLayoutPreviewApproximate')") && mod.includes("tr('review.approximatePreviewPaginationTableWrapping')"))
  check('样式表补齐规范检查 / Word 预览 / 规范表单样式',
    ['.wd-ac-issue', '.wd-ac-group', '.wd-wp-sheet', '.wd-set-inline', '.wd-style-rule-grid'].every(c => styles.includes(c)))
  const revSrc = read('143-revision-checklist.js')
  check('修订清单分类标签按语义 key 派生显示（不直出持久化中文 categoryLabel）',
    revSrc.includes('function revisionCategoryDisplayLabel(it)') && revSrc.includes('revisionCategoryDisplayLabel(it)].filter(Boolean)') && revSrc.includes('categories.set(it.category, revisionCategoryDisplayLabel(it))') && mod.includes('styleProfileDisplayName(profile)'))
  check('规范检查列表按条目 ruleId / title 渲染（规则开关与静态标签表已移除）',
    mod.includes('function acIssueRow(it, opts = {})') && mod.includes('dataset: { acRule: it.ruleId }') && mod.includes('it.title') && !mod.includes('AC_RULE_LABELS'))
  const built = fs.readFileSync(path.join(root, 'client.js'), 'utf8')
  check('构建产物 client.js 含共享函数（renderAcademicChecksBlock / buildStyleProfileSettingsTab / runAcademicChecks / extractStyleProfileHeuristics）',
    built.includes('renderAcademicChecksBlock') && built.includes('buildStyleProfileSettingsTab') && built.includes('runAcademicChecks') && built.includes('extractStyleProfileHeuristics'))
}

/* ───── 2) AI 设置 / AI 抽屉 / 助手上下文 ───── */
{
  const settings = ['18b-settings.js', '18b1-settings.js', '18b2-settings.js', '18b21-settings.js', '18b3-settings.js', '18b4-settings-embedding.js'].map(read).join('\n')
  const aiChat = read('19v-ai-chat.js')
  const detail = read('19g-render-lib-detail.js')
  const state = read('04-state.js')
  const bootstrap = read('07-bootstrap.js')
  check('AI 设置：应用默认（模型 / 语气 / 术语 / 默认上下文与隐私）与项目覆盖两层',
    ['appAiModelSel', 'appAiToneInput', 'appAiTerminologyInput', 'appAiAutoRead', 'appAiRetainChats', 'appAiWorkspaceV2', 'aiModelSel', 'aiToneInput', 'aiTerminologyInput'].every(k => settings.includes(k)) && !settings.includes('appAiSendNotes') && !settings.includes('appAiSendFullText') && settings.includes("api('/data/settings'") && settings.includes('settings.leaveBlankInheritAppDefault'))
  check('AI 应用偏好：localStorage 持久化 + 默认模型回落 + 切换项目按保留策略清线程',
    state.includes('aiDefaultModel') && state.includes('assistantAutoRead') && bootstrap.includes("appPref('aiDefaultModel'") && bootstrap.includes("appPref('aiRetainChats'") && bootstrap.includes('aiDrawerThreads.clear()'))
  check('AI 抽屉：章节 / 全文模式上下文 chips 可点选增删，payload 按勾选发送',
    aiChat.includes('aiDrawerInc') && aiChat.includes('aiDrawerDefaultInclude') && aiChat.includes("aiDrawerPayload(info, [...history, { role: 'user', content: text }], thread)") && aiChat.includes('include: { fullText: inc.body !== false }'))
  const assistantSrc = fs.readFileSync(path.join(root, 'src', 'api', 'assistant.js'), 'utf8') + '\n' + fs.readFileSync(path.join(root, 'src', 'assistant-prompts.js'), 'utf8')
  check('抽屉与右栏 AI 页签共用同一个 renderAiConversation（drawer / dock 两种形态）与同一线程池',
    aiChat.includes('function renderAiConversation(info, surface, opts)') && aiChat.includes("renderAiConversation(info, 'dock')") && aiChat.includes("renderAiConversation(info, 'drawer'") && aiChat.includes('const aiChatThreads = S.cache.aiThreads') && aiChat.includes('const aiDrawerThreads = S.cache.aiThreads') && aiChat.includes('function aiAssistantSend(info)') && aiChat.includes("function aiChapterScope(chapterId, surface = 'dock')") && aiChat.includes('function aiNotesScope()') && aiChat.includes("aiChatModeNow() === 'notes' ? aiNotesScope() : aiChapterScope(chapter && chapter.id, 'dock')") && aiChat.includes("if (info.mode === 'notes') return { ...base, mode: 'notes' }"))
  check('章节上下文新增「相邻小节」可点选 chip，payload 带 include.adjacent',
    aiChat.includes("key: 'adjacent'") && aiChat.includes("label: tr('aichat.adjacentSections')") && aiChat.includes('adjacent: inc.adjacent !== false') && aiChat.includes('function aiAdjacentSections') && aiChat.includes('dataset: { aiInclude: d.key, aiDrawerInc: d.key }') && aiChat.includes("tr('aichat.sendPreviousNextSectionBody')"))
  check('服务端 adjacent 上下文按展开顺序取相邻章节正文进提示词',
    assistantSrc.includes('export function adjacentChapterUnits') && assistantSrc.includes('if (inc.adjacent === true && node)') && assistantSrc.includes('【相邻小节（供衔接参考）】') && assistantSrc.includes('上一节') && assistantSrc.includes('下一节'))
  check('AI 抽屉：快捷任务保留结构化流程入口（④ 审读 / 笔记归类），大纲页不再挂 AI 规划 / 检查大纲入口（已收进助手任务）',
    aiChat.includes('is-action') && aiChat.includes('runManuscriptAudit()') && aiChat.includes('runNoteClassifySuggest()') && !aiChat.includes('runAiPlanForChapter') && !aiChat.includes('runOutlineAudit'))
  check('AI 对话笔记：保存时可勾选「同时关联到本章」并落盘章节 noteIds',
    aiChat.includes('aiAttachChapter') && aiChat.includes('aiDrawer.attachChapter') && aiChat.includes('hit.node.noteIds = [...ids, note.id]'))
  check('AI 对话笔记详情：来源 / 范围 / 模型 / 时间 / 上下文引用面板（只读，可点开章节与笔记）',
    detail.includes('noteAiChatSourceBlock') && detail.includes('aiChatSource') && detail.includes("r.kind === 'note' && r.id") && detail.includes("r.kind === 'chapter' && r.id") && detail.includes('lib.detail.sourceAiChat'))
}

/* ───── 3) 富文本表格工具与已移除补丁 ───── */
{
  const styles = read('01d-styles-paper-rich.js')
  const mount = read('21-mount.js')
  const boardCss = read('01c-styles-notes-board.js')
  check('单元格底色命令与菜单、表内 TSV 粘贴填充、表格复制 TSV 已接线',
    read('19ub-rich-tools.js').includes('table_bg_blue') && fs.readFileSync(path.join(root, 'src', 'editor', 'paste.js'), 'utf8').includes('fillTableFromPastedTable') && readEditorSource(root).includes('fragmentToTsv'))
  check('表注与单元格引用已接线（表注菜单 / 表引用选择 / 表号偏移 / 交叉引用点击跳转 / 样式 / 回导）',
    read('19ub-rich-tools.js').includes('insertRichEditorTableNote') && read('19ub-rich-tools.js').includes('rich.addEditTableNote') && read('19ua-rich-pops.js').includes('collectProjectTableRefs()') && read('19ua-rich-pops.js').includes('rich.tableCrossReference') && read('19u-rich-chapter.js').includes('data-tbl-offset') && read('19u-rich-chapter.js').includes('counterReset') && read('19u-rich-chapter.js').includes('onXrefClick') && read('20c-quick-jump.js').includes('function jumpToXrefTarget') && styles.includes('.wd-rd-tablenote') && styles.includes('.wd-caption-editor.is-tablenote') && styles.includes('.wd-rd-tablecap.is-xref-target') && fs.readFileSync(path.join(root, 'src', 'academic.js'), 'utf8').includes('tableSeqById') && fs.readFileSync(path.join(root, 'src', 'export-canonical.js'), 'utf8').includes('tablenoteMarker'))
  check('data-flush 兼容补丁已移除',
    !mount.includes('data-flush') && !mount.includes("setAttribute('data-flush'") && !boardCss.includes('data-flush'))
}

/* ───── 4) 应用设置：面板 / 导出与编辑器默认 / 检查 / 关于 ───── */
{
  const settings = read('18b-settings.js')
  const state = read('04-state.js')
  const lint = read('19ud-text-lint.js')
  const exp = read('17-actions-export.js')
  const tpl = read('02-dom.js')
  const mod = read('18c-style-profile.js')
  check('设置中心面板齐备：写作习惯 / 检查与规范 / 导出 / 关于与诊断',
    ['writing', 'checks', 'export', 'about'].every(id => settings.includes("case '" + id + "':")) && settings.includes('appExportOpenAfter') && settings.includes('appAboutDiag') && ['appExportSaveBtn', 'appEditorSaveBtn', 'appChecksSaveBtn'].every(k => !settings.includes(k)))
  check('导出默认：默认格式 / 范围 / 是否 Profile / 旧模板 / 目录 / 页码均可配置并被导出弹窗读取',
    state.includes('exportFormat') && state.includes('exportScope') && state.includes('exportToc') && exp.includes("appPref('exportScope', 'all')") && exp.includes("appPref('exportFormat', 'docx')") && exp.includes("appPref('exportTemplate', 'standard')") && exp.includes("hasAppPref('exportToc')") && exp.includes("appPref('exportPageNumbers', true)") && read('19a-render-shell.js').includes('openExportModal({})'))
  check('编辑器默认：新建章节写入默认目标字数',
    state.includes('defaultChapterTarget') && tpl.includes("appPref('defaultChapterTarget', 0)") && tpl.includes('targetWords: defTarget'))
  check('规范与检查：默认 Style Profile 预设回落 + 本机体检规则与忽略词过滤',
    state.includes('defaultStylePreset') && state.includes('lintRules') && state.includes('lintIgnoreWords') && mod.includes("appPref('defaultStylePreset'") && lint.includes('function textLintApplyPrefs') && lint.includes('textLintApplyPrefs(r || null)') && lint.includes('function textLintReset') && settings.includes('textLintReset()'))
  check('关于与诊断：版本 / 数据目录 / 诊断 JSON 复制下载 / 重置布局 / 清理缓存',
    settings.includes('appAboutCopyDiag') && settings.includes('appAboutDownloadDiag') && settings.includes('appAboutResetLayout') && settings.includes('appAboutClearCache') && settings.includes("writing-desk:layout") && settings.includes('invalidateNoteFullCache()'))
}

/* ───── 5) 零散界面项：密度 / 语言 / 智能引号 / 导出后自动打开 / 应用设置导入导出 / 快捷键 ───── */
{
  const styles = read('01d-styles-paper-rich.js')
  const stSrc = read('04-state.js')
  const lookSrc = ['18b-settings.js', '18b1-settings.js', '18b3-settings.js'].map(read).join('\n')
  const expSrc = read('17-actions-export.js')
  const mountSrc = read('21-mount.js')
  const rootSrc = read('20-render-root.js')
  const scSrc = read('20b-shortcuts.js')
  const editorSrc = readEditorSource(root)
  const mountRich = read('19t-rich-editor.js')
  check('界面密度：偏好默认与解析 + lookTab 选项 + setUiDensity + data-density 应用与紧凑 CSS',
    stSrc.includes("uiDensity: 'comfortable'") && stSrc.includes("raw.uiDensity === 'compact'") && !lookSrc.includes('dataset: { appearanceDensity') && lookSrc.includes('lookDensity') && lookSrc.includes('setUiDensity(k)') && mountSrc.includes('function applyDensityDom') && mountSrc.includes('function setUiDensity') && rootSrc.includes('applyDensityDom()') && styles.includes('.wd-root[data-density="compact"]') && styles.includes('.wd-density-opt') && styles.includes('--wd-ctl-h: 24px'))
  check('语言字段：界面语言默认 auto（跟随宿主），偏好白名单与三档入口保留，无假「界面语言」下拉',
    stSrc.includes("uiLanguage: 'auto'") && stSrc.includes("out.uiLanguage = raw.uiLanguage === 'en' ? 'en' : raw.uiLanguage === 'zh-CN' ? 'zh-CN' : 'auto'") && !lookSrc.includes('appUiLanguageSel') && !lookSrc.includes('当前版本只提供简体中文界面'))
  check('智能引号：编辑器 handleTextInput 插件 + mountRichEditor 默认跟随偏好 + 编辑器设置开关',
    editorSrc.includes('function smartQuotesPlugin') && editorSrc.includes('handleTextInput(view, from, to, text)') && editorSrc.includes('smartQuoteChar(text, before)') && editorSrc.includes('smartQuotesPlugin(opts.smartQuotes)') && mountRich.includes("appPref('smartQuotes', true) !== false") && lookSrc.includes('appSmartQuotes') && lookSrc.includes('settings.smartQuotes') && stSrc.includes('smartQuotes: true'))
  check('导出后自动打开：偏好/设置项/导出请求 openAfter/响应 savedPath 接线',
    stSrc.includes('exportOpenAfter: false') && lookSrc.includes('appExportOpenAfter') && lookSrc.includes('exportOpenAfter: !!openCk.checked') && expSrc.includes('if (openAfter) payload.openAfter = true') && expSrc.includes("appPref('exportOpenAfter', false) === true") && expSrc.includes('x-writing-desk-saved-path') && expSrc.includes("savedPath: r.savedPath || ''") && expSrc.includes("tr('export.openedAutomaticallyUnderProjectExports')"))
  check('应用设置导入导出：aboutTab 按钮 + applyAppSettingsPack + readAppPrefs(source) + 服务端同步',
    lookSrc.includes('appSettingsExportBtn') && lookSrc.includes('appSettingsImportBtn') && lookSrc.includes('appSettingsImportFile') && lookSrc.includes('function applyAppSettingsPack') && lookSrc.includes("kind !== 'app-settings'") && lookSrc.includes("api('/data/settings', { method: 'PATCH', body: patch })") && lookSrc.includes('writing-desk-app-settings.json') && stSrc.includes('function readAppPrefs(source)') && stSrc.includes('sanitizeShortcutOverrides(raw.shortcutOverrides)'))
  check('快捷键自定义：设置中心快捷键面板 + 录制/冲突检测/自动保存 + 20b 覆写优先与默认让位',
    lookSrc.includes("['shortcuts', 'settings.panelShortcuts']") && lookSrc.includes('function buildShortcuts()') && lookSrc.includes('appKeyCapture') && lookSrc.includes('appKeysResetAll') && lookSrc.includes('settings.conflictsChooseAnotherCombination') && !lookSrc.includes('appKeysSaveBtn') && scSrc.includes('function shortcutOverridesMap') && scSrc.includes('function shortcutMoved') && scSrc.includes('function runShortcutAction') && scSrc.includes('runShortcutAction(hit)') && scSrc.includes("shortcutMoved('exportMd')") && scSrc.includes("shortcutMoved('quickJump')") && scSrc.includes("shortcutMoved('focus')") && scSrc.includes("shortcutMoved('aiDrawer')") && scSrc.includes("shortcutMoved('shortcutsHelp')") && scSrc.includes("shortcutMoved('seg' + digit)"))
  {
    const aboutSrc = read('18b3-settings.js')
    check('快捷键改键：录制 keydown 在 preventDefault 前检查弹窗仍在文档中，弹窗被关掉时摘监听不吞按键',
      aboutSrc.includes('function buildShortcuts()') && aboutSrc.includes('document.body.contains(row)')
        && /document\.body\.contains\(row\)[^\n]*\{ finish\(\); return \}/.test(aboutSrc)
        && aboutSrc.indexOf('document.body.contains(row)') < aboutSrc.indexOf('ev.preventDefault()', aboutSrc.indexOf('const onKey = ev =>')))
    const planSrc = read('19na-board-plan-rich.js')
    const plan1Src = read('19na1-board-plan-rich.js')
    check('只读富文本（③ 右栏大纲规划 / 归档项目）不挂公式双击编辑',
      /const readOnly = opts\.readOnly === true \|\| !!\(S\.data\.project && S\.data\.project\.archivedAt\)/.test(read('19t-rich-editor.js'))
        && /onMathEdit: readOnly \? undefined/.test(read('19t-rich-editor.js')))
    check('规划稿：写作设定浮层与折叠区已移除；规划编辑器 Esc 失焦仍带 isComposing 守卫（中文输入法取消候选词不误关）',
      !planSrc.includes('boardPlanCloseSettingsPopover') && !planSrc.includes('toggleBoardPlanSettingsPopover')
        && plan1Src.includes("if (e.key === 'Escape' && !e.isComposing) { try { handle.view.dom.blur()"))
    check('其余输入类浮层 Esc 带 isComposing 守卫：AI 起草浮层 / 选区改写浮条 / 富文本引用编辑 / 外部文献搜索',
      read('19k-ai-popover.js').includes("if (e.key === 'Escape' && !e.isComposing) { e.preventDefault(); e.stopPropagation(); closeAiPopover()")
        && read('19j-selection-toolbar.js').includes("if (e.key !== 'Escape' || e.isComposing) return")
        && read('19j-selection-toolbar.js').includes("else if (e.key === 'Escape' && !e.isComposing) { e.preventDefault(); e.stopPropagation(); hideRichSelectionBar() }")
        && read('19ua1-rich-pops.js').includes("if (e.key === 'Escape' && !e.isComposing) { e.preventDefault(); close() }")
        && read('19ua-rich-pops.js').includes("if (e.key === 'Escape' && !e.isComposing && opts.onEscape)")
        && read('12b-cite-picker.js').includes("if (e.key === 'Escape' && !e.isComposing) { e.preventDefault(); closeCitePicker(); return true }"))
  }
}

/* ───── P1：AI 助手全屏工作台（新文件 / 入口 / 范围模型 / 样式 / 构建产物） ───── */
{
  const studio = read('19zf-ai-studio.js')
  const scope = read('19zg-ai-scope.js')
  const contextPanel = read('19zn-ai-context-panel.js')
  const center = read('19zh-ai-studio-center.js')
  const wchats = read('19zi-writing-chats.js')
  const planFindSrc = read('19zj-plan-find.js')
  const rootSrc = read('20-render-root.js')
  const mountSrc = read('21-mount.js')
  const zSrc = read('19z-ai-workspace.js')
  const z1 = read('19z1-ai-workspace.js')
  const z4 = read('19z4-ai-workspace.js')
  const shell = read('19a-render-shell.js')
  const mats = read('19d-render-materials.js')
  const bodyFlow = read('19r-body-flow.js')
  const ed1 = read('19u1-rich-chapter.js')
  const libChats = read('19ze-library-chats.js')
  const css4 = read('01d-styles-paper-rich.js')
  check('P1：全屏工作台四个新模块已就位且各自职责有唯一拥有者（外壳 / 极简来源面板 / 中栏 / 写作对话）',
    /function assistantStudioOpen\(/.test(studio) && /function renderAssistantStudio\(/.test(studio) && /function assistantStudioTopbarEscape\(/.test(studio)
      && /function assistantScopeOfSession\(/.test(scope) && /function assistantScopePatch\(/.test(scope)
      && /function assistantStudioLedger\(/.test(contextPanel) && /awSourcePane/.test(contextPanel) && !/assistantStudioContextHeader/.test(contextPanel)
      && /function assistantStudioCenter\(/.test(center) && /function assistantStudioComposer\(/.test(center) && /function assistantV2CollectChatStream\(/.test(center)
      && /function planFindBlock\(/.test(planFindSrc) && /function planFindRun\(/.test(planFindSrc) && /function writingOpenChatRef\(/.test(wchats))
  const sideFlow = read('19z7-ai-side-flow.js')
  check('P1-C：用户入口（顶栏「助手」/ ⌥⌘A）默认开关右侧对话侧栏；全屏时退出并返回；旧 toggleAssistantV2 保留为侧栏开关',
    /onClick:[\s\S]{0,160}toggleAssistantV2OrDrawer\(\)/.test(shell)
      && /function toggleAssistantV2OrDrawer\(\)[\s\S]{0,160}if \(S\.ui\.assistantFull\) return assistantStudioClose\(\)[\s\S]{0,80}return toggleAssistantV2\(\)/.test(sideFlow)
      && /function toggleAssistantV2\(\)[\s\S]{0,700}return assistantV2OpenSide\(\)/.test(sideFlow)
      && /function openAssistantV2OrDrawer\(\)[\s\S]{0,160}assistantV2OpenSide\(\)/.test(sideFlow)
      && /if \(S\.ui\.assistantFull\) return false/.test(zSrc))
  check('P1：渲染层短路——助手工作区复用共享顶栏 + 三栏，不渲染工作区/首页与旧停靠层；resize 跟着重绘',
    /assistantStudioActive\(\)/.test(rootSrc) && /renderAssistantStudio\(\)/.test(rootSrc)
      && /renderTopbar\(\)/.test(rootSrc) && !/renderAssistantStudioTopbar/.test(rootSrc)
      && /is-aw-studio/.test(rootSrc) && /if \(!studioOn\)/.test(rootSrc)
      && /assistantStudioClose\(\{ skipRender: true \}\)/.test(read('19s-workflow-nav.js'))
      && /S\.ui\.assistantFull \|\| !assistantV2State\.open/.test(z4)
      && /assistantStudioActive\(\)\) \{ clearAssistantStudioFit\(\); render\(\); return \}/.test(mountSrc))
  check('P1：中栏发送带显式 context（已选来源 + 写作正文/网页搜索开关）、不先检索全项目、无材料不调模型、停止生成保留已生成部分',
    /const previewSourceItems = typeof assistantScopeSourceItems === 'function' \? assistantScopeSourceItems\(prevPreview\) : \[\]/.test(z1)
      && /const previewCo = assistantSessionContextOptions\(prevPreview\)/.test(z1)
      && /const previewHasMaterials = previewSourceItems\.length > 0 \|\| previewWriting\.length > 0 \|\| previewCo\.webSearch \|\| atts\.length > 0/.test(z1)
      && /if \(previewHasMaterials && typeof requireModel/.test(z1)
      && /const sendSourceItems = typeof assistantScopeSourceItems === 'function' \? assistantScopeSourceItems\(session\) : \[\]/.test(z1)
      && /const sendCo = assistantSessionContextOptions\(session\)/.test(z1)
      && /const sendContext = \{[\s\S]{0,260}sources: sendSourceItems\.map/.test(z1)
      && /assistantV2ChatPayload\(object, .*\{ context: sendContext \}\)/.test(z1)
      && !/retrieveAssistantRequest|scope:\s*scopePayload/.test(z1)
      && /aborted: true/.test(center) && z1.includes("tr('awsp.generationStoppedPartialOutputKept')")
      && /const raw = session && session\.scope/.test(scope)
      && z1.includes("tr('awsp.invalidCitationNotice'") && fs.readFileSync(path.join(root, 'src/locales/zh-awsp.js'), 'utf8').includes('处引用编号不在本轮来源中'))
  check('P1：范围模型常量与上限（60 项 / 精读 12 项），范围写入走 18d 的 updateAssistantSessionRequest（渲染层不直连 api）',
    /ASSISTANT_SCOPE_LIMIT = 60/.test(scope) && /ASSISTANT_SCOPE_READ_LIMIT = 12/.test(scope)
      && /updateAssistantSessionRequest\(pid, session\.id, \{ scope: next/.test(scope)
      && !/await api\(|postSse\(/.test(studio) && !/await api\(|postSse\(/.test(scope) && !/await api\(|postSse\(/.test(center) && !/await api\(|postSse\(/.test(wchats))
  check('P1：助手工作区共享顶栏选中态与三栏样式走 --wd-* 令牌（共享顶栏 / 窄窗栏位切换 / 账本 / 对话页签）',
    ['.wd-app.is-aw-studio', '.wd-aw-st-narrowbar', '.wd-aw-st-body', '.wd-aw-st-left', '.wd-aw-st-mid', '.wd-aw-st-right', '.wd-aw-st.is-narrow .wd-aw-st-body',
      '.wd-ai-global-btn.is-on', '.wd-aw-st-midhead', '.wd-aw-st-model', '.wd-aw-st-midtools .wd-aw-kicker, .wd-aw-st-midtools .wd-aw-ctx-off { white-space: nowrap; }', '.wd-aw-st-right-count',
      '.wd-aw-led', '.wd-aw-scope-row', '.wd-aw-rolebtn', '.wd-aw-budget', '.wd-aw-budget-fill', '.wd-planfind', '.wd-planfind-hit'].every(c => css4.includes(c))
      && /\.wd-app\.is-aw-studio \{ background: var\(--wd-canvas\)/.test(css4)
      && /\.wd-ai-global-btn\.is-on \{[^}]*background: var\(--wd-sel-bg\)/.test(css4)
      && !/\.wd-aw-st-top\b/.test(css4) && !/renderAssistantStudioTopbar/.test(studio))
  check('B1：③ 章节右栏改为 大纲规划（只读 + 范围搜索）/ 文献批注 / 正文注释；④ 全稿右栏只留 注释 / 引用；编辑器接 onChatRefClick 与 onAnnoRefClick；① 素材对话「继续这段对话」进全屏',
    /tabBtn\('plan', tr\('lib.material.tabPlan'\)/.test(mats) && /tabBtn\('lit', tr\('lib.material.tabRefAnno'\)/.test(mats) && /tabBtn\('comments', tr\('lib.material.tabBodyNotes'\)/.test(mats) && /buildLiteratureTabBody\(\)/.test(mats)
      && /planFindBlock\(chapter\)/.test(mats) && !/writingFindBlock/.test(mats) && !/tabBtn\('mats', '本节参考'/.test(mats) && !/buildChapterRefsBody/.test(mats)
      && !/buildWritingChatsBody/.test(mats) && !/tabBtn\('chats'/.test(mats)
      && !/btn\('chats'/.test(bodyFlow) && /btn\('cites', tr\('lib\.material\.citations'\)/.test(bodyFlow) && /btn\('comments', tr\('editor\.notes'\)/.test(bodyFlow)
      && /onChatRefClick: \(attrs\) => \{ try \{ writingOpenChatRef\(attrs && attrs\.chatId\) \}/.test(ed1)
      && /onAnnoRefClick: \(attrs, pos, ev\) => \{ try \{ writingOpenAnnoRef\(attrs, ev, \{ pos, getHandle: \(\) => handle \}\) \}/.test(ed1)
      && /await assistantStudioOpen\(sid\)/.test(libChats) && !/if \(!assistantV2State\.open\) assistantV2State\.open = true/.test(libChats)
      && /boardPoolKind/.test(shell))
  check('B2：规划搜索跳到命中处时，脉冲加在编辑器真实的查找高亮（.wd-find-hit.is-active）或本节外框上，不引用不存在的类名',
    /querySelector\('\.wd-find-hit\.is-active'\)/.test(planFindSrc)
      && /function planFindPlanSectionEl\(/.test(planFindSrc)
      && !/wd-planfind-active-match/.test(planFindSrc)
      && /\.wd-planfind-pulse \{/.test(css4))
  const built = fs.readFileSync(path.join(root, 'client.js'), 'utf8')
  check('P1：构建产物 client.js 含全屏工作台 / 范围模型 / 找相关与文献批注函数',
    ['renderAssistantStudio', 'assistantScopeOfSession', 'assistantStudioLedger', 'planFindBlock', 'writingOpenChatRef', 'writingOpenAnnoRef', 'buildLiteratureTabBody'].every(n => built.includes(n)))
  /* 滚动回弹：必须是「就近找可滚祖先 + 边界判断 + 位移/弹回」的通用实现，且挂在挂载 / 卸载两端 */
  {
    const ovs = read('19zz-overscroll.js')
    check('滚动回弹：通用实现（就近找可滚祖先 / 只在滚过头的方向产生位移 / 弹簧归位 / 不接管捏合缩放）',
      /function ovsScrollHost\(/.test(ovs) && /overflowY/.test(ovs)
        && /if \(\(canUp && nextY > 0\) \|\| \(canDown && nextY < 0\)\) nextRaw = 0/.test(ovs)
        && /function springOverscroll\(/.test(ovs) && /requestAnimationFrame/.test(ovs)
        && /e\.ctrlKey \|\| e\.metaKey/.test(ovs)
        && /passive: false, capture: true/.test(ovs))
    check('滚动回弹：挂载时挂上滚轮 + scroll 捕获监听，卸载时全部摘除并归位',
      /mountOverscroll\(\)/.test(mountSrc) && /unmountOverscroll\(\)/.test(mountSrc)
        && /document\.addEventListener\('wheel', onOverscrollWheel, \{ passive: false, capture: true \}\)/.test(ovs)
        && /document\.removeEventListener\('wheel', onOverscrollWheel, \{ capture: true \}\)/.test(ovs)
        && /document\.addEventListener\('scroll', onOverscrollScroll, true\)/.test(ovs)
        && /document\.removeEventListener\('scroll', onOverscrollScroll, true\)/.test(ovs)
        && /stopOverscroll\(\)\n\s*\/\/ 助手全屏工作台/.test(mountSrc.replace(/\r/g, '')))
    check('滚动回弹：位移只落在内容子元素的独立 translate 上（滚动容器与滚动条不动、不改 style.transform，全局生效含 body 弹层）',
      /\.is-overscroll > \* \{ will-change: transform; \}/.test(css4)
        && /ovsShift\(el, ovsY\)/.test(ovs) && /style\.setProperty\('translate'/.test(ovs) && !/style\.transform\s*=/.test(ovs)
        && /classList\.add\('is-overscroll'\)/.test(ovs) && /classList\.remove\('is-overscroll'\)/.test(ovs))
    /* 目录左栏滚动条：11px 槽 + 55/68/85 三档拇指，三个左栏（② 大纲 / ③ 章节 / ④ 全稿）共用 */
    check('目录左栏：滚动条常显（11px 槽 / 55→68→85 三档拇指 / gutter 稳定），②③④ 三个目录树共用同一套',
      /\.wd-outline \.wd-tree, \.wd-org-outline \.wd-tree \{[^}]*overflow-y: auto; scrollbar-gutter: stable/.test(css4)
        && /\.wd-outline \.wd-tree::-webkit-scrollbar, \.wd-org-outline \.wd-tree::-webkit-scrollbar \{ width: 11px; \}/.test(css4)
        && /--wd-text3\) 55%/.test(css4) && /--wd-text3\) 68%/.test(css4) && /--wd-text3\) 85%/.test(css4)
        && /wd-outline wd-body-nav/.test(bodyFlow))
  }
  /* ③ 右栏「大纲规划」：文献夹注与笔记 / 批注 / 对话链接同一层级——就地参考浮层，不整窗弹文献详情 */
  {
    const peek = read('19zd-reference-peek.js')
    const cite = read('19na2-board-plan-rich.js')
    check('③ 右栏大纲规划：点文献夹注先弹就地参考浮层（kind=citation），不再调 activateCitationReference 弹整窗详情',
      /kind === 'chat' \|\| o\.kind === 'annotation' \|\| o\.kind === 'citation'/.test(peek)
        && /else if \(kind === 'citation'\)/.test(peek)
        && /openReferencePeek\(\{[\s\S]{0,200}kind: 'citation'/.test(cite)
        && /if \(context === 'material'\) \{\s*\n\s*\/\/ ③ 章节右栏/.test(cite)
        && !/if \(context === 'material'\) \{ activateCitationReference\(raw\); return \}/.test(cite))
    check('文献夹注浮层：正文夹注 / 文献信息 / 合引逐篇 / 打开详情 / 在 Zotero 中打开，类型色与列表样式走 --wd-* 令牌',
      ['peek.bodyCitation', 'peek.referenceInfo', 'peek.refsCitedTogether', 'peek.openDetails', 'lib.ref.openZotero'].every(k => peek.includes(k))
        && /\.wd-ref-peek\.is-citation \.wd-ref-peek-kind/.test(css4) && /\.wd-ref-peek-citerow \{/.test(css4) && /\.wd-ref-peek-refrow \{/.test(css4))
    check('参考浮层锚点：点文献夹注时浮层贴在夹注本身上（.wd-rd-cite 纳入锚点选择）',
      /\.wd-rd-note, \.wd-rd-anno, \.wd-rd-chat, \.wd-rd-cite/.test(read('19na4-board-plan-rich.js')))
  }
  /* 正文 / 注释区的文献夹注：与右栏规划稿、批注引用同一层级——点开先只读预览，要改再进编辑选择器 */
  {
    const peek = read('19zd-reference-peek.js')
    const ch = read('19u1-rich-chapter.js')
    check('正文夹注：点开走统一入口 openCitationPeek（只读浮层），不再点开即弹编辑引用选择器',
      /function openCitationPeek\(/.test(peek)
        && /const cite = e\.target && e\.target\.closest \? e\.target\.closest\('\.wd-rd-cite\[data-cite-key\]'\) : null[\s\S]{0,400}openCitationPeek\(cite, \{/.test(ch)
        && !/openRichReferencePicker\(cite, handle, current, \{ pos, key: rawKey/.test(ch))
    check('正文夹注浮层：有「改这条引用」才进编辑引用选择器（先关浮层，按 DOM 重新定位）',
      /typeof o\.onEdit === 'function'/.test(peek) && peek.includes('改这条引用')
        && /onEdit: \(\) => \{[\s\S]{0,900}openRichReferencePicker\(anchorEl, h2, current/.test(ch)
        && /locateRichEditorMarker\(h2, anchorEl, 'citation'\)/.test(ch))
    check('编辑器外的文献引用（注释卡片 / 只读摘要）：也走 openCitationPeek，不再整窗弹文献详情',
      /function onRichCiteClick\(e\)[\s\S]{0,400}openCitationPeek\(cite, \{/.test(ch)
        && !/function onRichCiteClick\(e\)[\s\S]{0,400}activateCitationReference\(/.test(ch)
        && /cite\.closest\('\.wd-comment-pop'\)/.test(ch))
    check('正文夹注浮层定位：正文宽栏优先贴在胶囊右侧，右栏等窄面板仍用默认「贴下方」',
      /if \(o\.prefer === 'side'\)/.test(peek) && /prefer: o\.prefer \|\| 'side'/.test(peek))
  }
}

/* ───── 异步竞态修复（BE-1 ~ BE-10）接线护栏：不便直接跑 DOM 的卸载 / 恢复接线 ───── */
{
  const mount = read('21-mount.js')
  const queue = read('06-save-queue.js')
  const det = read('19g-render-lib-detail.js')
  const det2 = read('19g2-render-lib-detail.js')
  const det5 = read('19g5-render-lib-detail.js')
  const stateSrc = read('04-state.js')
  check('BE-7 dispose：卸载时中止全部在途流与后台任务（助手工作区 / 写作 AI / 对话线程 / 文件导入）',
    /dispose\(\) \{[\s\S]*?assistantV2ClearState\(\)/.test(mount)
      && /S\.cache\.aiThreads[\s\S]{0,160}controller\.abort\(\)/.test(mount)
      && /importProgress[\s\S]{0,80}cancel\(\)/.test(mount)
      && /aw\.status === 'streaming'[\s\S]{0,120}abortController\.abort\(\)/.test(mount)
      && /aw\.status !== 'applying'/.test(mount))
  check('BE-6 dispose：卸载前先发笔记保存并写应急槽（独立前缀），恢复时取走即删、保存成功清理、定时器随编辑态释放',
    /libDetailState\.dirty\) flushLibDetailNote\(\)/.test(mount) && /emergencyBackupPending\(\)/.test(mount)
      && /wd_unsaved_note::/.test(queue) && /LIB_DETAIL_EMERGENCY_PREFIX/.test(queue)
      && /takeLibDetailEmergency/.test(det) && /_disposed = true/.test(det) && /clearTimeout\(prev\._saveTimer\)/.test(det)
      && /_saveTimer/.test(det2)
      && /clearLibDetailEmergency/.test(det5) && /st\._disposed/.test(det5))
  check('BE-1 / BE-9：请求序号与重命名锁登记进 S.transient（状态表同步登记）',
    /projectReqSeq/.test(stateSrc) && /noteTagRenaming/.test(stateSrc)
      && /projectReqSeq/.test(read('07-bootstrap.js')) && /noteTagRenaming/.test(read('14a-actions-note-tags.js'))
      && /projectReqSeq/.test(fs.readFileSync(path.join(root, 'scripts', 'client-state-test.mjs'), 'utf8'))
      && /noteTagRenaming/.test(fs.readFileSync(path.join(root, 'scripts', 'client-state-test.mjs'), 'utf8')))
}

/* ───── 21) 数据目录与项目文件夹 ───── */
{
  const loc = read('07e-data-location.js')
  const boot = read('07-bootstrap.js')
  const rootRender = read('20-render-root.js')
  const settings = read('18b2-settings.js') + '\n' + read('18b21-settings.js')
  const guard = read('01b-styles-panels.js')
  check('数据位置：启动先读 /data/location，首次引导 / 不可用 / 只读时进入位置门禁',
    boot.includes("api('/data/location'") && boot.includes('needsSetup') && boot.includes('readOnly') && boot.includes('available === false')
      && rootRender.includes('dataLocationGateMode') && rootRender.includes('renderLocationGate'))
  check('首次引导：允许选路径、给出子文件夹建议、同步风险二次确认，成功后重新 bootstrap',
    loc.includes("api('/data/location/set'") && loc.includes('TARGET_NOT_EMPTY') && loc.includes('DATA_DIR_SYNC_RISK')
      && loc.includes('locationUseSuggest') && loc.includes('reloadAppAfterLocation') && loc.includes('await bootstrap()'))
  check('目录不可用：降级页支持重试 / 改选位置 / 回退 / 清理迁移残留且不显示正常工作区',
    loc.includes("api('/data/location/retry'") && loc.includes('retryDataLocation') && loc.includes('revertDataLocation')
      && loc.includes('cleanupIncompleteDataLocation') && loc.includes("api('/data/location/cleanup'") && loc.includes('dataLoc.cannotOpenWritingDeskData'))
  check('迁移后只读：显示重启步骤、支持回退旧位置、前端不继续发业务写请求',
    loc.includes('renderLocationReadonly') && loc.includes('dataLoc.avoidWritingTwoLocationsAt') && loc.includes('readOnlyMessage') && loc.includes('dataLoc.revertPrevious'))
  check('设置中心：数据与备份显示当前位置来源 / 风险提示，并提供「更改位置…」弹窗与回退入口',
    settings.includes("dataset: { dataLocationChange: '1' }") && settings.includes('openChangeLocationModal()')
      && loc.includes("api('/data/location/change'") && loc.includes('TARGET_INCOMPLETE') && loc.includes("api('/data/location/revert'"))
  check('设置导航当前项目名：题名保存后同步刷新，无需关闭设置',
    fs.readFileSync(path.join(root, 'src/client/18b3-settings.js'), 'utf8').includes("dataset: { settingsProjectName: '1' }")
      && fs.readFileSync(path.join(root, 'src/client/08-actions-projects.js'), 'utf8').includes("document.querySelectorAll('[data-settings-project-name]')"))
  check('项目设置：提供「按标题重命名文件夹」按钮，确认后调 POST /projects/:id/folder/rename',
    settings.includes('projectFolderRenameButton(proj, archived)') && settings.includes('appendLocationMeta(S.data.dataLocation, frag)') && loc.includes("dataset: { projectRenameFolder: '1' }") && loc.includes('/folder/rename') && loc.includes('dataLoc.renameFolder'))
  check('数据位置：更改位置 / 首次引导 / 不可用页接宿主原生文件夹选择，拿不到能力回退手动输入',
    fs.readFileSync(path.join(root, 'src/client/22-plugin-entry.js'), 'utf8').includes('setHostWorkspaceContext(ctx)')
      && loc.includes('__DSH_DIRECTORY_PICKER__') && loc.includes('desktopFolderPickerBridge')
      && loc.includes('ctx.uiWorkspace') && loc.includes('.pickDirectory()')
      && loc.includes('async function openChangeLocationModal(prefillPath)')
      && loc.includes('const picked = await pickHostFolderPath()')
      && loc.includes("dataset: { locationPickFolder: '1' }"))
  check('位置门禁样式使用 --wd-* 令牌且已构建进 client.js',
    guard.includes('.wd-loc-card') && guard.includes('.wd-loc-error') && !/\.wd-loc-[^{]*\{(?:[^}]|\n)*(?:padding|gap|margin|font-size|border-radius)[^;}]*[0-9]+px/.test(guard.slice(guard.indexOf('/* 数据目录位置门禁')))
      && fs.readFileSync(path.join(root, 'client.js'), 'utf8').includes('dataLocationGateMode'))
}

/* 弹窗层序基线：DSH 宿主自身也占用低段 z-index，挂在 body 上的弹窗若降到宿主层附近会被透明层拦截鼠标（真实指针点不动按钮） */
{
  const css = read('01a-styles.js')
  const js = read('01-constants.js')
  const cssVals = Object.fromEntries([...css.matchAll(/--wd-z-([a-z-]+):\s*(\d+);/g)].map(m => [m[1], Number(m[2])]))
  const jsBody = (js.match(/const WD_Z = \{([\s\S]*?)\n    \}/) || ['', ''])[1]
  const jsVals = Object.fromEntries([...jsBody.matchAll(/(\w+):\s*(\d+)/g)].map(m => [m[1].replace(/[A-Z]/g, c => '-' + c.toLowerCase()), Number(m[2])]))
  const order = ['panel', 'ai', 'ai-inner', 'modal', 'filter', 'menu', 'selbar', 'picker', 'caption', 'comment', 'subpop', 'inline', 'peek', 'lint', 'toast']
  check('层序令牌：CSS 与 WD_Z 同值、全部留在 10000 段且严格递增（避免被 DSH 宿主层拦截鼠标）',
    order.every(k => cssVals[k] === jsVals[k] && cssVals[k] >= 10040)
      && order.every((k, i) => i === 0 || cssVals[k] > cssVals[order[i - 1]]),
    { cssVals, jsVals })
}

if (fails > 0) {
  console.error(`\n${fails} 项失败 / 共 ${total} 项`)
  process.exit(1)
}
console.log(`\nclient wiring guard ok（${total} 项）`)