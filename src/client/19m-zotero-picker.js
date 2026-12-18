/* ───────────────────────── 「挑选笔记」面板（Zotero 批注 / 文件段落） ───────────────────────── */

    /*
     * 挑选漏斗：来源（Zotero 文献 | 资料库文件）→ 范围（一篇文献 / 一份文件）→ 筛（颜色 / 类型 / 关键词 / 隐藏已导入）→ 采（整组或单条勾选，采纳时打主题）。
     * 候选只索引、不落盘；采纳时由服务端按 key 重新抓取 / 重新切块再入库，所以这里不需要把正文传回去。
     * 面板状态放在 S.transient.notePicker，关闭即清空；重绘统一走 pickerPaint。
     */

    /** 能切成候选段落的文件类型（与服务端 src/file-sources.js 的 FILE_NOTE_KINDS 对应）。 */
    const PICKER_FILE_KINDS = ['docx', 'markdown', 'txt']

    let pickerPaint = null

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

    /** 候选按颜色分组（颜色无固定含义，只做色块分组）；组内按文献、页码（文件按段序）排序，组按条数从多到少。 */
    function pickerGroups(st) {
      const byColor = new Map()
      for (const c of pickerVisible(st)) {
        const key = c.color || ''
        if (!byColor.has(key)) byColor.set(key, [])
        byColor.get(key).push(c)
      }
      const groups = [...byColor].map(([color, items]) => {
        items.sort((a, b) => String(a.itemTitle || '').localeCompare(String(b.itemTitle || ''), 'zh')
          || ((Number(a.page) || 0) - (Number(b.page) || 0))
          || ((Number(a.blockIndex) || 0) - (Number(b.blockIndex) || 0))
          || String(a.key).localeCompare(String(b.key), 'zh', { numeric: true }))
        return { color, items }
      })
      groups.sort((a, b) => b.items.length - a.items.length || String(a.color).localeCompare(String(b.color)))
      return groups
    }

    function pickerColorCounts(st) {
      const counts = new Map()
      for (const c of pickerBase(st)) {
        const key = c.color || ''
        counts.set(key, (counts.get(key) || 0) + 1)
      }
      return [...counts].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])))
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
      if (pickerPaint) pickerPaint()
      const pid = S.data.project.id
      try {
        if (st.source === 'file') {
          if (!st.fileId) {
            st.candidates = []
            st.items = []
            st.fileInfo = null
            st.truncated = false
            st.fetchedAt = ''
            st.sel = new Set()
            st.focusKey = null
            return
          }
          const r = await api(`/projects/${pid}/notes/file-candidates`, { method: 'POST', body: { fileId: st.fileId } })
          if (S.transient.notePicker !== st) return
          // 颜色统一成小写：色块筛选与分组都按小写比
          st.candidates = (Array.isArray(r.candidates) ? r.candidates : []).map(c => ({ ...c, color: String(c.color || '').trim().toLowerCase() }))
          st.items = []
          st.fileInfo = r.file || null
          st.truncated = r.truncated === true
          st.fetchedAt = r.fetchedAt || ''
        } else {
          const r = await api(`/projects/${pid}/notes/zotero-candidates`, {
            method: 'POST',
            body: { itemKeys: st.scope ? [st.scope] : [] },
          })
          if (S.transient.notePicker !== st) return
          st.candidates = (Array.isArray(r.candidates) ? r.candidates : []).map(c => ({ ...c, color: String(c.color || '').trim().toLowerCase() }))
          st.items = Array.isArray(r.items) ? r.items : []
          // 只有全量抓取才知道每篇文献有多少批注：范围下拉要一直能回到别的文献
          if (!st.scope) st.allItems = st.items
          st.fetchedAt = r.fetchedAt || ''
        }
        const alive = new Set(st.candidates.filter(c => !pickerImported(c)).map(c => c.key))
        st.sel = new Set([...st.sel].filter(k => alive.has(k)))
        if (!st.candidates.some(c => c.key === st.focusKey)) st.focusKey = null
      } catch (e) {
        st.error = (st.source === 'file' ? '读取文件失败：' : '抓取 Zotero 批注失败：') + (e && e.message ? e.message : String(e))
      } finally {
        st.loading = false
        if (pickerPaint) pickerPaint()
      }
    }

    async function adoptPicked() {
      const st = S.transient.notePicker
      if (!st || !st.sel.size || st.adopting || !S.data.project) return
      st.adopting = true
      st.error = ''
      if (pickerPaint) pickerPaint()
      const pid = S.data.project.id
      const keys = [...st.sel]
      const isFile = st.source === 'file'
      try {
        const r = isFile
          ? await api(`/projects/${pid}/notes/adopt-files`, { method: 'POST', body: { fileId: st.fileId, keys, topics: [...st.topics] } })
          : await api(`/projects/${pid}/notes/adopt`, { method: 'POST', body: { keys, topics: [...st.topics] } })
        if (S.transient.notePicker !== st) return
        const picked = new Set(keys)
        for (const c of st.candidates) if (picked.has(c.key)) c.adopted = true
        st.sel = new Set()
        try {
          S.data.notes = (await api(`/projects/${pid}/notes?summary=1`)).notes || S.data.notes
        } catch { /* 列表刷新失败不影响已入库的结果 */ }
        S.cache.noteFull = {}
        refreshChapterView()
        const parts = [`已采纳 ${r.added} 条笔记`]
        if (r.skipped) parts.push(`跳过 ${r.skipped} 条（已在项目里）`)
        if (r.ignored) parts.push(isFile ? `${r.ignored} 条在文件里已找不到（文件可能改过）` : `${r.ignored} 条在 Zotero 里已找不到`)
        toast(parts.join('，'))
      } catch (e) {
        st.error = (isFile ? '采纳失败：' : '采纳失败：') + (e && e.message ? e.message : String(e))
      } finally {
        st.adopting = false
        if (pickerPaint) pickerPaint()
      }
    }

    function pickerToggle(st, key) {
      if (st.sel.has(key)) st.sel.delete(key)
      else st.sel.add(key)
    }

    /** 从面板空态直接回资料库整理现有笔记（按颜色分组列出）。 */
    function goOrganizeFromPicker() {
      closeModal()
      S.ui.libTab = 'notes'
      S.ui.noteView = 'list'
      S.ui.noteGroupBy = 'color'
      S.ui.noteCollapsed = {}
      S.ui.noteKindFilter = 'all'
      S.ui.noteColorFilter = ''
      if (S.ui.mode !== 'library') setMode('library')
      else render()
    }

    /**
     * 打开挑选面板。
     * opts 省略 = 从 Zotero 文献挑；opts { fileId } = 从这份文件挑（资料库·文件 tab 的「挑选笔记…」）。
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
        files,                  // 可切块的文件清单（资料库里的 docx / md / txt）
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
        topics: new Set(),      // 采纳时打上的主题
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
      pickerPaint = paint
      paint()
      showModal({
        title: '挑选笔记导入项目',
        width: 1080,
        content: body,
        footer: footHost,
        onClose: () => { S.transient.notePicker = null; pickerPaint = null },
      })
      fetchPickerCandidates()
    }

    /* —— 顶部：来源 + 范围 + 筛选 —— */

    function buildPickerTop(st) {
      const isFile = st.source === 'file'
      const refs = S.data.refs || []
      let scopeSel
      if (isFile) {
        const files = st.files && st.files.length ? st.files : pickerChunkableFiles()
        if (files.length) {
          scopeSel = h('select', {
            class: 'wd-select',
            title: '选一份文件，把它的段落切成候选',
            onChange: () => { st.fileId = scopeSel.value; st.sel = new Set(); st.focusKey = null; fetchPickerCandidates() },
          }, files.map(f => h('option', { value: f.id }, `${f.name}${f.kind === 'docx' ? '（Word）' : f.kind === 'markdown' ? '（Markdown）' : '（文本）'}`)))
          scopeSel.value = st.fileId
        } else {
          scopeSel = h('span', { class: 'wd-faint' }, '项目资料里还没有 Word / Markdown 文件')
        }
      } else {
        const optionItems = st.allItems && st.allItems.length
          ? st.allItems
          : refs.map(r => ({ key: r.key, title: r.title || r.key, count: null, error: '' }))
        scopeSel = h('select', {
          class: 'wd-select',
          title: '只看某一篇文献的批注（默认全部）',
          onChange: () => { st.scope = scopeSel.value; st.sel = new Set(); st.focusKey = null; fetchPickerCandidates() },
        },
          h('option', { value: '' }, `全部文献（${refs.length}）`),
          optionItems.map(it =>
            h('option', { value: it.key }, `${it.title}${it.count === null ? '' : `（${it.count}）`}${it.error ? ' ⚠' : ''}`)),
        )
        scopeSel.value = st.scope
      }
      const typeSel = h('select', {
        class: 'wd-select wd-select-sm',
        title: '按类型筛选',
        onChange: () => { st.type = typeSel.value; paintPicker() },
      },
        h('option', { value: 'all' }, '全部类型'),
        isFile ? h('option', { value: 'highlight' }, '带重点标记') : h('option', { value: 'highlight' }, '高亮批注'),
        isFile ? h('option', { value: 'note' }, '普通段落') : h('option', { value: 'note' }, 'Zotero 笔记'),
      )
      typeSel.value = st.type
      const q = h('input', {
        class: 'wd-input',
        placeholder: isFile ? '筛选段落内容 / 小节…' : '筛选批注内容 / 文献…',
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
      const counts = pickerColorCounts(st)
      const swatches = counts.map(([color, n]) => {
        const on = st.colors.has(color)
        return h('button', {
          class: 'wd-colorpick' + (on ? ' on' : ''),
          title: `${colorLabel(color)}：${n} 条（点击只看这个颜色，可多选）`,
          onClick: () => {
            if (on) st.colors.delete(color); else st.colors.add(color)
            paintPicker()
          },
        }, colorSwatch(color, 12), h('span', null, colorLabel(color)), h('span', { class: 'wd-colorpick-n' }, String(n)))
      })
      const failed = isFile ? [] : (st.items || []).filter(it => it.error)
      return h('div', { class: 'wd-picker-top' },
        h('div', { class: 'wd-picker-row' },
          h('span', { class: 'wd-picker-label' }, '来源'),
          h('div', { class: 'wd-seg', role: 'group', 'aria-label': '笔记来源' },
            h('button', { class: 'wd-seg-btn' + (!isFile ? ' on' : ''), role: 'tab', 'aria-selected': String(!isFile), title: '从 Zotero 文献的批注和笔记里挑', onClick: () => switchPickerSource(st, 'zotero') }, ic('book', 12), 'Zotero 文献'),
            h('button', { class: 'wd-seg-btn' + (isFile ? ' on' : ''), role: 'tab', 'aria-selected': String(isFile), title: '从资料库里的 Word / Markdown 文件切出段落来挑', onClick: () => switchPickerSource(st, 'file') }, ic('file', 12), '文件（Word / Markdown）'),
          ),
          h('span', { class: 'grow' }),
          st.fetchedAt ? h('span', { class: 'wd-faint' }, `${isFile ? '读取于' : '抓取于'} ${fmtTime(st.fetchedAt)}`) : null,
        ),
        h('div', { class: 'wd-picker-row' },
          h('span', { class: 'wd-picker-label' }, isFile ? '文件' : '范围'),
          scopeSel,
          h('button', { class: 'wd-btn wd-btn-sm', title: isFile ? '重新读取这份文件并切块' : '重新从 Zotero 抓取批注', disabled: st.loading, onClick: () => fetchPickerCandidates() }, ic('refresh', 12), st.loading ? (isFile ? '读取中…' : '抓取中…') : (isFile ? '重新读取' : '重新抓取')),
          isFile && st.fileInfo && st.truncated ? h('span', { class: 'wd-faint' }, `只切出了前 ${(st.candidates || []).length} 段（共 ${st.fileInfo.total} 段）`) : null,
        ),
        h('div', { class: 'wd-picker-row' },
          h('span', { class: 'wd-picker-label' }, '筛选'),
          typeSel,
          q,
          h('label', { class: 'wd-picker-check' }, hideCb, '隐藏已导入'),
        ),
        h('div', { class: 'wd-picker-row' },
          h('span', { class: 'wd-picker-label' }, '颜色'),
          swatches.length ? h('div', { class: 'wd-colorpicks' }, swatches) : h('span', { class: 'wd-faint' }, (st.candidates || []).length ? '当前筛选下没有可挑的颜色' : '没有可筛选的颜色'),
          st.colors.size ? h('button', { class: 'wd-linkbtn', onClick: () => { st.colors = new Set(); paintPicker() } }, '清除颜色筛选') : null,
        ),
        failed.length ? h('div', { class: 'wd-err-text' }, `${failed.length} 篇文献抓取失败：${failed.map(f => f.title).join('、')}`) : null,
      )
    }

    /* —— 主体：左候选列表 + 右预览 —— */

    function buildPickerBody(st) {
      const isFile = st.source === 'file'
      if (st.loading) return h('div', { class: 'wd-picker-empty' }, isFile ? '正在读取文件并切块…' : '正在从 Zotero 抓取批注…')
      if (st.error) return h('div', { class: 'wd-picker-empty' }, h('div', { class: 'wd-err-text' }, st.error), h('button', { class: 'wd-btn', style: { marginTop: '10px' }, onClick: () => fetchPickerCandidates() }, '重试'))
      const groups = pickerGroups(st)
      const visibleCount = groups.reduce((n, g) => n + g.items.length, 0)
      if (!visibleCount) {
        // 空态要按当前筛选（类型 / 关键词 / 颜色）算：否则「204 条都已导入」会在只筛出 18 条时误导人。
        const pool = st.candidates || []
        const matching = pool.filter(c => pickerMatchesText(st, c) && (!st.colors.size || st.colors.has(c.color || '')))
        const allImported = matching.length > 0 && matching.every(pickerImported)
        const msg = isFile
          ? !st.fileId
            ? '项目资料里还没有能切块的文件。\n先到「资料库 · 文件」上传 Word（.docx）或 Markdown 文件，再回来挑选。'
            : !pool.length
              ? '这份文件没有切出可挑选的段落（标题之外的正文可能是表格、代码块，或文件还没读出文本）。'
              : !matching.length
                ? '没有符合当前筛选条件的段落。'
                : allImported
                  ? `这 ${matching.length} 段都已经导入为笔记了。\n取消勾选「隐藏已导入」可以查看它们；或去资料库整理现有笔记。`
                  : '没有符合当前筛选条件的段落。'
          : !pool.length
            ? (st.scope ? '这篇文献在 Zotero 里没有可导入的批注或笔记。' : '项目的文献在 Zotero 里没有可导入的批注或笔记。')
            : !matching.length
              ? '没有符合当前筛选条件的批注。'
              : allImported
                ? `这 ${matching.length} 条批注都已经在项目里了。\n取消勾选「隐藏已导入」可以查看它们；或回资料库按颜色 / 主题整理现有笔记。`
                : '没有符合当前筛选条件的批注。'
        return h('div', { class: 'wd-picker-empty' },
          msg,
          allImported && st.hideImported
            ? h('div', null, h('button', { class: 'wd-btn wd-btn-sm', style: { marginTop: '10px' }, title: '回资料库按颜色分组查看现有笔记', onClick: goOrganizeFromPicker }, ic('book', 12), '去资料库按颜色整理'))
            : null,
        )
      }
      const list = h('div', { class: 'wd-picker-list wd-scroll', tabindex: '0' })
      list.addEventListener('keydown', e => pickerOnKey(e, st))
      for (const g of groups) {
        const ids = g.items.filter(c => !pickerImported(c)).map(c => c.key)
        const selectedN = ids.filter(k => st.sel.has(k)).length
        const cb = ids.length
          ? h('input', { type: 'checkbox', checked: selectedN === ids.length, title: '全选本组（已导入的不算）' })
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
            colorSwatch(g.color, 10),
            h('span', { class: 'wd-picker-groupname' }, colorLabel(g.color)),
            h('span', { class: 'wd-mat-count' }, String(g.items.length)),
            selectedN ? h('span', { class: 'wd-faint' }, `已选 ${selectedN}`) : null,
          ),
          g.items.map(c => pickerRow(st, c)),
        ))
      }
      return h('div', { class: 'wd-picker-body' }, list, buildPickerPreview(st))
    }

    function pickerSignalBadge(signal) {
      if (signal === 'highlight') return h('span', { class: 'wd-badge wd-badge-accent' }, '重点')
      if (signal === 'bold') return h('span', { class: 'wd-badge' }, '加粗')
      if (signal === 'quote') return h('span', { class: 'wd-badge' }, '引用')
      return null
    }

    function pickerRow(st, c) {
      const isFile = st.source === 'file'
      const selected = st.sel.has(c.key)
      const imported = pickerImported(c)
      const cb = h('input', { type: 'checkbox', checked: selected || imported, disabled: imported, title: imported ? '已经在项目里了' : '选择这条' })
      cb.addEventListener('click', e => e.stopPropagation())
      cb.addEventListener('change', () => { pickerToggle(st, c.key); paintPicker() })
      const where = isFile ? (c.heading || `第 ${c.blockIndex || '?'} 段`) : (c.itemTitle || c.itemKey)
      return h('div', {
        class: 'wd-pk-row' + (selected ? ' selected' : '') + (st.focusKey === c.key ? ' focus' : '') + (imported ? ' imported' : ''),
        dataset: { key: c.key },
        onClick: () => { st.focusKey = c.key; paintPicker() },
      },
        cb,
        h('div', { class: 'wd-pk-main' },
          h('div', { class: 'x' }, notePlainText(c.content).slice(0, 180) || '（没有文字）'),
          h('div', { class: 's' },
            colorSwatch(c.color, 9),
            h('span', { class: 'wd-pk-item', title: isFile ? `${c.fileName || ''}${c.heading ? ' · ' + c.heading : ''}` : c.itemTitle }, where),
            isFile
              ? [pickerSignalBadge(c.signal)]
              : [
                  c.page ? h('span', null, `p.${c.page}`) : null,
                  c.annotationType === 'note' ? h('span', { class: 'wd-badge' }, 'Zotero 笔记') : null,
                ],
            imported ? h('span', { class: 'wd-badge wd-badge-ok' }, '已导入') : null,
            c.truncated ? h('span', { class: 'wd-badge wd-badge-err', title: '导入时只拿到一小段内容' }, '内容异常') : null,
          ),
        ),
      )
    }

    function buildPickerPreview(st) {
      const isFile = st.source === 'file'
      const c = st.candidates.find(x => x.key === st.focusKey)
      if (!c || (st.hideImported && pickerImported(c))) {
        return h('div', { class: 'wd-picker-preview wd-scroll' },
          h('div', { class: 'wd-picker-empty' }, `点左侧任意一条查看全文。\n勾选后点右下角「采纳所选」把它们导入项目。`),
        )
      }
      const selected = st.sel.has(c.key)
      const imported = pickerImported(c)
      const meta = isFile
        ? [
            h('span', null, `文件：${c.fileName || ''}`),
            h('span', null, `小节：${c.heading || '—'}`),
            h('span', null, `类型：${c.signal === 'highlight' ? '带重点标记' : c.signal === 'bold' ? '整段加粗' : c.signal === 'quote' ? '引用' : '普通段落'}`),
            c.color ? h('span', null, `颜色：${colorLabel(c.color)}`) : null,
          ]
        : [
            h('span', null, `文献：${c.itemTitle || c.itemKey}`),
            h('span', null, `页码：${c.page ?? '—'}`),
            h('span', null, `颜色：${colorLabel(c.color)}`),
            h('span', null, `类型：${c.annotationType === 'note' ? 'Zotero 笔记' : '高亮批注'}`),
          ]
      return h('div', { class: 'wd-picker-preview' },
        h('div', { class: 'wd-pk-pv-head' },
          colorSwatch(c.color, 12),
          h('div', { class: 'wd-pk-pv-title' }, c.title || (isFile ? '段落' : '批注')),
        ),
        h('div', { class: 'wd-pk-pv-meta' }, meta),
        h('div', { class: 'wd-pk-pv-body wd-scroll' }, buildNoteRendered(c.content || '')),
        h('div', { class: 'wd-pk-pv-foot' },
          isFile
            ? h('span', { class: 'wd-pk-pv-actions' },
                h('button', { class: 'wd-btn wd-btn-sm', title: '在原文里定位这一段（黄色标记）', onClick: () => openSourceLocateModal({ source: { kind: 'file-block', fileId: c.fileId, blockId: c.blockId, heading: c.heading }, content: c.content }) }, ic('search', 12), '定位原文'),
                h('button', { class: 'wd-btn wd-btn-sm', title: '用系统默认程序打开这份文件', onClick: () => openExternal('file', c.fileId) }, ic('external', 12), '打开原文件'))
            : h('button', { class: 'wd-btn wd-btn-sm', title: '在 Zotero 中打开这篇文献（批注级跳转待后续支持）', onClick: () => openExternal('ref', c.itemKey) }, ic('external', 12), '在 Zotero 中打开'),
          h('span', { class: 'grow' }),
          imported
            ? h('span', { class: 'wd-badge wd-badge-ok' }, '已在项目里')
            : h('button', {
                class: 'wd-btn wd-btn-sm' + (selected ? '' : ' wd-btn-primary'),
                onClick: () => { pickerToggle(st, c.key); paintPicker() },
              }, selected ? '取消选择' : '加入选择'),
        ),
      )
    }

    /* —— 底部：已选 + 主题 + 动作 —— */

    function buildPickerFoot(st) {
      const isFile = st.source === 'file'
      const n = st.sel.size
      const pool = st.candidates || []
      const allImported = !pool.length || pool.every(pickerImported)
      const chips = projectTopics().map(t => {
        const on = st.topics.has(t.id)
        return h('button', {
          class: 'wd-chip' + (on ? ' on' : ''),
          title: on ? '采纳时打上这个主题（再点一次取消）' : '采纳时打上这个主题',
          onClick: () => { if (on) st.topics.delete(t.id); else st.topics.add(t.id); paintPicker() },
        }, t.name)
      })
      const newInput = h('input', { class: 'wd-input wd-input-sm', placeholder: '新建主题…', style: { width: '110px' } })
      const addTopic = async () => {
        const name = newInput.value.trim()
        if (!name) return
        try {
          const t = await createTopic(name)
          if (t) st.topics.add(t.id)
          newInput.value = ''
        } catch (e) {
          toast('新建主题失败：' + (e && e.message ? e.message : String(e)), 'err')
        }
        paintPicker()
      }
      newInput.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); addTopic() }
      })
      return [
        h('div', { class: 'wd-picker-footsel' },
          h('span', { class: 'wd-picker-selcount' }, n ? `已选 ${n} 条` : '还没选'),
          n ? h('button', { class: 'wd-linkbtn', onClick: () => { st.sel = new Set(); paintPicker() } }, '清空选择') : null,
        ),
        h('div', { class: 'wd-picker-foottopics' },
          h('span', { class: 'wd-picker-label' }, '采纳时打主题'),
          chips.length ? h('div', { class: 'wd-chips' }, chips) : h('span', { class: 'wd-faint' }, '还没有主题'),
          newInput,
          h('button', { class: 'wd-btn wd-btn-sm', onClick: addTopic }, ic('plus', 12), '新建'),
          h('button', { class: 'wd-linkbtn', title: '新建 / 改名 / 删除主题', onClick: () => openTopicManager({ onClose: paintPicker, keepList: true }) }, '管理…'),
        ),
        h('span', { class: 'grow' }),
        isFile ? null : h('button', {
          class: 'wd-btn wd-btn-sm',
          title: allImported ? '没有可全部导入的批注：候选都已经在项目里了（或这篇文献在 Zotero 里没有批注）' : '把所选文献的批注全部导入（不做挑选）',
          disabled: st.loading || st.adopting || allImported,
          onClick: async () => {
            const ok = await confirmDialog({
              title: '全部导入？',
              message: '这会把所选文献的批注全部导入项目，不做挑选。\n读得细的专著往往有上百条批注，建议用上面的勾选只导入有用的。',
              confirmText: '仍然全部导入',
              cancelText: '返回挑选',
            })
            if (!ok) return
            closeModal()
            importZoteroNotes()
          },
        }, '全部导入…'),
        h('button', { class: 'wd-btn', onClick: () => closeModal() }, '关闭'),
        h('button', {
          class: 'wd-btn wd-btn-primary',
          disabled: !n || st.adopting || st.loading,
          title: n ? `把这 ${n} 条导入项目${st.topics.size ? '并打上所选主题' : ''}` : '先在左侧勾选要导入的条目',
          onClick: () => adoptPicked(),
        }, st.adopting ? '正在采纳…' : n ? `采纳所选（${n}）` : '采纳所选'),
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
      if (pickerPaint) pickerPaint()
    }