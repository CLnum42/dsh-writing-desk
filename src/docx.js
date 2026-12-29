import { escXml, stylesXml, notesPartXml, zipStore, customPropsXml, footerXml, documentXml } from './docx-xml.js'
import { normalizeDocxLayout } from './docx-markdown.js'

export { buildMarkdown, parseInline, parseBlocks, DOCX_TEMPLATES, normalizeDocxLayout } from './docx-markdown.js'

export function buildDocx({ title, docTitle, titleEn, chapters, formatted, references, noteStyle, images, formattedComments, report, exportMeta, layout, frontMatter, tableFills, language }) {
  const L = normalizeDocxLayout(layout)
  const doc = documentXml({ title, docTitle, titleEn, chapters, formatted, references, noteStyle, images, formattedComments, report, exportMeta, layout: L, frontMatter, tableFills, language })
  const embedded = doc.embedded || []
  const links = doc.links || []
  const imgExts = [...new Set(embedded.map(x => x.ext))]
  const imgContentTypes = []
  for (const ext of imgExts) {
    const ct = ext === 'jpg' ? 'jpeg' : ext
    imgContentTypes.push(`<Default Extension="${ext}" ContentType="image/${ct}"/>`)
  }
  const customType = exportMeta ? '\n<Override PartName="/docProps/custom.xml" ContentType="application/vnd.openxmlformats-officedocument.custom-properties+xml"/>' : ''
  const footerType = L.pageNumbers ? '\n<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>' : ''
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
<Override PartName="/word/footnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml"/>
<Override PartName="/word/endnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.endnotes+xml"/>${customType}${footerType}
${imgContentTypes.join('\n')}
</Types>`
  const customRel = exportMeta ? '\n<Relationship Id="rIdCustom" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/custom-properties" Target="docProps/custom.xml"/>' : ''
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>${customRel}
</Relationships>`
  const docRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footnotes" Target="footnotes.xml"/>
<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/endnotes" Target="endnotes.xml"/>${L.pageNumbers ? '\n<Relationship Id="rIdFooter1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>' : ''}
${embedded.map(x => `<Relationship Id="${x.rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image${embedded.indexOf(x) + 1}.${x.ext}"/>`).join('\n')}
${links.map(x => `<Relationship Id="${x.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${escXml(x.target)}" TargetMode="External"/>`).join('\n')}
</Relationships>`
  const files = [
    { name: '[Content_Types].xml', data: contentTypes },
    { name: '_rels/.rels', data: rels },
    { name: 'word/document.xml', data: doc.xml },
    { name: 'word/styles.xml', data: stylesXml(L) },
    { name: 'word/footnotes.xml', data: notesPartXml(doc.notes, 'footnote') },
    { name: 'word/endnotes.xml', data: notesPartXml(doc.notes, 'endnote') },
    { name: 'word/_rels/document.xml.rels', data: docRels },
    ...embedded.map((x, idx) => ({ name: `word/media/image${idx + 1}.${x.ext}`, data: x.data })),
  ]
  if (L.pageNumbers) files.push({ name: 'word/footer1.xml', data: footerXml() })
  if (exportMeta) files.push({ name: 'docProps/custom.xml', data: customPropsXml(exportMeta) })
  return zipStore(files)
}

