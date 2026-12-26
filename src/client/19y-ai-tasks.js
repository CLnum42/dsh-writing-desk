    /* ───────────────────────── render: AI 任务记录（项目级 ai-tasks.json，第七轮） ───────────────────────── */


    function aiTaskStatusText(status) {
      return status === 'error' ? '失败' : status === 'aborted' ? '已中止' : '成功'
    }

    function aiTaskDurationText(ms) {
      const n = Number(ms) || 0
      if (n < 1000) return `${n} ms`
      if (n < 60000) return `${(n / 1000).toFixed(n < 10000 ? 1 : 0)} s`
      return `${Math.floor(n / 60000)} 分 ${Math.round((n % 60000) / 1000)} 秒`
    }

    function aiTaskScopeText(t) {
      const s = t.scope || {}
      const bits = []
      if (s.chapterTitle) bits.push(`章节：${s.chapterTitle}`)
      else if (s.chapterId) bits.push(`章节 ${s.chapterId}`)
      if (s.noteTitle) bits.push(`笔记：${s.noteTitle}`)
      else if (s.noteId) bits.push(`笔记 ${s.noteId}`)
      if (s.mode) bits.push(`模式：${s.mode}`)
      return bits.join(' · ')
    }

    function aiTasksFiltered(st) {
      const tasks = Array.isArray(st.tasks) ? st.tasks : []
      return tasks.filter(t => {
        if (st.status && st.status !== 'all' && t.status !== st.status) return false
        if (st.route && st.route !== 'all' && t.route !== st.route) return false
        return true
      })
    }

    function aiTasksModalAlive(st) {
      return !!(st && S.transient.aiTasksModalState === st && S.data.project && S.data.project.id === st.pid)
    }

    function aiTasksNormalizeFilter(st) {
      if (st && st.route && st.route !== 'all' && !(st.tasks || []).some(t => t.route === st.route)) st.route = 'all'
    }

    async function loadAiTasks() {
      const st = S.transient.aiTasksModalState
      if (!st || !aiTasksModalAlive(st)) return
      st.loading = true
      st.error = ''
      paintAiTasksModal()
      try {
        const r = await fetchAiTasksRequest(st.pid)
        if (!aiTasksModalAlive(st)) return
        st.tasks = Array.isArray(r.tasks) ? r.tasks : []
        st.labels = r.labels && typeof r.labels === 'object' ? r.labels : {}
        aiTasksNormalizeFilter(st)
        st.loading = false
        st.loaded = true
        paintAiTasksModal()
      } catch (e) {
        if (!aiTasksModalAlive(st)) return
        st.loading = false
        st.error = (e && e.message) || String(e)
        paintAiTasksModal()
      }
    }

    async function openAiTasksModal() {
      if (!S.data.project) return
      const st = { pid: S.data.project.id, loading: true, loaded: false, error: '', tasks: [], labels: {}, status: 'all', route: 'all', expanded: '' }
      S.transient.aiTasksModalState = st
      const body = h('div', { class: 'wd-aitasks' })
      const overlay = showModal({
        title: 'AI 任务记录',
        width: 880,
        content: body,
        footer: [
          h('button', { class: 'wd-btn wd-btn-sm wd-btn-danger', type: 'button', dataset: { aiTasksClear: '1' }, onClick: async () => {
            if (!st.tasks.length) return
            const ok = await confirmDialog({
              title: '清空 AI 任务记录？',
              message: `将删除当前项目的 ${st.tasks.length} 条 AI 任务记录（含已保存的提示词 / 回复与调用元数据），不影响正文、版本快照与 AI 对话历史。`,
              confirmText: '清空记录',
              danger: true,
            })
            if (!ok || !aiTasksModalAlive(st)) return
            try {
              await clearAiTasksRequest(st.pid)
              if (!aiTasksModalAlive(st)) return
              st.tasks = []
              st.expanded = ''
              st.route = 'all'
              paintAiTasksModal()
              toast('AI 任务记录已清空')
            } catch (e) { if (aiTasksModalAlive(st)) toast((e && e.message) || '清空失败', 'err') }
          } }, '清空记录'),
          h('span', { class: 'grow' }),
          h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, '知道了'),
        ],
        onClose: () => { if (S.transient.aiTasksModalState === st) S.transient.aiTasksModalState = null; S.transient.aiTasksBodyEl = null },
      })
      S.transient.aiTasksBodyEl = overlay.querySelector('.wd-modal-body')
      paintAiTasksModal()
      await loadAiTasks()
    }

    function paintAiTasksModal() {
      const st = S.transient.aiTasksModalState
      if (!st || !S.transient.aiTasksBodyEl) return
      if (st.loading && !st.loaded) {
        S.transient.aiTasksBodyEl.replaceChildren(h('div', { class: 'wd-aitasks-empty' }, '正在读取 AI 任务记录…'))
        return
      }
      if (st.error && !st.loaded) {
        S.transient.aiTasksBodyEl.replaceChildren(
          h('div', { class: 'wd-aitasks-error' }, st.error),
          h('button', { class: 'wd-btn wd-btn-sm', type: 'button', onClick: () => loadAiTasks() }, '重试'),
        )
        return
      }
      const all = Array.isArray(st.tasks) ? st.tasks : []
      const list = aiTasksFiltered(st)
      const okCount = all.filter(t => t.status === 'ok').length
      const badCount = all.filter(t => t.status !== 'ok').length
      const routeKeys = [...new Set(all.map(t => t.route).filter(Boolean))]
      const chip = (key, label, n) => h('button', {
        class: 'wd-seg-btn' + (st.status === key ? ' on' : ''),
        type: 'button',
        'aria-pressed': String(st.status === key),
        onClick: () => { st.status = key; paintAiTasksModal() },
      }, `${label} ${n}`)
      const routeSel = h('select', { class: 'wd-input wd-input-sm wd-aitasks-kind', 'aria-label': '按任务类型筛选', onChange: e => { st.route = e.currentTarget.value; paintAiTasksModal() } },
        h('option', { value: 'all' }, `全部类型（${all.length}）`),
        ...routeKeys.map(k => h('option', { value: k, selected: st.route === k ? 'selected' : null }, `${(st.labels && st.labels[k]) || k}（${all.filter(t => t.route === k).length}）`)),
      )
      const cards = list.map(t => {
        const open = st.expanded === t.id
        const redacted = t.contentRedacted === true
        return h('div', { class: 'wd-aitask' + (open ? ' is-open' : '') + (t.status === 'ok' ? '' : ' is-bad'), dataset: { aiTaskId: t.id } },
          h('div', { class: 'wd-aitask-head' },
            h('div', { class: 'wd-aitask-main' },
              h('div', { class: 'wd-aitask-title' },
                h('span', { class: 'wd-aitask-label' }, t.label || t.route),
                h('span', { class: 'wd-aitask-status' + (t.status === 'ok' ? ' is-ok' : ' is-bad') }, aiTaskStatusText(t.status)),
              ),
              h('div', { class: 'wd-aitask-meta' },
                [fmtTime(t.at), t.model ? `${t.provider ? t.provider + ' / ' : ''}${t.model}` : '', aiTaskDurationText(t.durationMs),
                  redacted ? '提示词 / 回复内容未保存' : `提示词 ${t.promptChars || 0} 字`, redacted ? '' : `回复 ${t.responseChars || 0} 字`].filter(Boolean).join(' · ')),
              aiTaskScopeText(t) ? h('div', { class: 'wd-aitask-scope' }, aiTaskScopeText(t)) : null,
            ),
            h('div', { class: 'wd-aitask-acts' },
              h('button', { class: 'wd-btn wd-btn-sm', type: 'button', 'aria-expanded': String(open), onClick: () => { st.expanded = open ? '' : t.id; paintAiTasksModal() } }, open ? '收起' : (redacted ? '查看元数据' : '查看提示词 / 回复')),
              h('button', { class: 'wd-iconbtn wd-aitask-del', type: 'button', title: '删除这条任务记录', 'aria-label': '删除这条任务记录', onClick: async () => {
                try {
                  await deleteAiTaskRequest(st.pid, t.id)
                  if (!aiTasksModalAlive(st)) return
                  st.tasks = st.tasks.filter(x => x.id !== t.id)
                  if (st.expanded === t.id) st.expanded = ''
                  aiTasksNormalizeFilter(st)
                  paintAiTasksModal()
                  toast('已删除这条 AI 任务记录')
                } catch (e) { if (aiTasksModalAlive(st)) toast((e && e.message) || '删除失败', 'err') }
              } }, ic('trash', 13)),
            ),
          ),
          open
            ? h('div', { class: 'wd-aitask-detail' },
                redacted
                  ? h('div', { class: 'wd-form-hint' }, '对话历史已关闭：仅保留调用元数据，不保存内容。')
                  : [h('div', { class: 'wd-aitask-sec-t' }, '提示词'),
                h('pre', { class: 'wd-aitask-pre' }, (t.prompt || '（无）') + (t.promptChars > (t.prompt || '').length ? '' : '')),
                t.system ? [h('div', { class: 'wd-aitask-sec-t' }, '系统提示词'), h('pre', { class: 'wd-aitask-pre' }, t.system)] : null,
                h('div', { class: 'wd-aitask-sec-t' }, t.error ? '错误' : '回复'),
                h('pre', { class: 'wd-aitask-pre' }, t.error || t.response || '（无）')],
              )
            : null,
        )
      })
      S.transient.aiTasksBodyEl.replaceChildren(
        h('div', { class: 'wd-aitasks-hero' },
          h('div', { class: 'wd-aitasks-hero-t' }, ic('spark', 15), ' AI 任务记录'),
          h('div', { class: 'wd-aitasks-hero-s' }, '最近 200 次模型调用的类型、模型、耗时与结果；仅存本机项目数据目录。'),
        ),
        h('div', { class: 'wd-aitasks-tools' },
          h('div', { class: 'wd-seg', role: 'group', 'aria-label': '按状态筛选' },
            chip('all', '全部', all.length), chip('ok', '成功', okCount), chip('error', '失败', all.filter(t => t.status === 'error').length), chip('aborted', '已中止', all.filter(t => t.status === 'aborted').length)),
          h('span', { class: 'grow' }),
          routeSel,
        ),
        !all.length
          ? h('div', { class: 'wd-aitasks-empty' }, '还没有 AI 任务记录；发起生成、修订或检查后会出现在这里。')
          : (!list.length
              ? h('div', { class: 'wd-aitasks-empty' }, '没有符合筛选条件的任务记录。')
              : h('div', { class: 'wd-aitasks-list' }, cards)),
      )
    }
