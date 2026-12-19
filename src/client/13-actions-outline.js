    /* ───────────────────────── actions: outline ───────────────────────── */

    /** 层级上限提示（章 / 节 / 小节，见《四段工作流改版设计稿》§8.1）。 */
    const DEPTH_LIMIT_TIP = `最多三级大纲（章 / 节 / 小节）`

    function addChapter(parentId = null) {
      if (!S.data.project) return null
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
        S.data.outline.push(node)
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
          if (typeof startOutlineRename === 'function' && startOutlineRename(chapterId)) return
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
      S.transient.peek = null
      if (typeof saveUiPrefs === 'function') saveUiPrefs()
    }

    function deleteChapter(chapterId) {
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
        if (S.ui.mode === 'library' && typeof saveUiPrefs === 'function') saveUiPrefs()
        if (S.transient.preview && S.transient.preview.chapterId === chapterId) S.transient.preview = null
        scheduleSave()
        refreshChapterView()
      })
    }

    function moveChapter(chapterId, dir) {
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

    function addSiblingChapter(chapterId) {
      if (!S.data.project) return null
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
      S.transient.peek = null
      S.transient.sel = null
      S.transient.preview = S.transient.preview && S.transient.preview.streaming ? S.transient.preview : null
      refreshChapterView()
      setTimeout(keepFocusInOutline ? focusOutlineRow : focusSelectedChapter, 20)
    }

    /** ⌥↑ / ⌥↓：按大纲顺序切换到上一章 / 下一章。 */
    function selectAdjacentChapter(dir, keepFocusInOutline = false) {
      const flat = flatten(S.data.outline)
      if (!flat.length) return
      const i = flat.findIndex(x => x.node.id === S.ui.selectedChapterId)
      const j = i < 0 ? 0 : Math.min(flat.length - 1, Math.max(0, i + dir))
      const id = flat[j].node.id
      if (id === S.ui.selectedChapterId) { if (keepFocusInOutline) focusOutlineRow(); return }
      expandAncestors(id)
      S.ui.selectedChapterId = id
      S.transient.peek = null
      S.transient.sel = null
      S.transient.preview = S.transient.preview && S.transient.preview.streaming ? S.transient.preview : null
      refreshChapterView()
      setTimeout(keepFocusInOutline ? focusOutlineRow : focusSelectedChapter, 20)
    }

    /** 重命名章节：空白标题忽略（保留原名），否则写回并按章节级刷新。 */
    function renameChapter(chapterId, rawTitle) {
      const hit = findChapter(S.data.outline, chapterId)
      if (!hit) return false
      const next = String(rawTitle || '').replace(/\s+/g, ' ').trim()
      if (!next || next === hit.node.title) return false
      hit.node.title = next
      scheduleSave()
      refreshChapterView()
      return true
    }

    function openImportOutlineModal() {
      const ta = h('textarea', { class: 'wd-textarea', rows: 10, placeholder: '# 一级标题\n## 1.1 二级标题\n# 下一章…', style: { width: '100%' } })
      const modeSel = h('select', { class: 'wd-select' }, h('option', { value: 'replace' }, '替换现有大纲'), h('option', { value: 'append' }, '追加到现有大纲末尾'))
      const fileSel = h('select', { class: 'wd-select' }, h('option', { value: '' }, '（或选择已上传的资料文件）'))
      for (const f of S.data.files) {
        if (f.kind === 'docx' || f.kind === 'markdown' || f.kind === 'txt') fileSel.appendChild(h('option', { value: f.id }, f.name))
      }
      const status = h('div', { class: 'wd-form-hint' })
      const okBtn = h('button', { class: 'wd-btn wd-btn-primary' }, '导入大纲')
      okBtn.addEventListener('click', async () => {
        const body = { mode: modeSel.value }
        if (fileSel.value) body.fileId = fileSel.value
        else {
          if (!ta.value.trim()) { status.textContent = '请粘贴 Markdown 标题，或选择一个资料文件'; status.className = 'wd-err-text'; return }
          body.markdown = ta.value
        }
        okBtn.disabled = true
        try {
          if (!(await flushSave())) { status.textContent = '当前大纲尚未保存成功，请先处理保存问题'; status.className = 'wd-err-text'; okBtn.disabled = false; return }
          body.baseRevision = S.data.outlineRevision
          const r = await api(`/projects/${S.data.project.id}/outline/import`, { method: 'POST', body })
          // 层级上限：超过三级的部分拍平到第三层（不丢节点），拍平后的结构要再存一次
          const clamped = clampOutlineDepth(r.chapters)
          S.data.outline = clamped.nodes
          clearWordCountCache()
          markOutlineSynced()
          if (typeof r.revision === 'number') S.data.outlineRevision = r.revision
          setSaveState('saved')
          closeModal(true)
          if (!S.ui.selectedChapterId || !findChapter(S.data.outline, S.ui.selectedChapterId)) {
            const flat = flatten(S.data.outline)
            S.ui.selectedChapterId = flat.length ? flat[0].node.id : null
          }
          if (clamped.flattened) scheduleSave()
          refreshChapterView()
          toast(clamped.flattened
            ? `已导入 ${r.imported} 个章节（标题按 # 层级生成）；其中 ${clamped.flattened} 个超过三级的章节已拍平到第三层`
            : `已导入 ${r.imported} 个章节（标题按 # 层级生成）`)
        } catch (e) { status.textContent = e.message; status.className = 'wd-err-text'; okBtn.disabled = false }
      })
      showModal({
        title: '导入大纲',
        width: 620,
        guard: true,
        content: h('div', null,
          h('div', { class: 'wd-form-row' }, h('label', null, 'Markdown 标题文本'), ta,
            h('div', { class: 'wd-form-hint' }, '以「# 」开头的行会生成对应层级的章节。Word 文档需在 Word 中应用「标题 1/2/3」样式后上传，再在这里选择该文件。')),
          h('div', { class: 'wd-form-row' }, h('label', null, '已有资料文件（Word / Markdown / txt）'), fileSel),
          h('div', { class: 'wd-form-row' }, h('label', null, '导入方式'), modeSel),
          status,
        ),
        footer: [h('button', { class: 'wd-btn', onClick: () => closeModal() }, '取消'), okBtn],
      })
    }

    async function aiSuggestOutline() {
      if (!S.data.project) return
      if (!requireModel()) return
      const instruction = await promptDialog({
        title: 'AI 建议大纲',
        label: '补充要求（可选）：例如研究对象、章节数量、目标读者、需要涵盖的章节…',
        placeholder: '例如：写一本关于《射雕英雄传》英译本引语翻译策略的专著大纲，分 8 章，每章目标 3000 字',
        quick: ['按学术专著体例，8–10 章，每章目标 3000 字', '按期刊论文体例：引言、文献综述、研究方法、分析、结论', '突出理论框架与案例分析两大部分'],
        confirmText: '生成建议',
      })
      if (instruction === null) return
      toast('AI 正在生成大纲建议…')
      try {
        const r = await api(`/projects/${S.data.project.id}/outline/suggest`, { method: 'POST', body: { provider: S.ui.model.provider, model: S.ui.model.model, instruction } })
        openSuggestPreview(r.chapters)
      } catch (e) { toast('生成大纲建议失败：' + e.message, 'err') }
    }

    function openSuggestPreview(chapters) {
      // 层级上限：预览就按拍平后的结构显示，免得「看到的」和「应用的」不是同一棵树
      const clamped = clampOutlineDepth(chapters)
      const shown = clamped.nodes
      const renderTree = (nodes, depth = 0) => h('div', { style: { marginLeft: depth * 14 + 'px' } }, nodes.map(n =>
        h('div', { style: { padding: '3px 0' } },
          h('div', { style: { fontWeight: depth === 0 ? 600 : 500 } }, `${'· '.repeat(Math.min(depth, 2))}${n.title}`, n.targetWords ? h('span', { class: 'wd-badge', style: { marginLeft: '6px' } }, `目标 ${n.targetWords} 字`) : null),
          n.requirement ? h('div', { class: 'wd-faint', style: { fontSize: '11.5px', marginLeft: '10px' } }, n.requirement) : null,
          n.children?.length ? renderTree(n.children, depth + 1) : null,
        )))
      const modeSel = h('select', { class: 'wd-select' }, h('option', { value: 'replace' }, '替换现有大纲'), h('option', { value: 'append' }, '追加到现有大纲末尾'))
      const body = h('div', null,
        h('div', { class: 'wd-form-hint', style: { marginBottom: '6px' } }, '这是 AI 建议的大纲，尚未应用。确认后才会写入你的大纲：'),
        clamped.flattened ? h('div', { class: 'wd-form-hint', style: { marginBottom: '6px' } }, `其中 ${clamped.flattened} 个章节超过三级，应用时会拍平到第三层（章 / 节 / 小节），不会丢节点。`) : null,
        h('div', { style: { border: '1px solid var(--wd-border-soft)', borderRadius: '8px', padding: '8px 10px', maxHeight: '46vh', overflow: 'auto' } }, renderTree(shown)),
        h('div', { class: 'wd-form-row', style: { marginTop: '10px' } }, h('label', null, '应用方式'), modeSel),
      )
      showModal({
        title: 'AI 大纲建议预览',
        width: 660,
        content: body,
        footer: [
          h('button', { class: 'wd-btn', onClick: () => closeModal() }, '放弃'),
          h('button', { class: 'wd-btn wd-btn-primary', onClick: () => {
            const next = modeSel.value === 'append' ? [...S.data.outline, ...shown] : shown
            S.data.outline = next
            const flat = flatten(S.data.outline)
            if (!S.ui.selectedChapterId || !findChapter(S.data.outline, S.ui.selectedChapterId)) S.ui.selectedChapterId = flat.length ? flat[0].node.id : null
            scheduleSave()
            closeModal(true)
            refreshChapterView()
            toast(clamped.flattened ? `已应用 AI 大纲（${clamped.flattened} 个超过三级的章节已拍平到第三层）` : '已应用 AI 大纲')
          } }, '应用为我的大纲'),
        ],
      })
    }
