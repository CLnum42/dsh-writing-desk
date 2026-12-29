/* ───────────────────────── 回源：在原文里定位一个文件段落 ───────────────────────── */

    /*
     * 文件段落笔记（kind: 'file-block'）来自项目资料里的 Word / Markdown / 纯文本的某一块。
     * 「回到原文」= 打开原文预览，把这一块在原文里用黄色标记标出来并滚到视野中间。
     *
     * 定位是纯客户端做的：把原文与块正文都做同一套归一化（去掉空白、Markdown 记号与括号类标点），
     * 在归一化后的原文里找块正文（先整段，找不到就退到前缀），再用索引映射还原回原文区间。
     * 不依赖服务端存偏移量，因此文件被改写过也不会错位——找不到就老实说找不到。
     * 块正文取笔记自己的正文（文件段落候选接口已随资料池摘除）。
     */

    /** 归一化时跳过的字符：空白、Markdown 记号、列表符号、括号类标点。两端同一套规则，所以不会错位。 */
    const SOURCE_SKIP_RE = /[\s\u3000\u00a0*_`~=#>|\[\]()（）【】「」『』!•·\-]/

    function sourceNormalizeWithMap(text) {
      const raw = String(text == null ? '' : text)
      let norm = ''
      const map = []
      for (let i = 0; i < raw.length; i++) {
        const ch = raw[i]
        if (SOURCE_SKIP_RE.test(ch)) continue
        norm += ch
        map.push(i)
      }
      return { norm, map }
    }

    function sourceNormalize(text) {
      return sourceNormalizeWithMap(text).norm
    }

    /**
     * 在原文里找块正文。needles 按优先级排列（原文段落 → 笔记正文）。
     * @returns {{ start: number, end: number, exact: boolean } | null} start/end 是原文里的字符下标（end 不含）
     */
    function locateInSource(rawText, needles) {
      const raw = String(rawText == null ? '' : rawText)
      const { norm, map } = sourceNormalizeWithMap(raw)
      if (!norm) return null
      const span = (idx, len, exact) => {
        let start = map[idx]
        let end = map[idx + len - 1] + 1
        // 把紧贴两端的 Markdown 记号（** == ` 等）一并纳入标记，免得标记外残留半截记号
        while (start > 0 && /[*_=~`]/.test(raw[start - 1])) start--
        while (end < raw.length && /[*_=~`]/.test(raw[end])) end++
        // 行首是列表 / 引用记号（- • > 1.）时从记号处开始标，整行看起来是一整块
        const lineStart = raw.lastIndexOf('\n', start - 1) + 1
        const prefix = raw.slice(lineStart, start)
        if (/^[ \t]{0,6}(?:[-*+•]|>|\d+[.)])[ \t]+$/.test(prefix)) start = lineStart + (/^[ \t]*/.exec(prefix)[0].length)
        return { start, end, exact }
      }
      const list = Array.isArray(needles) ? needles : [needles]
      for (const rawNeedle of list) {
        const needle = sourceNormalize(rawNeedle)
        if (needle.length < 4) continue
        // ① 整段命中：直接把整块标出来
        if (needle.length >= 10) {
          const idx = norm.indexOf(needle)
          if (idx >= 0) return span(idx, needle.length, true)
        }
        // ② 退到前缀（笔记被改过 / 原文中间有出入时，仍能落到这一块的开头）
        for (const len of [48, 28, 16, 10]) {
          if (needle.length <= len) continue
          const idx = norm.indexOf(needle.slice(0, len))
          if (idx >= 0) return span(idx, len, false)
        }
        // ③ 短正文（4–9 字）整段找
        if (needle.length < 10) {
          const idx = norm.indexOf(needle)
          if (idx >= 0) return span(idx, needle.length, true)
        }
      }
      return null
    }

    /** 把原文填进 <pre>：命中就用 <mark class="wd-filemark"> 包住。返回 { found, exact, mark }。 */
    function paintFilePre(pre, text, needles) {
      const raw = String(text == null ? '' : text)
      pre.textContent = ''
      if (!raw) {
        pre.textContent = tr('zoteroPick.noTextContent')
        return { found: false, exact: false, mark: null }
      }
      const hit = locateInSource(raw, needles)
      if (!hit) {
        pre.textContent = raw
        return { found: false, exact: false, mark: null }
      }
      pre.appendChild(document.createTextNode(raw.slice(0, hit.start)))
      const mark = h('mark', { class: 'wd-filemark', id: 'wd-filemark' }, raw.slice(hit.start, hit.end))
      pre.appendChild(mark)
      pre.appendChild(document.createTextNode(raw.slice(hit.end)))
      return { found: true, exact: hit.exact, mark }
    }

    /** 等一帧布局稳定后再把标记滚到视野中间（弹窗刚插入 DOM 时 offsetTop 还没算出来）。 */
    function scrollMarkIntoView(mark) {
      if (!mark) return
      setTimeout(() => { try { mark.scrollIntoView({ block: 'center' }) } catch { /* ignore */ } }, 30)
    }

    /**
     * 「回到原文」弹窗。thing 可以是笔记（{ source, content }）或挑选面板里的候选（同形）。
     * 只读：不改任何数据。
     */
    function openSourceLocateModal(thing) {
      const s = thing && thing.source
      if (!s || s.kind !== 'file-block' || !s.fileId) return
      const file = (S.data.files || []).find(f => f.id === s.fileId)
      if (!file) { toast(tr('zoteroPick.originalFileIsNoLonger'), 'err'); return }
      const pid = S.data.project.id
      const banner = h('div', { class: 'wd-form-hint wd-fileloc-hint' }, tr('zoteroPick.readingSourceText'))
      const pre = h('pre', { class: 'wd-filepre wd-filepre-locate' })
      const body = h('div', { class: 'wd-fileloc' }, banner, pre)
      let closed = false
      const alive = () => !closed && !!(S.data.project && S.data.project.id === pid)
      showModal({
        title: tr('zoteroPick.backSource', { name: (file.name) }),
        width: 860,
        content: body,
        onClose: () => { closed = true },
        footer: [
          h('span', { class: 'grow' }),
          h('button', { class: 'wd-btn', title: tr('zoteroPick.openOriginalFileSystemDefault'), onClick: () => openExternal('file', file.id) }, ic('external', 13), tr('zoteroPick.openOriginalFileDefaultApp')),
          h('button', { class: 'wd-btn', onClick: () => closeModal() }, tr('modal.gotIt')),
        ],
      })
      const render = (text) => {
        const needles = [thing.content || '']
        const r = paintFilePre(pre, text, needles)
        if (r.found) {
          banner.className = 'wd-form-hint wd-fileloc-hint'
          banner.textContent = tr('zoteroPick.yellowMarkerShowsPassage', { v1: (s.heading || tr('bookSearch.originalText')), v2: ((r.exact ? '' : tr('zoteroPick.noteDiffersSlightlyFromSource'))) })
          scrollMarkIntoView(r.mark)
        } else {
          banner.className = 'wd-form-hint wd-fileloc-hint wd-fileloc-miss'
          banner.textContent = tr('zoteroPick.passageWasNotFoundSource')
        }
      }
      const cachedText = S.cache.fileText ? S.cache.fileText[file.id] : undefined
      const textReq = typeof cachedText === 'string'
        ? Promise.resolve(cachedText)
        : fetchFileTextRequest(pid, file.id).then(r => {
            const txt = (r && r.text) || ''
            if (alive()) {
              S.cache.fileText = S.cache.fileText || {}
              S.cache.fileText[file.id] = txt
            }
            return txt
          })
      textReq
        .then(text => { if (alive()) render(text) })
        .catch(e => {
          if (!alive()) return
          banner.className = 'wd-err-text'
          banner.textContent = tr('zoteroPick.failedReadSource', { v1: ((e && e.message ? e.message : String(e))) })
        })
    }