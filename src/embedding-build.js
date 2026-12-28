/**
 * 项目级向量库的手动建库 / 更新 / 状态（与对话完全解耦）。
 *
 * 索引范围 = 项目内全部研究笔记（与助手「来源」同口径：非批注、正文非空，含文献全文 Markdown 笔记），
 * 不索引正文、批注、题录。单条笔记全文索引，仅设 30 万字防御上限；每 ~500 字一块。
 * 更新只重算内容哈希有变化的笔记、移除已删笔记，全部成功后才原子覆盖单个项目文件；
 * 中途失败或取消不写盘，旧向量库保持原样。
 */
import {
  loadProjectIndex, saveProjectIndex, embeddingIndexBytes, chunkSourceText, hashEmbeddingText,
  embedTexts, EMBEDDING_MAX_NOTE_CHARS, EMBEDDING_DEFAULT_MODEL,
} from './embedding.js'
import { noteSourceText, noteSourceTitle, isSourceNote } from './source-notes.js'
import { derivedLockPath, readDerivedGeneration, derivedGenerationChanged, markDerivedGeneration } from './derived-cache.js'
import { withFileLock } from './file-lock.js'

const BUILD_BATCH_SIZE = 16

function buildCorpus(notes) {
  const list = []
  for (const note of Array.isArray(notes) ? notes : []) {
    if (!isSourceNote(note)) continue
    const full = noteSourceText(note)
    const text = full.slice(0, EMBEDDING_MAX_NOTE_CHARS)
    if (!text) continue
    const chunks = chunkSourceText(text)
    if (!chunks.length) continue
    list.push({
      id: String(note.id),
      title: noteSourceTitle(note, text),
      hash: hashEmbeddingText(text),
      chars: text.length,
      chunks,
    })
  }
  return list
}

function hasEntry(obj, key) {
  return !!obj && Object.prototype.hasOwnProperty.call(obj, key)
}

function statsOfIndex(idx) {
  let chunks = 0
  let chars = 0
  for (const entry of Object.values(idx.sources || {})) {
    for (const ch of entry.chunks || []) {
      chunks += 1
      chars += Math.max(0, ch.end - ch.start)
    }
  }
  return { chunks, chars }
}

/**
 * 项目向量库状态：
 * state = empty（未建立）| model_mismatch（模型已变，需重建）| stale（有增改删，可更新）| ready（最新）
 * usable = 对话期能否用语义补充召回（有向量、模型匹配；stale 时仍可用未变动来源，变动来源自动跳过）
 */
export function embeddingStatusForProject({ dataDir, pid, notes, model } = {}) {
  const currentModel = String(model || '').trim() || EMBEDDING_DEFAULT_MODEL
  const corpus = buildCorpus(notes)
  const idx = loadProjectIndex(dataDir, pid)
  const totalNotes = corpus.length
  const base = {
    totalNotes,
    currentModel,
    model: '',
    hasIndex: false,
    usable: false,
    state: 'empty',
    indexedNotes: 0,
    indexedChunks: 0,
    indexedChars: 0,
    changedNotes: 0,
    removedNotes: 0,
    pendingNotes: totalNotes,
    dim: 0,
    updatedAt: '',
    bytes: 0,
  }
  if (!idx) return base
  const ids = new Set(corpus.map(x => x.id))
  const indexedIds = Object.keys(idx.sources)
  let changed = 0
  for (const item of corpus) {
    const entry = hasEntry(idx.sources, item.id) ? idx.sources[item.id] : null
    if (!entry || entry.hash !== item.hash) changed += 1
  }
  let removed = 0
  for (const id of indexedIds) if (!ids.has(id)) removed += 1
  const stats = statsOfIndex(idx)
  const pending = changed + removed
  const modelMismatch = idx.model !== currentModel
  const state = modelMismatch ? 'model_mismatch' : (pending > 0 ? 'stale' : 'ready')
  const usable = !modelMismatch && idx.dim > 0 && indexedIds.length > 0
  return {
    ...base,
    hasIndex: true,
    state,
    usable,
    model: idx.model,
    indexedNotes: indexedIds.length,
    indexedChunks: stats.chunks,
    indexedChars: stats.chars,
    changedNotes: changed,
    removedNotes: removed,
    pendingNotes: pending,
    dim: idx.dim,
    updatedAt: idx.updatedAt,
    bytes: embeddingIndexBytes(dataDir, pid),
  }
}

function buildError(e) {
  return e && e.message ? e.message : String(e || '未知错误')
}

/**
 * 建立 / 更新项目向量库。通过 onProgress 上报 start / progress 事件（供 SSE 转发）；
 * isAborted() 返回 true 时立即停止且不写盘。返回 { ok, unchanged?, cancelled?, error?, ...统计 }。
 */
export async function buildProjectEmbedding({ dataDir, pid, notes, endpoint, model, fetchImpl, onProgress, isAborted } = {}) {
  const currentModel = String(model || '').trim() || EMBEDDING_DEFAULT_MODEL
  const report = ev => { try { if (typeof onProgress === 'function') onProgress(ev) } catch { /* 进度上报失败不影响建库 */ } }
  const aborted = () => typeof isAborted === 'function' && isAborted() === true
  // 建库开始时的删除代次：构建期间若用户删除向量库 / 清空 derived / 另一构建已写入，就不再落盘复活或覆盖。
  const startGen = readDerivedGeneration(dataDir, pid)
  const corpus = buildCorpus(notes)
  const oldIdx = loadProjectIndex(dataDir, pid)
  const reusable = !!(oldIdx && oldIdx.model === currentModel && oldIdx.dim > 0)
  const sources = {}
  let dim = reusable ? oldIdx.dim : 0
  let reusedNotes = 0
  let reusedChunks = 0
  const toEmbed = []
  for (const item of corpus) {
    const old = reusable && hasEntry(oldIdx.sources, item.id) ? oldIdx.sources[item.id] : null
    const canReuse = !!(old && old.hash === item.hash && old.chunks.length === item.chunks.length && old.chunks.length > 0
      && old.chunks.every(ch => ch.vec.length === dim))
    if (canReuse) {
      sources[item.id] = { hash: item.hash, chunks: old.chunks }
      reusedNotes += 1
      reusedChunks += old.chunks.length
    } else {
      toEmbed.push(item)
    }
  }
  const currentIds = new Set(corpus.map(x => x.id))
  const removedNotes = oldIdx ? Object.keys(oldIdx.sources).filter(id => !currentIds.has(id)).length : 0
  const totalNotes = corpus.length
  const toEmbedChunks = toEmbed.reduce((n, x) => n + x.chunks.length, 0)
  const totalChunks = reusedChunks + toEmbedChunks
  const dirty = toEmbed.length > 0 || removedNotes > 0 || !reusable
  report({
    type: 'start', totalNotes, totalChunks, reusedNotes, reusedChunks,
    toEmbedNotes: toEmbed.length, toEmbedChunks, removedNotes, model: currentModel,
  })
  if (!dirty) {
    return {
      ok: true, unchanged: true, model: currentModel, dim,
      updatedAt: oldIdx.updatedAt || '', notes: totalNotes, chunks: totalChunks,
      bytes: embeddingIndexBytes(dataDir, pid),
    }
  }
  let doneNotes = reusedNotes
  let doneChunks = reusedChunks
  for (const item of toEmbed) {
    if (aborted()) return { ok: false, cancelled: true }
    const vecChunks = []
    for (let offset = 0; offset < item.chunks.length; offset += BUILD_BATCH_SIZE) {
      if (aborted()) return { ok: false, cancelled: true }
      const batch = item.chunks.slice(offset, offset + BUILD_BATCH_SIZE)
      let result
      try {
        result = await embedTexts({ endpoint, model: currentModel, input: batch.map(ch => ch.text), fetchImpl })
      } catch (e) {
        return { ok: false, error: buildError(e) }
      }
      if (!dim) dim = result.dim
      if (result.dim !== dim) return { ok: false, error: '向量维度与向量库不一致，请确认本地向量服务模型没有变化' }
      for (let i = 0; i < batch.length; i++) vecChunks.push({ start: batch[i].start, end: batch[i].end, vec: result.vectors[i] })
      doneChunks += batch.length
      report({ type: 'progress', doneNotes, totalNotes, doneChunks, totalChunks, noteId: item.id, noteTitle: item.title })
    }
    if (aborted()) return { ok: false, cancelled: true }
    sources[item.id] = { hash: item.hash, chunks: vecChunks }
    doneNotes += 1
    report({ type: 'progress', doneNotes, totalNotes, doneChunks, totalChunks, noteId: item.id, noteTitle: item.title })
  }
  if (aborted()) return { ok: false, cancelled: true }
  const updatedAt = new Date().toISOString()
  let saved
  try {
    saved = await withFileLock(derivedLockPath(dataDir), () => {
      if (aborted()) return { cancelled: true }
      if (derivedGenerationChanged(dataDir, pid, startGen)) return { cancelled: true, reason: 'stale' }
      // 先推进代次再写盘：并发启动的旧构建随后进入锁时会看到代次变化而放弃。
      markDerivedGeneration(dataDir, pid)
      return { bytes: saveProjectIndex(dataDir, pid, { model: currentModel, dim, updatedAt, sources }) }
    })
  } catch (e) {
    return { ok: false, error: `写入向量库失败：${buildError(e)}` }
  }
  if (saved.cancelled) return { ok: false, cancelled: true, reason: saved.reason || 'aborted' }
  const bytes = saved.bytes
  return {
    ok: true, unchanged: false, model: currentModel, dim, updatedAt, notes: totalNotes,
    chunks: totalChunks, bytes, embeddedNotes: toEmbed.length, reusedNotes, removedNotes,
  }
}
