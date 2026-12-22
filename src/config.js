/**
 * 环境变量开关集中在这里（架构评审 P3）：要加、改、查开关只看这一个文件。
 * 都在进程启动时读取一次；自动化测试通过环境变量启动进程来控制。
 */
const env = process.env

export const config = Object.freeze({
  /** Zotero MCP 插件（zotero-mcp-plugin）的地址 */
  zoteroMcpUrl: env.WRITING_DESK_ZOTERO_MCP || 'http://127.0.0.1:23120/mcp',
  /** Zotero 数据目录（找内嵌截图用）；留空则默认 ~/Zotero */
  zoteroDataDir: env.WRITING_DESK_ZOTERO_DATA_DIR || '',
  /** pdftotext 可执行文件（poppler）路径；留空则按常见安装位置查找 */
  pdftotextPath: env.PDFTOTEXT_PATH || '',
  /** pdftohtml 可执行文件（poppler，结构化 Markdown 提取用）；留空则按常见安装位置查找，找不到回退 pdftotext */
  pdftohtmlPath: env.PDFTOHTML_PATH || '',
  /** 设为 1 时不调用 pdftotext（PDF 一律当作无法提取正文） */
  disablePdftotext: env.WRITING_DESK_DISABLE_PDFTOTEXT === '1',
  /** pandoc 可执行文件路径（EPUB → Markdown 提取全文用）；留空则按常见安装位置查找 */
  pandocPath: env.WRITING_DESK_PANDOC_PATH || '',
  /** qpdf 可执行文件路径（拆分 OCR 页批次用，P1）；留空则按常见安装位置查找 */
  qpdfPath: env.WRITING_DESK_QPDF_PATH || '',
  /** tesseract 与 pdftoppm 路径（本机 OCR 用，P2）；留空则按常见安装位置查找 */
  tesseractPath: env.TESSERACT_PATH || env.WRITING_DESK_TESSERACT_PATH || '',
  pdftoppmPath: env.PDFTOPPM_PATH || env.WRITING_DESK_PDFTOPPM_PATH || '',
  /** MinerU 外部 CLI 路径（P2 可选档；外部安装，不内嵌）；留空则界面不出现该选项 */
  mineruPath: env.WRITING_DESK_MINERU_BIN || env.MINERU_PATH || '',
  /** 设为 1 时不提供文献全文提取（无工具环境 / 自动化测试用） */
  disableFulltext: env.WRITING_DESK_DISABLE_FULLTEXT === '1',
  /** 设为 1 时不调用系统的「打开」命令（自动化测试用） */
  disableOpen: env.WRITING_DESK_DISABLE_OPEN === '1',
})
