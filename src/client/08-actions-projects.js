    /* ───────────────────────── actions: projects ───────────────────────── */

    function openNewProjectModal() {
      const nameInput = h('input', { class: 'wd-input', placeholder: tr('project.namePlaceholder'), style: { width: '100%' }, dataset: { wdRole: 'project-name' } })
      const subInput = h('input', { class: 'wd-input', placeholder: tr('project.subtitlePlaceholder'), style: { width: '100%' } })
      const langSel = h('select', { class: 'wd-select', style: { width: '100%' }, dataset: { wdRole: 'project-language' } },
        h('option', { value: 'zh' }, tr('project.writingLanguageZh')),
        h('option', { value: 'en' }, tr('project.writingLanguageEn')),
      )
      langSel.value = 'zh'
      const styleSel = h('select', { class: 'wd-select', style: { width: '100%' }, dataset: { wdRole: 'project-citation-style' } },
        h('option', { value: 'gb7714' }, tr('project.styleGbOption')),
        h('option', { value: 'apa' }, 'APA 7'),
      )
      styleSel.value = 'gb7714'
      let styleTouched = false
      styleSel.addEventListener('change', () => { styleTouched = true })
      langSel.addEventListener('change', () => {
        createRequestId = ''
        if (!styleTouched) styleSel.value = langSel.value === 'en' ? 'apa' : 'gb7714'
      })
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
      let createRequestId = ''
      const radioNew = h('input', { type: 'radio', name: 'wd-zmode', checked: true, dataset: { zmode: 'new' } })
      const radioOld = h('input', { type: 'radio', name: 'wd-zmode', dataset: { zmode: 'existing' } })
      const radioNone = h('input', { type: 'radio', name: 'wd-zmode', dataset: { zmode: 'none' } })
      const existingSelect = h('select', { class: 'wd-select', style: { width: '100%' } },
        h('option', { value: '' }, tr('project.loadingCollections')))
      const existingWrap = h('div', { style: { display: 'none', marginTop: '2px' } },
        existingSelect,
        zErr,
        h('label', { class: 'wd-radio-row' }, subChk, h('span', null, tr('project.includeSubcollections'))),
      )
      nameInput.addEventListener('input', () => { createRequestId = ''; if (nameErr.textContent) setFieldErr(nameInput, nameErr, '') })
      subInput.addEventListener('input', () => { createRequestId = '' })
      existingSelect.addEventListener('change', () => { createRequestId = ''; if (zErr.textContent) setFieldErr(existingSelect, zErr, '') })
      radioNew.addEventListener('change', () => {
        if (radioNew.checked) { mode = 'new'; createRequestId = ''; existingWrap.style.display = 'none'; if (zErr.textContent) setFieldErr(existingSelect, zErr, '') }
      })
      radioNone.addEventListener('change', () => {
        if (radioNone.checked) { mode = 'none'; createRequestId = ''; existingWrap.style.display = 'none'; if (zErr.textContent) setFieldErr(existingSelect, zErr, '') }
      })
      radioOld.addEventListener('change', () => {
        if (radioOld.checked) {
          mode = 'existing'
          createRequestId = ''
          existingWrap.style.display = 'block'
          ensureCollections(existingSelect)
        }
      })

      const createBtn = h('button', { class: 'wd-btn wd-btn-primary', dataset: { wdRole: 'create-project' } }, tr('project.createBtn'))
      createBtn.addEventListener('click', async () => {
        const name = nameInput.value.trim()
        setFieldErr(nameInput, nameErr, '')
        setFieldErr(existingSelect, zErr, '')
        errBox.textContent = ''
        if (!name) { setFieldErr(nameInput, nameErr, tr('project.nameRequired')); nameInput.focus(); return }
        const requestedMode = mode
        const zBody = { mode: requestedMode, includeSubcollections: requestedMode !== 'none' && subChk.checked }
        if (requestedMode === 'existing') {
          if (!existingSelect.value) { setFieldErr(existingSelect, zErr, tr('project.collectionRequired')); existingSelect.focus(); return }
          zBody.collectionKey = existingSelect.value
        }
        createBtn.disabled = true
        createBtn.textContent = requestedMode === 'new' ? tr('project.creatingZoteroSync') : (requestedMode === 'none' ? tr('project.creatingLocal') : tr('project.creatingExistingSync'))
        errBox.textContent = ''
        // 同一份表单保留同一个 requestId：服务端已创建但响应丢失时，重试直接取回原项目，不重复建项目和 Zotero 集合。
        if (!createRequestId) createRequestId = `pr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
        let r
        try {
          r = await api('/projects', { method: 'POST', body: { name, subtitle: subInput.value.trim(), language: langSel.value, citationStyle: styleSel.value, zotero: zBody, model: S.ui.model, requestId: createRequestId } })
        } catch (e) {
          errBox.textContent = e.message
          createBtn.disabled = false
          createBtn.textContent = tr('project.createBtn')
          return
        }
        closeModal(true)
        try {
          S.data.projects = (await api('/projects')).projects || []
          await selectProject(r.project.id, { initialMode: 'library' })
          if (r.warning) toast(r.warning, 'warn')
          else if (requestedMode === 'none') toast(tr('project.createdLocalToast'))
          else toast(tr('project.createdWithRefsToast', { n: r.refs?.length || 0 }))
        } catch (e) {
          // 项目已经创建成功，这里只是刷新列表 / 打开项目失败：不让用户误以为创建失败而重复点击
          toast(tr('project.createdLoadFailedToast', { msg: (e && e.message) || e }), 'warn')
        }
      })

      showModal({
        title: tr('home.newProject'),
        width: 540,
        guard: true,
        content: h('div', null,
          h('div', { class: 'wd-form-row' },
            h('label', null, tr('project.fieldTitle')),
            nameInput,
            nameErr,
            h('div', { class: 'wd-form-hint' }, tr('project.titleHint')),
          ),
          h('div', { class: 'wd-form-row' },
            h('label', null, tr('project.fieldSubtitle')),
            subInput,
          ),
          h('div', { class: 'wd-form-row' },
            h('label', null, tr('project.writingLanguageLabel')),
            langSel,
            h('div', { class: 'wd-form-hint' }, tr('project.writingLanguageHint')),
          ),
          h('div', { class: 'wd-form-row' },
            h('label', null, tr('project.zoteroCollectionLabel')),
            h('label', { class: 'wd-radio-row' }, radioNew, h('span', null, tr('project.zmodeNew'))),
            h('label', { class: 'wd-radio-row' }, radioOld, h('span', null, tr('project.zmodeExisting'))),
            h('label', { class: 'wd-radio-row' }, radioNone, h('span', null, tr('project.zmodeNone'))),
            existingWrap,
            h('div', { class: 'wd-form-hint' }, tr('project.zoteroNoneHint')),
          ),
          h('div', { class: 'wd-form-row' },
            h('label', null, tr('project.defaultStyleLabel')),
            styleSel,
          ),
          errBox,
        ),
        footer: [
          h('button', { class: 'wd-btn', onClick: () => closeModal() }, tr('common.cancel')),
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
          if (selectEl) selectEl.innerHTML = `<option value="">${escapeText(tr('project.collectionsLoadFailed', { msg: e.message }))}</option>`
          return
        }
      }
      if (selectEl) {
        selectEl.innerHTML = ''
        selectEl.appendChild(h('option', { value: '' }, tr('project.chooseCollection')))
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
        toast(e.message || tr('project.operationFailed'), 'err')
        return null
      }
    }

    /** 项目删除：展示影响统计；重要项目必须输入项目名；删除后 toast 提供「撤销」直接移回。 */
    async function deleteProjectFlow(project, { current = false } = {}) {
      if (!project || !project.id) return false
      const stats = current ? (S.data.stats || project) : project
      const summaryVars = { ch: stats.chapterCount || 0, notes: stats.noteCount || 0, refs: stats.refCount || 0 }
      const summary = stats.annotationCount ? tr('project.deleteSummaryWithAnno', { ...summaryVars, anno: stats.annotationCount }) : tr('project.deleteSummaryNoAnno', summaryVars)
      const base = tr('project.deleteConfirmBody', { name: project.name, summary })
      const ok = project.important
        ? await confirmTypedDialog({
            title: tr('project.deleteImportantTitle'),
            message: tr('project.deleteImportantMessage', { base }),
            expected: project.name,
            confirmText: tr('project.moveToTrashConfirm'),
            hint: tr('project.typedConfirmHint'),
          })
        : await confirmDialog({ title: tr('project.moveToTrashConfirm'), message: base, confirmText: tr('project.moveToTrashConfirm'), danger: true })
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
        toast(tr('project.movedToTrashToast', { name: project.name }), '', {
          duration: 10000,
          action: {
            label: tr('common.undo'),
            onClick: async () => {
              try {
                await api('/trash/restore', { method: 'POST', body: { type: 'project', backupId: r.backupId } })
                await loadProjects()
                toast(tr('project.restoredToast', { name: project.name }))
              } catch (e) { toast(e.message || tr('project.undoFailed'), 'err') }
            },
          },
        })
        return true
      } catch (e) {
        toast(e.message || tr('project.deleteFailed'), 'err')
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
      if (!proj) return { ok: false, error: tr('project.noOpenProject') }
      const cleanName = String(name || '').replace(/\s+/g, ' ').trim()
      if (!cleanName) return { ok: false, error: tr('project.titleEmpty') }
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
        return { ok: false, error: e.message || tr('project.renameFailed') }
      }
    }

    /** 不重绘整树，把页面上所有题名相关节点（顶栏 + ④ 纸面：主标题 / 副标题 + 设置导航当前项目名）同步成最新项目字段。 */
    function syncProjectTitleDom() {
      if (!rootEl || !S.data.project) return
      const proj = S.data.project
      const name = String(proj.name || '')
      const sub = String(proj.subtitle || '').trim()
      for (const el of rootEl.querySelectorAll('[data-proj-title]')) {
        if (el.tagName === 'TEXTAREA') { if (el.value !== name) el.value = name; continue }
        el.textContent = name
        if (el.getAttribute('aria-label')) el.setAttribute('aria-label', tr('project.titleAria', { name }))
      }
      for (const el of rootEl.querySelectorAll('[data-proj-subtitle]')) {
        el.textContent = sub
        if (sub) el.removeAttribute('hidden'); else el.setAttribute('hidden', '')
      }
      if (typeof document !== 'undefined') {
        for (const el of document.querySelectorAll('[data-settings-project-name]')) {
          el.textContent = name
          el.title = name
        }
      }
    }

    /** 题名编辑弹窗：主标题（必填）/ 副标题 + 两行实时排版预览；保存走一次 PATCH。 */
    function openProjectTitleModal() {
      const proj = S.data.project
      if (!proj) return false
      if (proj.archivedAt) { toast(tr('project.archivedReadOnlyToast')); return false }
      const mkField = (label, value, placeholder, keyName, maxLen) => {
        const input = h('input', {
          class: 'wd-input', type: 'text', spellcheck: 'false', placeholder: placeholder || '',
          dataset: { [keyName]: '1' },
        })
        input.value = String(value || '')
        if (maxLen) input.maxLength = maxLen
        return { input, row: h('div', { class: 'wd-form-row' }, h('label', null, label), input) }
      }
      const fName = mkField(tr('project.mainTitleLabel'), proj.name, tr('project.mainTitlePlaceholder'), 'projectTitleNameInput')
      const fSub = mkField(tr('project.fieldSubtitle'), proj.subtitle, tr('project.subtitlePlaceholderShort'), 'projectTitleSubtitleInput', 200)
      const pvMain = h('div', { class: 'wd-title-preview-main' })
      const pvSub = h('div', { class: 'wd-title-preview-sub' })
      const preview = h('div', { class: 'wd-title-preview' },
        h('div', { class: 'wd-title-preview-cap' }, tr('project.paperTitlePreview')),
        pvMain, pvSub,
      )
      const errBox = h('div', { class: 'wd-err-text' })
      const paint = () => {
        const n = fName.input.value.trim()
        const s = fSub.input.value.trim()
        pvMain.textContent = n || tr('project.mainTitleFallback')
        if (n) pvMain.classList.remove('is-empty'); else pvMain.classList.add('is-empty')
        pvSub.textContent = s
        if (s) pvSub.removeAttribute('hidden'); else pvSub.setAttribute('hidden', '')
        errBox.textContent = ''
      }
      const saveBtn = h('button', { class: 'wd-btn wd-btn-primary', type: 'button', dataset: { projectTitleSave: '1' } }, tr('project.saveTitle'))
      const submit = async () => {
        if (!fName.input.value.trim()) { errBox.textContent = tr('project.titleEmpty'); fName.input.focus(); return }
        if (saveBtn.disabled) return
        saveBtn.disabled = true
        const r = await commitProjectTitle({ name: fName.input.value, subtitle: fSub.input.value })
        saveBtn.disabled = false
        if (!r.ok) { errBox.textContent = r.error || tr('project.renameFailed'); return }
        closeModal(true)
        if (r.changed) toast(tr('project.titleUpdatedToast'))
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
        title: tr('project.editTitle'),
        width: 560,
        guard: true,
        content: h('div', { class: 'wd-title-modal' },
          h('div', { class: 'wd-form-hint' }, tr('project.titleModalHint')),
          fName.row, fSub.row, preview, errBox,
        ),
        footer: [
          h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, tr('common.cancel')),
          saveBtn,
        ],
      })
      setTimeout(() => { try { fName.input.focus(); fName.input.select() } catch { /* ignore */ } }, 30)
      return true
    }

    /** 顶栏的文章标题（= 项目名称，完整显示、可就地修改）；返回首页统一走左侧「写作台」按钮，不再保留下拉箭头。 */
    function renderProjectTitle() {
      const proj = S.data.project
      if (!proj) return null
      const archived = !!proj.archivedAt
      const titleEl = h('button', {
        class: 'wd-proj-title',
        type: 'button',
        title: archived ? tr('project.titleArchivedTip') : tr('project.titleEditTip'),
        'aria-label': tr('project.titleAria', { name: proj.name }),
        dataset: { projTitle: '1' },
        onClick: () => openProjectTitleModal(),
      }, proj.name)
      return h('div', { class: 'wd-proj-title-wrap' }, titleEl)
    }
