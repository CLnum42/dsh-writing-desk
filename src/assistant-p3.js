/**
 * P3：审稿意见 → 任务 → 回应稿 的提示词。只生成可供作者修改的草稿，
 * 不写回正文、不假装作者已经做了修改。
 */

import { projectWritingLanguage } from './shared/writing-language.js'

const clean = (v, n) => String(v == null ? '' : v).replace(/\u0000/g, '').trim().slice(0, n)

export function reviewerCommentTasks(comments) {
  return clean(comments, 16000).split(/\n+/).map(s => s.trim()).filter(Boolean).slice(0, 80)
    .map((line, i) => ({ id: `rt_${i + 1}`, text: line.slice(0, 2000), status: 'pending' }))
}

export function buildReviewerResponsePrompt({ project, comments, tasks = [], memories = [] }) {
  const projectName = project && (project.title || project.name) ? (project.title || project.name) : '未命名项目'
  const taskLines = (Array.isArray(tasks) ? tasks : []).slice(0, 80).map((t, i) => `${i + 1}. ${clean(t.text, 1200)}`).join('\n') || '（未拆分）'
  const memLines = (Array.isArray(memories) ? memories : []).slice(0, 20).map((m, i) => `[M${i + 1}] ${clean(m.text, 500)}`).join('\n') || '（无）'
  const system = `你是学术作者的审稿意见回应起草助手。请生成一份可直接由作者修改和签发的回应稿。
- 按审稿意见逐条回应，保留可辨别的编号；先写「处理结果」（如已修改 / 部分接受 / 说明），再写具体改动或计划。
- 只能写作者未来可以完成或已经明确提供的事实；不得编造已经完成的修改、数据或文献；不知道的写「请作者核实」。
- 不要删改或弱化审稿人的意见；如不同意，给出克制的理由和可执行的替代方案。
- 回应稿是草稿，不是已执行的写回；不要使用 [R#] 引用格式，不要输出 JSON 或代码围栏。`
  const prompt = `【项目】${projectName}
【作者已确认的项目约定（如与审稿意见无关可忽略）】
${memLines}
【审稿意见】
${clean(comments, 16000)}
【已拆分的任务】
${taskLines}

【输出】
${projectWritingLanguage(project) === 'en' ? 'Write an English "Response to Reviewers" draft, addressing each task point by point. Keep a clear "Comment N / Task N" label before each item and mark unverifiable items as "[Author to verify]"—never use Chinese prose for the letter.' : '请输出一份中文「回应审稿意见」草稿，逐条回应任务。每条前保留「意见 N / 任务 N」的编号；在不能确认的地方标注「请作者核实」。'}`
  return { system, prompt }
}
