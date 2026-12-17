    /* ───────────────────────── App state ───────────────────────── */

    const S = {
      ready: false,
      initError: '',
      health: null,
      healthPending: false,
      dataDir: '',
      models: [],
      model: null,
      zoteroCollections: null,
      view: 'home',
      projects: [],
      project: null,
      stats: null,
      refs: [],
      notes: [],
      files: [],
      versions: [],
      outline: [],
      outlineRevision: 0,
      selectedChapterId: null,
      collapsed: {},
      mode: 'write',            // 'write' | 'library'
      libTab: 'notes',          // library sub-tab: notes | files | refs
      leftOpen: true,
      rightOpen: true,
      focusMode: false,
      historyOpen: false,
      matPreview: null,         // { kind: 'note' | 'file' | 'ref', id }
      matOpen: { note: true, file: true, ref: true },
      fileText: {},             // fileId -> extracted text (lazy)
      noteFull: {},             // noteId -> full note (lazy; the list only carries 120-char previews)
      caret: null,              // { chapterId, start, end } last known caret in the draft
      picker: null,             // cite picker state while typing [[
      aiInstruction: '',        // inline instruction shared by generate / continue / revise
      nextStepDismissed: false,
      noteFilter: '',
      fileFilter: '',
      refFilter: '',
      noteKindFilter: 'all',     // 资料库·笔记：all | zotero-note | zotero-annotation | local | unused
      noteSort: 'updated',       // 资料库·笔记：updated | title | page
      noteGroup: true,           // 资料库·笔记：按来源文献分组
      noteCollapsed: {},         // 资料库·笔记：分组折叠状态
      noteSel: new Set(),        // 资料库·笔记：多选
      fileSort: 'name',          // 资料库·资料：name | size | updated
      fileSel: new Set(),        // 资料库·资料：多选
      refSort: 'year',           // 资料库·文献：year | yearAsc | title
      dragChapterId: null,       // 大纲拖拽中的章节 id
      noteDraftTags: {},
      preview: null,
      sel: null,
      run: null,
      saveState: 'saved',
      lastSavedAt: null,
      loadingProject: false,
      importProgress: null,
      _importingFiles: false,
    }

    let rootEl = null
    let disposed = false
    let saveTimer = null
    let saveInFlight = false
    let saveDirty = false
    let toastTimer = null
    const modalStack = []
    const els = {}

    function modelValue(m) {
      return m ? `${m.provider}\u0000${m.model}` : ''
    }

    function currentModel() {
      return S.model
    }

    function requireModel() {
      if (S.model && S.model.provider && S.model.model) return true
      toast('请先在右上角选择一个模型（用于 AI 生成与修订）', 'warn')
      return false
    }

    const TOAST_MS = { err: 6500, warn: 5200 }

    /**
     * 通知。opts.action = { label, onClick } 时附带操作按钮（点击后默认收起提示，action.dismiss=false 可保留）；
     * opts.sticky 时不自动消失；opts.duration 覆盖停留时长。带操作或常驻的提示只能通过「×」关闭。
     */
    function toast(message, kind = '', opts = {}) {
      const o = opts || {}
      let host = document.getElementById('wd-toasts')
      if (!host) {
        host = h('div', { id: 'wd-toasts', class: 'wd-toasts', role: 'status', 'aria-live': 'polite' })
        document.body.appendChild(host)
      }
      const action = o.action && typeof o.action.onClick === 'function' ? o.action : null
      const interactive = Boolean(action) || o.sticky === true
      const t = h('div', {
        class: 'wd-toast ' + (kind || '') + (interactive ? ' wd-toast-interactive' : ''),
        title: interactive ? null : '点击关闭',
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
        interactive ? h('button', { class: 'wd-toast-close', type: 'button', title: '关闭', 'aria-label': '关闭通知', onClick: e => { e.stopPropagation(); t.remove() } }, '×') : null,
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
    function progressToast({ title, onCancel, cancelLabel = '取消' } = {}) {
      let host = document.getElementById('wd-toasts')
      if (!host) {
        host = h('div', { id: 'wd-toasts', class: 'wd-toasts', role: 'status', 'aria-live': 'polite' })
        document.body.appendChild(host)
      }
      const msg = h('div', { class: 'wd-toast-msg' }, title || '处理中…')
      const fill = h('i')
      const track = h('div', { class: 'wd-toast-bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': '0' }, fill)
      const btn = onCancel ? h('button', {
        class: 'wd-toast-btn',
        type: 'button',
        onClick: () => {
          if (btn.disabled) return
          btn.disabled = true
          btn.textContent = '正在取消…'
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
