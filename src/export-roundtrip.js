// 导出回导门面：导出清单、DOCX 解析、正文规范化与富文本合并四个纯函数模块。
export { EXPORT_META_SCHEMA, parseFigureMarkers, parseTableCaptionMarkers, chapterAssetSnapshot, buildExportMeta, extractMarkdownExport, stripMarkdownTail, splitMarkdownSections } from './export-meta.js'
export { readDocxForImport, docxBlocksToBodyMarkdown, splitDocxSections } from './export-docx-import.js'
export { canonicalizeImportedBody, buildCanonicalBaseline } from './export-canonical.js'
export { toRichDoc, mergeImportedRichDoc } from './export-merge.js'
