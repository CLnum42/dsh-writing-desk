    /* ───────────────────────── actions: outline ───────────────────────── */

    /** 层级上限提示（章 / 节 / 小节，见《四段工作流改版设计稿》§8.1）。 */
    const DEPTH_LIMIT_TIP = `最多三级大纲（章 / 节 / 小节）`

    function addChapter(parentId = null) {
      if (!S.data.project) return null
      if (projectIsArchived()) { toast('项目已归档，当前为只读；取消归档后才能修改章节结构', 'warn'); return null }
      let depth = 0
      let parentHit = null
      if (parentId) {
        parentHit = findChapter(S.data.outline, parentId)
        if (!parentHit) return null
        if (parentHit.depth + 1 >= OUTLINE_MAX_DEPTH) {
          toast(`${DEPTH_LIMIT_TIP}：「${nodeTitle(parentHit.node, parentHit.depth)}」下面不能再建层级`, 'warn')
          return null
        }
        depth = parentHit.depth + 1
      }
      const node = newChapter(`新${levelName(depth)}`)
      if (parentHit) {
        parentHit.node.children = parentHit.node.children || []
        parentHit.node.children.push(node)
        S.ui.collapsed[parentId] = false
      } else {
        appendOutlineRoot(node)
      }
      S.ui.selectedChapterId = node.id
      markPickedInOrganize(node.id)
      S.transient.preview = null
      scheduleSave()
      refreshChapterView()
      focusNewChapterTitle(node.id)
      return node.id
    }

    /** 新建 / 插入章节后让用户直接改名：优先在大纲行内就地重命名，大纲没露出时退回编辑区标题。 */
    function focusNewChapterTitle(chapterId) {
      setTimeout(() => {
        try {
          if (startOutlineRename(chapterId)) return
          const inp = rootEl && rootEl.querySelector('.wd-chapter-title')
          if (inp) { inp.focus(); inp.select() }
        } catch { /* ignore */ }
      }, 40)
    }

    /** 整理页里新建 / 切换章节时，把它记为「已显式点选」（与整理左栏点选共用同一份状态）。 */
    function markPickedInOrganize(chapterId) {
      if (S.ui.mode !== 'library') return
      S.ui.selectedChapterId = chapterId
      S.ui.orgPicked = true
      S.transient.sel = null
      saveUiPrefs()
    }

    function deleteChapter(chapterId) {
      if (projectIsArchived()) { toast('项目已归档，当前为只读；取消归档后才能修改章节结构', 'warn'); return }
      const hit = findChapter(S.data.outline, chapterId)
      if (!hit) return
      confirmDialog({ title: '删除章节', message: `确定删除章节「${hit.node.title}」${hit.node.children?.length ? `及其 ${hit.node.children.length} 个子章节` : ''}吗？\n（该操作会随自动保存生效；需要找回时可从历史版本恢复）`, confirmText: '删除', danger: true }).then(ok => {
        if (!ok) return
        const again = findChapter(S.data.outline, chapterId)
        if (!again) return
        again.siblings.splice(again.index, 1)
        if (S.ui.selectedChapterId === chapterId) {
          const flat = flatten(S.data.outline)
          S.ui.selectedChapterId = flat.length ? flat[0].node.id : null
        }
        if (S.ui.mode === 'library') saveUiPrefs()
        if (S.transient.preview && S.transient.preview.chapterId === chapterId) S.transient.preview = null
        scheduleSave()
        refreshChapterView()
      })
    }

    function moveChapter(chapterId, dir) {
      if (projectIsArchived()) { toast('项目已归档，当前为只读；取消归档后才能修改章节结构', 'warn'); return }
      const hit = findChapter(S.data.outline, chapterId)
      if (!hit) return
      const j = hit.index + dir
      if (j < 0 || j >= hit.siblings.length) return
      const arr = hit.siblings
      ;[arr[hit.index], arr[j]] = [arr[j], arr[hit.index]]
      scheduleSave()
      refreshChapterView()
      setTimeout(focusOutlineRow, 20)
    }

    /** id 是否等于 maybeChildId，或它位于 id 的子树里。 */
    function isDescendantOrSelf(id, maybeChildId) {
      const hit = findChapter(S.data.outline, id)
      if (!hit) return false
      if (id === maybeChildId) return true
      return flatten(hit.node.children || []).some(x => x.node.id === maybeChildId)
    }

    /** 拖拽落点：before / after 放到目标同级，inside 放进目标成为最后一个子章节。 */
    function moveChapterTo(id, targetId, position) {
      if (!S.data.project || !id || !targetId || id === targetId) return false
      if (projectIsArchived()) { toast('项目已归档，当前为只读；取消归档后才能修改章节结构', 'warn'); return false }
      if (isDescendantOrSelf(id, targetId)) { toast('不能把章节移到它自己的子章节里', 'warn'); return false }
      const src = findChapter(S.data.outline, id)
      const tgt = findChapter(S.data.outline, targetId)
      if (!src || !tgt) return false
      // 层级上限：落点深度 + 被拖子树高度不能超过三级（先判再改，避免改了一半被拒）
      const placeDepth = position === 'inside' ? tgt.depth + 1 : tgt.depth
      if (placeDepth + subtreeHeight(src.node) > OUTLINE_MAX_DEPTH) {
        toast(`${DEPTH_LIMIT_TIP}：这样放会超出层级上限`, 'warn')
        return false
      }
      const node = src.node
      src.siblings.splice(src.index, 1)
      const again = findChapter(S.data.outline, targetId)
      if (!again) return false
      if (position === 'inside') {
        again.node.children = again.node.children || []
        again.node.children.push(node)
        S.ui.collapsed[targetId] = false
      } else {
        again.siblings.splice(position === 'before' ? again.index : again.index + 1, 0, node)
      }
      scheduleSave()
      refreshChapterView()
      const verb = position === 'inside' ? '移入' : position === 'before' ? '移到上方' : '移到下方'
      toast(`「${node.title || '未命名章节'}」已${verb}「${tgt.node.title || '未命名章节'}」`)
      return true
    }

    /** 目录结构变化后，按最新章节顺序重写所有交叉引用标签（章节「第 N 节」与表格「表 N」），并同步内存文档 / 活动编辑器。 */
    function refreshOutlineXrefLabels() {
      const flat = flatten(S.data.outline || [])
      const labels = new Map()
      const nums = numberingOf(S.data.outline || [])
      for (const [id, v] of nums) labels.set(id, `第 ${v.number} 节`)
      let tableSeq = 0
      for (const x of flat) {
        const n = x.node || {}
        let md = String(n.draft || '')
        if (!md && n.doc) { try { md = richDocToMarkdown(n.doc) } catch { /* ignore */ } }
        const re = /^\s*\[\[tablecap:([^|\]\n]+)\|/gm
        let m
        while ((m = re.exec(md))) labels.set(m[1], `表 ${++tableSeq}`)
      }
      const patchDoc = doc => {
        let changed = false
        const walk = list => {
          for (const n of Array.isArray(list) ? list : []) {
            if (!n || typeof n !== 'object') continue
            if (n.type === 'xref' && n.attrs) {
              const next = labels.get(String(n.attrs.targetId || ''))
              if (next && n.attrs.label !== next) { n.attrs.label = next; changed = true }
            }
            if (Array.isArray(n.content)) walk(n.content)
          }
        }
        walk(doc && doc.content)
        return changed
      }
      let dataChanged = false
      for (const x of flat) {
        const n = x.node || {}
        if (n.planDoc && patchDoc(n.planDoc)) dataChanged = true
        if (n.doc && patchDoc(n.doc)) { try { n.draft = richDocToMarkdown(n.doc) } catch { /* ignore */ } dataChanged = true }
      }
      const patchView = view => {
        if (!view || !view.state || !view.state.doc) return
        let tr = null
        view.state.doc.descendants((node, pos) => {
          if (!node || node.type.name !== 'xref') return
          const attrs = node.attrs || {}
          const next = labels.get(String(attrs.targetId || ''))
          if (!next || attrs.label === next) return
          if (!tr) tr = view.state.tr
          tr.setNodeMarkup(pos, undefined, { ...attrs, label: next })
        })
        if (tr) { try { view.dispatch(tr) } catch { /* ignore */ } }
      }
      const maps = [S.transient && S.transient.richChapterEditors, S.transient && S.transient.boardPlanEditors]
      for (const map of maps) {
        if (!map || typeof map.values !== 'function') continue
        for (const e of map.values()) patchView(e && e.handle && e.handle.view)
      }
      if (dataChanged) { try { scheduleSave() } catch { /* ignore */ } }
    }

    function addSiblingChapter(chapterId) {
      if (!S.data.project) return null
      if (projectIsArchived()) { toast('项目已归档，当前为只读；取消归档后才能修改章节结构', 'warn'); return null }
      const hit = findChapter(S.data.outline, chapterId)
      if (!hit) return null
      const node = newChapter(`新${levelName(hit.depth)}`)
      hit.siblings.splice(hit.index + 1, 0, node)
      S.ui.selectedChapterId = node.id
      markPickedInOrganize(node.id)
      S.transient.preview = null
      scheduleSave()
      refreshChapterView()
      focusNewChapterTitle(node.id)
      return node.id
    }

    /** 展开某个章节的所有祖先（键盘切换章节时保证目标行可见）。 */
    function expandAncestors(chapterId) {
      const walk = (nodes, chain) => {
        for (const n of nodes || []) {
          if (n.id === chapterId) { for (const a of chain) S.ui.collapsed[a.id] = false; return true }
          if (n.children && n.children.length && walk(n.children, [...chain, n])) return true
        }
        return false
      }
      walk(S.data.outline, [])
    }

    function selectChapter(chapterId, keepFocusInOutline = false) {
      if (S.ui.selectedChapterId === chapterId) return
      S.ui.selectedChapterId = chapterId
      { try { rememberWritingCaret(chapterId) } catch { /* ignore */ } }
      S.transient.sel = null
      S.transient.preview = S.transient.preview && S.transient.preview.streaming ? S.transient.preview : null
      refreshChapterView()
      setTimeout(keepFocusInOutline ? focusOutlineRow : focusSelectedChapter, 20)
    }

    /** ⌥↑ / ⌥↓（大纲行）：按大纲顺序逐行切换到上一章 / 下一章。 */
    function selectAdjacentChapter(dir, keepFocusInOutline = false) {
      const flat = flatten(S.data.outline)
      if (!flat.length) return
      const i = flat.findIndex(x => x.node.id === S.ui.selectedChapterId)
      const j = i < 0 ? 0 : Math.min(flat.length - 1, Math.max(0, i + dir))
      const id = flat[j].node.id
      if (id === S.ui.selectedChapterId) { if (keepFocusInOutline) focusOutlineRow(); return }
      expandAncestors(id)
      S.ui.selectedChapterId = id
      { try { rememberWritingCaret(id) } catch { /* ignore */ } }
      S.transient.sel = null
      S.transient.preview = S.transient.preview && S.transient.preview.streaming ? S.transient.preview : null
      refreshChapterView()
      setTimeout(keepFocusInOutline ? focusOutlineRow : focusSelectedChapter, 20)
    }

    /**
     * ③ 章节「上一节 / 下一节」的单位：含子节的节点在 ③ 与全部后代合为一张连续纸面，
     * 整块算一节——往后跳时越过它的全部后代，往前跳时落回前一段纸面的第一个节点。
     * 返回 null 表示已经在首 / 尾。
     */
    function adjacentChapterUnitId(fromId, dir) {
      const flat = flatten(S.data.outline || [])
      if (!flat.length) return null
      const i = flat.findIndex(x => x.node.id === fromId)
      if (i < 0) return null
      if (dir > 0) {
        let j = i + 1
        while (j < flat.length && flat[j].depth > flat[i].depth) j++
        return j < flat.length ? flat[j].node.id : null
      }
      let j = i - 1
      if (j < 0) return null
      while (flat[j].depth > 0) {
        let p = j - 1
        while (p >= 0 && flat[p].depth >= flat[j].depth) p--
        if (p < 0) break
        j = p
      }
      return flat[j].node.id
    }

    /** ③ 纸面「下一节 →」与 ⌥↑ / ⌥↓（焦点在纸面时）：按纸张单位切到上一节 / 下一节。 */
    function selectAdjacentChapterUnit(dir) {
      const id = adjacentChapterUnitId(S.ui.selectedChapterId, dir)
      if (!id) { toast(dir > 0 ? '已经是最后一节' : '已经是第一节'); return false }
      expandAncestors(id)
      S.ui.selectedChapterId = id
      S.transient.sel = null
      S.transient.preview = S.transient.preview && S.transient.preview.streaming ? S.transient.preview : null
      refreshChapterView()
      setTimeout(focusSelectedChapter, 20)
      return true
    }

    /** 重命名章节：空白标题忽略（保留原名），超过 60 字拒绝，否则写回并按章节级刷新。 */
    function renameChapter(chapterId, rawTitle) {
      if (projectIsArchived()) { toast('项目已归档，当前为只读；取消归档后才能修改章节标题', 'warn'); return false }
      const hit = findChapter(S.data.outline, chapterId)
      if (!hit) return false
      const next = String(rawTitle || '').replace(/\s+/g, ' ').trim()
      if (!next || next === hit.node.title) return false
      if (chapterTitleLen(next) > CHAPTER_TITLE_MAX) return false
      hit.node.title = next
      scheduleSave()
      refreshChapterView()
      return true
    }

    function openImportOutlineModal() {
      if (projectIsArchived()) { toast('项目已归档，当前为只读；取消归档后才能导入大纲', 'warn'); return }
      const ta = h('textarea', { class: 'wd-textarea', rows: 10, placeholder: '# 一级标题\n## 1.1 二级标题\n# 下一章…', style: { width: '100%' } })
      // 默认「追加」：避免用户直接点导入就把已有大纲与规划稿整树替换；替换需要二次确认
      const modeSel = h('select', { class: 'wd-select' }, h('option', { value: 'append' }, '追加到现有大纲末尾（默认）'), h('option', { value: 'replace' }, '替换现有大纲'))
      const status = h('div', { class: 'wd-form-hint' })
      const okBtn = h('button', { class: 'wd-btn wd-btn-primary' }, '导入大纲')
      const refreshModeHint = () => {
        const flat = flatten(S.data.outline || [])
        if (modeSel.value === 'replace' && flat.length) {
          const planWords = flat.reduce((sum, x) => sum + countWords(String(x.node.plan || '')), 0)
          status.className = 'wd-form-hint'
          status.textContent = `替换会清空现有 ${flat.length} 个章节${planWords ? `（含规划稿约 ${planWords} 字）` : ''}、旧写作要求 / 目标字数与材料挂接；点导入后还会再确认一次。`
        } else if (modeSel.value === 'replace') {
          status.className = 'wd-form-hint'
          status.textContent = '当前还没有章节，替换与追加效果相同。'
        } else {
          status.className = 'wd-form-hint'
          status.textContent = '保留现有大纲，把导入的标题接在末尾。'
        }
      }
      modeSel.addEventListener('change', refreshModeHint)
      refreshModeHint()
      okBtn.addEventListener('click', async () => {
        const mode = modeSel.value === 'replace' ? 'replace' : 'append'
        const body = { mode }
        if (!ta.value.trim()) { status.textContent = '请粘贴以「# 」开头的 Markdown 标题文本'; status.className = 'wd-err-text'; return }
        body.markdown = ta.value
        if (mode === 'replace') {
          const flat = flatten(S.data.outline || [])
          const planWords = flat.reduce((sum, x) => sum + countWords(String(x.node.plan || '')), 0)
          const sure = await confirmDialog({
            title: '替换现有大纲？',
            message: `将用导入内容替换现有全部 ${flat.length} 个章节${planWords ? `（含规划稿约 ${planWords} 字）` : ''}，同时清空旧写作要求 / 目标字数与材料挂接。被替换的章节会进入回收站可从那里找回；导入前也会自动留一份版本备份。`,
            confirmText: '替换现有大纲',
            danger: true,
          })
          if (!sure) { status.className = 'wd-form-hint'; status.textContent = '已取消替换。'; return }
        }
        okBtn.disabled = true
        try {
          if (!(await flushSave())) { status.textContent = '当前大纲尚未保存成功，请先处理保存问题'; status.className = 'wd-err-text'; okBtn.disabled = false; return }
          const beforeChapters = JSON.parse(JSON.stringify(S.data.outline || []))
          body.baseRevision = S.data.outlineRevision
          const r = await api(`/projects/${S.data.project.id}/outline/import`, { method: 'POST', body })
          // 层级上限：超过三级的部分拍平到第三层（不丢节点）。
          // 服务端落盘的还是拍平前的结构：先按服务端原样建立同步基线，再换成拍平后的本地结构并排队保存，
          // 否则基线会把拍平结果当成已同步，后续保存检测不到结构差异，刷新后拍平就丢了。
          const serverChapters = Array.isArray(r.chapters) ? r.chapters : []
          const clamped = clampOutlineDepth(serverChapters)
          setOutlineData(serverChapters)
          clearWordCountCache()
          markOutlineSynced()
          if (typeof r.revision === 'number') S.data.outlineRevision = r.revision
          setSaveState('saved')
          if (clamped.flattened) {
            setOutlineData(clamped.nodes)
            scheduleSave()
          }
          closeModal(true)
          if (!S.ui.selectedChapterId || !findChapter(S.data.outline, S.ui.selectedChapterId)) {
            const flat = flatten(S.data.outline)
            S.ui.selectedChapterId = flat.length ? flat[0].node.id : null
          }
          refreshChapterView()
          const total = typeof r.importedTotal === 'number' ? r.importedTotal : (Array.isArray(serverChapters) ? flatten(serverChapters).length : r.imported)
          const countMsg = total > r.imported ? `已导入 ${r.imported} 个一级章节，共 ${total} 节` : `已导入 ${r.imported} 个一级章节`
          const msg = (clamped.flattened ? `${countMsg}；其中 ${clamped.flattened} 个超过三级的章节已拍平到第三层` : countMsg) + (mode === 'replace' ? '' : '')
          toast(msg, '', {
            action: { label: '撤销导入', onClick: () => undoOutlineImport(beforeChapters, mode) },
            duration: 12000,
          })
        } catch (e) { status.textContent = e.message; status.className = 'wd-err-text'; okBtn.disabled = false }
      })
      showModal({
        title: '导入大纲',
        width: 620,
        guard: true,
        content: h('div', null,
          h('div', { class: 'wd-form-row' }, h('label', null, 'Markdown 标题文本'), ta,
            h('div', { class: 'wd-form-hint' }, '以「# 」开头的行生成对应层级的章节；标题里的「第一章 / 1.1 / 一、」等编号会自动去掉，由写作台统一编号。')),
          h('div', { class: 'wd-form-row' }, h('label', null, '导入方式'), modeSel),
          status,
        ),
        footer: [h('button', { class: 'wd-btn', onClick: () => closeModal() }, '取消'), okBtn],
      })
    }

    /** 导入大纲后的「撤销导入」：用导入前的大纲结构（含规划稿 / 旧写作要求与目标字数 / 材料挂接）覆盖回去。 */
    async function undoOutlineImport(beforeChapters, mode) {
      if (!S.data.project) return
      if (projectIsArchived()) { toast('项目已归档，当前为只读；无法撤销导入', 'warn'); return }
      try {
        const r = await api(`/projects/${S.data.project.id}/outline`, {
          method: 'PUT',
          body: { chapters: outlineStructureNodes(beforeChapters), baseRevision: S.data.outlineRevision },
        })
        setOutlineData(Array.isArray(r.chapters) ? r.chapters : beforeChapters)
        clearWordCountCache()
        markOutlineSynced()
        if (typeof r.revision === 'number') S.data.outlineRevision = r.revision
        setSaveState('saved')
        if (!S.ui.selectedChapterId || !findChapter(S.data.outline, S.ui.selectedChapterId)) {
          const flat = flatten(S.data.outline)
          S.ui.selectedChapterId = flat.length ? flat[0].node.id : null
        }
        refreshChapterView()
        toast(mode === 'replace' ? '已撤销导入，恢复导入前的大纲与规划' : '已撤销导入，已移除刚导入的章节')
      } catch (e) { toast('撤销导入失败：' + (e && e.message ? e.message : e), 'err') }
    }
