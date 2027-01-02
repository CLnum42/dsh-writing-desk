import { createShared } from './shared.js'
import { createBackupService } from '../backup.js'
import { createTrashService } from '../trash.js'
import { createMetaHandlers } from './meta.js'
import { createNoteHandlers } from './notes.js'
import { createFileHandlers } from './files.js'
import { createOutlineHandlers } from './outline.js'
import { createPlanAiHandlers } from './plan-ai.js'
import { createVersionHandlers } from './versions.js'
import { createPlanVersionHandlers } from './plan-versions.js'
import { createTrashHandlers } from './trash.js'
import { createDataHandlers } from './data.js'
import { createHistoryHandlers } from './history.js'
import { createHistoryService } from '../history.js'
import { createGitBackupService } from '../git-backup.js'
import { createGitHandlers } from './git.js'
import { createTextHealthHandlers } from './text-health.js'
import { createAssistantHandlers } from './assistant.js'
import { createAcademicHandlers } from './academic.js'
import { createReviewHandlers } from './review-list.js'
import { createBookSearchHandlers } from './book-search.js'
import { createWritingAiHandlers } from './writing-ai.js'
import { createEmbeddingHandlers } from './embedding.js'
import { createLocationHandlers } from './location.js'

export function createLocationOnlyHandlers(location) {
  return createLocationHandlers(location)
}

export function createHandlers(ctx, store, zotero, opts = {}) {
  const location = opts.location || null
  const backup = createBackupService(store)
  const git = createGitBackupService(store)
  store.addAfterWrite(backup.onStoreWrite)
  store.addAfterWrite(git.onStoreWrite)
  const trash = createTrashService(store, backup)
  const history = createHistoryService(store)
  const shared = createShared(ctx, store, zotero, trash, backup, history, git)
  const handlers = {
    ...createMetaHandlers(shared),
    ...createNoteHandlers(shared),
    ...createFileHandlers(shared),
    ...createOutlineHandlers(shared),
    ...createPlanAiHandlers(shared),
    ...createVersionHandlers(shared),
    ...createPlanVersionHandlers(shared),
    ...createTrashHandlers(shared),
    ...createDataHandlers(shared),
    ...createEmbeddingHandlers(shared),
    ...createHistoryHandlers(shared),
    ...createGitHandlers(shared),
    ...createTextHealthHandlers(shared),
    ...createAssistantHandlers(shared),
    ...createAcademicHandlers(shared),
    ...createReviewHandlers(shared),
    ...createBookSearchHandlers(shared),
    ...createWritingAiHandlers(shared),
    ...(location ? createLocationHandlers(location) : {}),
  }
  // 路由运行期依赖显式分开，不再挂在 handlers 对象上伪装成 HTTP 处理器。
  const runtime = {
    store,
    // 关闭「AI 对话历史随项目保存」时，任务记录仅保存无内容元数据；由 router 传给 runInAiTask。
    aiRetainContent: () => backup.settingsPublic().aiRetainChats !== false,
  }
  /** 插件卸载 / 重载清理：摘掉写入钩子并停掉自动备份、Git 自动同步的防抖与重试定时器。 */
  const dispose = () => {
    // 先拒绝旧实例的新写入，再摘钩子停定时器；已排队的写入仍会完成（由跨进程锁与新实例串行）。
    if (typeof store.close === 'function') store.close()
    store.removeAfterWrite(backup.onStoreWrite)
    store.removeAfterWrite(git.onStoreWrite)
    backup.dispose()
    git.dispose()
  }
  return { handlers, runtime, dispose, services: { backup, git, trash, history } }
}
