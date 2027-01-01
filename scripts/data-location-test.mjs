// 数据目录与项目文件夹方案（专项测试）：解析优先级、首次引导/降级、迁移/回退、可读文件夹名与索引。纯 Node，隔离临时目录。
import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import { createApp } from '../src/app.js'
import { resolveDataLocation } from '../src/data-location.js'
import { allocateFolderName, MIGRATING_MARKER } from '../src/data-location-fs.js'
import { createStore } from '../src/store.js'
import { createBackupService } from '../src/backup.js'
import { createTrashService } from '../src/trash.js'

let passed = 0
function check(name, cond, extra) {
  if (!cond) throw new Error('FAIL: ' + name + (extra !== undefined ? ' :: ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)) : ''))
  passed++
  console.log('ok:', name)
}
const root = '/tmp/wd-data-location-test'
fs.rmSync(root, { recursive: true, force: true })
fs.mkdirSync(root, { recursive: true })
process.env.WRITING_DESK_RUNTIME_DIR = path.join(root, 'runtime')
delete process.env.WRITING_DESK_DATA_DIR
let envSeq = 0
function freshEnv(name) {
  const base = path.join(root, `${++envSeq}-${name}`)
  const home = path.join(base, 'home')
  fs.mkdirSync(home, { recursive: true })
  process.env.HOME = home
  process.env.WRITING_DESK_LOCATION_FILE = path.join(home, '.dsh', 'writing-desk-location.json')
  process.env.WRITING_DESK_RUNTIME_DIR = path.join(base, 'runtime')
  delete process.env.WRITING_DESK_DATA_DIR
  return { base, home, pointer: process.env.WRITING_DESK_LOCATION_FILE, defaultDir: path.join(home, '.dsh', 'writing-desk') }
}
async function withServer(app, fn) {
  const server = http.createServer((req, res) => app.dispatch(req, res))
  app.dispatch = app.dispatch || ((req, res) => import('../src/router.js').then(m => m.dispatch(app, req, res)))
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${server.address().port}/api/writing-desk`
  const J = async (method, p, body) => {
    const res = await fetch(base + p, { method, headers: body !== undefined ? { 'content-type': 'application/json' } : {}, body: body !== undefined ? JSON.stringify(body) : undefined })
    const text = await res.text()
    let json = null
    try { json = JSON.parse(text) } catch { json = text }
    if (res.status >= 400) { const e = new Error(json && json.error || text); e.status = res.status; e.code = json && json.code; throw e }
    return json
  }
  try { return await fn({ J, base }) } finally { await new Promise(r => server.close(r)); }
}
function newApp(pluginConfigDataDir = '') { return createApp({ effect() {} }, null, { pluginConfigDataDir }) }

// 1) 解析优先级：环境变量 > 插件配置 > 指针 > 默认
{
  const { base, home, pointer, defaultDir } = freshEnv('priority')
  const pointerDir = path.join(base, 'pointer-data')
  fs.mkdirSync(path.join(home, '.dsh'), { recursive: true })
  fs.writeFileSync(pointer, JSON.stringify({ dataDir: pointerDir, previousDataDir: '' }))
  const cfgDir = path.join(base, 'config-data')
  const envDir = path.join(base, 'env-data')
  check('解析优先级：指针高于默认', resolveDataLocation({ pluginConfigDataDir: '', envDataDir: '', pointerPath: pointer }).dataDir === pointerDir)
  check('解析优先级：插件配置高于指针', resolveDataLocation({ pluginConfigDataDir: cfgDir, envDataDir: '', pointerPath: pointer }).source === 'config')
  check('解析优先级：环境变量最高', resolveDataLocation({ pluginConfigDataDir: cfgDir, envDataDir: envDir, pointerPath: pointer }).source === 'env')
  const def = resolveDataLocation({ pluginConfigDataDir: '', envDataDir: '', pointerPath: path.join(base, 'none.json') })
  check('无配置时落到默认 ~/.dsh/writing-desk', def.source === 'default' && def.dataDir === defaultDir, def)
}

// 2) 老用户默认目录已有数据：直接可用，不弹引导、不写指针
{
  const { home, defaultDir, pointer } = freshEnv('legacy')
  const store = createStore(defaultDir)
  const now = new Date().toISOString()
  store.createProject({ id: 'p_old', name: '旧项目', createdAt: now, updatedAt: now, outlineRevision: 0 })
  const app = newApp()
  await withServer(app, async ({ J }) => {
    const loc = await J('GET', '/data/location')
    check('老用户升级：默认目录直接可用且不弹引导', loc.available === true && loc.needsSetup === false && loc.source === 'default' && loc.dataDir === defaultDir, loc)
    const list = await J('GET', '/projects')
    check('老用户旧 p_xxx 项目照常可读', list.projects.some(p => p.id === 'p_old'))
    check('老用户升级不自动写位置指针', !fs.existsSync(pointer))
  })
  app.dispose()
}

// 3) 新用户首次引导：needsSetup、接口 503 且不建默认目录；选定位置后创建目录 + 指针；非空普通目录拒绝
{
  const { base, defaultDir, pointer } = freshEnv('setup')
  check('全新用户默认目录不存在', !fs.existsSync(defaultDir))
  const app = newApp()
  await withServer(app, async ({ J }) => {
    const loc = await J('GET', '/data/location')
    check('新用户启动进入位置引导且不建空库', loc.needsSetup === true && loc.available === false && loc.source === 'default', loc)
    let err = null
    try { await J('GET', '/projects') } catch (e) { err = e }
    check('引导阶段其它接口 503 DATA_DIR_UNAVAILABLE', err && err.status === 503 && err.code === 'DATA_DIR_UNAVAILABLE', err && { status: err.status, code: err.code })
    check('引导阶段未在默认位置建目录', !fs.existsSync(defaultDir))

    const target = path.join(base, '我的写作台')
    const set = await J('POST', '/data/location/set', { dataDir: target })
    check('首次设置创建目录并写入指针', set.ok && set.available === true && fs.existsSync(path.join(target, 'projects')) && JSON.parse(fs.readFileSync(pointer, 'utf8')).dataDir === target, set)
    const list = await J('GET', '/projects')
    check('首次设置后完整接口可用', Array.isArray(list.projects) && list.dataDir === target)
  })
  app.dispose()

  // 非空普通文件夹拒绝；已有写作台数据直接切换
  const env2 = freshEnv('setup-switch')
  const nonEmpty = path.join(env2.base, '普通文件夹')
  fs.mkdirSync(nonEmpty, { recursive: true })
  fs.writeFileSync(path.join(nonEmpty, '我的文档.txt'), 'x')
  const app2 = newApp()
  await withServer(app2, async ({ J }) => {
    let err = null
    try { await J('POST', '/data/location/set', { dataDir: nonEmpty }) } catch (e) { err = e }
    check('首次设置选到非空普通文件夹被拒绝并提示子文件夹', err && err.status === 400 && err.code === 'TARGET_NOT_EMPTY' && String(err.message).includes('DSH写作台数据'), err && err.message)
    // 别的程序恰好有同名子目录（state / 空的 projects）不算写作台数据，不能被误判成「切换」并往里写
    const lookalike = path.join(env2.base, '别的程序')
    fs.mkdirSync(path.join(lookalike, 'state'), { recursive: true })
    let lookErr = null
    try { await J('POST', '/data/location/set', { dataDir: lookalike }) } catch (e) { lookErr = e }
    check('仅有同名 state 子目录的其它程序文件夹不被当成写作台数据', lookErr && lookErr.status === 400 && lookErr.code === 'TARGET_NOT_EMPTY' && !fs.existsSync(path.join(lookalike, 'projects', 'project.json')), lookErr && lookErr.message)
    const shell = path.join(env2.base, '空壳projects')
    fs.mkdirSync(path.join(shell, 'projects', '随便一个'), { recursive: true })
    let shellErr = null
    try { await J('POST', '/data/location/set', { dataDir: shell }) } catch (e) { shellErr = e }
    check('projects 下没有 project.json 的空壳目录不被当成写作台数据', shellErr && shellErr.status === 400 && shellErr.code === 'TARGET_NOT_EMPTY', shellErr && shellErr.message)
    const existing = path.join(env2.base, '已有写作台')
    fs.mkdirSync(path.join(existing, 'projects', '旧书'), { recursive: true })
    fs.writeFileSync(path.join(existing, 'projects', '旧书', 'project.json'), JSON.stringify({ id: 'p_exist', name: '旧书' }))
    const sw = await J('POST', '/data/location/set', { dataDir: existing })
    check('首次设置选到已有写作台数据的目录：直接切换不覆盖', sw.mode === 'switch' && sw.available === true && fs.existsSync(path.join(existing, 'projects', '旧书', 'project.json')))
    const pl = await J('GET', '/projects')
    check('切换后能读到已有项目', pl.projects.some(p => p.id === 'p_exist'))
  })
  app2.dispose()
}

// 4) 自定义目录不可用：降级 503 且不创建目录；重试恢复；回退旧位置
{
  const env = freshEnv('unavailable')
  const missing = path.join(env.base, '被拔掉的移动盘', '写作台')
  const app = createApp({ effect() {} }, null, { pluginConfigDataDir: missing })
  await withServer(app, async ({ J }) => {
    const loc = await J('GET', '/data/location')
    check('自定义目录缺失进入不可用降级态', loc.available === false && loc.needsSetup === false && /目录不存在/.test(loc.reason), loc)
    let err = null
    try { await J('GET', '/projects') } catch (e) { err = e }
    check('不可用态其它接口 503 DATA_DIR_UNAVAILABLE', err && err.status === 503 && err.code === 'DATA_DIR_UNAVAILABLE', err && { status: err.status, code: err.code })
    check('不可用态不自动创建空目录', !fs.existsSync(path.dirname(missing)) && !fs.existsSync(missing))
    const retryFail = await J('POST', '/data/location/retry', {})
    check('目录仍不存在时重试保持不可用且不建目录', retryFail.ok === false && !fs.existsSync(missing), retryFail)
    fs.mkdirSync(missing, { recursive: true })
    const retryOk = await J('POST', '/data/location/retry', {})
    check('目录恢复后重试装配成功', retryOk.ok === true && retryOk.available === true, retryOk)
    const list = await J('GET', '/projects')
    check('重试成功后接口恢复', Array.isArray(list.projects))
  })
  app.dispose()

  const env2 = freshEnv('revert')
  const good = path.join(env2.base, '旧位置')
  createStore(good).createProject({ id: 'p_rev', name: '回退项目', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), outlineRevision: 0 })
  const gone = path.join(env2.base, '新位置缺失')
  fs.mkdirSync(path.dirname(env2.pointer), { recursive: true })
  fs.writeFileSync(env2.pointer, JSON.stringify({ dataDir: gone, previousDataDir: good }))
  const app2 = newApp()
  await withServer(app2, async ({ J }) => {
    const loc = await J('GET', '/data/location')
    check('指针目录缺失时可回到旧位置', loc.available === false && loc.canRevert === true, loc)
    const rev = await J('POST', '/data/location/revert', {})
    check('回退旧位置立即生效并清空 previousDataDir', rev.ok === true && rev.dataDir === good && rev.available === true && JSON.parse(fs.readFileSync(env2.pointer, 'utf8')).previousDataDir === '')
    const list = await J('GET', '/projects')
    check('回退后旧位置数据可读', list.projects.some(p => p.id === 'p_rev'))
  })
  app2.dispose()
}

// 5) 更改位置：目标校验、迁移空目录、旧目录保留、迁移后只读 503、重启后新位置可用
{
  const env = freshEnv('migrate')
  const oldDir = env.defaultDir
  const store = createStore(oldDir)
  const now = new Date().toISOString()
  store.createProject({ id: 'p_mig', name: '迁移测试项目', createdAt: now, updatedAt: now, outlineRevision: 0 })
  store.saveOutline('p_mig', [{ id: 'c1', title: '第一章', draft: '迁移正文', children: [] }])
  fs.mkdirSync(path.join(oldDir, 'derived', 'index'), { recursive: true })
  fs.writeFileSync(path.join(oldDir, 'derived', 'index', 'cache.json'), '{}')
  fs.mkdirSync(path.join(oldDir, 'state'), { recursive: true })
  fs.writeFileSync(path.join(oldDir, 'state', 'note.txt'), 'state')
  const app = newApp()
  await withServer(app, async ({ J }) => {
    const loc = await J('GET', '/data/location')
    check('默认旧目录运行时可更改位置', loc.available === true && loc.canChange === true, loc)
    const parent = path.dirname(oldDir)
    for (const [target, msg] of [[oldDir, '当前目录本身'], [path.join(oldDir, 'sub'), '子目录'], [parent, '父/祖先目录'], [path.join(oldDir, 'projects'), 'projects 内']]) {
      let err = null
      try { await J('POST', '/data/location/change', { dataDir: target }) } catch (e) { err = e }
      check(`更改位置拒绝${msg}`, err && err.status === 400, err && { status: err.status, msg: err.message })
    }
    const busy = path.join(env.base, '非空目录')
    fs.mkdirSync(busy, { recursive: true })
    fs.writeFileSync(path.join(busy, '用户文件.txt'), 'keep')
    let errBusy = null
    try { await J('POST', '/data/location/change', { dataDir: busy }) } catch (e) { errBusy = e }
    check('更改位置拒绝非空普通目录', errBusy && errBusy.code === 'TARGET_NOT_EMPTY' && fs.existsSync(path.join(busy, '用户文件.txt')))

    const target = path.join(env.base, '新写作台')
    const changed = await J('POST', '/data/location/change', { dataDir: target })
    check('迁移到不存在的目标：成功并提示重启', changed.ok && changed.mode === 'migrated' && changed.restartRequired === true && changed.dataDir === target, changed)
    check('迁移后指针写新位置并记录旧路径', JSON.parse(fs.readFileSync(env.pointer, 'utf8')).dataDir === target && JSON.parse(fs.readFileSync(env.pointer, 'utf8')).previousDataDir === oldDir)
    check('旧目录完整保留（含 derived）', fs.existsSync(path.join(oldDir, 'projects')) && fs.existsSync(path.join(oldDir, 'derived', 'index', 'cache.json')))
    check('目标不带 derived 与迁移标记', !fs.existsSync(path.join(target, 'derived')) && !fs.existsSync(path.join(target, MIGRATING_MARKER)))
    check('目标复制 state 与可读项目文件夹', fs.existsSync(path.join(target, 'state', 'note.txt')) && fs.existsSync(path.join(target, 'projects', '迁移测试项目', 'project.json')))
    let rd = null
    try { await J('GET', '/projects') } catch (e) { rd = e }
    check('迁移后当前进程立即只读，其它接口 503', rd && rd.status === 503 && rd.code === 'DATA_DIR_RESTART_REQUIRED', rd && { status: rd.status, code: rd.code })
    const locAfter = await J('GET', '/data/location')
    check('迁移后位置信息标记只读', locAfter.readOnly === true && locAfter.readOnlyMode === 'switched', locAfter)
  })
  app.dispose()

  const app2 = newApp()
  await withServer(app2, async ({ J }) => {
    const list = await J('GET', '/projects')
    const proj = list.projects.find(p => p.id === 'p_mig')
    check('重启后新位置可用且项目可读', proj && proj.name === '迁移测试项目')
    const out = await J('GET', '/projects/p_mig/outline')
    check('重启后迁移的正文完整', out.chapters[0] && out.chapters[0].draft === '迁移正文')
    const loc = await J('GET', '/data/location')
    check('重启后只读解除且记录可回退旧位置', loc.available === true && loc.readOnly === false && loc.previousDataDir === oldDir && loc.canRevert === true, loc)
  })
  app2.dispose()
}

// 6) 已有数据切换 / 不完整残留不可切换且可清理
{
  const env = freshEnv('switch')
  const oldDir = env.defaultDir
  createStore(oldDir).createProject({ id: 'p_a', name: '甲项目', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), outlineRevision: 0 })
  const other = path.join(env.base, '别人的写作台')
  createStore(other).createProject({ id: 'p_b', name: '乙项目', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), outlineRevision: 0 })
  const partial = path.join(env.base, '中断残留')
  fs.mkdirSync(path.join(partial, 'projects', '甲项目'), { recursive: true })
  fs.copyFileSync(path.join(oldDir, 'projects', '甲项目', 'project.json'), path.join(partial, 'projects', '甲项目', 'project.json'))
  fs.writeFileSync(path.join(partial, MIGRATING_MARKER), JSON.stringify({ app: 'dsh-writing-desk', source: oldDir, createdTargetRoot: true, startedAt: new Date().toISOString() }))
  const partialKeep = path.join(env.base, '中断残留含用户文件')
  fs.mkdirSync(path.join(partialKeep, 'projects', '甲项目'), { recursive: true })
  fs.copyFileSync(path.join(oldDir, 'projects', '甲项目', 'project.json'), path.join(partialKeep, 'projects', '甲项目', 'project.json'))
  fs.writeFileSync(path.join(partialKeep, '我的笔记.txt'), '用户自己放的文件')
  fs.writeFileSync(path.join(partialKeep, MIGRATING_MARKER), JSON.stringify({ app: 'dsh-writing-desk', source: oldDir, createdTargetRoot: true, startedAt: new Date().toISOString() }))
  const forged = path.join(env.base, '伪造残留')
  fs.mkdirSync(forged, { recursive: true })
  fs.writeFileSync(path.join(forged, MIGRATING_MARKER), JSON.stringify({ app: 'other-app', source: oldDir, createdTargetRoot: true }))
  fs.writeFileSync(path.join(forged, 'keep.txt'), 'keep')
  const mismatch = path.join(env.base, '来源不明残留')
  fs.mkdirSync(path.join(mismatch, 'sub'), { recursive: true })
  fs.writeFileSync(path.join(mismatch, 'sub', 'x.txt'), 'x')
  fs.writeFileSync(path.join(mismatch, MIGRATING_MARKER), JSON.stringify({ app: 'dsh-writing-desk', source: path.join(env.base, '不存在的来源'), createdTargetRoot: true }))
  const app = newApp()
  await withServer(app, async ({ J }) => {
    const sw = await J('POST', '/data/location/change', { dataDir: other })
    check('更改位置到已有写作台数据：只切换不迁移', sw.ok && sw.mode === 'switched' && fs.existsSync(path.join(other, 'projects', '乙项目', 'project.json')) && fs.existsSync(path.join(oldDir, 'projects', '甲项目', 'project.json')))
  })
  app.dispose()

  const app2 = newApp()
  await withServer(app2, async ({ J }) => {
    // 现在指针指向 other；把另一个对象测不完整残留
    let err = null
    try { await J('POST', '/data/location/change', { dataDir: partial }) } catch (e) { err = e }
    check('带 .migrating 的目录判为不完整残留，禁止切换/迁移', err && err.status === 409 && err.code === 'TARGET_INCOMPLETE', err && { status: err.status, code: err.code })
    // 非本应用写入的 .migrating 不当作残留，清理接口拒绝且不动文件
    let forgedErr = null
    try { await J('POST', '/data/location/cleanup', { dataDir: forged }) } catch (e) { forgedErr = e }
    check('不带本应用 app 标记的 .migrating 拒绝清理且保留文件', forgedErr && forgedErr.status === 400 && fs.existsSync(path.join(forged, 'keep.txt')) && fs.existsSync(path.join(forged, MIGRATING_MARKER)), forgedErr && forgedErr.message)
    // 来源目录与位置记录不符：拒绝清理且不动文件
    let mismatchErr = null
    try { await J('POST', '/data/location/cleanup', { dataDir: mismatch }) } catch (e) { mismatchErr = e }
    check('迁移残留来源目录与记录不符时拒绝清理且不动文件', mismatchErr && mismatchErr.status === 400 && mismatchErr.code === 'MIGRATION_SOURCE_MISMATCH' && fs.existsSync(path.join(mismatch, 'sub', 'x.txt')), mismatchErr && { code: mismatchErr.code, msg: mismatchErr.message })
    // 当前数据目录带标记也拒绝清理（不能删正在使用的数据目录）
    fs.writeFileSync(path.join(other, MIGRATING_MARKER), JSON.stringify({ app: 'dsh-writing-desk', source: oldDir, createdTargetRoot: true }))
    let activeErr = null
    try { await J('POST', '/data/location/cleanup', { dataDir: other }) } catch (e) { activeErr = e }
    fs.rmSync(path.join(other, MIGRATING_MARKER), { force: true })
    check('当前数据目录即使带标记也拒绝清理', activeErr && activeErr.status === 400 && activeErr.code === 'CLEANUP_TARGET_ACTIVE' && fs.existsSync(path.join(other, 'projects', '乙项目', 'project.json')), activeErr && activeErr.code)
    // 清理只删除从来源复制出来的残留；用户另放的文件保留，标记删除
    const clKeep = await J('POST', '/data/location/cleanup', { dataDir: partialKeep })
    check('清理迁移残留保留用户另放的文件，只删复制残留与标记',
      clKeep.ok === true && fs.existsSync(path.join(partialKeep, '我的笔记.txt'))
        && !fs.existsSync(path.join(partialKeep, 'projects', '甲项目', 'project.json'))
        && !fs.existsSync(path.join(partialKeep, MIGRATING_MARKER)), clKeep)
    const cl = await J('POST', '/data/location/cleanup', { dataDir: partial })
    check('清理迁移残留只删该次残留内容（创建的根目录清空后删除）', cl.ok === true && !fs.existsSync(partial), cl)
    // 清理后再清理一次：标记已删，返回 400
    let clAgain = null
    try { await J('POST', '/data/location/cleanup', { dataDir: partialKeep }) } catch (e) { clAgain = e }
    check('残留清理完成后再次清理被拒绝', clAgain && clAgain.status === 400 && clAgain.code === 'NO_MIGRATION_MARKER', clAgain && clAgain.code)
  })
  app2.dispose()
}

// 7) 可读项目文件夹名、重命名、外部改名/移走、同 ID 冲突隔离、跳过点目录与符号链接
{
  const env = freshEnv('folders')
  const dir = path.join(env.base, 'data')
  const store = createStore(dir)
  const now = new Date().toISOString()
  const mk = (id, name) => store.createProject({ id, name, createdAt: now, updatedAt: now, outlineRevision: 0 })
  mk('p_cn', '第1章：翻译/AI? 测试')
  const folder1 = store.projectFolder('p_cn')
  check('中文与非法字符标题生成可读合法文件夹名', folder1 === '第1章：翻译AI 测试' && fs.existsSync(path.join(dir, 'projects', folder1)), folder1)
  mk('p_dup', '第1章：翻译/AI? 测试')
  check('重名自动加 -2', store.projectFolder('p_dup') === '第1章：翻译AI 测试-2', store.projectFolder('p_dup'))
  const longTitle = '很长的标题'.repeat(30)
  mk('p_long', longTitle)
  const longFolder = store.projectFolder('p_long')
  check('超长标题按 UTF-8 截断到 200 字节内', Buffer.byteLength(longFolder, 'utf8') <= 200 && longFolder.length > 20, Buffer.byteLength(longFolder, 'utf8'))
  check('仅空白标题落未命名项目', allocateFolderName(path.join(dir, 'projects'), '   ...  ') === '未命名项目')

  store.saveOutline('p_cn', [{ id: 'c1', title: '章', draft: '原稿', children: [] }])
  const beforeFolder = store.projectFolder('p_cn')
  store.saveProject({ ...store.getProject('p_cn'), name: '改过的题名' })
  check('改标题不自动改文件夹名', store.projectFolder('p_cn') === beforeFolder && fs.existsSync(path.join(dir, 'projects', beforeFolder)))
  const renamed = store.renameProjectFolder('p_cn')
  check('手动按标题重命名文件夹并保持项目可读', renamed.ok && !renamed.unchanged && renamed.folder === '改过的题名' && fs.existsSync(path.join(dir, 'projects', renamed.folder, 'project.json')) && !fs.existsSync(path.join(dir, 'projects', beforeFolder)))
  check('重命名后按 ID 仍能读出大纲', store.getOutline('p_cn')[0].draft === '原稿')

  // 运行中外部改名：下一次访问自动重扫识别，不按旧名新建
  const curFolder = store.projectFolder('p_cn')
  fs.renameSync(path.join(dir, 'projects', curFolder), path.join(dir, 'projects', 'Finder 手工改名'))
  const outAfterMove = store.getOutline('p_cn')
  check('运行中外部改名自动重扫识别，不新建旧名目录', outAfterMove[0].draft === '原稿' && store.projectFolder('p_cn') === 'Finder 手工改名' && !fs.existsSync(path.join(dir, 'projects', curFolder)))

  // 移出 projects/：报错且不按旧名建目录
  const movedOut = path.join(env.base, '被移走的项目')
  fs.renameSync(path.join(dir, 'projects', 'Finder 手工改名'), movedOut)
  let missingErr = null
  try { store.getOutline('p_cn') } catch (e) { missingErr = e }
  check('项目文件夹被移走后报 PROJECT_DIR_MISSING 且绝不新建空目录', missingErr && missingErr.code === 'PROJECT_DIR_MISSING' && !fs.existsSync(path.join(dir, 'projects', 'Finder 手工改名')))

  // 同 ID 两份：旧的一份隔离到 projects/.conflicts，新的生效
  const p2 = store.createProject({ id: 'p_conf', name: '冲突原件', createdAt: now, updatedAt: '2026-01-01T00:00:00.000Z', outlineRevision: 0 })
  const confFolder = store.projectFolder(p2.id)
  const copyFolder = '手工复制备份'
  fs.cpSync(path.join(dir, 'projects', confFolder), path.join(dir, 'projects', copyFolder), { recursive: true })
  const copyMeta = JSON.parse(fs.readFileSync(path.join(dir, 'projects', copyFolder, 'project.json'), 'utf8'))
  copyMeta.updatedAt = '2026-12-31T00:00:00.000Z'
  fs.writeFileSync(path.join(dir, 'projects', copyFolder, 'project.json'), JSON.stringify(copyMeta))
  // 点目录、临时目录、符号链接都不进入扫描
  fs.mkdirSync(path.join(dir, 'projects', '.hidden'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'projects', '.hidden', 'project.json'), JSON.stringify({ ...copyMeta, id: 'p_hidden' }))
  fs.mkdirSync(path.join(dir, 'projects', 'tmp.replacing-1'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'projects', 'tmp.replacing-1', 'project.json'), JSON.stringify({ ...copyMeta, id: 'p_tmp' }))
  try { fs.symlinkSync(path.join(dir, 'projects', copyFolder), path.join(dir, 'projects', 'symlink-copy'), 'dir') } catch { /* ignore */ }
  const store2 = createStore(dir)
  check('同 ID 两份按 updatedAt 较新者生效', store2.projectFolder('p_conf') === copyFolder, store2.projectFolder('p_conf'))
  check('输家整份隔离到 projects/.conflicts', fs.readdirSync(path.join(dir, 'projects', '.conflicts')).some(n => n.startsWith(confFolder + '-')) && !fs.existsSync(path.join(dir, 'projects', confFolder)))
  const conflictsOnce = store2.listFolderConflicts()
  store2.listProjectIds()
  store2.listProjectIds()
  const conflictsAfterScans = store2.listFolderConflicts()
  const uniqueConflictKeys = new Set(conflictsAfterScans.map(c => `${c.id}|${c.folder}`))
  check('重复扫描不累积重复冲突记录且保留已隔离提示', conflictsAfterScans.length === conflictsOnce.length && conflictsAfterScans.length === uniqueConflictKeys.size && conflictsAfterScans.some(c => c.movedTo), { once: conflictsOnce.length, after: conflictsAfterScans.length })
  check('点目录 / 临时目录 / 符号链接 / .conflicts 不进入项目列表', !store2.hasProjectId('p_hidden') && !store2.hasProjectId('p_tmp') && store2.listProjectIds().length === 3, store2.listProjectIds())

  // 回收站恢复与备份恢复生成可读文件夹名
  const backup = createBackupService(store2)
  const trash = createTrashService(store2, backup)
  const pRestore = store2.createProject({ id: 'p_trash', name: '回收站可读名', createdAt: now, updatedAt: now, outlineRevision: 0 })
  store2.deleteProject(pRestore.id)
  const trashEntries = fs.readdirSync(path.join(dir, 'trash', 'projects'))
  const entry = trashEntries.find(n => fs.existsSync(path.join(dir, 'trash', 'projects', n, 'project.json')))
  await trash.restore({ type: 'project', backupId: entry })
  check('回收站恢复项目：生成可读文件夹名并重新登记', store2.hasProjectId(pRestore.id) && store2.projectFolder(pRestore.id) === '回收站可读名' && fs.existsSync(path.join(dir, 'projects', '回收站可读名', 'project.json')))
  const pkg = await backup.createPackage(store2.getProject(pRestore.id), { kind: 'manual', includeFiles: false, destDir: path.join(dir, 'backups', 'exports') })
  const rr = await backup.restorePackage({ file: pkg.file, mode: 'copy' })
  check('备份恢复副本：生成可读文件夹名（含恢复副本）', store2.hasProjectId(rr.projectId) && store2.projectFolder(rr.projectId).includes('回收站可读名') && fs.existsSync(path.join(dir, 'projects', store2.projectFolder(rr.projectId), 'project.json')), store2.projectFolder(rr.projectId))
  backup.dispose()
}

// 8) 旧旁置设置兼容读取，保存后写入 state/，旧文件保留
{
  const env = freshEnv('legacy-settings')
  const dir = path.join(env.base, 'data')
  fs.mkdirSync(dir, { recursive: true })
  const legacy = `${dir}.backup-settings.json`
  fs.writeFileSync(legacy, JSON.stringify({ autoKeepRecent: 42, healthReminder: false }))
  const backup = createBackupService(createStore(dir))
  const read = backup.readSettings()
  check('旧旁置备份设置可兼容读取', read.autoKeepRecent === 42 && read.healthReminder === false, read)
  backup.saveSettings({ autoKeepRecent: 33 }, { clearCorrupt: true })
  const stateFile = path.join(dir, 'state', 'backup-settings.json')
  check('保存设置写入 state/ 且旧文件原地保留', fs.existsSync(stateFile) && fs.existsSync(legacy) && JSON.parse(fs.readFileSync(stateFile, 'utf8')).autoKeepRecent === 33)
  backup.dispose()
}

console.log(`\ndata-location ok（${passed} 项）`)
