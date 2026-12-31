// 客户端产物体积预算与延迟求值守卫：client.js 是单文件 IIFE，必须守住首屏解析成本，
// 防止后续改动把 645KB 的 ProseMirror 运行时重新变成立即求值、或把 CSS 注释 / 空白重新带回来。
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const file = path.join(root, 'client.js')
let fails = 0, total = 0
function check(name, ok, detail) {
  total++
  if (ok) console.log('ok  ', name)
  else { fails++; console.log('FAIL', name, detail === undefined ? '' : JSON.stringify(detail)) }
}

const src = fs.readFileSync(file, 'utf8')
const bytes = Buffer.byteLength(src, 'utf8')
const gzip = zlib.gzipSync(Buffer.from(src, 'utf8'), { level: 9 }).length

// 预算：当前约 3.7MB 原始 / 1.00MB gzip；只允许小幅波动，显著上涨即失败并要求说明。
const RAW_BUDGET = 3900000
const GZIP_BUDGET = 1080000
check('产物体积预算：client.js 原始 ≤ 3.9MB、gzip ≤ 1.08MB', bytes <= RAW_BUDGET && gzip <= GZIP_BUDGET, { bytes, gzip, RAW_BUDGET, GZIP_BUDGET })

const buildSrc = fs.readFileSync(path.join(root, 'scripts/build-client.mjs'), 'utf8')
const runtimeSrc = fs.readFileSync(path.join(root, 'src/client/19t-rich-editor.js'), 'utf8')
check('富文本运行时延迟求值：ProseMirror 包包进 __wdBuildRichEditor 工厂，首次 richEditorRuntime() 才编译',
  src.includes('"__wdBuildRichEditor"') && src.includes('"__wdRichEditorEnsure"')
    && /function __wdBuildRichEditor\(\) \{[\s\S]*?return __WD_RICH_EDITOR__/.test(buildSrc)
    && /function __wdRichEditorEnsure\(\) \{/.test(buildSrc)
    && /if \(typeof __wdRichEditorEnsure === 'function'\) __wdRichEditorEnsure\(\)/.test(runtimeSrc))

check('构建期压缩样式表：模板字面量里的 CSS 注释与多余空白已去掉（源码保持可读），插值原样还原',
  !src.includes('纸面：白底')
    && /\.wd-tooltip\{position:fixed/.test(src)
    && /--wd-paper-max:\s*760px/.test(src)
    && fs.readFileSync(path.join(root, 'src/client/01a-styles.js'), 'utf8').includes('纸面：白底'))

console.log(fails ? `\n${fails} 项失败 / 共 ${total} 项` : `\nclient bundle ok（${total} 项，原始 ${(bytes / 1024 / 1024).toFixed(2)}MiB / gzip ${(gzip / 1024).toFixed(0)}KB）`)
process.exit(fails ? 1 : 0)
