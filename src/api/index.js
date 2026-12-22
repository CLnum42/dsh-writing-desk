import { createShared } from './shared.js'
import { createBackupService } from '../backup.js'
import { createTrashService } from '../trash.js'
import { createMetaHandlers } from './meta.js'
import { createNoteHandlers } from './notes.js'
import { createFileHandlers } from './files.js'
import { createOutlineHandlers } from './outline.js'
import { createVersionHandlers } from './versions.js'
import { createTrashHandlers } from './trash.js'
import { createDataHandlers } from './data.js'
import { createHistoryHandlers } from './history.js'
import { createHistoryService } from '../history.js'
import { createGitBackupService } from '../git-backup.js'
import { createGitHandlers } from './git.js'
import { createTextHealthHandlers } from './text-health.js'
import { createAssistantHandlers } from './assistant.js'
import { createAcademicHandlers } from './academic.js'
import { createFulltextHandlers } from './fulltext.js'

export function createHandlers(ctx, store, zotero) {
  const backup = createBackupService(store)
  const git = createGitBackupService(store)
  if (typeof store.addAfterWrite === 'function') {
    store.addAfterWrite(backup.onStoreWrite)
    store.addAfterWrite(git.onStoreWrite)
  } else if (typeof store.setAfterWrite === 'function') {
    store.setAfterWrite(() => { backup.onStoreWrite(); git.onStoreWrite() })
  }
  const trash = createTrashService(store, backup)
  const history = createHistoryService(store)
  const shared = createShared(ctx, store, zotero, trash, backup, history, git)
  return {
    ...createMetaHandlers(shared),
    ...createNoteHandlers(shared),
    ...createFileHandlers(shared),
    ...createOutlineHandlers(shared),
    ...createVersionHandlers(shared),
    ...createTrashHandlers(shared),
    ...createDataHandlers(shared),
    ...createHistoryHandlers(shared),
    ...createGitHandlers(shared),
    ...createTextHealthHandlers(shared),
    ...createAssistantHandlers(shared),
    ...createAcademicHandlers(shared),
    ...createFulltextHandlers(shared),
    // 路由层用它在 AI 路由上建立任务记录上下文（见 src/ai-tasks.js / router.js）；不属于 HTTP handler。
    __store: store,
    // 关闭「AI 对话历史随项目保存」时，任务记录仅保存无内容元数据；由 router 传给 runInAiTask。
    __aiRetainContent: () => backup.settingsPublic().aiRetainChats !== false,
  }
}
