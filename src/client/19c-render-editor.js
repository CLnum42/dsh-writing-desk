    /* ───────────────────────── render: editor / preview / run bar ───────────────────────── */

    function currentDraftRoot() {
      const hit = findChapter(S.data.outline, S.ui.selectedChapterId)
      if (!hit) return null
      return hit
    }

    /** 刷新章节头部的「版本提交」按钮可用性与文案（不重建中栏 DOM，不打断输入）。 */
    function refreshChapterCommitButton(node) {
      if (!node) return
      const ready = commitHasChanges()
      const btn = document.querySelector('.wd-chapter-actions .wd-commit-btn')
      if (btn) syncCommitButton(btn, ready)
    }

    function refreshDraftMeta() {
      if (S.ui.mode === 'body') { refreshBodyMeta(); return }
      const hit = currentDraftRoot()
      if (!hit) return
      const words = chapterUnitWords(hit.node)
      refreshEditorFootWords(document.querySelector('.wd-editor-foot'), words, chapterUnitTarget(hit.node))
      { try { refreshEditorFootSession() } catch { /* ignore */ } }
      const row = document.querySelector('.wd-node-row.active')
      if (row) {
        const rw = row.querySelector('.wd-node-words')
        if (rw) rw.textContent = words ? `${words} 字` : ''
      }
      // 引用检查与全稿字数要扫整棵大纲：每键都算太贵，改成防抖（第 17 章：写作时每次击键不该重算全稿）
      scheduleHeavyMeta()
    }


    /** 引用检查（扫全稿草稿）+ 大纲总字数（扫全稿）：防抖 400ms。 */
    function scheduleHeavyMeta() {
      if (S.transient.heavyMetaTimer) clearTimeout(S.transient.heavyMetaTimer)
      S.transient.heavyMetaTimer = setTimeout(() => {
        S.transient.heavyMetaTimer = null
        if (!rootEl || disposed) return
        refreshEditorFootIssues(document.querySelector('.wd-editor-foot'), clientIssues())
        if (S.ui.mode !== 'body') {
          const hitNow = currentDraftRoot()
          if (hitNow) refreshChapterCommitButton(hitNow.node)
          refreshFlowNavBadges()
        }
      }, 400)
    }

    /** 预览里的「本次参考」折叠区：让作者看清这次用了哪些规划、笔记、文献和模型。 */
    function previewContextBlock(p) {
      const info = previewContextInfo(p)
      if (!info) return null
      return h('details', { class: 'wd-preview-context' },
        h('summary', null, `本次参考：${info.summary}`),
        h('div', { class: 'wd-preview-context-list' }, (info.lines || []).map(line => h('div', { class: 'wd-preview-context-line' }, line))),
      )
    }

    function renderPreview() {
      const p = S.transient.preview
      if (!p) return null
      const isGen = p.kind === 'generate'
      const label = previewLabel(p)
      const headText = p.streaming ? `${label}中：${p.chapterTitle}` : p.error ? `${label}出错：${p.chapterTitle}` : p.aborted ? `${label}已停止` : `${label}预览：${p.chapterTitle}`
      const showingPrev = !!(p.showPrev && p.prev)
      const shownText = showingPrev ? p.prev.text : p.text
      // 折叠态：一行状态条（点一下展开），不占正文高度
      if (S.transient.previewMin) {
        return h('div', { class: 'wd-preview wd-preview-min' },
          h('button', {
            class: 'wd-preview-minbar', type: 'button', title: '展开预览', 'aria-label': '展开预览',
            onClick: () => { S.transient.previewMin = false; refreshRegions(['center']) },
          },
            ic('spark', 13),
            h('span', { class: 't' }, `${label}${p.streaming ? '中' : ''} · ${p.chapterTitle}`),
            h('span', { class: 'grow' }),
            h('span', { class: 'wd-faint' }, previewCountLabel(p, shownText)),
            h('span', { class: 'wd-faint' }, '展开'),
            ic('up', 12),
          ),
        )
      }
      const staleSel = previewSelectionStale(p)
      const head = h('div', { class: 'wd-preview-head' },
        ic('spark', 14),
        h('span', { class: p.streaming ? 'wd-dots' : null }, headText + (showingPrev ? '（上次结果）' : '')),
        p.modelLabel ? h('span', { class: 'wd-preview-model', title: '本次使用的模型' }, p.modelLabel) : null,
        h('span', { class: 'grow' }),
        !isGen && !p.streaming && !p.error
          ? h('button', {
              class: 'wd-btn wd-btn-sm', type: 'button', title: '切换词句差异 / 并排对比',
              onClick: () => { p.diffView = p.diffView === 'split' ? 'inline' : 'split'; refreshRegions(['center']) },
            }, p.diffView === 'split' ? '词句差异' : '并排对比')
          : null,
        h('span', { class: 'wd-faint', style: { fontWeight: 400 }, ref: el => { els.previewCount = el } }, previewCountLabel(p, shownText)),
        p.streaming
          ? h('button', { class: 'wd-btn wd-btn-sm', onClick: stopGeneration }, ic('stop', 11), '停止')
          : h('button', { class: 'wd-btn wd-btn-sm', title: '保留这次结果，再生成一次用于对比', onClick: regeneratePreview }, ic('refresh', 12), '重新生成'),
        p.prev && !p.streaming
          ? h('button', { class: 'wd-btn wd-btn-sm' + (showingPrev ? ' wd-btn-primary' : ''), title: '在「本次结果」和「上次结果」之间切换', onClick: () => { p.showPrev = !p.showPrev; refreshRegions(['center']) } }, showingPrev ? '看本次结果' : '看上次结果')
          : null,
        h('button', { class: 'wd-iconbtn', title: '折叠成一行状态条', 'aria-label': '折叠预览', onClick: () => { S.transient.previewMin = true; refreshRegions(['center']) } }, ic('down', 13)),
        h('button', { class: 'wd-iconbtn', title: '放弃预览', onClick: () => { if (p.streaming) stopGeneration(); S.transient.preview = null; refreshRegions(['center']) } }, ic('close', 13)),
      )
      const body = h('div', { class: 'wd-preview-body wd-scroll', 'data-scroll-key': 'preview' })
      const fullDraftFor = txt => {
        const raw = String(txt || '')
        if (p.kind === 'revise' && typeof p.draftAtRequest === 'string' && p.start != null && p.end != null) {
          return p.draftAtRequest.slice(0, p.start) + raw + p.draftAtRequest.slice(p.end)
        }
        if (p.kind === 'generate' && p.mode === 'continue') {
          const hcur = findChapter(S.data.outline || [], p.chapterId)
          const old = hcur ? String(hcur.node.draft || '') : ''
          return old + (old && raw ? '\n\n' : '') + raw
        }
        return raw
      }
      const fmtPreview = (txt, full) => (formatCitationPreviewText(txt, p.chapterId, full != null ? full : previewFullDraft(p)))
      const oldDisplay = fmtPreview(p.selection || '', fullDraftFor(p.selection || ''))
      const newDisplay = fmtPreview(shownText || '', fullDraftFor(shownText || ''))
      const delta = !isGen && !p.streaming && !p.error ? citationDeltaStats(p.selection || '', shownText || '', p.chapterId) : null
      const ctxBlock = previewContextBlock(p)
      if (ctxBlock) body.appendChild(ctxBlock)
      if (p.aborted && !p.text && !showingPrev) {
        body.appendChild(h('div', { class: 'wd-faint', style: { padding: '6px 2px' } }, '已停止，本次没有产生结果。可以在 ✦ AI 里调整要求后重试。'))
      } else if (!isGen && !p.streaming && !p.error) {
        if (p.diffView === 'split') {
          body.appendChild(h('div', { class: 'wd-preview-diff' },
            h('div', null,
              h('div', { class: 'lbl' }, `原文（选中的 ${p.selection.length} 字符）`),
              h('div', { class: 'box old' }, oldDisplay),
            ),
            h('div', null,
              h('div', { class: 'lbl' }, (showingPrev ? '上次结果' : '修改后') + (p.presetLabel ? ` · ${p.presetLabel}` : p.instruction ? ' · ' + p.instruction : p.mode === 'polish' ? ' · 润色' : '')),
              h('div', { class: 'box new' }, newDisplay),
            ),
          ))
        } else {
          const ops = diffDisplayTokens(oldDisplay, newDisplay)
          body.appendChild(h('div', { class: 'wd-preview-inline' },
            h('div', { class: 'lbl wd-diff-legend' }, '词句差异（原文 → 修改后）',
              h('span', { class: 'wd-diff-legend-sample' }, h('del', { class: 'wd-diff-del' }, '删除'), '原句'),
              h('span', { class: 'wd-diff-legend-sample' }, h('ins', { class: 'wd-diff-add' }, '新增'), '改后'),
            ),
            h('div', { class: 'wd-preview-diff-inline' }, ops.map(op => op.t === 'same'
              ? h('span', null, op.s)
              : op.t === 'del'
                ? h('del', { class: 'wd-diff-del', title: '删除' }, op.s)
                : h('ins', { class: 'wd-diff-add', title: '新增' }, op.s))),
          ))
        }
        if (delta) {
          body.appendChild(h('div', { class: 'wd-preview-cites' + (delta.lost.length || delta.unknown.length ? ' has-warn' : '') },
            h('div', { class: 'wd-preview-cites-sum' }, `引用标记：保留 ${delta.kept} 处 · 丢失 ${delta.lost.length} 处 · 新增 ${delta.added.length} 处`),
            delta.lost.length ? h('div', { class: 'wd-preview-cite-warn' }, `⚠ 丢失引用：${delta.lost.join('、')}`) : null,
            delta.unknown.length ? h('div', { class: 'wd-preview-cite-warn' }, `⚠ 不可用或不在本章范围的引用：${delta.unknown.join('、')}`) : null,
          ))
        }
        if (staleSel) {
          body.appendChild(h('div', { class: 'wd-preview-stale', role: 'status' }, '原选段已变化，不能直接替换；已改为「插入到光标」。'))
        }
      } else if (p.error) {
        if (shownText) {
          const pre = h('pre', { class: 'wd-preview-text wd-preview-text-er' }, fmtPreview(shownText, fullDraftFor(shownText)))
          body.appendChild(pre)
        }
        body.appendChild(h('div', { class: 'wd-preview-err', style: { marginTop: '8px' } }, `错误：${p.error}`))
      } else {
        const pre = h('pre', { class: 'wd-preview-text', ref: el => { els.previewText = el } }, fmtPreview((p.streaming ? p.text : shownText) || '', fullDraftFor(p.streaming ? p.text : shownText)))
        body.appendChild(pre)
      }
      const hit = findChapter(S.data.outline, p.chapterId)
      const hadContent = !!(hit && String(hit.node.draft || '').trim())
      const canApply = !p.streaming && !p.error && !!shownText
      const primaryHow = staleSel ? 'insert' : isGen ? (hadContent ? 'append' : 'replace') : 'replace'
      const APPLY_LABEL = {
        replace: isGen ? '替换本章' : '替换选段',
        replaceBlock: '替换这一段',
        append: '追加到末尾',
        insert: '插入到光标',
        newChapter: '另存为新章节',
      }
      const APPLY_TITLE = {
        replace: isGen ? '用这段内容替换本章现有草稿（会先保存历史版本）' : '用修改后的文字替换原选段（会先保存历史版本）',
        replaceBlock: '只替换正文光标所在的那一段（会先保存历史版本）',
        append: '接在本章正文末尾',
        insert: staleSel ? '原选段已变化，改为插到正文光标所在位置（会先保存历史版本）' : '插到正文光标所在位置',
        newChapter: '不动本章，新建一个章节保存这段结果',
      }
      const footText = staleSel ? '原选段已变化，已改为「插入到光标」。'
        : showingPrev ? '当前显示的是上次结果。'
          : p.error ? '生成失败，可调整后「重新生成」。'
            : p.aborted ? (shownText ? '已停止：保留的是停止前生成的部分，可直接应用或「重新生成」。' : '已停止，本次没有产生结果。')
              : isGen
                ? (p.issues && p.issues.length
                  ? `⚠ ${p.issues.length} 处引用问题：${p.issues.slice(0, 2).map(i => i.key).join(', ')}${p.issues.length > 2 ? '…' : ''}`
                  : p.streaming ? '生成中…' : hadContent ? '本章已有内容：默认「追加到末尾」，不会覆盖。' : '预览内容尚未写入草稿。')
                : (p.streaming ? '正在修订…' : delta && (delta.lost.length || delta.unknown.length) ? '⚠ 引用标记有变化：应用前会再次确认，请先检查上方提示。' : '确认后才会修改草稿中的选段。')
      // 动作条收敛：一个主按钮（最常用）+「其他应用方式」菜单
      const moreBtn = h('button', {
        class: 'wd-btn wd-btn-sm', type: 'button', disabled: !canApply,
        title: '其他应用方式', 'aria-haspopup': 'menu',
        onClick: e => openMenu(e.currentTarget, ['replace', 'append', 'insert', 'replaceBlock', 'newChapter']
          .filter(how => how !== primaryHow && (how !== 'replaceBlock' || isGen) && !(staleSel && how === 'replace'))
          .map(how => ({ label: APPLY_LABEL[how], hint: how === 'replace' ? '会先保存历史版本' : '', onClick: () => applyPreview(how) }))),
      }, '其他应用方式', ic('down', 11))
      const foot = h('div', { class: 'wd-preview-foot' },
        h('span', { class: p.error || staleSel || (isGen && p.issues && p.issues.length) || (delta && (delta.lost.length || delta.unknown.length)) ? 'wd-err-text' : 'wd-faint' }, footText),
        h('span', { class: 'grow' }),
        h('button', { class: 'wd-btn wd-btn-sm', disabled: p.streaming, onClick: () => { S.transient.preview = null; refreshRegions(['center']) } }, '放弃'),
        moreBtn,
        h('button', {
          class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', disabled: !canApply,
          title: APPLY_TITLE[primaryHow], onClick: () => applyPreview(primaryHow),
        }, APPLY_LABEL[primaryHow]),
      )
      return h('div', { class: 'wd-preview wd-preview-sheet', style: { height: `${Math.round(Math.max(0.2, Math.min(0.6, S.transient.previewH || 0.38)) * 100)}%` } },
        h('div', {
          class: 'wd-preview-grip', role: 'separator', 'aria-orientation': 'horizontal', 'aria-label': '拖动调整预览高度',
          title: '拖动调整预览高度（双击恢复默认）',
          onPointerdown: e => startPreviewResize(e),
          onDblclick: () => { S.transient.previewH = 0.38; refreshRegions(['center']) },
        }),
        head, body, foot,
      )
    }

    /** 预览底部面板：拖上沿改高度（20%–60%），双击恢复默认 38%。 */
    function startPreviewResize(e) {
      if (!e || (e.button !== undefined && e.button !== 0)) return
      e.preventDefault()
      const sheet = e.currentTarget && e.currentTarget.closest ? e.currentTarget.closest('.wd-preview') : null
      const host = rootEl && rootEl.querySelector('.wd-editor-main')
      if (!sheet || !host) return
      const rect = host.getBoundingClientRect()
      const onMove = ev => {
        const hgt = Math.max(0.2, Math.min(0.6, (rect.bottom - ev.clientY) / Math.max(1, rect.height)))
        S.transient.previewH = hgt
        sheet.style.height = `${Math.round(hgt * 100)}%`
      }
      const onUp = () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        window.removeEventListener('pointercancel', onUp)
        document.body.classList.remove('wd-row-resizing')
      }
      document.body.classList.add('wd-row-resizing')
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      window.addEventListener('pointercancel', onUp)
    }

    /** No chapter selected: guide the first step (empty outline) or list the chapters to pick from. */
    function renderEditorEmpty() {
      if (!S.data.outline.length) {
        return h('div', { class: 'wd-editor-wrap' },
          h('div', { class: 'wd-editor-empty' },
            h('div', { class: 'wd-empty-cards' },
              h('div', { class: 'wd-empty-card' },
                h('div', { class: 't' }, '导入大纲'),
                h('div', { class: 's' }, '粘贴 Markdown 标题，或选择已导入的 Word 文件'),
                h('button', { class: 'wd-btn wd-btn-sm', onClick: openImportOutlineModal }, '导入'),
              ),
              h('div', { class: 'wd-empty-card' },
                h('div', { class: 't' }, '手动添加'),
                h('div', { class: 's' }, '先建一个章节，边写边补'),
                h('button', { class: 'wd-btn wd-btn-sm', onClick: () => addChapter(null) }, '添加章节'),
              ),
            ),
          ))
      }
      const flat = flatten(S.data.outline)
      return h('div', { class: 'wd-editor-wrap' },
        h('div', { class: 'wd-editor-empty' },
          h('div', { class: 'wd-chapter-cards' },
            h('div', { class: 'wd-faint', style: { marginBottom: '4px' } }, '选择一个章节开始写作：'),
            flat.map(x => {
              return h('button', { class: 'wd-chapter-card', onClick: () => { S.ui.selectedChapterId = x.node.id; S.transient.sel = null; refreshChapterView(); setTimeout(focusSelectedChapter, 20) } },
                statusDot(x.node),
                h('span', { class: 't' }, x.node.title || '未命名章节'),
                h('span', { class: 'wd-faint' }, `${chapterWords(x.node)} 字`),
              )
            }),
          ),
        ))
    }

    /** 把焦点放到正文最后一段（「开始写 / 写下一节」和空章节引导用）；折叠态会先展开最后一段到 L3。 */
    function focusDraftInput() {
      focusPaperInput()
    }

    function renderEditorPane() {
      return h('div', { class: 'wd-editor-wrap' }, renderEditorBody())
    }

    function renderEditorBody() {
      const _hit = currentDraftRoot()
      if (_hit && _hit.node) noteWritingSession(_hit.node.id)
      const hit = currentDraftRoot()
      if (!hit) return renderEditorEmpty()
      const chapter = hit.node
      const isTop = hit.siblings === S.data.outline

      const isSubtree = !!(chapter.children && chapter.children.length)
      const targetNow = chapterUnitTarget(chapter)

      // 纸面：叶子节点沿用单章编辑面；上级节点按大纲顺序显示「自身 + 所有后代」的连续纸面（与全文页同构）
      const paper = isSubtree
        ? renderChapterSubtreeFlow(chapter)
        : renderPaperFlow(chapter)
      // 批次 12：原先吸在纸面底边的「下一节预告」会遮住正文，已移除；改为底栏里一枚极简的「下节」胶囊按钮
      // （不遮挡正文，与 ⌥↓ 同效；最后一节不渲染）
      const nextUnitId = adjacentChapterUnitId(chapter.id, 1)
      let nextUnit = null
      if (nextUnitId) {
        const nh = findChapter(S.data.outline || [], nextUnitId)
        const nextTitle = nh ? nodeTitle(nh.node, nh.depth) : ''
        nextUnit = {
          id: nextUnitId,
          label: String(nextTitle || '').trim() || (nh ? '未命名章节' : '下一节'),
          onClick: () => selectAdjacentChapterUnit(1),
        }
      }

      const words = chapterUnitWords(chapter)
      const iss = clientIssues()
      const target = targetNow
      // 底栏（与全文共用 buildEditorFoot）：字数 / 目标字数 + 4px 进度条；下一节入口 + 引用检查只在有问题时出现
      const foot = buildEditorFoot({ words, target, issues: iss, sessionTimer: true, next: nextUnit })

      const commitReady = commitHasChanges()
      const historyBar = buildRichHistoryBar(() => {
            const active = isSubtree ? activeChapterSubtreeEntry(chapter) : null
            if (active) return active
            // ③ 单章与 ②④ 同口径：未聚焦正文时撤销 / 重做禁用（保存不受影响）
            const entry = S.transient.richChapterEditors.get(chapter.id)
            return entry && activeRichBodyEntry() === entry ? entry : null
          })
      const aiTrigger = buildAiTriggerButton(() => {
            const active = isSubtree ? activeChapterSubtreeEntry(chapter) : null
            return active && active.chapter ? active.chapter : chapter
          })
      // 顶行（与全文共用 buildDocTopbar）：保存/撤销/重做 ｜ 格式工具条槽 ｜ AI 辅助 + 版本提交，并为一行
      const packBtn = assistantPackButton(chapter.id, 'wd-btn wd-btn-sm wd-doc-btn')
      const topbar = buildDocTopbar({
        className: 'wd-chapter-actions', leftClass: 'wd-chapter-actions-left',
        historyBar, aiTrigger, commitReady, extraRight: packBtn,
      })
      const editor = h('div', { class: 'wd-editor' },
        h('div', { class: 'wd-chapter-head wd-chapter-head-actions' }, topbar),
        h('div', { class: 'wd-editor-split' },
          h('div', { class: 'wd-editor-main' },
            // 与 ④ 全稿一致：滚动发生在纸外的 .wd-paper-scroll（滚动条贴在居中栏最右、纸张之外），纸卡随内容增高
            h('div', { class: 'wd-paper-scroll wd-scroll', dataset: { scrollKey: 'chapter:' + chapter.id } }, paper),
            (renderPreview()),
          ),
        ),
        foot,
      )
      // 子树连续纸面的工具条随纸面一起构建：挪进顶栏槽位，纸内不再单独占一行
      adoptInlineDocToolbar(editor)
      setTimeout(() => {
        updateReviseBtn()
      }, 0)
      return editor
    }

    /* ── 引用问题：统一说明弹窗 + 就地处理入口（④ 右栏检查、底栏、大纲与「查看全部」弹窗共用） ── */
    function citeIssueReasonText(reason) {
      return reason === 'missing'
        ? '文献池里没有这个引用键，导出时会显示为 [?缺失文献:键]。'
        : '文献在池中，但尚未分配给本章；仅提醒，不影响导出。'
    }

    function citeIssueHowtoText(reason) {
      return reason === 'missing'
        ? '到 ① 素材的「文献」页签补上此文献，或把正文里的引用键改正确。'
        : '点正文里的引用或重新插入引用（引用选择器里可调整「本节限定」）；不需要可忽略。'
    }

    /** 在 ③ 章节编辑器里高亮某篇文献的引用标记（富文本优先，旧 textarea 兜底）。 */
    function locateCitationKeyInChapterView(chapterId, key) {
      if (!rootEl || !key) return false
      const matchKey = el => splitCiteKeys(el.getAttribute('data-cite-key') || '').includes(key)
      try {
        const entry = S.transient.richChapterEditors && S.transient.richChapterEditors.get ? S.transient.richChapterEditors.get(chapterId) : null
        const dom = entry && entry.handle && entry.handle.view && entry.handle.view.dom
        if (dom && dom.querySelectorAll) {
          const hit = Array.from(dom.querySelectorAll('.wd-rd-cite[data-cite-key]')).find(matchKey)
          if (hit) {
            if (typeof hit.scrollIntoView === 'function') hit.scrollIntoView({ block: 'center' })
            hit.classList.remove('is-cite-target')
            try { void hit.offsetWidth } catch { /* ignore */ }
            hit.classList.add('is-cite-target')
            setTimeout(() => { try { hit.classList.remove('is-cite-target') } catch { /* ignore */ } }, 1900)
            return true
          }
        }
      } catch { /* fall through */ }
      try {
        const all = Array.from(rootEl.querySelectorAll('.wd-rd-cite[data-cite-key]')).filter(matchKey)
        if (all.length) {
          if (typeof all[0].scrollIntoView === 'function') all[0].scrollIntoView({ block: 'center' })
          all[0].classList.add('is-cite-target')
          setTimeout(() => { try { all[0].classList.remove('is-cite-target') } catch { /* ignore */ } }, 1900)
          return true
        }
      } catch { /* ignore */ }
      const ta = draftTextareaOf(chapterId)
      if (!ta || typeof ta.value !== 'string') return false
      const draft = String(ta.value || '')
      const re = /\[\[cite:([^\]]+)\]\]/g
      let m
      while ((m = re.exec(draft))) {
        if (splitCiteKeys(m[1]).indexOf(key) < 0) continue
        const start = m.index
        const end = start + m[0].length
        try { ta.focus() } catch { /* ignore */ }
        try { if (typeof ta.setSelectionRange === 'function') ta.setSelectionRange(start, end) } catch { /* ignore */ }
        const hit = findChapter(S.data.outline || [], chapterId)
        S.transient.sel = { chapterId, start, end, text: m[0], draft: String(hit && hit.node ? hit.node.draft || draft : draft) }
        try { if (typeof ta.scrollIntoView === 'function') ta.scrollIntoView({ block: 'center' }) } catch { /* ignore */ }
        return true
      }
      return false
    }

    /** 处理引用问题：④ 全稿视图留在全稿定位引用处并切到右栏「引用」；③ 章节视图跳到对应章节并高亮正文里的引用标记。 */
    function gotoCiteIssueFix(item) {
      if (!item || !item.chapterId) return
      try { dismissChecksUi() } catch { /* ignore */ }
      if (S.ui.mode === 'body') {
        try { bodyJumpToCiteIssue(item) } catch { /* ignore */ }
        return
      }
      const wasWrite = S.ui.mode === 'write'
      const sameChapter = S.ui.selectedChapterId === item.chapterId
      if (!wasWrite) { try { setSeg('draft') } catch { S.ui.mode = 'write'; render() } }
      if (S.ui.selectedChapterId !== item.chapterId) { try { selectChapter(item.chapterId) } catch { /* ignore */ } }
      const changed = !wasWrite || !sameChapter
      const tryLocate = n => {
        if (locateCitationKeyInChapterView(item.chapterId, item.key)) return
        if (n > 0) setTimeout(() => tryLocate(n - 1), 60)
      }
      setTimeout(() => tryLocate(10), changed ? 80 : 0)
    }

    function openCiteIssueDetail(item) {
      if (!item) return
      const where = `「${item.chapterTitle || '未命名章节'}」 · 引用键 ${item.key}`
      showModal({
        title: item.reason === 'missing' ? '引用问题 · 文献池里没有这个键' : '引用提示 · 未分配给本章',
        width: 540,
        content: h('div', { class: 'wd-ac-detail' },
          h('div', { class: 'wd-ac-detail-title' }, where),
          h('div', { class: 'wd-ac-detail-body' }, citeIssueReasonText(item.reason)),
          h('div', { class: 'wd-ac-detail-body wd-ac-detail-howto' }, citeIssueHowtoText(item.reason)),
        ),
        footer: [
          h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, '知道了'),
          item.chapterId
            ? h('button', { class: 'wd-btn wd-btn-primary', type: 'button', onClick: () => { closeAllModals(); gotoCiteIssueFix(item) } }, S.ui.mode === 'body' ? '在全稿定位并处理' : '去这一节定位')
            : null,
        ],
      })
    }

    /** 引用问题条目：整行可点——打开说明弹窗（讲清原因 + 怎么处理 + 一键去这一节）。 */
    function citeIssueRow(item) {
      return h('button', {
        class: 'wd-side-issue wd-side-issue-btn', type: 'button',
        dataset: { citeKey: item.key || '', citeReason: item.reason || '', chapterId: item.chapterId || '' },
        title: '查看这条引用问题的说明与处理方式',
        onClick: () => openCiteIssueDetail(item),
      },
        h('span', { class: 'wd-side-issue-text' }, item.text || ''),
        ic('right', 11),
      )
    }

    async function checkIssuesDialog() {
      try {
        const r = await checkProjectCitationsRequest(S.data.project.id)
        const issues = r.issues || []
        showModal({
          title: `引用检查（${issues.length} 处）`,
          width: 600,
          content: issues.length
            ? h('div', { class: 'wd-dialog-text' },
                h('div', { class: 'wd-cite-issues-list' }, issues.map(i => citeIssueRow({
                  chapterId: i.chapterId || '', chapterTitle: i.chapterTitle || '', key: i.key, reason: i.reason,
                  text: `「${i.chapterTitle}」${i.reason === 'missing' ? '引用了不在文献池中的键' : '引用了未分配给本章的文献'} ${i.key}`,
                }))),
                h('div', { class: 'wd-form-hint', style: { marginTop: '8px' } }, '点击条目查看原因并去对应章节处理；「缺失」导出时显示为 [?缺失文献:键]。'),
              )
            : h('div', { class: 'wd-dialog-text' }, '没有发现引用问题。'),
          footer: [h('button', { class: 'wd-btn', onClick: () => closeModal() }, '知道了')],
        })
      } catch (e) { toast(e.message, 'err') }
    }

