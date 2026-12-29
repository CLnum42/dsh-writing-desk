/* ───────────────────────── 笔记 → 正文：摘录文本与「插入笔记全文」 ───────────────────────── */

    /*
     * 笔记 / 批注的详情卡（renderLibDetail）只出现在 ① 素材右栏与 ② 大纲右栏（右侧池里）；
     * ③ 章节里点规划中的笔记 / 批注 / 对话链接，切到 ② 大纲把详情打开在右栏（openDetailInBoard）。
     * 这里只留「查阅 → 写入正文」的那一半：插入笔记全文（详情卡页脚按钮与拖拽落点共用）。
     *   查阅      —— 点笔记链接 / 材料行 → 打开详情卡（可直接编辑，自动保存）
     *   写入正文  —— insertNoteExcerpt：详情卡页脚「插入笔记全文」与拖拽落点共用
     */

    function currentChapterForLink() {
      const hit = findChapter(S.data.outline, S.ui.selectedChapterId)
      return hit ? hit.node : null
    }

    /** 插入正文的笔记文本：只取纯文字、不带 > 引用符号与【摘录】标签；未选中文字时插入整条笔记全文，pickedText 有值时只插选中的那段。 */
    function noteExcerptText(note, pickedText) {
      let body
      if (pickedText !== undefined && pickedText !== null) {
        body = String(pickedText).replace(/\r\n/g, '\n').trim().split('\n').map(l => l.trim()).filter(Boolean).join('\n')
      } else {
        let raw = noteText(note)
        try { body = noteReadableText(raw) } catch { body = notePlainText(raw) }
        body = String(body || '')
      }
      return String(body || '').replace(/^>\s/gm, '').replace(/\n{3,}/g, '\n\n').trim()
    }

    /** 在正文光标处插入纯文字；正文没有焦点 / 没有记录光标时插到本章末尾。 */
    function insertNoteExcerpt(note, pickedText) {
      const ch = currentChapterForLink()
      if (!ch) { toast(tr('lib.material.selectSectionContentsLeftFirst'), 'warn'); return }
      // 批次 11：Zotero 来源笔记的整条插入交给异步助手——含 [图片批注 · p.N] 截图占位时先按需固化截图并替换为 figure 块；其余仍走纯文字
      if (!pickedText && isZoteroSourcedNote(note)) {
        insertNoteFullIntoChapter(note, { handle: richHandleForMaterial(ch) })
        return
      }
      const text = noteExcerptText(note, pickedText)
      if (!text) { toast(tr('lib.material.thisNoteHasNoText'), 'warn'); return }
      const ta = draftTextarea()
      const hasPos = (ta && document.activeElement === ta && S.transient.currentPaper.chapterId === ch.id)
        || (S.transient.caret && S.transient.caret.chapterId === ch.id)
      const handle = richHandleForMaterial(ch)
      if (handle && insertRichEditorPlainText(handle, text)) {
        scheduleSave()
        try { handle.focus() } catch { /* ignore */ }
      } else {
        insertDraftText(ch, text)
      }
      if (pickedText) toast(tr('editor.insertedSelectedTextToast', { n: text.length }))
      else toast(hasPos ? tr('editor.insertedNoteFullCursor', { n: text.length }) : tr('editor.insertedNoteFullEnd', { n: text.length }))
    }
