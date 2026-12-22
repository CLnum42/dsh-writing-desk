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
      // #16 应用级默认模型：没有上次选择时优先使用
      try {
        const appModel = typeof appPref === 'function' ? appPref('aiDefaultModel', null) : null
        if (appModel && models.some(m => m.provider === appModel.provider && m.model === appModel.model)) return { provider: appModel.provider, model: appModel.model }
      } catch { /* ignore */ }
      if (!models.length) return null
      // prefer deepseek provider if present
      const pref = models.find(m => /deepseek/i.test(m.provider)) || models.find(m => /deepseek/i.test(m.model)) || models[0]
      return { provider: pref.provider, model: pref.model }
    }

    /** P2：备份健康检查（只读、失败静默；首页细条使用，不阻塞写作）。 */
    async function refreshBackupHealth() {
      try {
        const h = await api('/data/health', { timeout: 6000 })
        S.data.backupHealth = h || null
        if (S.transient.ready && !disposed) render()
      } catch { /* 健康检查失败不影响界面 */ }
    }

    async function bootstrap() {
      // 1) 先用缓存，保证界面尽快可用（模型列表与 Zotero 状态都在后台刷新）
      try { if (typeof migrateR6AssistantDefaultOn === 'function') migrateR6AssistantDefaultOn() } catch { /* ignore */ }
      refreshBackupHealth()
      // R1：把本机的「AI 对话历史随项目保存」同步到服务端；升级前已关闭的用户也立即停止任务记录写入内容。
      try {
        if (typeof appPref === 'function') api('/data/settings', { method: 'PATCH', body: { aiRetainChats: appPref('aiRetainChats', true) !== false } }).catch(() => {})
      } catch { /* 同步失败不阻塞启动 */ }
      try {
        const cached = normalizeModels(JSON.parse(localStorage.getItem(MODELS_CACHE_KEY) || '[]'))
        if (cached.length) {
          S.data.models = cached
          S.ui.model = chooseModel(cached)
        }
      } catch { /* ignore */ }
      S.transient.healthPending = true

      const healthPromise = api('/health', { timeout: 6000 })
        .then(h => { if (!disposed) S.data.health = h })
        .catch(e => {
          if (!disposed) S.data.health = { ok: false, zotero: false, error: e && e.name === 'TimeoutError' ? '连接超时' : (e && e.message) || '连接失败' }
        })
        .finally(() => {
          if (disposed) return
          S.transient.healthPending = false
          if (S.transient.ready) render()
        })

      const modelsPromise = api('/models', { timeout: 8000 })
        .then(r => {
          if (disposed) return
          const models = normalizeModels(r && r.models)
          if (!models.length) return
          S.data.models = models
          try { localStorage.setItem(MODELS_CACHE_KEY, JSON.stringify(models)) } catch { /* ignore */ }
          if (!S.ui.model || !models.some(m => m.provider === S.ui.model.provider && m.model === S.ui.model.model)) S.ui.model = chooseModel(models)
          if (S.transient.ready) render()
        })
        .catch(() => { /* 模型列表读取失败不阻塞界面；保留缓存或显示无可用模型 */ })

      // 2) 只等待本地项目列表（纯本地读取，毫秒级）即可渲染
      try {
        const r = await api('/projects', { timeout: 8000 })
        if (disposed) return
        S.data.projects = (r && r.projects) || []
        S.data.dataDir = (r && r.dataDir) || ''
        S.transient.ready = true
        // 卸载后重新挂载：上次留在内存里的项目数据可能已过期，重新拉一遍当前项目再渲染
        if (S.ui.view === 'project' && S.data.project && S.data.project.id) {
          await selectProject(S.data.project.id)
          return
        }
        // #8 启动偏好：默认首页；可选自动打开上次项目。不存在 / 已归档则安全回落到首页
        if (typeof appPref === 'function' && appPref('startup', 'home') === 'lastProject') {
          const lastId = appPref('lastProjectId', '')
          const hit = lastId && (S.data.projects || []).find(p => p.id === lastId && !p.archivedAt)
          if (hit) { await selectProject(hit.id); return }
        }
        render()
      } catch (e) {
        if (disposed) return
        S.transient.initError = e && e.name === 'TimeoutError' ? '加载超时，请点击「刷新」重试' : (e && e.message) || '加载失败'
        S.transient.ready = true
        render()
      }
      await Promise.allSettled([healthPromise, modelsPromise])
    }

    async function loadProjects() {
      try {
        const r = await api('/projects')
        S.data.projects = r.projects || []
        render()
        refreshBackupHealth()
      } catch (e) { toast(e.message, 'err') }
    }

    /**
     * 离开当前项目前把大纲落盘；有未保存的修改且保存失败时，先问用户是否仍然离开。
     * 返回 false 表示应当留在当前项目。
     */
    async function flushBeforeLeave() {
      if (!S.data.project) return true
      let ok = true
      try { ok = await flushSave() } catch { ok = false }
      if (ok || !saveDirty) return true
      return confirmDialog({
        title: '当前修改尚未保存',
        message: '当前大纲保存失败，继续离开会丢失尚未保存的修改。',
        confirmText: '仍然离开',
        cancelText: '留在当前项目',
      })
    }

    async function selectProject(id) {
      if (!id) return
      if (!(await flushBeforeLeave())) return
      // #16 对话保留策略：关闭「切换项目保留对话」时清掉旧项目的内存线程
      try {
        const prevId = S.data.project && S.data.project.id
        if (prevId && prevId !== id && typeof appPref === 'function' && appPref('aiRetainChats', true) === false) {
          if (typeof aiDrawerThreads !== 'undefined' && aiDrawerThreads && aiDrawerThreads.clear) aiDrawerThreads.clear()
          if (typeof aiChatThreads !== 'undefined' && aiChatThreads && aiChatThreads.clear) aiChatThreads.clear()
        }
      } catch { /* ignore */ }
      if (disposed) return
      S.transient.loadingProject = true
      S.transient.preview = null
      S.transient.sel = null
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
        S.data.project = pr.project
        S.data.stats = pr.stats
        S.data.refs = refs.refs || []
        S.data.notes = notes.notes || []
        S.data.files = files.files || []
        S.data.versions = versions.versions || []
        S.data.outline = outline.chapters || []
        if (typeof aiHydrateThreads === 'function') aiHydrateThreads(id, pr.assistantThreads)
        clearWordCountCache()
        S.data.outlineRevision = typeof outline.revision === 'number' ? outline.revision : (typeof S.data.project.outlineRevision === 'number' ? S.data.project.outlineRevision : 0)
        if (typeof clearRemovedCommentCache === 'function') { try { clearRemovedCommentCache() } catch { /* ignore */ } }
        markOutlineSynced()
        let prunedOrphans = 0
        if (typeof pruneOrphanCommentsInOutline === 'function') {
          try { prunedOrphans = pruneOrphanCommentsInOutline().dropped || 0 } catch { /* ignore */ }
        }
        S.ui.view = 'project'
        if (typeof saveAppPrefs === 'function') saveAppPrefs({ lastProjectId: id })
        S.transient.loadingProject = false
        S.ui.collapsed = {}
        S.transient.preview = null
          S.transient.sel = null
        S.transient.saveState = 'saved'
        lastSaveOk = true
        S.transient.lastSavedAt = S.data.project.updatedAt || null
        if (S.data.project.model && S.data.project.model.provider && S.data.project.model.model) {
          S.ui.model = { ...S.data.project.model }
          try { localStorage.setItem(MODEL_KEY, JSON.stringify(S.ui.model)) } catch { /* ignore */ }
        }
        const flat = flatten(S.data.outline)
        S.ui.selectedChapterId = flat.length ? flat[0].node.id : null
        S.ui.historyOpen = false
        S.transient.matPreview = null
        S.transient.matQuery = ''
        S.transient.peek = null
        S.ui.matTab = 'plan'
        S.ui.orgTab = 'plan'
        S.cache.fileText = {}
        S.cache.noteFull = {}
        S.transient.caret = null
        S.transient.picker = null
        S.transient.notePicker = null
        S.transient.aiInstruction = ''
        S.transient.aiInstructionChapterId = ''
        S.transient.aiAudit = null
        S.ui.noteFilter = ''
        if (typeof resetNoteSearch === 'function') resetNoteSearch()
        S.ui.fileFilter = ''
        S.ui.refFilter = ''
        S.ui.refCollectionKey = ''
        S.ui.refTypeFilters = []
        S.ui.refTagFilters = []
        S.ui.refOnlyCited = false
        S.ui.refOnlyChapter = false
        S.ui.refNavOpen = true
        S.ui.refCollapsed = {}
        S.ui.noteScope = 'all'
        S.ui.noteTagFilters = []
        S.ui.noteSourceFilters = []
        S.ui.noteChapterFilter = ''
        S.ui.noteNavOpen = true
        S.ui.noteKindFilter = 'all'
        S.ui.noteSort = 'updated'
        S.ui.noteGroupBy = 'source'
        S.ui.noteColorFilter = ''
        S.ui.noteCollapsed = {}
        S.transient.noteSel = new Set()
        S.transient.noteSelectMode = false
        S.transient.annoSelectMode = false
        if (S.transient.annoSel && S.transient.annoSel.clear) S.transient.annoSel.clear()
        S.ui.fileSort = 'name'
        S.transient.fileSel = new Set()
        S.ui.refSort = 'year'
        S.ui.libDetail = null
        resetLibDetail()
        S.transient.dragChapterId = null
        loadUiPrefs()
        if (typeof assistantV2HydrateProject === 'function') {
          try { await assistantV2HydrateProject(id) } catch { /* R3 工作区读取失败不阻塞项目打开 */ }
        }
        if (disposed) return
        render()
        // 全文层 P0 零点击：项目打开后先取概览、再在后台补齐有文字层的 PDF / EPUB（不 OCR、不联网）
        if (typeof fulltextSchedulePrepare === 'function') { try { fulltextSchedulePrepare({ delayMs: 1200, force: true }) } catch { /* ignore */ } }
        if (prunedOrphans > 0 && typeof scheduleSave === 'function') { try { scheduleSave() } catch { /* ignore */ } }
        if (typeof recoverEmergencyBackups === 'function') { try { await recoverEmergencyBackups(S.data.project.id) } catch { /* ignore */ } }
      } catch (e) {
        S.transient.loadingProject = false
        S.ui.view = 'home'
        render()
        toast('打开项目失败：' + e.message, 'err')
      }
    }

    async function backHome() {
      if (!(await flushBeforeLeave())) return
      S.ui.view = 'home'
      S.ui.libDetail = null
      resetLibDetail()
      S.transient.peek = null
      S.data.project = null
      clearWordCountCache()
      markOutlineSynced()
      S.transient.preview = null
      S.transient.sel = null
      if (typeof assistantV2CloseAndReset === 'function') assistantV2CloseAndReset()
      render()
      loadProjects()
    }
