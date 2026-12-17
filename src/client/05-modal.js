    /* ───────────────────────── modal system ───────────────────────── */

    function showModal({ title, content, footer, width = 640, onClose }) {
      closeModal(true)
      const overlay = h('div', {
        class: 'wd-overlay',
        onMousedown: e => { if (e.target === overlay) closeModal() },
      },
        h('div', { class: 'wd-modal', style: { width: width + 'px' } },
          h('div', { class: 'wd-modal-head' },
            h('div', { class: 'wd-modal-title' }, title),
            h('button', { class: 'wd-iconbtn', html: ICONS.close, title: '关闭', onClick: () => closeModal() }),
          ),
          h('div', { class: 'wd-modal-body' }, content),
          footer ? h('div', { class: 'wd-modal-foot' }, footer) : null,
        ),
      )
      document.body.appendChild(overlay)
      modalEl = { overlay, onClose }
      modalEscHandler = e => { if (e.key === 'Escape') { e.stopPropagation(); closeModal() } }
      document.addEventListener('keydown', modalEscHandler, true)
      return overlay
    }

    function closeModal(silent = false) {
      if (!modalEl) return
      const m = modalEl
      modalEl = null
      if (modalEscHandler) { document.removeEventListener('keydown', modalEscHandler, true); modalEscHandler = null }
      m.overlay.remove()
      if (!silent && typeof m.onClose === 'function') m.onClose()
    }

    function confirmDialog({ title, message, confirmText = '确定', cancelText = '取消', danger = false }) {
      return new Promise(resolve => {
        let settled = false
        const finish = v => {
          if (settled) return
          settled = true
          closeModal(true)
          resolve(v)
        }
        showModal({
          title,
          width: 440,
          onClose: () => finish(false),
          content: h('div', { class: 'wd-dialog-text' }, message),
          footer: [
            h('button', { class: 'wd-btn', onClick: () => finish(false) }, cancelText),
            h('button', { class: 'wd-btn ' + (danger ? 'wd-btn-danger' : 'wd-btn-primary'), onClick: () => finish(true) }, confirmText),
          ],
        })
      })
    }

    function promptDialog({ title, label, placeholder = '', defaultValue = '', quick = [], multiline = true, confirmText = '确定' }) {
      return new Promise(resolve => {
        let settled = false
        const finish = v => {
          if (settled) return
          settled = true
          closeModal(true)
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
        showModal({
          title,
          width: 520,
          onClose: () => finish(null),
          content: h('div', null,
            h('div', { class: 'wd-form-row' },
              h('label', null, label),
              input,
              quickRow,
            ),
          ),
          footer: [
            h('button', { class: 'wd-btn', onClick: () => finish(null) }, '取消'),
            h('button', { class: 'wd-btn wd-btn-primary', onClick: () => finish(input.value.trim()) }, confirmText),
          ],
        })
        setTimeout(() => input.focus(), 30)
      })
    }
