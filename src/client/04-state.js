    /* ───────────────────────── App state ───────────────────────── */

    /**
     * 全部状态按归属分四组，新增字段必须放进其中一组（scripts/client-state-test.mjs 会检查）：
     *   data      —— 服务端数据的本地副本，只在 API 返回后整体替换
     *   ui        —— 视图与用户偏好（部分按项目存在 localStorage）
     *   transient —— 一次交互期间的临时状态，离开项目 / 卸载时清空
     *   cache     —— 懒加载的客户端缓存（笔记全文、文件文本），数据变更时失效
     */
    const S = {
      data: {
        health: null,
        dataDir: '',
        models: [],
        zoteroCollections: null,
        projects: [],
        project: null,
        stats: null,
        refs: [],
        notes: [],
        files: [],
        versions: [],
        outline: [],
        outlineRevision: 0,
      },
      ui: {
        model: null,
        view: 'home',
        mode: 'write',            // 'write' | 'library'
        libTab: 'notes',          // 资料库子页签：notes | files | refs
        leftOpen: true,
        rightOpen: true,
        focusMode: false,
        historyOpen: false,
        matOpen: { note: true, file: true, ref: true },
        nextStepDismissed: false,
        selectedChapterId: null,
        collapsed: {},            // 大纲折叠状态：chapterId -> true
        noteFilter: '',
        fileFilter: '',
        refFilter: '',
        noteKindFilter: 'all',    // 资料库·笔记：all | zotero-note | zotero-annotation | local | unused
        noteSort: 'updated',      // 资料库·笔记：updated | title | page
        noteGroup: true,          // 资料库·笔记：按来源文献分组
        noteCollapsed: {},        // 资料库·笔记：分组折叠状态
        fileSort: 'name',         // 资料库·资料：name | size | updated
        refSort: 'year',          // 资料库·文献：year | yearAsc | title
        versionFilter: 'all',     // 历史版本筛选
        libDetail: null,          // 资料库右栏正在阅读/编辑的条目：{ kind: 'note'|'file'|'ref', id }
        helperOpen: false,        // 写作模式「写作设定 / AI 辅助」折叠区：默认收起，按项目记住
        dockNote: null,           // 停靠在右栏的笔记 id（边读边写）；null 时右栏显示「本章材料」
        rightWidth: 360,          // 右栏停靠阅读时的宽度（px，可拖动分隔条调整，按项目记住）
        sbPanePinned: null,       // 段落板开关：null 自动（空章节展开规划、有正文收起）| true 手动展开 | false 手动收起
      },
      transient: {
        ready: false,
        initError: '',
        healthPending: false,
        loadingProject: false,
        matPreview: null,         // { kind: 'note' | 'file' | 'ref', id }
        peek: null,               // 写作模式速读抽屉：{ kind: 'note', id, list: [noteId] }（只读查阅，不改稿）
        sbPaneOpen: false,        // 当前章节段落板实际展开状态（按 sbPanePinned 或正文有无自动判定；切章时重算）
        sbBarOpen: true,          // 窄窗口段落条是否展开
        sbCardId: null,           // 正文视图里当前选中的段落卡 id（显示要点与依据详情）
        caret: null,              // { chapterId, start, end } 上次记录的光标位置
        picker: null,             // 输入 [[ 时的引用选择器状态
        aiInstruction: '',        // 生成 / 续写 / 修订共用的内联指令
        noteSel: new Set(),       // 资料库·笔记：多选
        fileSel: new Set(),       // 资料库·资料：多选
        dragChapterId: null,      // 大纲拖拽中的章节 id
        preview: null,            // AI 结果预览
        sel: null,                // 正文选区
        run: null,                // 全文生成进度
        abort: null,              // 当前 AI 请求的 AbortController
        saveState: 'saved',
        lastSavedAt: null,
        importProgress: null,
        _importingFiles: false,
        _importingNotes: false,
        _syncingRefs: false,
        versionPicks: [],
      },
      cache: {
        fileText: {},             // fileId -> 提取出的文本（懒加载）
        noteFull: {},             // noteId -> 笔记全文（列表里只有 120 字预览）
      },
    }

    let rootEl = null
    let disposed = false
    let saveTimer = null
    let saveDirty = false
    let toastTimer = null
    const modalStack = []
    const els = {}

    function modelValue(m) {
      return m ? `${m.provider}\u0000${m.model}` : ''
    }

    function currentModel() {
      return S.ui.model
    }

    function requireModel() {
      if (S.ui.model && S.ui.model.provider && S.ui.model.model) return true
      toast('请先在右上角选择一个模型（用于 AI 生成与修订）', 'warn')
      return false
    }

    const TOAST_MS = { err: 6500, warn: 5200 }

    /** 通知容器（toast 与进度通知共用，不重复创建）。 */
    function toastHost() {
      let host = document.getElementById('wd-toasts')
      if (!host) {
        host = h('div', { id: 'wd-toasts', class: 'wd-toasts', role: 'status', 'aria-live': 'polite' })
        document.body.appendChild(host)
      }
      return host
    }

    /**
     * 通知。opts.action = { label, onClick } 时附带操作按钮（点击后默认收起提示，action.dismiss=false 可保留）；
     * opts.sticky 时不自动消失；opts.duration 覆盖停留时长。带操作或常驻的提示只能通过「×」关闭。
     */
    function toast(message, kind = '', opts = {}) {
      const o = opts || {}
      const host = toastHost()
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
      const host = toastHost()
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
