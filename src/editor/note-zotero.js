import { etr } from './i18n-bridge.js'
import { PluginKey, Plugin } from 'prosemirror-state'
import { Decoration, DecorationSet } from 'prosemirror-view'
import { planZoteroNoteInline } from '../shared/zotero-note-inline.js'

export const WD_NOTE_ZOTERO_KEY = new PluginKey('wdNoteZotero')

function buildNoteShotWidget(shot, im, opts) {
  const d = typeof document !== 'undefined' ? document : null
  if (!d) return null
  const pageTxt = shot.page ? 'p.' + shot.page : ''
  const wrap = d.createElement('div')
  wrap.setAttribute('contenteditable', 'false')
  if (im && im.exists) {
    const cap = shot.page ? etr('rich.ed.zshotPageCap', { n: shot.page }, 'Zotero 截图 · 第 {n} 页') : etr('rich.ed.zshotCap', null, 'Zotero 截图')
    wrap.className = 'wd-zshot'
    const btn = d.createElement('button')
    btn.type = 'button'
    btn.className = 'wd-zshot-open'
    btn.title = etr('rich.ed.zshotOpenTip', { label: cap }, '点击看大图：' + cap)
    btn.setAttribute('aria-label', etr('rich.ed.zshotViewAria', { label: cap }, '查看大图：' + cap))
    const img = d.createElement('img')
    img.src = opts && typeof opts.shotUrl === 'function' ? opts.shotUrl(im) : ''
    img.alt = cap
    img.draggable = false
    img.decoding = 'async'
    img.loading = 'eager'
    btn.appendChild(img)
    if (pageTxt) { const badge = d.createElement('span'); badge.className = 'wd-shot-page'; badge.textContent = pageTxt; btn.appendChild(badge) }
    const zoom = d.createElement('span'); zoom.className = 'wd-shot-zoom'; zoom.setAttribute('aria-hidden', 'true'); zoom.textContent = etr('rich.ed.zshotZoom', null, '看大图'); btn.appendChild(zoom)
    btn.addEventListener('mousedown', e => { e.preventDefault(); e.stopPropagation() })
    btn.addEventListener('click', e => {
      e.preventDefault(); e.stopPropagation()
      if (opts && typeof opts.onOpenShot === 'function') opts.onOpenShot(shot.imageIndex)
    })
    wrap.appendChild(btn)
    return wrap
  }
  // 本机没找到原图：显示一个可点的提示块，点了直接去 Zotero 对应位置
  wrap.className = 'wd-zshot is-missing'
  const url = im && im.url ? String(im.url) : ''
  const box = d.createElement(url ? 'button' : 'div')
  if (url) box.type = 'button'
  box.className = 'wd-zshot-miss'
  box.textContent = (pageTxt ? etr('rich.ed.zshotPageMissing', { page: pageTxt }, pageTxt + ' 截图未找到') : etr('rich.ed.zshotMissing', null, 'Zotero 截图未找到')) + (url ? etr('rich.ed.zshotViewInZoteroSuffix', null, ' · 在 Zotero 中查看') : '')
  if (url) {
    box.title = etr('rich.ed.zshotMissingTip', null, '本机 Zotero 数据目录里没找到这张截图的原图；点击在 Zotero 中打开对应位置')
    box.addEventListener('mousedown', e => { e.preventDefault(); e.stopPropagation() })
    box.addEventListener('click', e => {
      e.preventDefault(); e.stopPropagation()
      if (opts && typeof opts.onOpenCite === 'function') opts.onOpenCite(url)
    })
  }
  wrap.appendChild(box)
  return wrap
}

export function noteZoteroPlugin(holder, opts) {
  const buildSet = doc => {
    if (!holder || !holder.data) return null
    let plan
    try { plan = planZoteroNoteInline(doc.toJSON(), holder.data) } catch { return null }
    const images = Array.isArray(holder.data.images) ? holder.data.images : []
    const decos = []
    for (const s of plan.shots) {
      const im = images[s.imageIndex] || { exists: !!s.exists, page: s.page }
      try { if (s.from < s.to) decos.push(Decoration.inline(s.from, s.to, { class: 'wd-zph-hide' })) } catch { /* ignore */ }
      try {
        const widget = buildNoteShotWidget(s, im, opts)
        if (widget) decos.push(Decoration.widget(s.pos, widget, { side: -1, stopEvent: () => true, ignoreSelection: true, key: 'wdzshot-' + s.imageIndex }))
      } catch { /* ignore */ }
    }
    for (const c of plan.cites) {
      try {
        decos.push(Decoration.inline(c.from, c.to, {
          class: 'wd-zcite',
          'data-zurl': c.url,
          title: c.page ? etr('rich.ed.openZoteroAtPage', { n: c.page }, '在 Zotero 中打开第 ' + c.page + ' 页') : etr('rich.ed.openZoteroOriginal', null, '在 Zotero 中打开原文位置'),
          role: 'link',
        }))
      } catch { /* ignore */ }
    }
    try { return decos.length ? DecorationSet.create(doc, decos) : null } catch { return null }
  }
  return new Plugin({
    key: WD_NOTE_ZOTERO_KEY,
    state: {
      init(_cfg, state) { return { set: buildSet(state.doc) } },
      apply(tr, prev, _old, newState) {
        const meta = tr.getMeta(WD_NOTE_ZOTERO_KEY)
        if (meta) return { set: buildSet(newState.doc) }
        if (tr.docChanged && prev.set) {
          // 普通编辑（如正文打字）只做位置映射，保留已加载的图片 widget，不重建 DOM、不重新请求图片
          try { return { set: prev.set.map(tr.mapping, tr.doc) } } catch { return { set: buildSet(newState.doc) } }
        }
        return prev
      },
    },
    props: {
      decorations(state) {
        const st = WD_NOTE_ZOTERO_KEY.getState(state)
        return st ? st.set : null
      },
      handleDOMEvents: {
        mousedown(view, event) {
          const t = event && event.target && event.target.closest ? event.target.closest('.wd-zcite') : null
          if (!t || (typeof event.button === 'number' && event.button !== 0)) return false
          if (event.preventDefault) event.preventDefault()
          return true
        },
        click(view, event) {
          const t = event && event.target && event.target.closest ? event.target.closest('.wd-zcite') : null
          if (!t) return false
          if (event.preventDefault) event.preventDefault()
          if (event.stopPropagation) event.stopPropagation()
          const url = t.getAttribute('data-zurl')
          if (url && opts && typeof opts.onOpenCite === 'function') { try { opts.onOpenCite(url) } catch { /* ignore */ } }
          return true
        },
      },
    },
  })
}
