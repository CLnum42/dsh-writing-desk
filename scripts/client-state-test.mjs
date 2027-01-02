// 回归测试（纯 Node，无需浏览器）：客户端状态 S 的分组约束。
//
// S 被分成 data / ui / transient / cache 四组（见 src/client/04-state.js）。这里检查两件事：
//   1) 04-state.js 里的状态字面量与下面的分组表完全一致（不多、不少、不串组）；
//   2) 其它模块只通过 S.<组>.<字段> 访问状态：没有扁平的 S.<字段>，没有 S[...] 动态下标，
//      也没有访问不存在的字段（拼错的字段在运行时只会静默变成 undefined）。
//
// 运行：node scripts/client-state-test.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dir = path.join(root, 'src', 'client')

const EXPECTED = {
  data: ["health","backupHealth","dataDir","dataLocation","models","zoteroCollections","projects","project","stats","refs","notes","files","versions","planVersions","outline","outlineRevision","planRevision","reviewList"],
  ui: ["model","view","writingCalendarProject","writingCalendarDay","mode","libTab","leftOpen","rightOpen","focusMode","historyOpen","matTab","nextStepDismissed","selectedChapterId","collapsed","noteFilter","fileFilter","fileTypeFilter","chatScope","chatFilter","refFilter","refCollectionKey","refTypeFilters","refTagFilters","refOnlyCited","refOnlyChapter","refNavOpen","refCollapsed","noteScope","noteTagFilters","noteSourceFilters","noteLitFilter","noteChapterFilter","noteNavOpen","noteKindFilter","noteSort","noteColorFilter","noteView","boardNoteScope","boardPoolKind","boardChatFilter","boardChatScope","boardChatSort","orgPicked","fileSort","refSort","versionFilter","libDetail","helperOpen","rightWidth","outlineWidth","refsShowAll","paperTheme","firstLineIndent","paperGrain","noteNavTagOpen","bodyPane","bodyRightTab","shellOverlay","focusPane","lastSettingsPanel","textLintFilter","aiChatMode","assistantFull","awStudio","aiw"],
  transient: ["ready","initError","healthPending","backupHealthDismissed","locationBusy","locationError","locationInput","locationSuggest","fullCheckState","loadingProject","projectReqSeq","matPreview","matQuery","matRefKey","matRefQuery","matRefType","matRefSort","matAnnoQuery","matAnnoColor","matAnnoType","matAnnoSort","matCommentQuery","bodyCommentQuery","bodyCiteQuery","noteSearchHits","citePinnedKeys","dragMaterial","caret","picker","notePicker","aiInstruction","aiInstructionChapterId","aiPopOutline","aiPopOutlineChapterId","aiAudit","noteSel","noteSelectMode","fileSel","annoSel","annoSelectMode","annoAnchor","dragChapterId","preview","bodyFocusId","previewH","previewMin","sel","activeCommentId","abort","saveState","lastSavedAt","importProgress","_importingFiles","_importingNotes","_syncingRefs","versionPicks","briefOpen","manuscriptAuditModal","manuscriptAuditBodyEl","noteLinkModal","noteLinkBodyEl","noteLinkConfirmBtn","noteKeypointsBusy","classifyModal","classifyBodyEl","classifyConfirmBtn","readingSummaryModal","readingBodyEl","readingCancelBtn","readingRegenBtn","readingConfirmBtn","auditBodyEl","settingsMetaUI","settingsMetaPending","libListRefresh","libNavRefresh","libBarRefresh","noteRowEls","noteLitExpanded","noteLitQuery","noteShownIds","libFilterPopEl","libFilterPopAnchor","panePrefs","activePaneLayoutKey","focusPaneSnapshot","menuCloser","outlineLastTitleClick","heavyMetaTimer","historyEsc","libDetailState","libDetailObjUrl","libDetailReqSeq","zoteroPrefetchPending","zoteroPrefetchTimer","zoteroPrefetchBusy","zoteroMediaPid","paneFit","paneManual","awFit","budgetKey","budgetAuto","selBarEl","selBarOff","selBarDismissed","richSelBarEl","richSelBarOff","richSelBarSel","richSelBarPrompt","aiPopEl","aiPopOff","awSessionPop","mirrorTimers","pickerPaint","boardDrag","boardMarkEl","boardMarkCls","boardColEls","boardBarHost","boardPoolEls","boardPlanEditors","boardActivePlanKey","boardPlanChrome","planScrollMem","planCaretMem","pendingNewCommentId","currentPaper","bodyMounted","bodyHeights","bodyObserver","bodyChecksTimer","bodyCacheKey","bodyCiteOpen","richEditorHandles","richMediaBlobProject","richChapterEditors","richDocStructureSyncing","activeRichBodyId","unifiedBodyBar","activeRichCommentCloser","activeCommentCitePopCloser","activeRichCiteCloser","activeRefPeekCloser","activeDetailDrawerCloser","activeDetailDrawerSpec","activeAnnoPickerCloser","wdDropCaretEl","wdDropHintEl","richToolbarMenuCleanup","richToolbarMenuAnchor","inlineCiteState","inlineCiteDismissed","textLintModalBody","aiHistorySaveWarned","aiDrawer","writingStatsModal","writingStatsBodyEl","writingSession","writingCaret","writingCaretTimer","resumeWriting","homeWcPending","homeWcForcePending","focusFullscreenFallback","aiTasksModalState","aiTasksBodyEl","lastWebQuery","libChatsState","noteSummaryBusy","noteTagEditing","noteTagRenaming","noteSearchTimer","noteSearchSeq","importPanelRepaint","importPanelTabKey","importCenterSection","pickerEl","pickerBlurTimer","qiSeq","assistantV2State","planFind","acUiState","inlineLintPop","modalSeq","lastSaveOk","synced","shortcutsBound","planAi","aiwTask","aiwEl","aiwOff","aiwFocusBack","aiwSelExpanded","aiwBodyHighlight"],
  cache: ["fileText","noteFull","noteFullPending","noteFullFailed","noteFullEpoch","assistantSourceLowerCache","writingActivity","writingActivityAt","writingActivityError","candidateCount","settingsGitCache","settingsDataCache","settingsGitErrorCache","zoteroMediaMemo","zoteroMediaReady","aiWidthCache","removedCommentUndoCache","richMediaBlobCache","textLintState","aiThreads","aiThreadSaveChains","writingStatsCaches","writingStatsPending","focusPlusPrefs","qjPlainCache","wordCountCache","draftHashCache","planStatCache"],
}

let fails = 0
let total = 0
function check(name, cond, detail) {
  total++
  if (cond) { console.log('ok   ' + name); return }
  fails++
  console.error('FAIL ' + name + (detail !== undefined ? '\n     got: ' + JSON.stringify(detail) : ''))
}

// 1) 状态字面量：按括号配对截取（先去掉行注释，避免注释里的花括号干扰），再求值
const stateSrc = fs.readFileSync(path.join(dir, '04-state.js'), 'utf8')
const start = stateSrc.indexOf('const S = {')
if (start < 0) throw new Error('04-state.js 里找不到 const S = {')
const open = stateSrc.indexOf('{', start)
const bare = stateSrc.slice(open).replace(/\/\/.*$/gm, '')
let depth = 0
let close = -1
for (let i = 0; i < bare.length; i++) {
  if (bare[i] === '{') depth++
  else if (bare[i] === '}') { depth--; if (depth === 0) { close = i; break } }
}
if (close < 0) throw new Error('04-state.js 的状态字面量括号不配对')
const S = new Function('return ' + bare.slice(0, close + 1))()

const groupNames = Object.keys(EXPECTED)
check('状态只有 data / ui / transient / cache 四组', JSON.stringify(Object.keys(S).sort()) === JSON.stringify(groupNames.slice().sort()), Object.keys(S))
for (const g of groupNames) {
  const actual = Object.keys(S[g] || {}).sort()
  const want = EXPECTED[g].slice().sort()
  const missing = want.filter(k => !actual.includes(k))
  const extra = actual.filter(k => !want.includes(k))
  check(`${g} 组字段与分组表一致（${want.length} 个）`, missing.length === 0 && extra.length === 0, { missing, extra })
}

// 2) 模块里对 S 的访问
const files = fs.readdirSync(dir).filter(n => /^\d.*\.js$/.test(n)).sort()
const flat = []
const unknown = []
const dynamic = []
let refs = 0
for (const n of files) {
  const src = fs.readFileSync(path.join(dir, n), 'utf8')
  for (const m of src.matchAll(/(?<![A-Za-z0-9_$])S\.([A-Za-z_][A-Za-z0-9_]*)(?:\.([A-Za-z_][A-Za-z0-9_]*))?/g)) {
    const [, g, f] = m
    if (!groupNames.includes(g)) { flat.push(`${n}: S.${g}`); continue }
    if (!f) continue                       // S.data 这样整体引用某一组
    refs++
    if (!(f in S[g])) unknown.push(`${n}: S.${g}.${f}`)
  }
  for (const m of src.matchAll(/(?<![A-Za-z0-9_$])S\[/g)) dynamic.push(n)
}
check('没有扁平的 S.<字段> 访问', flat.length === 0, flat)
check('没有访问不存在的字段', unknown.length === 0, unknown)
check('没有 S[...] 动态下标访问', dynamic.length === 0, dynamic)
check('状态引用数量与预期一致（防止整段代码被误删）', refs > 600, refs)

if (fails) {
  console.error(`\n${fails} / ${total} 项失败`)
  process.exit(1)
}
console.log(`\nclient state ok（${total} 项，${refs} 处状态引用）`)
