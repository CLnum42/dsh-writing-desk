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

    function openProjectSettings() {
      if (!S.data.project) return
      const nameInput = h('input', { class: 'wd-input', value: S.data.project.name, style: { width: '100%' } })
      const subInput = h('input', { class: 'wd-input', value: S.data.project.subtitle || '', placeholder: '可选', style: { width: '100%' } })
      const includeChk = h('input', { type: 'checkbox', checked: !!S.data.project.zotero?.includeSubcollections })
      const styleSel = h('select', { class: 'wd-select' },
        h('option', { value: 'gb7714' }, 'GB/T 7714-2015（顺序编码制）'),
        h('option', { value: 'apa' }, 'APA 7'),
      )
      styleSel.value = S.data.project.citationStyle || 'gb7714'
      const status = h('div', { class: 'wd-form-hint' })
      showModal({
        title: '项目设置',
        width: 520,
        guard: true,
        content: h('div', null,
          h('div', { class: 'wd-form-row' }, h('label', null, '题目'), nameInput),
          h('div', { class: 'wd-form-row' }, h('label', null, '副标题（可选）'), subInput),
          h('div', { class: 'wd-form-row' }, h('label', null, '默认引用样式'), styleSel),
          h('div', { class: 'wd-form-row' },
            h('label', { class: 'wd-radio-row' }, includeChk, h('span', null, '同步时包含 Zotero 子集合中的文献')),
            h('div', { class: 'wd-form-hint' }, `Zotero 集合键：${S.data.project.zotero?.collectionKey || '—'}（文库 ${S.data.project.zotero?.libraryID ?? '—'}）`),
          ),
          status,
        ),
        footer: [
          h('button', { class: 'wd-btn wd-btn-danger', style: { marginRight: 'auto' }, onClick: async () => {
            const ok = await confirmDialog({ title: '删除项目', message: `确定删除项目「${S.data.project.name}」吗？\n将删除本插件保存的本地数据（大纲、笔记、资料、版本），但不会删除 Zotero 中的集合。`, confirmText: '删除项目', danger: true })
            if (!ok) return
            try {
              await api(`/projects/${S.data.project.id}`, { method: 'DELETE' })
              closeAllModals()
              S.data.project = null   // 项目已删除：不要再为它排队保存
              backHome()
              toast('项目已删除')
            } catch (e) { status.textContent = e.message; status.className = 'wd-err-text' }
          } }, '删除项目'),
          h('button', { class: 'wd-btn', onClick: async () => {
            status.textContent = '正在同步 Zotero 文献…'; status.className = 'wd-form-hint'
            try {
              const r = await api(`/projects/${S.data.project.id}/sync`, { method: 'POST', body: {} })
              S.data.refs = r.refs || []
              S.data.project.lastSyncAt = r.lastSyncAt
              status.textContent = `已同步 ${r.count} 条文献`
              render()
            } catch (e) { status.textContent = '同步失败：' + e.message; status.className = 'wd-err-text' }
          } }, '立即同步文献'),
          h('button', { class: 'wd-btn wd-btn-primary', onClick: async () => {
            try {
              const body = { name: nameInput.value.trim() || S.data.project.name, subtitle: subInput.value.trim(), includeSubcollections: includeChk.checked, citationStyle: styleSel.value }
              const r = await api(`/projects/${S.data.project.id}`, { method: 'PATCH', body })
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
