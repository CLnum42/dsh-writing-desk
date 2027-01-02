/* ── ② AI 提纲：结构诊断动作层（只读调用现有大纲检查接口，不写回、不建版本） ── */
    async function planAiRunDiagnosis(target) {
      if (!S.data.project) return
      const st = S.transient.planAi
      if (!st || st.diag.loading) return
      if (typeof requireModel === 'function' && !requireModel()) return
      st.diag.loading = true
      st.diag.error = ''
      st.view = 'diag'
      try { if (typeof renderAiWritingPanel === 'function') renderAiWritingPanel() } catch { /* ignore */ }
      const run = st.diag
      try {
    const r = await api(`/projects/${S.data.project.id}/outline/audit`, {
      method: 'POST', body: { provider: S.ui.model.provider, model: S.ui.model.model },
    })
    if (!S.transient.planAi || S.transient.planAi.chapterId !== st.chapterId) return
    run.result = r || {}
    run.loading = false
    run.done = true
      } catch (e) {
    if (!S.transient.planAi || S.transient.planAi.chapterId !== st.chapterId) return
    run.loading = false
    run.error = (e && e.message) || tr('settings.unknownError')
      }
      try { if (typeof renderAiWritingPanel === 'function') renderAiWritingPanel() } catch { /* ignore */ }
    }
