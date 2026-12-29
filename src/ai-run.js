import { streamText } from './llm.js'
import { applyAiPrefs } from './prompts.js'
import { applyWritingLanguageSystem } from './shared/writing-language.js'

/**
 * 路由与领域服务统一的 AI 文本调用入口：
 * 按项目设置 + 应用默认偏好补齐 system（语气 / 术语），透传请求体里的 provider / model。
 * 流式入口可额外传 signal / onDelta。调用方不再各自拼 applyAiPrefs + streamText 样板。
 */
export function runAiText({ ctx, project, system, prompt, body, getAppAiPrefs, signal, onDelta } = {}) {
  const b = body && typeof body === 'object' ? body : {}
  const appPrefs = typeof getAppAiPrefs === 'function' ? getAppAiPrefs() : null
  const options = {
    provider: b.provider,
    model: b.model,
    system: applyWritingLanguageSystem(applyAiPrefs(system, project, appPrefs), project),
    prompt,
  }
  if (signal !== undefined) options.signal = signal
  if (onDelta !== undefined) options.onDelta = onDelta
  return streamText(ctx, options)
}