    function renderAnnotationDetail(backLabel = '全部批注', noteArg = null, headHost = null, onBack = null) {
      const backFn = typeof onBack === 'function' ? onBack : closeLibDetail
      const d = S.ui.libDetail
      const note = noteArg || (d && d.id ? (S.data.notes || []).find(n => n.id === d.id) : null)
      if (!note) return null
      const color = noteColorOf(note)
      const page = annoPageOf(note)
      const typeLabel = annoTypeLabelOf(annoTypeOf(note))
      const work = annoWorkLabel(note)
      const quote = noteReadableText(noteText(note))
      const prom = promotedNoteOfAnnotation(note.id)
      const targetHit = (() => { try { return findChapter(S.data.outline, S.ui.selectedChapterId) } catch { return null } })()
      const targetTitle = targetHit ? String(targetHit.node.title || '').trim() : ''
      const insertExcerptBtn = h('button', {
        class: 'wd-btn wd-btn-sm wd-btn-primary wd-anno-excerpt-insert',
        title: targetTitle
          ? `把这段摘录连同文献引用与页码插入到「${targetTitle}」正文，插入后可继续写评论（⌘Z 可撤销）`
          : '把这段摘录连同文献引用与页码插入当前章节正文；请先在 ② 大纲或 ③ 章节里选中要插入的章节',
        dataset: { action: 'insert-annotation-excerpt' },
        onClick: () => { insertAnnotationExcerpt(note.id, { goToChapter: true }) },
      }, ic('insert', 13), '插入为摘录')
      const convertBtn = h('button', {
        class: 'wd-btn wd-btn-sm wd-anno-convert',
        title: prom
          ? `已经提炼成笔记「${prom.title || '未命名笔记'}」；点击打开它继续写`
          : '新建一条自己的笔记：带入这段原文、来源和页码，并留出「我的判断」供你写作',
        dataset: { action: 'convert-annotation' },
        onClick: async () => {
          if (convertBtn.disabled) return
          convertBtn.disabled = true
          const ok = await convertAnnotationToNote(note.id)
          if (!ok) convertBtn.disabled = false
        },
      }, ic('note', 13), prom ? '打开已提炼的笔记' : '转为笔记')

      // P8：批注右栏头部与笔记右栏同构——文献胶囊就是「在 Zotero 中打开这篇文献」的统一入口（书 + 文献名 + ↗）
      const itemKey = (note.source && note.source.itemKey) || ''
      const workEl = itemKey
        ? zoteroOpenBtn({ kind: 'ref', id: itemKey, label: work, title: '在 Zotero 中打开这篇文献：' + work, className: 'wd-anno-worklink' })
        : h('span', { class: 'wd-anno-detail-work', title: work }, work)

      const meta = h('div', { class: 'wd-note-meta wd-anno-meta' },
        h('span', { class: 'wd-badge wd-badge-accent' }, 'Zotero 批注'),
        h('span', { class: 'wd-badge' }, typeLabel),
        page ? h('span', { class: 'wd-badge' }, `p.${page}`) : null,
        color ? h('span', { class: 'wd-note-tag wd-anno-color-chip' }, colorSwatch(color, 9), colorLabel(color)) : null,
        (note.tags || []).map(t => h('span', { class: 'wd-note-tag' }, '#' + t)),
      )

      // 头部合并：文献胶囊 / 更新时间挂进外层面板头那一行（返回已并入外层栏头标题；没有宿主时退回旧的内层头部）
      const headNodes = [
        h('div', { class: 'wd-note-headmeta' },
          workEl,
          note.updatedAt ? h('span', { class: 'wd-note-updated', title: '最近更新：' + fmtTime(note.updatedAt) }, fmtDayShort(note.updatedAt) || '今天') : null,
        ),
        materialAskButton('annotation', note.id, '就这条问助手：打开助手并把这条批注放进「仅这一轮」'),
      ]
      if (headHost) appendChildren(headHost, headNodes)
      const headRow = headHost ? null : h('div', { class: 'wd-lib-detail-head wd-anno-head' },
        renderPaneTitleBack(backLabel || '批注', () => backFn()),
        ...headNodes,
        h('button', { class: 'wd-iconbtn wd-note-close-btn', title: '关闭（Esc）', 'aria-label': '关闭批注', onClick: () => backFn() }, ic('close', 14)),
      )

      return h('div', { class: 'wd-lib-detail wd-anno-detail', 'data-detail-kind': 'annotation', dataset: { annoId: note.id } },
        headRow,
        h('div', { class: 'wd-lib-detail-body col wd-anno-detail-body' },
          meta,
          h('div', {
            class: 'wd-anno-quote',
            style: { borderLeftColor: color || 'var(--wd-border)' },
          }, quote || '（这条批注没有文字内容）'),
          h('div', { class: 'wd-form-hint wd-anno-detail-hint' },
            'Zotero 原始阅读痕迹，不是写作笔记；插入为摘录会连同引用与页码进入正文，转为笔记适合展开自己的判断。'),
          prom ? h('div', { class: 'wd-anno-promoted-hint' },
            h('span', null, '已提炼为笔记：'),
            h('button', {
              class: 'wd-linkbtn', title: '打开这条笔记继续写',
              onClick: () => openLibDetail('note', prom.id),
            }, prom.title || '未命名笔记'),
          ) : null,
        ),
        h('div', { class: 'wd-lib-detail-foot wd-anno-foot' },
          // 与笔记 / 文献卡片统一：主动作在左（默认插入摘录），「在 Zotero 中打开」这类外部打开固定在右侧
          insertExcerptBtn,
          convertBtn,
          h('span', { class: 'grow' }),
          zoteroOpenBtn({ kind: 'note', id: note.id, label: '在 Zotero 中打开', title: '在 Zotero 中打开这条批注', className: 'wd-zlink-lg wd-anno-open-btn' }),
        ),
      )
    }

    /* —— 文献：右侧详情 —— */

    function renderRefDetail(refKey, backLabel = '列表', headHost = null, onBack = null) {
      const backFn = typeof onBack === 'function' ? onBack : closeLibDetail
      const ref = S.data.refs.find(r => r.key === refKey)
      if (!ref) { S.ui.libDetail = null; return null }
      const authors = (ref.creators || []).map(refCreatorDisplayLine).filter(Boolean).join('; ')
      const row = (k, v) => (v ? h('div', { class: 'row' }, h('span', { class: 'k' }, k), String(v)) : null)
      const nodes = refTreeNodes()
      const collPaths = (Array.isArray(ref.collectionKeys) ? ref.collectionKeys : []).map(k => refCollectionPath(k, nodes)).filter(Boolean)
      const ovFields = ref.localOverrides ? Object.keys(ref.localOverrides) : []
      // 返回已并入外层面板头标题（renderPaneHeader onTitleClick），这里不再另设返回箭头；没有宿主时退回内层头部
      const headRow = headHost ? null : h('div', { class: 'wd-lib-detail-head' },
        renderPaneTitleBack(backLabel || '列表', () => backFn()),
        h('button', { class: 'wd-iconbtn', title: '关闭（Esc）', 'aria-label': '关闭文献详情', onClick: () => backFn() }, ic('close', 14)),
      )
      return h('div', { class: 'wd-lib-detail', 'data-detail-kind': 'ref' },
        headRow,
        h('div', { class: 'wd-lib-detail-body wd-refdetail' },
          ref.status === 'leftProject' ? h('div', { class: 'wd-form-hint', title: '文献仍在 Zotero，只是不在本项目绑定的集合中' }, '已移出项目集合；记录与引用保留，移回后下次同步自动恢复。') : null,
          ref.status === 'missing' ? h('div', { class: 'wd-form-hint', style: { color: 'var(--wd-error)' } }, 'Zotero 里已查不到；记录与引用保留，恢复条目后下次同步自动恢复。') : null,
          ovFields.length ? h('div', { class: 'wd-form-hint' }, '本地已修正：' + ovFields.map(f => REF_OVERRIDE_LABELS[f] || f).join('、') + '；引用与导出以修正值为准，清空可恢复。') : null,
          ref.attachmentChangedAt ? h('div', { class: 'wd-form-hint' }, '附件已变更：' + (({ replaced: 'PDF 附件已更换；旧批注打开定位可能失效，建议核验已导入批注。', removed: '附件已移除；旧批注的打开链接可能失效，请核对。', modified: '附件有变，已导入批注的页码可能偏移，请核对。', added: '新增了附件；已导入的批注与截图不受影响。' })[ref.attachmentChangeKind] || '附件有变化，请核对批注位置。')) : null,
          row('标题：', ref.title),
          row('作者：', authors),
          row('年份：', fmtRefDate(ref.date)),
          row('来源：', ref.publication || ref.publisher),
          row('卷期页：', [ref.volume, ref.issue, ref.pages].filter(Boolean).join(' / ')),
          row('类型：', refTypeLabel(ref.itemType)),
          row('DOI：', ref.DOI),
          row('Zotero 键：', ref.key),
          row('所属集合：', collPaths.join('；')),
          row('标签：', (ref.tags || []).join('；')),
          ref.abstractNote ? h('div', { class: 'row', style: { marginTop: '8px' } }, h('span', { class: 'k' }, '摘要：'), h('div', null, ref.abstractNote)) : null,
        ),
        h('div', { class: 'wd-lib-detail-foot' },
          materialAskButton('ref', ref.key, '就这篇文献问助手：打开助手并把文献题名与摘要放进「仅这一轮」'),
          h('button', { class: 'wd-btn wd-btn-sm', type: 'button', title: '修正这篇文献在写作台里的引用字段（不会写回 Zotero）', onClick: () => openRefOverrideModal(ref) }, ic('pen', 13), ovFields.length ? `修正引用字段（${ovFields.length}）` : '修正引用字段'),
          h('span', { class: 'grow' }),
          zoteroOpenBtn({ kind: 'ref', id: ref.key, label: '在 Zotero 中打开', title: '在 Zotero 中打开这篇文献', className: 'wd-zlink-lg' }),
        ),
      )
    }
