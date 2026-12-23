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
      const convertBtn = h('button', {
        class: 'wd-btn wd-btn-sm wd-btn-primary wd-anno-convert',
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

      // 头部合并：返回 / 文献胶囊 / 更新时间挂进外层面板头那一行（没有宿主时退回旧的内层头部）
      const headNodes = [
        h('button', { class: 'wd-iconbtn wd-lib-detail-back', title: '返回' + (backLabel || '全部批注'), 'aria-label': '返回' + (backLabel || '全部批注'), onClick: () => backFn() }, ic('left', 14)),
        h('div', { class: 'wd-note-headmeta' },
          workEl,
          note.updatedAt ? h('span', { class: 'wd-note-updated', title: '最近更新：' + fmtTime(note.updatedAt) }, fmtDayShort(note.updatedAt) || '今天') : null,
        ),
      ]
      if (headHost) appendChildren(headHost, headNodes)
      const headRow = headHost ? null : h('div', { class: 'wd-lib-detail-head wd-anno-head' }, ...headNodes,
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
            '这是 Zotero 里的原始阅读痕迹，不是你的写作笔记。转为笔记后，这段原文会作为引文带入，你可以接着写下自己的判断。'),
          prom ? h('div', { class: 'wd-anno-promoted-hint' },
            h('span', null, '已提炼为笔记：'),
            h('button', {
              class: 'wd-linkbtn', title: '打开这条笔记继续写',
              onClick: () => openLibDetail('note', prom.id),
            }, prom.title || '未命名笔记'),
          ) : null,
        ),
        h('div', { class: 'wd-lib-detail-foot wd-anno-foot' },
          // 与笔记 / 文献卡片统一：主动作在左，「在 Zotero 中打开」这类外部打开固定在右侧
          convertBtn,
          h('span', { class: 'grow' }),
          zoteroOpenBtn({ kind: 'note', id: note.id, label: '在 Zotero 中打开', title: '在 Zotero 中打开这条批注（跳到原文所在位置）', className: 'wd-zlink-lg wd-anno-open-btn' }),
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
      const headRow = headHost ? null : h('div', { class: 'wd-lib-detail-head' },
        h('div', { class: 'wd-lib-detail-title' }, '文献详情'),
        h('button', { class: 'wd-iconbtn', title: '关闭（Esc）', 'aria-label': '关闭文献详情', onClick: () => backFn() }, ic('close', 14)),
      )
      // 合并两层头部后：返回按钮挂进外层面板头（窄栏 / 大纲右栏显示，宽栏由清单切走或 Esc）
      if (headHost) {
        headHost.appendChild(h('button', { class: 'wd-iconbtn wd-lib-detail-back', type: 'button', title: '返回' + (backLabel || '列表'), 'aria-label': '返回' + (backLabel || '列表'), onClick: () => backFn() }, ic('left', 14)))
      }
      return h('div', { class: 'wd-lib-detail', 'data-detail-kind': 'ref' },
        headRow,
        h('div', { class: 'wd-lib-detail-body wd-refdetail' },
          ref.status === 'leftProject' ? h('div', { class: 'wd-form-hint', title: '文献仍在 Zotero，只是不在本项目绑定的集合中' }, '已移出项目集合：仍在你的 Zotero 文献库里，记录保留、引用不受影响；移回集合后下次同步自动恢复。') : null,
          ref.status === 'missing' ? h('div', { class: 'wd-form-hint', style: { color: 'var(--wd-error)' } }, '已不在 Zotero：Zotero 里已查不到这条文献（可能已移入回收站或删除）。记录与引用都保留，引用检查会提示；恢复条目后下次同步自动恢复。') : null,
          ovFields.length ? h('div', { class: 'wd-form-hint' }, '本地已修正：' + ovFields.map(f => REF_OVERRIDE_LABELS[f] || f).join('、') + '。引用与导出以修正值为准，Zotero 原值保留，可在「修正引用字段」里留空恢复。') : null,
          ref.attachmentChangedAt ? h('div', { class: 'wd-form-hint' }, '附件已变更：' + (({ replaced: 'PDF 附件已更换。旧批注的「在 Zotero 中打开」会改为打开文献条目并提示；建议在笔记同步面板核验已导入的批注。', removed: '有附件被移除。旧批注的打开链接可能改为打开文献条目，请核对。', modified: '附件大小或类型有变，可能已重新识别或增删页；已导入的批注页码可能偏移，请核对（截图照旧保留）。', added: '新增了附件；已导入的批注与截图不受影响。' })[ref.attachmentChangeKind] || '附件有变化，请核对批注与附件位置。')) : null,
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
          h('button', { class: 'wd-btn wd-btn-sm', type: 'button', title: '修正这篇文献在写作台里的引用字段（不会写回 Zotero）', onClick: () => openRefOverrideModal(ref) }, ic('pen', 13), ovFields.length ? `修正引用字段（${ovFields.length}）` : '修正引用字段'),
          h('span', { class: 'grow' }),
          zoteroOpenBtn({ kind: 'ref', id: ref.key, label: '在 Zotero 中打开', title: '在 Zotero 中打开这篇文献', className: 'wd-zlink-lg' }),
        ),
      )
    }
