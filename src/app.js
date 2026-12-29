/**
 * 写作台运行期装配：把位置服务、存储、备份 / Git / 路由按「目录是否可用」组装起来。
 * 数据目录不可用或首次使用时保持无 store 的降级态，只提供位置相关接口；目录就绪后再装配完整助手。
 */
import { createStore } from './store.js'
import { createHandlers, createLocationOnlyHandlers } from './api/index.js'
import { createDataLocationService } from './data-location.js'

export function createApp(ctx, zotero, opts = {}) {
  let mounted = null
  let blocked = null
  let disposed = false

  const app = {
    handlers: {},
    runtime: {},
    dispose() {
      disposed = true
      try { mounted?.dispose?.() } catch { /* 清理失败不能阻断宿主卸载 */ }
      mounted = null
    },
    currentDataDir() { return mounted ? mounted.store.dataDir : '' },
  }

  function mount(dataDir) {
    if (disposed) throw new Error('写作台已卸载')
    const store = createStore(dataDir)
    const built = createHandlers(ctx, store, zotero, { location: service })
    mounted = { store, dispose: built.dispose, services: built.services }
    built.runtime.getBlock = () => blocked
    app.handlers = built.handlers
    app.runtime = built.runtime
  }

  const service = createDataLocationService({
    pluginConfigDataDir: String(opts.pluginConfigDataDir || ''),
    deps: {
      getStore: () => (mounted ? mounted.store : null),
      getBackup: () => (mounted ? mounted.services.backup : null),
      getGit: () => (mounted ? mounted.services.git : null),
      setBlocked: b => { blocked = b || null },
      finalizeReadOnly: (mode, message) => {
        blocked = { mode, message }
        try { mounted?.services?.backup?.dispose?.() } catch { /* ignore */ }
        try { mounted?.services?.git?.dispose?.() } catch { /* ignore */ }
        try { mounted?.store?.close?.() } catch { /* ignore */ }
      },
      attachStore: async dataDir => { mount(dataDir) },
    },
  })

  const plan = service.init()
  if (plan.attach) {
    try {
      mount(plan.dataDir)
    } catch (error) {
      service.markUnavailable(`无法打开数据目录：${error && error.message ? error.message : error}`)
    }
  }
  if (!mounted) {
    app.handlers = createLocationOnlyHandlers(service)
    app.runtime = { store: null, location: service, getBlock: () => blocked }
    app.dispose = () => { disposed = true }
  }
  return app
}