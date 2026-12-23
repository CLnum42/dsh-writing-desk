import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * KaTeX 样式（字体内联为 data URI）由服务端按需提供：client.js 不再内嵌 400KB+ 的 CSS 字符串。
 * 内容随安装包固定，模块初始化时加载一次；读不到就是空串（前端不显示公式样式，不影响功能）。
 * 独立于 src/api 路由层：文件系统访问收在静态资源模块里，路由处理器只返回缓存内容。
 */
const DIR = path.dirname(fileURLToPath(import.meta.url))

function loadKatexCssOnce() {
  try {
    // 优先读取随插件分发的自包含样式：DSH 安装副本没有 node_modules/katex，不能再依赖运行时查找。
    const bundled = path.join(DIR, 'assets', 'katex.css')
    if (fs.existsSync(bundled)) {
      const css = fs.readFileSync(bundled, 'utf8')
      if (css.includes('.katex')) return css
    }
  } catch { /* 回退到 node_modules 查找 */ }
  try {
    let dir = DIR
    let dist = ''
    for (let i = 0; i < 8; i++) {
      const cand = path.join(dir, 'node_modules', 'katex', 'dist')
      if (fs.existsSync(path.join(cand, 'katex.min.css'))) { dist = cand; break }
      const up = path.dirname(dir)
      if (up === dir) break
      dir = up
    }
    if (!dist) return ''
    let css = fs.readFileSync(path.join(dist, 'katex.min.css'), 'utf8')
    css = css.replace(/src:url\(fonts\/([A-Za-z0-9_.-]+\.woff2)\) format\("woff2"\)(?:,url\([^)]*\) format\("[^"]*"\))*/g, (all, file) => {
      const fp = path.join(dist, 'fonts', file)
      if (!fs.existsSync(fp)) return all
      return `src:url(data:font/woff2;base64,${fs.readFileSync(fp).toString('base64')}) format("woff2")`
    })
    return css
  } catch { return '' }
}

export const KATEX_CSS = loadKatexCssOnce()