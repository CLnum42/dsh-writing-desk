/* ============================================================================
 * 19r2-body-cites.js — ④ 全稿右栏「引用」页签（纯客户端派生，无新接口 / 无新存储）
 *
 * 与 19r-body-flow.js 同一个客户端闭包（按文件名序号拼接），可调用其 h / S / bodyFlat 等。
 * 只列出正文里实际写过的 [[cite:key]]：按首次出现顺序编号；缺失 / 未分配置顶提醒；
 * 点击条目跳到正文首次引用处并高亮对应行。
 * ========================================================================== */
    /** 全稿引用清单（纯客户端派生）：按正文首次出现顺序列出实际引用过的文献，缺失 / 未分配置顶。 */
    function buildBodyCitationsModel() {
      const flat = bodyFlat()
      const nums = bodyNums()
      const rawPool = Array.isArray(S.data.refs) ? S.data.refs : []
      const pool = new Map()
      for (const r of rawPool) {
        if (!r || !r.key) continue
        if (r.status === 'missing') { if (!pool.has(r.key)) pool.set(r.key, null); continue }
        pool.set(r.key, r)
      }
      const map = new Map()
      const issueSeen = new Set()
      let issueCount = 0
      let seq = 0
      let totalOccurrences = 0
      for (const x of flat) {
        const node = x.node
        const title = nodeTitle(node, x.depth) || '未命名章节'
        const number = nums.get(node.id)?.number || ''
        const draft = String(node.draft || '')
        const re = /\[\[cite:([^\]]+)\]\]/g
        let m
        while ((m = re.exec(draft))) {
          for (const key of splitCiteKeys(m[1])) {
            if (!key) continue
            seq++
            totalOccurrences++
            let entry = map.get(key)
            if (!entry) {
              const ref = pool.get(key) || null
              entry = {
                key, ref, missing: !ref,
                firstSeq: seq, occurrences: 0, chapters: [],
                firstChapterId: node.id, firstChapterTitle: title,
                unassignedChapters: [],
              }
              map.set(key, entry)
            }
            entry.occurrences++
            let ch = entry.chapters.find(c => c.id === node.id)
            if (!ch) { ch = { id: node.id, title, number, count: 0 }; entry.chapters.push(ch) }
            ch.count++
            const limited = Array.isArray(node.refKeys) && node.refKeys.length > 0
            const reason = !entry.ref ? 'missing' : (limited && !node.refKeys.includes(key) ? 'unassigned' : '')
            if (!reason) continue
            const sig = `${node.id}|${key}|${reason}`
            if (!issueSeen.has(sig)) { issueSeen.add(sig); issueCount++ }
            if (reason === 'unassigned' && !entry.unassignedChapters.some(c => c.id === node.id)) {
              entry.unassignedChapters.push({ id: node.id, title })
            }
          }
        }
      }
      const entries = Array.from(map.values())
      const rank = e => e.missing ? 0 : e.unassignedChapters.length ? 1 : 2
      entries.sort((a, b) => rank(a) - rank(b) || a.firstSeq - b.firstSeq)
      return { entries, totalRefs: entries.length, totalOccurrences, issueCount }
    }

    /** 全稿右栏「引用」页：只列正文实际引用过的文献；点击条目跳到正文首次引用处并高亮。 */
    function buildBodyCitationsBody() {
      const model = buildBodyCitationsModel()
      const head = h('div', { class: 'wd-cite-summary' },
        h('span', { class: 'wd-cite-summary-t' }, `全稿共引 ${model.totalRefs} 篇 · ${model.totalOccurrences} 处引用 · ${model.issueCount} 处需处理`),
        h('span', { class: 'grow' }),
        h('button', {
          class: 'wd-linkbtn wd-cite-poolbtn', type: 'button', title: '打开 ① 素材的「文献」页管理文献池',
          onClick: () => openMaterialRefsView(),
        }, '文献池'),
      )
      const hint = h('div', { class: 'wd-side-hint' }, '只列正文实际引用的文献，按首次出现顺序排列；点任意一条跳到正文首次引用位置。')
      if (!model.entries.length) {
        return [head, hint, emptyState({ compact: true, icon: 'book', title: '全稿还没有引用文献', hint: '在正文输入 [[ 或 @ 选择要引用的文献，引用清单会自动列在这里。' })]
      }
      const rows = model.entries.map((e, i) => {
        const ref = e.ref || {}
        const authors = e.missing ? '未收录到文献池' : refAuthorsLine(ref)
        const meta = e.missing
          ? `引用键 ${e.key} · ${authors}`
          : `${authors}${ref.publication ? ' · ' + ref.publication : ''}`
        const chaps = e.chapters.map(c => `${c.number ? c.number + ' ' : ''}${c.title}`).join('、')
        const need = e.missing || e.unassignedChapters.length > 0
        return h('button', {
          class: 'wd-cite-row' + (e.missing ? ' is-missing' : e.unassignedChapters.length ? ' is-unassigned' : ''),
          type: 'button', dataset: { citeKey: e.key, citeIndex: String(i + 1) },
          title: `跳到正文首次引用位置（${e.firstChapterTitle || '章节'}）`,
          onClick: () => { bodyJumpToCiteIssue({ chapterId: e.firstChapterId, key: e.key }) },
        },
          h('span', { class: 'wd-cite-no' }, String(i + 1)),
          h('span', { class: 'wd-cite-main' },
            h('span', { class: 'wd-cite-titleline' },
              h('span', { class: 'wd-cite-title' }, e.missing ? `未收录文献：${e.key}` : (ref.title || e.key)),
              e.missing ? h('span', { class: 'wd-cite-badge is-missing' }, '文献池缺失') : null,
              e.unassignedChapters.length ? h('span', { class: 'wd-cite-badge is-unassigned', title: '这些章节限定了可引文献，但未把这篇加入范围' }, `${e.unassignedChapters.length} 章未分配`) : null,
            ),
            h('span', { class: 'wd-cite-meta' }, meta),
            h('span', { class: 'wd-cite-chapters' },
              h('span', { class: 'wd-cite-chapnames' }, chaps),
              h('span', { class: 'wd-cite-count' }, `共 ${e.occurrences} 处`),
            ),
          ),
          h('span', { class: 'wd-cite-go' + (need ? ' is-need' : '') }, ic('right', 11)),
        )
      })
      return [head, hint, h('div', { class: 'wd-cite-list' }, rows)]
    }
