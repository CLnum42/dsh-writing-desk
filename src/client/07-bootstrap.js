    /* ───────────────────────── bootstrap & project loading ───────────────────────── */

    function normalizeModels(list) {
      if (!Array.isArray(list)) return []
      return list.filter(m => m && typeof m.provider === 'string' && typeof m.model === 'string' && m.provider && m.model)
    }

    function chooseModel(models) {
      try {
        const saved = readSavedModel()
        if (saved && models.some(m => m.provider === saved.provider && m.model === saved.model)) return saved
      } catch { /* ignore */ }
      // #16 应用级默认模型：没有上次选择时优先使用
      try {
        const appModel = appPref('aiDefaultModel', null)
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
      // 0) 先确认数据目录位置：首次使用 / 目录不可用 / 迁移后只读时先进入位置门禁，避免其它接口 503 后误以为空库。
      try {
        const loc = await api('/data/location', { timeout: 6000 })
        if (!disposed && loc && typeof loc === 'object') {
          S.data.dataLocation = loc
          if (loc.dataDir) S.data.dataDir = loc.dataDir
        }
      } catch { /* 旧版宿主没有该接口时继续原有启动流程 */ }
      if (disposed) return
      if (S.data.dataLocation && (S.data.dataLocation.needsSetup || S.data.dataLocation.readOnly || S.data.dataLocation.available === false)) {
        S.transient.ready = true
        render()
        return
      }
      // 1) 先用缓存，保证界面尽快可用（模型列表与 Zotero 状态都在后台刷新）
      try { migrateR6AssistantDefaultOn() } catch { /* ignore */ }
      refreshBackupHealth()
      // R1：把本机的「AI 对话历史随项目保存」同步到服务端；升级前已关闭的用户也立即停止任务记录写入内容。
      try {
        api('/data/settings', { method: 'PATCH', body: { aiRetainChats: appPref('aiRetainChats', true) !== false } }).catch(() => {})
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
          if (!disposed) S.data.health = { ok: false, zotero: false, error: e && e.name === 'TimeoutError' ? tr('settings.connectionTimedOut') : (e && e.message) || tr('settings.connectionFailed3') }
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
        if (appPref('startup', 'home') === 'lastProject') {
          const lastId = appPref('lastProjectId', '')
          const hit = lastId && (S.data.projects || []).find(p => p.id === lastId && !p.archivedAt)
          if (hit) { await selectProject(hit.id); return }
        }
        render()
      } catch (e) {
        if (disposed) return
        S.transient.initError = e && e.name === 'TimeoutError' ? tr('common.loadTimedOutClickRefresh') : (e && e.message) || tr('common.loadFailed')
        S.transient.ready = true
        render()
      }
      await Promise.allSettled([healthPromise, modelsPromise])
    }

    async function loadProjects() {
      try {
        const r = await api('/projects')
        S.data.projects = r.projects || []
        // 3.2 项目列表刷新后首页「写作记录」可能已过时：清掉缓存，让首页按需重拉（正在拉取则结束后再拉一次）
        S.cache.writingActivity = null
        S.cache.writingActivityAt = 0
        S.cache.writingActivityError = ''
        if (S.transient.homeWcPending) S.transient.homeWcForcePending = true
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
      // 素材页右栏正在编辑的笔记草稿同样要落盘：resetLibDetail 会直接丢弃编辑态
      let noteOk = true
      try { noteOk = typeof flushLibDetailNote === 'function' ? await flushLibDetailNote() : true } catch { noteOk = false }
      if (noteOk && (ok || !saveDirty)) return true
      return confirmDialog({
        title: tr('common.currentChangesAreNotSaved'),
        message: noteOk ? tr('common.failedSaveCurrentOutlineLeaving') : tr('common.failedSaveCurrentNoteLeaving'),
        confirmText: tr('common.leaveAnyway'),
        cancelText: tr('common.stayCurrentProject'),
      })
    }

    async function selectProject(id, opts = {}) {
      if (!id) return
      // 请求序号：快速连点两个项目（或先点的请求后回来 / 失败）时，只让最后一次选择生效
      const seq = ++S.transient.projectReqSeq
      const isCurrent = () => !disposed && seq === S.transient.projectReqSeq
      if (!(await flushBeforeLeave())) return false
      if (!isCurrent()) return false
      // 共享顶栏在助手工作区里也能切项目：换项目先退出助手，避免旧项目工作区带进新项目
      if (S.ui.assistantFull && typeof assistantStudioClose === 'function') assistantStudioClose()
      // #16 对话保留策略：关闭「切换项目保留对话」时清掉旧项目的内存线程
      try {
        const prevId = S.data.project && S.data.project.id
        if (prevId && prevId !== id && appPref('aiRetainChats', true) === false) {
          if (typeof aiDrawerThreads !== 'undefined' && aiDrawerThreads && aiDrawerThreads.clear) aiDrawerThreads.clear()
          if (typeof aiChatThreads !== 'undefined' && aiChatThreads && aiChatThreads.clear) aiChatThreads.clear()
        }
      } catch { /* ignore */ }
      if (!isCurrent()) return false
      S.transient.loadingProject = true
      S.transient.preview = null
      S.transient.sel = null
      try { if (typeof aiwClose === 'function') aiwClose({ silent: true }) } catch { /* ignore */ }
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
        if (!isCurrent()) return false
        S.data.project = pr.project
        S.data.stats = pr.stats
        S.data.refs = refs.refs || []
        setNotesData(notes.notes || [])
        S.data.files = files.files || []
        S.data.versions = versions.versions || []
        setOutlineData(outline.chapters || [])
        aiHydrateThreads(id, pr.assistantThreads)
        clearWordCountCache()
        S.data.outlineRevision = typeof outline.revision === 'number' ? outline.revision : (typeof S.data.project.outlineRevision === 'number' ? S.data.project.outlineRevision : 0)
        S.data.planRevision = typeof outline.planRevision === 'number' ? outline.planRevision : (typeof S.data.project.planRevision === 'number' ? S.data.project.planRevision : 0)
        S.data.planVersions = []
        S.data.reviewList = normalizeReviewList(pr.reviewList)
        { try { clearRemovedCommentCache() } catch { /* ignore */ } }
        markOutlineSynced()
        let prunedOrphans = 0
        {
          try { prunedOrphans = pruneOrphanCommentsInOutline().dropped || 0 } catch { /* ignore */ }
        }
        S.ui.view = 'project'
        saveAppPrefs({ lastProjectId: id })
        S.transient.loadingProject = false
        S.ui.collapsed = {}
        S.transient.preview = null
          S.transient.sel = null
        S.transient.saveState = 'saved'
        S.transient.lastSaveOk = true
        S.transient.lastSavedAt = S.data.project.updatedAt || null
        if (S.data.project.model && S.data.project.model.provider && S.data.project.model.model) {
          S.ui.model = { ...S.data.project.model }
          saveModelPref(S.ui.model)
        }
        const flat = flatten(S.data.outline)
        S.ui.selectedChapterId = flat.length ? flat[0].node.id : null
        S.ui.historyOpen = false
        S.transient.matPreview = null
        S.transient.matQuery = ''
        S.ui.matTab = 'plan'
        S.cache.fileText = {}
        invalidateNoteFullCache()
        S.transient.noteSummaryBusy = null
        S.transient.noteKeypointsBusy = null
        S.transient.caret = null
        S.transient.picker = null
        S.transient.notePicker = null
        S.transient.aiInstruction = ''
        S.transient.aiInstructionChapterId = ''
        S.transient.aiAudit = null
        S.ui.noteFilter = ''
        resetNoteSearch()
        S.ui.boardChatFilter = ''
        S.ui.boardChatScope = 'all'
        S.ui.boardChatSort = 'updated'
        S.transient.matCommentQuery = ''
        S.transient.matRefType = ''
        S.transient.matRefSort = ''
        S.transient.matAnnoSort = ''
        S.transient.bodyCommentQuery = ''
        S.transient.bodyCiteQuery = ''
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
        S.ui.noteLitFilter = ''
        S.ui.noteChapterFilter = ''
        S.ui.noteNavOpen = true
        S.ui.noteKindFilter = 'all'
        S.ui.noteSort = 'updated'
        S.ui.noteColorFilter = ''
        S.ui.boardNoteScope = 'all'
        S.transient.noteSel = new Set()
        S.transient.noteSelectMode = false
        S.transient.noteLitExpanded = false
        S.transient.noteLitQuery = ''
        S.transient.annoSelectMode = false
        if (S.transient.annoSel && S.transient.annoSel.clear) S.transient.annoSel.clear()
        S.ui.fileSort = 'name'
        S.transient.fileSel = new Set()
        S.ui.refSort = 'year'
        S.ui.libDetail = null
        resetLibDetail()
        S.transient.dragChapterId = null
        loadUiPrefs()
        // P0-6 首页「继续上次」：上次停在素材页时回到写作视图，其余沿用上次所在视图
        if (opts && opts.resume && S.ui.mode !== 'write' && S.ui.mode !== 'body') {
          S.ui.mode = 'write'
          try { saveUiPrefs() } catch { /* ignore */ }
        }
        // 新建项目首次打开默认落到「① 素材」；其他入口按既有项目偏好加载。
        if (opts && opts.initialMode === 'library') {
          S.ui.mode = 'library'
          S.ui.libTab = 'notes'
          S.ui.noteView = 'list'
          S.ui.libDetail = null
          try { saveUiPrefs() } catch { /* ignore */ }
        }
        {
          try { await assistantV2HydrateProject(id) } catch { /* R3 工作区读取失败不阻塞项目打开 */ }
        }
        if (!isCurrent()) return false
        render()
        if (opts && opts.resume) { try { beginResumeWriting() } catch { /* ignore */ } }
        // 批次 5 #10：文献全文功能已下线，项目打开后不再后台准备全文 / OCR / 向量检索。
        if (prunedOrphans > 0) { try { scheduleSave() } catch { /* ignore */ } }
        if (isCurrent()) { try { await recoverEmergencyBackups(S.data.project.id) } catch { /* ignore */ } }
      } catch (e) {
        // 已经被更晚的选择取代：错误与「回首页」都不能覆盖当前项目
        if (!isCurrent()) return false
        S.transient.loadingProject = false
        S.ui.view = 'home'
        render()
        toast(tr('common.failedOpenProject', { message: (e.message) }), 'err')
      }
    }

    async function backHome() {
      if (!(await flushBeforeLeave())) return
      S.transient.projectReqSeq++
      S.transient.loadingProject = false
      S.ui.view = 'home'
      S.ui.libDetail = null
      resetLibDetail()
      S.data.project = null
      clearWordCountCache()
      markOutlineSynced()
      S.transient.preview = null
      S.transient.sel = null
      assistantV2CloseAndReset()
      render()
      loadProjects()
    }
