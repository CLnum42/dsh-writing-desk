/* ───────────────────────── 「挑选笔记」面板（只挑 Zotero 子笔记；高亮批注在「文献批注」同步） ───────────────────────── */

    /*
     * 挑选漏斗：来源（Zotero 文献 | 已归档的本机文件）→ 范围（一篇文献 / 一份文件）→ 筛（颜色 / 类型 / 关键词 / 隐藏已导入）→ 采（整组或单条勾选）。
     * 候选只索引、不落盘；采纳时由服务端按 key 重新抓取 / 重新切块再入库，所以这里不需要把正文传回去。
     * 面板状态放在 S.transient.notePicker，关闭即清空；重绘统一走 S.transient.pickerPaint。
     */

    /** 旧版「从已归档文件挑选段落」的残留类型白名单（入口已随资料池下线，仅保留旧数据兼容代码）。 */
    const PICKER_FILE_KINDS = ['docx', 'markdown', 'txt']


    function pickerChunkableFiles() {
      return (S.data.files || []).filter(f => f && PICKER_FILE_KINDS.includes(f.kind))
    }

    function pickerImported(c) {
      return !!(c && (c.noteId || c.adopted))
    }

    /** 类型 + 关键词（不含颜色、不含「隐藏已导入」）：色块计数与空态文案都按它算。 */
    function pickerMatchesText(st, c) {
      if (st.type !== 'all' && c.annotationType !== st.type) return false
      const q = String(st.q || '').trim().toLowerCase()
      if (q && !`${c.content || ''} ${c.itemTitle || ''} ${c.title || ''} ${c.heading || ''}`.toLowerCase().includes(q)) return false
      return true
    }

    /** 只应用「非颜色」的筛选：颜色色块上的计数要按它算，否则勾掉一个颜色其余色块就全变 0。 */
    function pickerBase(st) {
      return (st.candidates || []).filter(c => !(st.hideImported && pickerImported(c)) && pickerMatchesText(st, c))
    }

    function pickerVisible(st) {
      const base = pickerBase(st)
      if (!st.colors.size) return base
      return base.filter(c => st.colors.has(c.color || ''))
    }

    /** 候选分组：Zotero 子笔记按文献分组（文件名来源保留按颜色分组）；组内按条数稳定排序。 */
    function pickerGroups(st) {
      if (st.source !== 'file') {
        const byItem = new Map()
        for (const c of pickerVisible(st)) {
          const key = String(c.itemKey || c.itemTitle || '')
          if (!byItem.has(key)) byItem.set(key, [])
          byItem.get(key).push(c)
        }
        const groups = [...byItem].map(([key, items]) => {
          items.sort((a, b) => String(a.key || '').localeCompare(String(b.key || ''), 'zh', { numeric: true }))
          return { key, label: items[0].itemTitle || items[0].itemKey || key, items }
        })
        groups.sort((a, b) => String(a.label).localeCompare(String(b.label), 'zh'))
        return groups
      }
      const byColor = new Map()
      for (const c of pickerVisible(st)) {
        const key = c.color || ''
        if (!byColor.has(key)) byColor.set(key, [])
        byColor.get(key).push(c)
      }
      const groups = [...byColor].map(([color, items]) => ({ color, label: colorLabel(color), items }))
      groups.sort((a, b) => b.items.length - a.items.length || String(a.color).localeCompare(String(b.color)))
      return groups
    }

    /** 在面板里切换来源：清空候选与勾选，再按新来源重新取。 */
    function switchPickerSource(st, src) {
      if (!st || st.source === src) return
      st.source = src
      st.candidates = []
      st.items = []
      st.fileInfo = null
      st.truncated = false
      st.fetchedAt = ''
      st.sel = new Set()
      st.colors = new Set()
      st.type = 'all'
      st.q = ''
      st.error = ''
      st.focusKey = null
      if (src === 'file') {
        if (!st.files || !st.files.length) st.files = pickerChunkableFiles()
        if (!st.fileId || !st.files.some(f => f.id === st.fileId)) st.fileId = st.files[0] ? st.files[0].id : ''
      } else {
        st.scope = ''
      }
      fetchPickerCandidates()
    }

    async function fetchPickerCandidates() {
      const st = S.transient.notePicker
      if (!st || !S.data.project) return
      st.loading = true
      st.error = ''
      if (S.transient.pickerPaint) S.transient.pickerPaint()
      const pid = S.data.project.id
      try {
        if (st.source === 'file') {
          // 批次 6：资料池与文件段落候选接口已下线；这里只保留防御，正常入口不会再切到 file。
          st.source = 'zotero'
          st.candidates = []
          st.items = []
          st.fileInfo = null
          st.truncated = false
          st.fetchedAt = ''
          st.sel = new Set()
          st.focusKey = null
        }
        if (st.source !== 'file') {
          const r = await fetchZoteroCandidatesRequest(pid, st.scope ? [st.scope] : [])
          if (S.transient.notePicker !== st) return
          st.candidates = (Array.isArray(r.candidates) ? r.candidates : []).map(c => ({ ...c, color: String(c.color || '').trim().toLowerCase() }))
          st.items = Array.isArray(r.items) ? r.items : []
          // 只有全量抓取才知道每篇文献有多少批注：范围下拉要一直能回到别的文献
          if (!st.scope) st.allItems = st.items
          st.fetchedAt = r.fetchedAt || ''
        }
        // 候选不落盘：把「还没导入的候选数」记进缓存，导入面板与顶栏提示直接读它（只在 Zotero 口径下算）
        if (st.source !== 'file') S.cache.candidateCount = st.candidates.filter(c => !pickerImported(c)).length
        const alive = new Set(st.candidates.filter(c => !pickerImported(c)).map(c => c.key))
        st.sel = new Set([...st.sel].filter(k => alive.has(k)))
        if (!st.candidates.some(c => c.key === st.focusKey)) st.focusKey = null
      } catch (e) {
        st.error = (st.source === 'file' ? tr('zoteroPick.failedReadFile') : tr('zoteroPick.failedReadZoteroNotes')) + (e && e.message ? e.message : String(e))
      } finally {
        st.loading = false
        if (S.transient.pickerPaint) S.transient.pickerPaint()
      }
    }

    async function adoptPicked() {
      const st = S.transient.notePicker
      if (!st || !st.sel.size || st.adopting || !S.data.project) return
      st.adopting = true
      st.error = ''
      if (S.transient.pickerPaint) S.transient.pickerPaint()
      const pid = S.data.project.id
      const keys = [...st.sel]
      const isFile = st.source === 'file'
      if (isFile) { st.adopting = false; st.error = tr('zoteroPick.legacyPickPassagesFromFiles'); if (S.transient.pickerPaint) S.transient.pickerPaint(); return }
      const sameProject = () => !!(S.data.project && S.data.project.id === pid)
      try {
        const r = await adoptZoteroNotesRequest(pid, keys)
        if (S.transient.notePicker !== st || !sameProject()) return
        const picked = new Set(keys)
        for (const c of st.candidates) if (picked.has(c.key)) c.adopted = true
        if (st.source !== 'file') S.cache.candidateCount = st.candidates.filter(c => !pickerImported(c)).length
        st.sel = new Set()
        let freshNotes = null
        try {
          const sum = await fetchNotesSummaryRequest(pid)
          if (sum && Array.isArray(sum.notes)) freshNotes = sum.notes
        } catch { /* 列表刷新失败不影响已入库的结果 */ }
        if (!sameProject() || S.transient.notePicker !== st) return
        if (freshNotes) setNotesData(freshNotes)
        invalidateNoteFullCache()
        refreshMaterialViews()
        const parts = [tr('zoteroPick.notesImported', { added: (r.added) })]
        if (r.skipped) parts.push(tr('zoteroPick.skippedAlreadyProject', { skipped: (r.skipped) }))
        if (r.ignored) parts.push(isFile ? tr('zoteroPick.noLongerFoundFileFile', { ignored: (r.ignored) }) : tr('zoteroPick.noLongerFoundZotero', { ignored: (r.ignored) }))
        toast(parts.join('，'))
      } catch (e) {
        st.error = (isFile ? tr('zoteroPick.adoptFailed') : tr('zoteroPick.adoptFailed')) + (e && e.message ? e.message : String(e))
      } finally {
        st.adopting = false
        if (S.transient.pickerPaint) S.transient.pickerPaint()
      }
    }

    function pickerToggle(st, key) {
      if (st.sel.has(key)) st.sel.delete(key)
      else st.sel.add(key)
    }

    /**
     * 打开挑选面板。
     * opts 省略 = 从 Zotero 文献挑；opts { fileId } = 从这份文件挑（「导入笔记」上传 Word / Markdown / 文本后自动进这里）。
     */
    function openZoteroPicker(opts) {
      if (!S.data.project) return
      const o = opts && typeof opts === 'object' && (opts.source === 'file' || opts.source === 'zotero' || typeof opts.fileId === 'string') ? opts : {}
      const files = pickerChunkableFiles()
      const wantFile = o.source === 'file' || typeof o.fileId === 'string'
      const fileId = wantFile && typeof o.fileId === 'string' && files.some(f => f.id === o.fileId)
        ? o.fileId
        : (wantFile && files[0] ? files[0].id : '')
      S.transient.notePicker = {
        source: wantFile ? 'file' : 'zotero', // 'zotero' | 'file'
        scope: '',              // Zotero：'' = 全部文献；否则某个条目 key
        fileId,                 // 文件来源：选中的文件 id
        fileInfo: null,         // 文件来源：{ id, name, kind, total }
        truncated: false,       // 文件来源：切出的段数被上限截断
        files,                  // 可切块的文件清单（已归档的本机 docx / md / txt）
        candidates: [],
        items: [],              // 本次抓取涉及的条目（带批注数与错误）
        allItems: [],           // 全量抓取时记下每篇的批注数：范围下拉要一直能回到别的文献
        fetchedAt: '',
        loading: true,
        error: '',
        adopting: false,
        sel: new Set(),
        colors: new Set(),      // 颜色筛选（空 = 全部）
        type: 'all',            // all | highlight | note
        q: '',
        hideImported: true,
        focusKey: null,
      }
      const body = h('div', { class: 'wd-picker' })
      const footHost = h('div', { class: 'wd-picker-footwrap' })
      const paint = () => {
        const cur = S.transient.notePicker
        if (!cur) return
        // 重绘会换掉列表与输入框：先记住滚动位置与键盘焦点，重建后还回去（否则勾选一下就跳回顶部、键盘导航会断）
        const oldList = body.querySelector('.wd-picker-list')
        const keepTop = oldList ? oldList.scrollTop : 0
        const hadListFocus = !!(document.activeElement && document.activeElement.classList && document.activeElement.classList.contains('wd-picker-list'))
        body.innerHTML = ''
        footHost.innerHTML = ''
        appendChildren(body, [buildPickerTop(cur), buildPickerBody(cur)])
        appendChildren(footHost, buildPickerFoot(cur))
        const newList = body.querySelector('.wd-picker-list')
        if (newList) {
          newList.scrollTop = keepTop
          if (hadListFocus) { try { newList.focus({ preventScroll: true }) } catch { /* ignore */ } }
        }
      }
      S.transient.pickerPaint = paint
      paint()
      showModal({
        title: tr('zoteroPick.importZoteroNotesSelectItems'),
        width: 1080,
        content: body,
        footer: footHost,
        onClose: () => { S.transient.notePicker = null; S.transient.pickerPaint = null },
      })
      fetchPickerCandidates()
    }

    /* —— 顶部：来源 + 范围 + 筛选 —— */

    function buildPickerTop(st) {
      const isFile = st.source === 'file'
      const refs = (S.data.refs || []).filter(r => r && r.status !== 'missing')
      let scopeSel
      if (isFile) {
        const files = st.files && st.files.length ? st.files : pickerChunkableFiles()
        if (files.length) {
          scopeSel = h('select', {
            class: 'wd-select',
            title: tr('zoteroPick.pickFileSplitItsParagraphs'),
            onChange: () => { st.fileId = scopeSel.value; st.sel = new Set(); st.focusKey = null; fetchPickerCandidates() },
          }, files.map(f => h('option', { value: f.id }, `${f.name}${f.kind === 'docx' ? '（Word）' : f.kind === 'markdown' ? '（Markdown）' : '（文本）'}`)))
          scopeSel.value = st.fileId
        } else {
          scopeSel = h('span', { class: 'wd-faint' }, tr('zoteroPick.noWordMarkdownTextFiles'))
        }
      } else {
        const optionItems = st.allItems && st.allItems.length
          ? st.allItems
          : refs.map(r => ({ key: r.key, title: r.title || r.key, count: null, error: '' }))
        scopeSel = h('select', {
          class: 'wd-select',
          title: tr('zoteroPick.showZoteroNotesFromOne'),
          onChange: () => { st.scope = scopeSel.value; st.sel = new Set(); st.focusKey = null; fetchPickerCandidates() },
        },
          h('option', { value: '' }, tr('zoteroPick.allReferences', { n: refs.length })),
          optionItems.map(it =>
            h('option', { value: it.key }, `${it.title}${it.count === null ? '' : `（${it.count}）`}${it.error ? ' ⚠' : ''}`)),
        )
        scopeSel.value = st.scope
      }
      const q = h('input', {
        class: 'wd-input',
        placeholder: isFile ? tr('zoteroPick.filterParagraphContentSubsection') : tr('zoteroPick.filterNoteContentReference'),
        value: st.q,
        style: { flex: '1', minWidth: '140px' },
      })
      q.addEventListener('input', () => {
        st.q = q.value
        const pos = q.selectionStart
        paintPicker()
        // 重绘会换掉输入框：把焦点与光标还回去
        const next = document.querySelector('.wd-picker [data-picker-q]')
        if (next) { try { next.focus({ preventScroll: true }); next.setSelectionRange(pos, pos) } catch { /* ignore */ } }
      })
      q.setAttribute('data-picker-q', '1')
      const hideCb = h('input', { type: 'checkbox', checked: st.hideImported, onChange: () => { st.hideImported = hideCb.checked; paintPicker() } })
      const selectable = pickerVisible(st).filter(c => !pickerImported(c))
      const selectAllOn = selectable.length > 0 && selectable.every(c => st.sel.has(c.key))
      const selectAllSome = selectable.some(c => st.sel.has(c.key))
      const selectAllCb = h('input', {
        type: 'checkbox', checked: selectAllOn, disabled: !selectable.length,
        title: tr('zoteroPick.selectAllUnimportedNotes'),
        'aria-label': tr('zoteroPick.selectAllUnimportedNotes'),
        onChange: () => {
          for (const c of selectable) {
            if (selectAllCb.checked) st.sel.add(c.key)
            else st.sel.delete(c.key)
          }
          paintPicker()
        },
      })
      selectAllCb.indeterminate = selectAllSome && !selectAllOn
      const failed = isFile ? [] : (st.items || []).filter(it => it.error)
      return h('div', { class: 'wd-picker-top' },
        h('div', { class: 'wd-picker-row' },
          h('span', { class: 'wd-picker-label' }, tr('aiScope.kindSource')),
          h('div', { class: 'wd-seg', role: 'group', 'aria-label': tr('zoteroPick.noteSource') },
            h('button', { class: 'wd-seg-btn' + (!isFile ? ' on' : ''), role: 'tab', 'aria-selected': String(!isFile), title: tr('zoteroPick.pickFromZoteroChildNotes'), onClick: () => switchPickerSource(st, 'zotero') }, ic('book', 12), tr('lib.noteSource.zoteroNote')),
          ),
          h('span', { class: 'grow' }),
          st.fetchedAt ? h('span', { class: 'wd-faint' }, `${isFile ? '读取于' : '抓取于'} ${fmtTime(st.fetchedAt)}`) : null,
        ),
        h('div', { class: 'wd-picker-row' },
          h('span', { class: 'wd-picker-label' }, isFile ? tr('lib.file.file') : tr('lib.library.scope')),
          scopeSel,
          h('button', { class: 'wd-btn wd-btn-sm', title: isFile ? tr('zoteroPick.reReadFileSplitInto') : tr('zoteroPick.reReadChildNotesFrom'), disabled: st.loading, onClick: () => fetchPickerCandidates() }, ic('refresh', 12), st.loading ? (isFile ? tr('modal.loading') : tr('modal.loading')) : (isFile ? tr('zoteroPick.reload') : tr('zoteroPick.reload'))),
          isFile && st.fileInfo && st.truncated ? h('span', { class: 'wd-faint' }, tr('zoteroPick.showingFirstBlocksOnly', { n: ((st.candidates || []).length), total: (st.fileInfo.total) })) : null,
        ),
        h('div', { class: 'wd-picker-row' },
          h('span', { class: 'wd-picker-label' }, tr('lib.library.filter')),
          q,
          h('label', { class: 'wd-picker-check', title: tr('zoteroPick.selectAllUnimportedNotes') }, selectAllCb, tr('zoteroPick.selectAll')),
          h('label', { class: 'wd-picker-check' }, hideCb, tr('zoteroPick.hideImported')),
        ),
        failed.length ? h('div', { class: 'wd-err-text' }, tr('zoteroPick.failedFetchReferences', { n: (failed.length), v2: (failed.map(f => f.title).join('、')) })) : null,
      )
    }

    /* —— 主体：左候选列表 + 右预览 —— */

    function buildPickerBody(st) {
      const isFile = st.source === 'file'
      if (st.loading) return h('div', { class: 'wd-picker-empty' }, isFile ? tr('zoteroPick.readingFileSplittingIntoChunks') : tr('zoteroPick.readingNotesFromZotero'))
      if (st.error) return h('div', { class: 'wd-picker-empty' }, h('div', { class: 'wd-err-text' }, st.error), h('button', { class: 'wd-btn', style: { marginTop: '10px' }, onClick: () => fetchPickerCandidates() }, tr('ai.retry')))
      const groups = pickerGroups(st)
      const visibleCount = groups.reduce((n, g) => n + g.items.length, 0)
      if (!visibleCount) {
        // 空态要按当前筛选（类型 / 关键词 / 颜色）算：否则「204 条都已导入」会在只筛出 18 条时误导人。
        const pool = st.candidates || []
        const matching = pool.filter(c => pickerMatchesText(st, c) && (!st.colors.size || st.colors.has(c.color || '')))
        const allImported = matching.length > 0 && matching.every(pickerImported)
        const msg = isFile
          ? !st.fileId
            ? tr('zoteroPick.convertLocalFilesNotesImport')
            : !pool.length
              ? tr('zoteroPick.fileHasNoBodyParagraphs')
              : !matching.length
                ? tr('zoteroPick.noParagraphsMatchCurrentFilter')
                : allImported
                  ? tr('zoteroPick.allBlocksAreAlreadyImported', { n: (matching.length) })
                  : tr('zoteroPick.noParagraphsMatchCurrentFilter')
          : !pool.length
            ? (st.scope ? tr('zoteroPick.referenceHasNoChildNotes') : tr('zoteroPick.projectSReferencesHaveNo'))
            : !matching.length
              ? tr('zoteroPick.noNotesMatchCurrentFilter')
              : allImported
                ? tr('zoteroPick.allNotesAreAlreadyProject', { n: (matching.length) })
                : tr('zoteroPick.noNotesMatchCurrentFilter')
        return h('div', { class: 'wd-picker-empty' }, msg)
      }
      const list = h('div', { class: 'wd-picker-list wd-scroll', tabindex: '0' })
      list.addEventListener('keydown', e => pickerOnKey(e, st))
      for (const g of groups) {
        const ids = g.items.filter(c => !pickerImported(c)).map(c => c.key)
        const selectedN = ids.filter(k => st.sel.has(k)).length
        const cb = ids.length
          ? h('input', { type: 'checkbox', checked: selectedN === ids.length, title: tr('zoteroPick.selectAllGroupImportedOnes') })
          : null
        if (cb) {
          cb.indeterminate = selectedN > 0 && selectedN < ids.length
          cb.addEventListener('change', () => {
            for (const k of ids) { if (cb.checked) st.sel.add(k); else st.sel.delete(k) }
            paintPicker()
          })
        }
        list.appendChild(h('div', { class: 'wd-picker-group' },
          h('div', { class: 'wd-picker-grouphead' },
            cb,
            st.source === 'file' ? colorSwatch(g.color, 10) : ic('book', 12),
            h('span', { class: 'wd-picker-groupname' }, g.label),
            h('span', { class: 'wd-mat-count' }, String(g.items.length)),
            selectedN ? h('span', { class: 'wd-faint' }, tr('zoteroPick.selected', { selectedN: (selectedN) })) : null,
          ),
          g.items.map(c => pickerRow(st, c)),
        ))
      }
      return h('div', { class: 'wd-picker-body' }, list, buildPickerPreview(st))
    }

    function pickerSignalBadge(signal) {
      if (signal === 'highlight') return h('span', { class: 'wd-badge wd-badge-accent' }, tr('zoteroPick.keyPoint'))
      if (signal === 'bold') return h('span', { class: 'wd-badge' }, tr('rich.bold'))
      if (signal === 'quote') return h('span', { class: 'wd-badge' }, tr('zoteroPick.signalQuote'))
      return null
    }

    function pickerRow(st, c) {
      const isFile = st.source === 'file'
      const selected = st.sel.has(c.key)
      const imported = pickerImported(c)
      const cb = h('input', { type: 'checkbox', checked: selected || imported, disabled: imported, title: imported ? tr('zoteroPick.alreadyProject') : tr('zoteroPick.selectThis') })
      cb.addEventListener('click', e => e.stopPropagation())
      cb.addEventListener('change', () => { pickerToggle(st, c.key); paintPicker() })
      const where = isFile ? (c.heading || tr('zoteroPick.block', { v1: (c.blockIndex || '?') })) : (c.itemTitle || c.itemKey)
      return h('div', {
        class: 'wd-pk-row' + (selected ? ' selected' : '') + (st.focusKey === c.key ? ' focus' : '') + (imported ? ' imported' : ''),
        dataset: { key: c.key },
      },
        cb,
        h('div', pressableProps({ class: 'wd-pk-main', onClick: () => { st.focusKey = c.key; paintPicker() } }),
          h('div', { class: 'x' }, notePlainText(c.content).slice(0, 180) || tr('zoteroPick.noText')),
          h('div', { class: 's' },
            isFile ? colorSwatch(c.color, 9) : null,
            h('span', { class: 'wd-pk-item', title: isFile ? `${c.fileName || ''}${c.heading ? ' · ' + c.heading : ''}` : c.itemTitle }, where),
            isFile
              ? [pickerSignalBadge(c.signal)]
              : [h('span', { class: 'wd-badge' }, tr('lib.noteSource.zoteroNote'))],
            imported ? h('span', { class: 'wd-badge wd-badge-ok' }, tr('zoteroPick.imported')) : null,
            c.truncated ? h('span', { class: 'wd-badge wd-badge-err', title: tr('zoteroPick.onlySmallPartContentWas') }, tr('lib.material.contentWarning')) : null,
          ),
        ),
      )
    }

    function buildPickerPreview(st) {
      const isFile = st.source === 'file'
      const c = st.candidates.find(x => x.key === st.focusKey)
      if (!c || (st.hideImported && pickerImported(c))) {
        return h('div', { class: 'wd-picker-preview wd-scroll' },
          h('div', { class: 'wd-picker-empty' }, tr('zoteroPick.clickAnyItemLeftView')),
        )
      }
      const selected = st.sel.has(c.key)
      const imported = pickerImported(c)
      const meta = isFile
        ? [
            h('span', null, tr('zoteroPick.file', { v1: (c.fileName || '') })),
            h('span', null, tr('zoteroPick.section', { v1: (c.heading || '—') })),
            h('span', null, tr('zoteroPick.type', { v1: (c.signal === 'highlight' ? tr('zoteroPick.highlighted') : c.signal === 'bold' ? tr('zoteroPick.boldPassage') : c.signal === 'quote' ? tr('zoteroPick.quote') : tr('zoteroPick.plainParagraph')) })),
            c.color ? h('span', null, tr('zoteroPick.color', { v1: (colorLabel(c.color)) })) : null,
          ]
        : [
            h('span', null, tr('zoteroPick.reference', { itemKey: (c.itemTitle || c.itemKey) })),
            h('span', null, tr('zoteroPick.typeZoteroNote')),
          ]
      return h('div', { class: 'wd-picker-preview' },
        h('div', { class: 'wd-pk-pv-head' },
          isFile ? colorSwatch(c.color, 12) : ic('note', 13),
          h('div', { class: 'wd-pk-pv-title' }, c.title || (isFile ? tr('zoteroPick.paragraph') : tr('lib.noteSource.zoteroNote'))),
        ),
        h('div', { class: 'wd-pk-pv-meta' }, meta),
        h('div', { class: 'wd-pk-pv-body wd-scroll' }, buildNoteRendered(c.content || '')),
        h('div', { class: 'wd-pk-pv-foot' },
          isFile
            ? h('span', { class: 'wd-pk-pv-actions' },
                h('button', { class: 'wd-btn wd-btn-sm', title: tr('lib.material.locateThisPassageSourceYellow'), onClick: () => openSourceLocateModal({ source: { kind: 'file-block', fileId: c.fileId, blockId: c.blockId, heading: c.heading }, content: c.content }) }, ic('search', 12), tr('awsp.locateOriginal')),
                h('button', { class: 'wd-btn wd-btn-sm', title: tr('zoteroPick.openFileSystemDefaultApp'), onClick: () => openExternal('file', c.fileId) }, ic('external', 12), tr('zoteroPick.openOriginalFile')))
            : h('button', { class: 'wd-btn wd-btn-sm', title: tr('lib.material.openThisReferenceZoteroReader'), onClick: () => openExternal('ref', c.itemKey) }, ic('external', 12), tr('lib.ref.openZotero')),
          h('span', { class: 'grow' }),
          imported
            ? h('span', { class: 'wd-badge wd-badge-ok' }, tr('zoteroPick.alreadyProject2'))
            : h('button', {
                class: 'wd-btn wd-btn-sm' + (selected ? '' : ' wd-btn-primary'),
                onClick: () => { pickerToggle(st, c.key); paintPicker() },
              }, selected ? tr('lib.library.cancelSelection') : tr('zoteroPick.addSelection')),
        ),
      )
    }

    /* —— 底部：已选 + 动作 —— */

    function buildPickerFoot(st) {
      const isFile = st.source === 'file'
      const n = st.sel.size
      return [
        h('div', { class: 'wd-picker-footsel' },
          h('span', { class: 'wd-picker-selcount' }, n ? tr('zoteroPick.selected2', { n: (n) }) : tr('zoteroPick.notSelectedYet')),
          n ? h('button', { class: 'wd-linkbtn', onClick: () => { st.sel = new Set(); paintPicker() } }, tr('zoteroPick.clearSelection')) : null,
        ),
        h('span', { class: 'grow' }),
        h('button', { class: 'wd-btn', onClick: () => closeModal() }, tr('modal.gotIt')),
        h('button', {
          class: 'wd-btn wd-btn-primary',
          disabled: !n || st.adopting || st.loading,
          title: n ? tr('zoteroPick.importTheseItemsIntoProject', { n: (n) }) : tr('zoteroPick.selectItemsImportLeftFirst'),
          onClick: () => adoptPicked(),
        }, st.adopting ? tr('export.importing') : n ? tr('zoteroPick.importSelected', { n: (n) }) : tr('zoteroPick.importSelected2')),
      ]
    }

    /* —— 键盘：↑↓ 移动焦点、空格勾选、⌘A 全选可见 —— */

    function pickerOnKey(e, st) {
      const visible = pickerVisible(st)
      if (!visible.length) return
      const idx = visible.findIndex(c => c.key === st.focusKey)
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const next = e.key === 'ArrowDown'
          ? visible[Math.min(visible.length - 1, idx + 1)]
          : visible[Math.max(0, idx < 0 ? 0 : idx - 1)]
        if (next) {
          st.focusKey = next.key
          paintPicker()
          const row = document.querySelector('.wd-picker .wd-pk-row.focus')
          if (row && row.scrollIntoView) row.scrollIntoView({ block: 'nearest' })
        }
        return
      }
      if (e.key === ' ' || e.key === 'Spacebar') {
        if (!st.focusKey) return
        e.preventDefault()
        const c = visible.find(x => x.key === st.focusKey)
        if (c && !pickerImported(c)) { pickerToggle(st, c.key); paintPicker() }
        return
      }
      if ((e.metaKey || e.ctrlKey) && String(e.key).toLowerCase() === 'a') {
        e.preventDefault()
        for (const c of visible) if (!pickerImported(c)) st.sel.add(c.key)
        paintPicker()
      }
    }

    function paintPicker() {
      if (S.transient.pickerPaint) S.transient.pickerPaint()
    }