    /* ───────────────────────── actions: 导入完整稿件（Word / Markdown） ───────────────────────── */

    /**
     * 导入一份已经写好的完整稿件：与「导入大纲」只取标题不同，
     * 这里把标题层级、每章正文、脚注 / 尾注（→ 章节注释）一起搬进写作台。
     * 图片不随稿导入（保留图题文字并告知数量）；替换模式导入前服务端会自动留一份 before-import 快照。
     */
    function openImportManuscriptModal() {
      if (!S.data.project) return
      let pickedFile = null
      const fileInput = h('input', { type: 'file', accept: '.md,.markdown,.docx', style: { display: 'none' }, 'aria-hidden': 'true', tabIndex: '-1' })
      const fileLabel = h('span', { class: 'wd-form-hint', style: { marginLeft: '8px' } }, '未选择文件')
      const pickBtn = h('button', { class: 'wd-btn wd-btn-sm', type: 'button', onClick: () => fileInput.click() }, ic('upload', 13), '选择文件…')
      fileInput.addEventListener('change', () => {
        pickedFile = (fileInput.files && fileInput.files[0]) || null
        fileLabel.textContent = pickedFile ? `${pickedFile.name}（${Math.max(1, Math.round(pickedFile.size / 1024))} KB）` : '未选择文件'
        if (pickedFile) ta.disabled = true
      })
      const ta = h('textarea', { class: 'wd-textarea', rows: 8, placeholder: '# 第一章 绪论\n\n正文段落…\n\n## 1.1 研究背景\n\n正文段落，可带脚注[^1]。\n\n[^1]: 脚注内容', style: { width: '100%' } })
      ta.addEventListener('input', () => { if (String(ta.value || '').trim()) { pickedFile = null; fileInput.value = ''; fileLabel.textContent = '未选择文件'; ta.disabled = false } })
      const modeSeg = h('div', { class: 'wd-seg', role: 'group', 'aria-label': '导入方式' })
      let mode = S.data.outline.length ? 'append' : 'replace'
      const refreshMode = () => {
        modeSeg.replaceChildren()
        ;[['append', '追加到现有大纲末尾'], ['replace', '替换现有大纲（导入前自动备份）']].forEach(([k, label]) => {
          modeSeg.appendChild(h('button', {
            class: 'wd-seg-btn' + (mode === k ? ' on' : ''), type: 'button', 'aria-pressed': mode === k ? 'true' : 'false',
            disabled: k === 'append' && !S.data.outline.length,
            title: k === 'append' && !S.data.outline.length ? '当前项目还没有章节，只能替换' : undefined,
            onClick: () => { mode = k; refreshMode() },
          }, label))
        })
      }
      refreshMode()
      const status = h('div', { class: 'wd-form-hint' })
      const okBtn = h('button', { class: 'wd-btn wd-btn-primary', type: 'button' }, '导入稿件')
      okBtn.addEventListener('click', async () => {
        const hasText = String(ta.value || '').trim().length > 0
        if (!pickedFile && !hasText) {
          status.textContent = '请选择 Word / Markdown 文件，或把 Markdown 稿件内容粘贴到下面的文本框'
          status.className = 'wd-err-text'
          return
        }
        okBtn.disabled = true
        status.className = 'wd-form-hint'
        status.textContent = '正在解析稿件并生成章节…'
        try {
          if (!(await flushSave())) { status.textContent = '当前大纲尚未保存成功，请先处理保存问题'; status.className = 'wd-err-text'; okBtn.disabled = false; return }
          const body = { mode, baseRevision: S.data.outlineRevision }
          if (pickedFile) {
            body.dataBase64 = await fileToBase64(pickedFile)
            body.filename = pickedFile.name || '稿件'
            body.format = /\.docx$/i.test(pickedFile.name || '') ? 'docx' : 'md'
          } else {
            body.markdown = ta.value
            body.filename = `粘贴的稿件-${new Date().toISOString().slice(0, 10)}.md`
            body.format = 'md'
          }
          const r = await api(`/projects/${S.data.project.id}/manuscript/import`, { method: 'POST', body })
          S.data.outline = Array.isArray(r.chapters) ? r.chapters : []
          try { if (typeof clearWordCountCache === 'function') clearWordCountCache() } catch { /* ignore */ }
          try { if (typeof markOutlineSynced === 'function') markOutlineSynced() } catch { /* ignore */ }
          if (typeof r.revision === 'number') S.data.outlineRevision = r.revision
          try { setSaveState('saved') } catch { /* ignore */ }
          closeModal(true)
          if (!S.ui.selectedChapterId || !findChapter(S.data.outline, S.ui.selectedChapterId)) {
            const flat = flatten(S.data.outline)
            S.ui.selectedChapterId = flat.length ? flat[0].node.id : null
          }
          try { refreshChapterView() } catch { /* ignore */ }
          const st = r.stats || {}
          const parts = [`已导入 ${r.imported || 0} 个章节`, `${st.words || 0} 字`]
          if (st.notes) parts.push(`${st.notes} 条脚注 → 注释`)
          if (r.flattened) parts.push(`${r.flattened} 个超过三级的章节已拍平到第三级`)
          toast(`稿件导入完成：${parts.join(' · ')}`)
          if (Array.isArray(r.warnings) && r.warnings.length) toast(r.warnings[0], 'warn')
        } catch (e) {
          status.textContent = (e && e.message) || String(e)
          status.className = 'wd-err-text'
          okBtn.disabled = false
        }
      })
      showModal({
        title: '导入完整稿件（Word / Markdown）',
        width: 660,
        guard: true,
        content: h('div', null,
          h('div', { class: 'wd-form-row' }, h('label', null, '稿件文件'), h('div', { style: { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '6px' } }, pickBtn, fileLabel, fileInput),
            h('div', { class: 'wd-form-hint' }, '支持 .docx（段落应用了「标题 1/2/3」等样式）与 .md / .markdown。标题层级会变成章节树，每章正文写进草稿；脚注 / 尾注会转成该章注释（正文标记自动重新编号）。行内 [[cite:key]] 等结构化标记保持为引用节点；图片不随稿导入（保留图题文字）。')),
          h('div', { class: 'wd-form-row' }, h('label', null, '或直接粘贴 Markdown 稿件'), ta),
          h('div', { class: 'wd-form-row' }, h('label', null, '导入方式'), modeSeg),
          status,
        ),
        footer: [h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, '取消'), okBtn],
      })
    }
