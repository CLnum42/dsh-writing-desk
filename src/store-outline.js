import fs from 'node:fs'
import path from 'node:path'
import { createHash, randomBytes } from 'node:crypto'
import { richDocToMarkdown } from './shared/rich-text.js'
import { expandCitationKeys } from './shared/citations-format.js'
import { countWords } from './shared/outline-core.js'
import { recordWritingDelta } from './shared/writing-stats.js'

/** 大纲结构与章节草稿（outline.json + chapters/<id>.md/.json）的读写与回收站记录。 */
export function createOutlineStore({ fileOf, readJson, writeJson, writeJsonText }) {
  const nowIso = () => new Date().toISOString()
  const writingStatsPath = id => fileOf(id, 'writing-stats.json')
  /* ── chapters: 每章草稿一个文件 chapters/<章节ID>.md ── */
  const chaptersDir = id => fileOf(id, 'chapters')
  /** 章节 ID 直接做文件名；万一出现不安全的字符，退回哈希文件名，保证不会写到目录外。 */
  const chapterFile = cid => {
    const s = String(cid ?? '')
    return /^[\w-]+$/.test(s) ? `${s}.md` : `x_${createHash('sha256').update(s).digest('hex').slice(0, 32)}.md`
  }
  const chapterPath = (id, cid) => path.join(chaptersDir(id), chapterFile(cid))
  /** 章节结构化富文本文档 chapters/<章节ID>.json（与 Markdown 派生缓存 .md 并存）。 */
  const chapterDocPath = (id, cid) => path.join(chaptersDir(id), chapterFile(cid).replace(/\.md$/, '.json'))
  const writeChapterDoc = (id, cid, doc) => {
    fs.mkdirSync(chaptersDir(id), { recursive: true })
    writeJsonText(chapterDocPath(id, cid), JSON.stringify(doc))
  }
  const readChapterDoc = (id, cid) => {
    try {
      const raw = readJson(chapterDocPath(id, cid), null)
      return raw && typeof raw === 'object' ? raw : null
    } catch { return null }
  }
  function trashChapterSidecar(id, cid, ext) {
    const src = ext === '.json' ? chapterDocPath(id, cid) : chapterPath(id, cid)
    if (!fs.existsSync(src)) return
    const dir = fileOf(id, '.trash/chapters')
    try {
      fs.mkdirSync(dir, { recursive: true })
      fs.renameSync(src, path.join(dir, `${chapterFile(cid).replace(/\.md$/, '')}-${Date.now()}${ext}`))
    } catch { /* 备份失败不影响主流程 */ }
  }
  const trashChapterDoc = (id, cid) => trashChapterSidecar(id, cid, '.json')
  const writeChapterText = (id, cid, text) => {
    fs.mkdirSync(chaptersDir(id), { recursive: true })
    writeJsonText(chapterPath(id, cid), text)
  }
  const hashDraft = text => {
    const s = String(text ?? '')
    return s ? createHash('sha256').update(s).digest('hex') : ''
  }

  /* ── outline: 结构存 outline.json，每章草稿存 chapters/<章节ID>.md ── */

  function walkNodes(nodes, fn) {
    for (const n of Array.isArray(nodes) ? nodes : []) {
      if (!n || typeof n !== 'object') continue
      fn(n)
      walkNodes(n.children, fn)
    }
  }

  function hasInlineDrafts(nodes) {
    let found = false
    walkNodes(nodes, n => { if (Object.prototype.hasOwnProperty.call(n, 'draft')) found = true })
    return found
  }

  /** 读一章草稿；文件不存在返回 null。 */
  function readChapterText(id, cid) {
    try {
      return fs.readFileSync(chapterPath(id, cid), 'utf8')
    } catch (error) {
      if (error && error.code === 'ENOENT') return null
      throw error
    }
  }

  /** 非「文件不存在」的读取错误向上抛出，避免把瞬时 IO / 权限错误当成空草稿而在后续保存时覆盖正文。 */
  function chapterReadError(cid, error) {
    const err = new Error(`章节草稿文件无法读取（${chapterFile(cid)}）：${error && error.message ? error.message : error}`)
    err.code = 'CHAPTER_READ_FAILED'
    err.cause = error
    return err
  }

  /** 章节被删除或草稿被清空时，把旧草稿文件移进项目内的 .trash/chapters。 */
  function trashChapterFile(id, cid) { trashChapterSidecar(id, cid, '.md') }

  /**
   * 旧格式（草稿内联在 outline.json）第一次被读到时拆成章节文件。
   * 先备份 outline.json.pre-split-<时间戳>；章节文件已存在时以文件为准
   * （同步后没重启的旧实例可能把空草稿写回了 outline.json）。
   */
  function splitLegacyOutline(id, raw) {
    const file = fileOf(id, 'outline.json')
    try { fs.copyFileSync(file, `${file}.pre-split-${Date.now()}-${randomBytes(2).toString('hex')}`) } catch { /* 没有原文件就跳过 */ }
    const convert = nodes => (Array.isArray(nodes) ? nodes : []).map(n => {
      if (!n || typeof n !== 'object') return n
      const inline = typeof n.draft === 'string' ? n.draft : ''
      const { draft, doc, children, ...rest } = n
      if (doc && typeof doc === 'object') { try { writeChapterDoc(id, n.id, doc) } catch { /* ignore */ } }
      let text = null
      try { text = readChapterText(id, n.id) } catch (error) { throw chapterReadError(n.id, error) }
      if (text === null) {
        text = inline
        if (text) writeChapterText(id, n.id, text)
      }
      const hash = hashDraft(text)
      const out = { ...rest, children: convert(children) }
      if (hash) out.draftHash = hash
      out.wordCount = countWords(text)
      return out
    })
    const structure = convert(raw)
    writeJson(file, structure)
    return structure
  }

  /** 把章节文件的内容填回 draft；文件缺失时告警并按空草稿处理（读取异常则抛错，不当作空草稿）。wordCount 是磁盘派生字段，不外泄。 */
  function hydrateOutline(id, structure) {
    const hydrate = nodes => (Array.isArray(nodes) ? nodes : []).map(n => {
      if (!n || typeof n !== 'object') return n
      const { draftHash, wordCount: _wc, children, ...rest } = n
      let text = null
      try {
        text = readChapterText(id, n.id)
      } catch (error) {
        throw chapterReadError(n.id, error)
      }
      if (text === null && draftHash) console.warn(`[writing-desk] 章节草稿文件缺失（${chapterFile(n.id)}），已按空草稿处理`)
      const hasDoc = fs.existsSync(chapterDocPath(id, n.id))
      // 旧数据里可能把合引整串（"A,B"）写进 refKeys；读入时展平为单个键，避免引用检查误报「未分配给本章」
      const refKeys = Array.isArray(rest.refKeys) ? expandCitationKeys(rest.refKeys) : rest.refKeys
      return { ...rest, ...(Array.isArray(rest.refKeys) ? { refKeys } : {}), ...(hasDoc ? { hasDoc: true } : {}), draft: text || '', children: hydrate(children) }
    })
    return hydrate(structure)
  }

  /** 读取磁盘上的大纲结构（水合前）。只在首次读旧格式时拆分内联草稿。 */
  function readStructure(id) {
    let raw = readJson(fileOf(id, 'outline.json'), [])
    if (!Array.isArray(raw)) raw = []
    if (hasInlineDrafts(raw)) raw = splitLegacyOutline(id, raw)
    return raw
  }

  function getOutline(id) {
    return hydrateOutline(id, readStructure(id))
  }

  /**
   * 首页项目列表用的轻量统计：只读 outline.json 的结构与派生的 wordCount，不水合章节文件。
   * 旧数据没有 wordCount 的节点才回退读这一章的草稿文件（下一次结构保存会补齐）。
   */
  function getOutlineStats(id) {
    const structure = readStructure(id)
    let chapterCount = 0
    let writtenCount = 0
    let wordCount = 0
    let targetWords = 0
    const walk = nodes => {
      for (const n of Array.isArray(nodes) ? nodes : []) {
        if (!n || typeof n !== 'object') continue
        chapterCount++
        let w = typeof n.wordCount === 'number' ? n.wordCount : null
        if (w === null) {
          let text = null
          try { text = readChapterText(id, n.id) } catch { text = null }
          w = countWords(text !== null ? text : (typeof n.draft === 'string' ? n.draft : ''))
        }
        if (w > 0) writtenCount++
        wordCount += w
        targetWords += Number(n.targetWords) || 0
        walk(n.children)
      }
    }
    walk(structure)
    return { chapterCount, writtenCount, wordCount, targetWords }
  }

  function findStructureNode(nodes, cid) {
    for (const n of Array.isArray(nodes) ? nodes : []) {
      if (!n || typeof n !== 'object') continue
      if (n.id === cid) return n
      const hit = findStructureNode(n.children, cid)
      if (hit) return hit
    }
    return null
  }

  /** 单章读取（不水合整本书）：结构节点 + 该章磁盘上的草稿文本。 */
  function getChapterState(id, cid) {
    const structure = readStructure(id)
    const node = findStructureNode(structure, cid)
    if (!node) return null
    let draft = ''
    try {
      const text = readChapterText(id, cid)
      draft = text !== null ? text : (typeof node.draft === 'string' ? node.draft : '')
    } catch (error) {
      throw chapterReadError(cid, error)
    }
    return { node, draft }
  }

  /**
   * 只写一章正文（草稿或富文本 doc）：不读取、不哈希其他章节。
   * 单章自动保存的热路径走这里，避免整本书级 I/O；其它低频整树保存仍走 saveOutline。
   */
  function saveChapterContent(id, cid, { draft, doc } = {}) {
    const structure = readStructure(id)
    const node = findStructureNode(structure, cid)
    if (!node) return null
    const hasDoc = !!doc && typeof doc === 'object'
    const text = hasDoc ? richDocToMarkdown(doc) : String(draft ?? '')
    const hash = hashDraft(text)
    const words = countWords(text)
    const prevWords = typeof node.wordCount === 'number' ? node.wordCount : null
    const file = chapterPath(id, cid)
    const hadFile = fs.existsSync(file)
    const prevHash = typeof node.draftHash === 'string' ? node.draftHash : ''
    if (!hasDoc && hash === prevHash && (hash ? hadFile : !hadFile) && node.wordCount === words) return { hash, text }
    if (hasDoc) {
      // 富文本文档是源：写 chapters/<id>.json，同时把派生的 Markdown 写入 .md 兼容缓存
      if (hash) writeChapterDoc(id, cid, doc)
      else trashChapterDoc(id, cid)
    } else {
      // 旧文本接口改了正文而没有带 doc：旧 JSON 作废，下次打开按 Markdown 惰性迁移
      trashChapterDoc(id, cid)
    }
    if (hash) writeChapterText(id, cid, text)
    else if (hadFile) trashChapterFile(id, cid)
    if (hash) node.draftHash = hash
    else delete node.draftHash
    node.wordCount = words
    writeJson(fileOf(id, 'outline.json'), structure)
    // 写作节奏统计：按单章保存的字数增量记到当天 / 当前小时（失败不影响保存）
    if (prevWords !== null && words !== prevWords) {
      try {
        const nextStats = recordWritingDelta(readJson(writingStatsPath(id), null), { delta: words - prevWords })
        writeJson(writingStatsPath(id), nextStats)
      } catch { /* ignore */ }
    }
    return { hash, text }
  }

  /** 只写一章注释（存于 outline.json 节点上，不动章节正文文件）。 */
  function saveChapterComments(id, cid, comments) {
    const structure = readStructure(id)
    const node = findStructureNode(structure, cid)
    if (!node) return false
    if (Array.isArray(comments) && comments.length) node.comments = comments
    else delete node.comments
    writeJson(fileOf(id, 'outline.json'), structure)
    return true
  }

  /** 捕获一棵章节子树的完整内容（正文 + 富文本 doc），用于删除进回收站后可原位置恢复。 */
  function captureChapterSubtree(id, node) {
    if (!node || typeof node !== 'object') return null
    const { children, draftHash: _dh, wordCount: _wc, hasDoc: _hd, ...rest } = node
    let draft = ''
    try {
      const text = readChapterText(id, node.id)
      draft = text !== null ? text : (typeof node.draft === 'string' ? node.draft : '')
    } catch {
      draft = typeof node.draft === 'string' ? node.draft : ''
    }
    const doc = readChapterDoc(id, node.id)
    const copy = { ...rest, draft, children: (Array.isArray(children) ? children : []).map(c => captureChapterSubtree(id, c)).filter(Boolean) }
    if (doc) copy.doc = doc
    return copy
  }

  function countSubtree(node) {
    if (!node || typeof node !== 'object') return { nodes: 0, words: 0 }
    let nodes = 1
    let words = countWords(typeof node.draft === 'string' ? node.draft : '')
    for (const c of (Array.isArray(node.children) ? node.children : [])) {
      const sub = countSubtree(c)
      nodes += sub.nodes
      words += sub.words
    }
    return { nodes, words }
  }

  /** 把被移除的章节子树写成独立回收站记录；恢复时据此插回原父节点与原 index。 */
  function recordDeletedChapters(id, removedRoots) {
    if (!removedRoots.length) return
    const dir = fileOf(id, '.trash/chapters/deleted')
    try { fs.mkdirSync(dir, { recursive: true }) } catch { return }
    for (const item of removedRoots) {
      const node = captureChapterSubtree(id, item.node)
      if (!node || !node.id) continue
      const safeId = String(node.id).replace(/[^\w-]/g, '').slice(0, 40) || 'chapter'
      const backupId = `chapter-${Date.now()}-${randomBytes(2).toString('hex')}-${safeId}.json`
      const totals = countSubtree(node)
      try {
        writeJson(path.join(dir, backupId), {
          schema: 1,
          projectId: id,
          backupId,
          rootId: node.id,
          parentId: item.parentId || null,
          index: item.index,
          deletedAt: nowIso(),
          node,
          nodeCount: totals.nodes,
          wordCount: totals.words,
        })
      } catch { /* 回收站记录失败不阻塞删除主流程，旧章节文件仍保留在 .trash/chapters */ }
    }
  }

  /**
   * 保存大纲：outline.json 只写结构；逐章比对 sha256，只重写内容变了的章节文件。
   * 先写保留章节文件并提交 outline.json；成功后才记录子树回收站并移走被移除 / 被清空的章节文件。
   * outline 写失败时回滚本次已改过的章节文件，避免旧 outline 引用已被移走的文件。
   * 返回传入的大纲（调用方不变）。
   */
  function saveOutline(id, outline) {
    const next = Array.isArray(outline) ? outline : []
    const prev = readJson(fileOf(id, 'outline.json'), [])
    const nextIds = new Set()
    walkNodes(next, n => { if (typeof n.id === 'string') nextIds.add(n.id) })
    // 只记录「父节点仍保留、自身被移除」的子树根，避免父与子被重复记录
    const removedRoots = []
    const collectRemoved = (nodes, parentId) => {
      ;(Array.isArray(nodes) ? nodes : []).forEach((n, index) => {
        if (!n || typeof n.id !== 'string') return
        if (!nextIds.has(n.id)) {
          removedRoots.push({ node: n, parentId: parentId || null, index })
          return
        }
        collectRemoved(n.children, n.id)
      })
    }
    collectRemoved(prev, null)
    const prevHash = new Map()
    walkNodes(prev, n => {
      if (typeof n.id !== 'string') return
      prevHash.set(n.id, typeof n.draftHash === 'string' ? n.draftHash : hashDraft(n.draft))
    })
    const keep = new Set()
    const writeDocs = []
    const writeTexts = []
    const trashDocs = new Set()
    const trashFiles = new Set()
    const mutated = new Set()
    const convert = nodes => (Array.isArray(nodes) ? nodes : []).map(n => {
      if (!n || typeof n !== 'object') return n
      const hasDoc = !!n.doc && typeof n.doc === 'object'
      const text = hasDoc ? richDocToMarkdown(n.doc) : (typeof n.draft === 'string' ? n.draft : '')
      const hash = hashDraft(text)
      const file = chapterPath(id, n.id)
      const hadFile = fs.existsSync(file)
      const prev = prevHash.get(n.id)
      const cid = n.id
      if (hasDoc) {
        // 富文本文档是源：写 chapters/<id>.json，同时把派生的 Markdown 写入 .md 兼容缓存
        if (hash) { writeDocs.push({ cid, doc: n.doc }); mutated.add(cid) }
        else { trashDocs.add(cid); mutated.add(cid) }
      } else if (prev !== undefined && hash !== prev) {
        // 旧文本接口 / 恢复旧版本改了正文而没有带 doc：旧 JSON 作废，下次打开按 Markdown 惰性迁移
        trashDocs.add(cid); mutated.add(cid)
      }
      if (hash && (hash !== prev || !hadFile)) { writeTexts.push({ cid, text }); mutated.add(cid) }
      else if (!hash && hadFile) { trashFiles.add(cid); mutated.add(cid) }
      if (typeof n.id === 'string') keep.add(n.id)
      const { draft, doc, hasDoc: _h, ...rest } = n
      const node = { ...rest, children: convert(n.children) }
      if (hash) node.draftHash = hash
      node.wordCount = countWords(text)
      return node
    })
    const structure = convert(next)
    const readTextIfExists = file => {
      try { return fs.readFileSync(file, 'utf8') } catch (error) { if (error && error.code === 'ENOENT') return null; throw error }
    }
    const snapshots = new Map()
    for (const cid of mutated) {
      snapshots.set(cid, { md: readTextIfExists(chapterPath(id, cid)), json: readTextIfExists(chapterDocPath(id, cid)) })
    }
    try {
      for (const w of writeDocs) writeChapterDoc(id, w.cid, w.doc)
      for (const w of writeTexts) writeChapterText(id, w.cid, w.text)
      writeJson(fileOf(id, 'outline.json'), structure)
    } catch (error) {
      // 回滚本次已改过的章节文件，保持失败前的旧大纲与旧章节内容一致
      for (const [cid, snap] of snapshots) {
        try {
          const md = chapterPath(id, cid)
          const json = chapterDocPath(id, cid)
          if (snap.md === null) fs.rmSync(md, { force: true })
          else { fs.mkdirSync(chaptersDir(id), { recursive: true }); writeJsonText(md, snap.md) }
          if (snap.json === null) fs.rmSync(json, { force: true })
          else { fs.mkdirSync(chaptersDir(id), { recursive: true }); writeJsonText(json, snap.json) }
        } catch { /* 回滚单文件失败不覆盖原始错误 */ }
      }
      throw error
    }
    // outline.json 已成功提交：此时再记录回收站并移走被删 / 被清空的章节文件
    recordDeletedChapters(id, removedRoots)
    for (const cid of prevHash.keys()) if (!keep.has(cid)) { trashChapterFile(id, cid); trashChapterDoc(id, cid) }
    for (const cid of trashDocs) trashChapterDoc(id, cid)
    for (const cid of trashFiles) trashChapterFile(id, cid)
    return next
  }

  return {
    getOutline, getOutlineStats, readStructure, getChapterState, saveChapterContent,
    saveChapterComments, saveOutline, readChapterDoc, writeChapterDoc, trashChapterDoc,
  }
}
