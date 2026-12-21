/* ───────────────────────── Zotero 改动同步（再同步） ───────────────────────── */

    /*
     * 采纳过来的批注是「当时那一刻」的快照。之后在 Zotero 里改了批注内容 / 颜色 / 页码 / 标签，
     * 或者把批注删了，项目这边并不知道。这里给出一个可先看后更新的入口：
     *   check → 分成「有改动（可直接更新）」「你手动改过（保留你的版本）」「Zotero 里已找不到（不自动删）」三组
     *   apply → 只更新勾选的那些；服务端重新抓取，手动改过的、已经找不到的一律跳过
     * 只读 Zotero，不写 Zotero。
     */

    const SYNC_CHANGE_LABEL = { content: '内容', title: '标题', tags: '标签', color: '颜色', page: '页码', type: '类型' }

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
        h('div', { class: 'wd-sync-old', title: '项目里现在的（旧）' }, syncClip(oldText, 240) || '（空）'),
        h('div', { class: 'wd-sync-new', title: 'Zotero 里的（新）' }, syncClip(newText, 360) || '（空）'),
      )

      const memberChangeDetail = m => {
        const ch = Array.isArray(m.changes) ? m.changes : []
        const out = [h('div', { class: 'wd-sync-member-head' },
          h('span', { class: 'wd-badge wd-badge-accent' }, `成员 ${m.index}`),
          h('span', { class: 'wd-sync-title', title: m.annotationId || '' }, syncClip(m.title || m.annotationId || '', 70)),
          ...ch.map(c => h('span', { class: 'wd-badge' }, SYNC_CHANGE_LABEL[c] || c)),
        )]
        if (m.legacy) out.push(h('div', { class: 'wd-form-hint' }, '旧合并笔记没有逐成员快照：只比较了成员内容'))
        if (ch.includes('content')) out.push(diffBlock(m.from.content, m.to.content))
        if (ch.includes('title')) out.push(h('div', { class: 'wd-sync-inline' }, h('span', { class: 'wd-sync-old' }, syncClip(m.from.title, 90)), ' → ', h('span', { class: 'wd-sync-new' }, syncClip(m.to.title, 90))))
        if (ch.includes('color')) out.push(h('div', { class: 'wd-sync-inline' }, '颜色：', colorSwatch(m.from.color, 11), ' ', h('span', { class: 'wd-faint' }, colorLabel(m.from.color)), ' → ', colorSwatch(m.to.color, 11), ' ', h('span', null, colorLabel(m.to.color))))
        if (ch.includes('page')) out.push(h('div', { class: 'wd-sync-inline' }, `页码：${m.from.page === null || m.from.page === undefined ? '无' : 'p.' + m.from.page} → ${m.to.page === null || m.to.page === undefined ? '无' : 'p.' + m.to.page}`))
        if (ch.includes('tags')) out.push(h('div', { class: 'wd-sync-inline' }, `标签：${(m.from.tags || []).join('、') || '无'} → ${(m.to.tags || []).join('、') || '无'}`))
        if (ch.includes('type')) out.push(h('div', { class: 'wd-sync-inline' }, '类型（批注 / 笔记）有变化'))
        return h('div', { class: 'wd-sync-member' }, ...out)
      }

      const changeDetail = row => {
        const out = []
        if (Array.isArray(row.memberDiffs) && row.memberDiffs.length) {
          out.push(h('div', { class: 'wd-sync-members' },
            h('div', { class: 'wd-sync-members-head' }, `Zotero 成员变化（${row.memberDiffs.length}）：`),
            ...row.memberDiffs.map(memberChangeDetail),
          ))
          return out
        }
        if (row.changes.includes('content')) out.push(diffBlock(row.from.content, row.to.content))
        if (row.changes.includes('title')) out.push(h('div', { class: 'wd-sync-inline' }, h('span', { class: 'wd-sync-old' }, syncClip(row.from.title, 90)), ' → ', h('span', { class: 'wd-sync-new' }, syncClip(row.to.title, 90))))
        if (row.changes.includes('color')) out.push(h('div', { class: 'wd-sync-inline' }, '颜色：', colorSwatch(row.from.color, 11), ' ', h('span', { class: 'wd-faint' }, colorLabel(row.from.color)), ' → ', colorSwatch(row.to.color, 11), ' ', h('span', null, colorLabel(row.to.color))))
        if (row.changes.includes('page')) out.push(h('div', { class: 'wd-sync-inline' }, `页码：${row.from.page === null || row.from.page === undefined ? '无' : 'p.' + row.from.page} → ${row.to.page === null || row.to.page === undefined ? '无' : 'p.' + row.to.page}`))
        if (row.changes.includes('tags')) out.push(h('div', { class: 'wd-sync-inline' }, `标签：${(row.from.tags || []).join('、') || '无'} → ${(row.to.tags || []).join('、') || '无'}`))
        if (row.changes.includes('type')) out.push(h('div', { class: 'wd-sync-inline' }, '类型（批注 / 笔记）有变化'))
        return out
      }

      const badges = row => (row.changes || []).map(c => h('span', { class: 'wd-badge' + (c === 'content' ? ' wd-badge-accent' : '') }, SYNC_CHANGE_LABEL[c] || c))

      const changedRow = row => {
        const on = st.sel.has(row.noteId)
        const cb = h('input', { type: 'checkbox', checked: on, 'aria-label': `更新「${row.title || '未命名笔记'}」` })
        cb.addEventListener('change', () => {
          if (cb.checked) st.sel.add(row.noteId); else st.sel.delete(row.noteId)
          rowWrap.classList.toggle('on', cb.checked)
          paintFoot()
        })
        const rowWrap = h('label', { class: 'wd-sync-row' + (on ? ' on' : '') },
          cb,
          h('div', { class: 'wd-sync-main' },
            h('div', { class: 'wd-sync-head' }, h('span', { class: 'wd-sync-title' }, row.title || '未命名笔记'), ...badges(row)),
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
          foot.appendChild(h('button', { class: 'wd-btn', onClick: () => closeModal() }, '关闭'))
          return
        }
        const n = st.sel.size
        const total = (st.data.changed || []).length
        foot.appendChild(h('span', { class: 'wd-faint', style: { marginRight: 'auto' } }, total ? `已选 ${n} / ${total} 条可更新` : ''))
        foot.appendChild(h('button', {
          class: 'wd-btn wd-btn-primary',
          disabled: !n || st.applying,
          title: !n ? '先勾选要更新的笔记' : '把勾选的笔记更新为 Zotero 现在的内容（你手动改过的不会动）',
          onClick: applySync,
        }, st.applying ? '正在更新…' : (n ? `更新所选（${n}）` : '更新所选')))
        foot.appendChild(h('button', { class: 'wd-btn', onClick: () => closeModal() }, '关闭'))
      }

      const paint = () => {
        body.innerHTML = ''
        if (st.loading) {
          body.appendChild(h('div', { class: 'wd-empty' }, '正在对照 Zotero 检查项目里的笔记……'))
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
          d.changed.length ? chip(d.changed.length, '条有改动', 'accent') : null,
          d.edited.length ? chip(d.edited.length, '条你手动改过（保留你的版本）', 'warn') : null,
          d.deleted.length ? chip(d.deleted.length, '条在 Zotero 里已找不到', 'err') : null,
          d.unchanged ? chip(d.unchanged, '条一致') : null,
          d.failed ? chip(d.failed, '条所属文献抓取失败') : null,
          d.orphaned ? chip(d.orphaned, '条所属文献不在项目里') : null,
        ))
        if (d.incremental) {
          body.appendChild(h('div', { class: 'wd-form-hint' }, '增量检查：本机 Zotero 版本比对没有发现相关改动，这次没有逐条重新抓取批注。'))
        }
        if (d.errors && d.errors.length) {
          body.appendChild(h('div', { class: 'wd-form-hint' }, `${d.errors.length} 篇文献这次没抓到：${d.errors.slice(0, 3).map(e => e.title || e.key).join('、')}${d.errors.length > 3 ? ' 等' : ''}（这些文献下的笔记没有参与检查）`))
        }
        if (!d.checked && !d.edited.length && !d.deleted.length) {
          body.appendChild(h('div', { class: 'wd-empty' }, d.orphaned ? '项目里来自 Zotero 的笔记所属的文献条目都已经不在项目文献列表里了，没法对照。' : '项目里还没有从 Zotero 采纳的笔记。'))
        } else if (!hasAny) {
          body.appendChild(h('div', { class: 'wd-empty' }, `对照了 ${d.checked} 条来自 Zotero 的笔记，和 Zotero 现在的内容一致，没有需要同步的改动。`))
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
          }, allOn ? '取消全选' : '全选')
          body.appendChild(sectionHead(`有改动（${d.changed.length}）`, '勾选后点右下「更新所选」；更新后内容、标题、标签、颜色、页码都会对齐 Zotero', toggle))
          const list = h('div', { class: 'wd-sync-list' }, d.changed.map(changedRow))
          body.appendChild(list)
        }
        if (d.edited.length) {
          body.appendChild(sectionHead(`两边都改过（${d.edited.length}）`, '这些笔记你在写作台里改过，Zotero 也有新版本；默认不会覆盖你。请逐条决定：保留我的 / 采用 Zotero（覆盖前自动备份）/ 并存两条（Zotero 新版另存为新笔记，你的版本转为独立笔记）'))
          body.appendChild(h('div', { class: 'wd-sync-list locked' }, d.edited.map(row => h('div', { class: 'wd-sync-row locked' },
            h('span', { class: 'wd-sync-lock', title: '你手动改过，Zotero 也有新版本' }, ic('pen', 12)),
            h('div', { class: 'wd-sync-main' },
              h('div', { class: 'wd-sync-head' }, h('span', { class: 'wd-sync-title' }, row.title || '未命名笔记'), ...badges(row)),
              ...changeDetail(row),
              h('div', { class: 'wd-sync-actions' },
                h('button', {
                  class: 'wd-btn wd-btn-sm wd-btn-primary', disabled: st.busy,
                  title: '保留写作台里的这一版；记下被拒绝的 Zotero 版本，Zotero 再改动前不再提示',
                  onClick: () => noteAction(row.noteId, 'keep-local', '已保留你的版本；Zotero 再改动前不再提示'),
                }, '保留我的'),
                h('button', {
                  class: 'wd-btn wd-btn-sm', disabled: st.busy,
                  title: '用 Zotero 现在的版本覆盖这条笔记；覆盖前自动备份，被覆盖的本地版本留在 localBackup 与 .sync-backups',
                  onClick: () => noteAction(row.noteId, 'take-remote', '已采用 Zotero 版本（旧版已备份）'),
                }, '采用 Zotero'),
                h('button', {
                  class: 'wd-btn wd-btn-sm', disabled: st.busy,
                  title: '把 Zotero 新版另存为一条新笔记并挂同一来源；你当前的版本保留为独立笔记',
                  onClick: () => noteAction(row.noteId, 'fork-both', '已按 Zotero 新版另存为新笔记，你的版本已保留'),
                }, '并存两条'),
              ),
            ),
          ))))
        }
        if (d.deleted.length) {
          body.appendChild(sectionHead(`在 Zotero 里已找不到（${d.deleted.length}）`, '批注可能被删了或移出了集合。不会自动删除；想保留可「转为独立笔记」（不再随 Zotero 同步），不需要的话可在素材页勾选它们，点「退回未导入」或删除'))
          body.appendChild(h('div', { class: 'wd-sync-list locked' }, d.deleted.map(row => h('div', { class: 'wd-sync-row locked' },
            h('span', { class: 'wd-sync-lock' }, ic('warn', 12)),
            h('div', { class: 'wd-sync-main' },
              h('div', { class: 'wd-sync-head' }, h('span', { class: 'wd-sync-title' }, row.title || '未命名笔记'), row.page !== null && row.page !== undefined ? h('span', { class: 'wd-badge' }, 'p.' + row.page) : null),
              (row.missingMemberIds && row.missingMemberIds.length) ? h('div', { class: 'wd-form-hint' }, `缺少成员：${row.missingMemberIds.join('、')}`) : null,
              h('div', { class: 'wd-sync-actions' },
                h('button', {
                  class: 'wd-btn wd-btn-sm', disabled: st.busy,
                  title: '解除与 Zotero 来源的同步关系，正文、标题、标签与章节关联原样保留；批注会转为普通笔记',
                  onClick: () => noteAction(row.noteId, 'detach', '已转为独立笔记，不再随 Zotero 同步'),
                }, '转为独立笔记'),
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
        try {
          const r = await api(`/projects/${pid}/notes/zotero-sync/apply`, { method: 'POST', body: { noteIds: [...st.sel] } })
          try { S.data.notes = (await api(`/projects/${pid}/notes?summary=1`)).notes || S.data.notes } catch { /* ignore */ }
          S.cache.noteFull = {}
          refreshChapterView()
          closeModal(true)
          const parts = [`已更新 ${r.updated} 条笔记`]
          if (r.skipped) parts.push(`跳过 ${r.skipped} 条（你手动改过，或 Zotero 里已找不到）`)
          if (r.errors && r.errors.length) parts.push(`${r.errors.length} 篇文献抓取失败`)
          toast(parts.join('，'))
        } catch (e) {
          st.applying = false
          st.error = '更新失败：' + (e && e.message ? e.message : String(e))
          paint()
        }
      }

      const runCheck = () => {
        st.loading = true
        st.error = ''
        paint()
        return api(`/projects/${pid}/notes/zotero-sync/check`, { method: 'POST' })
          .then(d => {
            st.loading = false
            st.data = d
            st.sel = new Set((d.changed || []).map(r => r.noteId))
            paint()
          })
          .catch(e => {
            st.loading = false
            st.error = '检查失败：' + (e && e.message ? e.message : String(e))
            paint()
          })
      }

      // 单条笔记动作：keep-local / take-remote / fork-both（冲突三选）、clear-edited（取消修改标记）、detach（转为独立笔记）
      const noteAction = async (noteId, action, okMsg) => {
        if (st.busy || !noteId) return
        st.busy = true
        paint()
        try {
          const r = await api(`/projects/${pid}/notes/${noteId}/zotero-sync/${action}`, { method: 'POST', body: {} })
          try { S.data.notes = (await api(`/projects/${pid}/notes?summary=1`)).notes || S.data.notes } catch { /* ignore */ }
          S.cache.noteFull = {}
          refreshChapterView()
          toast(okMsg, r && r.changed === false ? 'warn' : undefined)
          await runCheck()
        } catch (e) {
          toast('操作失败：' + (e && e.message ? e.message : String(e)), 'err')
        } finally {
          st.busy = false
          paint()
        }
      }

      showModal({ title: '同步 Zotero 改动', width: 820, content: body, footer: foot })
      runCheck()
    }
