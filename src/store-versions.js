import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'

/** 版本快照索引与内容寻址的章稿 blob（versions/ 与 versionBlobs/）。 */
export function createVersionStore({ fileOf, dirOf, readJson, writeJson, writeJsonText }) {
  const getVersionIndex = id => readJson(fileOf(id, 'versions.json'), [])
  const saveVersionIndex = (id, index) => writeJson(fileOf(id, 'versions.json'), index)

  const versionsDir = id => path.join(dirOf(id), 'versions')
  // 版本正文按内容寻址去重存放在独立目录（不在 versions/ 下，历史版本索引与清单仍一一对应）。
  // 清单里每章只保存 draftRef（sha256），读回时还原为 draft；旧的完整快照（直接含 draft）保持兼容。
  const versionBlobsDir = id => path.join(dirOf(id), 'versionBlobs')
  const stripVersionDrafts = (id, nodes) => {
    if (!Array.isArray(nodes)) return nodes
    const blobs = versionBlobsDir(id)
    fs.mkdirSync(blobs, { recursive: true })
    return nodes.map(n => {
      if (!n || typeof n !== 'object') return n
      const copy = { ...n }
      if (Array.isArray(copy.children)) copy.children = stripVersionDrafts(id, copy.children)
      if (typeof copy.draft === 'string' && copy.draft.length) {
        const hash = createHash('sha256').update(copy.draft, 'utf8').digest('hex')
        const blob = path.join(blobs, hash)
        if (!fs.existsSync(blob)) writeJsonText(blob, copy.draft)
        delete copy.draft
        copy.draftRef = hash
      } else {
        delete copy.draft
      }
      return copy
    })
  }
  const rehydrateVersionDrafts = (id, nodes) => {
    if (!Array.isArray(nodes)) return nodes
    const blobs = versionBlobsDir(id)
    return nodes.map(n => {
      if (!n || typeof n !== 'object') return n
      const copy = { ...n }
      if (Array.isArray(copy.children)) copy.children = rehydrateVersionDrafts(id, copy.children)
      if (typeof copy.draftRef === 'string' && copy.draftRef) {
        let draft = ''
        try { draft = fs.readFileSync(path.join(blobs, copy.draftRef), 'utf8') } catch { draft = '' }
        copy.draft = draft
        delete copy.draftRef
      } else if (typeof copy.draft !== 'string') {
        copy.draft = ''
      }
      return copy
    })
  }
  const saveVersionSnapshot = (id, snapshot) => {
    const out = { ...snapshot }
    if (Array.isArray(out.chapters)) out.chapters = stripVersionDrafts(id, out.chapters)
    writeJson(path.join(versionsDir(id), `${snapshot.id}.json`), out)
  }

  const getVersionSnapshot = (id, vid) => {
    const raw = readJson(path.join(versionsDir(id), `${vid}.json`), null)
    if (!raw || !Array.isArray(raw.chapters)) return raw
    return { ...raw, chapters: rehydrateVersionDrafts(id, raw.chapters) }
  }

  /** 只改快照文件上的展示元信息（名称 / 备注），不重写正文 blob。 */
  const updateVersionSnapshotMeta = (id, vid, patch = {}) => {
    const file = path.join(versionsDir(id), `${vid}.json`)
    if (!fs.existsSync(file)) return false
    const raw = readJson(file, null)
    if (!raw || typeof raw !== 'object') return false
    const next = { ...raw }
    if (patch && Object.prototype.hasOwnProperty.call(patch, 'label')) next.label = patch.label
    if (patch && Object.prototype.hasOwnProperty.call(patch, 'note')) {
      if (patch.note) next.note = patch.note
      else delete next.note
    }
    writeJson(file, next)
    return true
  }

  const deleteVersionSnapshot = (id, vid) => {
    const file = path.join(versionsDir(id), `${vid}.json`)
    if (!fs.existsSync(file)) return false
    fs.rmSync(file)
    return true
  }

  /**
   * 清理没有任何快照引用的正文 blob（自动快照裁剪后调用）。
   * 安全性：只要有一个快照文件读不出来 / 解析失败就整体放弃（skipped: true），绝不在引用不全时删数据。
   */
  const gcVersionBlobs = id => {
    const blobs = versionBlobsDir(id)
    let names = []
    try { names = fs.readdirSync(blobs) } catch { return { removed: 0, skipped: false } }
    if (!names.length) return { removed: 0, skipped: false }
    let snapFiles = []
    try { snapFiles = fs.readdirSync(versionsDir(id)).filter(f => f.endsWith('.json')) } catch { return { removed: 0, skipped: true } }
    const referenced = new Set()
    const collect = nodes => {
      if (!Array.isArray(nodes)) return
      for (const n of nodes) {
        if (!n || typeof n !== 'object') continue
        if (typeof n.draftRef === 'string' && n.draftRef) referenced.add(n.draftRef)
        collect(n.children)
      }
    }
    for (const f of snapFiles) {
      let raw
      try { raw = JSON.parse(fs.readFileSync(path.join(versionsDir(id), f), 'utf8')) } catch { return { removed: 0, skipped: true } }
      collect(raw && raw.chapters)
    }
    let removed = 0
    for (const name of names) {
      if (referenced.has(name)) continue
      try { fs.rmSync(path.join(blobs, name)); removed++ } catch { /* ignore */ }
    }
    return { removed, skipped: false }
  }

  return { getVersionIndex, saveVersionIndex, saveVersionSnapshot, getVersionSnapshot, updateVersionSnapshotMeta, deleteVersionSnapshot, gcVersionBlobs }
}
