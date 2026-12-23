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
      return `Zotero 截图${im && im.page ? ` · 第 ${im.page} 页` : ''}（${i + 1}/${total}）`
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
            h('button', { class: 'wd-btn wd-btn-sm', type: 'button', title: '上一张', 'aria-label': '上一张截图', onClick: () => { idx = (idx - 1 + okShots.length) % okShots.length; paint() } }, '‹ 上一张'),
            h('span', { class: 'wd-shotview-count' }, `${idx + 1} / ${okShots.length}`),
            h('button', { class: 'wd-btn wd-btn-sm', type: 'button', title: '下一张', 'aria-label': '下一张截图', onClick: () => { idx = (idx + 1) % okShots.length; paint() } }, '下一张 ›'),
          ) : null,
        ))
        // 页脚胶囊跟着当前这张图走：有 zotero:// 定位链接就直达该截图所在页 / 批注，否则退回打开这条笔记
        if (footJump) {
          footJump.innerHTML = ''
          if (im && im.url) {
            const label = im.page ? `在 Zotero 中打开第 ${im.page} 页` : '在 Zotero 中打开这页截图'
            footJump.appendChild(zoteroOpenBtn({ kind: 'url', id: im.url, label, title: '在 Zotero 中打开这张截图对应的原文位置（页码 + 批注）', className: 'wd-zlink-lg' }))
          } else if (note && note.id) {
            footJump.appendChild(zoteroOpenBtn({ kind: 'note', id: note.id, label: '在 Zotero 中打开这条笔记', title: '在 Zotero 中打开这条 Zotero 笔记 / 批注', className: 'wd-zlink-lg' }))
          }
        }
      }
      paint()
      // 批次 11：把当前这张截图按需固化到项目文件库并插入当前章节正文（插入时才复制原图，平时仍走实时路由）
      const insertBtn = h('button', {
        class: 'wd-btn wd-btn-sm wd-btn-primary wd-shotview-insert',
        type: 'button',
        title: '把当前这张截图固化到项目文件库，并插入当前章节正文（正文编辑器打开时插在光标处，否则追加到本章末尾）',
        onClick: async () => {
          if (insertBtn.disabled) return
          insertBtn.disabled = true
          try { await insertZoteroShotIntoChapter(okShots[idx], note, { handle: richHandleForMaterial(currentChapterForLink()) }) } finally { insertBtn.disabled = false }
        },
      }, ic('image', 13), '插入到正文')
      showModal({
        title: 'Zotero 截图',
        width: 760,
        content: host,
        footer: [
          footJump,
          insertBtn,
          h('span', { class: 'grow' }),
          h('span', { class: 'wd-form-hint' }, 'Esc 关闭'),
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
            title: '点击看大图：' + cap,
            'aria-label': '查看大图：' + cap,
            onClick: () => openZoteroShotModal(images, i, note),
          },
            h('img', { src: zoteroShotUrl(im), alt: cap, loading: 'lazy', draggable: 'false' }),
            h('span', { class: 'wd-shot-zoom', 'aria-hidden': 'true' }, '看大图'),
            im.page ? h('span', { class: 'wd-shot-page' }, 'p.' + im.page) : null,
          ))
        } else {
          row.appendChild(h('div', { class: 'wd-shot is-missing', title: '本机 Zotero 数据目录里找不到这张截图；可在 Zotero 中打开查看' },
            ic('image', 16),
            h('span', null, im && im.page ? 'p.' + im.page + ' 未找到' : '截图未找到'),
          ))
        }
      })
      host.appendChild(h('section', { class: 'wd-note-shots', 'aria-label': 'Zotero 截图' },
        h('div', { class: 'wd-note-shots-head' },
          h('span', { class: 'wd-shots-label' }, ic('image', 12), `Zotero 截图 · ${images.length} 张`),
          h('span', { class: 'wd-shots-hint' }, (okCount < images.length ? `${images.length - okCount} 张未找到 · ` : '按原文顺序 · ') + '点开看大图'),
        ),
        row,
      ))
    }

    function openNoteRefsModal(refs, note) {
      if (!refs || !refs.length) return
      const list = h('div', { class: 'wd-note-refs-list' })
      for (const r of refs) {
        const label = r.label || '引用了这条笔记的 Zotero 笔记'
        list.appendChild(h('button', {
          class: 'wd-zref',
          type: 'button',
          title: '在 Zotero 中打开：' + label,
          'aria-label': '在 Zotero 中打开：' + label,
          onClick: e => {
            if (e && e.stopPropagation) e.stopPropagation()
            openExternal('url', r.url)
            closeModal()
          },
        }, ic('link', 12), h('span', { class: 'wd-zref-t' }, label), ic('external', 11)))
      }
      showModal({
        title: `被引用于（${refs.length}）`,
        width: 560,
        content: h('div', { class: 'wd-note-refs-modal' },
          h('div', { class: 'wd-note-refs-lead' }, ic('link', 12), h('span', null, '引用了这条笔记的 Zotero 笔记 · 点击在 Zotero 中打开对应位置')),
          list,
        ),
        footer: [
          (note && note.source && note.source.kind === 'zotero-note')
            ? zoteroOpenBtn({ kind: 'note', id: note.id, label: '在 Zotero 中打开这条笔记', title: '在 Zotero 中打开这条 Zotero 笔记', className: 'wd-zlink' })
            : h('span', { class: 'grow' }),
          h('span', { class: 'grow' }),
          h('span', { class: 'wd-form-hint' }, 'Esc 关闭'),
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
        title: `被引用于：${refs.length} 条 Zotero 回链（点击查看）`,
        'aria-label': `被引用于：${refs.length} 条 Zotero 回链`,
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
    function historyReasonLabel(reason) {
      return ({ 'before-edit': '修改前', 'before-restore': '恢复前留档', auto: '自动保存' })[reason] || reason || '自动'
    }

    async function openNoteHistoryModal(noteId) {
      const pid = S.data.project && S.data.project.id
      if (!pid || !noteId) return
      let entries = []
      try {
        const r = await fetchNoteHistoryListRequest(pid, noteId)
        entries = (r && r.entries) || []
      } catch (e) {
        toast(e.message || '读取修订历史失败', 'err')
        return
      }
      const listEl = h('div', { class: 'wd-hist-list' })
      const detailEl = h('div', { class: 'wd-hist-detail' }, h('div', { class: 'wd-form-hint' }, entries.length ? '在左侧选择一条修订查看内容。' : '还没有本地修订历史：笔记在下一次修改前会自动留一份旧版本。'))
      let activeId = ''
      const restoreEntry = async entry => {
        const ok = await confirmDialog({
          title: '恢复笔记到这个版本',
          message: `将把这条笔记恢复到 ${fmtTime(entry.savedAt)} 的内容（${entry.title || '未命名笔记'}）。\n恢复前会自动把当前内容再留一份修订，之后仍可找回。`,
          confirmText: '恢复到这个版本',
        })
        if (!ok) return
        try {
          const r = await restoreNoteHistoryRequest(pid, noteId, entry.entryId)
          const note = r && r.note
          if (note) {
            addNoteSummary(note, { merge: true })
            if (S.cache && S.cache.noteFull) delete S.cache.noteFull[noteId]
            if (S.ui.libDetail && S.ui.libDetail.kind === 'note' && S.ui.libDetail.id === noteId) {
              resetLibDetail()
              syncLibDetailState()
              refreshRegion('lib')
            } else {
              refreshRegion('lib')
            }
          }
          toast(r && r.previousSaved ? '已恢复到该版本；恢复前的内容已自动留档' : '当前内容与该版本一致')
          try { closeModal(true) } catch { /* ignore */ }
        } catch (e) {
          toast(e.message || '恢复失败', 'err')
        }
      }
      const selectEntry = async entry => {
        activeId = entry.entryId
        for (const ch of Array.from(listEl.children || [])) ch.classList.toggle('is-active', ch.dataset && ch.dataset.entryId === activeId)
        detailEl.innerHTML = ''
        detailEl.appendChild(h('div', { class: 'wd-form-hint' }, '读取中…'))
        try {
          const r = await fetchNoteHistoryEntryRequest(pid, noteId, entry.entryId)
          const data = (r && r.entry && r.entry.data) || {}
          if (activeId !== entry.entryId) return
          detailEl.innerHTML = ''
          const bodyText = data.content != null && data.content !== '' ? data.content : (() => { try { return data.doc ? richDocToMarkdown(data.doc) : '' } catch { return '' } })()
          detailEl.appendChild(h('div', { class: 'wd-hist-detail-head' },
            h('div', null,
              h('div', { class: 'wd-hist-detail-title' }, data.title || '未命名笔记'),
              h('div', { class: 'wd-hist-detail-meta' }, `${fmtTime(entry.savedAt)} · ${historyReasonLabel(entry.reason)}` + (Array.isArray(data.tags) && data.tags.length ? ` · 标签：${data.tags.join('、')}` : '')),
            ),
            h('button', { class: 'wd-btn wd-btn-primary wd-btn-sm wd-hist-restore-btn', type: 'button', onClick: () => restoreEntry(entry) }, '恢复到这个版本'),
          ))
          detailEl.appendChild(h('pre', { class: 'wd-hist-pre' }, bodyText || '（空笔记）'))
        } catch (e) {
          detailEl.innerHTML = ''
          detailEl.appendChild(h('div', { class: 'wd-err-text' }, e.message || '读取失败'))
        }
      }
      if (entries.length) {
        for (const entry of entries) {
          listEl.appendChild(h('button', {
            class: 'wd-hist-item', type: 'button', dataset: { entryId: entry.entryId },
            title: entry.preview || '',
            onClick: () => selectEntry(entry),
          },
            h('div', { class: 'wd-hist-item-t' }, entry.title || '未命名笔记'),
            h('div', { class: 'wd-hist-item-m' }, `${fmtTime(entry.savedAt)} · ${historyReasonLabel(entry.reason)}` + (entry.wordCount != null ? ` · ${entry.wordCount} 字` : '')),
            h('div', { class: 'wd-hist-item-p' }, entry.preview || '（空）'),
          ))
        }
      }
      showModal({
        title: '笔记修订历史',
        width: 760,
        content: h('div', { class: 'wd-hist-wrap' },
          h('div', { class: 'wd-data-sub' }, '每次修改前自动留一份旧版本（同一笔记 5 分钟内只留一次首版，内容相同不重复存）；每笔记最多 20 份、30 天，压缩存储。'),
          listEl && entries.length ? h('div', { class: 'wd-hist-cols' }, listEl, detailEl) : detailEl,
        ),
        footer: [h('button', { class: 'wd-btn', onClick: () => closeModal() }, '关闭')],
      })
      if (entries.length) selectEntry(entries[0])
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
