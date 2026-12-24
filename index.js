/**
 * dsh-writing-desk — Cordis plugin entry for the DSH "写作台" plugin.
 *
 * The implementation is split into focused modules under ./src:
 *  - src/store.js        data persistence with per-project serialization
 *  - src/trash.js        recycle bin backups / listing / restoring
 *  - src/api/*.js        domain route handlers
 *  - src/router.js       HTTP routing and dispatch
 *  - src/open.js         opening targets in Zotero or the default app
 *  - src/zotero-sync.js  Zotero collection / annotation import
 */
import os from 'node:os'
import path from 'node:path'
import { createStore } from './src/store.js'
import { ZoteroClient } from './src/zotero.js'
import { createHandlers } from './src/api/index.js'
import { API_PREFIX, dispatch } from './src/router.js'
import { str } from './src/util.js'
import { config as appConfig } from './src/config.js'

export const name = 'dsh-writing-desk'
export const inject = []

function resolveDataDir() {
  // Dev override (used by the isolated verification data dir); normally unset.
  return appConfig.dataDir || path.join(os.homedir(), '.dsh', 'writing-desk')
}

export function apply(ctx, config = {}) {
  const dataDir = str(config.dataDir) || resolveDataDir()
  const store = createStore(dataDir)
  const zotero = new ZoteroClient(str(config.zoteroMcpUrl) || undefined)
  const app = createHandlers(ctx, store, zotero)
  const timingLog = appConfig.debugTiming ? path.join(dataDir, 'timings.log') : null
  const handler = (req, res) => dispatch(app, req, res, timingLog)

  // 插件卸载 / 重载：摘掉写入钩子、停掉自动备份与 Git 自动同步的定时器，避免卸载后仍写数据或起子进程。
  ctx.effect(() => () => {
    try { app.dispose?.() } catch { /* 清理失败不能阻断宿主卸载 */ }
  }, 'writing-desk: runtime')

  ctx.inject(['webServer'], scoped => {
    scoped.effect(
      () =>
        scoped.webServer.register({
          kind: 'prefix',
          path: API_PREFIX,
          auth: 'required',
          handler,
        }),
      'writing-desk: api routes',
    )
  })
}

