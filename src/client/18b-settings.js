    /* ───────────────────────── 设置页面：Git / GitHub 云备份 与 本机备份偏好 ───────────────────────── */

    function gitSyncMessage(r) {
      if (!r) return '没有返回同步结果'
      if (r.skipped) return r.reason || '已跳过本次同步'
      if (r.ok) {
        if (r.committed && r.pushed) return `已提交 ${r.commit || ''} 并推送到 GitHub`
        if (r.pushed) return '已推送到 GitHub（没有新的改动需要提交）'
        if (r.committed) return `已在本地提交 ${r.commit || ''}（自动推送已关闭，未推送到 GitHub）`
        return '没有新的改动，也无需推送'
      }
      if (r.pushError) return '已提交到本地，但推送失败：' + r.pushError
      return '同步失败：' + (r.error || r.pushError || '未知错误')
    }

    function gitLogLine(entry) {
      const kindLabel = { commit: '提交', push: entry.ok ? '推送成功' : '推送失败', init: '初始化本地仓库', 'repo-create': '创建私有仓库', error: '同步异常' }[entry.kind] || entry.kind || '记录'
      const main = entry.kind === 'commit'
        ? (entry.message || '') + (entry.commit ? `（${entry.commit}）` : '') + (entry.files != null ? ` · ${entry.files} 项改动` : '')
        : entry.kind === 'push'
          ? (entry.ok ? `提交 ${entry.commit || ''} · 分支 ${entry.branch || ''}` : (entry.error || '推送失败'))
          : entry.kind === 'repo-create'
            ? `${entry.repo || ''}（私有仓库）`
            : entry.kind === 'init'
              ? `分支 ${entry.branch || 'main'}`
              : (entry.error || '')
      return h('div', { class: 'wd-git-logline' },
        h('span', { class: 't' }, fmtTime(entry.at) || ''),
        h('span', { class: 'k' + (entry.kind === 'push' && entry.ok === false || entry.kind === 'error' ? ' is-err' : '') }, kindLabel),
        h('span', { class: 'm' }, main),
      )
    }

    async function openSettingsPanel(tab) {
      let gitStatus = null
      let dataStatus = null
      let gitError = ''
      try { gitStatus = await api('/git/status') } catch (e) { gitError = e.message || '读取 Git 状态失败' }
      try { dataStatus = await api('/data/status') } catch { /* 本机状态读不到时仍可配置 Git */ }
      if (!S.data.models || !S.data.models.length) {
        try {
          const mr = await api('/models', { timeout: 8000 })
          const list = typeof normalizeModels === 'function' ? normalizeModels(mr && mr.models) : ((mr && mr.models) || [])
          if (list.length) S.data.models = list
        } catch { /* 模型列表读取失败时仍可填写偏好 */ }
      }
      showSettingsPanel(gitStatus, dataStatus, tab || 'git', gitError)
    }

    function showSettingsPanel(initialGit, initialData, initialTab, initialGitError) {
      let git = initialGit || null
      let data = initialData || {}
      let tab = initialTab === 'local' ? 'local' : initialTab === 'ai' ? 'ai' : initialTab === 'look' ? 'look' : 'git'
      let gitError = initialGitError || ''
      let repoName = 'writing-desk-data'
      let remoteDraft = git && git.remoteUrl ? git.remoteUrl : ''
      let branchDraft = git && git.branch ? git.branch : 'main'
      let autoPushDraft = git ? git.autoPush !== false : true
      let includeFilesDraft = git ? git.includeFiles !== false : true

      const body = h('div', { class: 'wd-settings-panel' })
      const status = h('div', { class: 'wd-form-hint' })

      function setStatus(text, cls = 'wd-form-hint') {
        status.textContent = text || ''
        status.className = cls
      }

      async function reloadGit(statusText, cls) {
        try {
          git = await api('/git/status')
          gitError = ''
        } catch (e) {
          gitError = e.message || '读取 Git 状态失败'
        }
        paint()
        if (statusText) setStatus(statusText, cls)
      }

      async function reloadAll(statusText, cls) {
        try { git = await api('/git/status'); gitError = '' } catch (e) { gitError = e.message || '读取 Git 状态失败' }
        try { data = await api('/data/status') } catch { /* keep old */ }
        if (git) {
          remoteDraft = git.remoteUrl || ''
          branchDraft = git.branch || 'main'
          autoPushDraft = git.autoPush !== false
          includeFilesDraft = git.includeFiles !== false
        }
        paint()
        if (statusText) setStatus(statusText, cls)
        if (typeof refreshBackupHealth === 'function') refreshBackupHealth()
      }

      function saveLocalBackupSettings(autoBackup, includeFiles, healthReminder, encryptBackups, keepRecent, keepDays, importantDays, trashDays, btn) {
        if (btn) btn.disabled = true
        setStatus('正在保存本机备份设置…')
        api('/data/settings', {
          method: 'PATCH',
          body: {
            autoBackup, includeFiles, healthReminder, encryptBackups,
            autoKeepRecent: Number(keepRecent || 24), autoKeepDays: Number(keepDays || 14),
            importantKeepDays: Number(importantDays || 30), trashRetentionDays: Number(trashDays === '' ? 0 : trashDays),
          },
        }).then(async r => {
          try { data = await api('/data/status') } catch { /* ignore */ }
          paint()
          setStatus('本机备份设置已保存')
          toast('本机备份设置已保存')
          if (typeof refreshBackupHealth === 'function') refreshBackupHealth()
        }).catch(e => {
          setStatus(e.message || '保存失败', 'wd-err-text')
          if (btn) btn.disabled = false
        })
      }

      async function doSyncNow(btn) {
        if (btn) btn.disabled = true
        setStatus('正在提交并推送到 GitHub…')
        try {
          const r = await api('/git/sync', { method: 'POST', body: {} })
          if (r.status) git = r.status
          else { try { git = await api('/git/status') } catch { /* ignore */ } }
          paint()
          const msg = gitSyncMessage(r)
          setStatus(msg + (r.warning ? `；${r.warning}` : ''), r.ok ? (r.warning ? 'wd-warn-text' : 'wd-ok-text') : 'wd-err-text')
          if (r.ok) toast(r.committed ? (r.pushed ? '已提交并推送到 GitHub' : '已提交到本地（自动推送已关闭）') : '没有新的改动需要提交')
          else toast(msg, 'err')
          if (typeof refreshBackupHealth === 'function') refreshBackupHealth()
        } catch (e) {
          setStatus(e.message || '同步失败', 'wd-err-text')
          toast(e.message || '同步失败', 'err')
        }
        if (btn) btn.disabled = false
      }

      function gitTab() {
        const frag = h('div', { class: 'wd-settings-tab' })
        const g = git || {}
        const gh = g.gh || {}
        const st = g.state || {}
        const configured = !!g.configured
        const ghText = !gh.available
          ? '未检测到 GitHub CLI（gh）。请先在本机安装 gh，或在 GitHub 网页手动创建私有仓库后把地址填到下方。'
          : gh.authenticated
            ? `已登录 GitHub CLI：${gh.login || '已认证'}（凭证由系统钥匙串 / gh 管理，写作台不保存 Token）`
            : '检测到 gh，但尚未登录。请先在终端执行 gh auth login，再回到这里创建或连接仓库。'

        frag.appendChild(h('div', { class: 'wd-settings-hero' },
          h('div', { class: 'wd-settings-hero-t' }, ic('save', 16), ' GitHub 私有仓库备份（Git）'),
          h('div', { class: 'wd-settings-hero-s' }, '直接在本机数据目录建立 Git 仓库，只跟踪写作核心数据（projects/ 下的项目 JSON、章节、版本、笔记与可选的资料原件）；backups/、回收站、自动修订历史等运行数据不进入 Git。'),
        ))
        if (gitError) frag.appendChild(h('div', { class: 'wd-data-note' }, ic('warn', 14), h('span', null, gitError)))

        // 当前状态
        frag.appendChild(h('div', { class: 'wd-data-section-t' }, '当前状态'))
        frag.appendChild(h('div', { class: 'wd-git-statusbar' + (configured ? (st.lastError ? ' is-err' : ' is-ok') : '') },
          h('div', { class: 'main' },
            h('div', { class: 't' }, configured ? `已连接${g.githubSlug ? ' · ' + g.githubSlug : ''}` : '尚未开启 Git 云端备份'),
            h('div', { class: 's' }, configured
              ? [
                  `分支 ${g.branch || 'main'}`,
                  g.repoInitialized ? '本地仓库已初始化' : '本地仓库未初始化',
                  g.ahead != null ? `${g.ahead} 个提交待推送` : '',
                  g.behind ? `远程领先 ${g.behind} 个提交（不会自动合并）` : '',
                  g.dirty != null ? `${g.dirty} 项未提交改动` : '',
                ].filter(Boolean).join(' · ')
              : '配置后，有改动时自动 commit + push（最多每 10 分钟一次）；项目「版本提交」默认立即 commit + push。'),
          ),
          configured ? h('div', { class: 'acts' },
            h('button', { class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', dataset: { gitSyncBtn: '1' }, onClick: e => doSyncNow(e.currentTarget) }, ic('refresh', 13), '立即提交并推送'),
          ) : null,
        ))
        if (configured) {
          const last = st.lastPushAt ? `最近成功推送：${fmtTime(st.lastPushAt)}` : '尚未成功推送过'
          const lastCommit = st.lastCommit ? ` · 最近提交 ${st.lastCommit}${st.lastMessage ? '「' + st.lastMessage + '」' : ''}` : ''
          frag.appendChild(h('div', { class: 'wd-data-sub' }, last + lastCommit + (st.lastError ? ` · 异常：${st.lastError}` : '')))
        }
        frag.appendChild(h('div', { class: 'wd-data-sub' }, ghText))

        // 一键创建私有仓库
        frag.appendChild(h('div', { class: 'wd-data-section-t' }, '方式一：创建新的 GitHub 私有仓库（推荐）'))
        const repoInput = h('input', { class: 'wd-input', placeholder: '仓库名，例如 writing-desk-data', value: repoName })
        repoInput.addEventListener('input', () => { repoName = repoInput.value })
        const createBtn = h('button', { class: 'wd-btn wd-btn-primary', type: 'button', dataset: { gitCreateRepoBtn: '1' }, onClick: async () => {
          createBtn.disabled = true
          setStatus('正在 GitHub 创建私有仓库并首次推送…')
          try {
            const r = await api('/git/repo', { method: 'POST', body: { name: repoName.trim() || 'writing-desk-data' } })
            const sm = gitSyncMessage(r.sync)
            await reloadAll(`已创建私有仓库 ${r.repo || ''}；${sm}`, r.sync && r.sync.ok ? 'wd-ok-text' : 'wd-warn-text')
            toast(r.sync && r.sync.ok ? 'GitHub 私有仓库已创建并完成首次备份' : '仓库已创建，但首次推送未完成，请查看提示')
          } catch (e) {
            setStatus(e.message || '创建私有仓库失败', 'wd-err-text')
            toast(e.message || '创建私有仓库失败', 'err')
          }
          createBtn.disabled = false
        } }, ic('plus', 13), '创建私有仓库并开启备份')
        frag.appendChild(h('div', { class: 'wd-settings-inline' }, repoInput, createBtn))
        frag.appendChild(h('div', { class: 'wd-data-sub' }, '在已登录的 GitHub 账号下创建同名仓库；如果仓库已存在，只有私有仓库会被重新连接，公开仓库会被拒绝。'))

        // 连接已有私有仓库
        frag.appendChild(h('div', { class: 'wd-data-section-t' }, '方式二：连接已有的 GitHub 私有仓库'))
        const remoteInput = h('input', { class: 'wd-input', placeholder: 'https://github.com/owner/repo.git 或 owner/repo', value: remoteDraft, dataset: { gitRemoteInput: '1' } })
        remoteInput.addEventListener('input', () => { remoteDraft = remoteInput.value })
        const branchInput = h('input', { class: 'wd-input wd-input-sm wd-settings-branch', value: branchDraft, placeholder: 'main', dataset: { gitBranchInput: '1' } })
        branchInput.addEventListener('input', () => { branchDraft = branchInput.value })
        const autoPushCk = h('input', { type: 'checkbox' })
        autoPushCk.checked = autoPushDraft
        autoPushCk.addEventListener('change', () => { autoPushDraft = autoPushCk.checked })
        const includeFilesCk = h('input', { type: 'checkbox' })
        includeFilesCk.checked = includeFilesDraft
        includeFilesCk.addEventListener('change', () => { includeFilesDraft = includeFilesCk.checked })
        frag.appendChild(h('div', { class: 'wd-settings-field' },
          h('label', null, '远程仓库地址'),
          remoteInput,
        ))
        frag.appendChild(h('div', { class: 'wd-settings-field wd-settings-branch-row' },
          h('label', null, '分支'),
          branchInput,
        ))
        frag.appendChild(h('label', { class: 'wd-settings-check' }, autoPushCk, ' 自动推送到 GitHub（版本提交和自动备份默认 commit + push；关闭后只做本地 commit）'))
        frag.appendChild(h('label', { class: 'wd-settings-check' }, includeFilesCk, ' 同步资料原件（项目 files/ 下上传的 PDF、图片等；单个文件超过 45MB 会自动跳过并提示）'))
        const saveRow = h('div', { class: 'wd-settings-actions' },
          h('button', { class: 'wd-btn wd-btn-primary', type: 'button', dataset: { gitSaveBtn: '1' }, onClick: async e => {
            const btn = e.currentTarget
            btn.disabled = true
            setStatus('正在保存 Git 配置并校验私有仓库…')
            try {
              const r = await api('/git/settings', {
                method: 'PUT',
                body: { remoteUrl: remoteDraft.trim(), branch: branchDraft.trim() || 'main', autoPush: autoPushDraft, includeFiles: includeFilesDraft },
              })
              if (r.settings) git = r.settings
              try { data = await api('/data/status') } catch { /* ignore */ }
              // 重新从接口取一次完整状态，保证 compose 状态字段最新
              try { git = await api('/git/status') } catch { /* keep r.settings */ }
              if (git) {
                remoteDraft = git.remoteUrl || ''
                branchDraft = git.branch || 'main'
                autoPushDraft = git.autoPush !== false
                includeFilesDraft = git.includeFiles !== false
              }
              paint()
              const sm = r.sync ? gitSyncMessage(r.sync) : 'Git 配置已保存'
              const bad = !!(r.sync && !r.sync.ok && !r.sync.committed && !r.sync.pushed) || !!(r.sync && r.sync.pushError)
              setStatus(sm, bad ? 'wd-err-text' : (r.sync && r.sync.warning ? 'wd-warn-text' : 'wd-ok-text'))
              toast(bad ? '配置已保存，但首次同步未成功' : 'Git 配置已保存', bad ? 'warn' : '')
              if (typeof refreshBackupHealth === 'function') refreshBackupHealth()
            } catch (err) {
              setStatus(err.message || '保存 Git 配置失败', 'wd-err-text')
              toast(err.message || '保存 Git 配置失败', 'err')
            }
            btn.disabled = false
          } }, ic('check', 13), '保存并连接'),
          configured ? h('button', { class: 'wd-btn wd-btn-danger', type: 'button', dataset: { gitDisconnectBtn: '1' }, onClick: async () => {
            const ok = await confirmDialog({
              title: '停止 Git / GitHub 备份？',
              message: '会停止自动提交和推送并解除远程绑定；不会删除本机的 .git 历史，也不会删除 GitHub 上的私有仓库。之后可随时重新连接。',
              confirmText: '停止备份',
              danger: true,
            })
            if (!ok) return
            setStatus('正在停止 Git 备份…')
            try {
              await api('/git/settings', { method: 'PUT', body: { remoteUrl: '', enabled: false } })
              await reloadAll('已停止 Git 云端备份（本地历史与远程仓库均保留）')
              toast('已停止 Git 云端备份')
            } catch (err) {
              setStatus(err.message || '停止失败', 'wd-err-text')
            }
          } }, '断开 / 停止备份') : null,
        )
        frag.appendChild(saveRow)
        frag.appendChild(h('div', { class: 'wd-data-note' }, ic('warn', 14), h('span', null,
          '只允许私有仓库：连接公开仓库会被拒绝；凭证通过 gh / 系统钥匙串管理，不写入设置或日志。远程有新提交时只会停止并提示，永不 force push、不会自动合并 JSON 数据。')))

        // 日志
        if (Array.isArray(g.log) && g.log.length) {
          frag.appendChild(h('div', { class: 'wd-data-section-t' }, '最近 Git 同步记录'))
          frag.appendChild(h('div', { class: 'wd-git-log' }, g.log.slice(0, 12).map(gitLogLine)))
        }
        frag.appendChild(h('div', { class: 'wd-data-section-t' }, '换一台电脑怎么恢复'))
        frag.appendChild(h('div', { class: 'wd-data-sub' },
          '在新电脑退出写作台后，把私有仓库 clone 到写作台数据目录（或先备份原目录再 clone）；打开写作台后在「设置」里重新连接该私有仓库即可继续同步。GitHub 是异地副本，本机自动备份、覆盖前保护、删除前快照与修订历史仍会保留。'))
        return frag
      }


      function aiTab() {
        const frag = h('div', { class: 'wd-settings-tab' })
        const proj = S.data.project
        frag.appendChild(h('div', { class: 'wd-settings-hero' },
          h('div', { class: 'wd-settings-hero-t' }, ic('spark', 16), ' AI 辅助偏好'),
          h('div', { class: 'wd-settings-hero-s' }, '为当前写作项目设置默认模型、长期学术语气与术语偏好。偏好只影响之后发起的 AI 调用，不会自动改写任何正文、规划或笔记。'),
        ))
        if (!proj) {
          frag.appendChild(h('div', { class: 'wd-data-note' }, ic('warn', 14), h('span', null, '当前没有打开写作项目。请先从首页进入一个项目，再回到设置里配置它的 AI 偏好。')))
          return frag
        }
        const models = Array.isArray(S.data.models) ? S.data.models : []
        const curModel = proj.model && proj.model.provider && proj.model.model ? { provider: proj.model.provider, model: proj.model.model } : null
        const modelSel = h('select', { class: 'wd-input', dataset: { aiModelSel: '1' }, 'aria-label': '项目默认模型' })
        modelSel.appendChild(h('option', { value: '' }, '跟随右上角当前模型（不固定）'))
        const seen = new Set([''])
        for (const m of models) {
          const v = modelValue(m)
          if (seen.has(v)) continue
          seen.add(v)
          modelSel.appendChild(h('option', { value: v }, m.name === m.model ? m.model : `${m.name} · ${m.model}`))
        }
        if (curModel) {
          const v = modelValue(curModel)
          if (!seen.has(v)) modelSel.appendChild(h('option', { value: v }, `${curModel.model}（项目当前值）`))
          modelSel.value = v
        } else modelSel.value = ''
        const toneIn = h('textarea', {
          class: 'wd-input wd-form-textarea', rows: 3, maxlength: '500', dataset: { aiToneInput: '1' },
          placeholder: '例如：严谨、克制的中文学术书面语；结论明确，避免空泛形容词与口水话。',
          value: proj.aiTone || '',
        })
        const termIn = h('textarea', {
          class: 'wd-input wd-form-textarea', rows: 4, maxlength: '1000', dataset: { aiTerminologyInput: '1' },
          placeholder: '例如：统一使用「异化 / 归化」；人名译名以译本版权页为准；引用格式只写作者与页码。',
          value: proj.aiTerminology || '',
        })
        frag.appendChild(h('div', { class: 'wd-data-section-t' }, '项目 AI 默认设置'))
        frag.appendChild(h('div', { class: 'wd-settings-field' },
          h('label', null, '项目默认模型'),
          modelSel,
          h('div', { class: 'wd-data-sub' }, '选择固定模型后，进入这个项目会自动切换到该模型；留空则跟随右上角当前选中的模型。'),
        ))
        frag.appendChild(h('div', { class: 'wd-settings-field' },
          h('label', null, '长期学术语气（最多 500 字）'),
          toneIn,
          h('div', { class: 'wd-data-sub' }, '会附加到生成、修订、检查、规划、笔记摘要 / 要点、挂接建议与阅读小结的系统提示末尾。'),
        ))
        frag.appendChild(h('div', { class: 'wd-settings-field' },
          h('label', null, '术语与人名偏好（最多 1000 字）'),
          termIn,
          h('div', { class: 'wd-data-sub' }, '用来统一译名、理论术语、体例与引证习惯；请只写长期稳定的偏好，不要把单次任务要求写在这里。'),
        ))
        frag.appendChild(h('div', { class: 'wd-data-section-t' }, '数据说明'))
        frag.appendChild(h('div', { class: 'wd-data-note' }, ic('warn', 14), h('span', null,
          '触发生成时，所选范围内的章节文字、笔记、所选批注与相关资料会发送给当前模型服务。偏好文本会随每次调用发送；写作台不会在后台自动调用 AI，也不会把偏好写入正文或版本快照。')))
        frag.appendChild(h('div', { class: 'wd-settings-actions' },
          h('button', {
            class: 'wd-btn wd-btn-primary', type: 'button', dataset: { aiSaveBtn: '1' },
            onClick: async e => {
              const btn = e.currentTarget
              btn.disabled = true
              setStatus('正在保存 AI 偏好…')
              try {
                let chosen = null
                if (modelSel.value) {
                  chosen = models.find(m => modelValue(m) === modelSel.value) || curModel
                  if (chosen) chosen = { provider: chosen.provider, model: chosen.model }
                }
                const r = await api(`/projects/${proj.id}`, {
                  method: 'PATCH',
                  body: { model: chosen, aiTone: String(toneIn.value || ''), aiTerminology: String(termIn.value || '') },
                })
                const fresh = (r && r.project) || null
                if (fresh) {
                  S.data.project = { ...S.data.project, ...fresh }
                  if (Array.isArray(S.data.projects)) S.data.projects = S.data.projects.map(x => x && x.id === proj.id ? { ...x, ...fresh } : x)
                  if (chosen) {
                    S.ui.model = { provider: chosen.provider, model: chosen.model }
                    try { localStorage.setItem(MODEL_KEY, JSON.stringify(S.ui.model)) } catch { /* ignore */ }
                  }
                  paint()
                  setStatus('AI 偏好已保存（项目：' + (fresh.name || S.data.project.name || '') + '）', 'wd-ok-text')
                  toast('AI 偏好已保存')
                  try { if (typeof refreshRegion === 'function') refreshRegion('topbar') } catch { /* ignore */ }
                } else {
                  setStatus('AI 偏好已保存')
                  toast('AI 偏好已保存')
                }
              } catch (err) {
                setStatus((err && err.message) || '保存 AI 偏好失败', 'wd-err-text')
                toast((err && err.message) || '保存 AI 偏好失败', 'err')
              }
              btn.disabled = false
            },
          }, ic('check', 13), '保存 AI 设置'),
        ))
        return frag
      }

      function localTab() {
        const frag = h('div', { class: 'wd-settings-tab' })
        const settings = data.settings || {}
        frag.appendChild(h('div', { class: 'wd-settings-hero' },
          h('div', { class: 'wd-settings-hero-t' }, ic('save', 16), ' 本机自动备份与提醒'),
          h('div', { class: 'wd-settings-hero-s' }, '本机保护是最后一道防线：自动滚动备份、覆盖前保护（pre-restore）、删除前快照（pre-purge）和自动修订历史；GitHub 私有仓库负责异地历史。'),
        ))
        const autoCk = h('input', { type: 'checkbox' }); autoCk.checked = settings.autoBackup !== false
        const filesCk = h('input', { type: 'checkbox' }); filesCk.checked = settings.includeFiles !== false
        const healthCk = h('input', { type: 'checkbox' }); healthCk.checked = settings.healthReminder !== false
        const encryptCk = h('input', { type: 'checkbox' }); encryptCk.checked = settings.encryptBackups === true
        const keepRecentInput = h('input', { class: 'wd-input wd-input-sm wd-input-num', type: 'number', min: '5', max: '200', value: String(settings.autoKeepRecent != null ? settings.autoKeepRecent : 24) })
        const keepDaysInput = h('input', { class: 'wd-input wd-input-sm wd-input-num', type: 'number', min: '1', max: '365', value: String(settings.autoKeepDays != null ? settings.autoKeepDays : 14) })
        const importantDaysInput = h('input', { class: 'wd-input wd-input-sm wd-input-num', type: 'number', min: '1', max: '365', value: String(settings.importantKeepDays != null ? settings.importantKeepDays : 30) })
        const trashDaysInput = h('input', { class: 'wd-input wd-input-sm wd-input-num', type: 'number', min: '0', max: '3650', value: String(settings.trashRetentionDays != null ? settings.trashRetentionDays : 0) })

        frag.appendChild(h('div', { class: 'wd-data-section-t' }, '自动备份与导出默认值'))
        frag.appendChild(h('div', { class: 'wd-settings-stack' },
          h('label', { class: 'wd-settings-check' }, autoCk, ' 自动滚动备份（本机，有改动且间隔 ≥1 小时；仅文本数据）'),
          h('label', { class: 'wd-settings-check' }, filesCk, ' 手动导出时默认包含资料原件（files/ 下上传文件）'),
          h('label', { class: 'wd-settings-check' }, encryptCk, ' 手动导出默认勾选加密备份包（自动备份与覆盖前保护始终不加密）'),
          h('label', { class: 'wd-settings-check' }, healthCk, ' 首页显示备份健康提醒（本机自动备份失败 / 校验失败 / GitHub 推送失败时提示细条）'),
        ))
        frag.appendChild(h('div', { class: 'wd-data-section-t' }, '备份保留策略'))
        frag.appendChild(h('div', { class: 'wd-data-retention' },
          h('div', { class: 'wd-data-sub' }, '重要项目在项目设置里标记；修改后点下方「保存本机设置」。'),
          h('label', null, '自动备份保留最近 ', keepRecentInput, ' 份'),
          h('label', null, '普通项目每日保留 ', keepDaysInput, ' 天'),
          h('label', null, '重要项目每日保留 ', importantDaysInput, ' 天'),
          h('label', null, '回收站超期提示 ', trashDaysInput, ' 天（0 = 不提示；仅统计提示，永不自动删除）'),
        ))
        frag.appendChild(h('div', { class: 'wd-settings-actions' },
          h('button', { class: 'wd-btn wd-btn-primary', type: 'button', dataset: { localSaveBtn: '1' }, onClick: e => saveLocalBackupSettings(
            autoCk.checked, filesCk.checked, healthCk.checked, encryptCk.checked,
            keepRecentInput.value || 24, keepDaysInput.value || 14, importantDaysInput.value || 30, trashDaysInput.value,
            e.currentTarget,
          ) }, ic('check', 13), '保存本机设置'),
          h('button', { class: 'wd-btn', type: 'button', onClick: () => { closeModal(true); openDataPanel() } }, ic('save', 13), '打开数据与备份'),
        ))
        frag.appendChild(h('div', { class: 'wd-data-sub' }, '当前项目占用：' + fmtSize(data.totalBytes || 0) + (data.historyCount ? ` · 本地自动修订历史 ${data.historyCount} 份/${fmtSize(data.historyBytes || 0)}` : '') + '。'))
        return frag
      }

      function lookTab() {
        const frag = h('div', { class: 'wd-settings-tab' })
        frag.appendChild(h('div', { class: 'wd-settings-hero' },
          h('div', { class: 'wd-settings-hero-t' }, ic('pen', 16), ' 外观'),
          h('div', { class: 'wd-settings-hero-s' }, '纸面主题、正文首行缩进与纸纹只影响显示，不改文稿内容，也不影响导出；按项目记住。'),
        ))
        const cur = ['warm', 'xuan', 'ink', 'auto-time'].includes(S.ui.paperTheme) ? S.ui.paperTheme : 'auto'
        const themes = [
          ['auto-time', '时段自动', '白天宋体纸 · 夜间深色纸', 'linear-gradient(135deg, #FFFCF4 50%, #24221F 50%)'],
          ['xuan', '宣纸衬线', '更浅的宣纸 + 宋体正文', '#FFFCF4'],
          ['warm', '暖纸', '暖纸 + 黑体正文', '#FFFDF9'],
          ['ink', '灯下墨', '深色纸面', '#24221F'],
          ['auto', '跟随宿主', '跟随 DSH 的明暗', 'linear-gradient(135deg, #F1EDE6 50%, #24221F 50%)'],
        ]
        frag.appendChild(h('div', { class: 'wd-data-section-t' }, '纸面主题'))
        frag.appendChild(h('div', { class: 'wd-look-themes', role: 'radiogroup', 'aria-label': '纸面主题' },
          themes.map(([k, label, hint, swatch]) => h('button', {
            class: 'wd-look-theme' + (cur === k ? ' is-active' : ''), type: 'button', role: 'radio',
            'aria-checked': String(cur === k), dataset: { lookTheme: k },
            onClick: () => { setPaperTheme(k); paint() },
          }, h('i', { class: 'wd-look-swatch', style: { background: swatch } }), h('b', null, label), h('span', null, hint))),
        ))
        const indentCk = h('input', { type: 'checkbox' }); indentCk.checked = S.ui.firstLineIndent !== false
        const grainCk = h('input', { type: 'checkbox' }); grainCk.checked = S.ui.paperGrain !== false
        indentCk.addEventListener('change', () => setAppearancePref('firstLineIndent', indentCk.checked))
        grainCk.addEventListener('change', () => setAppearancePref('paperGrain', grainCk.checked))
        frag.appendChild(h('div', { class: 'wd-data-section-t' }, '正文与纸面'))
        frag.appendChild(h('div', { class: 'wd-settings-stack' },
          h('label', { class: 'wd-settings-check' }, indentCk, ' 正文首行缩进 2 字符（中文排版惯例；只影响显示）'),
          h('label', { class: 'wd-settings-check' }, grainCk, ' 纸纹微噪点（纸面加一层极淡的纤维纹理）'),
        ))
        frag.appendChild(h('div', { class: 'wd-data-sub' }, '正文字体随纸面主题：选「宣纸衬线」时正文为宋体，其余主题跟随界面字体（黑体）；原顶栏「更多」里的「正文字体」开关已移除。'))
        frag.appendChild(h('div', { class: 'wd-data-sub' }, '「时段自动」按本机时间切换：06:00–18:00 用宣纸衬线，18:00–次日 06:00 用灯下墨（灯下墨正文仍是黑体，只换纸底与墨色）。'))
        return frag
      }

      function paint() {
        body.innerHTML = ''
        const tabs = h('div', { class: 'wd-settings-tabs', role: 'tablist' },
          h('button', { class: 'wd-settings-tabbtn' + (tab === 'git' ? ' is-active' : ''), type: 'button', role: 'tab', dataset: { settingsTab: 'git' }, onClick: () => { tab = 'git'; paint() } }, ic('save', 13), ' Git / GitHub 云备份'),
          h('button', { class: 'wd-settings-tabbtn' + (tab === 'local' ? ' is-active' : ''), type: 'button', role: 'tab', dataset: { settingsTab: 'local' }, onClick: () => { tab = 'local'; paint() } }, ic('history', 13), ' 本机备份与提醒'),
          h('button', { class: 'wd-settings-tabbtn' + (tab === 'ai' ? ' is-active' : ''), type: 'button', role: 'tab', dataset: { settingsTab: 'ai' }, onClick: () => { tab = 'ai'; paint() } }, ic('spark', 13), ' AI 辅助'),
          h('button', { class: 'wd-settings-tabbtn' + (tab === 'look' ? ' is-active' : ''), type: 'button', role: 'tab', dataset: { settingsTab: 'look' }, onClick: () => { tab = 'look'; paint() } }, ic('pen', 13), ' 外观'),
        )
        body.appendChild(tabs)
        body.appendChild(tab === 'git' ? gitTab() : tab === 'ai' ? aiTab() : tab === 'look' ? lookTab() : localTab())
      }

      paint()
      showModal({
        title: '设置',
        width: 720,
        content: h('div', { class: 'wd-settings-wrap' }, body, status),
        footer: [
          h('button', { class: 'wd-btn', type: 'button', onClick: () => reloadAll() }, ic('refresh', 13), '刷新状态'),
          h('button', { class: 'wd-btn', style: { marginLeft: 'auto' }, type: 'button', onClick: () => closeModal() }, '关闭'),
        ],
      })
    }
