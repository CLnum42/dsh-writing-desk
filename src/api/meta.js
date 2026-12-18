import { genId } from '../store.js'
import { HttpError } from '../http.js'
import { str } from '../util.js'
import { listModelChoices } from '../llm.js'
import { flattenCollections, findCollection, syncRefs } from '../zotero-sync.js'
import { sanitizeTopicList, stripUnknownTopics, projectTopics, sanitizeTopicOrder, pruneTopicOrder, sanitizeTopicRank, pruneTopicRank } from '../topics.js'

const ROOT_COLLECTION_NAME = '写作项目'

export function createMetaHandlers(shared) {
  const { ctx, store, zotero, mustProject, projectStats } = shared
  return {
    /* ── meta ── */
    async health() {
      const ok = await zotero.ping()
      return { ok: true, version: '0.1.0', zotero: ok, dataDir: store.dataDir }
    },

    async models() {
      return { models: await listModelChoices(ctx) }
    },

    async collections() {
      const libraryID = await zotero.defaultLibraryID()
      const tree = await zotero.getCollections(libraryID)
      const flat = flattenCollections(tree).map(({ children, ...rest }) => rest)
      return { libraryID, collections: flat }
    },

    /* ── projects ── */
    async listProjects() {
      const projects = store.listProjects().sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
      return {
        projects: projects.map(p => ({
          id: p.id,
          name: p.name,
          createdAt: p.createdAt,
          updatedAt: p.updatedAt,
          citationStyle: p.citationStyle || 'gb7714',
          lastSyncAt: p.lastSyncAt || null,
          zotero: p.zotero,
          ...projectStats(p),
        })),
        dataDir: store.dataDir,
      }
    },

    async createProject(body) {
      const projectName = str(body.name).trim()
      if (!projectName) throw new HttpError(400, '请填写项目名称')
      const zBody = body.zotero || {}
      const mode = zBody.mode === 'existing' ? 'existing' : 'new'
      const libraryID = await zotero.defaultLibraryID()
      const tree = await zotero.getCollections(libraryID)
      let collectionKey = ''
      let rootCollectionKey = null
      if (mode === 'existing') {
        if (!zBody.collectionKey) throw new HttpError(400, '请选择要绑定的 Zotero 集合')
        const node = findCollection(tree, zBody.collectionKey)
        if (!node) throw new HttpError(400, '所选 Zotero 集合不存在')
        collectionKey = node.key
      } else {
        const roots = (tree || []).filter(Boolean)
        const existingRoot = roots.find(c => (c.name || '').trim() === ROOT_COLLECTION_NAME)
        if (existingRoot) {
          rootCollectionKey = existingRoot.key
        } else {
          const created = await zotero.createCollection(ROOT_COLLECTION_NAME, { libraryID })
          if (!created.key) throw new Error('在 Zotero 中创建「写作项目」文件夹失败（未返回集合键）')
          rootCollectionKey = created.key
        }
        const created = await zotero.createCollection(projectName, {
          libraryID,
          parentCollection: rootCollectionKey,
        })
        if (!created.key) throw new Error('在 Zotero 中创建项目集合失败（未返回集合键）')
        collectionKey = created.key
      }
      const now = new Date().toISOString()
      const project = {
        id: genId('p'),
        name: projectName,
        subtitle: str(body.subtitle).trim(),
        createdAt: now,
        updatedAt: now,
        citationStyle: body.citationStyle === 'apa' ? 'apa' : 'gb7714',
        model: body.model && body.model.provider && body.model.model ? { provider: String(body.model.provider), model: String(body.model.model) } : null,
        zotero: {
          libraryID,
          collectionKey,
          rootCollectionKey,
          includeSubcollections: Boolean(zBody.includeSubcollections),
        },
        lastSyncAt: null,
      }
      store.createProject(project)
      let warning = ''
      let refs = []
      try {
        refs = await syncRefs(store, zotero, project)
      } catch (error) {
        warning = `项目已创建，但同步文献失败：${error.message}`
      }
      return { project: store.getProject(project.id), refs, warning }
    },

    async getProject(id) {
      const project = mustProject(id)
      return { project, stats: projectStats(project) }
    },

    async patchProject(id, body) {
      return store.withProject(id, async () => {
        const project = mustProject(id)
        if (typeof body.name === 'string' && body.name.trim()) project.name = body.name.trim()
        if (typeof body.subtitle === 'string') project.subtitle = body.subtitle.trim()
        if (body.citationStyle === 'apa' || body.citationStyle === 'gb7714') project.citationStyle = body.citationStyle
        if (body.includeSubcollections !== undefined) {
          project.zotero = { ...project.zotero, includeSubcollections: Boolean(body.includeSubcollections) }
        }
        if (body.model === null) project.model = null
        else if (body.model && body.model.provider && body.model.model) {
          project.model = { provider: String(body.model.provider), model: String(body.model.model) }
        }
        // 主题清单整体替换：已有 id 原样保留，被移除的 id 从所有笔记上剥离（不删笔记）。
        if (Array.isArray(body.topics)) {
          const next = sanitizeTopicList(body.topics)
          project.topics = next
          const valid = new Set(next.map(t => t.id))
          const notes = store.getNotes(id)
          if (stripUnknownTopics(notes, valid)) store.saveNotes(id, notes)
          // 整理视图的列顺序里，指向已删主题的列一并剪掉（笔记不动）
          if (project.topicOrder) project.topicOrder = pruneTopicOrder(project.topicOrder, [...valid])
          if (project.topicRank) project.topicRank = pruneTopicRank(project.topicRank, { topicIds: [...valid], noteIds: notes.map(n => n.id) })
        }
        // 整理视图（卡片墙）里每列的笔记顺序：只保留真实存在的主题与笔记。
        if (body.topicOrder && typeof body.topicOrder === 'object' && !Array.isArray(body.topicOrder)) {
          const notes = store.getNotes(id)
          project.topicOrder = sanitizeTopicOrder(body.topicOrder, {
            topicIds: projectTopics(project).map(t => t.id),
            noteIds: notes.map(n => n.id),
          })
        }
        // AI 相关性排序结果（按列的理由）：整体替换；传 null / 空对象表示清掉对应列。
        if (body.topicRank && typeof body.topicRank === 'object' && !Array.isArray(body.topicRank)) {
          const notes = store.getNotes(id)
          project.topicRank = sanitizeTopicRank(body.topicRank, {
            topicIds: projectTopics(project).map(t => t.id),
            noteIds: notes.map(n => n.id),
          })
        }
        store.saveProject(project)
        return { project, stats: projectStats(project) }
      })
    },

    async deleteProject(id) {
      return store.withProject(id, async () => {
        mustProject(id)
        store.deleteProject(id)
        return { ok: true }
      })
    },

    async projectRefs(id) {
      mustProject(id)
      return { refs: store.getRefs(id) }
    },

    async syncProject(id) {
      const project = mustProject(id)
      const refs = await syncRefs(store, zotero, project)
      const fresh = store.getProject(id)
      return { refs, count: refs.length, lastSyncAt: (fresh && fresh.lastSyncAt) || null }
    },

  }
}
