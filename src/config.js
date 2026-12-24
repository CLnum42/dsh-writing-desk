/**
 * 环境变量开关集中在这里（架构评审 P3）：要加、改、查开关只看这一个文件。
 * 都在进程启动时读取一次；自动化测试通过环境变量启动进程来控制。
 */
import { createRequire } from 'node:module'

const pkg = createRequire(import.meta.url)('../package.json')
const env = process.env

export const config = Object.freeze({
  /** 插件版本号（唯一来源：package.json） */
  version: String(pkg.version || '0.0.0'),
  /** Zotero MCP 插件（zotero-mcp-plugin）的地址 */
  zoteroMcpUrl: env.WRITING_DESK_ZOTERO_MCP || 'http://127.0.0.1:23120/mcp',
  /** Zotero 数据目录（找内嵌截图用）；留空则默认 ~/Zotero。读取时取值，测试可在运行期改环境变量 */
  get zoteroDataDir() { return process.env.WRITING_DESK_ZOTERO_DATA_DIR || '' },
  /** pdftotext 可执行文件（poppler）路径；留空则按常见安装位置查找 */
  pdftotextPath: env.PDFTOTEXT_PATH || '',
  /** 设为 1 时不调用 pdftotext（PDF 一律当作无法提取正文） */
  disablePdftotext: env.WRITING_DESK_DISABLE_PDFTOTEXT === '1',
  /** 设为 1 时不调用系统的「打开」命令（自动化测试用） */
  disableOpen: env.WRITING_DESK_DISABLE_OPEN === '1',
  /** 插件数据目录；留空则默认 ~/.dsh/writing-desk。读取时取值 */
  get dataDir() { return process.env.WRITING_DESK_DATA_DIR || '' },
  /** 把路由耗时写到 <dataDir>/timings.log */
  get debugTiming() { return process.env.WRITING_DESK_DEBUG_TIMING === '1' },
  /** Zotero 本机 HTTP API 地址；留空则用 127.0.0.1:23119。读取时取值 */
  get zoteroLocalUrl() { return process.env.WRITING_DESK_ZOTERO_LOCAL_URL || '' },
  /** Git 可执行文件（默认 git）；读取时取值，测试可在运行期改环境变量 */
  get gitBin() { return process.env.WRITING_DESK_GIT_BIN || 'git' },
  /** GitHub CLI 可执行文件（默认 gh）；读取时取值 */
  get ghBin() { return process.env.WRITING_DESK_GH_BIN || 'gh' },
  /** 仅自动化测试：允许本地裸仓库作为远程（=1 开启） */
  get allowLocalGitRemote() { return process.env.WRITING_DESK_GIT_ALLOW_LOCAL === '1' },
  /** 仅自动化测试：把 GitHub 远程地址映射到本地裸仓库目录 */
  get gitLocalRemoteDir() { return process.env.WRITING_DESK_GIT_LOCAL_REMOTE_DIR || '' },
  /** git 子进程的 GIT_ASKPASS（默认 /usr/bin/true，禁止交互式凭证提问） */
  get gitAskpass() { return process.env.GIT_ASKPASS || '/usr/bin/true' },
  /** Git 推送失败后首次自动重试的等待时长（毫秒）；之后指数退避，测试可调小 */
  get gitRetryDelayMs() { const n = Number(process.env.WRITING_DESK_GIT_RETRY_MS); return Number.isFinite(n) && n > 0 ? n : 60 * 1000 },
  /** 每个项目的修订历史体积上限（超过后裁剪最旧条目） */
  historyMaxBytes: 50 * 1024 * 1024,
  /** 单次模型调用总时限（毫秒）；默认 3 分钟，防止模型流挂住占死请求 */
  get aiTimeoutMs() { const n = Number(process.env.WRITING_DESK_AI_TIMEOUT_MS); return Number.isFinite(n) && n > 0 ? n : 180 * 1000 },
})
