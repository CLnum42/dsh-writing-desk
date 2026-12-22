/**
 * 文献全文派生层 HTTP 接口（P0 / P1，见 docs/文献全文与资料池方案.md §4.5）。
 *
 *   GET    /projects/:pid/fulltext/status?attachmentKey=…   本项目文献附件的全文状态（附 ocr 设置快照）
 *   POST   /projects/:pid/fulltext/extract                  提取全文（auto / pdftotext / epub-pandoc / deepseek-ocr）
 *                                                           OCR 未确认返回 { status:'needsConfirm' }（不扣费）
 *   GET    /projects/:pid/fulltext/doc?attachmentKey=…      读派生全文（meta + markdown）
 *   DELETE /projects/:pid/fulltext/doc                      删除某附件的派生缓存
 *   GET    /projects/:pid/fulltext/jobs                     本项目 OCR 任务列表
 *   POST   /projects/:pid/fulltext/jobs/:jid/cancel         取消任务（不自动重试，进度保留）
 *   POST   /projects/:pid/fulltext/jobs/:jid/resume         继续任务（只补缺失批次）
 *   GET    /fulltext/settings                               OCR 设置（安全视图：只给 hasKey / keyMasked）
 *   PUT    /fulltext/settings                               保存 OCR 设置（Key 只进不出）
 *   POST   /fulltext/ocr/test                               探活 DeepSeek（GET /models，不上传、不扣费）
 *   GET    /derived/status                                  derived/ 占用
 *   DELETE /derived                                         清理全部派生缓存（全文 + 索引）
 *   GET    /embedding/settings                              向量检索设置（安全视图：只给 hasKey / keyMasked）
 *   PUT    /embedding/settings                              保存向量检索设置（默认关）
 *   POST   /embedding/test                                  向量端点探活（对一句测试文本求向量）
 *   POST   /projects/:pid/fulltext/paper-card/generate      对单篇派生全文生成摘要卡草稿（不落盘）
 *   GET    /projects/:pid/fulltext/paper-cards?refKey=…     本项目已保存的摘要卡（AI 工作区 artifact）
 *   POST   /projects/:pid/fulltext/paper-cards              保存 / 更新一篇摘要卡到 AI 工作区（作者确认后）
 */
import { HttpError } from '../http.js'
import * as Fulltext from '../fulltext/index.js'
import * as FtStore from '../fulltext/store.js'
import * as Embeddings from '../embeddings.js'
import * as PaperCard from '../paper-card.js'
import * as AssistantWorkspace from '../assistant-workspace.js'
import { streamText } from '../llm.js'
import { applyAiPrefs } from '../prompts.js'

export function createFulltextHandlers(shared) {
  const { ctx, store, mustProject, mustWritableProject, getAppAiPrefs } = shared
  const wsError = (code, message, status = 400) => { const e = new HttpError(status, message); e.code = code; return e }
  const refsOf = id => store.getEffectiveRefs(id)

  const requireAttachment = (id, attachmentKey) => {
    const key = String(attachmentKey || '').trim()
    if (!key) throw new HttpError(400, '缺少附件标识（attachmentKey）')
    const target = Fulltext.findProjectAttachment(refsOf(id), key)
    if (!target) throw new HttpError(404, '本项目文献中没有这个附件')
    return target
  }

  return {
    async fulltextStatus(id, query) {
      mustProject(id)
      const q = query && typeof query.get === 'function' ? query : null
      const attachmentKey = q ? String(q.get('attachmentKey') || '').trim() : ''
      const refKey = q ? String(q.get('refKey') || '').trim() : ''
      return Fulltext.projectFulltextStatus(store, refsOf(id), { attachmentKey, refKey })
    },

    async fulltextExtract(id, body) {
      mustWritableProject(id)
      const b = body && typeof body === 'object' ? body : {}
      const target = requireAttachment(id, b.attachmentKey)
      return Fulltext.extractAttachment(store, target.ref, target.att, {
        mode: b.mode || 'auto', confirmCloud: b.confirmCloud === true, projectId: id,
      })
    },

    async fulltextDoc(id, query) {
      mustProject(id)
      const attachmentKey = query && typeof query.get === 'function' ? query.get('attachmentKey') : ''
      const target = requireAttachment(id, attachmentKey)
      const doc = Fulltext.readFulltext(store, target.att.key)
      if (!doc) throw new HttpError(404, '这篇文献还没有提取全文')
      return {
        attachmentKey: target.att.key,
        refKey: String(target.ref.key || ''),
        refTitle: String(target.ref.title || ''),
        pdfKey: String(target.ref.pdfKey || target.att.key),
        meta: doc.meta,
        markdown: doc.markdown,
        annotations: Fulltext.annotationsForAttachment(store.getNotes(id), target.ref, target.att),
      }
    },

    async fulltextDelete(id, body) {
      mustProject(id)
      const target = requireAttachment(id, body && body.attachmentKey)
      return Fulltext.deleteFulltext(store, target.att.key)
    },

    async fulltextJobs(id) {
      mustProject(id)
      return Fulltext.projectOcrJobs(store, id)
    },

    async cancelFulltextJob(id, jid) {
      mustWritableProject(id)
      return Fulltext.cancelOcrJob(store, id, jid)
    },

    async resumeFulltextJob(id, jid, body) {
      mustWritableProject(id)
      const b = body && typeof body === 'object' ? body : {}
      return Fulltext.resumeOcrJob(store, id, refsOf(id), jid, { confirmCloud: b.confirmCloud === true })
    },

    async fulltextSettings() {
      return Fulltext.getOcrSettings(store)
    },

    async saveFulltextSettings(body) {
      return Fulltext.updateOcrSettings(store, body && typeof body === 'object' ? body : {})
    },

    async testFulltextOcr() {
      return Fulltext.testOcrConnection(store)
    },

    async derivedStatus() {
      return Fulltext.derivedStats(store)
    },

    async cleanDerived() {
      return Fulltext.cleanDerived(store)
    },

    async embeddingSettings() {
      return Embeddings.publicEmbeddingSettings(store.dataDir)
    },

    async saveEmbeddingSettings(body) {
      return Embeddings.saveEmbeddingSettings(store.dataDir, body && typeof body === 'object' ? body : {})
    },

    async testFulltextEmbedding() {
      return Embeddings.testEmbeddingConnection(store)
    },

    /* ── 按篇结构化摘要卡 paper_card（P2） ── */

    /** 生成摘要卡草稿：读派生全文 → 一次模型调用 → 返回归一化 payload（不写工作区，等作者确认）。 */
    async generatePaperCard(id, body) {
      const project = mustWritableProject(id)
      const b = body && typeof body === 'object' ? body : {}
      const target = requireAttachment(id, b.attachmentKey)
      const doc = Fulltext.readFulltext(store, target.att.key)
      if (!doc) throw new HttpError(400, '这篇文献还没有提取全文：请先在「附件全文」里提取全文或 OCR，再生成摘要卡')
      const pages = FtStore.readPages(store.dataDir, target.att.key) || []
      const built = PaperCard.buildPaperCardPrompt({ ref: target.ref, pages })
      if (!built.sourceChars) throw new HttpError(400, '派生全文没有可用的文字，无法生成摘要卡')
      const raw = await streamText(ctx, {
        provider: b.provider, model: b.model,
        system: applyAiPrefs(built.system, project, getAppAiPrefs()),
        prompt: built.prompt,
      })
      const payload = PaperCard.parsePaperCard(raw)
      if (!payload) throw new HttpError(502, '模型没有返回可解析的摘要卡，请重试')
      return {
        draft: {
          attachmentKey: target.att.key,
          refKey: String(target.ref.key || ''),
          refTitle: String(target.ref.title || ''),
          payload,
          model: String(b.model || ''),
          sourceChars: built.sourceChars,
          truncated: !!built.truncated,
        },
      }
    },

    async listPaperCards(id, query) {
      mustProject(id)
      const q = query && typeof query.get === 'function' ? query : null
      const refKey = q ? String(q.get('refKey') || '').trim() : ''
      const doc = AssistantWorkspace.normalizeAssistantWorkspace(store.getAiWorkspace(id))
      const cards = doc.artifacts
        .filter(a => a && a.type === 'paper_card' && (!refKey || String(a.payload && a.payload.refKey || '') === refKey))
        .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
        .map(a => ({ id: a.id, sessionId: a.sessionId, title: a.title, payload: a.payload, version: a.version, updatedAt: a.updatedAt }))
      return { cards }
    },

    /** 保存 / 更新摘要卡（作者编辑确认后）：写为 AI 工作区 artifact（type: paper_card）。 */
    async savePaperCard(id, body) {
      const project = mustWritableProject(id)
      const b = body && typeof body === 'object' ? body : {}
      const payload = PaperCard.normalizePaperCardPayload(b.payload)
      if (!payload) throw new HttpError(400, '摘要卡内容是空的：至少填写一项')
      let target = null
      if (b.attachmentKey) target = requireAttachment(id, b.attachmentKey)
      const refKey = String((target && target.ref.key) || b.refKey || payload.refKey || '').trim()
      const attKey = String((target && target.att.key) || b.attachmentKey || payload.attachmentKey || '').trim()
      const refTitle = String((target && target.ref.title) || b.refTitle || payload.refTitle || '未命名文献').trim()
      const now = new Date().toISOString()
      return store.withProject(id, async () => {
        let doc = AssistantWorkspace.normalizeAssistantWorkspace(store.getAiWorkspace(id))
        try {
          let sid = String(b.sessionId || '').trim()
          if (!sid || !doc.sessions.some(s => s.id === sid)) {
            sid = doc.activeSessionId && doc.sessions.some(s => s.id === doc.activeSessionId) ? doc.activeSessionId : ''
          }
          if (!sid) {
            const created = AssistantWorkspace.createAssistantSession(doc, { title: '文献摘要卡', at: now }, { now })
            doc = created.workspace
            sid = created.session.id
          }
          const fullPayload = {
            ...payload, refKey, attachmentKey: attKey, refTitle,
            confirmedAt: now, model: String(b.model || (b.payload && b.payload.model) || ''),
          }
          const existingId = String(b.artifactId || '').trim()
          if (existingId && doc.artifacts.some(a => a.id === existingId && a.type === 'paper_card')) {
            const up = AssistantWorkspace.updateAssistantArtifact(doc, existingId, { payload: fullPayload, title: `摘要卡 · ${refTitle}`.slice(0, 300), status: 'ready' }, { now })
            store.saveAiWorkspace(id, up.workspace)
            return { workspace: up.workspace, artifact: up.artifact, sessionId: up.artifact.sessionId, created: false }
          }
          const res = AssistantWorkspace.createAssistantArtifact(doc, {
            sessionId: sid, type: 'paper_card', title: `摘要卡 · ${refTitle}`.slice(0, 300),
            status: 'ready', payload: fullPayload,
            base: { refKey, attachmentKey: attKey, title: refTitle },
            createdAt: now, updatedAt: now,
          }, { now })
          store.saveAiWorkspace(id, res.workspace)
          return { workspace: res.workspace, artifact: res.artifact, sessionId: res.artifact.sessionId, created: true }
        } catch (e) {
          if (e instanceof AssistantWorkspace.AssistantWorkspaceError) throw wsError(e.code, e.message, e.status)
          throw e
        }
      })
    },
  }
}