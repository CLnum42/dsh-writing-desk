/* ───────────────────────── 19zq：选择器筛选（颜色 / 章节归属） ─────────────────────────
 * 与 ① 素材页同一口径：颜色取笔记 source.color（与 noteColorOf 一致），章节归属取 usageOf('note', id) 挂接的节点。
 * 只做筛选筹码与候选纯过滤，不修改数据；筛选状态住在 19zm 打开中的选择器闭包里。 */

    /** 候选的显示颜色（hex 小写，无颜色返回空串）。 */
    function assistantPickerCandidateColor(kind, id) {
      if (kind !== 'note' && kind !== 'annotation') return ''
      const n = (S.data.notes || []).find(x => x && String(x.id) === String(id))
      const own = noteColorOf(n).toLowerCase()
      if (own) return own
      const meta = assistantMaterialClientMeta(kind, id).meta
      return String((meta && meta.color) || '').trim().toLowerCase()
    }

    /** 候选的页码（注解 / 笔记，可能为空）。 */
    function assistantPickerCandidatePage(kind, id) {
      if (kind !== 'note' && kind !== 'annotation') return null
      const meta = assistantMaterialClientMeta(kind, id).meta
      if (meta && meta.page != null) return meta.page
      const n = (S.data.notes || []).find(x => x && String(x.id) === String(id))
      const page = n && n.source ? n.source.page : null
      return page == null || page === '' ? null : page
    }

    /** 候选的章节归属（节点 id 列表；未挂任何章节返回空数组）。 */
    function assistantPickerCandidateChapterIds(kind, id) {
      if (kind !== 'note' && kind !== 'annotation') return []
      const ids = usageOf('note', String(id)).map(x => String((x && x.node && x.node.id) || '')).filter(Boolean)
      return [...new Set(ids)]
    }

    function assistantPickerChapterFacetLabel(id) {
      if (id === '__none__') return '未挂章节'
      const hit = findChapter(S.data.outline || [], id)
      const title = hit && hit.node ? String(hit.node.title || '').trim() : ''
      return title || '未命名章节'
    }

    function assistantPickerColorFacetItems(arr) {
      const counts = new Map()
      for (const c of arr) {
        const key = assistantPickerCandidateColor(c.kind, c.id) || 'none'
        counts.set(key, (counts.get(key) || 0) + 1)
      }
      return [...counts].sort((a, b) => (a[0] === 'none' ? 1 : 0) - (b[0] === 'none' ? 1 : 0) || b[1] - a[1] || String(a[0]).localeCompare(String(b[0])))
    }

    function assistantPickerChapterFacetItems(arr) {
      const counts = new Map()
      for (const c of arr) {
        const ids = assistantPickerCandidateChapterIds(c.kind, c.id)
        if (!ids.length) counts.set('__none__', (counts.get('__none__') || 0) + 1)
        else for (const id of ids) counts.set(id, (counts.get(id) || 0) + 1)
      }
      return [...counts].map(([id, count]) => ({ id, count, label: assistantPickerChapterFacetLabel(id) }))
        .sort((a, b) => (a.id === '__none__' ? 1 : 0) - (b.id === '__none__' ? 1 : 0) || b.count - a.count || String(a.label).localeCompare(String(b.label)))
    }

    function assistantPickerFilteredCandidates(arr, colorFilter, chapterFilter) {
      return arr.filter(c => {
        if (colorFilter) {
          const key = assistantPickerCandidateColor(c.kind, c.id) || 'none'
          if (key !== colorFilter) return false
        }
        if (chapterFilter) {
          const ids = assistantPickerCandidateChapterIds(c.kind, c.id)
          if (chapterFilter === '__none__') { if (ids.length) return false }
          else if (!ids.includes(chapterFilter)) return false
        }
        return true
      })
    }

    /** 颜色 / 章节归属两行筛选筹码（出现多个选项时才展示；再点已选筹码取消）。 */
    function assistantPickerFacetRows(arr, colorFilter, chapterFilter, onColor, onChapter) {
      const rows = []
      const colors = assistantPickerColorFacetItems(arr)
      if (colors.length >= 2) {
        rows.push(h('div', { class: 'wd-aw-picker-filters wd-aw-picker-filters-sub', dataset: { awPickerColorFilters: '1' }, role: 'group', 'aria-label': '按颜色筛选' },
          h('span', { class: 'wd-aw-picker-filterlab' }, '颜色'),
          ...colors.map(([key, count]) => {
            const cLabel = key === 'none' ? '无颜色' : noteColorDisplayOf(key)
            return h('button', {
              class: 'wd-aw-picker-filter' + (colorFilter === key ? ' is-on' : ''), type: 'button',
              'aria-pressed': colorFilter === key ? 'true' : 'false', dataset: { awPickerColor: key },
              title: `${cLabel}：${count} 条（点击只看这个颜色）`,
              onClick: () => onColor(colorFilter === key ? '' : key),
            }, key === 'none' ? null : colorSwatch(key, 9), cLabel, h('span', { class: 'wd-aw-picker-fcount' }, String(count)))
          })))
      }
      const chapters = assistantPickerChapterFacetItems(arr)
      if (chapters.length >= 2) {
        rows.push(h('div', { class: 'wd-aw-picker-filters wd-aw-picker-filters-sub', dataset: { awPickerChapterFilters: '1' }, role: 'group', 'aria-label': '按章节归属筛选' },
          h('span', { class: 'wd-aw-picker-filterlab' }, '章节归属'),
          ...chapters.map(ch => h('button', {
            class: 'wd-aw-picker-filter' + (chapterFilter === ch.id ? ' is-on' : ''), type: 'button',
            'aria-pressed': chapterFilter === ch.id ? 'true' : 'false', dataset: { awPickerChapter: ch.id },
            title: `章节归属：${ch.label}（${ch.count} 条）`,
            onClick: () => onChapter(chapterFilter === ch.id ? '' : ch.id),
          }, ch.label, h('span', { class: 'wd-aw-picker-fcount' }, String(ch.count))))))
      }
      return rows
    }
