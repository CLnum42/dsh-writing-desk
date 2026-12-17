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

    function toast(message, kind = '') {
      let host = document.getElementById('wd-toasts')
      if (!host) {
        host = h('div', { id: 'wd-toasts', class: 'wd-toasts' })
        document.body.appendChild(host)
      }
      const t = h('div', { class: 'wd-toast ' + kind, title: '点击关闭' }, String(message || ''))
      t.addEventListener('click', () => t.remove())
      host.appendChild(t)
      while (host.children.length > 4) host.firstElementChild.remove()
      setTimeout(() => t.remove(), kind === 'err' ? 6500 : 3800)
    }
