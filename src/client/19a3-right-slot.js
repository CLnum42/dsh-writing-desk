/* ───────────── 右栏槽位协调：宽度阈值、当前占用者与忙时互斥判定 ─────────────
 *
 * 默认右栏、AI 写作、AI 助手停靠、提交历史、文献详情共用同一个右栏槽位：
 * 宽窗（内容宽度 ≥ 940）进入真实三栏，窄窗由各面板各自降级为覆盖层。
 * 这里只做无副作用的判定；打开 / 关闭动作仍由各功能入口执行。 */

const RIGHT_SLOT_MIN_WIDTH = 940

function rightSlotWidthOk() {
  const w = (typeof rootEl !== 'undefined' && rootEl && rootEl.clientWidth)
    || (typeof window !== 'undefined' && window.innerWidth) || 0
  return !w || w >= RIGHT_SLOT_MIN_WIDTH
}

/** 当前占用右栏槽位的任务：'aiw' | 'detail' | 'history' | 'assistant' | 'default'。 */
function rightSlotOwner() {
  try {
    if (typeof aiwIsOpenForCurrentView === 'function' ? aiwIsOpenForCurrentView() : (S.ui && S.ui.aiw && S.ui.aiw.open && S.ui.aiw.target)) return 'aiw'
    if (S.ui && S.ui.historyOpen) return 'history'
    if (S.transient && S.transient.activeDetailDrawerSpec) return 'detail'
    if (typeof document !== 'undefined' && document.querySelector && document.querySelector('.wd-ddrawer-wrap')) return 'detail'
    if (typeof assistantV2State !== 'undefined' && assistantV2State && assistantV2State.open && !S.ui.assistantFull) return 'assistant'
  } catch { /* ignore */ }
  return 'default'
}

/** 右栏任务是否正处于不可被打断的忙碌状态（生成中 / 写回中 / 助手运行中）。 */
function rightSlotBusyOwner() {
  try {
    const task = S.transient && S.transient.aiwTask
    if ((typeof aiwIsOpenForCurrentView === 'function' ? aiwIsOpenForCurrentView() : (S.ui && S.ui.aiw && S.ui.aiw.open && S.ui.aiw.target)) && task && (task.status === 'streaming' || task.status === 'applying')) return 'aiw'
    if (typeof assistantV2State !== 'undefined' && assistantV2State && assistantV2State.open && assistantV2State.busy && rightSlotOwner() === 'assistant') return 'assistant'
  } catch { /* ignore */ }
  return ''
}

/** 打开下一项右栏任务前调用：返回 '' 表示可切换；否则返回 'aiw-busy' | 'assistant-busy'。 */
function rightSlotBlockReason(nextKind) {
  const busy = rightSlotBusyOwner()
  if (!busy || busy === nextKind) return ''
  return busy === 'aiw' ? 'aiw-busy' : 'assistant-busy'
}

function rightSlotBlockMessage(reason) {
  return tr(reason === 'aiw-busy' ? 'aiw.busyWaitStopFirst' : 'awsp.assistantIsBusyWaitIt')
}