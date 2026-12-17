/** Thin adapter over DSH's `llm` service (Cordis service, resolved through ctx.get). */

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

export async function listModelChoices(ctx) {
  const llm = getLlm(ctx)
  if (!llm) return []
  let providers = []
  try {
    providers = (await llm.listProviders()) || []
  } catch {
    providers = []
  }
  const out = []
  for (const p of providers) {
    const pid = typeof p === 'string' ? p : p.id ?? p.provider ?? p.name
    if (!pid) continue
    let models = []
    try {
      models = (await llm.listModels(pid)) || []
    } catch {
      models = []
    }
    for (const m of models) {
      if (typeof m === 'string') {
        out.push({ provider: String(pid), model: m, name: m })
        continue
      }
      const mid = m.id ?? m.model ?? m.name
      if (!mid) continue
      out.push({
        provider: String(pid),
        model: String(mid),
        name: String(m.name ?? m.displayName ?? mid),
      })
    }
  }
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
    throw new Error('DSH 模型服务不可用（llm 服务未就绪）')
  }
  if (!provider || !model) throw new Error('未选择模型，请先在右上角选择模型')
  const messages = [{ role: 'user', content: [{ type: 'text', text: prompt }] }]
  let text = ''
  let failure = null
  const options = { provider, model, messages, signal }
  if (system) options.system = system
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
  return text
}