/** 数据可靠性专项回归（BE-1 ~ BE-10）：跨实例写锁、导入陈旧校验、上传失败一致性、Zotero 并发/冲突/同步、AI 写回幂等、大纲部分失败、向量库代次。 */
import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import { createStore } from '../src/store.js'
import { withFileLock } from '../src/file-lock.js'
import { dispatch } from '../src/router.js'
import { createBackupService } from '../src/backup.js'
import { createFileIngestService } from '../src/file-ingest.js'
import { applyExportImport } from '../src/export-import.js'
import { publishNoteToZotero } from '../src/zotero-publish.js'
import { resolveZoteroConflict } from '../src/zotero-note-sync.js'
import { noteBaseHash } from '../src/zotero-notes.js'
import { syncRefs } from '../src/zotero-refs.js'
import { buildProjectEmbedding } from '../src/embedding-build.js'
import { deleteProjectEmbedding, loadProjectIndex } from '../src/embedding.js'
import { applyWritingAi } from '../src/writing-ai-apply.js'
import { createHistoryService } from '../src/history.js'
import { makeChapter } from '../src/outline.js'
import { runtimeDirFor } from '../src/data-location-fs.js'

process.env.WRITING_DESK_ZOTERO_LOCAL_URL = 'http://127.0.0.1:1'
let passed = 0
function check(name, cond, extra) {
  if (!cond) throw new Error('FAIL: ' + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''))
  passed++
  console.log('ok:', name)
}
const sleep = ms => new Promise(r => setTimeout(r, ms))
async function waitFor(cond, timeoutMs = 3000) {
  const start = Date.now()
  while (!cond()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor timeout')
    await sleep(10)
  }
}
const root = '/tmp/wd-data-reliability-test'
fs.rmSync(root, { recursive: true, force: true })
fs.mkdirSync(root, { recursive: true })
process.env.WRITING_DESK_RUNTIME_DIR = path.join(root, 'runtime')

function freshDir(name) {
  const dir = path.join(root, name)
  fs.rmSync(dir, { recursive: true, force: true })
  fs.rmSync(runtimeDirFor(dir), { recursive: true, force: true })
  return dir
}
function newStore(dir) { return createStore(dir) }
function addProject(store, pid, name) {
  const now = new Date().toISOString()
  store.createProject({ id: pid, name: name || pid, createdAt: now, updatedAt: now, outlineRevision: 0 })
}
function mustWritable(store) {
  return id => {
    const p = store.getProject(id)
    if (!p) { const e = new Error('项目不存在或已归档'); e.status = 404; throw e }
    return p
  }
}

/* ── BE-1 跨实例写锁 / 命名锁 / 关闭 ── */
{
  const dir = freshDir('be1')
  const s1 = newStore(dir)
  const s2 = newStore(dir)
  addProject(s1, 'p1')
  const lockPath = path.join(runtimeDirFor(dir), 'write.lock')
  let firstDone = false
  const first = withFileLock(lockPath, async () => { await sleep(80); firstDone = true })
  await waitFor(() => { try { return !!JSON.parse(fs.readFileSync(lockPath, 'utf8')).token } catch { return false } })
  const started = Date.now()
  const second = s2.withProject('p1', () => { s2.touchProject('p1'); return true })
  const secondResult = await second
  check('BE-1 跨实例写在文件锁后完成，不丢失也不提前', secondResult === true && firstDone && Date.now() - started >= 50, { started, elapsed: Date.now() - started })
  await first

  // 死进程遗留的锁会被清理，不永久卡死
  fs.writeFileSync(lockPath, JSON.stringify({ pid: 999999, at: Date.now() - 1000, token: 'dead' }))
  const recovered = await withFileLock(lockPath, () => 'ok', { timeoutMs: 500 })
  check('BE-1 死进程遗留锁自动清理', recovered === 'ok' && !fs.existsSync(lockPath))

  // 活进程持锁即使超过 staleMs 也不抢（长操作靠心跳续期）：抢活锁会让两个实例同时写同一份 JSON
  fs.writeFileSync(lockPath, JSON.stringify({ pid: process.pid, at: Date.now() - 61000, token: 'live-holder' }))
  const staleMtime = new Date(Date.now() - 61000)
  fs.utimesSync(lockPath, staleMtime, staleMtime)
  let stolenByStale = false
  let busyErr = null
  try {
    await withFileLock(lockPath, () => { stolenByStale = true }, { timeoutMs: 300, staleMs: 1000, pollMs: 10 })
  } catch (e) { busyErr = e }
  const liveLockKept = (() => { try { return JSON.parse(fs.readFileSync(lockPath, 'utf8')).token === 'live-holder' } catch { return false } })()
  check('BE-1 活进程持锁超过 staleMs 不被抢走，等待方报 WRITE_BUSY', stolenByStale === false && liveLockKept && busyErr && busyErr.code === 'WRITE_BUSY', { stolenByStale, liveLockKept, busy: busyErr && busyErr.code })
  fs.rmSync(lockPath, { force: true })

  // 心跳续期：持锁时间超过 staleMs 时第二个请求仍必须等，不会被当遗留锁清掉
  let releaseLongHold
  const longHold = withFileLock(lockPath, () => new Promise(r => { releaseLongHold = r }), { timeoutMs: 3000, staleMs: 1000, pollMs: 10 })
  await waitFor(() => typeof releaseLongHold === 'function')
  await sleep(1200)
  let ranDuringLongHold = false
  const duringOutcome = await withFileLock(lockPath, () => { ranDuringLongHold = true }, { timeoutMs: 500, staleMs: 1000, pollMs: 10 })
    .then(() => 'ran').catch(e => e.code)
  check('BE-1 长任务心跳续期：期间第二个请求等不到锁（WRITE_BUSY），不并行写入', duringOutcome === 'WRITE_BUSY' && ranDuringLongHold === false, { duringOutcome, ranDuringLongHold })
  releaseLongHold()
  await longHold
  const afterLongHold = await withFileLock(lockPath, () => 'ok', { timeoutMs: 500, staleMs: 1000 })
  check('BE-1 长任务释放后锁可正常获取', afterLongHold === 'ok' && !fs.existsSync(lockPath))

  // 释放时 unlink 失败（本机删除保护拦截）：标记 released 并告警，后续请求可快速接管，不会永久超时
  {
    const origUnlinkSync = fs.unlinkSync
    const origWarn = console.warn
    const warns = []
    let blocked = 0
    fs.unlinkSync = function (p, ...args) {
      if (String(p) === lockPath) { blocked++; const e = new Error('delete blocked'); e.code = 'SAFE_DELETE_BLOCKED'; throw e }
      return origUnlinkSync.call(fs, p, ...args)
    }
    console.warn = (...args) => { warns.push(args.map(String).join(' ')) }
    try {
      const firstReleased = await withFileLock(lockPath, () => 'first', { timeoutMs: 500, pollMs: 10 })
      const marked = (() => { try { return JSON.parse(fs.readFileSync(lockPath, 'utf8')) } catch { return null } })()
      check('BE-1 释放时删除锁文件失败会标记 released 并告警而非静默吞掉',
        firstReleased === 'first' && blocked > 0 && marked && marked.released === true && warns.some(w => w.includes('已标记为已释放')),
        { blocked, marked, warns })
      const start2 = Date.now()
      const second = await withFileLock(lockPath, () => 'second', { timeoutMs: 500, pollMs: 10 })
      check('BE-1 released 锁可被后续请求快速接管（不永久 WRITE_BUSY）', second === 'second' && Date.now() - start2 < 400, { second, ms: Date.now() - start2 })
    } finally {
      console.warn = origWarn
      fs.unlinkSync = origUnlinkSync
      fs.rmSync(lockPath, { force: true })
    }
  }

  // 命名锁不占用全局项目写队列
  let releaseNamed
  const named = s1.withNamedLock('zotero-publish:p1:n1', () => new Promise(r => { releaseNamed = r }), { timeoutMs: 2000 })
  await waitFor(() => typeof releaseNamed === 'function')
  const queuedDuringNamed = await s1.withProject('p1', () => 'project-ok')
  check('BE-1 命名锁等待期间项目写仍可进行', queuedDuringNamed === 'project-ok')
  releaseNamed()
  await named

  // 关闭后拒绝新的写入
  s1.close()
  let closedErr = null
  try { await s1.withProject('p1', () => {}) } catch (e) { closedErr = e }
  check('BE-1 关闭后新写入返回 STORE_DISPOSED', closedErr && closedErr.code === 'STORE_DISPOSED' && closedErr.status === 503, closedErr && closedErr.code)
}

/* ── 读路径迁移补字段：落盘入写队列，读旧快照不会覆盖并发保存 ── */
{
  const dir = freshDir('migrate-fields')
  const store = newStore(dir)
  addProject(store, 'p1', '旧项目')
  const file = path.join(dir, 'projects', store.projectFolder('p1'), 'project.json')
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
  delete raw.language
  delete raw.important
  delete raw.archivedAt
  fs.writeFileSync(file, JSON.stringify(raw))
  const readBack = store.getProject('p1')
  const afterRead = JSON.parse(fs.readFileSync(file, 'utf8'))
  check('读旧项目在内存里补齐字段（language 默认中文）', readBack.language === 'zh' && readBack.important === false && readBack.archivedAt === null, readBack && readBack.language)
  check('读路径不直接落盘：补字段的写入排在写队列里', afterRead.language === undefined, afterRead && afterRead.language)
  // 排队期间另有保存：迁移写入在锁内重读最新内容，两者都保留
  store.saveProject({ ...readBack, name: '并发改名' })
  await store.withProject('p1', () => {})
  const finalMeta = JSON.parse(fs.readFileSync(file, 'utf8'))
  check('迁移补字段不覆盖并发保存的修改（name / language / schemaVersion 同时在）', finalMeta.name === '并发改名' && finalMeta.language === 'zh' && typeof finalMeta.schemaVersion === 'number', finalMeta)
  // 没有并发保存时，排队中的补字段写入会真正落盘，且只写一次
  addProject(store, 'p2', '旧项目二')
  const file2 = path.join(dir, 'projects', store.projectFolder('p2'), 'project.json')
  const raw2 = JSON.parse(fs.readFileSync(file2, 'utf8'))
  delete raw2.language
  fs.writeFileSync(file2, JSON.stringify(raw2))
  store.getProject('p2')
  await store.withProject('p2', () => {})
  check('迁移补字段最终落盘（language 写入 project.json）', JSON.parse(fs.readFileSync(file2, 'utf8')).language === 'zh')
}

/* ── 列项目复用扫描结果：目录未变不重复解析 project.json ── */
{
  const dir = freshDir('scan-cache')
  const store = newStore(dir)
  for (let i = 0; i < 20; i++) addProject(store, 'pc' + i, '项目' + i)
  store.listProjectIds()
  const realRead = fs.readFileSync
  let jsonReads = 0
  fs.readFileSync = function (file, ...rest) {
    if (typeof file === 'string' && file.includes(path.join(dir, 'projects'))) jsonReads++
    return realRead.call(fs, file, ...rest)
  }
  try { store.listProjectIds(); store.listProjectIds() } finally { fs.readFileSync = realRead }
  check('列项目在目录条目未变时不再解析 project.json', jsonReads === 0, jsonReads)
  const extra = path.join(dir, 'projects', '外部恢复的一本')
  fs.mkdirSync(extra, { recursive: true })
  fs.writeFileSync(path.join(extra, 'project.json'), JSON.stringify({ id: 'p_ext', name: '外部恢复的一本', updatedAt: new Date().toISOString() }))
  const idsAfter = store.listProjectIds()
  check('目录条目变化后自动重扫，外部新增项目可见', idsAfter.includes('p_ext') && idsAfter.length === 21, idsAfter.length)
}

/* ── BE-2 导入分析在锁外，应用前复核依据 ── */
{
  const dir = freshDir('be2')
  const store = newStore(dir)
  addProject(store, 'p1', '导入测试')
  const c1 = makeChapter({ id: 'c1', title: '第一章', plan: '', draft: '原句[[cite:REF1]]结束。', children: [] })
  store.saveOutline('p1', [c1])
  store.saveChapterContent('p1', 'c1', { draft: '原句[[cite:REF1]]结束。' })
  store.saveRefs('p1', [{ key: 'REF1', title: '文献一', authors: [], year: '2020' }])
  let mutatedInAnalysis = false
  const zotero = {
    async getCitation(ref) {
      if (!mutatedInAnalysis) {
        mutatedInAnalysis = true
        // 分析期间并行编辑大纲：若应用仍持有写锁，这里会死锁
        await store.withProject('p1', () => {
          const o = store.getOutline('p1')
          o[0].draft = '分析期间的新修改。'
          store.saveOutline('p1', o)
          store.saveChapterContent('p1', 'c1', { draft: '分析期间的新修改。' })
          store.touchProject('p1')
        })
      }
      return { content: '(Test, 2020)', style: 'apa' }
    },
  }
  const shared = { store, git: null, zotero, mustProject: id => store.getProject(id), mustWritableProject: mustWritable(store) }
  const md = '# 第一章\n\n导入改后内容。\n'
  const body = { filename: 'x.md', format: 'md', dataBase64: Buffer.from(md).toString('base64') }
  let staleErr = null
  try {
    await Promise.race([
      applyExportImport('p1', body, shared),
      sleep(2000).then(() => { throw new Error('applyExportImport 超时（分析期间仍持有写锁？）') }),
    ])
  } catch (e) { staleErr = e }
  const cur = store.getOutline('p1')
  check('BE-2 分析期间可并行写入，应用前发现变化返回 IMPORT_STALE 且不覆盖',
    mutatedInAnalysis && staleErr && staleErr.code === 'IMPORT_STALE' && staleErr.status === 409 && cur[0].draft === '分析期间的新修改。',
    { code: staleErr && staleErr.code, msg: staleErr && staleErr.message, draft: cur[0].draft })
}

/* ── BE-3 上传暂存后恢复，资料记录与 blob 始终一致 ── */
{
  const dir = freshDir('be3')
  const store = newStore(dir)
  addProject(store, 'p1', '上传测试')
  const c1 = makeChapter({ id: 'c1', title: '第一章', plan: '', draft: '正文', children: [] })
  store.saveOutline('p1', [c1])
  const backup = createBackupService(store)
  const pkg = await backup.createPackage(store.getProject('p1'), { kind: 'manual', includeFiles: true, destDir: path.join(dir, 'backups', 'exports') })
  let releaseExtract
  const gate = new Promise(r => { releaseExtract = r })
  const ingest = createFileIngestService({
    store, mustWritableProject: mustWritable(store),
    extractPdfText: async () => { await gate; return 'PDF 文本' },
  })
  const pdfBytes = Buffer.from('%PDF-1.4\nfake pdf bytes\n%%EOF')
  const uploadP = ingest.uploadFile('p1', { name: '资料.pdf', dataBase64: pdfBytes.toString('base64') })
  await sleep(40)
  await backup.restorePackage({ file: pkg.file, mode: 'overwrite', confirmName: '上传测试' })
  releaseExtract()
  const uploaded = await uploadP
  const files = store.getFiles('p1')
  const rec = files.find(f => uploaded && uploaded.file && f.id === uploaded.file.id)
  const blobOk = !!(rec && store.fileBlobExists('p1', rec.storedName || rec.id))
  check('BE-3 恢复期间的上传在锁内提交到恢复后的项目，blob 存在', !!rec && blobOk, { files: files.length, blobOk })
  const uploadsDir = path.join(runtimeDirFor(dir), 'uploads')
  const stages = fs.existsSync(uploadsDir) ? fs.readdirSync(uploadsDir) : []
  check('BE-3 上传完成后清理暂存文件', stages.length === 0, stages)
}

/* ── BE-4 并发布到 Zotero 只 create 一次 ── */
{
  const dir = freshDir('be4')
  const store = newStore(dir)
  addProject(store, 'p1', '发布测试')
  const p = store.getProject('p1')
  p.zotero = { libraryID: 1, collectionKey: 'COL', includeSubcollections: false }
  store.saveProject(p)
  const now = new Date().toISOString()
  store.saveNotes('p1', [{
    id: 'n1', title: '条目一 · p.1 · 笔记', content: '要发布的笔记内容', kind: 'zotero-note', tags: ['甲'],
    source: { kind: 'zotero-note', itemKey: 'IT1', annotationId: 'A1', annotationType: 'note', page: 1 },
    createdAt: now, updatedAt: now,
  }])
  const writes = []
  const zotero = {
    async writeNote(req) { await sleep(60); writes.push(req); return { key: 'NEWKEY1' } },
  }
  const [r1, r2] = await Promise.all([
    publishNoteToZotero(store, zotero, store.getProject('p1'), 'n1'),
    publishNoteToZotero(store, zotero, store.getProject('p1'), 'n1'),
  ])
  const changedCount = [r1, r2].filter(r => r.changed).length
  const sameResult = [r1, r2].find(r => r.same === true)
  check('BE-4 并发发布只向 Zotero 写入一次，另一个请求返回 same',
    writes.length === 1 && changedCount === 1 && !!sameResult && sameResult.changed === false && sameResult.mode === 'same',
    { writes: writes.length, r1: r1 && r1.mode, r2: r2 && r2.mode })
}

/* ── BE-5 并发冲突处置不重复创建副本 ── */
{
  const dir = freshDir('be5')
  const store = newStore(dir)
  addProject(store, 'p1', '冲突测试')
  const p = store.getProject('p1')
  p.zotero = { libraryID: 1, collectionKey: 'COL', includeSubcollections: false }
  store.saveProject(p)
  store.saveRefs('p1', [{ key: 'IT1', title: '条目一' }])
  const t0 = new Date().toISOString()
  store.saveNotes('p1', [{
    id: 'n_fork', title: '条目一 · p.3 · 笔记', content: '我的版本', kind: 'zotero-note', tags: ['甲'], sourceTags: ['甲'],
    sourceBase: { hash: noteBaseHash('条目一 · p.3 · 笔记', '旧原文'), syncedAt: t0 },
    source: { kind: 'zotero-note', itemKey: 'IT1', attachmentKey: '', annotationId: 'A4', annotationType: 'note', page: 3 },
    createdAt: t0, updatedAt: t0,
  }])
  const zotero = {
    async getAnnotations() {
      await sleep(60)
      return [{ id: 'A4', type: 'note', content: '<p>Zotero 新版</p>', page: 3, tags: ['甲'] }]
    },
  }
  const [a, b] = await Promise.all([
    resolveZoteroConflict(store, zotero, store.getProject('p1'), 'n_fork', 'fork-both'),
    resolveZoteroConflict(store, zotero, store.getProject('p1'), 'n_fork', 'fork-both'),
  ])
  const notes = store.getNotes('p1')
  const changedCount = [a, b].filter(r => r.changed).length
  const handled = [a, b].find(r => r.changed === false)
  check('BE-5 并发 fork-both 只新增一条副本，另一个返回 already-handled',
    notes.length === 2 && changedCount === 1 && handled && handled.reason === 'already-handled',
    { count: notes.length, a: a && a.reason, b: b && b.reason })
}

/* ── BE-6 并发文献同步不覆盖新 refs / 集合变化报 409 ── */
{
  const dir = freshDir('be6')
  const store = newStore(dir)
  addProject(store, 'p1', '同步测试')
  const p = store.getProject('p1')
  p.zotero = { libraryID: 1, collectionKey: 'COL', includeSubcollections: false }
  store.saveProject(p)
  const refA = { key: 'A', title: '文献 A', itemType: 'book', fieldsHash: 'ha', status: 'active' }
  const refB = { key: 'B', title: '文献 B', itemType: 'book', fieldsHash: 'hb', status: 'active' }
  let call = 0
  let releaseSlow
  const slowGate = new Promise(r => { releaseSlow = r })
  const zotero = {
    async getCollections() { return [{ key: 'COL', name: '集合', children: [] }] },
    async getCollectionItems() {
      call++
      if (call === 1) { await slowGate; return [refA] }
      return [refA, refB]
    },
    async getItemDetails() { return null },
  }
  const first = syncRefs(store, zotero, store.getProject('p1'))
  await waitFor(() => call === 1)
  const second = await syncRefs(store, zotero, store.getProject('p1'))
  releaseSlow()
  const r1 = await first
  const finalRefs = store.getRefs('p1')
  const hasB = finalRefs.some(r => r.key === 'B')
  check('BE-6 落后同步基于最新 refs 合并，不丢失另一同步写入的新文献',
    hasB && second.refs.some(r => r.key === 'B') && r1.refs.some(r => r.key === 'B'),
    { final: finalRefs.map(r => r.key), first: r1.refs.map(r => r.key) })

  // 集合在远程调用期间被用户改掉 → 409 ZOTERO_SELECTION_CHANGED，不写回旧选择
  const dir2 = freshDir('be6b')
  const s2 = newStore(dir2)
  addProject(s2, 'p1', '选择变更测试')
  const p2 = s2.getProject('p1')
  p2.zotero = { libraryID: 1, collectionKey: 'COL', includeSubcollections: false }
  s2.saveProject(p2)
  let releaseSel
  const selGate = new Promise(r => { releaseSel = r })
  const z2 = {
    async getCollections() { return [{ key: 'COL', name: '集合', children: [] }] },
    async getCollectionItems() { await selGate; return [refA] },
  }
  const syncing = syncRefs(s2, z2, s2.getProject('p1'))
  await sleep(50)
  await s2.withProject('p1', () => {
    const cur = s2.getProject('p1')
    cur.zotero = { ...cur.zotero, collectionKey: 'COL2' }
    s2.saveProject(cur)
  })
  releaseSel()
  let selErr = null
  try { await syncing } catch (e) { selErr = e }
  check('BE-6 同步期间集合变更返回 409 ZOTERO_SELECTION_CHANGED 且不写入旧选择结果',
    selErr && selErr.code === 'ZOTERO_SELECTION_CHANGED' && selErr.status === 409 && (s2.getRefs('p1') || []).length === 0,
    { code: selErr && selErr.code, refs: (s2.getRefs('p1') || []).length })
}

/* ── BE-8 AI 写回 new_note 请求幂等 ── */
{
  const dir = freshDir('be8')
  const store = newStore(dir)
  const history = createHistoryService(store)
  addProject(store, 'p1', 'AI 幂等测试')
  const now = new Date().toISOString()
  store.saveNotes('p1', [{ id: 'n1', title: '笔记', content: '第一段。\n\n第二段。', tags: [], createdAt: now, updatedAt: now }])
  const target = { kind: 'note', targetId: 'n1' }
  const body = { actionId: 'note.organize_outline', target, targetFingerprint: '', text: '整理成要点。', applyMode: 'new_note', requestId: 'req-idem-1' }
  // 指纹通过一次只读预览拿到：直接复用 writing-ai-test 的算法入口
  const { resolveWritingTarget } = await import('../src/writing-ai-context.js')
  const resolved = resolveWritingTarget(store, 'p1', target)
  body.targetFingerprint = resolved.state.fingerprint
  const before = store.getNotes('p1').length
  const a = applyWritingAi({ store, history, id: 'p1', body })
  const b = applyWritingAi({ store, history, id: 'p1', body })
  const notes = store.getNotes('p1')
  check('BE-8 相同 requestId 的 new_note 只新增一条笔记，第二次返回 replayed',
    notes.length === before + 1 && a.applied && b.applied && b.replayed === true && a.updated && b.updated && a.updated.id === b.updated.id,
    { before, after: notes.length, a: { id: a.updated && a.updated.id, replayed: a.replayed }, b: { id: b.updated && b.updated.id, replayed: b.replayed } })
}

/* ── BE-9 saveOutline 部分失败回滚，不把章节文件先删掉 ── */
{
  const dir = freshDir('be9')
  const store = newStore(dir)
  addProject(store, 'p1', '大纲回滚测试')
  const c1 = makeChapter({ id: 'c1', title: '第一章', plan: '', draft: '第一章原文。', children: [] })
  const c2 = makeChapter({ id: 'c2', title: '第二章', plan: '', draft: '第二章原文。', children: [] })
  store.saveOutline('p1', [c1, c2])
  store.saveChapterContent('p1', 'c1', { draft: '第一章原文。' })
  store.saveChapterContent('p1', 'c2', { draft: '第二章原文。' })
  const chaptersDir = store.projectPath('p1', 'chapters')
  const outlineRel = store.projectRel('p1', 'outline.json')
  const outlineBase = outlineRel.split('/').pop()
  const origRename = fs.renameSync
  let failedOnce = false
  fs.renameSync = function (from, to) {
    if (!failedOnce && path.basename(String(to)) === outlineBase && String(to).includes(path.basename(store.projectFolder('p1')))) {
      failedOnce = true
      const e = new Error('simulated outline write failure')
      e.code = 'EIO'
      throw e
    }
    return origRename.call(fs, from, to)
  }
  const next1 = makeChapter({ id: 'c1', title: '第一章', plan: '', draft: '第一章改后。', children: [] })
  const next2 = makeChapter({ id: 'c2', title: '第二章', plan: '', draft: '第二章原文。', children: [] })
  let saveErr = null
  try { store.saveOutline('p1', [next1]) } catch (e) { saveErr = e }
  fs.renameSync = origRename
  const c1File = path.join(chaptersDir, 'c1.md')
  const c2File = path.join(chaptersDir, 'c2.md')
  const c1Text = fs.existsSync(c1File) ? fs.readFileSync(c1File, 'utf8') : ''
  const c2Text = fs.existsSync(c2File) ? fs.readFileSync(c2File, 'utf8') : ''
  const outlineAfter = store.getOutline('p1')
  check('BE-9 outline.json 写失败时恢复已写章节文件，不提前移走被删章节',
    !!saveErr && failedOnce && fs.existsSync(c1File) && fs.existsSync(c2File) && c2Text.includes('第二章原文') && outlineAfter.length === 2,
    { saveErr: saveErr && saveErr.message, files: fs.readdirSync(chaptersDir), outline: outlineAfter.map(c => c.id), c1Text: c1Text.slice(0, 30) })
  // 正常保存时才会移走被删章节并写入新内容
  store.saveOutline('p1', [next1])
  check('BE-9 正常保存后写入新内容并移走被删章节',
    store.getOutline('p1').length === 1 && fs.readFileSync(c1File, 'utf8').includes('第一章改后') && !fs.existsSync(c2File),
    { files: fs.readdirSync(chaptersDir) })
}

/* ── BE-10 删除向量库 / 并发构建使旧构建放弃，不复活 ── */
{
  const dir = freshDir('be10')
  const store = newStore(dir)
  addProject(store, 'p1', '向量库测试')
  const now = new Date().toISOString()
  const notes = [{ id: 'n1', title: '翻译笔记', content: '翻译主体性研究涉及译者选择与策略判断，需要结合具体文本分析。'.repeat(4), tags: [], createdAt: now, updatedAt: now }]
  let mode = 'delay'
  let release = []
  const server = http.createServer((req, res) => {
    let body = ''
    req.on('data', c => { body += c })
    req.on('end', () => {
      let payload = {}
      try { payload = JSON.parse(body) } catch { /* ignore */ }
      const inputs = Array.isArray(payload.input) ? payload.input : [payload.input]
      const respond = () => {
        const data = inputs.map((t, index) => ({ object: 'embedding', index, embedding: [1, 0, 0, 0] }))
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ object: 'list', model: payload.model || 'fake', data }))
      }
      if (mode === 'delay') { release.push(respond); return }
      respond()
    })
  })
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  const endpoint = `http://127.0.0.1:${server.address().port}`
  const buildArgs = { dataDir: dir, pid: 'p1', notes, endpoint, model: 'fake-embed' }

  // 构建期间用户删除向量库：构建完成时发现代次变化，不落盘
  const delP = buildProjectEmbedding(buildArgs)
  await waitFor(() => release.length > 0)
  await deleteProjectEmbedding(dir, 'p1')
  release.shift()()
  const delRes = await delP
  check('BE-10 构建中删除向量库后，旧构建放弃且不复活索引',
    delRes.ok === false && delRes.cancelled === true && delRes.reason === 'stale' && !loadProjectIndex(dir, 'p1'),
    delRes)

  // 并发两个构建：先落盘者成功，另一构建代次过期放弃
  release = []
  const b1 = buildProjectEmbedding(buildArgs)
  const b2 = buildProjectEmbedding(buildArgs)
  await waitFor(() => release.length >= 2)
  release.shift()()
  await sleep(30)
  release.shift()()
  const [r1, r2] = await Promise.all([b1, b2])
  const okCount = [r1, r2].filter(r => r.ok === true).length
  const staleCount = [r1, r2].filter(r => r.cancelled === true && r.reason === 'stale').length
  check('BE-10 并发向量库构建只有一个成功落盘，另一个以 stale 放弃',
    okCount === 1 && staleCount === 1 && !!loadProjectIndex(dir, 'p1'),
    { r1: { ok: r1.ok, cancelled: r1.cancelled, reason: r1.reason }, r2: { ok: r2.ok, cancelled: r2.cancelled, reason: r2.reason } })
  await new Promise(r => server.close(r))
}

/* ── 章节草稿读取异常：非 ENOENT 向上抛出，不当作空草稿 ── */
{
  const dir = freshDir('outline-read')
  const store = newStore(dir)
  addProject(store, 'p1', '章节读取')
  store.saveOutline('p1', [{ id: 'c1', title: '第一章', draft: '重要正文', children: [] }])
  const folder = store.projectFolder('p1')
  const chapterFile = path.join(dir, 'projects', folder, 'chapters', 'c1.md')
  const origReadFileSync = fs.readFileSync
  let reads = 0
  fs.readFileSync = function (p, ...rest) {
    if (String(p) === chapterFile) { reads++; const e = new Error('EIO: i/o error'); e.code = 'EIO'; throw e }
    return origReadFileSync.call(fs, p, ...rest)
  }
  let outlineErr = null
  let chapterErr = null
  try {
    try { store.getOutline('p1') } catch (e) { outlineErr = e }
    try { store.getChapterState('p1', 'c1') } catch (e) { chapterErr = e }
  } finally { fs.readFileSync = origReadFileSync }
  check('章节草稿读取异常（EIO）向上抛出，不当作空草稿',
    reads >= 2 && outlineErr && outlineErr.code === 'CHAPTER_READ_FAILED' && /无法读取/.test(outlineErr.message)
      && chapterErr && chapterErr.code === 'CHAPTER_READ_FAILED',
    { reads, outline: outlineErr && outlineErr.message, chapter: chapterErr && chapterErr.message })
  fs.unlinkSync(chapterFile)
  const missing = store.getOutline('p1')
  check('章节草稿文件缺失（ENOENT）仍按空草稿处理', missing[0] && missing[0].draft === '', missing)
}

/* ── 路由错误状态映射：普通 Error 携带的 4xx / 503 不被降级成 500 ── */
{
  const fakeRes = () => ({ writableEnded: false, headersSent: false, statusCode: 0, body: '', writeHead(status) { this.statusCode = status }, end(body) { this.body = String(body == null ? '' : body); this.writableEnded = true } })
  const call = async handler => {
    const res = fakeRes()
    await dispatch({ handlers: { projectWritingStats: handler }, runtime: {} }, { method: 'GET', url: '/api/writing-desk/projects/p1/stats', headers: {} }, res)
    return { status: res.statusCode, body: JSON.parse(res.body) }
  }
  const lockBusy = await call(() => { const e = new Error('数据目录正被其他写入占用，请稍后重试'); e.code = 'WRITE_BUSY'; e.status = 503; throw e })
  check('路由错误映射：普通 Error 的 503 与 code 原样返回', lockBusy.status === 503 && lockBusy.body.code === 'WRITE_BUSY' && lockBusy.body.error.includes('正被其他写入占用'), lockBusy)
  const missing = await call(() => { const e = new Error('项目目录不存在或已被移出'); e.code = 'PROJECT_DIR_MISSING'; e.status = 404; throw e })
  check('路由错误映射：普通 Error 的 404 保留状态与提示', missing.status === 404 && missing.body.code === 'PROJECT_DIR_MISSING' && missing.body.error.includes('目录不存在'), missing)
  const weird = await call(() => { const e = new Error('内部路径 /Users/secret'); e.status = 200; throw e })
  check('路由错误映射：非法 status 仍按 500 并掩码内部详情', weird.status === 500 && !weird.body.error.includes('/Users/secret'), weird)
}

console.log(`\ndata-reliability ok（${passed} 项）`)
