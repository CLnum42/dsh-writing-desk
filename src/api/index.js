import { createShared } from './shared.js'
import { createTrashService } from '../trash.js'
import { createMetaHandlers } from './meta.js'
import { createNoteHandlers } from './notes.js'
import { createFileHandlers } from './files.js'
import { createOutlineHandlers } from './outline.js'
import { createVersionHandlers } from './versions.js'
import { createTrashHandlers } from './trash.js'

export function createHandlers(ctx, store, zotero) {
  const trash = createTrashService(store)
  const shared = createShared(ctx, store, zotero, trash)
  return {
    ...createMetaHandlers(shared),
    ...createNoteHandlers(shared),
    ...createFileHandlers(shared),
    ...createOutlineHandlers(shared),
    ...createVersionHandlers(shared),
    ...createTrashHandlers(shared),
  }
}
