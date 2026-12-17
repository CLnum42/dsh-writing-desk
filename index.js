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
import { countWords, flattenOutline } from './src/outline.js'
import { formatDocument, STYLE_LABELS, collectIssues } from './src/citations.js'
import { parseDocx } from './src/files.js'
import { buildDocx, buildMarkdown } from './src/docx.js'

export const name = 'dsh-writing-desk'
export const inject = []

function resolveDataDir() {
  // Dev override (used by the isolated verification data dir); normally unset.
  return process.env.WRITING_DESK_DATA_DIR || path.join(os.homedir(), '.dsh', 'writing-desk')
}

export function apply(ctx, config = {}) {
  const dataDir = str(config.dataDir) || resolveDataDir()
  const store = createStore(dataDir)
  const zotero = new ZoteroClient(str(config.zoteroMcpUrl) || undefined)
  const handlers = createHandlers(ctx, store, zotero)
  const timingLog = process.env.WRITING_DESK_DEBUG_TIMING === '1' ? path.join(dataDir, 'timings.log') : null
  const handler = (req, res) => dispatch(handlers, req, res, timingLog)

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

export const __test = { countWords, flattenOutline, formatDocument, STYLE_LABELS, collectIssues, parseDocx, buildDocx, buildMarkdown }
