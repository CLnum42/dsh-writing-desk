    /** 列表渲染后把可见的前 N 条 Zotero 笔记排队预取（每屏最多 24 条，串行限流 2）。 */
    function prefetchNoteZoteroMediaList(notes, limit = 24) {
      if (!Array.isArray(notes) || !S.data.project) return
      let queued = 0
      for (const note of notes) {
        if (queued >= limit) break
        if (!noteWantsZoteroMedia(note)) continue
        prefetchNoteZoteroMedia(note)
        queued++
      }
    }

    function zoteroShotUrl(im) {
      return `${BASE}/projects/${S.data.project.id}/zotero-image?key=${encodeURIComponent(im.key || '')}&att=${encodeURIComponent(im.att || '')}`
    }

    function zoteroShotCaption(im, i, total) {
      return (im && im.page ? tr('lib.detail.shotPageIndex', { page: im.page, i: i + 1, total }) : tr('lib.detail.shotIndexPlain', { i: i + 1, total }))
    }

    function openZoteroShotModal(images, startIndex, note) {
      const okShots = (images || []).filter(im => im && im.exists)
      if (!okShots.length) return
      const startIdx = Math.max(0, okShots.findIndex(im => im.index === (images[startIndex] || {}).index))
      let idx = startIdx
      const host = h('div', { class: 'wd-shotview' })
      const footJump = h('span', { class: 'wd-shotview-foot' })
      const paint = () => {
        const im = okShots[idx]
        host.innerHTML = ''
        host.appendChild(h('div', { class: 'wd-shotview-frame' },
          h('img', { class: 'wd-shotview-img', src: zoteroShotUrl(im), alt: zoteroShotCaption(im, idx, okShots.length), draggable: 'false' }),
        ))
        host.appendChild(h('div', { class: 'wd-shotview-meta' },
          h('span', { class: 'wd-shotview-cap' }, zoteroShotCaption(im, idx, okShots.length)),
          h('span', { class: 'grow' }),
          okShots.length > 1 ? h('span', { class: 'wd-shotview-nav' },
            h('button', { class: 'wd-btn wd-btn-sm', type: 'button', title: tr('lib.detail.previous'), 'aria-label': tr('lib.detail.previousScreenshot'), onClick: () => { idx = (idx - 1 + okShots.length) % okShots.length; paint() } }, tr('lib.detail.prev')),
            h('span', { class: 'wd-shotview-count' }, `${idx + 1} / ${okShots.length}`),
            h('button', { class: 'wd-btn wd-btn-sm', type: 'button', title: tr('lib.detail.next'), 'aria-label': tr('lib.detail.nextScreenshot'), onClick: () => { idx = (idx + 1) % okShots.length; paint() } }, tr('lib.detail.next2')),
          ) : null,
        ))
        // 页脚胶囊跟着当前这张图走：有 zotero:// 定位链接就直达该截图所在页 / 批注，否则退回打开这条笔记
        if (footJump) {
          footJump.innerHTML = ''
          if (im && im.url) {
            const label = im.page ? tr('lib.detail.openZoteroPageN', { page: im.page }) : tr('lib.detail.openThisScreenshotPageZotero')
            footJump.appendChild(zoteroOpenBtn({ kind: 'url', id: im.url, label, title: tr('lib.detail.openThisScreenshotSourceZotero'), className: 'wd-zlink-lg' }))
          } else if (note && note.id) {
            footJump.appendChild(zoteroOpenBtn({ kind: 'note', id: note.id, label: tr('lib.detail.openThisNoteZotero'), title: tr('lib.detail.openThisZoteroNoteAnnotation'), className: 'wd-zlink-lg' }))
          }
        }
      }
      paint()
      // 批次 11：把当前这张截图按需固化到项目文件库并插入当前章节正文（插入时才复制原图，平时仍走实时路由）
      const insertBtn = h('button', {
        class: 'wd-btn wd-btn-sm wd-btn-primary wd-shotview-insert',
        type: 'button',
        title: tr('lib.detail.storeProjectInsertIntoThis'),
        onClick: async () => {
          if (insertBtn.disabled) return
          insertBtn.disabled = true
          try { await insertZoteroShotIntoChapter(okShots[idx], note, { handle: richHandleForMaterial(currentChapterForLink()) }) } finally { insertBtn.disabled = false }
        },
      }, ic('image', 13), tr('lib.detail.insertIntoText'))
      showModal({
        title: tr('lib.detail.zoteroScreenshot'),
        width: 760,
        content: host,
        footer: [
          footJump,
          insertBtn,
          h('span', { class: 'grow' }),
          h('span', { class: 'wd-form-hint' }, tr('lib.detail.escClose')),
        ],
      })
    }

    function paintNoteShots(host, data, note) {
      const images = data && Array.isArray(data.images) ? data.images : []
      host.innerHTML = ''
      if (!images.length) return
      const okCount = images.filter(im => im && im.exists).length
      const row = h('div', { class: 'wd-note-shots-row' })
      images.forEach((im, i) => {
        const cap = zoteroShotCaption(im, i, images.length)
        if (im && im.exists) {
          row.appendChild(h('button', {
            class: 'wd-shot',
            type: 'button',
            draggable: 'false',
            title: (tr('lib.detail.clickEnlarge') + (cap)),
            'aria-label': (tr('lib.detail.viewLarge') + (cap)),
            onClick: () => openZoteroShotModal(images, i, note),
          },
            h('img', { src: zoteroShotUrl(im), alt: cap, loading: 'lazy', draggable: 'false' }),
            h('span', { class: 'wd-shot-zoom', 'aria-hidden': 'true' }, tr('lib.detail.viewLarge2')),
            im.page ? h('span', { class: 'wd-shot-page' }, 'p.' + im.page) : null,
          ))
        } else {
          row.appendChild(h('div', { class: 'wd-shot is-missing', title: tr('lib.detail.screenshotNotFoundLocalZotero') },
            ic('image', 16),
            h('span', null, (im && im.page ? (tr('lib.detail.p') + (im.page) + tr('lib.detail.notFound')) : (tr('lib.detail.screenshotNotFound')))),
          ))
        }
      })
      host.appendChild(h('section', { class: 'wd-note-shots', 'aria-label': tr('lib.detail.zoteroScreenshot') },
        h('div', { class: 'wd-note-shots-head' },
          h('span', { class: 'wd-shots-label' }, ic('image', 12), (tr('lib.detail.zoteroShotsTotal', { n: images.length }))),
          h('span', { class: 'wd-shots-hint' }, (((okCount < images.length ? tr('lib.detail.shotsMissingSep', { n: images.length - okCount }) : tr('lib.detail.sourceOrder'))) + tr('lib.detail.clickEnlarge2'))),
        ),
        row,
      ))
    }

    function openNoteRefsModal(refs, note) {
      if (!refs || !refs.length) return
      const list = h('div', { class: 'wd-note-refs-list' })
      for (const r of refs) {
        const label = r.label || tr('lib.detail.zoteroNotesCitingThisNote')
        list.appendChild(h('button', {
          class: 'wd-zref',
          type: 'button',
          title: tr('lib.detail.openZotero', { label: (label) }),
          'aria-label': tr('lib.detail.openZotero', { label: (label) }),
          onClick: e => {
            if (e && e.stopPropagation) e.stopPropagation()
            openExternal('url', r.url)
            closeModal()
          },
        }, ic('link', 12), h('span', { class: 'wd-zref-t' }, label), ic('external', 11)))
      }
      showModal({
        title: (tr('lib.detail.referenced', { v: (refs.length) })),
        width: 560,
        content: h('div', { class: 'wd-note-refs-modal' },
          h('div', { class: 'wd-note-refs-lead' }, ic('link', 12), h('span', null, tr('lib.detail.zoteroNotesCitingThisNote'))),
          list,
        ),
        footer: [
          (note && note.source && note.source.kind === 'zotero-note')
            ? zoteroOpenBtn({ kind: 'note', id: note.id, label: tr('lib.detail.openThisNoteZotero'), title: tr('lib.detail.openThisZoteroNoteZotero'), className: 'wd-zlink' })
            : h('span', { class: 'grow' }),
          h('span', { class: 'grow' }),
          h('span', { class: 'wd-form-hint' }, tr('lib.detail.escClose')),
        ],
      })
    }

    /** 被引用于（Zotero 回链）不再常驻正文下方：有回链时只在头部放一枚「链环 + 条数」图标按钮，点开弹窗查看。 */
    function paintNoteRefs(host, data, note) {
      const refs = data && Array.isArray(data.referred) ? data.referred : []
      host.innerHTML = ''
      if (!refs.length) return
      host.appendChild(h('button', {
        class: 'wd-iconbtn wd-note-refs-btn',
        type: 'button',
        title: (tr('lib.detail.zoteroBacklinksClickView', { v: (refs.length) })),
        'aria-label': (tr('lib.detail.zoteroBacklinks', { v: (refs.length) })),
        'aria-haspopup': 'dialog',
        onClick: e => { if (e && e.stopPropagation) e.stopPropagation(); openNoteRefsModal(refs, note) },
      }, ic('link', 13), h('span', { class: 'wd-note-refs-n' }, String(refs.length))))
    }

    /** 把 Zotero 媒体数据交给编辑器：截图原位显示在 [图片批注] 占位处、引文变成回链；
     *  正文里找不到占位符的截图仍在编辑器上方兜底显示。富文本不可用时返回 false（走纯文本退路）。 */
    function syncNoteZoteroInline(st, note, data, shotsHost) {
      const ed = st && st._richEditor
      if (!ed || typeof ed.setNoteZotero !== 'function') return false
      try { ed.setNoteZotero(data) } catch { /* ignore */ }
      try {
        const plan = planZoteroNoteInline(ed.getDoc(), data)
        const leftovers = (plan.leftoverImages || []).map(i => (data.images || [])[i]).filter(Boolean)
        if (shotsHost) {
          shotsHost.innerHTML = ''
          if (leftovers.length) paintNoteShots(shotsHost, { images: leftovers }, note)
        }
      } catch { /* ignore */ }
      return true
    }

    /* ── P2：笔记本地自动修订历史（节流 + 去重，恢复前自动留档） ── */
    function openNoteHistoryModal(noteId) {
      return openRevisionHistoryModal({
        id: noteId,
        title: tr('lib.detail.noteRevisionHistory'),
        subtitle: tr('lib.detail.revisionIsKeptBeforeEach'),
        emptyHint: tr('lib.detail.noRevisionsYetCopyIs'),
        emptyText: tr('lib.note.emptyNote'),
        loadFailText: tr('lib.detail.failedLoadRevisionHistory'),
        confirmTitle: tr('lib.detail.restoreNoteThisRevision'),
        confirmMessage: entry => tr('lib.detail.restoreNoteConfirmMsg', { time: fmtTime(entry.savedAt), title: entry.title || tr('lib.zotero.untitledNoteName') }),
        // 详情里有防抖窗口内未落盘的草稿：打开前 / 恢复前都先保存，失败则中止恢复，避免草稿被旧版本静默覆盖
        beforeOpen: () => flushLibDetailNote(),
        beforeRestore: () => flushLibDetailNote(),
        fetchList: fetchNoteHistoryListRequest,
        fetchEntry: fetchNoteHistoryEntryRequest,
        restore: restoreNoteHistoryRequest,
        entryTitle: entry => entry.title || tr('lib.note.untitledNote'),
        detailTitle: data => data.title || tr('lib.note.untitledNote'),
        listMeta: entry => (entry.wordCount != null ? tr('lib.detail.wordsSuffixMeta', { n: entry.wordCount }) : ''),
        detailMeta: data => (Array.isArray(data.tags) && data.tags.length ? tr('lib.detail.tagsSuffixMeta', { tags: data.tags.join(tr('lib.ref.listSep')) }) : ''),
        detailBody: data => data.content != null && data.content !== '' ? data.content : (() => { try { return data.doc ? richDocToMarkdown(data.doc) : '' } catch { return '' } })(),
        onRestored: r => {
          const note = r && r.note
          if (!note) return
          addNoteSummary(note, { merge: true })
          // 历史版本若没有富文本 doc，合并时必须清掉摘要里上一版的 doc，
          // 否则 syncLibDetailState 会优先用旧 doc，编辑器仍显示恢复前内容。
          if (!note.doc) {
            const stored = (S.data.notes || []).find(x => x.id === noteId)
            if (stored) { delete stored.doc; delete stored.docVersion }
          }
          if (S.cache && S.cache.noteFull) delete S.cache.noteFull[noteId]
          if (S.ui.libDetail && S.ui.libDetail.kind === 'note' && S.ui.libDetail.id === noteId) {
            resetLibDetail()
            syncLibDetailState()
            refreshMaterialViews()
          } else {
            refreshMaterialViews()
          }
        },
      })
    }

    function hookNoteZoteroMedia(st, note, shotsHost, refsHost) {
      const apply = data => {
        if (!data || S.transient.libDetailState !== st) return
        try {
          st._zmedia = data
          const inline = syncNoteZoteroInline(st, note, data, shotsHost)
          if (!inline && shotsHost && (data.images || []).length) paintNoteShots(shotsHost, data, note)
          if (refsHost && (data.referred || []).length) paintNoteRefs(refsHost, data, note)
        } catch { /* ignore */ }
      }
      // 已在列表预取过的：数据就在内存里，等编辑器挂载的同一轮宏任务里直接画出来（不产生网络等待）
      const cached = noteZoteroMediaCached(note)
      if (cached) { setTimeout(() => apply(cached), 0); return }
      fetchNoteZoteroMedia(st.id, (note && note.updatedAt) || '').then(apply)
    }
