    /* ───────────────────────── actions: projects ───────────────────────── */

    function openNewProjectModal() {
      const nameInput = h('input', { class: 'wd-input', placeholder: '例如：英语抗战小说研究', style: { width: '100%' }, dataset: { wdRole: 'project-name' } })
      const subInput = h('input', { class: 'wd-input', placeholder: '可选，例如：霍克思与闵福德的译笔比较', style: { width: '100%' } })
      const styleSel = h('select', { class: 'wd-select', style: { width: '100%' } },
        h('option', { value: 'gb7714' }, 'GB/T 7714-2015（顺序编码制）'),
        h('option', { value: 'apa' }, 'APA 7'),
      )
      const subChk = h('input', { type: 'checkbox' })
      // 4.1：错误就近挂到出错字段正下方（红字 + 红框 + aria-invalid），输入即清除；底部 errBox 只兜接口错误
      const nameErr = h('div', { class: 'wd-field-err', dataset: { fieldErr: 'name' }, role: 'alert' })
      const zErr = h('div', { class: 'wd-field-err', dataset: { fieldErr: 'zotero' }, role: 'alert' })
      const errBox = h('div', { class: 'wd-field-err', dataset: { fieldErr: 'form' }, style: { marginTop: '8px' }, role: 'alert' })
      const setFieldErr = (input, box, msg) => {
        box.textContent = msg || ''
        if (msg) { input.classList.add('is-invalid'); input.setAttribute('aria-invalid', 'true') }
        else { input.classList.remove('is-invalid'); input.removeAttribute('aria-invalid') }
      }
      let mode = 'new'
      const radioNew = h('input', { type: 'radio', name: 'wd-zmode', checked: true, dataset: { zmode: 'new' } })
      const radioOld = h('input', { type: 'radio', name: 'wd-zmode', dataset: { zmode: 'existing' } })
      const radioNone = h('input', { type: 'radio', name: 'wd-zmode', dataset: { zmode: 'none' } })
      const existingSelect = h('select', { class: 'wd-select', style: { width: '100%' } },
        h('option', { value: '' }, '加载 Zotero 集合中…'))
      const existingWrap = h('div', { style: { display: 'none', marginTop: '2px' } },
        h('div', { class: 'wd-form-hint', style: { marginBottom: '4px' } }, '绑定 Zotero 中已有的集合（不新建集合）'),
        existingSelect,
        zErr,
        h('label', { class: 'wd-radio-row' }, subChk, h('span', null, '包含子集合中的文献')),
      )
      nameInput.addEventListener('input', () => { if (nameErr.textContent) setFieldErr(nameInput, nameErr, '') })
      existingSelect.addEventListener('change', () => { if (zErr.textContent) setFieldErr(existingSelect, zErr, '') })
      radioNew.addEventListener('change', () => {
        if (radioNew.checked) { mode = 'new'; existingWrap.style.display = 'none'; if (zErr.textContent) setFieldErr(existingSelect, zErr, '') }
      })
      radioNone.addEventListener('change', () => {
        if (radioNone.checked) { mode = 'none'; existingWrap.style.display = 'none'; if (zErr.textContent) setFieldErr(existingSelect, zErr, '') }
      })
      radioOld.addEventListener('change', () => {
        if (radioOld.checked) {
          mode = 'existing'
          existingWrap.style.display = 'block'
          ensureCollections(existingSelect)
        }
      })

      const createBtn = h('button', { class: 'wd-btn wd-btn-primary', dataset: { wdRole: 'create-project' } }, '创建项目')
      createBtn.addEventListener('click', async () => {
        const name = nameInput.value.trim()
        setFieldErr(nameInput, nameErr, '')
        setFieldErr(existingSelect, zErr, '')
        errBox.textContent = ''
        if (!name) { setFieldErr(nameInput, nameErr, '请填写题目'); nameInput.focus(); return }
        const requestedMode = mode
        const zBody = { mode: requestedMode, includeSubcollections: requestedMode !== 'none' && subChk.checked }
        if (requestedMode === 'existing') {
          if (!existingSelect.value) { setFieldErr(existingSelect, zErr, '请选择一个 Zotero 集合'); existingSelect.focus(); return }
          zBody.collectionKey = existingSelect.value
        }
        createBtn.disabled = true
        createBtn.textContent = requestedMode === 'new' ? '正在创建 Zotero 集合并同步文献…' : (requestedMode === 'none' ? '正在创建项目…' : '正在创建项目并同步文献…')
        errBox.textContent = ''
        try {
          const r = await api('/projects', { method: 'POST', body: { name, subtitle: subInput.value.trim(), citationStyle: styleSel.value, zotero: zBody, model: S.ui.model } })
          closeModal(true)
          S.data.projects = (await api('/projects')).projects || []
          await selectProject(r.project.id, { initialMode: 'library' })
          if (r.warning) toast(r.warning, 'warn')
          else if (requestedMode === 'none') toast('已创建本地项目（未绑定 Zotero）')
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
            nameErr,
            h('div', { class: 'wd-form-hint' }, '论文或专著的题名；也用作导出文件名，绑定 Zotero 时还用作集合名，之后可在写作区顶部随时修改。'),
          ),
          h('div', { class: 'wd-form-row' },
            h('label', null, '副标题（可选）'),
            subInput,
          ),
          h('div', { class: 'wd-form-row' },
            h('label', null, 'Zotero 文献集合'),
            h('label', { class: 'wd-radio-row' }, radioNew, h('span', null, '自动新建集合：在 Zotero 的「写作项目」下新建同名文件夹')),
            h('label', { class: 'wd-radio-row' }, radioOld, h('span', null, '绑定已有的 Zotero 集合')),
            h('label', { class: 'wd-radio-row' }, radioNone, h('span', null, '暂不绑定 Zotero：仅创建本地写作项目，不连接 Zotero')),
            existingWrap,
            h('div', { class: 'wd-form-hint' }, '绑定 Zotero 时项目与集合一一对应；不绑定则只保存本地项目，仍可正常写作、导入笔记和导出。'),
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
      const summary = `章节 ${stats.chapterCount || 0} · 笔记 ${stats.noteCount || 0}${stats.annotationCount ? ` · 批注 ${stats.annotationCount}` : ''} · 文献 ${stats.refCount || 0}`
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

    /** 项目设置已并入设置中心「当前项目 → 项目信息」；保留旧函数名作为调用入口。 */
    function openProjectSettings() {
      if (!S.data.project) return
      openSettingsPanel('project-info')
    }

    /* —— 文章标题 = 项目名称（2026-12-21）；批次 2：题名编辑改为弹窗；批次 8：弹窗只保留主标题 / 副标题（去掉英文标题输入）
     *
     * 数据源：project.name（主标题，顶栏 / ④ 纸面 / 首页项目卡 / 导出题名共用）、project.subtitle。
     * 旧数据里的 project.titleEn 仍保留在后端与导出链路里（兼容旧稿），界面不再提供输入与展示。
     */

    /** 保存题名（主标题 name、副标题 subtitle）：合并成一次 PATCH，同步当前项目、首页列表与页面标题节点。 */
    async function commitProjectTitle({ name, subtitle }) {
      const proj = S.data.project
      if (!proj) return { ok: false, error: '没有打开的项目' }
      const cleanName = String(name || '').replace(/\s+/g, ' ').trim()
      if (!cleanName) return { ok: false, error: '主标题不能为空' }
      const cleanSub = String(subtitle || '').replace(/\s+/g, ' ').trim()
      const body = {}
      if (cleanName !== String(proj.name || '')) body.name = cleanName
      if (cleanSub !== String(proj.subtitle || '')) body.subtitle = cleanSub
      if (!Object.keys(body).length) return { ok: true, changed: false }
      try {
        const r = await api(`/projects/${proj.id}`, { method: 'PATCH', body })
        S.data.project = r.project
        if (r.stats) S.data.stats = r.stats
        const pi = (S.data.projects || []).findIndex(p => p.id === proj.id)
        if (pi >= 0) S.data.projects[pi] = { ...S.data.projects[pi], name: r.project.name, subtitle: r.project.subtitle || '' }
        syncProjectTitleDom()
        return { ok: true, changed: true }
      } catch (e) {
        return { ok: false, error: e.message || '修改题名失败' }
      }
    }

    /** 不重绘整树，把页面上所有题名相关节点（顶栏 + ④ 纸面：主标题 / 副标题）同步成最新项目字段。 */
    function syncProjectTitleDom() {
      if (!rootEl || !S.data.project) return
      const proj = S.data.project
      const name = String(proj.name || '')
      const sub = String(proj.subtitle || '').trim()
      for (const el of rootEl.querySelectorAll('[data-proj-title]')) {
        if (el.tagName === 'TEXTAREA') { if (el.value !== name) el.value = name; continue }
        el.textContent = name
        if (el.getAttribute('aria-label')) el.setAttribute('aria-label', '文章标题：' + name)
      }
      for (const el of rootEl.querySelectorAll('[data-proj-subtitle]')) {
        el.textContent = sub
        if (sub) el.removeAttribute('hidden'); else el.setAttribute('hidden', '')
      }
    }

    /** 题名编辑弹窗：主标题（必填）/ 副标题 + 两行实时排版预览；保存走一次 PATCH。 */
    function openProjectTitleModal() {
      const proj = S.data.project
      if (!proj) return false
      if (proj.archivedAt) { toast('项目已归档，当前为只读；取消归档后才能修改标题'); return false }
      const mkField = (label, value, placeholder, keyName, maxLen) => {
        const input = h('input', {
          class: 'wd-input', type: 'text', spellcheck: 'false', placeholder: placeholder || '',
          dataset: { [keyName]: '1' },
        })
        input.value = String(value || '')
        if (maxLen) input.maxLength = maxLen
        return { input, row: h('div', { class: 'wd-form-row' }, h('label', null, label), input) }
      }
      const fName = mkField('主标题', proj.name, '论文或专著的题名（必填）', 'projectTitleNameInput')
      const fSub = mkField('副标题（可选）', proj.subtitle, '如：理论、方法与实践', 'projectTitleSubtitleInput', 200)
      const pvMain = h('div', { class: 'wd-title-preview-main' })
      const pvSub = h('div', { class: 'wd-title-preview-sub' })
      const preview = h('div', { class: 'wd-title-preview' },
        h('div', { class: 'wd-title-preview-cap' }, '纸面题名预览'),
        pvMain, pvSub,
      )
      const errBox = h('div', { class: 'wd-err-text' })
      const paint = () => {
        const n = fName.input.value.trim()
        const s = fSub.input.value.trim()
        pvMain.textContent = n || '（主标题）'
        if (n) pvMain.classList.remove('is-empty'); else pvMain.classList.add('is-empty')
        pvSub.textContent = s
        if (s) pvSub.removeAttribute('hidden'); else pvSub.setAttribute('hidden', '')
        errBox.textContent = ''
      }
      const saveBtn = h('button', { class: 'wd-btn wd-btn-primary', type: 'button', dataset: { projectTitleSave: '1' } }, '保存题名')
      const submit = async () => {
        if (!fName.input.value.trim()) { errBox.textContent = '主标题不能为空'; fName.input.focus(); return }
        if (saveBtn.disabled) return
        saveBtn.disabled = true
        const r = await commitProjectTitle({ name: fName.input.value, subtitle: fSub.input.value })
        saveBtn.disabled = false
        if (!r.ok) { errBox.textContent = r.error || '修改题名失败'; return }
        closeModal(true)
        if (r.changed) toast('题名已更新')
      }
      saveBtn.addEventListener('click', submit)
      for (const f of [fName, fSub]) {
        f.input.addEventListener('input', paint)
        f.input.addEventListener('keydown', e => {
          if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); e.stopPropagation(); submit() }
        })
      }
      paint()
      showModal({
        title: '编辑题名',
        width: 560,
        guard: true,
        content: h('div', { class: 'wd-title-modal' },
          h('div', { class: 'wd-form-hint' }, '主标题与顶栏、写作台首页的项目名称是同一个；副标题用于纸面题名区和整书导出。'),
          fName.row, fSub.row, preview, errBox,
        ),
        footer: [
          h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, '取消'),
          saveBtn,
        ],
      })
      setTimeout(() => { try { fName.input.focus(); fName.input.select() } catch { /* ignore */ } }, 30)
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
        title: archived ? '文章标题（项目已归档，只读）' : '文章标题（点击编辑题名：主标题 / 副标题）',
        'aria-label': '文章标题：' + proj.name,
        dataset: { projTitle: '1' },
        onClick: () => openProjectTitleModal(),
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
