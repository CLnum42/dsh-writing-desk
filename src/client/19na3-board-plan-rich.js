/* ── 19na-board-plan-rich 第 2 段：② 规划工具栏「AI 写作」入口 ── */

function buildPlanAiWritingButton(fallbackId) {
  return buildDocActionBtn({
    tone: 'primary', icon: 'spark', label: 'AI 写作', className: 'wd-plan-aiw-btn wd-ai-trigger', dataset: { aiwEntry: 'plan' },
    title: 'AI 写作：根据笔记起草规划、补写、整理或润色本节规划（先预览再写入）',
    haspopup: 'dialog',
    onClick: e => {
      if (projectIsArchived()) { toast('项目已归档，当前为只读；取消归档后才能使用 AI 写作', 'warn'); return }
      const active = boardPlanActiveEntry('board')
      const key = active ? active.nodeId : fallbackId
      if (key) openAiWritingPanel({ kind: 'plan', targetId: key }, e.currentTarget)
    },
  })
}
