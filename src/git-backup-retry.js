/**
 * Git 推送失败后的自动重试调度：指数退避（默认 1→2→4→8→10 分钟，最多 5 次）。
 * 只受入当前 state / settings；远端领先（需要人工合并）由调用方判断后不 arm，避免空转。
 */
import { config } from './config.js'
import { GIT_MAX_RETRIES, GIT_RETRY_MAX_MS } from './git-backup-common.js'

export function createGitRetryController({ readSettings, appendLog, runRetry }) {
  let timer = null
  let attempt = 0

  function clear() {
    if (timer) { try { clearTimeout(timer) } catch { /* ignore */ } timer = null }
    attempt = 0
  }

  function arm(state, settings) {
    if (!settings.enabled || !settings.remoteUrl || settings.autoPush === false) return { scheduled: false, nextRetryAt: null }
    if (attempt >= GIT_MAX_RETRIES) return { scheduled: false, nextRetryAt: null }
    if (timer) return { scheduled: false, nextRetryAt: state.nextRetryAt || null }
    attempt += 1
    const delay = Math.min(GIT_RETRY_MAX_MS, config.gitRetryDelayMs * Math.pow(2, attempt - 1))
    const nextAt = new Date(Date.now() + delay).toISOString()
    state.nextRetryAt = nextAt
    state.retryCount = attempt
    appendLog({ kind: 'retry', attempt, attemptLabel: `第 ${attempt}/${GIT_MAX_RETRIES} 次`, nextRetryAt: nextAt })
    timer = setTimeout(() => {
      timer = null
      let cur = null
      try { cur = readSettings() } catch { return }
      if (!cur.enabled || !cur.remoteUrl || cur.autoPush === false) return
      Promise.resolve(runRetry(attempt)).catch(() => { /* 重试结果写回 state，不影响写作 */ })
    }, Math.max(50, delay))
    if (timer.unref) timer.unref()
    return { scheduled: true, nextRetryAt: nextAt }
  }

  return { arm, clear, dispose: clear }
}
