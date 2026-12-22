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
      const row = document.querySelector('.wd-node-row.active')
      if (row) {
        const rw = row.querySelector('.wd-node-words')
        if (rw) rw.textContent = words ? `${words} 字` : ''
      }
      // 引用检查与全稿字数要扫整棵大纲：每键都算太贵，改成防抖（第 17 章：写作时每次击键不该重算全稿）
      scheduleHeavyMeta()
    }

    let heavyMetaTimer = null

    /** 引用检查（扫全稿草稿）+ 大纲总字数（扫全稿）：防抖 400ms。 */
    function scheduleHeavyMeta() {
      if (heavyMetaTimer) clearTimeout(heavyMetaTimer)
      heavyMetaTimer = setTimeout(() => {
        heavyMetaTimer = null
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
      const fmtPreview = (txt, full) => (typeof formatCitationPreviewText === 'function' ? formatCitationPreviewText(txt, p.chapterId, full != null ? full : previewFullDraft(p)) : String(txt || ''))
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
            h('div', { class: 'lbl' }, '词句差异（原文 → 修改后；红色删除、绿色新增）'),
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
          body.appendChild(h('div', { class: 'wd-preview-stale', role: 'status' }, '原选段已在正文中发生变化，无法安全替换；主按钮已退为「插入到光标」，也可在「其他应用方式」里另存为新章节或追加到末尾。'))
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
      const footText = staleSel ? '原选段已变化，无法安全替换；已改为「插入到光标」，或用「其他应用方式」另存新章节 / 追加到末尾。'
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
      if (typeof focusPaperInput === 'function') focusPaperInput()
    }

    function renderEditorPane() {
      return h('div', { class: 'wd-editor-wrap' }, renderEditorBody())
    }

    function renderEditorBody() {
      if (typeof noteWritingSession === 'function' && typeof currentDraftRoot === 'function') {
        const _hit = currentDraftRoot()
        if (_hit && _hit.node) noteWritingSession(_hit.node.id)
      }
      const hit = currentDraftRoot()
      if (!hit) return renderEditorEmpty()
      const chapter = hit.node
      const isTop = hit.siblings === S.data.outline

      const isSubtree = !!(chapter.children && chapter.children.length)
      const targetNow = chapterUnitTarget(chapter)

      // 纸面：叶子节点沿用单章编辑面；上级节点按大纲顺序显示「自身 + 所有后代」的连续纸面（与全文页同构）
      const paper = isSubtree && typeof renderChapterSubtreeFlow === 'function'
        ? renderChapterSubtreeFlow(chapter)
        : renderPaperFlow(chapter)
      // 纸面底部「下一节预告」：固定在纸面底边，不随正文滚走；写完一节点它（或 ⌥↓）进入下一节；最后一节不渲染
      // （原先纸面右上角还有一枚悬浮「下一节 →」，与底部这条完全重复，已删除）
      const nextUnitId = typeof adjacentChapterUnitId === 'function' ? adjacentChapterUnitId(chapter.id, 1) : null
      if (nextUnitId && paper && typeof paper.appendChild === 'function') {
        const nh = findChapter(S.data.outline || [], nextUnitId)
        const nextTitle = nh ? nodeTitle(nh.node, nh.depth) : ''
        const nextLabel = String(nextTitle || '').trim() || (nh ? '未命名章节' : '下一节')
        paper.appendChild(h('button', {
          class: 'wd-next-sec-preview', type: 'button',
          title: `跳到下一节：${nextLabel}（⌥↓）`,
          dataset: { nextChapterPreview: nextUnitId },
          onClick: e => { e.preventDefault(); e.stopPropagation(); selectAdjacentChapterUnit(1) },
        },
          h('span', { class: 'wd-next-sec-k' }, '下一节预告'),
          h('span', { class: 'wd-next-sec-t' }, nextLabel),
          h('span', { class: 'wd-next-sec-go' }, '继续写', ic('right', 11)),
        ))
      }

      const words = chapterUnitWords(chapter)
      const iss = clientIssues()
      const target = targetNow
      // 底栏（与全文共用 buildEditorFoot）：字数 / 目标字数 + 4px 进度条；引用检查只在有问题时出现
      const foot = buildEditorFoot({ words, target, issues: iss, sessionTimer: true })

      const commitReady = commitHasChanges()
      const historyBar = typeof buildRichHistoryBar === 'function'
        ? buildRichHistoryBar(() => {
            const active = isSubtree && typeof activeChapterSubtreeEntry === 'function' ? activeChapterSubtreeEntry(chapter) : null
            if (active) return active
            const entry = richChapterEditors.get(chapter.id)
            return entry && entry.mode !== 'body' && entry.mode !== 'subtree' && entry.handle && entry.handle.view ? entry : null
          })
        : null
      const aiTrigger = typeof buildAiTriggerButton === 'function'
        ? buildAiTriggerButton(() => {
            const active = isSubtree && typeof activeChapterSubtreeEntry === 'function' ? activeChapterSubtreeEntry(chapter) : null
            return active && active.chapter ? active.chapter : chapter
          })
        : h('button', {
            class: 'wd-btn wd-btn-sm wd-ai-trigger', type: 'button',
            title: 'AI 起草：选择模型、填写补充要求，生成初稿或续写（选中正文可润色 / 修订）',
            dataset: { aiBtn: '1' }, 'aria-haspopup': 'dialog',
            onClick: e => toggleAiPopover(e.currentTarget, chapter),
          }, ic('spark', 13), 'AI 起草')
      // 顶行（与全文共用 buildDocTopbar）：保存/撤销/重做 ｜ 格式工具条槽 ｜ AI 辅助 + 版本提交，并为一行
      const topbar = buildDocTopbar({
        className: 'wd-chapter-actions', leftClass: 'wd-chapter-actions-left',
        historyBar, aiTrigger, commitReady,
      })
      const editor = h('div', { class: 'wd-editor' },
        h('div', { class: 'wd-chapter-head wd-chapter-head-actions' }, topbar),
        h('div', { class: 'wd-editor-split' },
          h('div', { class: 'wd-editor-main' },
            // 与 ④ 全稿一致：滚动发生在纸外的 .wd-paper-scroll（滚动条贴在居中栏最右、纸张之外），纸卡随内容增高
            h('div', { class: 'wd-paper-scroll wd-scroll', dataset: { scrollKey: 'chapter:' + chapter.id } }, paper),
            (typeof renderPreview === 'function' ? renderPreview() : null),
          ),
        ),
        foot,
      )
      // 子树连续纸面的工具条随纸面一起构建：挪进顶栏槽位，纸内不再单独占一行
      if (typeof adoptInlineDocToolbar === 'function') adoptInlineDocToolbar(editor)
      setTimeout(() => {
        updateReviseBtn()
      }, 0)
      return editor
    }

    /* ── 引用问题：统一说明弹窗 + 就地处理入口（④ 右栏检查、底栏、大纲与「查看全部」弹窗共用） ── */
    function citeIssueReasonText(reason) {
      return reason === 'missing'
        ? '这条引用键不在项目文献池里：导出时会显示成 [?缺失文献:键]，读者看不到正式引文和文后条目。'
        : '这篇文献在文献池里，但还没分配给本章：只作提醒，不影响导出；如果你本来就打算在这里引用它，把它加进本节的文献范围即可。'
    }

    function citeIssueHowtoText(reason) {
      return reason === 'missing'
        ? '怎么处理：到「文献」页签搜索并添加这篇文献；如果只是引用键写错了，在正文里把键改成正确的 [[cite:键]]。'
        : '怎么处理：到「文献」页签点「修改范围…」，把这篇文献勾选进本节可引文献；不需要处理可以忽略这条提醒。'
    }

    /** 跳到对应章节的 ③ 编辑视图并打开右栏「文献」页签，就地补文献 / 改引用键 / 调整本节可引范围。 */
    function gotoCiteIssueFix(item) {
      if (!item || !item.chapterId) return
      S.ui.selectedChapterId = item.chapterId
      S.ui.matTab = 'refs'
      if (S.ui.mode === 'write') { if (typeof refreshChapterView === 'function') refreshChapterView(); else render() }
      else setMode('write')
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
          h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, '关闭'),
          item.chapterId
            ? h('button', { class: 'wd-btn wd-btn-primary', type: 'button', onClick: () => { closeAllModals(); gotoCiteIssueFix(item) } }, '去这一节处理')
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
        const r = await api(`/projects/${S.data.project.id}/citations/check`)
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
                h('div', { class: 'wd-form-hint', style: { marginTop: '8px' } }, '点击任意一条可看原因说明并跳到对应章节处理；「缺失」在导出时会显示为 [?缺失文献:键]，「未分配」仅作提醒。'),
              )
            : h('div', { class: 'wd-dialog-text' }, '没有发现引用问题。'),
          footer: [h('button', { class: 'wd-btn', onClick: () => closeModal() }, '关闭')],
        })
      } catch (e) { toast(e.message, 'err') }
    }

