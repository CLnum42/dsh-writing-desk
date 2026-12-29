/* ───────────────────────── 素材预览弹窗：助手引用 / 托盘点开，不离开写作现场 ───────────────────────── */

    /*
     * 一个入口 openMaterialPeek(ref)，按 ref.sourceType 分发：
     *   note / annotation → 只读弹窗（标题 + 类型徽章 + 正文 + 标签 + 参考片段；底部「在素材中打开」「编辑」「关闭」）
     *   ref               → openDetailDrawer('ref')（统一文献详情抽屉）
     *   refFulltext       → 旧版文献全文引用：降级为对应文献的题录详情（全文功能已下线）
     *   fileChunk         → 旧版资料片段引用：提示资料功能已下线（仅保留历史记录）
     *   chapter / plan / outline → 引用片段只读预览（标题 + 位置 + 摘录；底部「在正文中定位」才跳章节并选中片段）
     * 弹窗只是预览层：不切 S.ui.mode / S.ui.libDetail；只有点「在素材中打开 / 编辑」才跳转。
     */

    const MATERIAL_PEEK_TYPES = ['note', 'annotation', 'ref', 'refFulltext', 'fileChunk', 'chapter', 'plan', 'outline']

    function materialPeekPreviewable(ref) {
      return !!(ref && MATERIAL_PEEK_TYPES.includes(ref.sourceType))
    }

    /** 旧版 refFulltext 引用只存附件 key：在文献池里按附件反查所属文献，用于降级为题录预览。 */
    function materialPeekRefForAttachment(attKey) {
      const k = String(attKey || '')
      if (!k) return null
      return (S.data.refs || []).find(r => r && (
        String(r.pdfKey || '') === k
        || (Array.isArray(r.attachmentKeys) && r.attachmentKeys.some(x => String(x) === k))
        || (Array.isArray(r.attachments) && r.attachments.some(a => a && String(a.key || '') === k))
      )) || null
    }

    /** 从 refFulltext 的 locator（「PDF 第 3 页 · 字符 10–20」）里取页码；旧数据 / 章节定位返回 0。 */
    function materialPeekPageOf(ref) {
      const m = String((ref && ref.locator) || '').match(/第\s*(\d+)\s*页/)
      return m ? Number(m[1]) : 0
    }

    function materialPeekMissing(label, ref) {
      showModal({
        title: tr('peek.noLongerExists', { label: (label) }),
        width: 460,
        content: h('div', { class: 'wd-mpeek-missing' }, tr('peek.referencedByAssistantCanNo', { label: (label), v2: ((ref && ref.sourceId) || tr('peek.noID')) })),
        footer: [h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, tr('modal.gotIt'))],
      })
    }

    /** 「在素材中打开」：切到素材页并选中这条素材（文献 → 资料库右栏文献详情；笔记 / 批注 → 笔记详情）。 */
    async function materialPeekOpenInLib(kind, id) {
      if (!S.data.project) return
      if (kind === 'ref') {
        if (S.ui.mode !== 'library') setSeg('inbox')
        await openLibDetail('ref', id)
        return
      }
      if (S.ui.mode === 'library') {
        await openLibDetail('note', id)
        return
      }
      await openNoteModal(id)
    }

    function openNotePeekModal(ref) {
      const id = String(ref.sourceId || '')
      // 旧会话引用的批注是旧逐条笔记 id：迁移折叠后按 legacyNoteId 从批注笔记里反查条目
      let note = (S.data.notes || []).find(n => n && n.id === id) || (ref.sourceType === 'annotation' ? annoCardById(id) : null) || null
      const openId = (note && note.bookId) || id   // 批注条目 → 用所属批注笔记 id 打开 / 跳转
      const isAnno = ref.sourceType === 'annotation' || !!(note && note.kind === 'zotero-annotation')
      if (note && note.content === undefined && S.cache && S.cache.noteFull && S.cache.noteFull[id]) note = { ...note, ...S.cache.noteFull[id] }
      const titleText = (note && note.title) || ref.title || (isAnno ? tr('lib.annoType.note') : tr('aiw.kindNote'))
      const rawBox = h('div', { class: 'wd-mpeek-raw wd-scroll', dataset: { awPeekBody: '1' } })

      const paintBody = cur => {
        rawBox.replaceChildren()
        if (!cur) { rawBox.appendChild(h('div', { class: 'wd-mpeek-empty' }, tr('aiRef.originalNoteNoLongerExists'))); return }
        rawBox.appendChild(noteReadMeta(cur))
        if (isNoteTruncated(cur)) {
          rawBox.appendChild(h('div', { class: 'wd-err-text wd-mpeek-trunc' }, tr('aiRef.onlySmallPartNoteWas')))
        }
        if (isImageNote(cur)) {
          rawBox.appendChild(buildNoteImage(cur))
        } else if (cur.content === undefined) {
          rawBox.appendChild(h('div', { class: 'wd-empty' }, tr('lib.material.loadingFullText')))
        } else {
          rawBox.appendChild(buildNoteRendered(cur.content, cur.doc))
        }
        const hint = noteSourceHint(cur)
        if (hint) rawBox.appendChild(h('div', { class: 'wd-form-hint wd-mpeek-hint' }, hint))
        // 助手参考的片段：告诉作者「助手当时读到的是哪一段」
        const ex = String(ref.excerpt || '').trim()
        if (ex) {
          rawBox.appendChild(h('div', { class: 'wd-mpeek-quote' },
            h('div', { class: 'wd-mpeek-quote-k' }, tr('peek.passageReferencedByAssistant', { v1: ((ref.locator ? ' · ' + ref.locator : '')) })),
            h('div', { class: 'wd-mpeek-quote-t' }, ex.length > 360 ? ex.slice(0, 360) + '…' : ex),
          ))
        }
      }

      let open = true
      const closePeek = () => { if (open) closeModal() }
      const foot = [
        (isAnno || (note && note.source && note.source.kind !== 'file-block'))
          ? h('button', {
              class: 'wd-btn wd-btn-sm', type: 'button', title: tr('peek.openNoteSourceZotero'), dataset: { awPeekZotero: '1' },
              onClick: () => { openExternal('note', openId) },
            }, tr('lib.ref.openZotero'))
          : null,
        h('span', { class: 'grow' }),
        h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { awPeekClose: '1' }, onClick: closePeek }, tr('modal.close')),
        h('button', {
          class: 'wd-btn wd-btn-sm', type: 'button', dataset: { awPeekOpenLib: '1' },
          onClick: () => { closePeek(); materialPeekOpenInLib('note', openId) },
        }, tr('aiRef.openMaterial')),
        h('button', {
          class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', dataset: { awPeekEdit: '1' },
          onClick: () => { closePeek(); openNoteModal(openId) },
        }, (note && isAnnotationNote(note)) || (note && note.annoEntry) ? tr('peek.open') : tr('review.edit')),
      ].filter(Boolean)

      showModal({
        title: tr('peek.citationPreview', { name: titleText }),
        width: 660,
        onClose: () => { open = false },
        content: h('div', { class: 'wd-mpeek', dataset: { awPeek: '1' } },
          h('div', { class: 'wd-mpeek-kicker' },
            assistantV2RefKindLabel(ref.sourceType, isAnno ? tr('lib.annoType.note') : tr('aiw.kindNote')),
            ref.locator ? ` · ${ref.locator}` : '',
          ),
          rawBox,
        ),
        footer: foot,
      })
      paintBody(note)
      if (note && note.content === undefined) {
        Promise.resolve(ensureNoteFull(id)).then(full => {
          if (!open) return
          paintBody(full || { ...note, content: tr('peek.failedReadFullTextClick') })
        })
      }
    }

    /** 章节 / 规划 / 大纲引用：点 chip 先看引用片段（只读、不跳走）；要回原文再点「在正文中定位」。 */
    function openChapterRefPeekModal(ref) {
      const type = String(ref.sourceType || 'chapter')
      const kindLabel = assistantV2RefKindLabel(type, tr('editor.body2'))
      const flat = flattenOutline(S.data.outline || [])
      const hit = flat.find(x => x && x.node && x.node.id === ref.sourceId)
      const titleText = (hit && hit.node && hit.node.title) || ref.title || tr('peek.section')
      const locator = String(ref.locator || '')
      const excerpt = String(ref.excerpt || '').trim()
      const canJump = !!hit
      const foot = [
        canJump ? h('span', { class: 'grow' }) : null,
        h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { awPeekClose: '1' }, onClick: () => closeModal(true) }, tr('modal.close')),
        canJump ? h('button', {
          class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', dataset: { awPeekLocate: '1' },
          title: tr('peek.closePreviewJumpSectionS'),
          onClick: () => {
            closeModal(true)
            try { Promise.resolve(assistantV2LocateReference(ref)).catch(() => {}) } catch { /* ignore */ }
          },
        }, tr('peek.locateBody')) : null,
      ].filter(Boolean)
      showModal({
        title: tr('peek.citationPreview', { name: titleText }),
        width: 660,
        content: h('div', { class: 'wd-mpeek', dataset: { awPeek: '1', awPeekChapter: '1' } },
          h('div', { class: 'wd-mpeek-kicker' }, kindLabel + (locator ? ` · ${locator}` : '')),
          excerpt
            ? h('div', { class: 'wd-mpeek-raw wd-scroll', dataset: { awPeekBody: '1' } },
                h('div', { class: 'wd-mpeek-quote wd-mpeek-quote-ref' },
                  h('div', { class: 'wd-mpeek-quote-k' }, tr('aiRef.excerptReferencedByAssistant')),
                  h('div', { class: 'wd-mpeek-quote-t' }, excerpt)))
            : h('div', { class: 'wd-mpeek-empty' }, tr('peek.noExcerptSavedReferenceClick')),
          !canJump ? h('div', { class: 'wd-mpeek-hint wd-form-hint' }, tr('aiRef.correspondingChapterCannotBeFound')) : null,
        ),
        footer: foot,
      })
    }

    function openMaterialPeek(ref) {
      if (!ref || !S.data.project) return
      const type = String(ref.sourceType || '')
      if (type === 'note' || type === 'annotation') { openNotePeekModal(ref); return }
      if (type === 'chapter' || type === 'plan' || type === 'outline') { openChapterRefPeekModal(ref); return }
      if (type === 'ref') {
        const key = String(ref.sourceId || '')
        if ((S.data.refs || []).some(r => r && r.key === key)) { openDetailDrawer('ref', key); return }
        materialPeekMissing(tr('aiRef.kindRef'), ref)
        return
      }
      if (type === 'refFulltext') {
        // 批次 5 #10：文献全文功能已下线；旧会话里的全文引用降级为对应文献的题录预览。
        const hit = materialPeekRefForAttachment(ref.sourceId)
        if (hit) { openDetailDrawer('ref', hit.key); return }
        materialPeekMissing(tr('aiRef.kindRef'), ref)
        return
      }
      if (type === 'fileChunk') {
        // 批次 5 #11：资料池已下线；旧资料片段引用只保留历史记录，不再提供预览入口。
        toast(tr('peek.filesFeatureHasBeenRemoved'), 'warn')
        return
      }
      toast(tr('peek.noPreviewableMaterialTypeReference'), 'warn')
    }