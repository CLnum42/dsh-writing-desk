    /* ───────────────────────── render: component builders ───────────────────────── */

    function renderTopbar() {
      const projSel = h('select', { class: 'wd-select wd-proj-select', title: '切换项目' },
        h('option', { value: '' }, S.projects.length ? '切换项目…' : '暂无项目'),
        S.projects.map(p => h('option', { value: p.id }, p.name)),
      )
      projSel.value = S.project ? S.project.id : ''
      projSel.addEventListener('change', () => {
        const id = projSel.value
        if (!id) {
          if (S.view === 'project') backHome()
          return
        }
        if (S.project && id === S.project.id) return
        selectProject(id)
      })

      const modelSel = h('select', { class: 'wd-select', title: 'AI 模型（用于生成与修订）' },
        h('option', { value: '' }, S.models.length ? '选择模型…' : '无可用模型'),
        S.models.map(m => h('option', { value: modelValue(m) }, `${m.name === m.model ? m.model : m.name}（${m.provider}）`)),
      )
      modelSel.value = modelValue(S.model)
      modelSel.addEventListener('change', () => {
        const hit = S.models.find(m => modelValue(m) === modelSel.value)
        S.model = hit ? { provider: hit.provider, model: hit.model } : null
        try { localStorage.setItem(MODEL_KEY, JSON.stringify(S.model)) } catch { /* ignore */ }
        if (S.project && S.model) {
          api(`/projects/${S.project.id}`, { method: 'PATCH', body: { model: S.model } }).catch(() => {})
        }
      })

      const styleSel = h('select', { class: 'wd-select', title: '引用样式' },
        h('option', { value: 'gb7714' }, 'GB/T 7714'),
        h('option', { value: 'apa' }, 'APA 7'),
      )
      styleSel.value = S.project ? (S.project.citationStyle || 'gb7714') : 'gb7714'
      styleSel.disabled = !S.project
      styleSel.addEventListener('change', async () => {
        if (!S.project) return
        try {
          const r = await api(`/projects/${S.project.id}`, { method: 'PATCH', body: { citationStyle: styleSel.value } })
          S.project = r.project
          toast('引用样式已切换为 ' + (styleSel.value === 'apa' ? 'APA 7' : 'GB/T 7714-2015'))
        } catch (e) { toast(e.message, 'err') }
      })

      const savedLbl = h('span', null, S.saveState === 'saving' ? '保存中…' : S.saveState === 'error' ? '保存失败' : `已保存 ${fmtTime(S.lastSavedAt)}`)
      const savedot = h('span', { class: 'wd-savedot' + (S.saveState === 'saving' ? ' saving' : S.saveState === 'error' ? ' err' : '') }, h('i'), savedLbl)
      if (!S.project) savedot.style.display = 'none'

      return h('header', { class: 'wd-topbar' },
        h('div', { class: 'wd-brand' }, h('span', { class: 'wd-brand-ic', html: ICONS.pen }), h('span', null, '写作台')),
        S.project ? projSel : null,
        h('div', { class: 'wd-topbar-spacer' }),
        savedot,
        modelSel,
        styleSel,
        h('button', { class: 'wd-btn wd-btn-sm', title: '回收站', onClick: openTrashModal }, ic('trash', 14), '回收站'),
        S.project ? h('button', { class: 'wd-btn wd-btn-sm', title: '项目设置', onClick: openProjectSettings }, ic('settings', 14), '设置') : null,
        S.project ? h('button', { class: 'wd-btn wd-btn-sm', title: '导出 Markdown', onClick: () => exportProject('md') }, ic('download', 14), 'MD') : null,
        S.project ? h('button', { class: 'wd-btn wd-btn-sm', title: '导出 Word 文档', onClick: () => exportProject('docx') }, ic('download', 14), 'DOCX') : null,
      )
    }

    function renderHome() {
      const zOk = S.health && S.health.zotero
      const zPending = !S.health && S.healthPending
      return h('div', { class: 'wd-home wd-scroll', 'data-scroll-key': 'home' },
        h('div', { class: 'wd-home-inner' },
          h('h1', null, '写作台'),
          h('div', { class: 'wd-sub' }, '把 Zotero 文献、笔记资料、章节大纲和 AI 初稿放在同一张桌面上。'),
          h('div', { class: 'wd-home-status' + (zOk ? '' : ' off') },
            h('span', { class: 'dot' }),
            zPending
              ? h('span', null, '正在检查本地 Zotero MCP 连接…')
              : zOk
                ? h('span', null, '本地 Zotero MCP 已连接，可以创建项目并同步文献。')
                : h('span', null, '未连接到本地 Zotero MCP 服务（http://127.0.0.1:23120/mcp）。请确认 Zotero 与 Zotero MCP 插件正在运行。', S.health?.error ? `（${S.health.error}）` : ''),
          ),
          h('div', { style: { display: 'flex', alignItems: 'center', gap: '10px' } },
            h('button', { class: 'wd-btn wd-btn-primary', onClick: openNewProjectModal }, ic('plus', 15), '新建写作项目'),
            h('button', { class: 'wd-btn', onClick: loadProjects }, ic('refresh', 14), '刷新'),
            h('button', { class: 'wd-btn', onClick: openTrashModal }, ic('trash', 14), '回收站'),
            h('span', { class: 'wd-faint', style: { fontSize: '12px' } }, `数据保存在本机 ${S.dataDir || S.health?.dataDir || ''}`),
          ),
          S.projects.length
            ? h('div', { class: 'wd-cards' }, S.projects.map(p =>
                h('div', { class: 'wd-card', onClick: () => selectProject(p.id) },
                  h('div', { class: 'wd-card-title' }, p.name),
                  h('div', { class: 'wd-card-meta' },
                    h('span', { class: 'wd-badge' }, `${p.chapterCount || 0} 节`),
                    h('span', { class: 'wd-badge' }, `${p.wordCount || 0} 字`),
                    h('span', { class: 'wd-badge' }, `${p.refCount || 0} 文献`),
                    h('span', { class: 'wd-badge' }, `${p.noteCount || 0} 笔记`),
                    p.fileCount ? h('span', { class: 'wd-badge' }, `${p.fileCount} 资料`) : null,
                  ),
                  h('div', { class: 'wd-card-foot' },
                    h('span', null, `更新于 ${fmtTime(p.updatedAt)}`),
                    h('span', null, p.citationStyle === 'apa' ? 'APA 7' : 'GB/T 7714'),
                  ),
                )))
            : h('div', { class: 'wd-empty' }, '还没有写作项目。点击「新建写作项目」开始：项目会自动在 Zotero 的「写作项目」文件夹下建立对应集合。'),
        ))
    }

    function renderLeftColumn() {
      const tabs = [
        ['notes', '笔记'],
        ['files', '资料'],
        ['refs', '文献'],
        ['versions', '版本'],
      ]
      return h('aside', { class: 'wd-left' },
        h('div', { class: 'wd-tabs' }, tabs.map(([k, label]) =>
          h('button', { class: 'wd-tab' + (S.leftTab === k ? ' active' : ''), onClick: () => { S.leftTab = k; render() } }, label))),
        S.leftTab === 'notes' ? renderNotesTab() : null,
        S.leftTab === 'files' ? renderFilesTab() : null,
        S.leftTab === 'refs' ? renderRefsTab() : null,
        S.leftTab === 'versions' ? renderVersionsTab() : null,
      )
    }

    function renderNotesTab() {
      const search = h('input', { class: 'wd-input', placeholder: '筛选笔记…', style: { flex: 1, minWidth: '90px' }, value: S.noteFilter, 'data-focus-key': 'filter-notes' })
      const listEl = h('div', { class: 'wd-left-list wd-scroll', 'data-scroll-key': 'list-notes' })
      appendChildren(listEl, [buildNoteItems()])
      search.addEventListener('input', () => {
        S.noteFilter = search.value
        listEl.innerHTML = ''
        appendChildren(listEl, [buildNoteItems()])
      })
      return h('div', { class: 'wd-left-col', style: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' } },
        h('div', { class: 'wd-left-tools' },
          search,
          h('button', { class: 'wd-btn wd-btn-sm', onClick: () => openNoteModal(null) }, ic('plus', 13), '新建'),
          h('button', { class: 'wd-btn wd-btn-sm', onClick: importZoteroNotes, title: '从 Zotero 导入阅读笔记与批注' }, ic('book', 13), '导入批注'),
        ),
        listEl,
      )
    }

    function buildNoteItems(list) {
      const q = S.noteFilter.trim().toLowerCase()
      const arr = list || S.notes.filter(n => !q || `${n.title} ${n.content}`.toLowerCase().includes(q))
      if (!arr.length) return h('div', { class: 'wd-empty' }, S.notes.length && q ? '没有匹配的笔记。' : '还没有笔记。\n可以新建 Markdown 笔记，或从 Zotero 导入阅读笔记/批注。')
      return h('div', null, arr.map(n =>
        h('div', { class: 'wd-listitem', onClick: () => openNoteModal(n.id) },
          h('div', { class: 't' }, n.title || '未命名笔记'),
          h('div', { class: 's' },
            n.kind === 'zotero-annotation' ? h('span', { class: 'wd-badge wd-badge-accent' }, 'Zotero 批注')
              : n.kind === 'zotero-note' ? h('span', { class: 'wd-badge wd-badge-accent' }, 'Zotero 笔记')
                : h('span', { class: 'wd-badge' }, '笔记'),
            isNoteTruncated(n) ? h('span', { class: 'wd-badge wd-badge-err', title: '导入时只拿到一小段内容，可能被截断' }, '内容异常') : null,
            n.edited ? h('span', { class: 'wd-badge wd-badge-warn', title: '你手动修改过，重新导入 Zotero 时会保留你的修改' }, '已修改') : null,
            (n.tags || []).slice(0, 2).map(t => h('span', null, '#' + t)),
            h('span', null, fmtTime(n.updatedAt)),
          ),
          h('div', { class: 'x' }, (n.content || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').slice(0, 90)),
        )))
    }

    function renderFilesTab() {
      const search = h('input', { class: 'wd-input', placeholder: '筛选资料…', style: { flex: 1, minWidth: '70px' }, value: S.fileFilter, 'data-focus-key': 'filter-files' })
      const listEl = h('div', { class: 'wd-left-list wd-scroll', 'data-scroll-key': 'list-files' })
      appendChildren(listEl, [buildFileItems()])
      search.addEventListener('input', () => {
        S.fileFilter = search.value
        listEl.innerHTML = ''
        appendChildren(listEl, [buildFileItems()])
      })
      const bar = S.importProgress
        ? h('div', { class: 'wd-import-bar' }, `正在导入 ${S.importProgress.done + 1}/${S.importProgress.total}：${S.importProgress.name}`)
        : null
      return h('div', { class: 'wd-left-col', style: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' } },
        h('div', { class: 'wd-left-tools', style: { flexWrap: 'wrap' } },
          search,
          h('button', { class: 'wd-btn wd-btn-sm', onClick: () => pickFiles(false), title: '上传一个或多个文件（Word/PDF/文本/图片/音频/视频）', disabled: S._importingFiles }, ic('upload', 13), '上传文件'),
          h('button', { class: 'wd-btn wd-btn-sm', onClick: () => pickFiles(true), title: '导入整个文件夹（含子文件夹）作为资料/数据来源', disabled: S._importingFiles }, ic('folder', 13), '导入文件夹'),
        ),
        bar,
        listEl,
      )
    }

    function buildFileItems() {
      const q = S.fileFilter.trim().toLowerCase()
      const list = S.files.filter(f => !q || `${f.name} ${f.relPath || ''}`.toLowerCase().includes(q))
      if (!list.length) {
        return h('div', { class: 'wd-empty' }, S.files.length ? '没有匹配的资料。' : '还没有本地资料。\n支持 Word / PDF / 纯文本 / Markdown / 图片 / 音频 / 视频等本地文件和整个文件夹：\n可点击「上传文件」或「导入文件夹」，作为资料或数据来源使用。')
      }
      return list.map(f => h('div', { class: 'wd-listitem', onClick: () => openFileModal(f.id) },
        h('div', { class: 't', title: f.relPath || f.name }, f.name),
        f.relPath && f.relPath.includes('/') ? h('div', { class: 'wd-faint', style: { fontSize: '11px', marginTop: '1px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }, title: f.relPath }, f.relPath) : null,
        h('div', { class: 's' },
          h('span', { class: 'wd-badge' }, kindLabel(f.kind)),
          h('span', null, fmtSize(f.size)),
          f.hasText || f.text ? h('span', { class: 'wd-badge wd-badge-accent' }, '已提取文字') : null,
        ),
        f.text ? h('div', { class: 'x' }, f.text.replace(/\s+/g, ' ').slice(0, 80)) : null,
      ))
    }

    function renderRefsTab() {
      const search = h('input', { class: 'wd-input', placeholder: '筛选文献…', style: { flex: 1, minWidth: '90px' }, value: S.refFilter, 'data-focus-key': 'filter-refs' })
      const listEl = h('div', { class: 'wd-left-list wd-scroll', 'data-scroll-key': 'list-refs' })
      appendChildren(listEl, [buildRefItems()])
      search.addEventListener('input', () => {
        S.refFilter = search.value
        listEl.innerHTML = ''
        appendChildren(listEl, [buildRefItems()])
      })
      return h('div', { class: 'wd-left-col', style: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' } },
        h('div', { class: 'wd-left-tools' },
          search,
          h('button', { class: 'wd-btn wd-btn-sm', onClick: syncRefsFromZotero, title: '重新从 Zotero 集合同步文献' }, ic('refresh', 13), '同步'),
        ),
        listEl,
      )
    }

    function buildRefItems() {
      const q = S.refFilter.trim().toLowerCase()
      const workers = (r) => (r.creators || []).map(c => c.lastName || c.name || c.firstName || '').filter(Boolean)
      const list = S.refs.filter(r => {
        if (!q) return true
        return `${r.title} ${workers(r).join(' ')} ${r.date} ${r.publication}`.toLowerCase().includes(q)
      })
      if (!list.length) {
        return h('div', { class: 'wd-empty' }, S.refs.length ? '没有匹配的文献。' : S.project && S.project.zotero?.collectionKey
          ? `Zotero 集合中还没有文献。\n在 Zotero 中给集合「${S.project.name}」添加文献后，点击「同步」。`
          : '暂无文献。')
      }
      return list.map(r => h('div', { class: 'wd-listitem', onClick: () => openRefModal(r.key) },
        h('div', { class: 't' }, r.title || r.key),
        h('div', { class: 's' },
          h('span', null, `${workers(r).slice(0, 2).join(', ') || '佚名'} · ${r.date || 'n.d.'}`),
          h('span', { class: 'wd-badge' }, r.itemType || '文献'),
        ),
      ))
    }

    function renderVersionsTab() {
      return h('div', { class: 'wd-left-col', style: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' } },
        h('div', { class: 'wd-left-tools' },
          h('button', { class: 'wd-btn wd-btn-sm wd-btn-primary', onClick: createManualVersion }, ic('plus', 13), '保存当前版本'),
        ),
        h('div', { class: 'wd-left-list wd-scroll', 'data-scroll-key': 'list-versions' },
          S.versions.length
            ? S.versions.map(v => h('div', { class: 'wd-listitem', onClick: () => openVersionCompare(v.id) },
                h('div', { class: 't' }, v.label || '未命名版本'),
                h('div', { class: 's' },
                  h('span', null, fmtTime(v.createdAt)),
                  h('span', { class: 'wd-badge' }, `${v.wordCount || 0} 字`),
                  v.reason && v.reason.startsWith('before') ? h('span', { class: 'wd-badge wd-badge-warn' }, '自动') : null,
                ),
                h('div', { class: 'x' }, `${v.writtenCount ?? '—'}/${v.chapterCount ?? '—'} 节有内容 · 点击对比 / 恢复`),
              ))
            : h('div', { class: 'wd-empty' }, '还没有历史版本。\n每次应用 AI 生成/修订前会自动保存，也可以手动「保存当前版本」。'),
        ),
      )
    }

    function renderOutlineTree(nodes, depth = 0) {
      return h('div', { class: depth ? 'wd-node-children' : null }, (nodes || []).map(node => {
        const flatIdx = flatten(S.outline).findIndex(x => x.node.id === node.id)
        const words = countWords(node.draft)
        const active = S.selectedChapterId === node.id
        const hasKids = node.children && node.children.length > 0
        const collapsed = !!S.collapsed[node.id]
        const caret = h('button', {
          class: 'wd-node-caret' + (hasKids ? '' : ' leaf'),
          title: collapsed ? '展开' : '折叠',
          onClick: e => { e.stopPropagation(); S.collapsed[node.id] = !collapsed; render() },
        }, ic(collapsed ? 'right' : 'down', 12))
        const row = h('div', {
          class: 'wd-node-row' + (active ? ' active' : ''),
          style: { paddingLeft: (depth * 12 + 2) + 'px' },
          onClick: () => { if (S.selectedChapterId !== node.id) { S.selectedChapterId = node.id; S.sel = null; S.preview = S.preview && S.preview.streaming ? S.preview : null; render(); setTimeout(focusSelectedChapter, 20) } },
        },
          caret,
          h('span', { class: 'wd-node-title', title: node.title }, node.title || '未命名章节'),
          h('span', { class: 'wd-node-words' }, words ? `${words}字` : (node.targetWords ? `/ ${node.targetWords}` : '')),
          h('span', { class: 'wd-node-actions' },
            h('button', { class: 'wd-iconbtn', title: '添加子章节', onClick: e => { e.stopPropagation(); addChapter(node.id) } }, ic('plus', 13)),
            h('button', { class: 'wd-iconbtn', title: '上移', disabled: flatIdx <= 0, onClick: e => { e.stopPropagation(); moveChapter(node.id, -1) } }, ic('up', 12)),
            h('button', { class: 'wd-iconbtn', title: '下移', onClick: e => { e.stopPropagation(); moveChapter(node.id, 1) } }, ic('down', 12)),
            h('button', { class: 'wd-iconbtn wd-danger', title: '删除章节', onClick: e => { e.stopPropagation(); deleteChapter(node.id) } }, ic('trash', 12)),
          ),
        )
        return h('div', null, row, hasKids && !collapsed ? renderOutlineTree(node.children, depth + 1) : null)
      }))
    }

    function renderOutlinePane() {
      const flat = flatten(S.outline)
      const totalW = flat.reduce((s, x) => s + countWords(x.node.draft), 0)
      const totalT = flat.reduce((s, x) => s + (Number(x.node.targetWords) || 0), 0)
      const pct = totalT > 0 ? Math.min(100, Math.round(totalW / totalT * 100)) : 0
      return h('div', { class: 'wd-outline' },
        h('div', { class: 'wd-pane-head' },
          h('span', { class: 'wd-pane-title' }, '章节大纲'),
          h('span', { class: 'wd-faint', style: { fontSize: '11.5px' }, title: '已写字数 / 目标字数' }, `${totalW}${totalT ? ' / ' + totalT : ''} 字`),
        ),
        h('div', { class: 'wd-outline-tools' },
          h('button', { class: 'wd-btn wd-btn-sm', onClick: () => addChapter(null) }, ic('plus', 13), '一级章节'),
          h('button', { class: 'wd-btn wd-btn-sm', onClick: openImportOutlineModal }, ic('upload', 13), '导入大纲'),
          h('button', { class: 'wd-btn wd-btn-sm', onClick: aiSuggestOutline, disabled: !S.model }, ic('spark', 13), 'AI 建议大纲'),
        ),
        totalT > 0 ? h('div', { style: { padding: '0 10px 8px' } },
          h('div', { style: { height: '5px', borderRadius: '3px', background: 'var(--wd-bg2)', overflow: 'hidden' } },
            h('div', { style: { width: pct + '%', height: '100%', background: 'var(--wd-accent)', opacity: .75 } }))) : null,
        h('div', { class: 'wd-tree wd-scroll', 'data-scroll-key': 'outline-tree' },
          S.outline.length
            ? renderOutlineTree(S.outline)
            : h('div', { class: 'wd-empty' }, '还没有章节。\n点击「一级章节」手动添加，或「导入大纲」粘贴 Markdown 标题，也可以让 AI 先给一份大纲建议。'),
        ),
      )
    }

    function focusSelectedChapter() {
      const ta = document.querySelector('.wd-draft')
      if (ta && S.selectedChapterId) ta.focus()
    }

    function currentDraftRoot() {
      const hit = findChapter(S.outline, S.selectedChapterId)
      if (!hit) return null
      return hit
    }

    function refreshDraftMeta() {
      const hit = currentDraftRoot()
      if (!hit) return
      const words = countWords(hit.node.draft)
      const w = document.querySelector('.wd-draft-words')
      if (w) w.textContent = hit.node.targetWords ? `${words} / ${hit.node.targetWords} 字` : `${words} 字`
      const iss = document.querySelector('.wd-draft-issues')
      if (iss) {
        const s = clientIssues()
        iss.textContent = s.total ? `⚠ ${s.total} 处引用需检查` : '✓ 引用均在文献池内'
        iss.className = 'wd-draft-issues ' + (s.total ? 'wd-issue-link' : 'wd-faint')
      }
      const total = flatten(S.outline).reduce((sum, x) => sum + countWords(x.node.draft), 0)
      const totEl = document.querySelector('.wd-outline-total')
      if (totEl) totEl.textContent = `${total} 字`
    }

    function renderPreview() {
      const p = S.preview
      if (!p) return null
      const head = h('div', { class: 'wd-preview-head' },
        ic('spark', 14),
        h('span', { class: p.streaming ? 'wd-dots' : null },
          p.kind === 'generate'
            ? (p.streaming ? `AI 正在生成「${p.chapterTitle}」` : p.error ? `生成出错：${p.chapterTitle}` : `AI 生成预览：${p.chapterTitle}`)
            : (p.streaming ? `AI 正在修订选段` : p.error ? 'AI 修订出错' : p.aborted ? 'AI 修订已停止' : 'AI 修订预览')),
        h('span', { class: 'grow' }),
        h('span', { class: 'wd-faint', style: { fontWeight: 400 }, ref: el => { els.previewCount = el } }, `${countWords(p.text)} 字`),
        p.streaming ? h('button', { class: 'wd-btn wd-btn-sm', onClick: stopGeneration }, ic('stop', 11), '停止') : null,
        h('button', { class: 'wd-iconbtn', title: '放弃预览', onClick: () => { if (p.streaming) stopGeneration(); S.preview = null; render() } }, ic('close', 13)),
      )
      const body = h('div', { class: 'wd-preview-body wd-scroll', 'data-scroll-key': 'preview' })
      if (p.aborted && !p.text) {
        body.appendChild(h('div', { class: 'wd-faint', style: { padding: '6px 2px' } }, '已停止，本次没有产生结果。可以调整要求后重试。'))
      } else if (p.kind === 'revise' && !p.streaming && !p.error) {
        body.appendChild(h('div', { class: 'wd-preview-diff' },
          h('div', null,
            h('div', { class: 'lbl' }, `原文（选中的 ${p.selection.length} 字符）`),
            h('div', { class: 'box old' }, p.selection),
          ),
          h('div', null,
            h('div', { class: 'lbl' }, `修改后${p.instruction ? ' · ' + p.instruction : ''}`),
            h('div', { class: 'box new' }, p.text || ''),
          ),
        ))
      } else if (p.error) {
        if (p.text) {
          const pre = h('pre', { class: 'wd-preview-text wd-preview-text-er' }, p.text)
          body.appendChild(pre)
        }
        body.appendChild(h('div', { class: 'wd-preview-err', style: { marginTop: '8px' } }, `错误：${p.error}`))
      } else {
        const pre = h('pre', { class: 'wd-preview-text', ref: el => { els.previewText = el } }, p.text || '')
        body.appendChild(pre)
      }
      const foot = h('div', { class: 'wd-preview-foot' },
        p.kind === 'generate' && p.issues && p.issues.length
          ? h('span', { class: 'wd-err-text' }, `⚠ ${p.issues.length} 处引用问题：${p.issues.slice(0, 2).map(i => i.key).join(', ')}${p.issues.length > 2 ? '…' : ''}`)
          : h('span', { class: 'wd-faint' }, p.kind === 'generate' ? (p.streaming ? '生成中…' : '预览内容尚未写入草稿') : (p.streaming ? '正在修订…' : '确认后才会修改草稿中的选段')),
        h('span', { class: 'grow' }),
        h('button', { class: 'wd-btn wd-btn-sm', disabled: p.streaming, onClick: () => { S.preview = null; render() } }, '放弃'),
        h('button', { class: 'wd-btn wd-btn-sm wd-btn-primary', disabled: p.streaming || !p.text, onClick: applyPreview }, p.kind === 'generate' ? '应用到本章草稿' : '应用修改'),
      )
      return h('div', { class: 'wd-preview' }, head, body, foot)
    }

    function renderEditorPane() {
      const hit = currentDraftRoot()
      if (!hit) {
        return h('div', { class: 'wd-editor-wrap' },
          h('div', { class: 'wd-editor-empty' }, '从左侧大纲选择一个章节开始写作，或先添加章节。'))
      }
      const chapter = hit.node
      const path = hit.siblings === S.outline ? chapter.title : flatten(S.outline).find(x => x.node.id === chapter.id)?.path.join(' / ') || chapter.title

      const titleInput = h('input', { class: 'wd-chapter-title', value: chapter.title, placeholder: '章节标题', 'data-focus-key': 'chapter-title' })
      titleInput.addEventListener('input', () => {
        chapter.title = titleInput.value
        scheduleSave()
        const t = document.querySelector('.wd-node-row.active .wd-node-title')
        if (t) t.textContent = titleInput.value || '未命名章节'
      })
      titleInput.addEventListener('blur', () => { if (!chapter.title.trim()) { chapter.title = '未命名章节'; render() } })

      const reqArea = h('textarea', { class: 'wd-textarea wd-req', rows: 2, placeholder: '写作要求：这一节要写什么、论证什么、用什么材料、避免什么…', 'data-focus-key': 'requirement' })
      reqArea.value = chapter.requirement || ''
      reqArea.addEventListener('input', () => { chapter.requirement = reqArea.value; scheduleSave(); autoGrow(reqArea) })

      const targetInput = h('input', { class: 'wd-input', type: 'number', min: '0', step: '100', value: String(chapter.targetWords || 0) })
      targetInput.addEventListener('change', () => {
        chapter.targetWords = Math.max(0, Math.round(Number(targetInput.value) || 0))
        scheduleSave()
        refreshDraftMeta()
      })

      const hasNoteLinks = (chapter.noteIds || []).length
      const hasFileLinks = (chapter.fileIds || []).length
      const refAssigned = (chapter.refKeys || []).length
      const chips = h('div', { class: 'wd-chips' },
        h('button', { class: 'wd-chip' + (hasNoteLinks ? ' on' : ''), onClick: () => openLinksModal('note'), title: '选择本章参考的笔记' }, ic('note', 13), `关联笔记 ${hasNoteLinks || ''}`.trim()),
        h('button', { class: 'wd-chip' + (hasFileLinks ? ' on' : ''), onClick: () => openLinksModal('file'), title: '选择本章参考的本地资料' }, ic('file', 13), `关联资料 ${hasFileLinks || ''}`.trim()),
        h('button', { class: 'wd-chip' + (refAssigned ? ' on' : ''), onClick: openRefPickerModal, title: '选择本章可引用的文献（来自项目 Zotero 集合）' }, ic('book', 13), refAssigned ? `可引文献 ${refAssigned}` : `可引文献：全部（${S.refs.length}）`),
        h('span', { class: 'wd-chip plain' }, ic('link', 12), '引用标记 [[cite:文献键]]'),
      )

      const draft = h('textarea', {
        class: 'wd-draft', placeholder: '在这里撰写本章正文（Markdown）…\n\n也可以点击上方「AI 生成本节」生成初稿，或选中一段文字后点击「AI 修订选中」。',
        'data-focus-key': 'draft', 'data-scroll-key': 'draft:' + chapter.id, spellcheck: 'false',
      })
      draft.value = chapter.draft || ''
      draft.addEventListener('input', () => {
        chapter.draft = draft.value
        scheduleSave()
        refreshDraftMeta()
        updateReviseBtn()
      })
      const onSel = () => {
        const s = draft.selectionStart, e = draft.selectionEnd
        if (e > s) S.sel = { chapterId: chapter.id, start: s, end: e, text: draft.value.slice(s, e), draft: draft.value }
        else S.sel = null
        updateReviseBtn()
      }
      draft.addEventListener('select', onSel)
      draft.addEventListener('keyup', onSel)
      draft.addEventListener('mouseup', onSel)
      draft.addEventListener('focus', () => setTimeout(autoGrow, 0))

      const reviseBtn = h('button', { class: 'wd-btn wd-btn-sm wd-revise-btn', title: '选中草稿中的文字后点击，让 AI 只修改选段', onClick: reviseSelection }, ic('pen', 13), 'AI 修订选中')
      reviseBtn.disabled = !(S.sel && S.sel.chapterId === chapter.id) || !!(S.preview && S.preview.streaming) || !!(S.run && S.run.running)

      const genBtn = h('button', { class: 'wd-btn wd-btn-sm wd-btn-primary', disabled: !S.model || !!(S.preview && S.preview.streaming) || !!(S.run && S.run.running), onClick: () => startGenerate(chapter.id) }, ic('spark', 13), 'AI 生成本节')

      const words = countWords(chapter.draft)
      const iss = clientIssues()
      const foot = h('div', { class: 'wd-editor-foot' },
        h('span', { class: 'wd-draft-words' }, chapter.targetWords ? `${words} / ${chapter.targetWords} 字` : `${words} 字`),
        h('span', { class: 'grow' }),
        h('span', { class: iss.total ? 'wd-draft-issues wd-issue-link' : 'wd-draft-issues wd-faint', title: '点击查看引用检查', onClick: () => { if (clientIssues().total) checkIssuesDialog() } }, iss.total ? `⚠ ${iss.total} 处引用需检查` : '✓ 引用均在文献池内'),
      )

      const editor = h('div', { class: 'wd-editor' },
        h('div', { class: 'wd-chapter-head' }, titleInput, genBtn),
        h('div', { class: 'wd-chapter-path' }, path),
        h('div', { class: 'wd-reqrow' }, reqArea, h('div', { class: 'wd-target' }, '目标', targetInput, '字')),
        chips,
        renderPreview(),
        h('div', { class: 'wd-draft-wrap' },
          h('div', { class: 'wd-draft-tools' },
            reviseBtn,
            h('span', { class: 'grow' }),
            h('span', { class: 'wd-faint', style: { fontSize: '11.5px' } }, '草稿编辑区（Markdown）'),
          ),
          draft,
        ),
        foot,
      )
      setTimeout(() => autoGrow(reqArea), 0)
      return h('div', { class: 'wd-editor-wrap' }, editor)
    }

    function autoGrow(ta) {
      ta.style.height = 'auto'
      ta.style.height = Math.min(120, Math.max(34, ta.scrollHeight + 2)) + 'px'
    }

    function updateReviseBtn() {
      const btn = document.querySelector('.wd-revise-btn')
      if (!btn) return
      const ok = S.sel && S.sel.chapterId === S.selectedChapterId && !(S.preview && S.preview.streaming) && !(S.run && S.run.running)
      btn.disabled = !ok
      const lbl = btn.querySelector('span:last-child')
      if (lbl) lbl.textContent = S.sel && S.sel.chapterId === S.selectedChapterId ? `AI 修订选中（${S.sel.text.length} 字）` : 'AI 修订选中'
    }

    async function checkIssuesDialog() {
      try {
        const r = await api(`/projects/${S.project.id}/citations/check`)
        const issues = r.issues || []
        const lines = issues.map(i => `「${i.chapterTitle}」${i.reason === 'missing' ? '引用了不在 Zotero 文献池中的键' : '引用了未分配给本章的文献'}：${i.key}`)
        showModal({
          title: `引用检查（${issues.length} 处）`,
          width: 560,
          content: issues.length
            ? h('div', { class: 'wd-dialog-text' }, lines.join('\n') + '\n\n说明：「缺失」表示该文献键不在项目 Zotero 集合中，导出时会显示为 [?缺失文献:键]；「未分配」表示该文献在文献池中但未勾选到本章可引文献，仅作提醒。')
            : h('div', { class: 'wd-dialog-text' }, '没有发现引用问题。'),
          footer: [h('button', { class: 'wd-btn', onClick: () => closeModal() }, '关闭')],
        })
      } catch (e) { toast(e.message, 'err') }
    }

    function renderRunBar() {
      if (!S.run) return null
      return h('div', { class: 'wd-runbar' },
        ic('spark', 14),
        h('span', { class: 'grow' }, `正在生成全文初稿：第 ${S.run.index}/${S.run.total} 节「${S.run.title || ''}」…（已有内容的章节会跳过，不会覆盖）`),
        h('button', { class: 'wd-btn wd-btn-sm', onClick: stopGeneration }, ic('stop', 11), '停止'),
      )
    }

    function renderWorkspace() {
      if (S.loadingProject) {
        return h('div', { class: 'wd-loading' }, '正在载入项目…')
      }
      return h('div', { class: 'wd-ws' },
        renderLeftColumn(),
        h('div', { class: 'wd-center' },
          renderRunBar(),
          h('div', { class: 'wd-center-body' },
            renderOutlinePane(),
            renderEditorPane(),
          ),
        ),
      )
    }
