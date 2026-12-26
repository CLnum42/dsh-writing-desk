/** 工作区助手的渐进式披露工具循环：按需自动执行只读工具，流式输出最终回答，SSE 推送 trace / refs。 */
import {
  executeGroundingTool, parseGroundingToolCalls, buildGroundingToolResultBlock,
} from './assistant-grounding.js'
import { findInvalidCitations } from './assistant-scope.js'
import { formatGroundingAnswer } from './assistant-grounding.js'
import { finalizeAssistantChatDone, buildCitationCorrectionPrompt } from './assistant-chat.js'

function stripToolBlocks(text) {
  // 只去掉工具载荷：wd-tool 代码块，或内容里带 "calls" 的 json / 无语言代码块；普通回答里的代码示例保留。
  return String(text || '').replace(/```[ \t]*([a-zA-Z0-9_-]*)[ \t]*\r?\n([\s\S]*?)```/g, (full, lang, body) => {
    const l = String(lang || '').toLowerCase()
    if (l === 'wd-tool') return ''
    if ((l === '' || l === 'json') && /"calls"\s*:/.test(String(body || ''))) return ''
    return full
  }).replace(/\n{3,}/g, '\n\n').replace(/^\s+|\s+$/g, '')
}

function looksLikeToolPayload(raw) {
  const s = String(raw || '').trim()
  if (!s || !/"calls"\s*:/.test(s)) return false
  if (/^```[ \t]*wd-tool\b/i.test(s)) return true
  if (/^```/.test(s)) return true
  return /^[\[{]/.test(s)
}
async function runAssistantGroundingChat({ ctx, streamText, sse, plan, deps = {} }) {
  const g = plan.grounding
  let prompt = plan.prompt
  let sentTrace = 0
  let sentRefs = 0
  const flush = () => {
    while (sentTrace < g.trace.length) {
      const evt = g.trace[sentTrace++]
      try { sse.send({ type: 'trace', event: evt }) } catch { /* ignore */ }
    }
    if (sentRefs !== g.refs.length) {
      sentRefs = g.refs.length
      try { sse.send({ type: 'refs', refs: g.refs }) } catch { /* ignore */ }
    }
  }
  flush()
  let finalText = ''
  let promptUsed = prompt
  const toolDeps = { ...deps, ...(deps.signal || (sse && sse.signal) ? { signal: deps.signal || sse.signal } : {}) }
  const maxRounds = g.maxToolRounds || 3
  for (let round = 0; round <= maxRounds; round++) {
    const allowTools = round < maxRounds
    let pending = ''
    let decided = false
    let isTool = false
    const raw = String(await streamText(ctx, {
      provider: plan.provider, model: plan.model, system: plan.system, prompt,
      signal: sse.signal,
      onDelta: delta => {
        if (!delta) return
        if (decided) {
          if (!isTool) { try { sse.send({ type: 'delta', text: delta }) } catch { /* ignore */ } }
          return
        }
        pending += delta
        const lead = pending.replace(/^\s+/, '')
        if (!lead) return
        if (lead[0] === '`') {
          if (lead.length < 3) return
          decided = true
          isTool = /^```/.test(lead)
          if (!isTool) {
            // 单个 / 两个反引号开头的正常回答：确认不是代码块后立即补发已暂存内容，不等 done。
            try { sse.send({ type: 'delta', text: pending }) } catch { /* ignore */ }
            pending = ''
          }
          return
        }
        if (lead[0] === '{' || lead[0] === '[') {
          decided = true
          isTool = true
          return
        }
        decided = true
        isTool = false
        try { sse.send({ type: 'delta', text: pending }) } catch { /* ignore */ }
        pending = ''
      },
    }) || '').trim()
    let calls = parseGroundingToolCalls(raw)
    if (!allowTools) calls = []
    if (!calls.length && allowTools && looksLikeToolPayload(raw)) {
      // 坏掉的 wd-tool JSON：不能当作正常回答展示，给模型一次格式纠正机会；最后一轮无工具轮由 stripToolBlocks 兜底隐藏。
      prompt = `${prompt}\n\n【工具调用格式错误】上一轮输出的 wd-tool 代码块不是合法 JSON，系统无法执行。请直接基于已有内容回答；如果确实还需要调用工具，只输出一个合法的 wd-tool JSON 代码块。`
      continue
    }
    if (!calls.length) {
      finalText = allowTools ? raw : stripToolBlocks(raw)
      // 已经实时流过的不重发；开头被暂存（或整段代码块被当成工具）的补发一次，done 会再校正。
      if (!decided) { try { sse.send({ type: 'delta', text: finalText }) } catch { /* ignore */ } }
      else if (isTool) { try { sse.send({ type: 'delta', text: finalText }) } catch { /* ignore */ } }
      promptUsed = prompt
      break
    }
    const results = []
    for (const call of calls) {
      if (sse.signal && sse.signal.aborted) break
      let r
      try { r = await executeGroundingTool(g, call, toolDeps) } catch (e) { r = { error: (e && e.message) || String(e) } }
      results.push(r)
    }
    flush()
    prompt = `${prompt}${buildGroundingToolResultBlock(calls, results)}`
    if (round === maxRounds - 1) prompt += '\n\n工具调用已到上限，下一轮请直接基于已读内容作答，不要再输出 wd-tool。'
  }
  const sources = Array.isArray(g.refs) ? g.refs : []
  const invalidCitations = findInvalidCitations(finalText, sources.length)
  return { raw: finalText, promptUsed, invalidCitations, retried: false, trace: g.trace, sources, webRefs: g.webRefs }
}

/** 工作区助手路由：渐进式披露 + 自动只读工具循环；完成后按引用编号核验结果交付。 */
export async function runGroundingRoute({ ctx, streamText, sse, plan, store, id }) {
  const g0 = plan.grounding
  const hasMaterial = !!(g0 && ((g0.sources && g0.sources.length) || (g0.writing && g0.writing.enabled && g0.writing.items && g0.writing.items.length) || g0.webSearch || (g0.refs && g0.refs.length)))
  if (!hasMaterial) {
    for (const evt of (g0 && g0.trace) || []) sse.send({ type: 'trace', event: evt })
    sse.send({ type: 'refs', refs: [] })
    const noText = '当前没有可读材料：右侧没有勾选来源笔记，写作正文没有可读内容或已关闭，网页搜索也未开启。请先在右侧勾选来源，或在输入框下方打开「写作正文」/「网页搜索」开关后再问。'
    plan.sources = []
    const done0 = finalizeAssistantChatDone(store, id, plan, noText, { invalidCitations: [], retried: false, skipVerify: true })
    done0.trace = Array.isArray(g0 && g0.trace) ? g0.trace : []
    sse.send({ type: 'done', ...done0 })
    return
  }
  const result = await runAssistantGroundingChat({ ctx, streamText, sse, plan })
  let raw = String(result.raw || '').trim()
  let invalidCitations = Array.isArray(result.invalidCitations) ? result.invalidCitations : []
  let retried = false
  plan.prompt = result.promptUsed || plan.prompt
  plan.sources = Array.isArray(result.sources) ? result.sources : []
  if (invalidCitations.length) {
    retried = true
    try {
      const second = await streamText(ctx, {
        provider: plan.provider, model: plan.model, system: plan.system,
        prompt: buildCitationCorrectionPrompt(plan.prompt, raw, plan.sources.length), signal: sse.signal,
      })
      const fixed = String(second || '').trim()
      if (fixed) { raw = fixed; invalidCitations = findInvalidCitations(raw, plan.sources.length) }
    } catch { /* 保留第一次回答，未核实提示兜底 */ }
  }
  const webRefs = Array.isArray(result.webRefs) ? result.webRefs : []
  raw = formatGroundingAnswer(raw, { webRefs })
  const done = finalizeAssistantChatDone(store, id, plan, raw || '（模型没有返回可用的回答。）', { invalidCitations, retried, webRefs })
  done.trace = Array.isArray(result.trace) ? result.trace : []
  sse.send({ type: 'done', ...done })
}
