/** Thin adapter over DSH's `llm` service (Cordis service, resolved through ctx.get). */
import { beginAiCall, endAiCall } from './ai-tasks.js'
import { HttpError } from './http.js'
import { config } from './config.js'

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

/** 单次模型调用的总时限：防止模型流挂住导致 HTTP 请求永久占住宿主。可用 WRITING_DESK_AI_TIMEOUT_MS 调整。 */
const DEFAULT_STREAM_TIMEOUT_MS = 180 * 1000

function streamTimeoutMs(explicit) {
  const n = Number(explicit ?? config.aiTimeoutMs)
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_STREAM_TIMEOUT_MS
}

export async function streamText(ctx, { provider, model, system, prompt, signal, onDelta, timeoutMs }) {
  const llm = getLlm(ctx)
  if (!llm || typeof llm.stream !== 'function') {
    throw new HttpError(503, 'DSH 模型服务不可用（llm 服务未就绪）')
  }
  if (!provider || !model) throw new HttpError(400, '未选择模型，请先在右上角选择模型')
  const messages = [{ role: 'user', content: [{ type: 'text', text: prompt }] }]
  let text = ''
  let failure = null
  const limitMs = streamTimeoutMs(timeoutMs)
  const deadline = limitMs > 0 ? Date.now() + limitMs : 0
  // 原样透传调用方 signal（保持既有契约）；超时由下面的竞速计时器结束本次调用
  const options = { provider, model, messages, signal }
  if (system) options.system = system
  // 第七轮：AI 任务记录。只有 router 用 runInAiTask 包住 AI 路由时才有上下文；不在上下文里 beginAiCall 返回 null（零开销、零行为变化）。
  const call = beginAiCall({ provider, model, system, prompt })
  let timedOut = false
  let iterator = null
  let nextStep = null
  let timer = null
  try {
    const source = llm.stream(options)
    if (source && typeof source[Symbol.asyncIterator] === 'function') {
      iterator = source[Symbol.asyncIterator]()
      nextStep = () => iterator.next()
    } else {
      iterator = source[Symbol.iterator]()
      nextStep = () => Promise.resolve(iterator.next())
    }
    for (;;) {
      let step
      if (deadline > 0) {
        const remaining = deadline - Date.now()
        if (remaining <= 0) {
          timedOut = true
          throw new HttpError(504, `模型调用超时（超过 ${Math.round(limitMs / 1000)} 秒未完成）`)
        }
        step = await new Promise((resolve, reject) => {
          timer = setTimeout(() => {
            timedOut = true
            reject(new HttpError(504, `模型调用超时（超过 ${Math.round(limitMs / 1000)} 秒未完成）`))
          }, remaining)
          Promise.resolve(nextStep()).then(resolve, reject)
        }).finally(() => { if (timer) { clearTimeout(timer); timer = null } })
      } else {
        step = await nextStep()
      }
      if (step.done) break
      const chunk = step.value
      if (!chunk || !chunk.type) continue
      if (chunk.type === 'text-delta') {
        const delta = chunk.text ?? chunk.delta ?? ''
        text += delta
        if (onDelta) onDelta(delta)
      } else if (chunk.type === 'finish') {
        const reason = chunk.reason ?? chunk.finish?.reason
        if (reason && reason.kind === 'error') {
          failure = reason.failure?.message || '模型调用失败'
        } else if (reason && reason.kind === 'aborted' && !signal?.aborted && !timedOut) {
          failure = reason.failure?.message || '模型调用被中断'
        }
      }
    }
    if (failure) throw new Error(failure)
    await endAiCall(call, { text })
    return text
  } catch (error) {
    try { await endAiCall(call, { text, error, aborted: !!signal?.aborted }) } catch { /* 记录失败不影响主流程错误 */ }
    if (timedOut && !(error instanceof HttpError)) {
      throw new HttpError(504, `模型调用超时（超过 ${Math.round(limitMs / 1000)} 秒未完成）`)
    }
    throw error
  } finally {
    if (timer) { try { clearTimeout(timer) } catch { /* ignore */ } timer = null }
    if (iterator && typeof iterator.return === 'function') {
      // 不 await：挂死的异步生成器可能把 return() 排在未结算的 next() 后面，等它会绕过超时把请求拖死
      try {
        const closing = iterator.return()
        if (closing && typeof closing.then === 'function') closing.then(() => {}, () => {})
      } catch { /* ignore */ }
    }
  }
}
