    /* ───────────────────────── bootstrap & project loading ───────────────────────── */

    function normalizeModels(list) {
      if (!Array.isArray(list)) return []
      return list.filter(m => m && typeof m.provider === 'string' && typeof m.model === 'string' && m.provider && m.model)
    }

    function chooseModel(models) {
      try {
        const saved = JSON.parse(localStorage.getItem(MODEL_KEY) || 'null')
        if (saved && models.some(m => m.provider === saved.provider && m.model === saved.model)) return saved
      } catch { /* ignore */ }
      if (!models.length) return null
      // prefer deepseek provider if present
      const pref = models.find(m => /deepseek/i.test(m.provider)) || models.find(m => /deepseek/i.test(m.model)) || models[0]
      return { provider: pref.provider, model: pref.model }
    }

    async function bootstrap() {
      // 1) 先用缓存，保证界面尽快可用（模型列表与 Zotero 状态都在后台刷新）
      try {
        const cached = normalizeModels(JSON.parse(localStorage.getItem(MODELS_CACHE_KEY) || '[]'))
        if (cached.length) {
          S.models = cached
          S.model = chooseModel(cached)
        }
      } catch { /* ignore */ }
      S.healthPending = true

      const healthPromise = api('/health', { timeout: 6000 })
        .then(h => { if (!disposed) S.health = h })
        .catch(e => {
          if (!disposed) S.health = { ok: false, zotero: false, error: e && e.name === 'TimeoutError' ? '连接超时' : (e && e.message) || '连接失败' }
        })
        .finally(() => {
          if (disposed) return
          S.healthPending = false
          if (S.ready) render()
        })

      const modelsPromise = api('/models', { timeout: 8000 })
        .then(r => {
          if (disposed) return
          const models = normalizeModels(r && r.models)
          if (!models.length) return
          S.models = models
          try { localStorage.setItem(MODELS_CACHE_KEY, JSON.stringify(models)) } catch { /* ignore */ }
          if (!S.model || !models.some(m => m.provider === S.model.provider && m.model === S.model.model)) S.model = chooseModel(models)
          if (S.ready) render()
        })
        .catch(() => { /* 模型列表读取失败不阻塞界面；保留缓存或显示无可用模型 */ })

      // 2) 只等待本地项目列表（纯本地读取，毫秒级）即可渲染
      try {
        const r = await api('/projects', { timeout: 8000 })
        if (disposed) return
        S.projects = (r && r.projects) || []
        S.dataDir = (r && r.dataDir) || ''
        S.ready = true
        render()
      } catch (e) {
        if (disposed) return
        S.initError = e && e.name === 'TimeoutError' ? '加载超时，请点击「刷新」重试' : (e && e.message) || '加载失败'
        S.ready = true
        render()
      }
      await Promise.allSettled([healthPromise, modelsPromise])
    }

    async function loadProjects() {
      try {
        const r = await api('/projects')
        S.projects = r.projects || []
        render()
      } catch (e) { toast(e.message, 'err') }
    }

    async function selectProject(id) {
      if (!id) return
      S.loadingProject = true
      S.preview = null
      S.run = null
      S.sel = null
      saveDirty = false
      render()
      try {
        const [pr, refs, notes, files, versions, outline] = await Promise.all([
          api(`/projects/${id}`),
          api(`/projects/${id}/refs`),
          api(`/projects/${id}/notes?summary=1`),
          api(`/projects/${id}/files`),
          api(`/projects/${id}/versions`),
          api(`/projects/${id}/outline`),
        ])
        if (disposed) return
        S.project = pr.project
        S.stats = pr.stats
        S.refs = refs.refs || []
        S.notes = notes.notes || []
        S.files = files.files || []
        S.versions = versions.versions || []
        S.outline = outline.chapters || []
        S.outlineRevision = typeof outline.revision === 'number' ? outline.revision : (typeof S.project.outlineRevision === 'number' ? S.project.outlineRevision : 0)
        S.view = 'project'
        S.loadingProject = false
        S.collapsed = {}
        S.preview = null
        S.run = null
        S.sel = null
        S.saveState = 'saved'
        S.lastSavedAt = S.project.updatedAt || null
        if (S.project.model && S.project.model.provider && S.project.model.model) {
          S.model = { ...S.project.model }
          try { localStorage.setItem(MODEL_KEY, JSON.stringify(S.model)) } catch { /* ignore */ }
        }
        const flat = flatten(S.outline)
        S.selectedChapterId = flat.length ? flat[0].node.id : null
        S.historyOpen = false
        S.matPreview = null
        S.matOpen = { note: true, file: true, ref: true }
        S.fileText = {}
        S.noteFull = {}
        S.caret = null
        S.picker = null
        S.aiInstruction = ''
        S.noteFilter = ''
        S.fileFilter = ''
        S.refFilter = ''
        S.noteKindFilter = 'all'
        S.noteSort = 'updated'
        S.noteGroup = true
        S.noteCollapsed = {}
        S.noteSel = new Set()
        S.fileSort = 'name'
        S.fileSel = new Set()
        S.refSort = 'year'
        S.dragChapterId = null
        loadUiPrefs()
        render()
      } catch (e) {
        S.loadingProject = false
        S.view = 'home'
        render()
        toast('打开项目失败：' + e.message, 'err')
      }
    }

    function backHome() {
      flushSave()
      S.view = 'home'
      S.project = null
      S.preview = null
      S.run = null
      S.sel = null
      render()
      loadProjects()
    }
