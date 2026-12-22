    /* ───────────────────────── render: chapter materials (right pane) ───────────────────────── */

    /** 「可引文献」默认只列前若干条，点「展开全部」再看剩下的（未限定时列出的是整个文献池）。 */
    const REF_PREVIEW_N = 10

    /** ③ 章节右栏的页签：规划（默认）| 文献 | 注释（旧偏好里的 notes 统一落到 plan）。 */
    function matTabNow() {
      const legacyAi = typeof assistantV2Enabled === 'function' && assistantV2Enabled()
      if (S.ui.matTab === 'ai' && !legacyAi) return 'ai'
      return S.ui.matTab === 'refs' ? 'refs' : S.ui.matTab === 'comments' ? 'comments' : 'plan'
    }

    /** 从右栏「规划」点开笔记前记下滚动位置，关闭笔记返回规划时还原。 */
    let matPlanScrollMemo = null

    function chapterMaterials(chapter) {
      const notes = (chapter.noteIds || []).map(id => S.data.notes.find(n => n.id === id)).filter(Boolean)
      const files = (chapter.fileIds || []).map(id => S.data.files.find(f => f.id === id)).filter(Boolean)
      const refKeys = chapter.refKeys || []
      const refs = refKeys.map(k => S.data.refs.find(r => r.key === k)).filter(Boolean)
      return { notes, files, refs, refLimited: refKeys.length > 0 }
    }

    /**
     * 继承自上级节点的材料（设计稿 §8.2）：写作时可见，但**只读**——解除关联要去原节点，
     * 免得同一条关系在两处都能改。顺序：由近及远（父、祖父…），自身已挂的不重复出现。
     */
    function inheritedMaterials(chapter) {
      const out = []
      if (!chapter) return out
      const ownNotes = new Set(chapter.noteIds || [])
      const seen = new Set()
      const nums = numberingOf(S.data.outline || [])
      for (const anc of ancestorNodes(S.data.outline || [], chapter.id)) {
        const num = nums.get(anc.id)
        const from = `${num ? num.number + ' ' : ''}${nodeTitle(anc, num ? num.depth : 0)}`
        for (const id of anc.noteIds || []) {
          if (ownNotes.has(id) || seen.has('note:' + id)) continue
          const n = S.data.notes.find(x => x.id === id)
          if (!n) continue
          seen.add('note:' + id)
          out.push({ kind: 'note', it: n, from })
        }
      }
      return out
    }

    /** 在 ③ 章节右栏打开笔记：记下规划面板的滚动位置，然后停靠到右栏阅读（关闭返回规划）。 */
    function openPlanNoteInDock(noteId) {
      const hit = currentDraftRoot()
      const body = rootEl && rootEl.querySelector('.wd-materials .wd-mat-body.is-plan')
      matPlanScrollMemo = { chapterId: hit ? hit.node.id : null, top: body ? (body.scrollTop || 0) : 0 }
      pinNoteToDock(noteId)
    }

    /** ③ 章节右栏「规划」页：复用 ② 大纲的规划稿（各节规划正文 + 写作设定 + 行内笔记链接），下方附继承自上级的只读笔记。 */
    function buildMaterialsPlanBody(chapter) {
      const sections = boardPlanSections(chapter.id)
      if (!sections.length) return emptyState({ icon: 'pen', title: '这一节还没有可显示的规划。' })
      const paper = h('div', { class: 'wd-plan-paper wd-mat-planpaper' },
        sections.map(sec => boardPlanSection(sec, { inMaterial: true })),
      )
      // 继承自上级的笔记（只读）：排除当前范围（自己 + 下级）已经展示的笔记
      const inScope = new Set()
      for (const sec of sections) for (const id of (sec.node.noteIds || [])) inScope.add(id)
      const inherited = inheritedMaterials(chapter).filter(x => !inScope.has(x.it.id))
      const out = [paper]
      if (inherited.length) {
        out.push(h('details', { class: 'wd-mat-inh wd-plan-inherited' },
          h('summary', { class: 'wd-mat-inh-sum' },
            h('span', { class: 'wd-mat-inh-title' }, '继承自上级'),
            h('span', { class: 'wd-mat-count' }, String(inherited.length)),
            h('span', { class: 'wd-mat-inh-sub' }, '只读'),
          ),
          h('div', { class: 'wd-mat-inh-list' },
            inherited.map(x => matItem(x.kind, x.it, { readOnly: true, from: x.from })),
          ),
        ))
      }
      if (typeof boardPlanQueueMount === 'function') boardPlanQueueMount(paper)
      return out
    }

    function refAuthorsLine(r) {
      const names = (r.creators || []).map(c => c.lastName || c.name || c.firstName || '').filter(Boolean)
      return `${names.slice(0, 2).join(', ') || '佚名'} · ${r.date || 'n.d.'}`
    }

    function noteKindLabel(n) {
      return n.kind === 'zotero-annotation' ? 'Zotero 批注' : n.kind === 'zotero-note' ? 'Zotero 笔记' : n.kind === 'file-block' ? '文件段落' : n.kind === 'ai-chat' ? 'AI 对话' : '笔记'
    }

    function unlinkMaterial(kind, id) {
      const hit = currentDraftRoot()
      if (!hit) return
      const key = kind === 'note' ? 'noteIds' : kind === 'file' ? 'fileIds' : 'refKeys'
      hit.node[key] = (hit.node[key] || []).filter(x => x !== id)
      if (S.transient.matPreview && S.transient.matPreview.id === id) S.transient.matPreview = null
      scheduleSave()
      refreshChapterView()
    }

    /** 材料右栏重绘入口：章节视图刷新 materials，全文视图刷新 body-checks。 */
    function refreshMaterialPane() {
      if (S.ui.mode === 'body' && rootEl && rootEl.querySelector('[data-region="body-checks"]')) refreshRegion('body-checks')
      else refreshRegion('materials')
    }

    /** 点击正文中的外部文献引用：跳到右栏「文献」，把这条夹注涉及的文献全部高亮（并临时置顶限定范围外的）。 */
    function activateCitationReference(rawKey) {
      const keys = splitCiteKeys(rawKey)
      const refs = S.data.refs || []
      const valid = keys.filter(k => refs.some(r => String(r.key) === k))
      if (!valid.length) { toast(`文献池里找不到这篇文献（${keys.join('、') || '空键'}）`, 'warn'); return }
      const body = S.ui.mode === 'body'
      const structural = !S.ui.rightOpen || S.ui.focusMode || (body ? S.ui.bodyPane === false : !!S.ui.dockNote)
      S.transient.matPreview = null
      S.transient.matQuery = ''
      S.ui.dockNote = null
      S.ui.rightOpen = true
      S.ui.focusMode = false
      if (body) {
        S.ui.bodyRightTab = 'refs'
        S.ui.bodyPane = true
      } else {
        S.ui.matTab = 'refs'
        S.transient.citePinnedKeys = valid
      }
      saveUiPrefs()
      if (structural) render()
      else refreshMaterialPane()
      setTimeout(() => {
        try {
          const wanted = new Set(valid)
          const items = rootEl ? Array.from(rootEl.querySelectorAll('.wd-mat-item')) : []
          const targets = items.filter(el => wanted.has(el.getAttribute('data-mat-key')))
          if (!targets.length) return
          if (targets[0].scrollIntoView) targets[0].scrollIntoView({ block: 'center', behavior: 'smooth' })
          for (const el of targets) {
            el.classList.add('is-cite-target')
            setTimeout(() => { try { el.classList.remove('is-cite-target') } catch { /* ignore */ } }, 2200)
          }
        } catch { /* ignore */ }
      }, 50)
    }

    function toggleMatPreview(kind, id) {
      if (S.transient.matPreview && S.transient.matPreview.kind === kind && S.transient.matPreview.id === id) {
        S.transient.matPreview = null
        refreshMaterialPane()
        return
      }
      S.transient.matPreview = { kind, id }
      if (kind === 'file') loadFileText(id)
      if (kind === 'note') {
        const n = S.data.notes.find(x => x.id === id)
        if (n && n.content === undefined) {
          ensureNoteFull(id).then(note => {
            if (note && S.transient.matPreview && S.transient.matPreview.kind === 'note' && S.transient.matPreview.id === id) refreshRegion('materials')
          })
        }
      }
      refreshMaterialPane()
    }

    async function loadFileText(fileId) {
      if (!S.data.project || S.cache.fileText[fileId] !== undefined) return
      S.cache.fileText[fileId] = null // loading
      try {
        const r = await api(`/projects/${S.data.project.id}/files/${fileId}/text`)
        S.cache.fileText[fileId] = r.text || ''
      } catch { S.cache.fileText[fileId] = '' }
      if (S.transient.matPreview && S.transient.matPreview.kind === 'file' && S.transient.matPreview.id === fileId) refreshRegion('materials')
    }

    function matDetail(kind, it, opts = {}) {
      const id = kind === 'ref' ? it.key : it.id
      let body = null
      const actions = []
      if (kind === 'note') {
        body = h('div', { class: 'wd-mat-text' }, it.content === undefined ? '正在读取全文…' : (noteReadableText(noteText(it)) || '（空）'))
        actions.push(h('button', { class: 'wd-btn wd-btn-sm', onClick: () => openNoteModal(it.id) }, '打开编辑'))
        if (it.source && it.source.kind === 'file-block') actions.push(h('button', { class: 'wd-btn wd-btn-sm', title: '在原文里定位这一段（黄色标记）', onClick: () => openSourceLocateModal(it) }, ic('file', 12), '回到原文'))
        else if (it.source) actions.push(h('button', { class: 'wd-btn wd-btn-sm', onClick: () => openExternal('note', it.id) }, ic('external', 12), '在 Zotero 中打开'))
      } else if (kind === 'file') {
        const t = S.cache.fileText[id]
        body = h('div', { class: 'wd-mat-text' }, t === null || t === undefined ? '正在读取…' : (t.trim() ? t.slice(0, 1200) : '（没有可提取的文字）'))
        actions.push(h('button', { class: 'wd-btn wd-btn-sm', onClick: () => openFileModal(it.id) }, '打开预览'))
        actions.push(h('button', { class: 'wd-btn wd-btn-sm', onClick: () => openExternal('file', it.id) }, ic('external', 12), '用默认应用打开'))
      } else {
        body = h('div', { class: 'wd-mat-text' },
          h('div', null, refAuthorsLine(it)),
          it.publication ? h('div', { class: 'wd-faint' }, it.publication) : null,
          it.abstract ? h('div', { style: { marginTop: '4px' } }, String(it.abstract).slice(0, 400)) : null,
          h('div', { class: 'wd-faint', style: { marginTop: '4px' } }, `文献键：${it.key}`),
        )
        actions.push(h('button', { class: 'wd-btn wd-btn-sm', onClick: () => openRefModal(it.key) }, '查看详情'))
        actions.push(h('button', { class: 'wd-btn wd-btn-sm', title: '在正文光标处插入文献引用（按当前引用样式）', onClick: () => insertCitation(it.key) }, ic('link', 12), '插入引用'))
        actions.push(h('button', { class: 'wd-btn wd-btn-sm', onClick: () => openExternal('ref', it.key) }, ic('external', 12), '在 Zotero 中打开'))
      }
      actions.push(opts.readOnly ? null : h('button', { class: 'wd-btn wd-btn-sm wd-btn-danger', onClick: () => unlinkMaterial(kind, id) }, '解除关联'))
      if (opts.readOnly && opts.from) actions.push(h('span', { class: 'wd-faint', title: '继承自上级节点；解除关联要去原节点' }, `来自 ${opts.from}（只读）`))
      return h('div', { class: 'wd-mat-detail' }, body, h('div', { class: 'wd-mat-actions' }, actions))
    }

    /** 读一条笔记：材料面板开着就在右栏就地阅读（不遮正文）；面板收起 / 专注模式时退回速读浮层。 */
    function readNote(id, noteList) {
      if (S.ui.rightOpen && !S.ui.focusMode) pinNoteToDock(id)
      else openNotePeek(id, noteList)
    }

    /** 这条笔记的内容是否已经出现在本章正文里（摘录块的标题，或它来源文献的引用键）。 */
    function noteCitedInDraft(chapter, note) {
      const draft = String((chapter && chapter.draft) || '')
      if (!draft.trim()) return false
      const title = String((note && note.title) || '').trim()
      if (title && draft.includes('【摘录 · ' + title)) return true
      const plain = notePlainText(noteText(note)).replace(/\s+/g, ' ')
      if (plain.length >= 6 && draft.replace(/\s+/g, ' ').includes(plain.slice(0, Math.min(plain.length, 40)))) return true
      const key = note && note.source && (note.source.itemKey || note.source.refKey)
      return !!(key && citedKeysOf(chapter).has(key))
    }

    function matItem(kind, it, opts = {}) {
      const id = kind === 'ref' ? it.key : it.id
      const readOnly = !!opts.readOnly
      // 文献：不折叠抽屉。行内直接给唯一主操作「引用」；点击行打开详情弹窗（低频操作都在弹窗里）。
      if (kind === 'ref') {
        const ch0 = currentChapterForLink()
        const citedHere0 = typeof opts.cited === 'boolean' ? opts.cited : (!!ch0 && citedKeysOf(ch0).has(id))
        // 已按「还没引用 / 已引用」分组时不再给每条重复贴「已引」；只有混排搜索结果里才贴
        const showCitedTag = citedHere0 && !opts.grouped
        return h('div', { class: 'wd-mat-item wd-mat-ref' + (readOnly ? ' inherited' : ''), dataset: { matKind: kind, matKey: id } },
          h('div', {
            class: 'wd-mat-row wd-mat-refrow', draggable: 'true',
            title: '点击查看文献详情；也可以拖到正文里插入引用',
            onClick: () => openRefModal(it.key),
            onDragstart: e => startMaterialDrag(e, kind, it),
          },
            h('div', { class: 't' }, it.title || it.key),
            h('div', { class: 's' }, refAuthorsLine(it),
              opts.from ? h('span', { class: 'wd-mat-tag', title: '继承自上级节点' }, `来自 ${opts.from}`) : null,
              showCitedTag ? h('span', { class: 'wd-mat-tag', title: '这篇文献已经在本章正文中被引用' }, '已引') : null),
            it.publication ? h('div', { class: 'x' }, it.publication) : null,
            h('div', { class: 'wd-mat-refact', onClick: e => e.stopPropagation() },
              h('button', {
                type: 'button', class: 'wd-mat-citebtn',
                title: '在正文光标处插入引用',
                'aria-label': '在正文光标处插入引用',
                onClick: e => { e.stopPropagation(); insertMaterial('ref', it) },
              }, ic('link', 13)),
            ),
          ),
        )
      }
      const expanded = !!(S.transient.matPreview && S.transient.matPreview.kind === kind && S.transient.matPreview.id === id)
      const isNote = kind === 'note'
      const noteSrc = isNote ? noteSourceLabel(it) : ''
      const title = isNote ? noteCardLead(it, 90) : kind === 'file' ? it.name : (it.title || it.key)
      const sub = isNote ? (noteSrc || noteKindLabel(it)) + (isNoteTruncated(it) ? ' · 内容异常' : '')
        : kind === 'file' ? `${kindLabel(it.kind)} · ${fmtSize(it.size)}`
          : refAuthorsLine(it)
      const preview = isNote ? noteCardPreview(it, 110)
        : kind === 'ref' ? (it.publication || '') : ''
      const ch = currentChapterForLink()
      const noteList = ch ? (ch.noteIds || []).filter(x => S.data.notes.some(n => n.id === x)) : []
      // 「用进正文没有」由正文派生，不用手工标记：文献看 [[cite:key]]；笔记看摘录块标题或来源文献的 key
      const citedHere = !!ch && (kind === 'ref'
        ? citedKeysOf(ch).has(id)
        : kind === 'note'
          ? noteCitedInDraft(ch, it)
          : false)
      // 未限定可引文献时，文献池里的条目本来就能用，没有「解除关联」可言；继承来的材料只读
      const canUnlink = !readOnly && (kind !== 'ref' || !!(ch && (ch.refKeys || []).length))
      return h('div', { class: 'wd-mat-item' + (expanded ? ' open' : '') + (readOnly ? ' inherited' : ''), dataset: { matKind: kind, matKey: id } },
        h('div', {
          class: 'wd-mat-row' + (isNote ? ' wd-mat-note' : ''), draggable: 'true',
          title: isNote ? '点击在右栏阅读（边读边写）；拖到正文里可插入整条笔记文字' : '点击展开预览；也可以拖到正文里插入引用',
          onClick: () => { if (isNote) readNote(id, noteList); else toggleMatPreview(kind, id) },
          onDragstart: e => startMaterialDrag(e, kind, it),
        },
          h('div', { class: 't' }, title),
          h('div', { class: 's' },
            h('span', { class: isNote ? 'wd-mat-src' : '', title: isNote ? title : undefined }, sub),
            isNote && noteAiSummaryText(it) ? h('span', { class: 'wd-mat-tag', title: '主行是 AI 生成的内容摘要' }, 'AI 摘要') : null,
            isNote && noteAiSummaryStale(it) ? h('span', { class: 'wd-mat-tag', title: '笔记内容在生成摘要后改过，可重新生成摘要' }, '摘要待更新') : null,
            opts.from ? h('span', { class: 'wd-mat-tag', title: '继承自上级节点；解除关联要去原节点' }, `来自 ${opts.from}`) : null,
            citedHere ? h('span', { class: 'wd-mat-tag', title: '这一项的摘录或引用已经写进本章正文' }, '已引') : null),
          preview ? h('div', { class: 'x' }, preview) : null,
          // 行内操作：三类材料统一为「阅读 / 插入 / 解除」，悬停或键盘聚焦时出现
          h('div', { class: 'wd-mat-rowacts', onClick: e => e.stopPropagation() },
            h('button', {
              class: 'wd-iconbtn',
              title: isNote ? '在右栏阅读这条笔记（边读边写）' : expanded ? '收起预览' : '展开预览',
              'aria-label': isNote ? '在右栏阅读' : '展开或收起预览',
              onClick: e => { e.stopPropagation(); if (isNote) readNote(id, noteList); else toggleMatPreview(kind, id) },
            }, ic('eye', 13)),
            h('button', {
              class: 'wd-iconbtn',
              title: kind === 'ref' ? '在正文光标处插入引用' : '在正文光标处插入整条笔记文字（不解析 Markdown，不带摘录符号）',
              'aria-label': kind === 'ref' ? '插入引用' : '插入笔记全文',
              onClick: e => { e.stopPropagation(); insertMaterial(kind, it) },
            }, ic('link', 13)),
            canUnlink ? h('button', {
              class: 'wd-iconbtn wd-danger',
              title: kind === 'ref' ? '从本节可引文献中移除' : '从本节材料中移除（正文不动）',
              'aria-label': '解除关联',
              onClick: e => { e.stopPropagation(); unlinkMaterial(kind, id) },
            }, ic('close', 12)) : null,
          ),
        ),
        expanded ? matDetail(kind, it, opts) : null,
      )
    }

    /** 搜索框的匹配文本：标题 + 内容 / 路径 / 作者 + 年份 + 键。 */
    function matSearchText(kind, it) {
      if (kind === 'note') return `${it.title || ''} ${notePlainText(noteText(it))}`.toLowerCase()
      if (kind === 'file') return `${it.name || ''} ${it.relPath || ''}`.toLowerCase()
      return `${it.title || ''} ${(it.creators || []).map(c => `${c.lastName || ''} ${c.firstName || ''} ${c.name || ''}`).join(' ')} ${it.date || ''} ${it.publication || ''} ${it.key}`.toLowerCase()
    }

    /** 搜索结果里的「可添加」行：点击即关联到本章，不经过弹窗。 */
    function matAddRow(kind, it) {
      const id = kind === 'ref' ? it.key : it.id
      const title = kind === 'note' ? noteCardLead(it, 80) : kind === 'file' ? it.name : (it.title || it.key)
      const sub = kind === 'note' ? (noteSourceLabel(it) || noteKindLabel(it)) : kind === 'file' ? `${kindLabel(it.kind)} · ${fmtSize(it.size)}` : refAuthorsLine(it)
      return h('button', {
        class: 'wd-mat-addrow', type: 'button', title: '点击关联到本章',
        onClick: () => linkMaterial(kind, id),
      },
        h('span', { class: 't' }, title),
        h('span', { class: 's' }, sub),
        h('span', { class: 'plus' }, ic('plus', 12)),
      )
    }

    const MAT_SEARCH_LIMIT = 12

    /** 右栏文献排序：按第一作者（无作者用标题）→ 年份 → 标题，作者-年份制读者最容易定位。 */
    function sortRefsForSidebar(list) {
      const key = r => {
        const c = (r && Array.isArray(r.creators) && r.creators[0]) || null
        const author = c ? String(c.lastName || c.name || c.firstName || '').trim() : ''
        const year = String((r && r.date) || '').match(/\d{4}/)
        return { author, year: year ? year[0] : '9999', title: String((r && r.title) || '') }
      }
      return [...(Array.isArray(list) ? list : [])].sort((a, b) => {
        const ka = key(a), kb = key(b)
        if (!ka.author && kb.author) return 1
        if (ka.author && !kb.author) return -1
        const ca = ka.author.localeCompare(kb.author, 'zh-Hans-CN', { sensitivity: 'base' })
        if (ca) return ca
        if (ka.year !== kb.year) return ka.year.localeCompare(kb.year)
        return ka.title.localeCompare(kb.title, 'zh-Hans-CN')
      })
    }

    function refGroupHead(label, n) {
      return h('div', { class: 'wd-mat-sec wd-mat-refsec' },
        h('span', null, label),
        h('span', { class: 'wd-mat-refsec-n' }, String(n)),
      )
    }

    /** 文献列表统一结构：上「还没引用」，下「已引用」；组内按作者字母/年份/标题排序。 */
    function buildRefSidebarSections(refList, citedSet, itemOpts) {
      const all = Array.isArray(refList) ? refList : []
      if (!all.length) return emptyState({ compact: true, title: '暂无可引文献' })
      const uncited = sortRefsForSidebar(all.filter(r => !citedSet.has(r.key)))
      const cited = sortRefsForSidebar(all.filter(r => citedSet.has(r.key)))
      const optsFor = (r, c) => (typeof itemOpts === 'function' ? itemOpts(r, c) : (itemOpts || {}))
      // 空组整组省略：全部已引时只留「已引用」，不再显示「还没引用 0 + 都已经引用过了」两行占位
      const out = []
      if (uncited.length) {
        out.push(refGroupHead('还没引用', uncited.length))
        for (const r of uncited) out.push(matItem('ref', r, { ...optsFor(r, false), cited: false, grouped: true }))
      }
      if (cited.length) {
        out.push(refGroupHead('已引用', cited.length))
        for (const r of cited) out.push(matItem('ref', r, { ...optsFor(r, true), cited: true, grouped: true }))
      }
      return out
    }

    /** 搜索模式（只用于「文献」页签）：可添加到本节范围的文献 / 本节已关联的文献 / 未限定时的全池匹配。 */
    function buildMaterialsSearch(chapter, m, q) {
      const linkedRef = new Set(chapter.refKeys || [])
      const addRows = []
      if (m.refLimited) {
        for (const it of S.data.refs) {
          if (linkedRef.has(it.key) || !matSearchText('ref', it).includes(q)) continue
          if (addRows.length >= MAT_SEARCH_LIMIT) break
          addRows.push(matAddRow('ref', it))
        }
      }
      const linkedRows = []
      if (m.refLimited) for (const it of m.refs) if (matSearchText('ref', it).includes(q)) linkedRows.push(matItem('ref', it))
      // 未限定时文献池里的条目本来就可用：列出来供直接插入引用，但不属于「已关联」
      const poolRows = []
      if (!m.refLimited) for (const it of S.data.refs) if (matSearchText('ref', it).includes(q)) poolRows.push(matItem('ref', it))
      const nothing = !addRows.length && !linkedRows.length && !poolRows.length
      return [
        addRows.length ? h('div', { class: 'wd-mat-sec' }, '可添加（点击即加入本节可引范围）') : null,
        addRows.length ? addRows : null,
        linkedRows.length ? h('div', { class: 'wd-mat-sec' }, '已关联') : null,
        linkedRows.length ? linkedRows : null,
        poolRows.length ? h('div', { class: 'wd-mat-sec' }, '可引文献（未限定，全部可用）') : null,
        poolRows.length ? poolRows.slice(0, MAT_SEARCH_LIMIT) : null,
        nothing ? emptyState({ compact: true, title: '没有匹配的文献。' }) : null,
      ]
    }

    /** 章节右栏主体（可由 refreshRegion('materials') 就地重绘）：规划（默认）/ 文献 / 注释。 */
    function buildMaterialsBody() {
      const hit = currentDraftRoot()
      const chapter = hit ? hit.node : null
      if (!chapter) return emptyState({ icon: 'rows', title: '在左侧大纲选择一个章节', hint: '这里会显示这一节的写作规划和可引文献。' })
      const tab = matTabNow()
      if (tab === 'ai') return typeof buildAiChatBody === 'function' ? buildAiChatBody(chapter) : emptyState({ compact: true, title: 'AI 对话不可用。' })
      if (tab === 'plan') return buildMaterialsPlanBody(chapter)
      if (tab === 'comments') return buildChapterCommentsBody(chapter)
      const m = chapterMaterials(chapter)
      const q = String(S.transient.matQuery || '').trim().toLowerCase()
      if (q) return buildMaterialsSearch(chapter, m, q)
      // 「可引文献」：限定了就列本章选中的；没限定就列整个文献池（计数与列表必须一致）
      let refPool = m.refLimited ? m.refs : S.data.refs
      const pinKeys = Array.isArray(S.transient.citePinnedKeys) ? S.transient.citePinnedKeys : []
      const extraPinned = []
      for (const pk of pinKeys) {
        if (!pk || refPool.some(r => r.key === pk) || extraPinned.some(r => r.key === pk)) continue
        const pinned = (S.data.refs || []).find(r => r.key === pk)
        if (pinned) extraPinned.push(pinned)
      }
      if (extraPinned.length) refPool = [...extraPinned, ...refPool.filter(r => !extraPinned.some(p => p.key === r.key))]
      if (tab === 'refs') {
        const refEmpty = m.refLimited
          ? emptyState({ compact: true, title: '已限定范围，但所选文献不在当前文献池中。', action: h('button', { class: 'wd-linkbtn', onClick: () => openRefPickerModal() }, '重新选择') })
          : emptyState({ compact: true, title: '项目文献池还是空的。可在「笔记」视图的「引用」里同步 Zotero 文献。' })
        const refHeadExtra = h('button', {
          class: 'wd-linkbtn',
          title: m.refLimited ? '修改本节可引用的文献范围' : `本节默认可用文献池全部 ${S.data.refs.length} 篇；可以限定为其中一部分`,
          onClick: () => openRefPickerModal(),
        }, m.refLimited ? '修改范围…' : '选择文献…')
        const clearScope = m.refLimited ? h('button', {
          class: 'wd-linkbtn', type: 'button', title: '取消本节限定，恢复使用整个文献池',
          onClick: () => {
            chapter.refKeys = []
            scheduleSave()
            refreshChapterView()
          },
        }, '取消限定') : null
        return [
          h('div', { class: 'wd-mat-subhead' },
            h('span', { class: 'wd-mat-subtitle' }, m.refLimited
              ? h('span', null, '本节限定 ', h('b', null, String(refPool.length)), ' 篇')
              : h('span', null, '全部 ', h('b', null, String(refPool.length)), ' 篇可引')),
            h('span', { class: 'grow' }),
            clearScope,
            refHeadExtra,
          ),
          refPool.length ? buildRefSidebarSections(refPool, citedKeysOf(chapter)) : refEmpty,
        ]
      }
    }

    function materialsHeadTitle(tab) {
      if (tab === 'ai') return 'AI 助手'
      if (tab === 'plan') return '规划'
      if (tab === 'refs') return '文献'
      return '注释'
    }
    function materialsHeadTip(tab) {
      if (tab === 'ai') return 'AI 对话：问这一节（带当前章正文 / 规划 / 选中文字 / 挂接笔记与文献）或问我的笔记（带来源）'
      if (tab === 'plan') return '当前范围的规划正文与行内笔记链接；点笔记在右栏打开，关闭回到规划'
      if (tab === 'refs') return '当前范围的可引文献'
      return '当前范围的注释'
    }
    function materialsScopeLabel(chapter, tab) {
      if (tab === 'ai' && typeof aiChatModeNow === 'function' && aiChatModeNow() === 'notes') return '全部笔记'
      const n = chapter && Array.isArray(chapter.children) ? chapter.children.length : 0
      return n ? `含 ${n} 个小节` : '本节'
    }
    function materialsScopeTip(chapter, tab) {
      if (tab === 'ai' && typeof aiChatModeNow === 'function' && aiChatModeNow() === 'notes') return '范围：全部笔记（跨章节检索）'
      const n = chapter && Array.isArray(chapter.children) ? chapter.children.length : 0
      return n ? `范围：本节及全部下级（共 ${n} 个小节）` : '范围：本节（当前章节）'
    }

    function renderMaterialsPane() {
      const hit = currentDraftRoot()
      const chapter = hit ? hit.node : null
      const matTab = matTabNow()
      const isPlan = matTab === 'plan'
      const isAi = matTab === 'ai'
      const headTitle = materialsHeadTitle(matTab)
      const headTip = materialsHeadTip(matTab)
      const scopeLabel = materialsScopeLabel(chapter, matTab)
      const scopeTip = materialsScopeTip(chapter, matTab)
      const head = renderPaneHeader({
        title: headTitle, titleTitle: headTip, titleClass: 'wd-mat-title',
        scope: scopeLabel, scopeTitle: scopeTip,
        // 规划页签的正文里本来就带小节标题（中间编辑区与左侧大纲也高亮着当前节），右栏头不再重复章节名；文献 / 注释没有这层标题，保留。
        meta: chapter && matTab !== 'plan' ? h('span', { class: 'wd-side-context', title: chapter.title || '未命名章节' }, chapter.title || '未命名章节') : null,
        className: 'wd-side-head',
        onClose: () => togglePane('right'), closeTitle: '收起右栏面板', closeKey: 'materials-right',
      })
      // 搜索即添加：只在「文献」页签出现（规划页有自己的「＋」挂笔记，不占搜索条）
      const searchInput = h('input', {
        class: 'wd-input wd-mat-search', type: 'search', value: S.transient.matQuery || '',
        placeholder: '搜索或添加文献…', 'aria-label': '搜索或添加文献',
        'data-focus-key': 'mat-search',
      })
      searchInput.addEventListener('input', () => { S.transient.matQuery = searchInput.value; refreshRegion('materials') })
      searchInput.addEventListener('keydown', e => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          if (searchInput.value) { searchInput.value = ''; S.transient.matQuery = ''; refreshRegion('materials') } else searchInput.blur()
        } else if (e.key === 'Enter') {
          const first = rootEl && rootEl.querySelector('.wd-mat-addrow')
          if (first) { e.preventDefault(); first.click() }
        }
      })
      const searchRow = chapter && matTab === 'refs'
        ? h('div', { class: 'wd-mat-searchrow' }, h('span', { class: 'wd-mat-searchic' }, ic('search', 13)), searchInput,
            S.transient.matQuery ? h('button', { class: 'wd-linkbtn', onClick: () => { S.transient.matQuery = ''; refreshRegion('materials') } }, '清除') : null)
        : null
      const bodyCls = 'wd-mat-body wd-scroll' + (isPlan ? ' is-plan' : '') + (isAi ? ' is-ai' : '')
      const body = chapter
        ? h('div', { class: bodyCls, 'data-scroll-key': 'materials', 'data-region': 'materials' }, buildMaterialsBody())
        : h('div', { class: bodyCls, 'data-scroll-key': 'materials' }, buildMaterialsBody())
      // 页签：规划（默认，写作时的施工图）/ 文献 / 注释
      let tabs = null
      if (chapter) {
        const m = chapterMaterials(chapter)
        const planN = boardPlanSections(chapter.id).reduce((sum, sec) => sum + boardColumnAll(sec.node.id).length, 0)
        const refN = m.refLimited ? m.refs.length : S.data.refs.length
        const tabKey = matTab
        const commentN = commentsOf(chapter).length
        const tabBtn = (key, label, n, icon, tip) => h('button', {
          class: 'wd-mat-tab' + (tabKey === key ? ' on' : ''),
          type: 'button', role: 'tab', title: tip || undefined, 'data-mat-tab': key, 'aria-selected': String(tabKey === key),
          onClick: () => { if (tabKey === key) return; S.ui.matTab = key; S.transient.citePinnedKeys = []; saveUiPrefs(); render() },
        }, icon ? ic(icon, 12) : null, h('span', null, label), (n === '' || n === null || n === undefined) ? null : h('span', { class: 'wd-mat-tab-n' }, String(n)))
        const showLegacyAi = !(typeof assistantV2Enabled === 'function' && assistantV2Enabled())
        tabs = h('div', { class: 'wd-mat-tabs', role: 'tablist', 'aria-label': '本节参考：规划 / 文献 / 注释' + (showLegacyAi ? ' / AI' : '') },
          tabBtn('plan', '规划', planN, 'pen', '写作规划（当前范围）：规划正文 + 行内笔记链接'),
          tabBtn('refs', '文献', refN, 'book', '本节可引文献'),
          tabBtn('comments', '注释', commentN, 'comment', '本节注释'),
          showLegacyAi ? tabBtn('ai', 'AI', '', 'spark', 'AI 对话：问这一节 / 问我的笔记') : null,
        )
      }
      // 从右栏「规划」点开笔记又关闭回来：还原刚才的滚动位置
      if (isPlan && matPlanScrollMemo) {
        try {
          setTimeout(() => {
            if (!rootEl || !matPlanScrollMemo) return
            const cur = currentDraftRoot()
            const b = rootEl.querySelector('.wd-materials .wd-mat-body.is-plan')
            if (b && cur && matPlanScrollMemo.chapterId === cur.node.id) b.scrollTop = matPlanScrollMemo.top
            matPlanScrollMemo = null
          }, 0)
        } catch { /* ignore */ }
      }
      return h('aside', { class: 'wd-materials', style: { width: paneWidthPx('right') + 'px' } }, head, tabs, searchRow, body)
    }

    /** 切换章节时只重绘材料列表，页签上的条数与头部上下文同步刷新（页签与头部按钮不整块重建，避免输入丢焦）。 */
    function syncMaterialsChrome() {
      const hit = currentDraftRoot()
      if (!hit || !rootEl) return
      const chapter = hit.node
      const m = chapterMaterials(chapter)
      const counts = {
        plan: boardPlanSections(chapter.id).reduce((sum, sec) => sum + boardColumnAll(sec.node.id).length, 0),
        refs: m.refLimited ? m.refs.length : S.data.refs.length,
        comments: commentsOf(chapter).length,
      }
      for (const btn of rootEl.querySelectorAll('.wd-mat-tab[data-mat-tab]')) {
        const k = btn.dataset.matTab
        if (!Object.prototype.hasOwnProperty.call(counts, k)) continue
        const n = btn.querySelector('.wd-mat-tab-n')
        if (n) n.textContent = String(counts[k])
      }
      const ctx = rootEl.querySelector('.wd-materials .wd-side-context')
      if (ctx) { ctx.textContent = chapter.title || '未命名章节'; ctx.title = chapter.title || '未命名章节' }
      const tabNow = matTabNow()
      const titleEl = rootEl.querySelector('.wd-materials .wd-mat-title')
      if (titleEl) {
        const t = materialsHeadTitle(tabNow)
        titleEl.textContent = t
        titleEl.title = materialsHeadTip(tabNow)
      }
      const chip = rootEl.querySelector('.wd-materials .wd-scope-chip')
      if (chip) {
        chip.textContent = materialsScopeLabel(chapter, tabNow)
        chip.title = materialsScopeTip(chapter, tabNow)
      }
    }
