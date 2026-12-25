    // 版本对比的展示辅助：章节映射、差异统计、词级片段渲染与版本名称/备注编辑。
    // 版本对比 2.0：词级 / 行级切换、并排视图、左侧差异章列表、按章 / 按段局部恢复、任意两个版本互比。
    // 纯文本差异算法在 src/shared/version-diff.js（服务端局部恢复共用同一口径）。

    function vcmpChaptersMap(chapters) {
      const map = new Map()
      for (const item of flatten(chapters || [])) {
        if (item && item.node && item.node.id) map.set(item.node.id, item.node)
      }
      return map
    }

    function vcmpTextsEqual(a, b) {
      return String(a == null ? '' : a) === String(b == null ? '' : b)
    }

    function vcmpCommentsKey(node) {
      try { return commentFingerprint(node && node.comments) } catch { return '' }
    }

    function vcmpNodeChanged(a, b) {
      if (!a || !b) return true
      if (!vcmpTextsEqual(a.draft, b.draft)) return true
      if (!vcmpTextsEqual(a.title, b.title)) return true
      if (!vcmpTextsEqual(a.requirement, b.requirement)) return true
      if (!vcmpTextsEqual(a.gist, b.gist)) return true
      if (!vcmpTextsEqual(a.plan, b.plan)) return true
      if (!vcmpTextsEqual(a.targetWords || '', b.targetWords || '')) return true
      if (vcmpCommentsKey(a) !== vcmpCommentsKey(b)) return true
      return false
    }

    function vcmpNodeMetaLabels(a, b) {
      if (!a) return ['新增章节']
      if (!b) return ['已删除章节']
      const out = []
      if (!vcmpTextsEqual(a.title, b.title)) out.push('标题')
      if (!vcmpTextsEqual(a.requirement, b.requirement)) out.push('写作要求')
      if (!vcmpTextsEqual(a.gist, b.gist)) out.push('摘要')
      if (!vcmpTextsEqual(a.plan, b.plan)) out.push('大纲规划')
      if (!vcmpTextsEqual(a.targetWords || '', b.targetWords || '')) out.push('目标字数')
      if (vcmpCommentsKey(a) !== vcmpCommentsKey(b)) out.push('注释')
      return out
    }

    function vcmpCountRows(rows) {
      let added = 0, removed = 0
      for (const row of rows || []) {
        if (row.kind === 'same') continue
        if (row.kind === 'del') { removed += String(row.aText || '').length; continue }
        if (row.kind === 'add') { added += String(row.bText || '').length; continue }
        for (const op of row.segs || []) {
          if (op.t === 'add') added += String(op.s || '').length
          else if (op.t === 'del') removed += String(op.s || '').length
        }
      }
      return { added, removed }
    }

    function vcmpChangedSourceIndexes(currentDraft, sourceDraft) {
      const set = new Set()
      const rows = vdiffAlignRows(currentDraft || '', sourceDraft || '', { unit: 'paragraph', inline: false })
      for (const row of rows) {
        if (row.kind !== 'same' && row.b !== null && row.b !== undefined) set.add(row.b)
      }
      return set
    }

    function vcmpSegNodes(segs, side) {
      const out = []
      for (const op of segs || []) {
        if (!op || !op.s) continue
        if (side === 'old') {
          if (op.t === 'add') continue
          if (op.t === 'del') out.push(h('del', { class: 'wd-vcmp-del' }, op.s))
          else out.push(op.s)
        } else {
          if (op.t === 'del') continue
          if (op.t === 'add') out.push(h('ins', { class: 'wd-vcmp-add' }, op.s))
          else out.push(op.s)
        }
      }
      return out
    }

    function vcmpReasonLabel(v) {
      if (!v) return ''
      const r = String(v.reason || '')
      if (r === 'commit') return '提交'
      if (r === 'manual') return '手工'
      if (r === 'before-restore') return '恢复前自动'
      if (r === 'before-replace') return '替换前自动'
      if (r === 'before-conflict-overwrite') return '冲突覆盖前自动'
      if (r.indexOf('before') === 0 || r.indexOf('ai') === 0 || r === 'zotero-import' || r === 'export-before') return '自动'
      return ''
    }

    function vcmpVersionOption(v) {
      const label = (v && v.label) || '未命名版本'
      const time = v && v.createdAt ? fmtTime(v.createdAt) : ''
      return time ? `${label} · ${time}` : label
    }

    /** 版本命名 / 备注编辑弹窗（从历史抽屉的铅笔按钮进入）。 */
    function openVersionMetaDialog(v) {
      if (!v || !v.id || !S.data.project) return
      const labelIn = h('input', { class: 'wd-input', type: 'text', maxlength: '80', value: v.label || '', 'aria-label': '版本名称' })
      const noteIn = h('textarea', { class: 'wd-textarea', rows: '3', maxlength: '500', placeholder: '可选：这一版改了什么、为什么保留', 'aria-label': '版本备注' })
      noteIn.value = v.note || ''
      const saveBtn = h('button', { class: 'wd-btn wd-btn-primary' }, '保存')
      const cancelBtn = h('button', { class: 'wd-btn' }, '取消')
      const submit = async () => {
        const label = String(labelIn.value || '').trim()
        if (!label) { toast('版本名称不能为空', 'err'); try { labelIn.focus() } catch { /* ignore */ } return }
        saveBtn.disabled = true
        try {
          const r = await api(`/projects/${S.data.project.id}/versions/${encodeURIComponent(v.id)}`, {
            method: 'PATCH',
            body: { label, note: String(noteIn.value || '').trim() },
          })
          S.data.versions = r.versions || S.data.versions
          closeModal()
          refreshRegions(['history'])
          toast('已更新版本名称与备注')
        } catch (e) {
          saveBtn.disabled = false
          toast('保存失败：' + (e.message || e), 'err')
        }
      }
      saveBtn.addEventListener('click', submit)
      cancelBtn.addEventListener('click', () => closeModal())
      labelIn.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); submit() } })
      showModal({
        title: '版本名称与备注',
        width: 480,
        content: h('div', { class: 'wd-vcmp-metaform' },
          h('div', { class: 'wd-form-row' }, h('label', null, '版本名称'), labelIn),
          h('div', { class: 'wd-form-row', style: { marginTop: '10px' } }, h('label', null, '备注（可选）'), noteIn),
          h('div', { class: 'wd-form-hint' }, `自动记录原因：${vcmpReasonLabel(v) || '手工'}`),
        ),
        footer: [cancelBtn, saveBtn],
      })
      setTimeout(() => { try { labelIn.focus() } catch { /* ignore */ } }, 30)
    }
