/* ───────────────────────── 素材预览弹窗：助手引用 / 托盘点开，不离开写作现场 ───────────────────────── */

    /*
     * 一个入口 openMaterialPeek(ref)，按 ref.sourceType 分发：
     *   note / annotation → 只读弹窗（标题 + 类型徽章 + 正文 + 标签 + 参考片段；底部「在素材中打开」「编辑」「关闭」）
     *   ref               → openRefModal（文献详情）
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
        title: `${label}已不存在`,
        width: 460,
        content: h('div', { class: 'wd-mpeek-missing' }, `助手引用的${label}（${(ref && ref.sourceId) || '无编号'}）在当前项目里找不到了，可能已被删除或取消关联。`),
        footer: [h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, '关闭')],
      })
    }

    /** 「在素材中打开」：切到素材页并选中这条素材（文献 → 资料库右栏文献详情；笔记 / 批注 → 笔记详情）。 */
    async function materialPeekOpenInLib(kind, id) {
      if (!S.data.project) return
      if (kind === 'ref') {
        if (S.ui.mode !== 'library' && typeof setSeg === 'function') setSeg('inbox')
        if (typeof openLibDetail === 'function') await openLibDetail('ref', id)
        return
      }
      if (S.ui.mode === 'library') {
        if (typeof openLibDetail === 'function') await openLibDetail('note', id)
        return
      }
      if (typeof openNoteModal === 'function') await openNoteModal(id)
    }

    function openNotePeekModal(ref) {
      const id = String(ref.sourceId || '')
      let note = (S.data.notes || []).find(n => n && n.id === id) || null
      const isAnno = ref.sourceType === 'annotation' || !!(note && note.kind === 'zotero-annotation')
      if (note && note.content === undefined && S.cache && S.cache.noteFull && S.cache.noteFull[id]) note = { ...note, ...S.cache.noteFull[id] }
      const titleText = (note && note.title) || ref.title || (isAnno ? '批注' : '笔记')
      const rawBox = h('div', { class: 'wd-mpeek-raw wd-scroll', dataset: { awPeekBody: '1' } })

      const paintBody = cur => {
        rawBox.replaceChildren()
        if (!cur) { rawBox.appendChild(h('div', { class: 'wd-mpeek-empty' }, '原笔记已不存在，可能已被删除。')); return }
        rawBox.appendChild(noteReadMeta(cur))
        if (typeof isNoteTruncated === 'function' && isNoteTruncated(cur)) {
          rawBox.appendChild(h('div', { class: 'wd-err-text wd-mpeek-trunc' }, '这条笔记在导入时只拿到一小段内容（可能被截断），内容不完整。'))
        }
        if (typeof isImageNote === 'function' && isImageNote(cur)) {
          if (typeof buildNoteImage === 'function') rawBox.appendChild(buildNoteImage(cur))
        } else if (cur.content === undefined) {
          rawBox.appendChild(h('div', { class: 'wd-empty' }, '正在读取全文…'))
        } else {
          rawBox.appendChild(buildNoteRendered(cur.content, cur.doc))
        }
        const hint = typeof noteSourceHint === 'function' ? noteSourceHint(cur) : ''
        if (hint) rawBox.appendChild(h('div', { class: 'wd-form-hint wd-mpeek-hint' }, hint))
        // 助手参考的片段：告诉作者「助手当时读到的是哪一段」
        const ex = String(ref.excerpt || '').trim()
        if (ex) {
          rawBox.appendChild(h('div', { class: 'wd-mpeek-quote' },
            h('div', { class: 'wd-mpeek-quote-k' }, '助手参考的片段' + (ref.locator ? ' · ' + ref.locator : '')),
            h('div', { class: 'wd-mpeek-quote-t' }, ex.length > 360 ? ex.slice(0, 360) + '…' : ex),
          ))
        }
      }

      let open = true
      const closePeek = () => { if (open) closeModal() }
      const foot = [
        (isAnno || (note && note.source && note.source.kind !== 'file-block'))
          ? h('button', {
              class: 'wd-btn wd-btn-sm', type: 'button', title: '在 Zotero 中打开这条笔记的来源', dataset: { awPeekZotero: '1' },
              onClick: () => { if (typeof openExternal === 'function') openExternal('note', id) },
            }, '在 Zotero 中打开')
          : null,
        h('span', { class: 'grow' }),
        h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { awPeekClose: '1' }, onClick: closePeek }, '关闭'),
        h('button', {
          class: 'wd-btn wd-btn-sm', type: 'button', dataset: { awPeekOpenLib: '1' },
          onClick: () => { closePeek(); materialPeekOpenInLib('note', id) },
        }, '在素材中打开'),
        h('button', {
          class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', dataset: { awPeekEdit: '1' },
          onClick: () => { closePeek(); if (typeof openNoteModal === 'function') openNoteModal(id) },
        }, '编辑'),
      ].filter(Boolean)

      showModal({
        title: `引用预览 · ${titleText}`,
        width: 660,
        onClose: () => { open = false },
        content: h('div', { class: 'wd-mpeek', dataset: { awPeek: '1' } },
          h('div', { class: 'wd-mpeek-kicker' },
            (ASSISTANT_V2_REF_LABELS && ASSISTANT_V2_REF_LABELS[ref.sourceType]) || (isAnno ? '批注' : '笔记'),
            ref.locator ? ` · ${ref.locator}` : '',
          ),
          rawBox,
        ),
        footer: foot,
      })
      paintBody(note)
      if (note && note.content === undefined) {
        Promise.resolve(typeof ensureNoteFull === 'function' ? ensureNoteFull(id) : null).then(full => {
          if (!open) return
          paintBody(full || { ...note, content: '（读取全文失败：请点「在素材中打开」重试。）' })
        })
      }
    }

    /** 章节 / 规划 / 大纲引用：点 chip 先看引用片段（只读、不跳走）；要回原文再点「在正文中定位」。 */
    function openChapterRefPeekModal(ref) {
      const type = String(ref.sourceType || 'chapter')
      const labels = typeof ASSISTANT_V2_REF_LABELS === 'object' && ASSISTANT_V2_REF_LABELS ? ASSISTANT_V2_REF_LABELS : {}
      const kindLabel = labels[type] || '正文'
      const flat = typeof flattenOutline === 'function' ? flattenOutline(S.data.outline || []) : []
      const hit = flat.find(x => x && x.node && x.node.id === ref.sourceId)
      const titleText = (hit && hit.node && hit.node.title) || ref.title || '章节'
      const locator = String(ref.locator || '')
      const excerpt = String(ref.excerpt || '').trim()
      const canJump = !!hit
      const foot = [
        canJump ? h('span', { class: 'grow' }) : null,
        h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { awPeekClose: '1' }, onClick: () => closeModal(true) }, '关闭'),
        canJump ? h('button', {
          class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', dataset: { awPeekLocate: '1' },
          title: '关掉预览，跳到这一节的正文并选中引用片段（已按摘录重新定位，正文改过就以当前正文为准）',
          onClick: () => {
            closeModal(true)
            try { Promise.resolve(typeof assistantV2LocateReference === 'function' ? assistantV2LocateReference(ref) : null).catch(() => {}) } catch { /* ignore */ }
          },
        }, '在正文中定位') : null,
      ].filter(Boolean)
      showModal({
        title: `引用预览 · ${titleText}`,
        width: 660,
        content: h('div', { class: 'wd-mpeek', dataset: { awPeek: '1', awPeekChapter: '1' } },
          h('div', { class: 'wd-mpeek-kicker' }, kindLabel + (locator ? ` · ${locator}` : '')),
          excerpt
            ? h('div', { class: 'wd-mpeek-raw wd-scroll', dataset: { awPeekBody: '1' } },
                h('div', { class: 'wd-mpeek-quote wd-mpeek-quote-ref' },
                  h('div', { class: 'wd-mpeek-quote-k' }, '助手参考的片段'),
                  h('div', { class: 'wd-mpeek-quote-t' }, excerpt)))
            : h('div', { class: 'wd-mpeek-empty' }, '这条参考没有保存摘录；可以点「在正文中定位」跳到这一节查看。'),
          !canJump ? h('div', { class: 'wd-mpeek-hint wd-form-hint' }, '对应章节在当前大纲里找不到了（可能已删除或改名）。') : null,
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
        if ((S.data.refs || []).some(r => r && r.key === key) && typeof openRefModal === 'function') { openRefModal(key); return }
        materialPeekMissing('文献', ref)
        return
      }
      if (type === 'refFulltext') {
        // 批次 5 #10：文献全文功能已下线；旧会话里的全文引用降级为对应文献的题录预览。
        const hit = materialPeekRefForAttachment(ref.sourceId)
        if (hit && typeof openRefModal === 'function') { openRefModal(hit.key); return }
        materialPeekMissing('文献', ref)
        return
      }
      if (type === 'fileChunk') {
        // 批次 5 #11：资料池已下线；旧资料片段引用只保留历史记录，不再提供预览入口。
        toast('「资料」功能已下线，这条历史引用仅作记录保留', 'warn')
        return
      }
      toast('这类参考没有可预览的素材', 'warn')
    }