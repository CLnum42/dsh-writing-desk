import { openSse } from '../sse.js'
import { testEmbeddingConnection, deleteProjectEmbedding as removeProjectEmbedding } from '../embedding.js'
import { embeddingStatusForProject, buildProjectEmbedding } from '../embedding-build.js'

/** 本地向量服务连接测试 + 项目级语义向量库（状态 / 手动建库 SSE / 删除）。 */
export function createEmbeddingHandlers(shared) {
  const { store, backup, mustProject } = shared
  const settings = () => backup.settingsPublic()

  const statusOf = (id, notes, st) => ({
    ...embeddingStatusForProject({ dataDir: store.dataDir, pid: id, notes, model: st.embeddingModel }),
    endpoint: st.embeddingEndpoint,
  })

  return {
    /** 设置页「测试连接」：用传入或已保存的地址 / 模型发一条探针；失败也返回 200 { ok:false, error }。 */
    async testEmbedding(body) {
      const st = settings()
      const b = body && typeof body === 'object' ? body : {}
      const endpoint = Object.prototype.hasOwnProperty.call(b, 'endpoint') ? b.endpoint : st.embeddingEndpoint
      const model = Object.prototype.hasOwnProperty.call(b, 'model') ? b.model : st.embeddingModel
      return testEmbeddingConnection({ endpoint, model })
    },

    /** 项目设置 → 语义向量库：状态（未建立 / 可用 / 有变动 / 模型需重建）。 */
    async projectEmbeddingStatus(id) {
      const project = mustProject(id)
      return statusOf(project.id, store.getNotes(project.id), settings())
    },

    /** 项目设置 → 建立 / 更新向量库：SSE 上报 start / progress，结束发 done / cancelled / error。 */
    async projectEmbeddingBuild(req, res, id) {
      const project = mustProject(id)
      const notes = store.getNotes(project.id)
      const st = settings()
      const sse = openSse(req, res)
      try {
        const result = await buildProjectEmbedding({
          dataDir: store.dataDir,
          pid: project.id,
          notes,
          endpoint: st.embeddingEndpoint,
          model: st.embeddingModel,
          onProgress: ev => sse.send(ev),
          isAborted: sse.isAborted,
        })
        if (result && result.ok) sse.send({ type: 'done', ...result, status: statusOf(project.id, notes, st) })
        else if (result && result.cancelled) sse.send({ type: 'cancelled' })
        else sse.send({ type: 'error', error: (result && result.error) || '建立向量库失败' })
      } catch (e) {
        sse.send({ type: 'error', error: (e && e.message) || String(e) })
      }
      sse.close()
    },

    /** 项目设置 → 删除本项目的向量库（可再生缓存；随时可重新建立）。 */
    async deleteProjectEmbedding(id) {
      const project = mustProject(id)
      return removeProjectEmbedding(store.dataDir, project.id)
    },
  }
}
