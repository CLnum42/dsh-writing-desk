    /* ───────────────────────── modal system (stackable, with unsaved-input guard) ───────────────────────── */

    const FOCUSABLE_SEL = 'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'

    function topModal() {
      return modalStack.length ? modalStack[modalStack.length - 1] : null
    }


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
      if (!silent && m.guard && m.dirty && (!(typeof m.isDirty === 'function') || m.isDirty())) {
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
      const titleId = 'wd-modal-title-' + (++S.transient.modalSeq)
      const overlay = h('div', {
        class: 'wd-overlay',
        style: { zIndex: String(WD_Z.modal + modalStack.length * 2) },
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
        if (e.key === 'Escape' && !e.isComposing) {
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
        // 4.2 脏检查按「当前值 vs 打开时初值」：输入后删空回到原值不算脏；打开后新增的控件保守视为脏
        const fieldState = el => {
          const t = String(el.type || '').toLowerCase()
          if (t === 'checkbox' || t === 'radio') return el.checked ? '1' : '0'
          return String(el.value == null ? '' : el.value)
        }
        const controlsIn = () => Array.from(overlay.querySelectorAll('.wd-modal-body input, .wd-modal-body textarea, .wd-modal-body select'))
        const baseline = new Map()
        try { for (const el of controlsIn()) baseline.set(el, fieldState(el)) } catch { /* ignore */ }
        entry.isDirty = () => {
          try {
            for (const el of controlsIn()) {
              if (!baseline.has(el)) return true
              if (fieldState(el) !== baseline.get(el)) return true
            }
            return false
          } catch { return true }
        }
        const mark = e => {
          const t = e.target
          if (t && t.closest && t.closest('.wd-modal-body') && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) entry.dirty = true
        }
        overlay.addEventListener('input', mark, true)
        overlay.addEventListener('change', mark, true)
      }
      applyI18nDom(overlay)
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

    /** 修订历史原因文案（笔记 / 章节共用）。 */
    function revisionReasonLabel(reason) {
      return ({ 'before-edit': '修改前', 'before-restore': '恢复前留档', auto: '自动保存' })[reason] || reason || '自动'
    }

    /**
     * 通用修订历史弹窗（笔记 / 章节共用）：列表、自动选中首条、activeId 竞态守卫、
     * 详情读取与错误态、恢复前二次确认与恢复后回调。差异都由 spec 提供。
     */
    async function openRevisionHistoryModal(spec) {
      const pid = S.data.project && S.data.project.id
      const targetId = spec.id
      if (!pid || !targetId) return
      if (typeof spec.beforeOpen === 'function') { try { await spec.beforeOpen() } catch { /* ignore */ } }
      let entries = []
      try {
        const r = await spec.fetchList(pid, targetId)
        entries = (r && r.entries) || []
      } catch (e) {
        toast(e.message || spec.loadFailText, 'err')
        return
      }
      const listEl = h('div', { class: 'wd-hist-list' })
      const detailEl = h('div', { class: 'wd-hist-detail' }, h('div', { class: 'wd-form-hint' }, entries.length ? '在左侧选择一条修订查看内容。' : spec.emptyHint))
      let activeId = ''
      const restoreEntry = async entry => {
        const ok = await confirmDialog({
          title: spec.confirmTitle,
          message: spec.confirmMessage(entry),
          confirmText: '恢复到这个版本',
        })
        if (!ok) return
        try {
          // 恢复前必须把本地未落盘的草稿先存掉；返回 false 表示保存失败，必须中止恢复
          if (typeof spec.beforeRestore === 'function') {
            const ready = await spec.beforeRestore()
            if (ready === false) throw new Error('当前内容尚未保存成功，已中止恢复；请先处理保存问题')
          }
          const r = await spec.restore(pid, targetId, entry.entryId)
          if (typeof spec.onRestored === 'function') spec.onRestored(r, entry, pid)
          toast(r && r.previousSaved ? '已恢复到该版本；恢复前的内容已自动留档' : '当前内容与该版本一致')
          try { closeModal(true) } catch { /* ignore */ }
        } catch (e) {
          toast(e.message || '恢复失败', 'err')
        }
      }
      const selectEntry = async entry => {
        activeId = entry.entryId
        for (const ch of Array.from(listEl.children || [])) ch.classList.toggle('is-active', ch.dataset && ch.dataset.entryId === activeId)
        detailEl.innerHTML = ''
        detailEl.appendChild(h('div', { class: 'wd-form-hint' }, '读取中…'))
        try {
          const r = await spec.fetchEntry(pid, targetId, entry.entryId)
          const data = (r && r.entry && r.entry.data) || {}
          if (activeId !== entry.entryId) return
          detailEl.innerHTML = ''
          const bodyText = spec.detailBody(data)
          detailEl.appendChild(h('div', { class: 'wd-hist-detail-head' },
            h('div', null,
              h('div', { class: 'wd-hist-detail-title' }, spec.detailTitle(data, entry)),
              h('div', { class: 'wd-hist-detail-meta' }, `${fmtTime(entry.savedAt)} · ${revisionReasonLabel(entry.reason)}` + spec.detailMeta(data, entry)),
            ),
            h('button', { class: 'wd-btn wd-btn-primary wd-btn-sm wd-hist-restore-btn', type: 'button', onClick: () => restoreEntry(entry) }, '恢复到这个版本'),
          ))
          detailEl.appendChild(h('pre', { class: 'wd-hist-pre' }, bodyText || spec.emptyText))
        } catch (e) {
          detailEl.innerHTML = ''
          detailEl.appendChild(h('div', { class: 'wd-err-text' }, e.message || '读取失败'))
        }
      }
      if (entries.length) {
        for (const entry of entries) {
          listEl.appendChild(h('button', {
            class: 'wd-hist-item', type: 'button', dataset: { entryId: entry.entryId },
            title: entry.preview || '',
            onClick: () => selectEntry(entry),
          },
            h('div', { class: 'wd-hist-item-t' }, spec.entryTitle(entry)),
            h('div', { class: 'wd-hist-item-m' }, `${fmtTime(entry.savedAt)} · ${revisionReasonLabel(entry.reason)}` + spec.listMeta(entry)),
            h('div', { class: 'wd-hist-item-p' }, entry.preview || '（空）'),
          ))
        }
      }
      showModal({
        title: spec.title,
        width: 760,
        content: h('div', { class: 'wd-hist-wrap' },
          h('div', { class: 'wd-data-sub' }, spec.subtitle),
          entries.length ? h('div', { class: 'wd-hist-cols' }, listEl, detailEl) : detailEl,
        ),
        footer: [h('button', { class: 'wd-btn', onClick: () => closeModal() }, '知道了')],
      })
      if (entries.length) selectEntry(entries[0])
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
    input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing && !okBtn.disabled) { e.preventDefault(); finish(true) } })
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

function promptDialog({ title, label, placeholder = '', defaultValue = '', quick = [], multiline = true, confirmText = tr('确定'), maxLength = 0 }) {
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
        // 4.5：可选字数上限（maxLength > 0 时显示 x/上限 计数器；超限禁用确认并说明原因）
        if (maxLength > 0) input.setAttribute('maxlength', String(maxLength))
        const countEl = maxLength > 0 ? h('div', { class: 'wd-form-hint wd-char-count', dataset: { charCount: '1' }, role: 'status' }, '') : null
        const quickRow = quick.length
          ? h('div', { class: 'wd-chips', style: { marginTop: '8px' } }, quick.map(q =>
              h('button', { class: 'wd-chip', onClick: () => { input.value = q; paintCount(); input.focus() } }, q)))
          : null
        const okBtn = h('button', { class: 'wd-btn wd-btn-primary', onClick: () => { if (paintCount()) return; finish(input.value.trim()) } }, confirmText)
        const paintCount = () => {
          if (maxLength <= 0) return false
          const len = chapterTitleLen(input.value)
          const over = len > maxLength
          if (countEl) {
            countEl.textContent = over ? `${len}/${maxLength} · 最多 ${maxLength} 字，请缩短后再保存` : `${len}/${maxLength}`
            countEl.classList.toggle('is-over', over)
          }
          okBtn.disabled = over
          if (over) input.classList.add('is-invalid'); else input.classList.remove('is-invalid')
          return over
        }
        if (maxLength > 0) { input.addEventListener('input', () => paintCount()); paintCount() }
        showModal({
          title,
          width: 520,
          onClose: () => finish(null, false),
          content: h('div', null,
            h('div', { class: 'wd-form-row' },
              h('label', null, label),
              input,
              countEl,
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
