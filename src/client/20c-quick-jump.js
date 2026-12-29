/* ───────────────────────── 快速跳转 / 命令面板（⌘K / ⌥⌘K）：─────────────────────────
     *
     * 从任意段一键跳到 章节 / 笔记 / 文献 / 正文段落，或直接执行命令：
     *   · 输入关键词：跨章搜正文（去 Markdown 记号后匹配，片段高亮，Enter 定位到原句并选中）
     *     + 匹配命令 + 章节 / 笔记 / 文献
     *   · 不看关键词只用命令：导出、纸面主题、专注模式、版本提交、AI 检查、外观 / AI 设置、数据与备份、回收站…
     *   · 正文搜索扫全稿章节草稿，空格分词全部命中；每章最多 3 条、整组最多 12 条
     * ⌘K 在 DSH 宿主里被「搜索会话」占用时用 ⌥⌘K；插入文献引用用 ⇧⌘K 或正文里打 [[；⌥⌘/ 快捷键速查（⌘/ 可能被宿主占用）。
     */


    /** 快捷跳转类型徽标：中文原词不变，英文用单数短标签。 */
    function quickJumpKindLabel(labelKey) {
      return tr(labelKey)
    }

    /** 章节草稿 → 去 Markdown 修饰的纯文字（正文搜索与片段展示用；按节点对象缓存，草稿变了重算）。 */
    function quickJumpPlainDraft(node) {
      const draft = String(node && node.draft || '')
      let hit = null
      try { hit = S.cache.qjPlainCache.get(node) } catch { hit = null }
      if (hit && hit.draft === draft) return hit.plain
      let s = draft
      s = s.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
      s = s.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      s = s.replace(/\[\[(?:cite|xref|note|figure|tablecap|tablenote|math)[^\]]*\]\]/g, ' ')
      s = s.replace(/\[\^\d+\]/g, ' ')
      s = s.replace(/^\s{0,3}#{1,6}\s+/gm, '')
      s = s.replace(/^\s{0,3}>\s?/gm, '')
      s = s.replace(/^\s*(?:[-*+]|\d+\.)\s+/gm, '')
      s = s.replace(/^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/gm, ' ')
      s = s.replace(/\*\*|__|`+/g, '')
      s = s.replace(/\*/g, '')
      s = s.replace(/\|/g, ' ')
      s = s.replace(/\\([\\`*_{}\[\]()#+\-.!])/g, '$1')
      s = s.replace(/\s+/g, ' ').trim()
      try { S.cache.qjPlainCache.set(node, { draft, plain: s }) } catch { /* ignore */ }
      return s
    }

    function quickJumpSnippet(plain, idx, len) {
      const from = Math.max(0, idx - 24)
      const to = Math.min(plain.length, idx + len + 44)
      return (from > 0 ? '…' : '') + plain.slice(from, to) + (to < plain.length ? '…' : '')
    }

    /** 片段里的关键词高亮（大小写不敏感；返回 VNode）。 */
    function quickJumpHighlightNode(text, tokens) {
      const list = (tokens || []).filter(Boolean).map(t => String(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).filter(Boolean)
      if (!list.length) return text
      const re = new RegExp('(' + list.join('|') + ')', 'ig')
      const parts = String(text).split(re)
      if (parts.length <= 1) return text
      return h('span', { class: 'wd-qj-snip' }, parts.map((p, i) => (i % 2 === 1 ? h('mark', { class: 'wd-qj-mark' }, p) : p)))
    }

    /** 跨章搜正文：返回 bodyhit 行（章号标题 + 高亮片段 + 本章命中数）。 */
    function quickJumpBodyHits(tokens) {
      const out = []
      if (!tokens || !tokens.length) return out
      const flat = flatten(S.data.outline || [])
      let nums = null
      try { nums = numberingOf(S.data.outline || []) } catch { /* ignore */ }
      const sorted = tokens.slice().sort((a, b) => b.length - a.length)
      const needle = sorted[0]
      for (const x of flat) {
        if (out.length >= 12) break
        const n = x.node
        if (!String(n.draft || '').trim()) continue
        const plain = quickJumpPlainDraft(n)
        const low = plain.toLowerCase()
        let ok = true
        for (const t of tokens) if (low.indexOf(t) < 0) { ok = false; break }
        if (!ok) continue
        let pos = low.indexOf(needle, 0)
        if (pos < 0) continue
        // 同一章内最多给 3 条片段，每条从下一处命中往后找
        let count = 0
        { let p = pos; while (p >= 0 && count < 50) { count++; p = low.indexOf(needle, p + needle.length) } }
        const title = String(n.title || tr('quickJump.untitledSection'))
        const num = nums && nums.get && nums.get(n.id) ? String(nums.get(n.id).number || '') : ''
        const label = num ? String(tr('quickJump.chapter', { n: num })) + ' · ' + title : title
        let shown = 0
        while (pos >= 0 && shown < 3 && out.length < 12) {
          const sn = quickJumpSnippet(plain, pos, needle.length)
          out.push({
            kind: 'bodyhit', id: n.id, icon: 'search', kindLabel: quickJumpKindLabel('quickJump.kindText'),
            title: label, sub: sn + (count > 1 && shown === 0 ? ' · ' + String(tr('quickJump.inThisSection', { n: count })) : ''),
            subNode: quickJumpHighlightNode(sn, tokens),
            needle, hay: low,
          })
          shown++
          pos = low.indexOf(needle, pos + needle.length)
        }
        if (shown === 0) continue
      }
      return out
    }

    /** 命令面板的可执行动作（run 在关闭面板后执行；suggest = 不看关键词时默认列出）。 */
    function quickJumpCommands() {
      const cmds = []
      const add = (id, title, sub, icon, hay, run, suggest) => cmds.push({ kind: 'cmd', id, icon, kindLabel: quickJumpKindLabel('quickJump.kindCommand'), title, sub: sub || '', hay: (title + ' ' + (sub || '') + ' ' + hay).toLowerCase(), run, suggest: !!suggest })
      add('new-note', tr('lib.library.newNote'), tr('quickJump.createBlankNoteMaterials'), 'plus', tr('quickJump.newNoteBlankRecordWrite'), () => { openNoteModal(null) }, true)
      add('new-chapter', tr('quickJump.newSection'), tr('quickJump.addSectionAtEndOutline'), 'plus', tr('quickJump.newSectionAddSectionChapter'), () => {
        addChapter(null)
        if (currentSeg() !== 'organize') setSeg('organize')
        else refreshChapterView()
      }, true)
      add('export-docx', tr('quickJump.exportWordDOCX'), tr('quickJump.scopeStylePreview'), 'download', tr('quickJump.exportWordDocxDocumentSubmission'), () => { openExportModal({}) }, true)
      add('export-md', tr('export.exportMarkdown'), tr('quickJump.exportCurrentScopeAsMd'), 'download', tr('quickJump.exportMarkdownMdText'), () => { exportProject('md') })
      add('import-manuscript', tr('quickJump.importFullManuscriptWordMarkdown'), tr('quickJump.convertTitleBodyFootnotesInto'), 'upload', tr('quickJump.importManuscriptFullTextSection'), () => { openImportManuscriptModal() })
      add('lint', tr('quickJump.localTextLint'), tr('quickJump.terminologyPunctuationWordingNoAI'), 'check', tr('quickJump.lintCheckTerminologyPunctuationTypos'), () => { openTextLintModal() })
      add('book-search', tr('quickJump.bookWideSearchReplace'), tr('quickJump.bodyOutlineNotesReferencesF'), 'search', tr('quickJump.bookSearchFindReplaceFind'), () => { openBookSearch({ replace: true }) })
      add('terminology', tr('quickJump.preferredTerms'), tr('quickJump.standardizeTerminologyCommonMisspellings'), 'book', tr('quickJump.preferredTermsUnifyTerminologyTranslated'), () => { openTerminologyModal() })
      add('look', tr('quickJump.appearancePaperColorIndentGrain'), tr('quickJump.themePaperColorFonts'), 'eye', tr('quickJump.appearanceThemePaperPaperColor'), () => { openSettingsPanel('appearance') }, true)
      add('ai-settings', tr('quickJump.aiSettingsDefaultModelTone'), tr('quickJump.modelToneTerminologyPreferences'), 'spark', tr('quickJump.aiSettingsModelToneTerminology'), () => { openSettingsPanel('assistant') })
      add('focus', tr('editor.focusMode2'), tr('quickJump.bodyOnly'), 'focus', tr('quickJump.focusImmersiveFullScreenParagraph'), () => { togglePane('focus') }, true)
      add('writing-stats', tr('quickJump.writingStats'), tr('quickJump.wordCountRhythmTimeSlot'), 'refresh', tr('quickJump.writingStatsRhythmWordCount'), () => { openWritingStatsModal() }, true)
      add('ai-chat', tr('quickJump.aiAssistantGlobalDrawer'), tr('quickJump.includeContextFromCurrentView'), 'spark', tr('quickJump.aiChatAskAssistantChat'), () => {
        if (!S.data.project) return
        openAssistantV2OrDrawer()
      }, true)
      add('commit', tr('quickJump.commitVersion'), tr('quickJump.commitWholeBookVersion'), 'save', tr('quickJump.versionCommitCommitSnapshotArchive'), () => { openCommitDialog() }, true)
      add('ai-tasks', tr('quickJump.aiTaskLog'), tr('quickJump.last200ModelCalls'), 'spark', tr('quickJump.aiTaskLogHistoryPrompt'), () => { openAiTasksModal() }, true)
      add('shortcuts', tr('quickJump.shortcutCheatSheet'), tr('quickJump.open'), 'bulb', tr('quickJump.shortcutsHelpKeyBindingsShortcut'), () => { openShortcutsModal() })
      add('audit-manuscript', tr('quickJump.aiReviewReadOnlyManuscript'), tr('quickJump.structureCitationsTransitionsTerminology'), 'spark', tr('quickJump.reviewEditCheckFullText'), () => { runManuscriptAudit() })
      add('audit-section', tr('quickJump.reviewSectionReadOnlyAI'), tr('quickJump.currentlySelectedSection'), 'spark', tr('quickJump.checkSectionReviewAuditAi'), () => { if (S.ui.selectedChapterId) runSectionAudit(S.ui.selectedChapterId) })
      add('data', tr('settings.backupRestore'), tr('quickJump.localBackupsTrashGit'), 'settings', tr('quickJump.dataBackupBackupRestoreGit'), () => { openDataPanel() })
      add('trash', tr('quickJump.trash'), tr('quickJump.restoreAccidentallyDeletedProjectsSections'), 'trash', tr('quickJump.trashRestoreDeleteTrash'), () => { openTrashModal() })
      add('project-settings', tr('quickJump.projectSettings'), tr('quickJump.topicCitationStyleZotero'), 'settings', tr('quickJump.projectSettingsProjectZoteroCitation'), () => { openProjectSettings() })
      // 3.4：引用 / 文献 / Zotero 三条命令，命令面板搜「引用」「Zotero」能直接命中动作
      add('cite-here', tr('quickJump.insertCitationCurrentSection'), tr('quickJump.insertCitationAtCursorK'), 'book', tr('quickJump.citationReferenceInsertCrossReference'), () => {
        const cur = (typeof activeRichBodyEntry === 'function') ? activeRichBodyEntry() : null
        if (cur && cur.handle) { try { openRichReferencePicker(rootEl && rootEl.querySelector('.wd-body-rich-toolbar') || document.body, cur.handle, cur.chapter) } catch { /* ignore */ } return }
        openCitePickerAtCaret()
      }, true)
      add('open-refs', tr('quickJump.openReferencePool'), tr('quickJump.browseManageProjectReferences'), 'book', tr('quickJump.referencePoolReferencesFilesReferences'), () => {
        if (currentSeg() !== 'inbox') setSeg('inbox')
        S.ui.libTab = 'refs'
        S.ui.refCollectionKey = ''
        render()
      }, true)
      add('zotero-sync', tr('lib.library.syncZoteroCollections'), tr('quickJump.syncZoteroBibliographyBodyUnchanged'), 'refresh', tr('quickJump.zoteroSyncReferencesCollectionSync'), () => { void syncRefsFromZotero() }, true)
      add('home', tr('shell.backHomeAria'), tr('quickJump.projectList'), 'folder', tr('quickJump.homeBackProjectListHome'), () => { backHome() })
      for (const [k, label, kw] of [
        ['xuan', tr('paper.xuan'), tr('quickJump.xuanXuanPaperOffWhite')],
        ['warm', tr('paper.warm'), tr('quickJump.warmWarmPaperCreamSans')],
        ['ivory', tr('paper.ivory'), tr('quickJump.ivoryIvoryWhiteCoolWhite')],
        ['bamboo', tr('paper.bamboo'), tr('quickJump.bambooBambooGreenTealPale')],
        ['lotus', tr('paper.lotus'), tr('quickJump.lotusLotusPinkPalePink')],
        ['gujuan', tr('paper.gujuan'), tr('quickJump.gujuanAncientScrollOldBook')],
        ['ink', tr('paper.ink'), tr('quickJump.inkInkAtNightDark')],
        ['nightblue', tr('paper.nightblue'), tr('quickJump.nightblueNightReadingBlueDeep')],
        ['auto-time', tr('quickJump.autoXuanPaperByDay'), tr('quickJump.autoAutomaticTimeDayDay')],
        ['auto', tr('paper.followHost'), tr('quickJump.autoFollowHostSystemLight')],
      ]) {
        add('theme-' + k, tr('quickJump.paperTheme', { label: (label) }), tr('quickJump.switchPaperTheme'), 'eye', tr('quickJump.themePaperAppearanceSwitch', { kw: (kw) }), () => { setPaperTheme(k) })
      }
      return cmds
    }

    function quickJumpEntries(query) {
      const out = []
      const raw = String(query || '').trim()
      const tokens = raw ? raw.toLowerCase().split(/\s+/).filter(Boolean) : []
      const matchScore = (hay, titleHay) => {
        if (!tokens.length) return 0
        for (const t of tokens) if (hay.indexOf(t) < 0) return -1
        return titleHay.indexOf(tokens[0]) === 0 ? 0 : titleHay.indexOf(tokens[0]) >= 0 ? 1 : 2
      }
      const pushGroup = (kind, rows, limit) => {
        const scored = []
        rows.forEach((r, i) => {
          const sc = matchScore(r.hay.toLowerCase(), r.title.toLowerCase())
          if (sc >= 0) scored.push({ r, sc, i })
        })
        scored.sort((a, b) => a.sc - b.sc || a.i - b.i)
        scored.slice(0, limit).forEach(x => out.push(x.r))
      }
      // 命令：有关键词时按匹配列出，无关键词时只列几个默认建议
      const cmds = quickJumpCommands()
      const cmdScored = []
      cmds.forEach((r, i) => {
        if (!tokens.length && !r.suggest) return
        const sc = matchScore(r.hay, r.title.toLowerCase())
        if (sc >= 0) cmdScored.push({ r, sc, i })
      })
      cmdScored.sort((a, b) => a.sc - b.sc || a.i - b.i)
      cmdScored.slice(0, 8).forEach(x => out.push(x.r))
      // 正文（跨章搜索，仅有关键词时）
      if (tokens.length) for (const r of quickJumpBodyHits(tokens)) out.push(r)
      // 章节
      let nums = null
      try { nums = numberingOf(S.data.outline || []) } catch { /* ignore */ }
      const chapterRows = flatten(S.data.outline || []).map(x => {
        const n = x.node
        const title = String(n.title || tr('quickJump.untitledSection'))
        const num = nums && nums.get && nums.get(n.id) ? String(nums.get(n.id).number || '') : ''
        const kids = n.children && n.children.length ? ' · ' + String(tr('quickJump.includesSubsections', { n: n.children.length })) : ''
        return { kind: 'chapter', id: n.id, icon: 'pen', kindLabel: quickJumpKindLabel('quickJump.kindChapter'), title, sub: (num ? String(tr('quickJump.section', { n: num })) : String(tr('quickJump.sections'))) + kids, hay: (num + ' ' + title + ' ' + (n.draft || '').slice(0, 80)) }
      })
      pushGroup('chapter', chapterRows, tokens.length ? 8 : 99)
      // 笔记（写作者的笔记，不含 Zotero 原始批注）
      const notes = authorNotes()
      const noteRows = notes.map(n => {
        let plain = ''
        try { plain = notePlainText(noteText(n))} catch { plain = '' }
        plain = String(plain || '').replace(/\s+/g, ' ').trim()
        const title = String(n.title || '').trim() || (plain ? plain.slice(0, 36) : tr('quickJump.untitledNote'))
        const label = noteKindLabel(n)
        return { kind: 'note', id: n.id, icon: 'note', kindLabel: quickJumpKindLabel('quickJump.kindNote'), title, sub: label + (plain && plain !== title ? ' · ' + plain.slice(0, 48) : ''), hay: (title + ' ' + plain) }
      })
      pushGroup('note', noteRows, tokens.length ? 8 : 8)
      // 文献（Zotero 资料池）
      const refRows = (S.data.refs || []).map(r => {
        const title = String(r.title || r.shortTitle || r.key || '').trim() || tr('quickJump.untitledReference')
        const authors = refAuthorsLine(r)
        return { kind: 'ref', id: r.key, icon: 'book', kindLabel: quickJumpKindLabel('quickJump.kindRef'), title, sub: [authors, r.publication || ''].filter(Boolean).join(' · '), hay: (title + ' ' + (r.shortTitle || '') + ' ' + authors + ' ' + (r.publication || '') + ' ' + String(r.key || '') + ' ' + (r.abstract || '')).slice(0, 600) }
      })
      pushGroup('ref', refRows, tokens.length ? 8 : 8)
      return out
    }

    function quickJumpGoChapter(id) {
      expandAncestors(id)
      S.ui.selectedChapterId = id
      S.transient.sel = null
      S.transient.preview = S.transient.preview && S.transient.preview.streaming ? S.transient.preview : null
      if (currentSeg() !== 'draft') setSeg('draft')
      else refreshChapterView()
      setTimeout(() => { try { focusSelectedChapter() } catch { /* ignore */ } }, 30)
    }

    /** 在当前章节的富文本编辑器（或文本域）里找到 needle，选中它并滚到视口中间。 */
    function quickJumpRevealInEditor(chapterId, needle) {
      const nd = String(needle || '').trim()
      if (!nd) return false
      try {
        const editors = typeof S.transient.richChapterEditors !== 'undefined' ? S.transient.richChapterEditors : null
        const entry = editors && editors.get ? editors.get(chapterId) : null
        const view = entry && entry.handle && entry.handle.view
        if (view && view.state && view.state.doc) {
          const chars = []
          const poses = []
          view.state.doc.descendants((node, p) => {
            if (node && node.isText && node.text) {
              for (let i = 0; i < node.text.length; i++) { chars.push(node.text[i]); poses.push(p + i) }
            } else if (node && node.type && node.type.name === 'hard_break') { chars.push(' '); poses.push(p) }
          })
          const joined = chars.join('')
          const idx = joined.toLowerCase().indexOf(nd.toLowerCase())
          if (idx >= 0) {
            const from = poses[idx]
            const to = poses[idx + nd.length - 1] + 1
            if (selectRichEditorRange(entry.handle, from, to, false) || selectRichTextRangeFallback(view, from, to)) {
              try { if (entry.handle.focus) entry.handle.focus() } catch { /* ignore */ }
              return true
            }
          }
        }
      } catch { /* fall through to textarea */ }
      try {
        const ta = draftTextareaOf(chapterId)
        if (ta && typeof ta.value === 'string') {
          const hit = findChapter(S.data.outline || [], chapterId)
          const draft = String(hit && hit.node ? hit.node.draft || '' : '')
          const start = draft.indexOf(nd)
          if (start >= 0 && ta.setSelectionRange) {
            try { ta.focus() } catch { /* ignore */ }
            ta.setSelectionRange(start, start + nd.length)
            if (ta.scrollIntoView) ta.scrollIntoView({ block: 'center' })
            S.transient.sel = { chapterId, start, end: start + nd.length, text: nd, draft }
            return true
          }
        }
      } catch { /* ignore */ }
      return false
    }

    /** 跳到正文搜索结果：切到 ③ 章节 → 选中命中文字并滚到视口中间。 */
    function quickJumpGoBodyHit(it) {
      if (!it) return
      expandAncestors(it.id)
      S.ui.selectedChapterId = it.id
      S.transient.sel = null
      S.transient.preview = S.transient.preview && S.transient.preview.streaming ? S.transient.preview : null
      if (currentSeg() !== 'draft') setSeg('draft')
      else refreshChapterView()
      setTimeout(() => { try { quickJumpRevealInEditor(it.id, it.needle || '') } catch { /* ignore */ } }, 140)
    }

    /** 全书表格清单（按章节与出现顺序全局编号，与导出表号一致），供交叉引用选择与跳转。 */
    function collectProjectTableRefs() {
      const out = []
      let seq = 0
      const flat = flatten(S.data.outline || [])
      for (const x of flat) {
        const n = x.node || {}
        let md = String(n.draft || '')
        if (!md && n.doc) { try { md = richDocToMarkdown(n.doc) } catch { md = '' } }
        const re = /^\s*\[\[tablecap:([^|\]\n]+)\|(.*?)\]\]\s*$/gm
        let m
        while ((m = re.exec(md))) {
          seq++
          out.push({ id: m[1], seq, caption: String(m[2] || '').trim(), chapterId: n.id, chapterTitle: String(n.title || tr('outline.untitledChapter')) })
        }
      }
      return out
    }

    /** 点击正文里的交叉引用：跳到目标章节；目标是表题时滚到表格并短暂高亮。 */
    function jumpToXrefTarget(targetId, label) {
      const tid = String(targetId || '').trim()
      if (!tid || !S.data.project) return false
      const flat = flatten(S.data.outline || [])
      let chapterId = ''
      let isTable = false
      if (flat.some(x => x.node && x.node.id === tid)) chapterId = tid
      else {
        const hit = collectProjectTableRefs().find(t => t.id === tid)
        if (hit) { chapterId = hit.chapterId; isTable = true }
      }
      if (!chapterId) { try { toast(tr('quickJump.crossReferenceTargetNoLonger', { v1: ((label ? `（${label}）` : '')) }), 'warn') } catch { /* ignore */ } return false }
      try { expandAncestors(chapterId) } catch { /* ignore */ }
      if (S.ui.mode === 'body') {
        bodyJumpTo(chapterId)
      } else {
        S.ui.selectedChapterId = chapterId
          S.transient.sel = null
        S.transient.preview = S.transient.preview && S.transient.preview.streaming ? S.transient.preview : null
        if (currentSeg() !== 'draft') setSeg('draft')
        else refreshChapterView()
      }
      if (!isTable) return true
      const safeId = tid.replace(/["\\]/g, '')
      const pid = S.data.project.id
      const flash = tries => {
        let el = null
        try { el = document.querySelector(`.wd-rd-tablecap[data-tablecap-id="${safeId}"]`) } catch { el = null }
        if (el) {
          try { el.scrollIntoView({ block: 'center' }) } catch { /* ignore */ }
          try {
            el.classList.add('is-xref-target')
            setTimeout(() => { if (!S.data.project || S.data.project.id !== pid) return; try { el.classList.remove('is-xref-target') } catch { /* ignore */ } }, 1600)
          } catch { /* ignore */ }
          return true
        }
        if (tries > 0) setTimeout(() => flash(tries - 1), 90)
        return false
      }
      setTimeout(() => flash(12), S.ui.mode === 'body' ? 60 : 120)
      return true
    }

    async function quickJumpGoNote(id) {
      S.ui.libTab = 'notes'
      S.ui.noteFilter = ''
      if (currentSeg() !== 'inbox') setSeg('inbox')
      await openLibDetail('note', id)
    }

    async function quickJumpGoRef(key) {
      S.ui.libTab = 'refs'
      if (currentSeg() !== 'inbox') setSeg('inbox')
      await openLibDetail('ref', key)
    }

    function quickJumpPick(it) {
      closeModal(true)
      if (!it) return
      if (it.kind === 'chapter') quickJumpGoChapter(it.id)
      else if (it.kind === 'note') quickJumpGoNote(it.id)
      else if (it.kind === 'ref') quickJumpGoRef(it.id)
      else if (it.kind === 'bodyhit') quickJumpGoBodyHit(it)
      else if (it.kind === 'cmd' && typeof it.run === 'function') { try { setTimeout(() => it.run(), 0) } catch { /* ignore */ } }
    }

    /** 打开快速跳转 / 命令面板；已在其它弹窗里时不再叠加（与其余弹窗共用模态栈）。 */
    function openQuickJump(initialQuery) {
      if (!S.transient.ready || S.ui.view !== 'project' || !S.data.project) return
      if (modalStack.length) return
      const seq = ++S.transient.qiSeq
      const state = { items: [], idx: 0, rows: [] }
      const input = h('input', {
        class: 'wd-qj-input', type: 'text', spellcheck: 'false', autocomplete: 'off',
        placeholder: tr('quickJump.searchSectionsNotesReferencesCommands'),
        'aria-label': tr('quickJump.quickJumpCommandsSearchSections'),
      })
      if (initialQuery) input.value = String(initialQuery)
      const listEl = h('div', { class: 'wd-qj-list', role: 'listbox', 'aria-label': tr('quickJump.jumpCommandResults') })
      const hint = h('div', { class: 'wd-qj-hint' },
        h('span', null, h('kbd', null, '↑↓'), tr('quickJump.select')),
        h('span', null, h('kbd', null, 'Enter'), tr('quickJump.open2')),
        h('span', null, h('kbd', null, 'Esc'), tr('quickJump.close')),
      )
      const paintSel = () => {
        state.rows.forEach((r, i) => { if (r && r.classList) r.classList.toggle('on', i === state.idx) })
        const cur = state.rows[state.idx]
        if (cur && typeof cur.scrollIntoView === 'function') { try { cur.scrollIntoView({ block: 'nearest' }) } catch { /* ignore */ } }
      }
      const paintList = () => {
        if (seq !== S.transient.qiSeq) return
        state.items = quickJumpEntries(input.value)
        if (state.idx >= state.items.length) state.idx = Math.max(0, state.items.length - 1)
        state.rows = []
        listEl.innerHTML = ''
        if (!state.items.length) {
          listEl.appendChild(h('div', { class: 'wd-qj-empty' }, String(input.value || '').trim() ? tr('quickJump.noMatchingSectionsNotesReferences') : tr('quickJump.nothingJumpYet')))
          return
        }
        state.items.forEach((it, i) => {
          const subNode = it.subNode
            ? h('span', { class: 'wd-qj-sub wd-qj-sub-snippet' }, it.subNode)
            : (it.sub ? h('span', { class: 'wd-qj-sub' }, it.sub) : null)
          const row = h('button', {
            class: 'wd-qj-row' + (i === state.idx ? ' on' : ''), type: 'button', role: 'option', 'aria-selected': String(i === state.idx),
            dataset: { qjKind: it.kind, qjId: String(it.id) },
            onMouseenter: () => { if (state.idx !== i) { state.idx = i; paintSel() } },
            onClick: e => { e.preventDefault(); e.stopPropagation(); quickJumpPick(it) },
          },
            h('span', { class: 'wd-qj-ico', 'aria-hidden': 'true' }, ic(it.icon || 'search', 13)),
            h('span', { class: 'wd-qj-main' },
              h('span', { class: 'wd-qj-title' }, it.title),
              subNode,
            ),
            h('span', { class: 'wd-qj-kind' }, it.kindLabel),
          )
          state.rows.push(row)
          listEl.appendChild(row)
        })
        if (seq === S.transient.qiSeq) setTimeout(() => { if (seq === S.transient.qiSeq && state.rows[state.idx] && state.rows[state.idx].classList) state.rows[state.idx].classList.add('on') }, 0)
      }
      input.addEventListener('input', () => { state.idx = 0; paintList() })
      input.addEventListener('keydown', e => {
        if (e.isComposing) return
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault()
          if (!state.items.length) return
          const n = state.items.length
          state.idx = (state.idx + (e.key === 'ArrowDown' ? 1 : n - 1)) % n
          paintSel()
          return
        }
        if (e.key === 'Enter') {
          e.preventDefault()
          const it = state.items[state.idx]
          if (it) quickJumpPick(it)
        }
      })
      const overlay = showModal({
        title: tr('quickJump.quickJumpCommands'),
        width: 560,
        onClose: () => { if (S.transient.qiSeq === seq) S.transient.qiSeq++ },
        content: h('div', { class: 'wd-qj' }, input, listEl, hint),
      })
      paintList()
      setTimeout(() => { if (seq === S.transient.qiSeq) { try { input.focus({ preventScroll: true }); input.select() } catch { /* ignore */ } } }, 30)
      return overlay
    }
