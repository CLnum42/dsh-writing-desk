/* 编辑器 IIFE 与主闭包之间的轻量翻译桥：主闭包注入 tr，避免 esbuild 内嵌第二份 i18n 运行时状态。
 * 未注入（如纯 Node 单测直调 src/editor）时回退到调用方给的固定中文 fallback，保证离线行为与旧版一致。 */
let editorTr = null

export function setEditorTranslator(fn) {
  editorTr = typeof fn === 'function' ? fn : null
}

export function etr(key, vars, zhFallback) {
  if (editorTr) return editorTr(key, vars)
  let out = String(zhFallback != null ? zhFallback : key)
  if (vars) for (const k of Object.keys(vars)) out = out.split(`{${k}}`).join(String(vars[k]))
  return out
}
