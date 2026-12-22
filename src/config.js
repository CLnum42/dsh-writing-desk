/**
 * 环境变量开关集中在这里（架构评审 P3）：要加、改、查开关只看这一个文件。
 * 都在进程启动时读取一次；自动化测试通过环境变量启动进程来控制。
 */
const env = process.env

export const config = Object.freeze({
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
})
