    function toast(message, kind = '', opts = {}) {
      const o = opts || {}
      const host = toastHost()
      const action = o.action && typeof o.action.onClick === 'function' ? o.action : null
      const interactive = Boolean(action) || o.sticky === true
      const t = h('div', {
        class: 'wd-toast ' + (kind || '') + (interactive ? ' wd-toast-interactive' : ''),
        title: interactive ? null : tr('common.clickClose'),
        role: kind === 'err' ? 'alert' : null,
      },
        h('div', { class: 'wd-toast-msg' }, String(message || '')),
        action ? h('button', {
          class: 'wd-toast-btn',
          type: 'button',
          onClick: e => {
            e.stopPropagation()
            try { action.onClick() } finally { if (action.dismiss !== false) t.remove() }
          },
        }, action.label) : null,
        interactive ? h('button', { class: 'wd-toast-close', type: 'button', title: tr('modal.close'), 'aria-label': tr('common.closeNotification'), onClick: e => { e.stopPropagation(); t.remove() } }, '×') : null,
      )
      if (!interactive) t.addEventListener('click', () => t.remove())
      host.appendChild(t)
      while (host.children.length > 4) host.firstElementChild.remove()
      if (o.sticky !== true) {
        setTimeout(() => t.remove(), typeof o.duration === 'number' ? o.duration : (TOAST_MS[kind] || 3800))
      }
      return t
    }

    /**
     * 长任务进度通知：update(done, total, text) 刷新进度；finish(message, kind, opts) 收起并换成结果提示；
     * onCancel 给出时显示取消按钮。调用方在 finally 里用 dismiss() 兜底，避免异常时残留。
     */
    function progressToast({ title, onCancel, cancelLabel = tr('common.cancel') } = {}) {
      const host = toastHost()
      const msg = h('div', { class: 'wd-toast-msg' }, title || tr('awsp.working'))
      const fill = h('i')
      const track = h('div', { class: 'wd-toast-bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': '0' }, fill)
      const btn = onCancel ? h('button', {
        class: 'wd-toast-btn',
        type: 'button',
        onClick: () => {
          if (btn.disabled) return
          btn.disabled = true
          btn.textContent = tr('lib.file.cancelling')
          try { onCancel() } catch { /* ignore */ }
        },
      }, cancelLabel) : null
      const el = h('div', { class: 'wd-toast wd-toast-progress' }, msg, btn, track)
      host.appendChild(el)
      while (host.children.length > 4) host.firstElementChild.remove()
      let closed = false
      return {
        update(done, total, text) {
          if (closed) return
          if (text) msg.textContent = text
          const pct = total > 0 ? Math.max(0, Math.min(100, Math.round(done / total * 100))) : 0
          fill.style.width = pct + '%'
          track.setAttribute('aria-valuenow', String(pct))
        },
        finish(message, kind = '', opts = {}) {
          if (closed) return
          closed = true
          el.remove()
          toast(message, kind, opts)
        },
        dismiss() {
          if (closed) return
          closed = true
          el.remove()
        },
      }
    }
