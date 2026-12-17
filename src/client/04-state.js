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
      leftTab: 'notes',
      noteFilter: '',
      fileFilter: '',
      refFilter: '',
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
    let modalEl = null
    let modalEscHandler = null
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
      const t = h('div', { class: 'wd-toast ' + kind }, String(message || ''))
      host.appendChild(t)
      setTimeout(() => t.remove(), kind === 'err' ? 5200 : 3200)
    }
