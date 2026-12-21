    /* ───────────────────────── actions: projects ───────────────────────── */

    function openNewProjectModal() {
      const nameInput = h('input', { class: 'wd-input', placeholder: '例如：英语抗战小说研究', style: { width: '100%' } })
      const subInput = h('input', { class: 'wd-input', placeholder: '可选，例如：霍克思与闵福德的译笔比较', style: { width: '100%' } })
      const styleSel = h('select', { class: 'wd-select', style: { width: '100%' } },
        h('option', { value: 'gb7714' }, 'GB/T 7714-2015（顺序编码制）'),
        h('option', { value: 'apa' }, 'APA 7'),
      )
      const subChk = h('input', { type: 'checkbox' })
      const errBox = h('div', { class: 'wd-err-text', style: { marginTop: '8px' } })
      let mode = 'new'
      const radioNew = h('input', { type: 'radio', name: 'wd-zmode', checked: true })
      const radioOld = h('input', { type: 'radio', name: 'wd-zmode' })
      const existingSelect = h('select', { class: 'wd-select', style: { width: '100%' } },
        h('option', { value: '' }, '加载 Zotero 集合中…'))
      const existingWrap = h('div', { style: { display: 'none', marginTop: '2px' } },
        h('div', { class: 'wd-form-hint', style: { marginBottom: '4px' } }, '绑定 Zotero 中已有的集合（不新建集合）'),
        existingSelect,
        h('label', { class: 'wd-radio-row' }, subChk, h('span', null, '包含子集合中的文献')),
      )
      radioNew.addEventListener('change', () => { if (radioNew.checked) { mode = 'new'; existingWrap.style.display = 'none' } })
      radioOld.addEventListener('change', () => {
        if (radioOld.checked) {
          mode = 'existing'
          existingWrap.style.display = 'block'
          ensureCollections(existingSelect)
        }
      })

      const createBtn = h('button', { class: 'wd-btn wd-btn-primary' }, '创建项目')
      createBtn.addEventListener('click', async () => {
        const name = nameInput.value.trim()
        if (!name) { errBox.textContent = '请填写题目'; nameInput.focus(); return }
        const zBody = { mode, includeSubcollections: subChk.checked }
        if (mode === 'existing') {
          if (!existingSelect.value) { errBox.textContent = '请选择一个 Zotero 集合'; return }
          zBody.collectionKey = existingSelect.value
        }
        createBtn.disabled = true
        createBtn.textContent = mode === 'new' ? '正在创建 Zotero 集合并同步文献…' : '正在创建项目并同步文献…'
        errBox.textContent = ''
        try {
          const r = await api('/projects', { method: 'POST', body: { name, subtitle: subInput.value.trim(), citationStyle: styleSel.value, zotero: zBody, model: S.ui.model } })
          closeModal(true)
          S.data.projects = (await api('/projects')).projects || []
          await selectProject(r.project.id)
          if (r.warning) toast(r.warning, 'warn')
          else toast(`已创建项目，并同步 ${r.refs?.length || 0} 条文献`)
        } catch (e) {
          errBox.textContent = e.message
          createBtn.disabled = false
          createBtn.textContent = '创建项目'
        }
      })

      showModal({
        title: '新建写作项目',
        width: 540,
        guard: true,
        content: h('div', null,
          h('div', { class: 'wd-form-row' },
            h('label', null, '题目'),
            nameInput,
            h('div', { class: 'wd-form-hint' }, '论文或专著的题名；也用作导出文件名和 Zotero 集合名，之后可在写作区顶部随时修改。'),
          ),
          h('div', { class: 'wd-form-row' },
            h('label', null, '副标题（可选）'),
            subInput,
          ),
          h('div', { class: 'wd-form-row' },
            h('label', null, 'Zotero 文献集合'),
            h('label', { class: 'wd-radio-row' }, radioNew, h('span', null, '自动新建集合：在 Zotero 的「写作项目」下新建同名文件夹')),
            h('label', { class: 'wd-radio-row' }, radioOld, h('span', null, '绑定已有的 Zotero 集合')),
            existingWrap,
            h('div', { class: 'wd-form-hint' }, '项目与 Zotero 集合一一对应；文献池来自该集合，插件不会改动 Zotero 中的文献内容。'),
          ),
          h('div', { class: 'wd-form-row' },
            h('label', null, '默认引用样式（之后可随时切换）'),
            styleSel,
          ),
          errBox,
        ),
        footer: [
          h('button', { class: 'wd-btn', onClick: () => closeModal() }, '取消'),
          createBtn,
        ],
      })
      setTimeout(() => nameInput.focus(), 30)
    }

    async function ensureCollections(selectEl) {
      if (!S.data.zoteroCollections) {
        try {
          const r = await api('/zotero/collections')
          S.data.zoteroCollections = r.collections || []
        } catch (e) {
          if (selectEl) selectEl.innerHTML = `<option value="">加载失败：${escapeText(e.message)}</option>`
          return
        }
      }
      if (selectEl) {
        selectEl.innerHTML = ''
        selectEl.appendChild(h('option', { value: '' }, '请选择 Zotero 集合…'))
        for (const c of S.data.zoteroCollections) {
          selectEl.appendChild(h('option', { value: c.key }, c.path))
        }
      }
    }

    function escapeText(s) {
      return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    }

    async function patchProjectFlag(projectId, patch, message) {
      try {
        const r = await api(`/projects/${projectId}`, { method: 'PATCH', body: patch })
        if (S.data.project && S.data.project.id === projectId) S.data.project = r.project
        await loadProjects()
        if (S.ui.view === 'project') render()
        toast(message)
        return r.project
      } catch (e) {
        toast(e.message || '操作失败', 'err')
        return null
      }
    }

    /** 项目删除：展示影响统计；重要项目必须输入项目名；删除后 toast 提供「撤销」直接移回。 */
    async function deleteProjectFlow(project, { current = false } = {}) {
      if (!project || !project.id) return false
      const stats = current ? (S.data.stats || project) : project
      const summary = `章节 ${stats.chapterCount || 0} · 笔记 ${stats.noteCount || 0}${stats.annotationCount ? ` · 批注 ${stats.annotationCount}` : ''} · 资料 ${stats.fileCount || 0} · 文献 ${stats.refCount || 0}`
      const base = `确定把项目「${project.name}」移到回收站吗？\n包含：${summary}。\n不会删除 Zotero 中的集合；移到回收站后可从「回收站」恢复。`
      const ok = project.important
        ? await confirmTypedDialog({
            title: '删除重要项目',
            message: base + '\n\n这是标记为重要的项目，请再确认一次。',
            expected: project.name,
            confirmText: '移到回收站',
            hint: '项目会进入回收站而不是永久删除，但仍建议确认名称。',
          })
        : await confirmDialog({ title: '删除项目', message: base, confirmText: '移到回收站', danger: true })
      if (!ok) return false
      try {
        const r = await api(`/projects/${project.id}`, { method: 'DELETE', body: project.important ? { confirmName: project.name } : undefined })
        if (current || (S.data.project && S.data.project.id === project.id)) {
          closeAllModals()
          S.data.project = null
          backHome()
        } else {
          await loadProjects()
        }
        toast(`已把「${project.name}」移到回收站`, '', {
          duration: 10000,
          action: {
            label: '撤销',
            onClick: async () => {
              try {
                await api('/trash/restore', { method: 'POST', body: { type: 'project', backupId: r.backupId } })
                await loadProjects()
                toast(`已恢复项目「${project.name}」`)
              } catch (e) { toast(e.message || '撤销失败', 'err') }
            },
          },
        })
        return true
      } catch (e) {
        toast(e.message || '删除项目失败', 'err')
        return false
      }
    }

    function openProjectSettings() {
      if (!S.data.project) return
      const project = S.data.project
      const archived = !!project.archivedAt
      const nameInput = h('input', { class: 'wd-input', value: project.name, style: { width: '100%' }, disabled: archived })
      const subInput = h('input', { class: 'wd-input', value: project.subtitle || '', placeholder: '可选', style: { width: '100%' }, disabled: archived })
      const includeChk = h('input', { type: 'checkbox', checked: !!project.zotero?.includeSubcollections, disabled: archived })
      const importantChk = h('input', { type: 'checkbox', checked: project.important === true, disabled: archived })
      const styleSel = h('select', { class: 'wd-select', disabled: archived },
        h('option', { value: 'gb7714' }, 'GB/T 7714-2015（顺序编码制）'),
        h('option', { value: 'apa' }, 'APA 7'),
      )
      styleSel.value = project.citationStyle || 'gb7714'
      const status = h('div', { class: 'wd-form-hint' }, archived ? '项目已归档，当前为只读；取消归档后可恢复编辑。' : '')

      const archiveBtn = h('button', { class: 'wd-btn', onClick: async () => {
        if (!archived) {
          const ok = await confirmDialog({
            title: '归档项目',
            message: `归档「${project.name}」后，项目会从首页「进行中的项目」移到「已归档」分组，并默认只读；可随时取消归档。`,
            confirmText: '归档项目',
          })
          if (!ok) return
        }
        try {
          const r = await api(`/projects/${project.id}`, { method: 'PATCH', body: { archivedAt: archived ? null : new Date().toISOString() } })
          S.data.project = r.project
          closeModal(true)
          render()
          toast(archived ? '已取消归档，可以继续编辑' : '项目已归档，当前为只读')
        } catch (e) { status.textContent = e.message; status.className = 'wd-err-text' }
      } }, archived ? '取消归档' : '归档项目')

      const deleteBtn = h('button', { class: 'wd-btn wd-btn-danger', onClick: async () => {
        await deleteProjectFlow({ ...project, ...(S.data.stats || {}) }, { current: true })
      } }, '移到回收站')

      showModal({
        title: '项目设置',
        width: 520,
        guard: true,
        content: h('div', null,
          archived ? h('div', { class: 'wd-archive-note' }, ic('archive', 14), h('span', null, '此项目已归档，设置为只读。取消归档后可修改，或继续保留归档状态。')) : null,
          h('div', { class: 'wd-form-row' }, h('label', null, '题目'), nameInput),
          h('div', { class: 'wd-form-row' }, h('label', null, '副标题（可选）'), subInput),
          h('div', { class: 'wd-form-row' }, h('label', null, '默认引用样式'), styleSel),
          h('div', { class: 'wd-form-row' },
            h('label', { class: 'wd-radio-row' }, includeChk, h('span', null, '同步时包含 Zotero 子集合中的文献')),
            h('div', { class: 'wd-form-hint' }, `Zotero 集合键：${project.zotero?.collectionKey || '—'}（文库 ${project.zotero?.libraryID ?? '—'}）`),
          ),
          h('div', { class: 'wd-form-row' },
            h('label', { class: 'wd-radio-row' }, importantChk, h('span', null, '标记为重要项目（首页置顶，删除时需输入项目名）')),
          ),
          status,
        ),
        footer: [
          h('div', { class: 'wd-modal-foot-left' }, archiveBtn, deleteBtn),
          h('button', { class: 'wd-btn', disabled: archived, onClick: async () => {
            status.textContent = '正在同步 Zotero 文献…'; status.className = 'wd-form-hint'
            try {
              const r = await api(`/projects/${project.id}/sync`, { method: 'POST', body: {} })
              S.data.refs = r.refs || []
              S.data.project.lastSyncAt = r.lastSyncAt
              status.textContent = `已同步 ${r.count} 条文献`
              render()
            } catch (e) { status.textContent = '同步失败：' + e.message; status.className = 'wd-err-text' }
          } }, '立即同步文献'),
          h('button', { class: 'wd-btn wd-btn-primary', disabled: archived, onClick: async () => {
            try {
              const body = { name: nameInput.value.trim() || project.name, subtitle: subInput.value.trim(), includeSubcollections: includeChk.checked, citationStyle: styleSel.value, important: importantChk.checked }
              const r = await api(`/projects/${project.id}`, { method: 'PATCH', body })
              S.data.project = r.project
              S.data.stats = r.stats || S.data.stats
              closeModal(true)
              render()
              toast('已保存项目设置')
            } catch (e) { status.textContent = e.message; status.className = 'wd-err-text' }
          } }, '保存'),
        ],
      })
    }

    /* —— 文章标题 = 项目名称（2026-12-21）——
     *
     * 标题只有一个数据源：project.name。顶栏标题、④ 全文纸面开头的书名、写作台首页的项目卡片、
     * 导出题名都读它；大纲左栏不再单独放「题目 / 副标题」输入框（副标题仍在项目设置里）。
     */

    /** 改项目名（= 文章标题）：PATCH name，同步当前项目、首页项目列表与页面上所有标题节点。 */
    async function commitProjectName(raw) {
      const proj = S.data.project
      if (!proj) return false
      const clean = String(raw || '').replace(/\s+/g, ' ').trim()
      if (!clean) { toast('标题不能为空', 'err'); return false }
      if (clean === proj.name) return false
      try {
        const r = await api(`/projects/${proj.id}`, { method: 'PATCH', body: { name: clean } })
        S.data.project = r.project
        if (r.stats) S.data.stats = r.stats
        const pi = (S.data.projects || []).findIndex(p => p.id === proj.id)
        if (pi >= 0) S.data.projects[pi] = { ...S.data.projects[pi], name: r.project.name }
        syncProjectTitleDom()
        return true
      } catch (e) {
        toast(e.message || '修改标题失败', 'err')
        return false
      }
    }

    /** 不重绘整树，只把页面上所有「文章标题」节点改成最新项目名（顶栏 + ④ 纸面）。 */
    function syncProjectTitleDom() {
      if (!rootEl || !S.data.project) return
      const name = String(S.data.project.name || '')
      for (const el of rootEl.querySelectorAll('[data-proj-title]')) {
        if (el.tagName === 'TEXTAREA') { if (el.value !== name) el.value = name; continue }
        el.textContent = name
        if (el.getAttribute('aria-label')) el.setAttribute('aria-label', '文章标题：' + name)
      }
    }

    /** 就地编辑文章标题：把标题节点换成自动增高的文本框，Enter / 失焦提交，Esc 取消。 */
    function beginProjectTitleEdit(el) {
      if (!el || !S.data.project) return false
      if (S.data.project.archivedAt) { toast('项目已归档，当前为只读；取消归档后才能修改标题'); return false }
      if (el.dataset && el.dataset.editing === '1') return false
      if (el.dataset) el.dataset.editing = '1'
      const ta = h('textarea', {
        class: el.className + ' wd-proj-title-edit',
        rows: '1',
        spellcheck: 'false',
        'aria-label': '文章标题',
        dataset: { projTitle: '1', focusKey: 'proj-title' },
      })
      ta.value = String(S.data.project.name || '')
      const grow = () => { ta.style.height = 'auto'; ta.style.height = (ta.scrollHeight + 2) + 'px' }
      let done = false
      let offOutside = null
      const close = async commit => {
        if (done) return
        done = true
        if (offOutside) { try { offOutside() } catch { /* ignore */ } offOutside = null }
        const next = ta.value
        try { ta.replaceWith(el) } catch { /* ignore */ }
        try { delete el.dataset.editing } catch { /* ignore */ }
        if (commit) {
          const ok = await commitProjectName(next)
          if (!ok) syncProjectTitleDom()
        } else syncProjectTitleDom()
        if (el.tagName === 'BUTTON') { try { el.focus({ preventScroll: true }) } catch { /* ignore */ } }
      }
      ta.addEventListener('input', grow)
      ta.addEventListener('keydown', e => {
        e.stopPropagation()
        if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); close(true) }
        else if (e.key === 'Escape') { e.preventDefault(); close(false) }
      })
      ta.addEventListener('blur', () => close(true))
      el.replaceWith(ta)
      offOutside = bindOutsidePointer(ta, () => close(true))
      setTimeout(() => { try { ta.focus(); ta.select(); grow() } catch { /* ignore */ } }, 0)
      return true
    }

    /** 顶栏的文章标题（= 项目名称，完整显示、可就地修改）+ 切换项目菜单。 */
    function renderProjectTitle() {
      const proj = S.data.project
      if (!proj) return null
      const archived = !!proj.archivedAt
      const titleEl = h('button', {
        class: 'wd-proj-title',
        type: 'button',
        title: archived ? '文章标题（项目已归档，只读）' : '文章标题（点击修改；改完同步到写作台首页的项目名称）',
        'aria-label': '文章标题：' + proj.name,
        dataset: { projTitle: '1' },
        onClick: () => beginProjectTitleEdit(titleEl),
      }, proj.name)
      const switchBtn = h('button', {
        class: 'wd-iconbtn wd-proj-switch',
        type: 'button',
        title: '切换项目 / 返回写作台首页',
        'aria-label': '切换项目',
        'aria-haspopup': 'menu',
        onClick: e => {
          const items = (S.data.projects || []).map(p => ({
            icon: 'book',
            label: p.name + (p.archivedAt ? '（已归档）' : ''),
            checked: p.id === proj.id,
            onClick: () => { if (p.id !== proj.id) selectProject(p.id) },
          }))
          items.push({ divider: true })
          items.push({ icon: 'folder', label: '返回写作台首页', onClick: () => backHome() })
          openMenu(e.currentTarget, items, 'left')
        },
      }, ic('down', 12))
      return h('div', { class: 'wd-proj-title-wrap' }, titleEl, switchBtn)
    }
