/** Thin adapter over DSH's `llm` service (Cordis service, resolved through ctx.get). */
import { beginAiCall, endAiCall } from './ai-tasks.js'
import { HttpError } from './http.js'

function getLlm(ctx) {
  if (!ctx) return undefined
  let llm
  try {
    if (typeof ctx.get === 'function') llm = ctx.get('llm')
  } catch {
    llm = undefined
  }
  if (!llm) {
    try {
      llm = ctx.llm
    } catch {
      llm = undefined
    }
  }
  return llm
}

const LIST_MODELS_TIMEOUT_MS = 2500

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms)
    Promise.resolve(promise).then(
      value => { clearTimeout(timer); resolve(value) },
      error => { clearTimeout(timer); reject(error) },
    )
  })
}

export async function listModelChoices(ctx) {
  const llm = getLlm(ctx)
  if (!llm) return []
  let providers = []
  try {
    providers = (await llm.listProviders()) || []
  } catch {
    providers = []
  }
  const lists = await Promise.all(
    providers.map(async p => {
      const pid = typeof p === 'string' ? p : p.id ?? p.provider ?? p.name
      if (!pid) return []
      let models = []
      try {
        models = (await withTimeout(llm.listModels(pid), LIST_MODELS_TIMEOUT_MS)) || []
      } catch {
        models = []
      }
      const items = []
      for (const m of models) {
        if (typeof m === 'string') {
          items.push({ provider: String(pid), model: m, name: m })
          continue
        }
        const mid = m && (m.id ?? m.model ?? m.name)
        if (!mid) continue
        items.push({
          provider: String(pid),
          model: String(mid),
          name: String(m.name ?? m.displayName ?? mid),
        })
      }
      return items
    }),
  )
  const out = lists.flat()
  // de-dup
  const seen = new Set()
  return out.filter(m => {
    const k = `${m.provider}\u0000${m.model}`
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

export async function streamText(ctx, { provider, model, system, prompt, signal, onDelta }) {
  const llm = getLlm(ctx)
  if (!llm || typeof llm.stream !== 'function') {
    throw new HttpError(503, 'DSH 模型服务不可用（llm 服务未就绪）')
  }
  if (!provider || !model) throw new HttpError(400, '未选择模型，请先在右上角选择模型')
  const messages = [{ role: 'user', content: [{ type: 'text', text: prompt }] }]
  let text = ''
  let failure = null
  const options = { provider, model, messages, signal }
  if (system) options.system = system
  // 第七轮：AI 任务记录。只有 router 用 runInAiTask 包住 AI 路由时才有上下文；不在上下文里 beginAiCall 返回 null（零开销、零行为变化）。
  const call = beginAiCall({ provider, model, system, prompt })
  try {
    for await (const chunk of llm.stream(options)) {
      if (!chunk || !chunk.type) continue
      if (chunk.type === 'text-delta') {
        const delta = chunk.text ?? chunk.delta ?? ''
        text += delta
        if (onDelta) onDelta(delta)
      } else if (chunk.type === 'finish') {
        const reason = chunk.reason ?? chunk.finish?.reason
        if (reason && reason.kind === 'error') {
          failure = reason.failure?.message || '模型调用失败'
        } else if (reason && reason.kind === 'aborted' && !signal?.aborted) {
          failure = reason.failure?.message || '模型调用被中断'
        }
      }
    }
    if (failure) throw new Error(failure)
    endAiCall(call, { text })
    return text
  } catch (error) {
    endAiCall(call, { text, error, aborted: !!signal?.aborted })
    throw error
  }
}
