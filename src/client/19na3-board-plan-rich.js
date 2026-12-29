/* ── 19na-board-plan-rich 第 2 段：② 规划工具栏「AI 写作」入口 ── */

function buildPlanAiWritingButton(fallbackId) {
  return buildDocActionBtn({
    tone: 'primary', icon: 'spark', label: tr('lib.detail.aiWriting'), className: 'wd-plan-aiw-btn wd-ai-trigger', dataset: { aiwEntry: 'plan' },
    title: tr('board.aiWritingDraftExtendOrganize'),
    haspopup: 'dialog',
    onClick: e => {
      if (projectIsArchived()) { toast(tr('lib.detail.projectIsArchivedReadOnly5'), 'warn'); return }
      const active = boardPlanActiveEntry('board')
      const key = active ? active.nodeId : fallbackId
      if (key) openAiWritingPanel({ kind: 'plan', targetId: key }, e.currentTarget)
    },
  })
}
