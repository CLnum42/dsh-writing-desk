    /* ───────────────────────── modal system (stackable, with unsaved-input guard) ───────────────────────── */

    const FOCUSABLE_SEL = 'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'

    function topModal() {
      return modalStack.length ? modalStack[modalStack.length - 1] : null
    }

    let modalSeq = 0

    /** 弹窗打开期间把应用主体和下层弹窗设为 inert：读屏与 Tab 都进不到背景里。 */
    function syncModalInert() {
      const top = topModal()
      const root = rootEl || null
      if (root) {
        if (top) root.setAttribute('inert', '')
        else root.removeAttribute('inert')
      }
      for (const m of modalStack) {
        if (top && m !== top) m.overlay.setAttribute('inert', '')
        else m.overlay.removeAttribute('inert')
      }
    }

    function popModal(m, silent = false) {
      const idx = modalStack.indexOf(m)
      if (idx < 0) return
      modalStack.splice(idx, 1)
      document.removeEventListener('keydown', m.keyHandler, true)
      m.overlay.remove()
      syncModalInert()
      if (m.prevFocus && document.contains(m.prevFocus)) {
        try { m.prevFocus.focus({ preventScroll: true }) } catch { /* ignore */ }
      }
      if (!silent && typeof m.onClose === 'function') m.onClose()
    }

    function closeAllModals() {
      while (modalStack.length) popModal(modalStack[modalStack.length - 1], true)
    }

    /** Close the top modal. `silent` skips the unsaved-input guard and the onClose callback. */
    function closeModal(silent = false) {
      const m = topModal()
      if (!m) return
      if (!silent && m.guard && m.dirty) {
        confirmDialog({
          title: '放弃未保存的修改？',
          message: '当前内容尚未保存，关闭后会丢失。',
          confirmText: '放弃修改',
          cancelText: '继续编辑',
          danger: true,
        }).then(ok => { if (ok && modalStack.includes(m)) popModal(m) })
        return
      }
      popModal(m, silent)
    }

    /**
     * Open a modal on top of any existing ones.
     * `guard: true` asks for confirmation before closing when the user has typed/changed something.
     */
    function showModal({ title, content, footer, width = 640, onClose, guard = false }) {
      const titleId = 'wd-modal-title-' + (++modalSeq)
      const overlay = h('div', {
        class: 'wd-overlay',
        style: { zIndex: String(10050 + modalStack.length * 2) },
        onMousedown: e => { if (e.target === overlay) closeModal() },
      },
        h('div', { class: 'wd-modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId, tabindex: '-1', style: { width: width + 'px' } },
          h('div', { class: 'wd-modal-head' },
            h('div', { class: 'wd-modal-title', id: titleId }, title),
            h('button', { class: 'wd-iconbtn', html: ICONS.close, title: tr('关闭'), 'aria-label': tr('关闭'), onClick: () => closeModal() }),
          ),
          h('div', { class: 'wd-modal-body' }, content),
          footer ? h('div', { class: 'wd-modal-foot' }, footer) : null,
        ),
      )
      const entry = { overlay, onClose, guard, dirty: false, keyHandler: null, prevFocus: document.activeElement }
      entry.keyHandler = e => {
        if (topModal() !== entry) return
        if (e.key === 'Escape') {
          e.stopPropagation()
          e.preventDefault()
          closeModal()
          return
        }
        if (e.key !== 'Tab') return
        const focusables = [...overlay.querySelectorAll(FOCUSABLE_SEL)].filter(el => el.offsetParent !== null)
        if (!focusables.length) return
        const first = focusables[0]
        const last = focusables[focusables.length - 1]
        if (e.shiftKey && (document.activeElement === first || !overlay.contains(document.activeElement))) {
          e.preventDefault()
          last.focus()
        } else if (!e.shiftKey && (document.activeElement === last || !overlay.contains(document.activeElement))) {
          e.preventDefault()
          first.focus()
        }
      }
      if (guard) {
        const mark = e => {
          const t = e.target
          if (t && t.closest && t.closest('.wd-modal-body') && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) entry.dirty = true
        }
        overlay.addEventListener('input', mark, true)
        overlay.addEventListener('change', mark, true)
      }
      if (typeof applyI18nDom === 'function') applyI18nDom(overlay)
      document.body.appendChild(overlay)
      modalStack.push(entry)
      document.addEventListener('keydown', entry.keyHandler, true)
      syncModalInert()
      // 初始焦点：正文里第一个可聚焦控件，其次是底部按钮，最后才是关闭按钮。
      // 底部第一个按钮若是危险操作（如「恢复此版本」「删除」），跳过它落到下一个安全按钮 / 关闭按钮——
      // 这些按钮都有确认框兜底，但默认焦点不该停在破坏性操作上。
      const focusables = [...overlay.querySelectorAll(FOCUSABLE_SEL)].filter(el => el.offsetParent !== null)
      const safe = el => !el.classList.contains('wd-btn-danger')
      const init = focusables.find(el => el.closest('.wd-modal-body'))
        || focusables.find(el => el.closest('.wd-modal-foot') && safe(el))
        || focusables.find(safe)
        || focusables[0]
      if (init) { try { init.focus({ preventScroll: true }) } catch { /* ignore */ } }
      return overlay
    }

    function confirmDialog({ title, message, confirmText = tr('确定'), cancelText = tr('取消'), danger = false }) {
      return new Promise(resolve => {
        let settled = false
        // `close` is false when the dialog was already popped by Esc / overlay click (onClose path).
        const finish = (v, close = true) => {
          if (settled) return
          settled = true
          if (close) closeModal(true)
          resolve(v)
        }
        showModal({
          title,
          width: 440,
          onClose: () => finish(false, false),
          content: h('div', { class: 'wd-dialog-text' }, message),
          footer: [
            h('button', { class: 'wd-btn', onClick: () => finish(false) }, cancelText),
            h('button', { class: 'wd-btn ' + (danger ? 'wd-btn-danger' : 'wd-btn-primary'), onClick: () => finish(true) }, confirmText),
          ],
        })
      })
    }

    /**
 * 高风险操作确认：必须原样输入 expected（如项目名 / 「永久删除」）才能确认。
 * 返回 Promise<boolean>。输入不匹配时确认按钮保持禁用，避免一次回车误删。
 */
function confirmTypedDialog({ title, message, expected, confirmText = tr('确认'), cancelText = tr('取消'), danger = true, hint = '' }) {
  return new Promise(resolve => {
    let settled = false
    const finish = (v, close = true) => {
      if (settled) return
      settled = true
      if (close) closeModal(true)
      resolve(v)
    }
    const input = h('input', { class: 'wd-input', placeholder: '请输入：' + expected, style: { width: '100%' } })
    const okBtn = h('button', { class: 'wd-btn ' + (danger ? 'wd-btn-danger' : 'wd-btn-primary'), disabled: true, onClick: () => {
      if (input.value.trim() !== expected) return
      finish(true)
    } }, confirmText)
    input.addEventListener('input', () => { okBtn.disabled = input.value.trim() !== expected })
    input.addEventListener('keydown', e => { if (e.key === 'Enter' && !okBtn.disabled) { e.preventDefault(); finish(true) } })
    showModal({
      title,
      width: 460,
      onClose: () => finish(false, false),
      content: h('div', null,
        h('div', { class: 'wd-dialog-text' }, message),
        h('div', { class: 'wd-form-row', style: { marginTop: '12px' } },
          h('label', null, '请输入「' + expected + '」以确认'),
          input,
          hint ? h('div', { class: 'wd-form-hint' }, hint) : null,
        ),
      ),
      footer: [
        h('button', { class: 'wd-btn', onClick: () => finish(false) }, cancelText),
        okBtn,
      ],
    })
    setTimeout(() => input.focus(), 30)
  })
}

function promptDialog({ title, label, placeholder = '', defaultValue = '', quick = [], multiline = true, confirmText = tr('确定') }) {
      return new Promise(resolve => {
        let settled = false
        const finish = (v, close = true) => {
          if (settled) return
          settled = true
          if (close) closeModal(true)
          resolve(v)
        }
        const input = multiline
          ? h('textarea', { class: 'wd-textarea', rows: 3, placeholder, style: { width: '100%' } })
          : h('input', { class: 'wd-input', placeholder, style: { width: '100%' } })
        input.value = defaultValue || ''
        const quickRow = quick.length
          ? h('div', { class: 'wd-chips', style: { marginTop: '8px' } }, quick.map(q =>
              h('button', { class: 'wd-chip', onClick: () => { input.value = q; input.focus() } }, q)))
          : null
        const okBtn = h('button', { class: 'wd-btn wd-btn-primary', onClick: () => finish(input.value.trim()) }, confirmText)
        showModal({
          title,
          width: 520,
          onClose: () => finish(null, false),
          content: h('div', null,
            h('div', { class: 'wd-form-row' },
              h('label', null, label),
              input,
              quickRow,
            ),
          ),
          footer: [
            h('button', { class: 'wd-btn', onClick: () => finish(null) }, tr('取消')),
            okBtn,
          ],
        })
        setTimeout(() => input.focus(), 30)
      })
    }
