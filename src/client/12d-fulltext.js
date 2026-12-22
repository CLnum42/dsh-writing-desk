/* ───────────────────────── P0 文献全文派生层：文献详情附件区 + 只读阅读层（见 docs/文献全文与资料池方案.md §4 / §6） ───────────────────────── */

    const FULLTEXT_STATUS_TTL = 12000
    const fulltextStatusCache = new Map()      // `${pid}:${refKey}` -> { at, rows, ocr }
    const fulltextStatusInflight = new Map()   // `${pid}:${refKey}` -> Promise
    const fulltextDocCache = new Map()         // `${pid}:${attachmentKey}` -> doc
    const fulltextExtractInflight = new Set()  // attachmentKey
    const fulltextJobPollers = new Map()       // `${pid}:${attachmentKey}` -> { jobId, timer, runTick, lastJob }
    const fulltextOcrSnapshot = { info: null } // 最近一次 status 响应里的 ocr 安全视图（engine / hasKey / confirmMode）

    const FULLTEXT_STATUS_META = {
      converted: { label: '已转全文', tone: 'ok' },
      extractable: { label: '待准备', tone: 'mute' },
      needsOcr: { label: '需识别（扫描版）', tone: 'warn' },
      stale: { label: '源文件有变化', tone: 'warn' },
      running: { label: '识别中…', tone: 'mute' },
      missing: { label: '找不到附件', tone: 'mute' },
      unsupported: { label: '暂不支持', tone: 'mute' },
      failed: { label: '提取失败', tone: 'err' },
      unknown: { label: '待检查', tone: 'mute' },
    }
    const FULLTEXT_EXTRACTOR_LABELS = {
      pdftotext: '文字层提取',
      'poppler-structure': '文字层结构化提取',
      'epub-pandoc': 'EPUB 转写',
      pandoc: '文档转写',
      'plain-text': '纯文本',
      markitdown: 'MarkItDown 转换',
      'deepseek-ocr': 'OCR 识别',
      'local-ocr': '本机 OCR',
      mineru: 'MinerU 识别',
      docling: 'Docling 转换',
    }

    /** 清空节点子元素（兼容仅实现 textContent 的最小假 DOM；真实 DOM 同样会移除全部子节点）。 */
    function fulltextBase64Utf8(str) {
      const text = String(str == null ? '' : str)
      try { return btoa(unescape(encodeURIComponent(text))) } catch { /* fallthrough */ }
      try { if (typeof Buffer !== 'undefined') return Buffer.from(text, 'utf8').toString('base64') } catch { /* ignore */ }
      return ''
    }

    /** 导出 Markdown 的文件名基名：取标题 / 原文件名，去掉原扩展名与非法字符（避免出现「…docx.md」双后缀）。 */
    function fulltextExportBaseName(raw, max = 60) {
      let s = String(raw == null ? '' : raw).replace(/[\\/:*?"<>|]/g, '_').trim()
      s = s.replace(/\.(?:md|markdown|txt|docx?|pdf|epub|html?|xhtml|rtf|odt)$/i, '').trim()
      s = s.replace(/[. ]+$/, '')
      return s.slice(0, max) || '文献全文'
    }

    function fulltextClearEl(el) {
      if (!el) return
      try { el.textContent = '' } catch { /* ignore */ }
    }

    function fulltextProjectId() {
      return (S.data.project && S.data.project.id) || ''
    }

    function fulltextFmtChars(n) {
      const v = Number(n) || 0
      if (v <= 0) return '0 字'
      if (v < 10000) return `${v} 字`
      return `${(v / 10000).toFixed(1)} 万字`
    }

    const fulltextSummaryState = { pid: '', items: new Map(), byRef: new Map(), summary: null, at: 0 }
    const fulltextPrepState = { pid: '', running: false, timer: 0, lastAt: 0 }

    /** 「自动准备文献全文」偏好（默认开；关掉后仍可手动点「提取全文」）。 */
    function fulltextAutoPrepareEnabled() {
      try { return typeof appPref === 'function' ? appPref('autoPrepareFulltext', true) !== false : true } catch { return true }
    }

    /** 某篇文献所有附件的状态行：优先用详情拉到的状态缓存，其次用项目概览。 */
    function fulltextSummaryRowsOfRef(refKey) {
      const pid = fulltextProjectId()
      const hit = fulltextStatusCache.get(`${pid}:${refKey}`)
      if (hit && Array.isArray(hit.rows) && hit.rows.length) return hit.rows
      if (fulltextSummaryState.pid === pid) {
        const rows = fulltextSummaryState.byRef.get(String(refKey || ''))
        if (rows && rows.length) return rows
      }
      return []
    }

    /** 文献列表行的小标：该文献是否已有缓存好的派生全文（读本地状态缓存，不发请求、不阻塞列表）。 */
    function refHasConvertedFulltext(refKey) {
      return fulltextSummaryRowsOfRef(refKey).some(r => r && r.status === 'converted')
    }

    /** 文献列表行的小标（全文 / 待识别 / 识别中）：没有则返回 null。 */
    function refFulltextListBadge(refKey) {
      const rows = fulltextSummaryRowsOfRef(refKey)
      if (!rows.length) return null
      if (rows.some(r => r && r.status === 'converted')) {
        return { label: '全文', tone: 'accent', title: '已有可读的派生全文：点开后点「读全文」，AI 也能检索到它' }
      }
      if (rows.some(r => r && r.status === 'running')) return { label: '识别中', tone: 'mute', title: '正在准备这篇文献的派生全文' }
      if (rows.some(r => r && r.status === 'needsOcr')) return { label: '待识别', tone: 'warn', title: '扫描版 PDF：点开这篇文献，在「附件全文」里点「识别此篇…」' }
      return null
    }

    function fulltextApplySummary(pid, data) {
      const items = Array.isArray(data && data.items) ? data.items : []
      const byKey = new Map()
      const byRef = new Map()
      for (const it of items) {
        if (!it || !it.attachmentKey) continue
        byKey.set(String(it.attachmentKey), it)
        const rk = String(it.refKey || '')
        if (!rk) continue
        if (!byRef.has(rk)) byRef.set(rk, [])
        byRef.get(rk).push(it)
      }
      fulltextSummaryState.pid = pid
      fulltextSummaryState.items = byKey
      fulltextSummaryState.byRef = byRef
      // P3：附上项目资料（资料页签）的全文概况，自动准备与状态行共用
      const filesSummary = data && data.filesSummary && typeof data.filesSummary === 'object' ? data.filesSummary : null
      fulltextSummaryState.summary = data && data.summary ? { ...data.summary, files: filesSummary } : null
      fulltextSummaryState.at = Date.now()
      if (data && data.ocr && typeof data.ocr === 'object') fulltextOcrSnapshot.info = data.ocr
    }

    async function fulltextFetchSummary() {
      const pid = fulltextProjectId()
      if (!pid) return null
      try {
        const data = await api(`/projects/${pid}/fulltext/status?summary=1`)
        if (pid !== fulltextProjectId()) return null
        fulltextApplySummary(pid, data)
        if (typeof libListRefresh === 'function') { try { libListRefresh() } catch { /* ignore */ } }
        return data
      } catch { return null }
    }

    function fulltextInvalidateProjectCaches(pid) {
      const p = String(pid || fulltextProjectId())
      for (const k of Array.from(fulltextStatusCache.keys())) if (!p || k.startsWith(p + ':')) fulltextStatusCache.delete(k)
      for (const k of Array.from(fulltextDocCache.keys())) if (!p || k.startsWith(p + ':')) fulltextDocCache.delete(k)
      for (const k of Array.from(fulltextFileStatusCache.keys())) if (!p || k.startsWith(p + ':')) fulltextFileStatusCache.delete(k)
      if (fulltextSummaryState.pid !== p) {
        fulltextSummaryState.pid = p
        fulltextSummaryState.items = new Map()
        fulltextSummaryState.byRef = new Map()
        fulltextSummaryState.summary = null
      }
    }

    /** 后台准备 / OCR 完成后刷新界面：列表轻标 + 已打开的文献详情附件区（不整页重绘、不打断阅读）。 */
    function fulltextRefreshAfterPrepare(pid) {
      if (pid && fulltextProjectId() !== pid) return
      try { if (typeof libListRefresh === 'function') libListRefresh() } catch { /* ignore */ }
      try {
        if (typeof document === 'undefined' || !document.querySelector) return
        const detail = S.ui && S.ui.libDetail
        if (!detail) return
        if (detail.kind === 'file') {
          const fid = String(detail.id || '')
          const panel = document.querySelector(`.wd-ft-panel-file[data-ft-file-panel="${fid}"]`)
          const file = (S.data.files || []).find(f => f && f.id === fid)
          if (file && panel && typeof loadFileFulltextPanel === 'function') loadFileFulltextPanel(file, panel, { force: true })
          return
        }
        if (detail.kind !== 'ref') return
        const refKey = String(detail.id || '')
        const panel = document.querySelector(`.wd-ft-panel[data-ft-panel="${refKey}"]`)
        const ref = (S.data.refs || []).find(r => r && r.key === refKey)
        if (ref && panel && typeof loadRefFulltextPanel === 'function') loadRefFulltextPanel(ref, panel, { force: true })
      } catch { /* ignore */ }
    }

    /** 手动提取 / OCR 完成后静默刷新项目概览，让列表小标同步。 */
    async function fulltextRefreshSummaryQuiet() {
      return fulltextFetchSummary()
    }

    async function fulltextAutoPrepareRun(pid) {
      if (fulltextPrepState.running || fulltextPrepState.pid !== pid) return
      fulltextPrepState.running = true
      try {
        const first = await fulltextFetchSummary()
        if (!fulltextAutoPrepareEnabled()) return
        let todo = first && first.summary ? (Number(first.summary.todo) || 0) + (Number(first.summary.files && first.summary.files.todo) || 0) : 0
        let anyChanged = false
        let guard = 0
        while (todo > 0 && guard < 60 && fulltextProjectId() === pid) {
          let res = null
          try { res = await api(`/projects/${pid}/fulltext/prepare`, { method: 'POST', body: { limit: 3 } }) } catch { break }
          if (!res || res.disabled) break
          if (fulltextProjectId() !== pid) break
          guard += 1
          if ((Number(res.prepared) || 0) > 0) anyChanged = true
          todo = Number(res.remaining) || 0
          const made = (Number(res.prepared) || 0) + (Number(res.failed) || 0) + (Number(res.needsOcr) || 0)
          if (made === 0) break
        }
        if (anyChanged) fulltextInvalidateProjectCaches(pid)
        await fulltextFetchSummary()
        if (anyChanged) fulltextRefreshAfterPrepare(pid)
      } finally {
        fulltextPrepState.running = false
      }
    }

    /** 项目打开 / 同步完成 / 切到文献页签时调用：先取概览，再在后台分批补齐文字层与 EPUB（不 OCR、不联网）。 */
    function fulltextSchedulePrepare({ delayMs = 900, force = false } = {}) {
      const pid = fulltextProjectId()
      if (!pid) return
      if (fulltextPrepState.pid !== pid) {
        fulltextPrepState.pid = pid
        fulltextPrepState.lastAt = 0
        if (fulltextPrepState.timer) { try { clearTimeout(fulltextPrepState.timer) } catch { /* ignore */ } fulltextPrepState.timer = 0 }
      }
      if (!force && Date.now() - fulltextPrepState.lastAt < 20000) return
      fulltextPrepState.lastAt = Date.now()
      if (fulltextPrepState.timer) { try { clearTimeout(fulltextPrepState.timer) } catch { /* ignore */ } }
      fulltextPrepState.timer = setTimeout(() => {
        fulltextPrepState.timer = 0
        if (fulltextProjectId() === pid) fulltextAutoPrepareRun(pid)
      }, Math.max(0, Number(delayMs) || 0))
    }

    function fulltextStatusMeta(status) {
      return FULLTEXT_STATUS_META[status] || { label: String(status || '未知'), tone: 'mute' }
    }

    /** 一行状态说明：附件类型 + 页 / 字数 / 提取方式，或该状态的提示文案。 */
    function fulltextRowDetail(row) {
      const r = row || {}
      const kindLabel = r.kind === 'pdf' ? 'PDF' : r.kind === 'epub' ? 'EPUB' : '附件'
      const unit = r.unit === 'section' ? '节' : '页'
      const bits = [kindLabel]
      if (r.status === 'converted') {
        if (r.pages) bits.push(`${r.pages} ${unit}`)
        if (r.chars) bits.push(fulltextFmtChars(r.chars))
        if (r.extractor) bits.push(FULLTEXT_EXTRACTOR_LABELS[r.extractor] || r.extractor)
        if (r.sourceMissing) bits.push('源文件已不在本机，读的是缓存')
      } else if (r.status === 'extractable') {
        if (r.kind === 'pdf' && r.pageCount) bits.push(`${r.pageCount} 页`, '有文字层')
        else bits.push('可直接转 Markdown')
      } else if (r.status === 'needsOcr') {
        if (r.pageCount) bits.push(`${r.pageCount} 页`)
        bits.push(r.message || '文字层不足，疑似扫描版')
        if (r.ocrJob && r.ocrJob.message) bits.push(r.ocrJob.message)
        else if (r.ocrPartial && r.ocrPartial.pagesDone) bits.push(`已识别 ${r.ocrPartial.pagesDone} 页，可继续`)
      } else if (r.status === 'running' && r.jobId) {
        const p = r.progress || {}
        bits.push('OCR 识别', p.pagesTotal ? `${p.pagesDone || 0}/${p.pagesTotal} 页` : '进行中')
      } else if (r.message) {
        bits.push(String(r.message))
      }
      return bits.join(' · ')
    }

    function fulltextDocMetaText(meta, unit, blocks) {
      const m = meta || {}
      const u = unit === 'section' ? '节' : '页'
      const bits = []
      if (m.pages) bits.push(`${m.pages} ${u}`)
      if (m.chars) bits.push(fulltextFmtChars(m.chars))
      if (m.extractor) bits.push(FULLTEXT_EXTRACTOR_LABELS[m.extractor] || m.extractor)
      if (m.cost && m.cost.billedPages) bits.push(`计费 ${m.cost.billedPages} 页 · ≈ ¥${fulltextFmtYuan(m.cost.estYuan)}`)
      if (!bits.length && Array.isArray(blocks)) bits.push(`${blocks.length} 段`)
      return bits.join(' · ')
    }

    function fulltextFmtYuan(y) {
      const v = Number(y) || 0
      if (v <= 0) return '0'
      return String(Math.round(v * 10000) / 10000)
    }

    /** [1,2,3,7] → '1–3、7' */
    function fulltextRangeText(list) {
      const nums = (Array.isArray(list) ? list : []).map(Number).filter(n => Number.isFinite(n) && n > 0).sort((a, b) => a - b)
      const parts = []
      let i = 0
      while (i < nums.length) {
        let j = i
        while (j + 1 < nums.length && nums[j + 1] === nums[j] + 1) j++
        parts.push(i === j ? String(nums[i]) : `${nums[i]}–${nums[j]}`)
        i = j + 1
      }
      return parts.join('、')
    }

    function fulltextInvalidateAttachment(attachmentKey) {
      const pid = fulltextProjectId()
      const key = String(attachmentKey || '')
      for (const k of Array.from(fulltextDocCache.keys())) {
        if (!key || k.endsWith(':' + key)) fulltextDocCache.delete(k)
      }
      for (const k of Array.from(fulltextStatusCache.keys())) {
        if (!pid || k.startsWith(pid + ':')) fulltextStatusCache.delete(k)
      }
      for (const k of Array.from(fulltextFileStatusCache.keys())) {
        if (!pid || k.startsWith(pid + ':')) fulltextFileStatusCache.delete(k)
      }
    }

    /** 取某篇文献附件的全文状态（带 TTL 缓存 + 同键请求合并）。只探测这一篇的附件，不整库探测。 */
    async function fulltextFetchStatus(refKey, { force = false } = {}) {
      const pid = fulltextProjectId()
      if (!pid || !refKey) return { attachments: [], ocr: null, error: '' }
      const key = pid + ':' + refKey
      if (!force) {
        const hit = fulltextStatusCache.get(key)
        if (hit && Date.now() - hit.at < FULLTEXT_STATUS_TTL) return { attachments: hit.rows, ocr: fulltextOcrSnapshot.info || hit.ocr || null, error: '' }
        const pend = fulltextStatusInflight.get(key)
        if (pend) return pend
      }
      const req = (async () => {
        try {
          const data = await api(`/projects/${pid}/fulltext/status?refKey=${encodeURIComponent(refKey)}`)
          const rows = Array.isArray(data && data.attachments) ? data.attachments : []
          const ocr = data && data.ocr && typeof data.ocr === 'object' ? data.ocr : null
          if (ocr) fulltextOcrSnapshot.info = ocr
          fulltextStatusCache.set(key, { at: Date.now(), rows, ocr })
          return { attachments: rows, ocr, error: '' }
        } catch (e) {
          return { attachments: [], ocr: null, error: (e && e.message) || '读取全文状态失败' }
        } finally {
          fulltextStatusInflight.delete(key)
        }
      })()
      fulltextStatusInflight.set(key, req)
      return req
    }

    async function fulltextFetchDoc(attachmentKey, { force = false } = {}) {
      const pid = fulltextProjectId()
      if (!pid || !attachmentKey) return null
      const key = pid + ':' + attachmentKey
      if (!force && fulltextDocCache.has(key)) return fulltextDocCache.get(key)
      // P3：项目资料全文用 docId=file-<fid>，Zotero 附件保持 attachmentKey（兼容旧接口与测试）
      const qs = String(attachmentKey).startsWith('file-')
        ? `docId=${encodeURIComponent(attachmentKey)}`
        : `attachmentKey=${encodeURIComponent(attachmentKey)}`
      const doc = await api(`/projects/${pid}/fulltext/doc?${qs}`)
      if (doc && doc.meta) fulltextDocCache.set(key, doc)
      return doc
    }

    /* ── 文献详情：附件全文状态区 ─────────────────────────────── */

    /** 文献详情正文里的「附件全文」区块（异步填充状态；不改动详情其它字段）。 */
    function refFulltextPanel(ref) {
      const panel = h('div', { class: 'wd-ft-panel', dataset: { ftPanel: String((ref && ref.key) || '') } },
        h('div', { class: 'wd-ft-panel-head' },
          h('div', { class: 'wd-ft-panel-title' }, '附件全文'),
          h('div', { class: 'wd-ft-panel-hint' }, '转成 Markdown 缓存后可在写作台内阅读、并参与 AI 素材检索；原文件仍在 Zotero。'),
        ),
        h('div', { class: 'wd-ft-att-list', dataset: { ftList: String((ref && ref.key) || '') } },
          h('div', { class: 'wd-ft-empty' }, '正在检查附件全文状态…'),
        ),
        h('div', { class: 'wd-ft-pcard', dataset: { ftPcard: String((ref && ref.key) || '') } }),
      )
      if (ref && ref.key) loadRefFulltextPanel(ref, panel, { force: false })
      return panel
    }

    async function loadRefFulltextPanel(ref, panel, { force = false } = {}) {
      if (!ref || !panel) return
      const listEl = typeof panel.querySelector === 'function' ? panel.querySelector('.wd-ft-att-list') : null
      if (!listEl) return
      const { attachments, ocr, error } = await fulltextFetchStatus(ref.key, { force })
      if (panel.isConnected === false) return
      fulltextClearEl(listEl)
      if (error) {
        listEl.appendChild(h('div', { class: 'wd-ft-empty' }, '读取全文状态失败：' + error))
        return
      }
      if (!attachments.length) {
        const hasAtt = (Array.isArray(ref.attachments) && ref.attachments.length > 0) || (Array.isArray(ref.attachmentKeys) && ref.attachmentKeys.length > 0)
        listEl.appendChild(h('div', { class: 'wd-ft-empty' }, hasAtt
          ? '这篇文献的附件已不在项目中，或没有可读附件。'
          : '这篇文献没有附件（无 PDF / EPUB），只有题录与摘要。'))
        return
      }
      for (const row of attachments) listEl.appendChild(fulltextAttRow(ref, row, panel, ocr || fulltextOcrSnapshot.info))
      const pcardEl = typeof panel.querySelector === 'function' ? panel.querySelector('[data-ft-pcard]') : null
      if (pcardEl) loadRefPaperCard(ref, pcardEl, attachments)
    }

    /* ── 按篇结构化摘要卡 paper_card（P2） ─────────────────────── */

    const fulltextCardsCache = new Map()   // `${pid}:${refKey}` -> cards
    const fulltextCardInflight = new Set() // refKey

    async function fulltextFetchPaperCards(refKey, { force = false } = {}) {
      const pid = fulltextProjectId()
      const k = pid + ':' + refKey
      if (!force && fulltextCardsCache.has(k)) return fulltextCardsCache.get(k)
      try {
        const data = await api(`/projects/${pid}/fulltext/paper-cards?refKey=${encodeURIComponent(refKey)}`)
        const cards = Array.isArray(data && data.cards) ? data.cards : []
        fulltextCardsCache.set(k, cards)
        return cards
      } catch { return fulltextCardsCache.get(k) || [] }
    }

    /** 这篇文献最适合生成摘要卡的附件：优先已转全文的 PDF，其次任意已转全文的附件。 */
    function fulltextPickConvertedAttachment(attachments) {
      const rows = (Array.isArray(attachments) ? attachments : []).filter(r => r && r.status === 'converted' && r.attachmentKey)
      return rows.find(r => r.kind === 'pdf') || rows[0] || null
    }

    function fulltextPaperCardRows(payload) {
      const p = payload || {}
      const rows = []
      const addText = (label, v) => { if (String(v || '').trim()) rows.push(h('div', { class: 'wd-ft-pc-row' }, h('div', { class: 'wd-ft-pc-label' }, label), h('div', { class: 'wd-ft-pc-val' }, String(v).trim()))) }
      addText('研究问题', p.question)
      addText('语料 / 数据', p.corpus)
      addText('方法', p.method)
      if (Array.isArray(p.findings) && p.findings.length) {
        rows.push(h('div', { class: 'wd-ft-pc-row', dataset: { ftPcFindings: '1' } },
          h('div', { class: 'wd-ft-pc-label' }, '主要发现'),
          h('ul', { class: 'wd-ft-pc-list' }, ...p.findings.map(f => h('li', null, String(f)))),
        ))
      }
      addText('局限', p.limitations)
      if (Array.isArray(p.quotable) && p.quotable.length) {
        rows.push(h('div', { class: 'wd-ft-pc-row', dataset: { ftPcQuotable: '1' } },
          h('div', { class: 'wd-ft-pc-label' }, '可引用句'),
          h('ul', { class: 'wd-ft-pc-list' }, ...p.quotable.map(q => h('li', null, String(q.text || '') + (q.page ? `（第 ${q.page} 页）` : '')))),
        ))
      }
      return rows
    }

    /** 文献详情「附件全文」下的摘要卡区块：已有卡则渲染（编辑 / 删除），没有则引导生成。 */
    async function loadRefPaperCard(ref, root, attachments) {
      const pid = fulltextProjectId()
      if (!root || !pid || !ref || !ref.key) return
      const cards = await fulltextFetchPaperCards(ref.key)
      if (root.isConnected === false) return
      const genAtt = fulltextPickConvertedAttachment(attachments)
      fulltextClearEl(root)
      root.appendChild(h('div', { class: 'wd-ft-pcard-head' },
        h('div', { class: 'wd-ft-panel-title' }, '文献摘要卡'),
        h('button', {
          class: 'wd-btn wd-btn-sm', type: 'button', dataset: { ftPcardGen: String(ref.key) },
          disabled: !genAtt || fulltextCardInflight.has(ref.key),
          title: genAtt ? '让 AI 读这篇文献的派生全文，生成结构化摘要卡草稿（研究问题 / 语料 / 方法 / 发现 / 局限 / 可引用句），你编辑确认后再保存' : '先在上方提取全文（或 OCR），再生成摘要卡',
          onClick: () => { if (genAtt) fulltextGeneratePaperCard(ref, genAtt.attachmentKey, root) },
        }, ic('sparkles', 12), cards.length ? '重新生成' : '生成摘要卡'),
      ))
      root.appendChild(h('div', { class: 'wd-ft-panel-hint' }, 'AI 读派生全文生成草稿 → 你编辑确认 → 存进 AI 工作区；写文献综述时可作多篇对比的素材。'))
      if (!cards.length) {
        root.appendChild(h('div', { class: 'wd-ft-empty', dataset: { ftPcardEmpty: '1' } },
          genAtt ? '还没有摘要卡。点「生成摘要卡」，AI 会调用一次模型，生成后可逐项修改再保存。' : '这篇文献还没有派生全文：先在上方点「提取全文」（或 OCR），再生成摘要卡。'))
        return
      }
      for (const card of cards) {
        const p = card.payload || {}
        root.appendChild(h('div', { class: 'wd-ft-pcard-card', dataset: { ftPcardCard: String(card.id || '') } },
          h('div', { class: 'wd-ft-pcard-cardhead' },
            h('span', { class: 'wd-ft-pcard-cardtitle' }, (p.refTitle || card.title || '摘要卡')),
            p.model ? h('span', { class: 'wd-ft-pcard-model', title: '生成时使用的模型' }, String(p.model)) : null,
            h('button', {
              class: 'wd-btn wd-btn-sm', type: 'button', dataset: { ftPcardEdit: String(card.id || '') }, title: '编辑这张摘要卡',
              onClick: () => fulltextOpenPaperCardEditor(ref, p.attachmentKey, p, { cardId: card.id, model: p.model || '', root }),
            }, '编辑'),
            h('button', {
              class: 'wd-btn wd-btn-sm', type: 'button', dataset: { ftPcardDel: String(card.id || '') }, title: '从 AI 工作区删除这张摘要卡',
              onClick: () => fulltextDeletePaperCard(ref, card.id, root),
            }, '删除'),
          ),
          ...fulltextPaperCardRows(p),
        ))
      }
    }

    /** 生成摘要卡草稿（只调一次模型、不落盘）→ 打开可编辑确认弹窗。 */
    async function fulltextGeneratePaperCard(ref, attachmentKey, root) {
      const pid = fulltextProjectId()
      if (!pid || !ref || !ref.key || fulltextCardInflight.has(ref.key)) return null
      fulltextCardInflight.add(ref.key)
      toast('正在生成摘要卡：AI 正在读这篇文献的派生全文…')
      if (root) loadRefPaperCard(ref, root, [{ status: 'converted', attachmentKey, kind: 'pdf' }])
      try {
        const res = await api(`/projects/${pid}/fulltext/paper-card/generate`, {
          method: 'POST',
          body: { attachmentKey, provider: S.ui.model && S.ui.model.provider, model: S.ui.model && S.ui.model.model },
        })
        const draft = res && res.draft
        if (!draft || !draft.payload) throw new Error('没有返回摘要卡草稿')
        fulltextCardInflight.delete(ref.key)
        if (root) loadRefPaperCard(ref, root, [{ status: 'converted', attachmentKey, kind: 'pdf' }])
        return fulltextOpenPaperCardEditor(ref, attachmentKey, draft.payload, { cardId: '', model: draft.model || '', root, sourceChars: draft.sourceChars, truncated: draft.truncated })
      } catch (e) {
        fulltextCardInflight.delete(ref.key)
        toast('生成摘要卡失败：' + ((e && e.message) || String(e)), 'err')
        if (root) loadRefPaperCard(ref, root, [{ status: 'converted', attachmentKey, kind: 'pdf' }])
        return null
      }
    }

    /** 把「每行一条」文本解析成数组（findings）；quotable 支持 `原句 | 页码`。 */
    function fulltextParseLines(text) {
      return String(text || '').split(/\r?\n/).map(s => s.replace(/^\s*[-*·]\s*/, '').trim()).filter(Boolean)
    }
    function fulltextParseQuotableLines(text) {
      const out = []
      for (const line of fulltextParseLines(text)) {
        const m = line.match(/^(.*?)\s*[|｜]\s*(\d+)\s*$/)
        if (m && m[1].trim()) out.push({ text: m[1].trim(), page: Number(m[2]) || null })
        else out.push({ text: line, page: null })
      }
      return out
    }

    /** 摘要卡编辑 / 确认弹窗：AI 草稿先给作者改，点「保存摘要卡」才写入 AI 工作区 artifact。 */
    function fulltextOpenPaperCardEditor(ref, attachmentKey, payload, opts = {}) {
      const pid = fulltextProjectId()
      const p = payload || {}
      const isEdit = Boolean(opts.cardId)
      const field = (label, key, value, { multiline = true, placeholder = '', dataset = {} } = {}) => h('label', { class: 'wd-ft-pc-field' },
        h('span', { class: 'wd-ft-pc-fieldlabel' }, label),
        h(multiline ? 'textarea' : 'input', {
          class: 'wd-input wd-textarea wd-ft-pc-input', rows: multiline ? 2 : null, value: String(value || ''), placeholder,
          dataset: Object.assign({ ftPcField: key }, dataset),
        }),
      )
      const qEl = field('研究问题', 'question', p.question)
      const cEl = field('语料 / 数据', 'corpus', p.corpus)
      const mEl = field('方法', 'method', p.method)
      const fEl = field('主要发现（每行一条）', 'findings', (Array.isArray(p.findings) ? p.findings : []).join('\n'), { placeholder: '每行写一条发现' })
      const lEl = field('局限', 'limitations', p.limitations)
      const qtEl = field('可引用句（每行一条，可写「原句 | 页码」）', 'quotable', (Array.isArray(p.quotable) ? p.quotable : []).map(q => String(q.text || '') + (q.page ? ` | ${q.page}` : '')).join('\n'), { placeholder: '原句 | 页码（页码可省略）' })
      const fElTa = fEl.querySelector('textarea'); fElTa.rows = 4
      lEl.querySelector('textarea').rows = 2
      const qElTa = qEl.querySelector('textarea'); qElTa.rows = 2
      const cElTa = cEl.querySelector('textarea'); cElTa.rows = 2
      const mElTa = mEl.querySelector('textarea'); mElTa.rows = 2
      const qtElTa = qtEl.querySelector('textarea'); qtElTa.rows = 4
      const lElTa = lEl.querySelector('textarea'); lElTa.rows = 2
      const noteBits = ['摘要是 AI 草稿，请对照原文核对后再保存；保存后写入 AI 工作区（成果类型：文献摘要卡）。']
      if (opts.truncated) noteBits.push(`原文较长，模型只读了开头、小标题与结尾（约 ${fulltextFmtChars(opts.sourceChars || 0)}）。`)
      const content = h('div', { class: 'wd-ft-pceditor', dataset: { ftPcEditor: '1' } },
        h('p', { class: 'wd-ft-panel-hint' }, noteBits.join(' ')),
        qEl, cEl, mEl, fEl, lEl, qtEl,
      )
      let busy = false
      const saveBtn = h('button', { class: 'wd-btn wd-btn-primary', type: 'button', dataset: { ftPcSave: '1' } }, '保存摘要卡')
      saveBtn.addEventListener('click', async () => {
        if (busy) return
        busy = true
        saveBtn.disabled = true
        try {
          const nextPayload = {
            question: String(qElTa.value || '').trim(),
            corpus: String(cElTa.value || '').trim(),
            method: String(mElTa.value || '').trim(),
            findings: fulltextParseLines(fElTa.value),
            limitations: String(lElTa.value || '').trim(),
            quotable: fulltextParseQuotableLines(qtElTa.value),
          }
          await api(`/projects/${pid}/fulltext/paper-cards`, {
            method: 'POST',
            body: {
              attachmentKey: String(attachmentKey || p.attachmentKey || ''),
              refKey: String(ref.key || p.refKey || ''),
              refTitle: String(ref.title || p.refTitle || ''),
              artifactId: opts.cardId || undefined,
              model: String(opts.model || p.model || ''),
              payload: nextPayload,
            },
          })
          fulltextCardsCache.delete(`${pid}:${ref.key}`)
          try { closeModal(true) } catch { /* ignore */ }
          toast(isEdit ? '已更新摘要卡' : '已保存摘要卡到 AI 工作区')
          if (opts.root) loadRefPaperCard(ref, opts.root, [{ status: 'converted', attachmentKey, kind: 'pdf' }])
        } catch (e) {
          busy = false
          saveBtn.disabled = false
          toast('保存摘要卡失败：' + ((e && e.message) || String(e)), 'err')
        }
      })
      showModal({
        title: isEdit ? '编辑摘要卡' : '确认摘要卡（可编辑）',
        width: 620,
        content,
        footer: [
          h('button', { class: 'wd-btn', type: 'button', dataset: { ftPcCancel: '1' }, onClick: () => { try { closeModal(true) } catch { /* ignore */ } } }, '取消'),
          saveBtn,
        ],
      })
      return saveBtn
    }

    async function fulltextDeletePaperCard(ref, cardId, root) {
      const pid = fulltextProjectId()
      if (!pid || !cardId) return false
      try {
        await api(`/projects/${pid}/assistant/artifacts/${encodeURIComponent(cardId)}`, { method: 'DELETE', body: {} })
        fulltextCardsCache.delete(`${pid}:${ref.key}`)
        toast('已删除摘要卡')
        if (root) loadRefPaperCard(ref, root, [{ status: 'converted', attachmentKey: '', kind: 'pdf' }])
        return true
      } catch (e) {
        toast('删除摘要卡失败：' + ((e && e.message) || String(e)), 'err')
        return false
      }
    }

    /** 设置面板读到 / 保存 OCR 设置后调用：更新快照并同步已缓存状态行里的 ocr，避免 TTL 内仍按旧引擎渲染。 */
    function fulltextNoteOcrSettings(info) {
      if (!info || typeof info !== 'object') return
      fulltextOcrSnapshot.info = Object.assign({}, info)
      for (const [k, v] of Array.from(fulltextStatusCache.entries())) {
        fulltextStatusCache.set(k, { at: v.at, rows: v.rows, ocr: fulltextOcrSnapshot.info })
      }
    }

    /** 是否可以直接发起 OCR：DeepSeek 需已配 Key；本机 OCR 需检测到 tesseract + pdftoppm；MinerU 需配置且可运行。 */
    function fulltextOcrReady(ocr) {
      const info = ocr || fulltextOcrSnapshot.info || {}
      if (info.engine === 'local-ocr') return !info.localOcr || info.localOcr.available !== false
      if (info.engine === 'mineru') return !!(info.mineru && info.mineru.available === true)
      return info.engine === 'deepseek' && info.hasKey === true
    }

    /** 当前 OCR 引擎对应的请求模式：本机 OCR → 'local-ocr'；MinerU → 'mineru'；否则 'deepseek-ocr'。 */
    function fulltextOcrMode() {
      const info = fulltextOcrSnapshot.info || {}
      if (info.engine === 'local-ocr') return 'local-ocr'
      if (info.engine === 'mineru') return 'mineru'
      return 'deepseek-ocr'
    }

    /** 当前 OCR 引擎是否为「本机免费」类（本机 OCR / MinerU）：不计费、不需确认门。 */
    function fulltextOcrEngineIsLocal() {
      const info = fulltextOcrSnapshot.info || {}
      return info.engine === 'local-ocr' || info.engine === 'mineru'
    }

    function fulltextOcrEngineIsMineru() {
      const info = fulltextOcrSnapshot.info || {}
      return info.engine === 'mineru'
    }

    /** OCR 入口按钮的悬停说明（按引擎区分）。 */
    function fulltextOcrTip(kind) {
      if (fulltextOcrEngineIsMineru()) {
        return kind === 'redo' ? '用 MinerU（外部 CLI）重新识别整篇 PDF（本机运行、免费）'
          : kind === 'needs' ? '用 MinerU（外部 CLI）识别这份 PDF（支持复杂版式，本机运行、免费）'
            : '用 MinerU（外部 CLI）识别这份 PDF（支持复杂版式，本机运行、免费）'
      }
      if (fulltextOcrEngineIsLocal()) {
        return kind === 'redo' ? '用本机 OCR（tesseract）重新识别整篇 PDF（离线、免费）'
          : kind === 'needs' ? '用本机 OCR（tesseract）识别这份 PDF（离线、免费，较慢且无版式）'
            : '用本机 OCR（tesseract）识别这份 PDF（离线、免费）'
      }
      return kind === 'redo' ? '用 DeepSeek OCR 重新识别整篇（会先确认页数与费用）'
        : kind === 'needs' ? '把扫描版 PDF 上传到 DeepSeek OCR 识别（会先确认页数与费用）'
          : '文字层质量不好？用 DeepSeek OCR 重新识别整篇（会先确认页数与费用）'
    }

    function fulltextOcrSetupTip() {
      if (fulltextOcrEngineIsMineru()) return '先在 设置 → 文献全文 检查 MinerU 可执行文件路径（mineru / magic-pdf）'
      if (fulltextOcrEngineIsLocal()) return '先在 设置 → 文献全文 启用本机 OCR（需 tesseract 与 pdftoppm）'
      return '先在 设置 → 文献全文 启用 OCR 引擎（DeepSeek 需 API Key；本机 OCR 需 tesseract）'
    }

    /** PDF 行的 OCR 入口按钮（已配好 DeepSeek 引擎与 Key 直接发起并先弹确认；否则引导去设置）。 */
    function fulltextOcrActionBtn(ref, key, panel, ocr, { label = 'OCR 识别', setupLabel = 'OCR 识别…', title = '' } = {}) {
      if (fulltextOcrReady(ocr)) {
        return h('button', {
          class: 'wd-btn wd-btn-sm', type: 'button', dataset: { ftOcr: key },
          title: title || fulltextOcrTip('extract'),
          onClick: () => { fulltextOcrStart(ref, key, panel) },
        }, ic('sparkles', 12), label)
      }
      return h('button', {
        class: 'wd-btn wd-btn-sm', type: 'button', dataset: { ftOcr: key, ftOcrSetup: '1' },
        title: fulltextOcrSetupTip(),
        onClick: () => {
          if (typeof openSettingsPanel === 'function') openSettingsPanel('fulltext')
          else toast('请到 设置 → 文献全文 配置 DeepSeek OCR', 'warn')
        },
      }, ic('sparkles', 12), setupLabel)
    }

    function fulltextAttRow(ref, row, panel, ocr) {
      const r = row || {}
      const key = String(r.attachmentKey || '')
      const preparingStatus = r.status === 'extractable' || r.status === 'pending' || r.status === 'unknown'
      const meta = r.status === 'running' && r.jobId ? { label: '识别中…', tone: 'mute' }
        : preparingStatus && fulltextAutoPrepareEnabled() ? { label: '等待准备', tone: 'mute' }
          : fulltextStatusMeta(r.status)
      const filename = r.filename || '附件'
      const detail = fulltextRowDetail(r)
      const busy = fulltextExtractInflight.has(key)
      const running = busy || r.status === 'running'
      const isPdf = String(r.kind || '') === 'pdf'
      const actionKids = []
      const zoteroBtn = () => h('button', {
        class: 'wd-btn wd-btn-sm', type: 'button', dataset: { ftZoteroRef: key },
        title: '在 Zotero 里打开原件（版式、图表、页码以它为准）',
        onClick: () => { if (typeof openExternal === 'function') openExternal('ref', ref.key) },
      }, ic('book', 12), '在 Zotero 打开')
      if (running) {
        if (r.status === 'running' && r.jobId) {
          const p = r.progress || {}
          const label = p.pagesTotal ? `识别中 ${p.pagesDone || 0}/${p.pagesTotal} 页` : '识别中…'
          actionKids.push(h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { ftExtract: key }, disabled: true, title: 'OCR 任务进行中' }, label))
          actionKids.push(h('button', {
            class: 'wd-btn wd-btn-sm', type: 'button', dataset: { ftCancel: key, ftJob: String(r.jobId || '') },
            title: '取消后已识别的页会保留，可稍后继续',
            onClick: () => { fulltextCancelOcr(ref, key, panel, r.jobId) },
          }, '取消'))
        } else {
          actionKids.push(h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { ftExtract: key }, disabled: true, title: '正在准备全文…' }, '准备中…'))
        }
      } else if (r.status === 'converted') {
        actionKids.push(h('button', {
          class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', dataset: { ftRead: key },
          title: '在写作台里只读打开派生全文（轻量 Markdown 底稿）',
          onClick: () => { openFulltextReader(key) },
        }, ic('book', 12), '读全文'))
        if (!r.sourceMissing) actionKids.push(zoteroBtn())
      } else if (r.status === 'needsOcr') {
        const job = r.ocrJob || null
        const resumable = Boolean(job && job.resumable && (job.state === 'failed' || job.state === 'interrupted' || job.state === 'cancelled'))
        if (resumable) {
          actionKids.push(h('button', {
            class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', dataset: { ftOcr: key, ftOcrResume: String(job.jobId || '') },
            title: '继续上次的识别：只补还没识别成功的部分',
            onClick: () => { fulltextOcrStart(ref, key, panel, { resumeJobId: job.jobId }) },
          }, '继续识别'))
        } else {
          actionKids.push(h('button', {
            class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', dataset: { ftOcr: key, ftOcrSheet: '1' },
            title: '选择本机或云端识别（只列这台电脑可用的方式）',
            onClick: () => { fulltextOpenEngineSheet(ref, key, panel, r, ocr) },
          }, ic('sparkles', 12), '识别此篇…'))
        }
        actionKids.push(zoteroBtn())
      } else if (r.status === 'extractable' || r.status === 'unknown' || r.status === 'pending') {
        if (fulltextAutoPrepareEnabled()) {
          actionKids.push(h('span', { class: 'wd-ft-att-note', dataset: { ftAutoNote: key } }, '后台会自动准备全文'))
          actionKids.push(h('button', {
            class: 'wd-btn wd-btn-sm', type: 'button', dataset: { ftExtract: key },
            title: '现在就在本机准备这篇的全文（几秒钟，不改原件、不上传）',
            onClick: () => { fulltextExtractForPanel(ref, key, panel) },
          }, '立即准备'))
        } else {
          actionKids.push(h('button', {
            class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', dataset: { ftExtract: key },
            title: '从本机附件提取全文（只写写作台缓存，不改原件、不上传）',
            onClick: () => { fulltextExtractForPanel(ref, key, panel) },
          }, '提取全文'))
        }
        if (isPdf && !fulltextAutoPrepareEnabled()) actionKids.push(zoteroBtn())
      } else if (r.status === 'stale') {
        actionKids.push(h('button', {
          class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', dataset: { ftExtract: key },
          title: '源文件有变化，重新准备派生全文',
          onClick: () => { fulltextExtractForPanel(ref, key, panel) },
        }, '重新准备'))
        if (!r.sourceMissing) actionKids.push(zoteroBtn())
      } else if (r.status === 'failed') {
        actionKids.push(h('button', {
          class: 'wd-btn wd-btn-sm', type: 'button', dataset: { ftExtract: key },
          title: '再试一次准备全文',
          onClick: () => { fulltextExtractForPanel(ref, key, panel) },
        }, '重试'))
        actionKids.push(zoteroBtn())
      } else if (r.status === 'missing') {
        if (isPdf || r.kind === 'epub') actionKids.push(zoteroBtn())
      }
      return h('div', { class: 'wd-ft-att', dataset: { ftAtt: key, ftStatus: String(r.status || '') } },
        h('div', { class: 'wd-ft-att-top' },
          h('div', { class: 'wd-ft-att-name', title: filename }, ic('file', 13), filename),
          h('span', { class: 'wd-ft-pill is-' + meta.tone }, meta.label),
        ),
        detail ? h('div', { class: 'wd-ft-att-meta' }, detail) : null,
        actionKids.length ? h('div', { class: 'wd-ft-att-actions', dataset: { ftActions: key } }, ...actionKids) : null,
      )
    }

    /* ── P3 资料页签：项目资料走同一全文层（docId = file-<fid>） ─────────────── */

    const fulltextFileStatusCache = new Map()   // `${pid}:${fid}` -> { at, row, ocr }

    function fulltextFileDocId(fileId) { return 'file-' + String(fileId || '') }

    async function fulltextFetchFileStatus(fileId, { force = false } = {}) {
      const pid = fulltextProjectId()
      if (!pid || !fileId) return { row: null, ocr: null, error: '' }
      const key = pid + ':' + String(fileId)
      if (!force) {
        const hit = fulltextFileStatusCache.get(key)
        if (hit && Date.now() - hit.at < FULLTEXT_STATUS_TTL) return { row: hit.row, ocr: fulltextOcrSnapshot.info || hit.ocr || null, error: '' }
      }
      try {
        const data = await api(`/projects/${pid}/fulltext/status?fileId=${encodeURIComponent(fileId)}`)
        const row = data && data.file ? data.file : null
        const ocr = data && data.ocr && typeof data.ocr === 'object' ? data.ocr : null
        if (ocr) fulltextOcrSnapshot.info = ocr
        fulltextFileStatusCache.set(key, { at: Date.now(), row, ocr })
        return { row, ocr, error: '' }
      } catch (e) {
        return { row: null, ocr: null, error: (e && e.message) || '读取全文状态失败' }
      }
    }

    /** 资料详情正文里的「全文（Markdown）」区块（P3）：和文献附件共用同一个阅读层与 AI 检索。 */
    function fileFulltextPanel(file) {
      const fid = String((file && file.id) || '')
      const panel = h('div', { class: 'wd-ft-panel wd-ft-panel-file', dataset: { ftFilePanel: fid } },
        h('div', { class: 'wd-ft-panel-head' },
          h('div', { class: 'wd-ft-panel-title' }, '全文（Markdown）'),
          h('div', { class: 'wd-ft-panel-hint' }, '转成更轻的 Markdown 后可在写作台内阅读、并参与 AI 素材检索；原文件仍在项目资料里。'),
        ),
        h('div', { class: 'wd-ft-att-list', dataset: { ftFileList: fid } }, h('div', { class: 'wd-ft-empty' }, '正在检查全文状态…')),
      )
      if (fid) loadFileFulltextPanel(file, panel, { force: false })
      return panel
    }

    function fileFulltextRow(file, r, panel) {
      const fid = String((file && file.id) || '')
      const docId = fulltextFileDocId(fid)
      const row = r || {}
      const preparingStatus = row.status === 'extractable' || row.status === 'pending' || row.status === 'unknown'
      const meta = row.status === 'running' ? { label: '准备中…', tone: 'mute' }
        : preparingStatus && fulltextAutoPrepareEnabled() ? { label: '等待准备', tone: 'mute' }
          : fulltextStatusMeta(row.status)
      const filename = row.filename || String((file && file.name) || '资料')
      const detail = fulltextRowDetail({ ...row, attachmentKey: docId, fileId: fid })
      const busy = fulltextExtractInflight.has(docId) || row.status === 'running'
      const actions = []
      const note = text => h('span', { class: 'wd-ft-att-note' }, text)
      const extractBtn = (label, title) => h('button', {
        class: 'wd-btn wd-btn-sm' + (fulltextAutoPrepareEnabled() ? '' : ' wd-btn-primary'), type: 'button', dataset: { ftFileExtract: fid },
        title, onClick: () => { fulltextExtractFileForPanel(file, panel) },
      }, label)
      if (busy) {
        actions.push(h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { ftFileExtract: fid }, disabled: true, title: '正在准备全文…' }, '准备中…'))
      } else if (row.status === 'converted') {
        actions.push(h('button', {
          class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', dataset: { ftFileRead: fid, ftRead: docId },
          title: '在写作台里只读打开派生全文（轻量 Markdown 底稿）',
          onClick: () => { openFulltextReader(docId) },
        }, ic('book', 12), '读全文'))
        actions.push(h('button', {
          class: 'wd-btn wd-btn-sm', type: 'button', dataset: { ftFileReconvert: fid },
          title: '重新提取（源文件有变化时用）', onClick: () => { fulltextExtractFileForPanel(file, panel) },
        }, '重新准备'))
      } else if (row.status === 'extractable' || row.status === 'pending' || row.status === 'unknown') {
        if (fulltextAutoPrepareEnabled()) {
          actions.push(note('后台会自动准备全文'))
          actions.push(extractBtn('立即准备', '现在就在本机转成 Markdown 全文（不改原件、不上传）'))
        } else {
          actions.push(h('button', {
            class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', dataset: { ftFileExtract: fid },
            title: '在本机转成 Markdown 全文（只写写作台缓存，不改原件、不上传）', onClick: () => { fulltextExtractFileForPanel(file, panel) },
          }, '提取全文'))
        }
      } else if (row.status === 'stale') {
        actions.push(extractBtn('重新准备', '源文件有变化，重新准备派生全文'))
      } else if (row.status === 'failed') {
        actions.push(extractBtn('重试', '再试一次准备全文'))
      } else if (row.status === 'needsOcr') {
        actions.push(note('扫描版暂不自动 OCR；可导出到文献池识别或安装增强转换器'))
      }
      return h('div', { class: 'wd-ft-att', dataset: { ftFileAtt: fid, ftFileStatus: String(row.status || '') } },
        h('div', { class: 'wd-ft-att-top' },
          h('div', { class: 'wd-ft-att-name', title: filename }, ic('file', 13), filename),
          h('span', { class: 'wd-ft-pill is-' + meta.tone }, meta.label),
        ),
        detail ? h('div', { class: 'wd-ft-att-meta' }, detail) : null,
        actions.length ? h('div', { class: 'wd-ft-att-actions', dataset: { ftFileActions: fid } }, ...actions) : null,
      )
    }

    async function loadFileFulltextPanel(file, panel, { force = false } = {}) {
      if (!file || !panel) return
      const fid = String(file.id || '')
      const listEl = typeof panel.querySelector === 'function' ? panel.querySelector('.wd-ft-att-list') : null
      if (!listEl) return
      const { row, error } = await fulltextFetchFileStatus(fid, { force })
      if (panel.isConnected === false) return
      fulltextClearEl(listEl)
      if (error) { listEl.appendChild(h('div', { class: 'wd-ft-empty' }, '读取全文状态失败：' + error)); return }
      if (!row) { listEl.appendChild(h('div', { class: 'wd-ft-empty' }, '暂时读不到这份资料的全文状态。')); return }
      listEl.appendChild(fileFulltextRow(file, row, panel))
    }

    async function fulltextExtractFileForPanel(file, panel) {
      const pid = fulltextProjectId()
      const fid = String((file && file.id) || '')
      const docId = fulltextFileDocId(fid)
      if (!pid || !fid || fulltextExtractInflight.has(docId)) return null
      fulltextExtractInflight.add(docId)
      let reload = false
      try {
        const res = await api(`/projects/${pid}/fulltext/extract`, { method: 'POST', body: { fileId: fid, mode: 'auto', textOnly: true } })
        if (res && res.status === 'converted') toast('已准备好全文')
        else if (res && res.status === 'needsOcr') toast('这份 PDF 是扫描版，暂时无法直接提取文字层', 'warn')
        else toast('准备全文未完成', 'warn')
        reload = true
        return res
      } catch (e) {
        toast('准备全文失败：' + ((e && e.message) || String(e)), 'err')
        reload = true
        return null
      } finally {
        fulltextExtractInflight.delete(docId)
        fulltextFileStatusCache.clear()
        if (reload && panel) { try { await loadFileFulltextPanel(file, panel, { force: true }) } catch { /* ignore */ } }
      }
    }

    /* ── 扫描版：行内选择识别方式（只列这台电脑真正可用的引擎） ── */

    /** 可用的识别方式（本机优先；云端始终列出，未配 Key 时就地输入；MinerU 检测到才列出）。 */
    function fulltextOcrEngineOptions(ocr) {
      const info = ocr || fulltextOcrSnapshot.info || {}
      const opts = []
      if (info.localOcr && info.localOcr.available === true) {
        opts.push({ id: 'local-ocr', mode: 'local-ocr', title: '本机识别（tesseract）', desc: '免费 · 离线 · 逐页进行，约需数分钟' })
      }
      opts.push({ id: 'deepseek', mode: 'deepseek-ocr', title: 'DeepSeek 云端', desc: '识别质量中高 · 1.5 元/1000 页 · 需上传', cloud: true })
      if (info.mineru && info.mineru.available === true) {
        opts.push({ id: 'mineru', mode: 'mineru', title: 'MinerU（外部 CLI）', desc: '本机运行 · 免费 · 复杂版式与公式更好 · 整篇一次' })
      }
      return opts
    }

    /** 「识别此篇…」：轻量选择面板，选一次后记住（写回扫描版识别策略），之后直接按策略开始。 */
    function fulltextOpenEngineSheet(ref, attachmentKey, panel, row, ocr) {
      const info = ocr || fulltextOcrSnapshot.info || {}
      const opts = fulltextOcrEngineOptions(info)
      const pages = Number((row && (row.pageCount || (row.probe && row.probe.pageCount))) || 0)
      const estYuan = pages ? Math.round(pages * 0.0015 * 10000) / 10000 : 0
      const engineToMode = { 'local-ocr': 'local-ocr', deepseek: 'deepseek-ocr', mineru: 'mineru' }
      let selected = opts.find(o => o.mode === engineToMode[info.engine]) || opts.find(o => o.id === 'local-ocr') || opts.find(o => o.cloud) || opts[0] || null
      const hasKey = info.hasKey === true
      const rowsEl = h('div', { class: 'wd-ft-engine-opts' })
      const errEl = h('div', { class: 'wd-ft-engine-err' })
      const keyInput = h('input', { class: 'wd-input', type: 'password', placeholder: '粘贴 DeepSeek API Key（sk-…）', dataset: { ftEngineKey: '1' } })
      const keyBtn = h('button', {
        class: 'wd-btn wd-btn-sm', type: 'button', dataset: { ftEngineKeySave: '1' },
        onClick: async () => {
          const v = String(keyInput.value || '').trim()
          if (!v) { errEl.textContent = '请先粘贴 API Key'; return }
          keyBtn.disabled = true
          try {
            const view = await api('/fulltext/settings', { method: 'PUT', body: { apiKey: v } })
            if (view && typeof view === 'object') fulltextNoteOcrSettings(view)
            if (view && view.hasKey === true) {
              errEl.textContent = ''
              toast('已连接 DeepSeek')
              paint()
            } else {
              errEl.textContent = 'Key 已保存，但还没有验证通过'
            }
          } catch (e) { errEl.textContent = '连接失败：' + ((e && e.message) || String(e)) } finally { keyBtn.disabled = false }
        },
      }, '保存并连接')
      const keyRow = h('div', { class: 'wd-ft-engine-key', style: { display: 'none' } }, keyInput, keyBtn)
      const rememberCk = h('input', { type: 'checkbox', dataset: { ftEngineRemember: '1' } })
      const goBtn = h('button', { class: 'wd-btn wd-btn-primary', type: 'button', dataset: { ftEngineGo: '1' } }, '开始识别')
      const paint = () => {
        rowsEl.innerHTML = ''
        const nowKey = fulltextOcrSnapshot.info && fulltextOcrSnapshot.info.hasKey === true
        for (const o of opts) {
          const on = Boolean(selected && selected.id === o.id)
          rowsEl.appendChild(h('button', {
            class: 'wd-ft-engine-opt' + (on ? ' on' : ''),
            type: 'button', dataset: { ftEngine: o.mode },
            'aria-pressed': on ? 'true' : 'false',
            onClick: () => { selected = o; paint() },
          },
            h('span', { class: 'wd-ft-engine-radio', 'aria-hidden': 'true' }, on ? '●' : '○'),
            h('span', { class: 'wd-ft-engine-body' },
              h('span', { class: 'wd-ft-engine-title' }, o.title),
              h('span', { class: 'wd-ft-engine-desc' }, o.cloud && estYuan ? `识别质量中高 · 约 ¥${fulltextFmtYuan(estYuan)}（1.5 元/1000 页）· 需上传` : o.desc),
            ),
          ))
        }
        const cloudSel = Boolean(selected && selected.cloud)
        keyRow.style.display = cloudSel && !nowKey ? '' : 'none'
        goBtn.disabled = !selected || (cloudSel && !nowKey)
      }
      goBtn.addEventListener('click', async () => {
        if (!selected) return
        const cloudSel = Boolean(selected.cloud)
        if (cloudSel && !(fulltextOcrSnapshot.info && fulltextOcrSnapshot.info.hasKey === true)) return
        const remember = Boolean(rememberCk && rememberCk.checked)
        try { closeModal(true) } catch { /* ignore */ }
        if (remember) {
          const engineVal = selected.id === 'deepseek' ? 'deepseek' : selected.mode
          try {
            const view = await api('/fulltext/settings', { method: 'PUT', body: { engine: engineVal } })
            if (view && typeof view === 'object') fulltextNoteOcrSettings(view)
          } catch { /* 记不住也不影响本次 */ }
        }
        fulltextOcrStart(ref, attachmentKey, panel, { mode: selected.mode })
      })
      const content = h('div', { class: 'wd-ft-engine-sheet', dataset: { ftEngineSheet: '1' } },
        h('p', { class: 'wd-dialog-text' }, `《${(ref && ref.title) || '这篇文献'}》是扫描版 PDF${pages ? `（${pages} 页）` : ''}，先识别文字，才能阅读和让 AI 检索。`),
        rowsEl,
        keyRow,
        errEl,
        h('label', { class: 'wd-ft-confirm-skip' }, rememberCk, '以后扫描版都用这个（可在 设置 → 文献全文 修改）'),
      )
      showModal({
        title: '识别这篇文献', width: 520, content,
        footer: [
          h('button', { class: 'wd-btn', type: 'button', dataset: { ftEngineCancel: '1' }, onClick: () => { try { closeModal(true) } catch { /* ignore */ } } }, '取消'),
          goBtn,
        ],
      })
      paint()
      return content
    }

    /* ── OCR：确认弹窗 / 发起 / 轮询 / 取消 ───────────────────── */

    /** 确认弹窗：展示「N 页 · 预计 ¥0.0X（1.5 元/1000 页）」；可勾「本项目不再提示」。resolve { ok, skipProject }。 */
    function fulltextOcrConfirmDialog(res, { resume = false } = {}) {
      return new Promise(resolve => {
        let settled = false
        const finish = (v, close = true) => {
          if (settled) return
          settled = true
          if (close) closeModal(true)
          resolve(v)
        }
        const pages = Math.max(0, Number(res && res.pages) || 0)
        const resumeFrom = Math.max(0, Number(res && res.resumeFrom) || 0)
        const showPages = resumeFrom > 0 ? Math.max(0, pages - resumeFrom) : pages
        const yuan = Number(res && res.estYuan) || 0
        const msg = (res && res.message) || `将把这份文献共 ${pages} 页上传到 DeepSeek 识别`
        const skip = h('input', { type: 'checkbox', dataset: { ftOcrSkip: '1' } })
        const content = h('div', { class: 'wd-ft-confirm' },
          h('p', { class: 'wd-dialog-text' }, msg),
          h('div', { class: 'wd-ft-confirm-facts' },
            h('span', { class: 'wd-ft-confirm-pill', dataset: { ftOcrCost: '1' } }, `${showPages} 页 · 预计 ¥${fulltextFmtYuan(yuan)}（1.5 元/1000 页）`),
          ),
          h('p', { class: 'wd-ft-confirm-note' }, `按每批 ${(res && res.batchPages) || 24} 页上传；识别失败或超时的批次不计费。文字只用于生成写作台内的派生全文，不会写回 Zotero。`),
          h('label', { class: 'wd-ft-confirm-skip' }, skip, '本项目不再提示'),
        )
        showModal({
          title: resume ? '继续 OCR 识别' : '确认上传到 DeepSeek OCR',
          width: 480,
          onClose: () => finish({ ok: false }, false),
          content,
          footer: [
            h('button', { class: 'wd-btn', type: 'button', dataset: { ftOcrCancel: '1' }, onClick: () => finish({ ok: false }) }, '取消'),
            h('button', { class: 'wd-btn wd-btn-primary', type: 'button', dataset: { ftOcrOk: '1' }, onClick: () => finish({ ok: true, skipProject: Boolean(skip.checked) }) }, resume ? '继续上传' : '上传并识别'),
          ],
        })
      })
    }

    async function fulltextRememberSkipConfirm() {
      try { await api('/fulltext/settings', { method: 'PUT', body: { confirmMode: 'project' } }) } catch { /* 非关键 */ }
      if (fulltextOcrSnapshot.info) fulltextOcrSnapshot.info.confirmMode = 'project'
    }

    /** 发起 OCR（或继续未完成任务）：needsConfirm → 确认弹窗 → 带 confirmCloud:true 重发 → 入队并开始轮询。 */
    async function fulltextOcrStart(ref, attachmentKey, panel, opts = {}) {
      const pid = fulltextProjectId()
      const key = String(attachmentKey || '')
      if (!pid || !key || fulltextExtractInflight.has(key)) return null
      const resumeJobId = opts.resumeJobId ? String(opts.resumeJobId) : ''
      const ocrMode = opts.mode || fulltextOcrMode()
      const callOnce = confirmCloud => resumeJobId
        ? api(`/projects/${pid}/fulltext/jobs/${encodeURIComponent(resumeJobId)}/resume`, { method: 'POST', body: { confirmCloud } })
        : api(`/projects/${pid}/fulltext/extract`, { method: 'POST', body: { attachmentKey: key, mode: ocrMode, confirmCloud } })
      fulltextExtractInflight.add(key)
      let res = null
      let reloadNeeded = false
      try {
        res = await callOnce(false)
        if (res && res.status === 'needsConfirm') {
          const ans = await fulltextOcrConfirmDialog(res, { resume: Boolean(resumeJobId) || Number(res.resumeFrom) > 0 })
          if (!ans || !ans.ok) { reloadNeeded = true; return { status: 'confirm-cancelled' } }
          if (ans.skipProject) await fulltextRememberSkipConfirm()
          res = await callOnce(true)
        }
        fulltextInvalidateAttachment(key)
        if (res && res.status === 'running') {
          toast(ocrMode === 'local-ocr'
            ? `已开始本机 OCR：${res.pages || 0} 页（离线识别，逐页进行）${res.resumed ? '（接着上次进度）' : ''}`
            : ocrMode === 'mineru'
              ? `已开始 MinerU 识别：${res.pages || 0} 页（本机运行，整篇一次完成）${res.resumed ? '（任务本就在进行）' : ''}`
              : `已开始 OCR 识别：${res.pages || 0} 页${res.batches ? ` · 分 ${res.batches} 批` : ''}${res.resumed ? '（接着上次进度）' : ''}`)
          fulltextStartJobPolling(ref, key, panel, res.jobId)
        } else if (res && res.status === 'converted') {
          toast('已提取全文')
        }
        reloadNeeded = true
        return res
      } catch (e) {
        toast((resumeJobId ? '继续 OCR 失败：' : 'OCR 识别失败：') + ((e && e.message) || String(e)), 'err')
        reloadNeeded = true
        res = null
        return null
      } finally {
        fulltextExtractInflight.delete(key)
        // 先释放 inflight 再刷新面板，否则行会按「提取中…」渲染
        if (reloadNeeded && panel && ref) { try { await loadRefFulltextPanel(ref, panel, { force: true }) } catch { /* ignore */ } }
      }
    }

    function fulltextStopJobPolling(attachmentKey) {
      const k = fulltextProjectId() + ':' + String(attachmentKey || '')
      const st = fulltextJobPollers.get(k)
      if (st && st.timer) { try { clearTimeout(st.timer) } catch { /* ignore */ } }
      fulltextJobPollers.delete(k)
    }

    /** 轮询一个附件最近的 OCR 任务：running 时刷新进度；进入终态后提示并刷新附件区。 */
    function fulltextStartJobPolling(ref, attachmentKey, panel, jobId, { intervalMs = 900 } = {}) {
      const pid = fulltextProjectId()
      const key = String(attachmentKey || '')
      if (!pid || !key) return
      fulltextStopJobPolling(key)
      const k = pid + ':' + key
      const state = { jobId: String(jobId || ''), timer: 0, ticks: 0, lastJob: null, ref, panel }
      state.runTick = async () => {
        if (fulltextJobPollers.get(k) !== state) return null
        state.ticks += 1
        if (state.ticks > 4000) { fulltextStopJobPolling(key); return null }
        let job = null
        try {
          const data = await api(`/projects/${pid}/fulltext/jobs`)
          const jobs = Array.isArray(data && data.jobs) ? data.jobs : []
          job = (state.jobId && jobs.find(j => j.jobId === state.jobId)) || jobs.find(j => j.attachmentKey === key) || null
        } catch { /* 网络抖动：下次再试 */ }
        if (fulltextJobPollers.get(k) !== state) return state.lastJob
        state.lastJob = job || state.lastJob
        if (job && job.state && job.state !== 'running') {
          fulltextStopJobPolling(key)
          fulltextInvalidateAttachment(key)
          if (job.state === 'done') toast(job.engine === 'local-ocr' ? `本机 OCR 完成：${job.pagesTotal || 0} 页` : job.engine === 'mineru' ? `MinerU 识别完成：${job.pagesTotal || 0} 页` : `OCR 完成：${job.pagesTotal || 0} 页 · 计费 ${job.billedPages || 0} 页`)
          else if (job.state === 'cancelled') toast(job.message || 'OCR 已取消（进度已保留，可继续）', 'warn')
          else if (job.state === 'interrupted') toast(job.message || 'OCR 已中止（进度已保留，可继续）', 'warn')
          else toast('OCR 识别失败：' + (job.message || '未知原因'), 'err')
          if (panel && ref) await loadRefFulltextPanel(ref, panel, { force: true })
          try { fulltextRefreshSummaryQuiet() } catch { /* ignore */ }
          return job
        }
        if (panel && ref) await loadRefFulltextPanel(ref, panel, { force: true })
        return job
      }
      const tick = async () => {
        if (fulltextJobPollers.get(k) !== state) return
        await state.runTick()
        if (fulltextJobPollers.get(k) === state) state.timer = setTimeout(tick, intervalMs)
      }
      fulltextJobPollers.set(k, state)
      state.timer = setTimeout(tick, intervalMs)
    }

    /** 立即触发一次轮询（测试用；真实界面走定时器）。返回任务终态或 null。 */
    async function fulltextJobPollNow(attachmentKey) {
      const k = fulltextProjectId() + ':' + String(attachmentKey || '')
      const state = fulltextJobPollers.get(k)
      if (!state) return null
      if (state.timer) { try { clearTimeout(state.timer) } catch { /* ignore */ } state.timer = 0 }
      const job = await state.runTick()
      return job
    }

    async function fulltextCancelOcr(ref, attachmentKey, panel, jobId) {
      const pid = fulltextProjectId()
      const key = String(attachmentKey || '')
      if (!pid || !key || !jobId) return null
      try {
        await api(`/projects/${pid}/fulltext/jobs/${encodeURIComponent(jobId)}/cancel`, { method: 'POST', body: {} })
        toast('已请求取消：已识别的页会保留，稍后可点「继续识别」')
      } catch (e) {
        toast('取消失败：' + ((e && e.message) || String(e)), 'err')
      }
      fulltextInvalidateAttachment(key)
      if (panel && ref) await loadRefFulltextPanel(ref, panel, { force: true })
      return true
    }

    /** 点「提取全文 / 重新提取 / 重试提取」：POST 提取 → 提示 → 刷新该文献的附件区；落到扫描版且引擎可用时走 OCR 确认。 */
    async function fulltextExtractForPanel(ref, attachmentKey, panel, opts = {}) {
      const pid = fulltextProjectId()
      const key = String(attachmentKey || '')
      if (!pid || !key || fulltextExtractInflight.has(key)) return null
      fulltextExtractInflight.add(key)
      let res = null
      let err = null
      try {
        res = await api(`/projects/${pid}/fulltext/extract`, { method: 'POST', body: { attachmentKey: key, mode: 'auto', textOnly: true } })
        if (res && res.status === 'needsConfirm') {
          const ans = await fulltextOcrConfirmDialog(res)
          if (ans && ans.ok) {
            if (ans.skipProject) await fulltextRememberSkipConfirm()
            res = await api(`/projects/${pid}/fulltext/extract`, { method: 'POST', body: { attachmentKey: key, mode: 'auto', confirmCloud: true } })
          } else {
            res = { status: 'confirm-cancelled' }
          }
        }
      } catch (e) { err = e }
      fulltextExtractInflight.delete(key)
      if (err) toast('准备全文失败：' + ((err && err.message) || String(err)), 'err')
      else if (res && res.status === 'converted') {
        const m = res.meta || {}
        const u = m.unit === 'section' ? '节' : '页'
        toast(`${opts.reextract ? '已重新准备全文' : '已准备好全文'}：${m.pages || 0} ${u} · ${fulltextFmtChars(m.chars || 0)}`)
      } else if (res && res.status === 'running' && res.jobId) {
        toast(res.purpose === 'tesseract' ? `已开始本机 OCR：${res.pages || 0} 页（离线识别）` : res.purpose === 'mineru' ? `已开始 MinerU 识别：${res.pages || 0} 页（本机运行）` : `已开始 OCR 识别：${res.pages || 0} 页${res.batches ? ` · 分 ${res.batches} 批` : ''}`)
        fulltextStartJobPolling(ref, key, panel, res.jobId)
      } else if (res && res.status === 'needsOcr') {
        toast((res.message || '疑似扫描版') + '。点「识别此篇…」选择本机或云端识别', 'warn')
      } else if (res && res.status && res.status !== 'confirm-cancelled') toast('准备完成（' + res.status + '）')
      fulltextInvalidateAttachment(key)
      if (panel && ref) await loadRefFulltextPanel(ref, panel, { force: true })
      fulltextRefreshSummaryQuiet()
      return res
    }

    /* ── 全文定位：locator 解析（workspace 证据表 / 检索回执 的「定位」） ── */

    function fulltextLocatorPage(locator) {
      const m = String(locator || '').match(/第\s*(\d+)\s*页/)
      return m ? Number(m[1]) : 0
    }

    function fulltextLocatorSection(locator) {
      const m = String(locator || '').match(/^§\s*(.+?)\s*·/)
      if (!m) return ''
      const s = m[1].trim()
      return s === '正文' ? '' : s
    }

    /** 按附件 key 打开全文阅读层并定位到 locator / page（供 workspace 定位使用，sourceId 即 attachmentKey）。 */
    async function openFulltextReaderForAttachment(attachmentKey, opts = {}) {
      const key = String(attachmentKey || '').trim()
      if (!key) { toast('这条全文参考缺少附件标识', 'warn'); return null }
      return openFulltextReader(key, opts)
    }

    /* ── 只读阅读层：Markdown 解析（纯函数） ─────────────────────── */

    function fulltextCleanInline(text) {
      return String(text || '')
        .replace(/!\[[^\]]*\]\([^)]*\)/g, ' [图已省略，请在 Zotero 中查看] ')
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/__([^_]+)__/g, '$1')
        .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1$2')
        .replace(/`([^`]+)`/g, '$1')
        .replace(/\\>/g, '>')   // pandoc 会把正文里的字面「>」转义成 \>，阅读层还原
        .replace(/[ \t]+/g, ' ')
        .trim()
    }

    /** pdftotext 的折行：英文断词接回去，CJK 直接相连，其余补空格。 */
    function fulltextJoinLines(linesArr) {
      let out = ''
      for (const raw of linesArr) {
        const s = String(raw || '').trim()
        if (!s) continue
        if (!out) { out = s; continue }
        const prev = out[out.length - 1]
        const next = s[0]
        if (prev === '-' && /[a-z]/.test(next)) { out = out.slice(0, -1) + s; continue }
        const cjk = /[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]/
        if (cjk.test(prev) && cjk.test(next)) { out += s; continue }
        out += ' ' + s
      }
      return out
    }

    /** 把派生 doc.md 解析成块：页锚点（<!-- wd:page:N -->）/ 标题 / 段落 / 引用 / 列表 / 代码。 */
    /** 把 HTML 单元格还原为纯文本（段落 / <br> 保留为换行；去标签、解实体）。 */
    function fulltextHtmlCellText(html) {
      let s = String(html == null ? '' : html)
      s = s.replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/(?:p|div|li|h[1-6]|blockquote|pre)>/gi, '\n')
        .replace(/<[^>]*>/g, '')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'")
        .replace(/&#x([0-9a-f]+);/gi, (_, x) => String.fromCodePoint(parseInt(x, 16)))
        .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
        .replace(/&amp;/gi, '&')
      return s.split('\n').map(x => fulltextCleanInline(x)).filter(Boolean).join('\n')
    }

    /** 解析 HTML <table>（pandoc 在单元格含多段落等复杂表格时会回退输出 HTML）：返回 { headers, rows }。 */
    function fulltextParseHtmlTable(html) {
      const raw = String(html || '')
      const rows = []
      const rowFlags = []
      const rowRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi
      let rm
      while ((rm = rowRe.exec(raw))) {
        const cells = []
        let allTh = true
        const cellRe = /<(t[dh])\b[^>]*>([\s\S]*?)<\/\1>/gi
        let cm
        while ((cm = cellRe.exec(rm[1]))) {
          if (cm[1].toLowerCase() !== 'th') allTh = false
          cells.push(fulltextHtmlCellText(cm[2]))
        }
        if (cells.length) { rows.push(cells); rowFlags.push(allTh) }
      }
      if (!rows.length) return null
      let headers = []
      if (rowFlags[0]) headers = rows.shift()
      return { headers, rows: rows.length ? rows : [[]] }
    }

    function fulltextParseMarkdown(markdown) {
      const lines = String(markdown || '').replace(/\r\n?/g, '\n').split('\n')
      const blocks = []
      let page = 0
      let para = []
      const flushPara = () => {
        if (!para.length) return
        const text = fulltextCleanInline(fulltextJoinLines(para))
        para = []
        if (text) blocks.push({ type: 'p', text, page })
      }
      let i = 0
      while (i < lines.length) {
        const line = lines[i]
        const pageM = line.match(/^\s*<!--\s*wd:page:(\d+)\s*-->\s*$/)
        if (pageM) { flushPara(); page = Number(pageM[1]); blocks.push({ type: 'page', page }); i++; continue }
        if (!line.trim()) { flushPara(); i++; continue }
        const headM = line.match(/^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/)
        if (headM) {
          flushPara()
          const text = fulltextCleanInline(headM[2])
          if (text) blocks.push({ type: 'heading', level: headM[1].length, text, page })
          i++; continue
        }
        if (/^\s*```/.test(line)) {
          flushPara()
          const buf = []
          i++
          while (i < lines.length && !/^\s*```/.test(lines[i])) { buf.push(lines[i]); i++ }
          i++
          blocks.push({ type: 'code', text: buf.join('\n'), page })
          continue
        }
        if (/^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/.test(line)) { flushPara(); i++; continue }
        // HTML 表格（pandoc 复杂表格回退输出）：收集到 </table>，还原为表格块
        if (/^\s*<table\b/i.test(line)) {
          flushPara()
          const buf = []
          while (i < lines.length) {
            buf.push(lines[i])
            const done = /<\/table>/i.test(lines[i])
            i++
            if (done) break
          }
          const ht = fulltextParseHtmlTable(buf.join('\n'))
          if (ht && ht.rows.length && ht.rows.some(r => r.some(c => String(c).trim()))) blocks.push({ type: 'table', headers: ht.headers, rows: ht.rows, page })
          continue
        }
        // GFM 表格：| a | b | 下一行分隔 | --- | --- |
        if (/^\s*\|.*\|\s*$/.test(line) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
          flushPara()
          const parseRow = s => String(s).trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => fulltextCleanInline(c.trim()))
          const headers = parseRow(line)
          i += 2
          const rows = []
          while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) { rows.push(parseRow(lines[i])); i++ }
          blocks.push({ type: 'table', headers, rows, page })
          continue
        }
        if (/^\s{0,3}>\s?/.test(line)) {
          flushPara()
          const buf = []
          while (i < lines.length && /^\s{0,3}>\s?/.test(lines[i])) { buf.push(lines[i].replace(/^\s{0,3}>\s?/, '')); i++ }
          const text = fulltextCleanInline(fulltextJoinLines(buf))
          if (text) blocks.push({ type: 'quote', text, page })
          continue
        }
        if (/^\s*([-*+]|\d+[.)])\s+/.test(line)) {
          flushPara()
          const items = []
          while (i < lines.length) {
            const m = lines[i].match(/^\s*([-*+]|\d+[.)])\s+(.*)$/)
            if (!m) break
            items.push(fulltextCleanInline(m[2])); i++
            while (i < lines.length && lines[i].trim() && !/^\s*([-*+]|\d+[.)])\s+/.test(lines[i]) && /^\s{2,}/.test(lines[i])) {
              items[items.length - 1] = fulltextCleanInline(fulltextJoinLines([items[items.length - 1], lines[i].trim()]))
              i++
            }
          }
          if (items.length) blocks.push({ type: 'list', items, page })
          continue
        }
        para.push(line.trim()); i++
      }
      flushPara()
      return blocks
    }

    /* ── 只读阅读层：设备级阅读位置（localStorage，不进项目数据） ── */

    function fulltextPosKey(attachmentKey) {
      return 'wd-ft-pos:' + fulltextProjectId() + ':' + String(attachmentKey || '')
    }

    function fulltextReadPos(attachmentKey) {
      try {
        const v = localStorage.getItem(fulltextPosKey(attachmentKey))
        const n = Number(v)
        return Number.isFinite(n) && n > 0 ? n : 0
      } catch { return 0 }
    }

    function fulltextWritePos(attachmentKey, page) {
      try { if (Number(page) > 0) localStorage.setItem(fulltextPosKey(attachmentKey), String(Number(page))) } catch { /* ignore */ }
    }

    function fulltextOpenZoteroPage(pdfKey, page) {
      const key = String(pdfKey || '').trim()
      const p = Math.max(1, Number(page) || 1)
      if (!key) { toast('缺少 PDF 附件标识，无法定位到 Zotero', 'warn'); return }
      if (typeof openExternal === 'function') openExternal('url', `zotero://open-pdf/library/items/${encodeURIComponent(key)}?page=${p}`)
    }

    /** 批注回链：打开 Zotero 中该 PDF 的第 N 页并定位到指定批注（annotation=<key>）。 */
    function fulltextOpenZoteroAnnotation(pdfKey, page, annotationId) {
      const key = String(pdfKey || '').trim()
      if (!key) { toast('缺少 PDF 附件标识，无法定位到 Zotero', 'warn'); return }
      const qs = []
      const p = Math.max(0, Number(page) || 0)
      if (p > 0) qs.push('page=' + p)
      const aid = String(annotationId || '').trim()
      if (aid && /^[A-Za-z0-9_-]+$/.test(aid)) qs.push('annotation=' + aid)
      if (typeof openExternal === 'function') openExternal('url', `zotero://open-pdf/library/items/${encodeURIComponent(key)}${qs.length ? '?' + qs.join('&') : ''}`)
    }

    /** 去空白 + NFKC + 小写，同时保留「压缩后第 i 个字符 → 原文下标」映射（批注原文与排版换行常不一致）。 */
    function fulltextSquashText(text) {
      const raw = String(text || '')
      const norm = typeof raw.normalize === 'function' ? raw.normalize('NFKC').toLowerCase() : raw.toLowerCase()
      let squashed = ''
      const map = []
      for (let i = 0; i < norm.length; i++) {
        const ch = norm[i]
        if (/\s/.test(ch)) continue
        squashed += ch
        map.push(i)
      }
      return { squashed, map }
    }

    /** 在正文块 text 中找批注 quote：忽略空白与全半角差异；命中返回原文 [start, end)，否则 null。 */
    function fulltextFindQuoteRange(text, quote) {
      const q = String(quote || '').replace(/\s+/g, '')
      if (!q) return null
      const qn = typeof q.normalize === 'function' ? q.normalize('NFKC').toLowerCase() : q.toLowerCase()
      if (qn.length < 4) return null
      const { squashed, map } = fulltextSquashText(text)
      const idx = squashed.indexOf(qn)
      if (idx < 0) return null
      return { start: map[idx], end: map[idx + qn.length - 1] + 1 }
    }

    /** 一个正文块里所有能匹配上的批注区间（互不重叠、按位置排序）：[{ start, end, annotation }]。 */
    function fulltextAnnotRanges(text, annotations) {
      const ranges = []
      for (const a of Array.isArray(annotations) ? annotations : []) {
        const quote = String((a && a.quote) || '').trim()
        if (!quote) continue
        const hit = fulltextFindQuoteRange(text, quote)
        if (!hit) continue
        if (ranges.some(r => hit.start < r.end && hit.end > r.start)) continue
        ranges.push({ start: hit.start, end: hit.end, annotation: a })
      }
      ranges.sort((a, b) => a.start - b.start)
      return ranges
    }

    /** 把正文块渲染成「文本 + 批注高亮 mark（点击回 Zotero 定位到批注）」。 */
    function fulltextPaintAnnotated(el, text, ranges, pdfKey) {
      fulltextClearEl(el)
      let pos = 0
      for (const r of ranges || []) {
        if (r.start > pos) el.appendChild(document.createTextNode(text.slice(pos, r.start)))
        const a = r.annotation || {}
        const tip = `Zotero 批注${a.page ? ` · 第 ${a.page} 页` : ''}${a.comment ? `：${String(a.comment).replace(/\s+/g, ' ').slice(0, 80)}` : ''}（点击在 Zotero 中打开）`
        const mk = h('mark', {
          class: 'wd-ft-annot', dataset: { ftAnnot: String(a.annotationId || ''), ftAnnotPage: a.page ? String(a.page) : '' },
          title: tip, onClick: () => fulltextOpenZoteroAnnotation(pdfKey, a.page, a.annotationId),
        }, text.slice(r.start, r.end))
        el.appendChild(mk)
        pos = r.end
      }
      if (pos < text.length) el.appendChild(document.createTextNode(text.slice(pos)))
    }

    function fulltextScrollToEl(el) {
      if (!el) return
      try { if (typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'start', behavior: 'smooth' }) } catch { /* ignore */ }
    }

    /**
     * 只读阅读层（宽弹窗）：左侧目录 + 顶部工具行（题名信息 / 页内搜索）+ 正文纸面（页锚点 · 在 Zotero 中打开第 N 页）。
     * opts: { locator, page } —— 从检索回执 / 证据表定位时带页码或章节。
     */
    async function openFulltextReader(attachmentKey, opts = {}) {
      const pid = fulltextProjectId()
      const key = String(attachmentKey || '').trim()
      if (!pid || !key) return null
      let doc
      try {
        doc = await fulltextFetchDoc(key, { force: !!opts.reload })
      } catch (e) {
        if (e && e.status === 404) toast('这篇附件还没有提取全文，请先在文献详情里点「提取全文」', 'warn')
        else toast('读取全文失败：' + ((e && e.message) || String(e)), 'err')
        return null
      }
      if (!doc) { toast('读取全文失败', 'err'); return null }
      const meta = doc.meta || {}
      const unit = meta.unit === 'section' ? 'section' : 'page'
      const blocks = fulltextParseMarkdown(doc.markdown || '')
      // P3：项目资料全文没有 Zotero 原件，pdfKey 置空（页条不出现「在 Zotero 中打开」，批注也为空）
      const isProjectFileDoc = String(key).startsWith('file-') || doc.source === 'project-file'
      const pdfKey = isProjectFileDoc ? '' : String(doc.pdfKey || key)
      // P2 阅读器批注高亮：项目里这篇文献的 Zotero 批注（按 quote 在正文里定位，点击回 Zotero 批注）
      const annotations = Array.isArray(doc.annotations) ? doc.annotations.filter(a => a && a.annotationId && String(a.quote || '').trim()) : []
      const useHeadingToc = blocks.some(b => b.type === 'heading' && b.level <= 3)
      const quality = meta.quality || {}
      const structured = meta.extractor === 'poppler-structure'
      const qualityWarnings = structured && Array.isArray(quality.warnings) ? quality.warnings.filter(Boolean) : []
      const incompletePages = Array.isArray(quality.incompletePages) ? quality.incompletePages.map(Number).filter(n => n > 0) : []
      const emptyPageSet = new Set((Array.isArray(quality.emptyPages) ? quality.emptyPages : []).map(Number).filter(n => n > 0))
      const totalPages = Math.max(Number(meta.pages) || 0, ...blocks.filter(b => b.type === 'page').map(b => Number(b.page) || 0), 0)
      const progressEl = h('span', { class: 'wd-ft-progress', dataset: { ftProgress: '1' } }, '')
      const updatePageProgress = pg => {
        if (!totalPages || !(Number(pg) > 0)) { progressEl.textContent = ''; return }
        progressEl.textContent = `第 ${Math.min(Number(pg), totalPages)} / ${totalPages} 页`
      }

      const paperEl = h('div', { class: 'wd-ft-paper' })
      const scrollEl = h('div', { class: 'wd-ft-scroll', dataset: { ftScroll: '1' } }, paperEl)
      const tocList = h('div', { class: 'wd-ft-toc-list' })
      const tocEl = h('div', { class: 'wd-ft-toc', dataset: { ftToc: '1' } }, h('div', { class: 'wd-ft-toc-title' }, '目录'), tocList)

      const tocEntries = []
      let activeTocEl = null
      const setActiveToc = el => {
        if (activeTocEl && activeTocEl.classList) activeTocEl.classList.remove('is-active')
        activeTocEl = el || null
        if (activeTocEl && activeTocEl.classList) activeTocEl.classList.add('is-active')
      }
      const addToc = entry => { tocEntries.push(entry); tocList.appendChild(entry.el) }

      const searchables = []      // { el, text, ranges }
      const addSearchable = (el, text) => {
        const ranges = annotations.length ? fulltextAnnotRanges(text, annotations) : []
        if (ranges.length) fulltextPaintAnnotated(el, text, ranges, pdfKey)
        searchables.push({ el, text, ranges })
      }
      const pageEls = new Map()   // page -> pagebar element
      const pageTocByPage = new Map()
      const headingEls = []       // { el, text, itemEl }
      let curPage = 0
      let firstPageBar = true

      for (const b of blocks) {
        if (b.type === 'page') {
          curPage = b.page
          const pageAnnotCount = annotations.filter(a => Number(a.page) === Number(b.page)).length
          const bar = h('div', { class: 'wd-ft-pagebar' + (firstPageBar ? ' is-first' : ''), dataset: { ftPage: String(b.page) } },
            h('span', { class: 'wd-ft-pagelabel' }, `第 ${b.page} 页`),
            pageAnnotCount ? h('span', { class: 'wd-ft-pageannot', dataset: { ftPageAnnot: String(pageAnnotCount) }, title: `本页有 ${pageAnnotCount} 条 Zotero 批注（正文带底色处可点击回 Zotero）` }, `批注 ${pageAnnotCount}`) : null,
            pdfKey ? h('button', {
              class: 'wd-ft-zopen', type: 'button', dataset: { ftZopen: String(b.page) },
              title: `在 Zotero 中打开第 ${b.page} 页`,
              onClick: () => fulltextOpenZoteroPage(pdfKey, b.page),
            }, '在 Zotero 中打开', ic('external', 10)) : null,
          )
          firstPageBar = false
          paperEl.appendChild(bar)
          pageEls.set(b.page, bar)
          if (emptyPageSet.has(Number(b.page))) {
            paperEl.appendChild(h('p', { class: 'wd-ft-empty-page', dataset: { ftEmptyPage: String(b.page) } }, pdfKey ? `（本页未识别到文字，请在 Zotero 中查看第 ${b.page} 页）` : `（本页未识别到文字，请打开原件查看第 ${b.page} 页）`))
          }
          if (!useHeadingToc) {
            const snipEl = h('span', { class: 'wd-ft-toc-snip' })
            const itemEl = h('button', {
              class: 'wd-ft-toc-item', type: 'button', dataset: { ftTocPage: String(b.page) }, title: `跳到第 ${b.page} 页`,
              onClick: () => { setActiveToc(itemEl); curPage = b.page; currentPage = b.page; fulltextWritePos(key, b.page); updatePageProgress(b.page); fulltextScrollToEl(bar) },
            }, h('span', { class: 'wd-ft-toc-label' }, `第 ${b.page} 页`), snipEl)
            pageTocByPage.set(b.page, { itemEl, snipEl })
            addToc({ el: itemEl, page: b.page })
          }
          continue
        }
        if (b.type === 'heading') {
          const el = h('div', { class: 'wd-ft-h', dataset: { ftLevel: String(b.level) } }, b.text)
          paperEl.appendChild(el)
          addSearchable(el, b.text)
          if (useHeadingToc && b.level <= 3) {
            const itemEl = h('button', {
              class: 'wd-ft-toc-item', type: 'button', dataset: { ftLevel: String(b.level), ftTocHeading: String(headingEls.length) }, title: b.text,
              onClick: () => { setActiveToc(itemEl); fulltextScrollToEl(el) },
            }, b.text)
            headingEls.push({ el, text: b.text, itemEl })
            addToc({ el: itemEl })
          }
          if (curPage && pageTocByPage.has(curPage)) {
            const pt = pageTocByPage.get(curPage)
            if (!pt.snipEl.textContent) pt.snipEl.textContent = ' · ' + b.text.slice(0, 18)
          }
          continue
        }
        if (b.type === 'p') {
          const el = h('p', { class: 'wd-ft-p' }, b.text)
          paperEl.appendChild(el)
          addSearchable(el, b.text)
          if (curPage && pageTocByPage.has(curPage)) {
            const pt = pageTocByPage.get(curPage)
            if (!pt.snipEl.textContent) pt.snipEl.textContent = ' · ' + b.text.slice(0, 18) + (b.text.length > 18 ? '…' : '')
          }
          continue
        }
        if (b.type === 'quote') {
          const el = h('blockquote', { class: 'wd-ft-quote' }, b.text)
          paperEl.appendChild(el)
          addSearchable(el, b.text)
          continue
        }
        if (b.type === 'list') {
          const ul = h('ul', { class: 'wd-ft-list' })
          for (const it of b.items) {
            const li = h('li', null, it)
            ul.appendChild(li)
            addSearchable(li, it)
          }
          paperEl.appendChild(ul)
          continue
        }
        if (b.type === 'table') {
          const tbl = h('table', { class: 'wd-ft-table' })
          const cell = (tag, c) => {
            const el = h(tag, null)
            String(c == null ? '' : c).split('\n').forEach((seg, si) => {
              if (si) el.appendChild(h('br'))
              el.appendChild(document.createTextNode(seg))
            })
            return el
          }
          const heads = Array.isArray(b.headers) ? b.headers : []
          if (heads.length) tbl.appendChild(h('thead', null, h('tr', null, ...heads.map(c => cell('th', c)))))
          tbl.appendChild(h('tbody', null, ...(b.rows || []).map(r => h('tr', null, ...(r || []).map(c => cell('td', c))))))
          paperEl.appendChild(h('div', { class: 'wd-ft-tablewrap', dataset: { ftTable: '1' } }, tbl))
          addSearchable(tbl, [heads.join(' ')].concat((b.rows || []).map(r => (r || []).join(' '))).join(' '))
          continue
        }
        if (b.type === 'code') {
          paperEl.appendChild(h('pre', { class: 'wd-ft-code' }, b.text))
          continue
        }
      }
      if (!tocEntries.length) {
        const itemEl = h('button', { class: 'wd-ft-toc-item', type: 'button', onClick: () => fulltextScrollToEl(paperEl) }, '全文')
        addToc({ el: itemEl })
      }

      /* 页内搜索（仅作用于本层正文块，不碰全局查找条） */
      let hits = []
      let hitIndex = -1
      let lastQuery = ''
      const fillSearchable = (item, query) => {
        const el = item.el
        const text = item.text
        if (!query) {
          if (item.ranges && item.ranges.length) fulltextPaintAnnotated(el, text, item.ranges, pdfKey)
          else { fulltextClearEl(el); el.appendChild(document.createTextNode(text)) }
          return
        }
        fulltextClearEl(el)
        const lower = text.toLowerCase()
        const ql = query.toLowerCase()
        let from = 0
        let idx = lower.indexOf(ql, from)
        if (idx < 0) { el.appendChild(document.createTextNode(text)); return }
        while (idx >= 0) {
          if (idx > from) el.appendChild(document.createTextNode(text.slice(from, idx)))
          const mark = document.createElement('mark')
          mark.className = 'wd-ft-hit'
          mark.textContent = text.slice(idx, idx + query.length)
          el.appendChild(mark)
          hits.push({ mark, el })
          from = idx + query.length
          idx = lower.indexOf(ql, from)
        }
        if (from < text.length) el.appendChild(document.createTextNode(text.slice(from)))
      }
      const searchCountEl = h('span', { class: 'wd-ft-searchcount', dataset: { ftSearchCount: '1' } })
      const focusHit = i => {
        hits.forEach((hObj, k) => { if (hObj.mark.classList) hObj.mark.classList.toggle('is-cur', k === i) })
        if (i >= 0 && hits[i]) fulltextScrollToEl(hits[i].mark)
      }
      const updateSearchCount = () => {
        if (!lastQuery) { searchCountEl.textContent = ''; return }
        searchCountEl.textContent = hits.length ? `${hitIndex + 1}/${hits.length}` : '0/0'
      }
      const stepHit = delta => {
        if (!hits.length) return
        hitIndex = (hitIndex + delta + hits.length) % hits.length
        focusHit(hitIndex)
        updateSearchCount()
      }
      const runSearch = raw => {
        const query = String(raw || '').trim()
        if (query === lastQuery) return
        lastQuery = query
        hits = []
        hitIndex = -1
        for (const item of searchables) fillSearchable(item, query)
        if (hits.length) { hitIndex = 0; focusHit(0) }
        updateSearchCount()
      }
      const searchInput = h('input', {
        class: 'wd-ft-searchinput', type: 'search', placeholder: '页内搜索', 'aria-label': '页内搜索', dataset: { ftSearch: '1' },
        onInput: e => runSearch(e && e.target && typeof e.target.value === 'string' ? e.target.value : searchInput.value),
        onKeydown: e => { if (e && e.key === 'Enter') { if (e.preventDefault) e.preventDefault(); stepHit(e.shiftKey ? -1 : 1) } },
      })
      const searchBox = h('div', { class: 'wd-ft-search' },
        ic('search', 13), searchInput,
        h('button', { class: 'wd-ft-searchgo', type: 'button', title: '上一处', 'aria-label': '上一处', dataset: { ftSearchPrev: '1' }, onClick: () => stepHit(-1) }, '‹'),
        h('button', { class: 'wd-ft-searchgo', type: 'button', title: '下一处', 'aria-label': '下一处', dataset: { ftSearchNext: '1' }, onClick: () => stepHit(1) }, '›'),
        searchCountEl,
      )
      const annotLegend = annotations.length
        ? h('span', {
            class: 'wd-ft-annotlegend', dataset: { ftAnnotCount: String(annotations.length) },
            title: '正文里带底色的是 Zotero 批注原文；点击可在 Zotero 中打开并定位到该批注',
            onClick: () => { const first = typeof paperEl.querySelector === 'function' ? paperEl.querySelector('.wd-ft-annot') : null; if (first) fulltextScrollToEl(first) },
          }, ic('note', 12), `Zotero 批注 ${annotations.length}`)
        : null
      // P1：结构化重建说明（告诉读者「这是自动重建，图表公式以原件为准」）
      const confEl = structured
        ? h('span', { class: 'wd-ft-conf', dataset: { ftConf: '1' }, title: '正文由本机结构化重建（去页眉页脚 / 分栏 / 归段 / 标题→目录）；图表与公式请以 Zotero 原件为准' }, '结构化重建 · 以原件为准')
        : null
      // P1 ⋯ 菜单：重新转换 / 导出 Markdown / 删除缓存（都在阅读器内，不再回文献详情找按钮）
      const readerMore = h('details', { class: 'wd-ft-more', dataset: { ftMore: '1' } },
        h('summary', { title: '更多操作', 'aria-label': '更多操作' }, '⋯'),
        h('div', { class: 'wd-ft-more-menu' },
          h('button', {
            type: 'button', dataset: { ftReconvert: '1' },
            onClick: async () => {
              try {
                const body = isProjectFileDoc
                  ? { fileId: key.slice(5), mode: 'auto', textOnly: true }
                  : { attachmentKey: key, mode: 'auto', textOnly: true }
                const res = await api(`/projects/${pid}/fulltext/extract`, { method: 'POST', body })
                if (res && res.status === 'converted') {
                  toast('已重新转换')
                  fulltextInvalidateAttachment(key)
                  try { closeModal(true) } catch { /* ignore */ }
                  await openFulltextReader(key, { reload: true, page: currentPage || undefined })
                } else if (res && res.status === 'needsOcr') toast(isProjectFileDoc ? '这份资料是扫描版，暂时无法直接提取文字层' : '这篇是扫描版，需要先识别文字（在文献详情里点「识别此篇…」）', 'warn')
                else toast('重新转换未完成', 'warn')
              } catch (e) { toast('重新转换失败：' + ((e && e.message) || String(e)), 'err') }
            },
          }, '重新转换'),
          // P3 增强转换器：只有本机 PATH 探测得到的才出现（Docling / MarkItDown）
          ...((fulltextOcrSnapshot.info && Array.isArray(fulltextOcrSnapshot.info.enhanced) ? fulltextOcrSnapshot.info.enhanced : [])
            .filter(a => a && a.available === true)
            .map(a => h('button', {
              type: 'button', dataset: { ftAdapter: String(a.id || '') },
              title: `${a.label}：${a.desc || '本机增强转换'}`,
              onClick: async () => {
                try {
                  const body = isProjectFileDoc ? { fileId: key.slice(5), mode: a.id, textOnly: true } : { attachmentKey: key, mode: a.id, textOnly: true }
                  const res = await api(`/projects/${pid}/fulltext/extract`, { method: 'POST', body })
                  if (res && res.status === 'converted') {
                    toast(`已用 ${a.label} 重新转换`)
                    fulltextInvalidateAttachment(key)
                    try { closeModal(true) } catch { /* ignore */ }
                    await openFulltextReader(key, { reload: true, page: currentPage || undefined })
                  } else toast(`${a.label} 未完成转换`, 'warn')
                } catch (e) { toast(`${a.label} 转换失败：` + ((e && e.message) || String(e)), 'err') }
              },
            }, `用 ${a.label} 重转`))),
          h('button', {
            type: 'button', dataset: { ftExportMd: '1' },
            onClick: () => {
              try {
                const md = String((doc && doc.markdown) || '')
                if (typeof Blob !== 'function' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') { toast('当前环境不支持导出', 'warn'); return }
                const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' })
                const a = document.createElement('a')
                a.href = URL.createObjectURL(blob)
                a.download = fulltextExportBaseName(doc.refTitle || (meta.source && meta.source.filename), 80) + '.md'
                document.body.appendChild(a)
                a.click()
                a.remove()
                try { URL.revokeObjectURL(a.href) } catch { /* ignore */ }
                toast('已导出 Markdown')
              } catch (e) { toast('导出失败：' + ((e && e.message) || String(e)), 'err') }
            },
          }, '导出 Markdown'),
          // P3：导出 Markdown 到项目「资料」页签（成为一份可检索、可再次导入的资料；换机器也能带走）
          h('button', {
            type: 'button', dataset: { ftExportFile: '1' },
            title: '把这份派生 Markdown 存为项目「资料」里的一份文件（可跨机器带走，也能被检索到）',
            onClick: async () => {
              try {
                const md = String((doc && doc.markdown) || '')
                if (!md.trim()) { toast('没有可导出的全文', 'warn'); return }
                const baseName = fulltextExportBaseName(doc.refTitle || (meta.source && meta.source.filename), 60)
                const name = baseName + '.md'
                const dataBase64 = fulltextBase64Utf8(md)
                const res = await api(`/projects/${pid}/files`, { method: 'POST', body: { name, relPath: name, mime: 'text/markdown', dataBase64 } })
                const rec = res && res.file ? res.file : (res && res.id ? res : null)
                if (rec && Array.isArray(S.data.files) && !S.data.files.some(f => f && f.id === rec.id)) S.data.files.push(rec)
                // 新导出的 .md 立刻转成派生全文（纯文本直读，毫秒级），不必再手动点「立即准备」
                const newFid = rec && rec.id ? String(rec.id) : ''
                let prepared = false
                if (newFid) {
                  for (const k of Array.from(fulltextFileStatusCache.keys())) {
                    if (k.endsWith(':' + newFid)) fulltextFileStatusCache.delete(k)
                  }
                  try {
                    const ext = await api(`/projects/${pid}/fulltext/extract`, { method: 'POST', body: { fileId: newFid, mode: 'auto', textOnly: true } })
                    prepared = !!(ext && ext.status === 'converted')
                  } catch { /* 准备失败不影响导出本身 */ }
                  for (const k of Array.from(fulltextFileStatusCache.keys())) {
                    if (k.endsWith(':' + newFid)) fulltextFileStatusCache.delete(k)
                  }
                }
                try { if (typeof fulltextRefreshSummaryQuiet === 'function') fulltextRefreshSummaryQuiet() } catch { /* ignore */ }
                toast(prepared ? '已导出到项目「资料」并转好全文' : '已导出到项目「资料」')
              } catch (e) { toast('导出到资料失败：' + ((e && e.message) || String(e)), 'err') }
            },
          }, '导出到项目资料'),
          h('button', {
            type: 'button', dataset: { ftDeleteCache: '1' },
            onClick: async () => {
              try {
                await api(`/projects/${pid}/fulltext/doc`, { method: 'DELETE', body: isProjectFileDoc ? { fileId: key.slice(5) } : { attachmentKey: key } })
                toast('已删除派生全文缓存（可随时重新准备）')
                fulltextInvalidateAttachment(key)
                try { closeModal(true) } catch { /* ignore */ }
                try { fulltextRefreshSummaryQuiet() } catch { /* ignore */ }
                fulltextRefreshAfterPrepare(pid)
              } catch (e) { toast('删除失败：' + ((e && e.message) || String(e)), 'err') }
            },
          }, '删除缓存'),
        ),
      )
      const toolbar = h('div', { class: 'wd-ft-toolbar' },
        h('span', { class: 'wd-ft-badge' }, FULLTEXT_EXTRACTOR_LABELS[meta.extractor] || '全文'),
        confEl,
        annotLegend,
        progressEl,
        h('span', { class: 'wd-ft-meta', dataset: { ftMeta: '1' } }, fulltextDocMetaText(meta, unit, blocks)),
        searchBox,
        readerMore,
      )
      const qualityEl = qualityWarnings.length
        ? h('div', { class: 'wd-ft-quality', dataset: { ftQuality: '1' } }, '自动重建提示：' + qualityWarnings.join('；'))
        : null
      const warnEl = incompletePages.length
        ? h('div', { class: 'wd-ft-warn', dataset: { ftWarn: '1' }, role: 'status' },
            `第 ${fulltextRangeText(incompletePages)} 页输出可能不完整（达到单页长度上限），建议在 Zotero 中对照原文`)
        : null

      const readerEl = h('div', { class: 'wd-ft-reader', dataset: { ftReader: '1', ftAttachment: key } },
        tocEl,
        h('div', { class: 'wd-ft-main' }, toolbar, qualityEl, warnEl, scrollEl),
      )

      let currentPage = 0
      const locateSection = fulltextLocatorSection(opts.locator || '')
      const startPage = Number(opts.page) || fulltextLocatorPage(opts.locator || '') || (opts.restore === false ? 0 : fulltextReadPos(key))
      const updateProgressFromScroll = () => {
        if (!totalPages) return
        let best = 0
        const top = Number(scrollEl.scrollTop) || 0
        for (const [pg, bar] of pageEls) {
          const off = Number(bar && bar.offsetTop)
          if (Number.isFinite(off) && off <= top + 80) best = Math.max(best, pg)
        }
        if (best > 0) { currentPage = best; updatePageProgress(best) }
      }
      const onReaderScroll = () => { updateProgressFromScroll() }
      let scrollerBound = false
      if (typeof scrollEl.addEventListener === 'function') {
        try { scrollEl.addEventListener('scroll', onReaderScroll, { passive: true }); scrollerBound = true } catch { /* ignore */ }
      }
      const onReaderKey = e => {
        if ((e.metaKey || e.ctrlKey) && String(e.key || '').toLowerCase() === 'f') {
          if (e.preventDefault) e.preventDefault()
          if (e.stopPropagation) e.stopPropagation()
          try { searchInput.focus(); if (typeof searchInput.select === 'function') searchInput.select() } catch { /* ignore */ }
        }
      }
      let keyBound = false
      try { document.addEventListener('keydown', onReaderKey, true); keyBound = true } catch { /* ignore */ }
      showModal({
        title: '全文 · ' + (doc.refTitle || '未命名文献'),
        content: readerEl,
        width: 980,
        onClose: () => {
          if (currentPage > 0) fulltextWritePos(key, currentPage)
          if (scrollerBound) { try { scrollEl.removeEventListener('scroll', onReaderScroll) } catch { /* ignore */ } }
          if (keyBound) { try { document.removeEventListener('keydown', onReaderKey, true) } catch { /* ignore */ } }
        },
      })
      if (locateSection && headingEls.length) {
        const hit = headingEls.find(hd => hd.text === locateSection)
          || headingEls.find(hd => hd.text.includes(locateSection) || locateSection.includes(hd.text))
        if (hit) { setActiveToc(hit.itemEl); fulltextScrollToEl(hit.el) }
      } else if (startPage && pageEls.has(startPage)) {
        currentPage = startPage
        fulltextScrollToEl(pageEls.get(startPage))
        const pt = pageTocByPage.get(startPage)
        if (pt) setActiveToc(pt.itemEl)
      }
      updatePageProgress(currentPage || (startPage && pageEls.has(startPage) ? startPage : 0))
      return readerEl
    }