/* ───────────────────────── 快速跳转 / 命令面板（⌘K / ⌥⌘K）：─────────────────────────
     *
     * 从任意段一键跳到 章节 / 笔记 / 文献 / 正文段落，或直接执行命令：
     *   · 输入关键词：跨章搜正文（去 Markdown 记号后匹配，片段高亮，Enter 定位到原句并选中）
     *     + 匹配命令 + 章节 / 笔记 / 文献
     *   · 不看关键词只用命令：导出、纸面主题、专注模式、版本提交、AI 检查、外观 / AI 设置、数据与备份、回收站…
     *   · 正文搜索扫全稿章节草稿，空格分词全部命中；每章最多 3 条、整组最多 12 条
     * ⌘K 在 DSH 宿主里被「搜索会话」占用时用 ⌥⌘K；插入文献引用用 ⇧⌘K 或正文里打 [[；⌥⌘/ 快捷键速查（⌘/ 可能被宿主占用）。
     */

    let qiSeq = 0
    const qjPlainCache = new WeakMap()

    /** 章节草稿 → 去 Markdown 修饰的纯文字（正文搜索与片段展示用；按节点对象缓存，草稿变了重算）。 */
    function quickJumpPlainDraft(node) {
      const draft = String(node && node.draft || '')
      let hit = null
      try { hit = qjPlainCache.get(node) } catch { hit = null }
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
      try { qjPlainCache.set(node, { draft, plain: s }) } catch { /* ignore */ }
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
      try { if (typeof numberingOf === 'function') nums = numberingOf(S.data.outline || []) } catch { /* ignore */ }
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
        const title = String(n.title || '（未命名章节）')
        const num = nums && nums.get && nums.get(n.id) ? String(nums.get(n.id).number || '') : ''
        const label = num ? `第 ${num} 章 · ${title}` : title
        let shown = 0
        while (pos >= 0 && shown < 3 && out.length < 12) {
          const sn = quickJumpSnippet(plain, pos, needle.length)
          out.push({
            kind: 'bodyhit', id: n.id, icon: 'search', kindLabel: '正文',
            title: label, sub: sn + (count > 1 && shown === 0 ? ` · 本章 ${count} 处` : ''),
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
      const add = (id, title, sub, icon, hay, run, suggest) => cmds.push({ kind: 'cmd', id, icon, kindLabel: '命令', title, sub: sub || '', hay: (title + ' ' + (sub || '') + ' ' + hay).toLowerCase(), run, suggest: !!suggest })
      add('new-note', '新建笔记', '在 ① 素材里新建一条空白笔记，直接开始写', 'plus', '新建 笔记 空白 记录 写 note new', () => { if (typeof openNoteModal === 'function') openNoteModal(null) }, true)
      add('new-chapter', '新建章节', '在大纲末尾加一章并切到 ② 大纲', 'plus', '新建 章节 加一章 chapter new', () => {
        if (typeof addChapter === 'function') addChapter(null)
        if (typeof currentSeg === 'function' && currentSeg() !== 'organize' && typeof setSeg === 'function') setSeg('organize')
        else if (typeof refreshChapterView === 'function') refreshChapterView()
      }, true)
      add('export-docx', '导出 Word（DOCX）…', '导出弹窗：范围 / 引用样式 / 预览', 'download', '导出 word docx 文档 投稿 排版', () => { if (typeof openExportModal === 'function') openExportModal({}) }, true)
      add('export-md', '导出 Markdown', '按当前范围直接导出 .md（⌘E）', 'download', '导出 markdown md 文本', () => { if (typeof exportProject === 'function') exportProject('md') })
      add('import-manuscript', '导入完整稿件（Word / Markdown）…', '标题层级 / 正文 / 脚注 → 章节、草稿与注释', 'upload', '导入 稿件 全文 章节 正文 word docx markdown md 迁移', () => { if (typeof openImportManuscriptModal === 'function') openImportManuscriptModal() })
      add('lint', '本机文字体检（术语 / 标点 / 用字）…', '只读、不调用 AI；可管理统一用词', 'check', '体检 检查 术语 标点 错字 lint 校对 text', () => { if (typeof openTextLintModal === 'function') openTextLintModal() })
      add('terminology', '统一用词…', '统一术语 / 常见异体与误写', 'book', '统一用词 统一 术语 译名 glossary terminology', () => { if (typeof openTerminologyModal === 'function') openTerminologyModal() })
      add('look', '外观设置（纸色 / 首行缩进 / 纸纹）…', '设置 → 外观', 'eye', '外观 主题 纸面 纸色 宣纸 暖纸 象牙白 竹青 藕荷 古卷 灯下墨 夜读蓝 字体 深色 浅色 首行缩进 纸纹 settings theme', () => { if (typeof openSettingsPanel === 'function') openSettingsPanel('appearance') }, true)
      add('ai-settings', 'AI 设置（默认模型 / 语气 / 术语偏好）…', '设置 → 助手', 'spark', 'ai 设置 模型 语气 术语 人名 偏好', () => { if (typeof openSettingsPanel === 'function') openSettingsPanel('assistant') })
      add('focus', '专注模式', '隐藏顶栏与两侧栏；打字机滚动 / 段落聚焦 / 全屏 / 环境声（⌘\\）', 'focus', '专注 focus 沉浸 全屏 打字机 段落 环境声 白噪音', () => { if (typeof togglePane === 'function') togglePane('focus') }, true)
      add('writing-stats', '写作统计…', '今日字数 / 连续天数 / 近 30 天节奏 / 章节分布 / 时段偏好', 'refresh', '写作 统计 节奏 字数 连续 打卡 时长 streak stats', () => { if (typeof openWritingStatsModal === 'function') openWritingStatsModal() }, true)
      add('ai-chat', 'AI 助手（全局抽屉）', '按当前视图带上上下文：素材 / 大纲 / 章节 / 全稿（⌥⌘A）', 'spark', 'ai 对话 问 助手 聊天 提问 笔记 大纲 全文 chat assistant', () => {
        if (!S.data.project) return
        if (typeof openAssistantV2OrDrawer === 'function') openAssistantV2OrDrawer()
        else if (typeof openAiDrawer === 'function') openAiDrawer()
      }, true)
      add('commit', '版本提交…', '整书改动摘要 + 提交说明', 'save', '版本 提交 commit 快照 存档 保存', () => { if (typeof openCommitDialog === 'function') openCommitDialog() }, true)
      add('ai-tasks', 'AI 任务记录…', '每次模型调用的类型 / 模型 / 耗时 / 提示词 / 回复快照', 'spark', 'ai 任务 记录 历史 提示词 回复 模型 耗时 audit log tasks', () => { if (typeof openAiTasksModal === 'function') openAiTasksModal() }, true)
      add('shortcuts', '快捷键速查', '⌥⌘/ 打开（⌘/ 被宿主占用时）', 'bulb', '快捷键 帮助 键位 shortcut help', () => { if (typeof openShortcutsModal === 'function') openShortcutsModal() })
      add('audit-manuscript', 'AI 审读（全稿只读检查）', '结构 / 引用 / 衔接 / 术语', 'spark', '审读 统稿 检查 全文 audit ai', () => { if (typeof runManuscriptAudit === 'function') runManuscriptAudit() })
      add('audit-section', '检查本节（AI 只读审稿）', '当前选中章节', 'spark', '检查 本节 审稿 审读 audit ai', () => { if (typeof runSectionAudit === 'function' && S.ui.selectedChapterId) runSectionAudit(S.ui.selectedChapterId) })
      add('data', '备份与恢复…', '本机备份 / 备份包 / Git 状态', 'settings', '数据 备份 backup 恢复 git 状态', () => { if (typeof openDataPanel === 'function') openDataPanel() })
      add('trash', '回收站…', '恢复误删的项目 / 章节 / 笔记', 'trash', '回收站 恢复 删除 trash', () => { if (typeof openTrashModal === 'function') openTrashModal() })
      add('project-settings', '项目设置…', '题目 / 引用样式 / Zotero', 'settings', '项目 设置 project zotero 引用样式', () => { if (typeof openProjectSettings === 'function') openProjectSettings() })
      add('home', '返回写作台首页', '项目列表', 'folder', '首页 返回 项目列表 home', () => { if (typeof backHome === 'function') backHome() })
      for (const [k, label, kw] of [
        ['xuan', '宣纸', 'xuan 宣纸 素白 衬线 宋体 白天'],
        ['warm', '暖纸', 'warm 暖纸 米黄 黑体'],
        ['ivory', '象牙白', 'ivory 象牙白 冷白 清爽'],
        ['bamboo', '竹青', 'bamboo 竹青 青绿 淡青'],
        ['lotus', '藕荷', 'lotus 藕荷 淡粉'],
        ['gujuan', '古卷', 'gujuan 古卷 旧书 茶褐 古籍'],
        ['ink', '灯下墨', 'ink 灯下墨 深色 暗色 夜间'],
        ['nightblue', '夜读蓝', 'nightblue 夜读蓝 深蓝 夜色 夜间 深色'],
        ['auto-time', '自动（白天宣纸 · 夜间灯下墨）', 'auto 自动 时段 昼夜 日夜 时间'],
        ['auto', '跟随宿主', 'auto 跟随 宿主 系统 明暗'],
      ]) {
        add('theme-' + k, '纸面主题：' + label, '切换外观纸面主题', 'eye', '主题 纸面 外观 切换 ' + kw, () => { if (typeof setPaperTheme === 'function') setPaperTheme(k) })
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
      try { if (typeof numberingOf === 'function') nums = numberingOf(S.data.outline || []) } catch { /* ignore */ }
      const chapterRows = flatten(S.data.outline || []).map(x => {
        const n = x.node
        const title = String(n.title || '（未命名章节）')
        const num = nums && nums.get && nums.get(n.id) ? String(nums.get(n.id).number || '') : ''
        const kids = n.children && n.children.length ? ` · 含 ${n.children.length} 个子节` : ''
        return { kind: 'chapter', id: n.id, icon: 'pen', kindLabel: '章节', title, sub: `章节${num ? ' ' + num : ''}${kids}`, hay: (num + ' ' + title + ' ' + (n.draft || '').slice(0, 80)) }
      })
      pushGroup('chapter', chapterRows, tokens.length ? 8 : 99)
      // 笔记（写作者的笔记，不含 Zotero 原始批注）
      const notes = typeof authorNotes === 'function' ? authorNotes() : (S.data.notes || [])
      const noteRows = notes.map(n => {
        let plain = ''
        try { plain = typeof notePlainText === 'function' ? notePlainText(noteText(n)) : noteText(n) } catch { plain = '' }
        plain = String(plain || '').replace(/\s+/g, ' ').trim()
        const title = String(n.title || '').trim() || (plain ? plain.slice(0, 36) : '（无标题笔记）')
        const label = typeof noteKindLabel === 'function' ? noteKindLabel(n) : '笔记'
        return { kind: 'note', id: n.id, icon: 'note', kindLabel: '笔记', title, sub: label + (plain && plain !== title ? ' · ' + plain.slice(0, 48) : ''), hay: (title + ' ' + plain) }
      })
      pushGroup('note', noteRows, tokens.length ? 8 : 8)
      // 文献（Zotero 资料池）
      const refRows = (S.data.refs || []).map(r => {
        const title = String(r.title || r.shortTitle || r.key || '').trim() || '（无题文献）'
        const authors = typeof refAuthorsLine === 'function' ? refAuthorsLine(r) : ''
        return { kind: 'ref', id: r.key, icon: 'book', kindLabel: '文献', title, sub: [authors, r.publication || ''].filter(Boolean).join(' · '), hay: (title + ' ' + (r.shortTitle || '') + ' ' + authors + ' ' + (r.publication || '') + ' ' + String(r.key || '') + ' ' + (r.abstract || '')).slice(0, 600) }
      })
      pushGroup('ref', refRows, tokens.length ? 8 : 8)
      return out
    }

    function quickJumpGoChapter(id) {
      if (typeof expandAncestors === 'function') expandAncestors(id)
      S.ui.selectedChapterId = id
      S.transient.peek = null
      S.transient.sel = null
      S.transient.preview = S.transient.preview && S.transient.preview.streaming ? S.transient.preview : null
      if (currentSeg() !== 'draft') setSeg('draft')
      else if (typeof refreshChapterView === 'function') refreshChapterView()
      setTimeout(() => { try { if (typeof focusSelectedChapter === 'function') focusSelectedChapter() } catch { /* ignore */ } }, 30)
    }

    /** 在当前章节的富文本编辑器（或文本域）里找到 needle，选中它并滚到视口中间。 */
    function quickJumpRevealInEditor(chapterId, needle) {
      const nd = String(needle || '').trim()
      if (!nd) return false
      try {
        const editors = typeof richChapterEditors !== 'undefined' ? richChapterEditors : null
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
            const SelCtor = view.state.selection && view.state.selection.constructor
            if (SelCtor && typeof SelCtor.create === 'function') {
              view.dispatch(view.state.tr.setSelection(SelCtor.create(view.state.doc, from, to)).scrollIntoView())
              try { if (entry.handle.focus) entry.handle.focus() } catch { /* ignore */ }
              try {
                const at = view.domAtPos ? view.domAtPos(from) : null
                const node = at && at.node
                const el = node && (node.nodeType === 1 ? node : node.parentElement)
                if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'center' })
              } catch { /* ignore */ }
              return true
            }
          }
        }
      } catch { /* fall through to textarea */ }
      try {
        const ta = typeof draftTextareaOf === 'function' ? draftTextareaOf(chapterId) : null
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
      if (typeof expandAncestors === 'function') expandAncestors(it.id)
      S.ui.selectedChapterId = it.id
      S.transient.peek = null
      S.transient.sel = null
      S.transient.preview = S.transient.preview && S.transient.preview.streaming ? S.transient.preview : null
      if (currentSeg() !== 'draft') setSeg('draft')
      else if (typeof refreshChapterView === 'function') refreshChapterView()
      setTimeout(() => { try { quickJumpRevealInEditor(it.id, it.needle || '') } catch { /* ignore */ } }, 140)
    }

    /** 全书表格清单（按章节与出现顺序全局编号，与导出表号一致），供交叉引用选择与跳转。 */
    function collectProjectTableRefs() {
      const out = []
      let seq = 0
      const flat = typeof flatten === 'function' ? flatten(S.data.outline || []) : []
      for (const x of flat) {
        const n = x.node || {}
        let md = String(n.draft || '')
        if (!md && n.doc && typeof richDocToMarkdown === 'function') { try { md = richDocToMarkdown(n.doc) } catch { md = '' } }
        const re = /^\s*\[\[tablecap:([^|\]\n]+)\|(.*?)\]\]\s*$/gm
        let m
        while ((m = re.exec(md))) {
          seq++
          out.push({ id: m[1], seq, caption: String(m[2] || '').trim(), chapterId: n.id, chapterTitle: String(n.title || '未命名章节') })
        }
      }
      return out
    }

    /** 点击正文里的交叉引用：跳到目标章节；目标是表题时滚到表格并短暂高亮。 */
    function jumpToXrefTarget(targetId, label) {
      const tid = String(targetId || '').trim()
      if (!tid || !S.data.project) return false
      const flat = typeof flatten === 'function' ? flatten(S.data.outline || []) : []
      let chapterId = ''
      let isTable = false
      if (flat.some(x => x.node && x.node.id === tid)) chapterId = tid
      else {
        const hit = collectProjectTableRefs().find(t => t.id === tid)
        if (hit) { chapterId = hit.chapterId; isTable = true }
      }
      if (!chapterId) { try { toast('交叉引用的目标已不存在' + (label ? `（${label}）` : ''), 'warn') } catch { /* ignore */ } return false }
      try { if (typeof expandAncestors === 'function') expandAncestors(chapterId) } catch { /* ignore */ }
      if (S.ui.mode === 'body') {
        if (typeof bodyJumpTo === 'function') bodyJumpTo(chapterId)
      } else {
        S.ui.selectedChapterId = chapterId
        S.transient.peek = null
        S.transient.sel = null
        S.transient.preview = S.transient.preview && S.transient.preview.streaming ? S.transient.preview : null
        if (typeof currentSeg === 'function' && currentSeg() !== 'draft' && typeof setSeg === 'function') setSeg('draft')
        else if (typeof refreshChapterView === 'function') refreshChapterView()
      }
      if (!isTable) return true
      const safeId = tid.replace(/["\\]/g, '')
      const flash = tries => {
        let el = null
        try { el = document.querySelector(`.wd-rd-tablecap[data-tablecap-id="${safeId}"]`) } catch { el = null }
        if (el) {
          try { el.scrollIntoView({ block: 'center' }) } catch { /* ignore */ }
          try {
            el.classList.add('is-xref-target')
            setTimeout(() => { try { el.classList.remove('is-xref-target') } catch { /* ignore */ } }, 1600)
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
      if (typeof openLibDetail === 'function') await openLibDetail('note', id)
    }

    async function quickJumpGoRef(key) {
      S.ui.libTab = 'refs'
      if (currentSeg() !== 'inbox') setSeg('inbox')
      if (typeof openLibDetail === 'function') await openLibDetail('ref', key)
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
      const seq = ++qiSeq
      const state = { items: [], idx: 0, rows: [] }
      const input = h('input', {
        class: 'wd-qj-input', type: 'text', spellcheck: 'false', autocomplete: 'off',
        placeholder: '跳转或执行命令：章节 / 笔记 / 文献 / 正文 / 导出 / 主题 / 专注…',
        'aria-label': '快速跳转与命令：搜索章节、笔记、文献、正文，或输入命令',
      })
      if (initialQuery) input.value = String(initialQuery)
      const listEl = h('div', { class: 'wd-qj-list', role: 'listbox', 'aria-label': '跳转与命令结果' })
      const hint = h('div', { class: 'wd-qj-hint' },
        h('span', null, h('kbd', null, '↑↓'), ' 选择'),
        h('span', null, h('kbd', null, 'Enter'), ' 跳转 / 执行'),
        h('span', null, h('kbd', null, 'Esc'), ' 关闭'),
        h('span', null, h('kbd', null, '⌥⌘/'), ' 快捷键速查'),
      )
      const paintSel = () => {
        state.rows.forEach((r, i) => { if (r && r.classList) r.classList.toggle('on', i === state.idx) })
        const cur = state.rows[state.idx]
        if (cur && typeof cur.scrollIntoView === 'function') { try { cur.scrollIntoView({ block: 'nearest' }) } catch { /* ignore */ } }
      }
      const paintList = () => {
        if (seq !== qiSeq) return
        state.items = quickJumpEntries(input.value)
        if (state.idx >= state.items.length) state.idx = Math.max(0, state.items.length - 1)
        state.rows = []
        listEl.innerHTML = ''
        if (!state.items.length) {
          listEl.appendChild(h('div', { class: 'wd-qj-empty' }, String(input.value || '').trim() ? '没有匹配的章节、笔记、文献、正文或命令' : '还没有可跳转的内容'))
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
        if (seq === qiSeq) setTimeout(() => { if (seq === qiSeq && state.rows[state.idx] && state.rows[state.idx].classList) state.rows[state.idx].classList.add('on') }, 0)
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
        title: '快速跳转 / 命令',
        width: 560,
        onClose: () => { if (qiSeq === seq) qiSeq++ },
        content: h('div', { class: 'wd-qj' }, input, listEl, hint),
      })
      paintList()
      setTimeout(() => { if (seq === qiSeq) { try { input.focus({ preventScroll: true }); input.select() } catch { /* ignore */ } } }, 30)
      return overlay
    }
