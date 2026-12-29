/* ───────────────────────── Zotero 改动同步（再同步） ───────────────────────── */

    /*
     * 采纳过来的批注是「当时那一刻」的快照。之后在 Zotero 里改了批注内容 / 颜色 / 页码 / 标签，
     * 或者把批注删了，项目这边并不知道。这里给出一个可先看后更新的入口：
     *   check → 分成「有改动（可直接更新）」「你手动改过（保留你的版本）」「Zotero 里已找不到（不自动删）」三组
     *   apply → 只更新勾选的那些；服务端重新抓取，手动改过的、已经找不到的一律跳过
     * 只读 Zotero，不写 Zotero。
     */

    const SYNC_CHANGE_LABEL = { content: 'lib.zotero.changeContent', title: 'lib.zotero.changeTitle', tags: 'lib.zotero.changeTags', color: 'lib.zotero.changeColor', page: 'lib.zotero.changePage', type: 'lib.zotero.changeType' }

    function syncClip(text, n) {
      const s = String(text == null ? '' : text)
      return s.length > n ? s.slice(0, n) + '…' : s
    }

    function openZoteroSyncModal() {
      if (!S.data.project) return
      const pid = S.data.project.id
      const st = { loading: true, error: '', data: null, sel: new Set(), applying: false, busy: false }
      const body = h('div', { class: 'wd-sync' })
      const foot = h('div', { class: 'wd-sync-foot' })

      const chip = (n, text, cls) => h('span', { class: 'wd-sync-stat' + (cls ? ' ' + cls : '') },
        h('b', null, String(n)), ' ', text)

      const diffBlock = (oldText, newText) => h('div', { class: 'wd-sync-diff' },
        h('div', { class: 'wd-sync-old', title: tr('lib.library.currentProjectOld') }, syncClip(oldText, 240) || tr('modal.empty')),
        h('div', { class: 'wd-sync-new', title: tr('lib.library.newZotero') }, syncClip(newText, 360) || tr('modal.empty')),
      )

      const memberChangeDetail = m => {
        const ch = Array.isArray(m.changes) ? m.changes : []
        const out = [h('div', { class: 'wd-sync-member-head' },
          h('span', { class: 'wd-badge wd-badge-accent' }, (tr('lib.zotero.memberIndexBadge', { n: m.index }))),
          h('span', { class: 'wd-sync-title', title: m.annotationId || '' }, syncClip(m.title || m.annotationId || '', 70)),
          ...ch.map(c => h('span', { class: 'wd-badge' }, SYNC_CHANGE_LABEL[c] ? tr(SYNC_CHANGE_LABEL[c]) : c)),
        )]
        if (m.legacy) out.push(h('div', { class: 'wd-form-hint' }, tr('lib.library.legacyMergedNoteHasNo')))
        if (ch.includes('content')) out.push(diffBlock(m.from.content, m.to.content))
        if (ch.includes('title')) out.push(h('div', { class: 'wd-sync-inline' }, h('span', { class: 'wd-sync-old' }, syncClip(m.from.title, 90)), ' → ', h('span', { class: 'wd-sync-new' }, syncClip(m.to.title, 90))))
        if (ch.includes('color')) out.push(h('div', { class: 'wd-sync-inline' }, tr('lib.library.color'), colorSwatch(m.from.color, 11), ' ', h('span', { class: 'wd-faint' }, colorLabel(m.from.color)), ' → ', colorSwatch(m.to.color, 11), ' ', h('span', null, colorLabel(m.to.color))))
        if (ch.includes('page')) out.push(h('div', { class: 'wd-sync-inline' }, (tr('lib.zotero.pageDiff', { fromP: m.from.page == null ? tr('lib.zotero.noneValue') : 'p.' + m.from.page, toP: m.to.page == null ? tr('lib.zotero.noneValue') : 'p.' + m.to.page }))))
        if (ch.includes('tags')) out.push(h('div', { class: 'wd-sync-inline' }, (tr('lib.zotero.tagsDiff', { fromT: (m.from.tags || []).join(tr('lib.ref.listSep')) || tr('lib.zotero.noneValue'), toT: (m.to.tags || []).join(tr('lib.ref.listSep')) || tr('lib.zotero.noneValue') }))))
        if (ch.includes('type')) out.push(h('div', { class: 'wd-sync-inline' }, tr('lib.library.typeAnnotationNoteChanged')))
        return h('div', { class: 'wd-sync-member' }, ...out)
      }

      const changeDetail = row => {
        const out = []
        if (Array.isArray(row.memberDiffs) && row.memberDiffs.length) {
          out.push(h('div', { class: 'wd-sync-members' },
            h('div', { class: 'wd-sync-members-head' }, (tr('lib.zotero.memberChangesHead', { n: row.memberDiffs.length }))),
            ...row.memberDiffs.map(memberChangeDetail),
          ))
          return out
        }
        if (row.changes.includes('content')) out.push(diffBlock(row.from.content, row.to.content))
        if (row.changes.includes('title')) out.push(h('div', { class: 'wd-sync-inline' }, h('span', { class: 'wd-sync-old' }, syncClip(row.from.title, 90)), ' → ', h('span', { class: 'wd-sync-new' }, syncClip(row.to.title, 90))))
        if (row.changes.includes('color')) out.push(h('div', { class: 'wd-sync-inline' }, tr('lib.library.color'), colorSwatch(row.from.color, 11), ' ', h('span', { class: 'wd-faint' }, colorLabel(row.from.color)), ' → ', colorSwatch(row.to.color, 11), ' ', h('span', null, colorLabel(row.to.color))))
        if (row.changes.includes('page')) out.push(h('div', { class: 'wd-sync-inline' }, (tr('lib.zotero.pageDiff', { fromP: row.from.page == null ? tr('lib.zotero.noneValue') : 'p.' + row.from.page, toP: row.to.page == null ? tr('lib.zotero.noneValue') : 'p.' + row.to.page }))))
        if (row.changes.includes('tags')) out.push(h('div', { class: 'wd-sync-inline' }, (tr('lib.zotero.tagsDiff', { fromT: (row.from.tags || []).join(tr('lib.ref.listSep')) || tr('lib.zotero.noneValue'), toT: (row.to.tags || []).join(tr('lib.ref.listSep')) || tr('lib.zotero.noneValue') }))))
        if (row.changes.includes('type')) out.push(h('div', { class: 'wd-sync-inline' }, tr('lib.library.typeAnnotationNoteChanged')))
        return out
      }

      const badges = row => (row.changes || []).map(c => h('span', { class: 'wd-badge' + (c === 'content' ? ' wd-badge-accent' : '') }, SYNC_CHANGE_LABEL[c] ? tr(SYNC_CHANGE_LABEL[c]) : c))

      const changedRow = row => {
        const on = st.sel.has(row.noteId)
        const cb = h('input', { type: 'checkbox', checked: on, 'aria-label': (tr('lib.zotero.updateNoteTitle', { title: row.title || tr('lib.zotero.untitledNoteName') })) })
        cb.addEventListener('change', () => {
          if (cb.checked) st.sel.add(row.noteId); else st.sel.delete(row.noteId)
          rowWrap.classList.toggle('on', cb.checked)
          paintFoot()
        })
        const rowWrap = h('label', { class: 'wd-sync-row' + (on ? ' on' : '') },
          cb,
          h('div', { class: 'wd-sync-main' },
            h('div', { class: 'wd-sync-head' }, h('span', { class: 'wd-sync-title' }, row.title || tr('lib.note.untitledNote')), ...badges(row)),
            ...changeDetail(row),
          ),
        )
        return rowWrap
      }

      const sectionHead = (title, hint, action) => h('div', { class: 'wd-sync-sec' },
        h('span', { class: 'wd-sync-sec-title' }, title),
        hint ? h('span', { class: 'wd-faint' }, hint) : null,
        action || null,
      )

      const paintFoot = () => {
        foot.innerHTML = ''
        if (st.loading || st.error || !st.data) {
          foot.appendChild(h('button', { class: 'wd-btn', onClick: () => closeModal() }, tr('modal.gotIt')))
          return
        }
        const n = st.sel.size
        const total = (st.data.changed || []).length
        foot.appendChild(h('span', { class: 'wd-faint', style: { marginRight: 'auto' } }, (total ? (tr('lib.zotero.selectedUpdatableRatio', { n, total })) : '')))
        foot.appendChild(h('button', {
          class: 'wd-btn wd-btn-primary',
          disabled: !n || st.applying,
          title: !n ? tr('lib.library.firstSelectNotesUpdate') : tr('lib.library.updateCheckedNotesZoteroS'),
          onClick: applySync,
        }, (st.applying ? (tr('lib.library.updating')) : ((n ? tr('lib.zotero.updateSelectedCount', { n }) : tr('lib.library.updateSelected'))))))
        foot.appendChild(h('button', { class: 'wd-btn', onClick: () => closeModal() }, tr('modal.gotIt')))
      }

      const paint = () => {
        body.innerHTML = ''
        if (st.loading) {
          body.appendChild(h('div', { class: 'wd-empty' }, tr('lib.library.checkingProjectNotesAgainstZotero')))
          paintFoot()
          return
        }
        if (st.error) {
          body.appendChild(h('div', { class: 'wd-err-text' }, st.error))
          paintFoot()
          return
        }
        const d = st.data
        const hasAny = d.changed.length || d.edited.length || d.deleted.length
        body.appendChild(h('div', { class: 'wd-sync-stats' },
          d.changed.length ? chip(d.changed.length, tr('lib.library.itemsChanged'), 'accent') : null,
          d.edited.length ? chip(d.edited.length, tr('lib.library.itemsChangedBothSides'), 'warn') : null,
          d.deleted.length ? chip(d.deleted.length, tr('lib.library.itemsNoLongerFoundZotero'), 'err') : null,
          d.unchanged ? chip(d.unchanged, tr('lib.ref.itemsMatch')) : null,
          d.failed ? chip(d.failed, tr('lib.library.itemSReferenceCouldNot')) : null,
          d.orphaned ? chip(d.orphaned, tr('lib.library.itemSReferenceIsNot')) : null,
        ))
        if (d.incremental) {
          body.appendChild(h('div', { class: 'wd-form-hint' }, tr('lib.library.noChangesFoundAnnotationsNot')))
        }
        if (d.errors && d.errors.length) {
          body.appendChild(h('div', { class: 'wd-form-hint' }, ((d.errors.length > 3 ? tr('lib.zotero.fetchFailedSome', { n: d.errors.length, names: d.errors.slice(0, 3).map(e => e.title || e.key).join(tr('lib.ref.listSep')) }) : tr('lib.zotero.fetchFailedAll', { n: d.errors.length, names: d.errors.slice(0, 3).map(e => e.title || e.key).join(tr('lib.ref.listSep')) })))))
        }
        if (!d.checked && !d.edited.length && !d.deleted.length) {
          body.appendChild(h('div', { class: 'wd-empty' }, d.orphaned ? tr('lib.library.sourceReferenceIsNoLonger') : tr('lib.library.noNotesAdoptedZoteroProject')))
        } else if (!hasAny) {
          body.appendChild(h('div', { class: 'wd-empty' }, (tr('lib.zotero.zoteroNotesUpToDate', { n: d.checked }))))
        }
        if (d.changed.length) {
          const allOn = d.changed.every(r => st.sel.has(r.noteId))
          const toggle = h('button', {
            class: 'wd-linkbtn',
            onClick: () => {
              if (allOn) st.sel.clear()
              else for (const r of d.changed) st.sel.add(r.noteId)
              paint()
            },
          }, allOn ? tr('lib.library.clearSelection') : tr('lib.material.selectAll2'))
          body.appendChild(sectionHead(tr('lib.zotero.sectionChangedCount', { n: d.changed.length }), tr('lib.library.selectItemsClickUpdateSelected'), toggle))
          const list = h('div', { class: 'wd-sync-list' }, d.changed.map(changedRow))
          body.appendChild(list)
        }
        if (d.edited.length) {
          body.appendChild(sectionHead(tr('lib.zotero.sectionEditedBothCount', { n: d.edited.length }), tr('lib.library.bothSidesChangedNothingIs')))
          body.appendChild(h('div', { class: 'wd-sync-list locked' }, d.edited.map(row => h('div', { class: 'wd-sync-row locked' },
            h('span', { class: 'wd-sync-lock', title: tr('lib.library.youEditedItManuallyZotero') }, ic('pen', 12)),
            h('div', { class: 'wd-sync-main' },
              h('div', { class: 'wd-sync-head' }, h('span', { class: 'wd-sync-title' }, row.title || tr('lib.note.untitledNote')), ...badges(row)),
              ...changeDetail(row),
              h('div', { class: 'wd-sync-actions' },
                h('button', {
                  class: 'wd-btn wd-btn-sm wd-btn-primary', disabled: st.busy,
                  title: tr('lib.library.keepLocalVersionDonT'),
                  onClick: () => noteAction(row.noteId, 'keep-local', tr('lib.library.yourVersionWasKeptWon')),
                }, tr('lib.library.keepMine')),
                h('button', {
                  class: 'wd-btn wd-btn-sm', disabled: st.busy,
                  title: tr('lib.library.overwriteZoteroVersionOldVersion'),
                  onClick: () => noteAction(row.noteId, 'take-remote', tr('lib.library.usedZoteroVersionOldVersion')),
                }, tr('lib.library.useZotero')),
                h('button', {
                  class: 'wd-btn wd-btn-sm', disabled: st.busy,
                  title: tr('lib.library.newZoteroVersionSavedAs'),
                  onClick: () => noteAction(row.noteId, 'fork-both', tr('lib.library.savedNewZoteroVersionAs')),
                }, tr('lib.library.keepBoth')),
              ),
            ),
          ))))
        }
        if (d.deleted.length) {
          body.appendChild(sectionHead(tr('lib.zotero.sectionMissingInZoteroCount', { n: d.deleted.length }), tr('lib.library.noLongerFoundZoteroIt')))
          body.appendChild(h('div', { class: 'wd-sync-list locked' }, d.deleted.map(row => h('div', { class: 'wd-sync-row locked' },
            h('span', { class: 'wd-sync-lock' }, ic('warn', 12)),
            h('div', { class: 'wd-sync-main' },
              h('div', { class: 'wd-sync-head' }, h('span', { class: 'wd-sync-title' }, row.title || tr('lib.note.untitledNote')), row.page !== null && row.page !== undefined ? h('span', { class: 'wd-badge' }, 'p.' + row.page) : null),
              (row.missingMemberIds && row.missingMemberIds.length) ? h('div', { class: 'wd-form-hint' }, (tr('lib.zotero.missingMembersLine', { ids: row.missingMemberIds.join(tr('lib.ref.listSep')) }))) : null,
              h('div', { class: 'wd-sync-actions' },
                h('button', {
                  class: 'wd-btn wd-btn-sm', disabled: st.busy,
                  title: tr('lib.library.unlinkSyncKeepLocalContent'),
                  onClick: () => noteAction(row.noteId, 'detach', tr('lib.library.convertedStandaloneNoteNoLonger')),
                }, tr('lib.library.convertStandaloneNote')),
              ),
            ),
          ))))
        }
        paintFoot()
      }

      const applySync = async () => {
        if (st.applying || !st.sel.size) return
        st.applying = true
        paintFoot()
        const sameProject = () => !!(S.data.project && S.data.project.id === pid)
        try {
          const r = await applyZoteroSyncRequest(pid, [...st.sel])
          if (!sameProject()) return
          let fresh = null
          try { fresh = (await fetchNotesSummaryRequest(pid)).notes } catch { /* ignore */ }
          if (!sameProject()) return
          if (Array.isArray(fresh)) setNotesData(fresh)
          invalidateNoteFullCache()
          refreshMaterialViews()
          const top = typeof topModal === 'function' ? topModal() : null
          if (top && top.overlay === modalOverlay) closeModal(true)
          const parts = [tr('lib.zotero.notesUpdatedCount', { n: r.updated })]
          if (r.skipped) parts.push(tr('lib.zotero.notesSkippedLocalOrMissing', { n: r.skipped }))
          if (r.errors && r.errors.length) parts.push(tr('lib.zotero.refsFetchFailedCount', { n: r.errors.length }))
          toast(parts.join(tr('lib.material.commaSep')))
        } catch (e) {
          if (!sameProject()) return
          st.applying = false
          st.error = tr('lib.library.updateFailed') + (e && e.message ? e.message : String(e))
          paint()
        }
      }

      const runCheck = () => {
        st.loading = true
        st.error = ''
        paint()
        return checkZoteroSyncRequest(pid)
          .then(d => {
            st.loading = false
            st.data = d
            st.sel = new Set((d.changed || []).map(r => r.noteId))
            paint()
          })
          .catch(e => {
            st.loading = false
            st.error = tr('lib.library.checkFailed') + (e && e.message ? e.message : String(e))
            paint()
          })
      }

      // 单条笔记动作：keep-local / take-remote / fork-both（冲突三选）、clear-edited（取消修改标记）、detach（转为独立笔记）
      const noteAction = async (noteId, action, okMsg) => {
        if (st.busy || !noteId) return
        st.busy = true
        paint()
        const sameProject = () => !!(S.data.project && S.data.project.id === pid)
        try {
          const r = await resolveZoteroSyncNoteRequest(pid, noteId, action)
          if (!sameProject()) return
          let fresh = null
          try { fresh = (await fetchNotesSummaryRequest(pid)).notes } catch { /* ignore */ }
          if (!sameProject()) return
          if (Array.isArray(fresh)) setNotesData(fresh)
          invalidateNoteFullCache()
          refreshMaterialViews()
          toast(okMsg, r && r.changed === false ? 'warn' : undefined)
          await runCheck()
        } catch (e) {
          if (!sameProject()) return
          toast(tr('lib.library.actionFailed') + (e && e.message ? e.message : String(e)), 'err')
        } finally {
          st.busy = false
          paint()
        }
      }

      const modalOverlay = showModal({ title: tr('lib.library.syncZoteroChanges'), width: 820, content: body, footer: foot })
      runCheck()
    }
