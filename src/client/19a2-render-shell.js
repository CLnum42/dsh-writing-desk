    /* ───────────────────────── render: shell · 布局偏好（开关分组 / 栏宽记忆 / 迁移） ───────────────────────── */

    /* —— per-project UI prefs (localStorage only, never written into project data) —— */
    function uiPrefsKey(id) { return `writing-desk:ui:${id}` }

    /* 用户显式的面板开关与面板宽度。窄窗口 / 纸面预算的自动收起只改 S.ui.leftOpen / S.ui.rightOpen，不改这里，
       所以切标签页、关引导条等任何 saveUiPrefs() 都不会把「自动收起」写进偏好。 */

    /* #9 设备级布局偏好：栏宽按视图各自记忆；左右栏开关按「栏的语义是否同源」分两组——
       ① 素材（lib）独立一套；② 大纲 / ③ 章节 / ④ 全稿（outline / write / body）共享一套（它们的左栏是同一棵章节大纲树）。
       存储格式 { paneOpen: { lib: { leftOpen, rightOpen }, write: { leftOpen, rightOpen } }, views: { lib: { outlineWidth, rightWidth }, ... } }；
       兼容 v2 { leftOpen, rightOpen, views }（四视图共享一套开关 → 迁移时两组同值，行为不变）；
       兼容 v1 { lib: { leftOpen, rightOpen, outlineWidth, rightWidth }, outline: … }（每视图各存一套 → 宽度原样保留，开关按组各取本组视图的旧值）。 */
    const PANE_LAYOUT_KEY = 'writing-desk:layout'
    const VIEW_PANE_DEFAULTS = {
      lib:     { outlineWidth: 240, rightWidth: 420 },
      outline: { outlineWidth: 248, rightWidth: 380 },
      write:   { outlineWidth: 260, rightWidth: 320 },
      body:    { outlineWidth: 260, rightWidth: 320 },
    }
    /** 开关分组：视图键 → 组名。① 素材单独一组，其余三个视图同组。 */
    const PANE_GROUPS = ['lib', 'write']
    const VIEW_PANE_GROUP = { lib: 'lib', outline: 'write', write: 'write', body: 'write' }
    /** 迁移时每组的代表视图（组内没有当前视图时按它取旧值）。 */
    const PANE_GROUP_CANONICAL = { lib: 'lib', write: 'write' }

    function paneGroupOfKey(key) { return VIEW_PANE_GROUP[key] || 'write' }

    function currentPaneLayoutKey() {
      if (S.ui.mode === 'library') return S.ui.noteView === 'board' ? 'outline' : 'lib'
      if (S.ui.mode === 'body') return 'body'
      return 'write'
    }

    /** 读取布局偏好（已归一化）：open 是按组的开关（每组可能缺字段），views 按视图存栏宽。 */
    function readPaneLayouts() {
      let raw = null
      try { raw = JSON.parse(localStorage.getItem(PANE_LAYOUT_KEY) || 'null') } catch { raw = null }
      if (!raw || typeof raw !== 'object') return { open: {}, views: {}, legacy: false }
      // v3：按组存开关
      if (raw.paneOpen && typeof raw.paneOpen === 'object') {
        const open = {}
        for (const g of PANE_GROUPS) {
          const v = raw.paneOpen[g]
          if (v && typeof v === 'object') {
            open[g] = { leftOpen: typeof v.leftOpen === 'boolean' ? v.leftOpen : undefined, rightOpen: typeof v.rightOpen === 'boolean' ? v.rightOpen : undefined }
          }
        }
        return { open, views: (raw.views && typeof raw.views === 'object') ? raw.views : {}, legacy: false }
      }
      // v2：设备级共享一套开关 → 两组同值（行为不变，用户不感知；下次操作后才各自演化）
      if (raw.views && typeof raw.views === 'object') {
        const lo = typeof raw.leftOpen === 'boolean' ? raw.leftOpen : undefined
        const ro = typeof raw.rightOpen === 'boolean' ? raw.rightOpen : undefined
        return { open: { lib: { leftOpen: lo, rightOpen: ro }, write: { leftOpen: lo, rightOpen: ro } }, views: raw.views, legacy: true }
      }
      // v1：四个视图各存一套开关与宽度 → 宽度按视图保留；开关按组各取本组的旧值（当前视图优先，其次组代表视图）
      const views = {}
      for (const k of Object.keys(VIEW_PANE_DEFAULTS)) {
        const v = raw[k]
        if (v && typeof v === 'object') views[k] = { outlineWidth: v.outlineWidth, rightWidth: v.rightWidth }
      }
      const activeKey = S.transient.activePaneLayoutKey
      const open = {}
      for (const g of PANE_GROUPS) {
        const keys = Object.keys(VIEW_PANE_DEFAULTS).filter(k => paneGroupOfKey(k) === g)
        const order = []
        if (activeKey && keys.includes(activeKey)) order.push(activeKey)
        const canon = PANE_GROUP_CANONICAL[g]
        if (canon && keys.includes(canon) && !order.includes(canon)) order.push(canon)
        for (const k of keys) if (!order.includes(k)) order.push(k)
        let hit = null
        for (const k of order) { if (raw[k] && typeof raw[k] === 'object') { hit = raw[k]; break } }
        open[g] = hit ? { leftOpen: hit.leftOpen !== false, rightOpen: hit.rightOpen !== false } : {}
      }
      return { open, views, legacy: true }
    }

    /** 落盘（唯一写入口）：只保留有意义的开关组，宽度原样写入。 */
    function persistPaneLayouts(open, views) {
      try {
        const clean = {}
        for (const g of PANE_GROUPS) {
          const v = open && open[g]
          if (!v || typeof v !== 'object') continue
          if (typeof v.leftOpen !== 'boolean' && typeof v.rightOpen !== 'boolean') continue
          clean[g] = { leftOpen: v.leftOpen !== false, rightOpen: v.rightOpen !== false }
        }
        localStorage.setItem(PANE_LAYOUT_KEY, JSON.stringify({ paneOpen: clean, views: views || {} }))
      } catch { /* ignore */ }
    }

    /** 写入布局偏好：只更新 key 所属分组的开关（另一组原样保留），宽度记到 key 名下。 */
    function writePaneLayouts(views, key) {
      const store = readPaneLayouts()
      const g = paneGroupOfKey(key || S.transient.activePaneLayoutKey || currentPaneLayoutKey())
      const open = Object.assign({}, store.open)
      open[g] = { leftOpen: S.transient.panePrefs.left !== false, rightOpen: S.transient.panePrefs.right !== false }
      persistPaneLayouts(open, views || store.views)
    }

    function savePaneLayoutSnapshot(key) {
      if (!key) return
      const store = readPaneLayouts()
      const views = Object.assign({}, store.views)
      views[key] = { outlineWidth: S.ui.outlineWidth, rightWidth: S.ui.rightWidth }
      writePaneLayouts(views, key)
    }

    function applyPaneLayout(key) {
      const def = VIEW_PANE_DEFAULTS[key] || VIEW_PANE_DEFAULTS.write
      const store = readPaneLayouts()
      const saved = store.views[key] || {}
      const lw = typeof saved.outlineWidth === 'number' && isFinite(saved.outlineWidth) ? clampPaneWidth('left', saved.outlineWidth) : def.outlineWidth
      const rw = typeof saved.rightWidth === 'number' && isFinite(saved.rightWidth) ? clampPaneWidth('right', saved.rightWidth) : def.rightWidth
      // 开关按组：本组已有值就直接用；本组没有才用项目级偏好兜底（绝不跨组借用另一组的开关）
      const g = paneGroupOfKey(key)
      const grp = store.open[g] || {}
      const proj = readProjectPaneOpen(g)
      const lo = typeof grp.leftOpen === 'boolean' ? grp.leftOpen : (proj ? proj.left : true)
      const ro = typeof grp.rightOpen === 'boolean' ? grp.rightOpen : (proj ? proj.right : true)
      S.transient.panePrefs = { left: lo, right: ro, outlineWidth: lw, rightWidth: rw }
      S.ui.outlineWidth = lw
      S.ui.rightWidth = rw
      S.ui.leftOpen = lo
      S.ui.rightOpen = ro
      // 旧格式迁移或本组缺开关：把归一化结果写回；迁移时另一组缺的开关按本组值补齐（v2 共享一套 → 两组同值）
      if (store.legacy || typeof grp.leftOpen !== 'boolean' || typeof grp.rightOpen !== 'boolean') {
        const open = Object.assign({}, store.open)
        open[g] = { leftOpen: lo, rightOpen: ro }
        if (store.legacy) {
          for (const og of PANE_GROUPS) {
            const v = open[og]
            if (!v || typeof v.leftOpen !== 'boolean' || typeof v.rightOpen !== 'boolean') open[og] = { leftOpen: lo, rightOpen: ro }
          }
        }
        persistPaneLayouts(open, Object.assign({}, store.views))
      }
      if (key === 'lib') {
        S.ui.noteNavOpen = lo
        S.ui.refNavOpen = lo
      } else if (key === 'body') {
        S.ui.bodyPane = ro
      }
      resetPaneBudget()
    }

    function saveCurrentPaneLayout(key) {
      if (!key) return
      savePaneLayoutSnapshot(key)
    }

    /** 切换视图时把上一视图的栏宽收好，再载入目标视图的栏宽；左右栏开关四视图共享，不随视图改写。 */
    function syncPaneLayoutForView(force) {
      const key = currentPaneLayoutKey()
      if (!force && S.transient.activePaneLayoutKey === key) return false
      if (S.transient.activePaneLayoutKey && S.transient.activePaneLayoutKey !== key) saveCurrentPaneLayout(S.transient.activePaneLayoutKey)
      S.transient.activePaneLayoutKey = key
      applyPaneLayout(key)
      return true
    }

    /** 项目级偏好里的开关（按组）：设备级布局缺这一组时用它兜底，新旧两种项目偏好格式都认。 */
    function readProjectPaneOpen(group) {
      if (!S.data.project) return null
      try {
        const p = JSON.parse(localStorage.getItem(uiPrefsKey(S.data.project.id)) || 'null')
        if (!p || typeof p !== 'object') return null
        if (p.paneOpen && typeof p.paneOpen === 'object') {
          const v = p.paneOpen[group]
          if (v && typeof v === 'object') return { left: v.left !== false, right: v.right !== false }
          return null
        }
        // 旧项目偏好：不分组的 leftOpen / rightOpen（以及素材左栏的 noteNavOpen / refNavOpen）→ 只对素材组有效
        if (group !== 'lib') return null
        const left = p.leftOpen !== false && p.noteNavOpen !== false && p.refNavOpen !== false
        return { left, right: p.rightOpen !== false }
      } catch { return null }
    }
