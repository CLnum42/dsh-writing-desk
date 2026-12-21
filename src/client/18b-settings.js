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
      let tab = ['local', 'ai', 'look', 'general', 'project', 'git', 'style', 'export', 'editor', 'checks', 'about'].includes(initialTab) ? initialTab : 'git'
      let domain = (tab === 'ai' || tab === 'project' || tab === 'style') ? 'project' : 'app'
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
        frag.appendChild(h('div', { class: 'wd-data-section-t' }, '换一台电脑 / 从 GitHub 一键覆盖恢复'))
        frag.appendChild(h('div', { class: 'wd-data-sub' },
          '把指定 GitHub 私有仓库的最新提交 clone 到本机并覆盖当前全部写作数据（项目 / 章节 / 笔记 / 版本 / 设置）。覆盖前会把当前数据整目录移到新数据目录的 backups/pre-restore-git/<时间戳>/；需要输入确认文字，恢复后页面会自动重新载入。GitHub 是异地副本，本机自动备份、覆盖前保护、删除前快照与修订历史仍会保留。'))
        {
          const restoreRemoteInput = h('input', { class: 'wd-input', placeholder: 'owner/repo 或 https://github.com/owner/repo.git', value: remoteDraft || '', dataset: { gitRestoreRemote: '1' } })
          const restoreBranchInput = h('input', { class: 'wd-input wd-input-sm wd-settings-branch', value: branchDraft || 'main', placeholder: 'main', dataset: { gitRestoreBranch: '1' } })
          const restoreBtn = h('button', { class: 'wd-btn wd-btn-danger', type: 'button', dataset: { gitRestoreBtn: '1' }, onClick: async () => {
            const url = String(restoreRemoteInput.value || '').trim()
            const br = String(restoreBranchInput.value || '').trim() || 'main'
            if (!url) { setStatus('请先填写要恢复的 GitHub 私有仓库地址', 'wd-err-text'); toast('请先填写要恢复的仓库地址', 'warn'); return }
            const ok = await confirmTypedDialog({
              title: '从 GitHub 覆盖恢复',
              message: `将把 ${url}（分支 ${br}）clone 到本机，并覆盖当前全部写作数据。覆盖前当前数据会整目录保留到 backups/pre-restore-git/ 里。请确认这个仓库是你要恢复的那一个。`,
              expected: '覆盖恢复',
              confirmText: '覆盖恢复',
              hint: '请输入「覆盖恢复」确认。恢复完成后页面会重新载入。',
            })
            if (!ok) return
            restoreBtn.disabled = true
            setStatus('正在从 GitHub clone 并恢复（期间请勿编辑）…')
            try {
              const r = await api('/git/restore', { method: 'POST', body: { remoteUrl: url, branch: br } })
              setStatus(`已从 GitHub 恢复 ${r.projectCount} 个项目，旧数据备份在 ${r.preRestorePath || 'backups/pre-restore-git/'}；即将重新载入…`, 'wd-ok-text')
              toast(`已从 GitHub 恢复 ${r.projectCount} 个项目`)
              setTimeout(() => { try { location.reload() } catch { /* ignore */ } }, 900)
            } catch (err) {
              restoreBtn.disabled = false
              setStatus((err && err.message) || '从 GitHub 恢复失败', 'wd-err-text')
              toast((err && err.message) || '从 GitHub 恢复失败', 'err')
            }
          } }, ic('refresh', 13), '从 GitHub 覆盖恢复…')
          frag.appendChild(h('div', { class: 'wd-settings-field' },
            h('label', null, '要恢复的仓库（默认当前连接）'),
            restoreRemoteInput,
          ))
          frag.appendChild(h('div', { class: 'wd-settings-field wd-settings-branch-row' },
            h('label', null, '分支'),
            restoreBranchInput,
          ))
          frag.appendChild(h('div', { class: 'wd-settings-actions' }, restoreBtn))
        }
        return frag
      }


      function aiTab() {
        const frag = h('div', { class: 'wd-settings-tab' })
        const proj = S.data.project
        frag.appendChild(h('div', { class: 'wd-settings-hero' },
          h('div', { class: 'wd-settings-hero-t' }, ic('spark', 16), ' AI 辅助偏好'),
          h('div', { class: 'wd-settings-hero-s' }, '分两层：应用默认（跨项目）放这里统一设置；当前项目可在下方覆盖默认模型、语气与术语。偏好只影响之后发起的 AI 调用，不会自动改写任何正文、规划或笔记。'),
        ))
        const models = Array.isArray(S.data.models) ? S.data.models : []
        const appTone = String(appPref('aiTone', '') || '')
        const appTerms = String(appPref('aiTerminology', '') || '')
        const appModel = appPref('aiDefaultModel', null)
        const appModelSel = h('select', { class: 'wd-input', dataset: { appAiModelSel: '1' }, 'aria-label': '应用默认模型' })
        appModelSel.appendChild(h('option', { value: '' }, '不固定（跟随上次选择 / 启发式）'))
        const appSeen = new Set([''])
        for (const m of models) {
          const v = modelValue(m)
          if (appSeen.has(v)) continue
          appSeen.add(v)
          appModelSel.appendChild(h('option', { value: v }, m.name === m.model ? m.model : `${m.name} · ${m.model}`))
        }
        if (appModel && appModel.provider && appModel.model) {
          const v = modelValue(appModel)
          if (!appSeen.has(v)) appModelSel.appendChild(h('option', { value: v }, `${appModel.model}（当前应用默认）`))
          appModelSel.value = v
        } else appModelSel.value = ''
        const appToneIn = h('textarea', { class: 'wd-input wd-form-textarea', rows: 2, maxlength: '500', dataset: { appAiToneInput: '1' }, placeholder: '应用默认语气，例如：严谨、克制的中文学术书面语。', value: appTone })
        const appTermIn = h('textarea', { class: 'wd-input wd-form-textarea', rows: 2, maxlength: '1000', dataset: { appAiTerminologyInput: '1' }, placeholder: '应用默认术语偏好，例如：统一使用「异化 / 归化」。', value: appTerms })
        const appNotesCk = h('input', { type: 'checkbox', dataset: { appAiSendNotes: '1' } }); appNotesCk.checked = appPref('aiSendNotes', true) !== false
        const appFullCk = h('input', { type: 'checkbox', dataset: { appAiSendFullText: '1' } }); appFullCk.checked = appPref('aiSendFullText', true) !== false
        const appRetainCk = h('input', { type: 'checkbox', dataset: { appAiRetainChats: '1' } }); appRetainCk.checked = appPref('aiRetainChats', true) !== false
        const assistantV2Ck = h('input', { type: 'checkbox', dataset: { appAiWorkspaceV2: '1' } }); assistantV2Ck.checked = appPref('assistantWorkspaceV2', true) !== false
        frag.appendChild(h('div', { class: 'wd-data-section-t' }, '应用默认（跨项目 · 仅保存在本机）'))
        frag.appendChild(h('div', { class: 'wd-settings-field' }, h('label', null, '默认模型'), appModelSel,
          h('div', { class: 'wd-data-sub' }, '没有固定项目模型时使用；项目设置的固定模型仍然优先。')))
        frag.appendChild(h('div', { class: 'wd-settings-field' }, h('label', null, '默认学术语气（最多 500 字）'), appToneIn,
          h('div', { class: 'wd-data-sub' }, '项目未填写语气时作为所有 AI 调用的默认语气；同步到本机数据设置，服务端提示词直接生效。')))
        frag.appendChild(h('div', { class: 'wd-settings-field' }, h('label', null, '默认术语与人名偏好（最多 1000 字）'), appTermIn,
          h('div', { class: 'wd-data-sub' }, '项目未填写术语偏好时生效；用于统一译名、理论术语与引证习惯。')))
        frag.appendChild(h('div', { class: 'wd-data-section-t' }, '默认上下文与隐私（AI 抽屉 / 对话）'))
        frag.appendChild(h('div', { class: 'wd-settings-stack' },
          h('label', { class: 'wd-settings-check' }, appNotesCk, ' 默认发送挂接笔记（关闭后「笔记」上下文默认不加，仍可在抽屉里临时点选）'),
          h('label', { class: 'wd-settings-check' }, appFullCk, ' 默认发送全稿正文（关闭后 ④ 全文对话只带大纲与要求，不带正文措辞；仍可在抽屉里临时点选）'),
          h('label', { class: 'wd-settings-check' }, appRetainCk, ' AI 对话历史随项目保存（关闭后不保存 / 不读取会话，任务记录也只留无内容元数据；切换项目即清空当前内存线程）'),
          h('label', { class: 'wd-settings-check' }, assistantV2Ck, ' 项目级助手工作区（默认开；需保留对话历史；关闭回退旧 AI 抽屉与旧入口）'),
        ))
        frag.appendChild(h('div', { class: 'wd-data-sub' }, '回退说明：默认开启项目级助手；关闭只恢复旧 AI 抽屉 / 右栏 AI 页签与旧入口，不删除已保存的工作区、对话或成果。'))
        frag.appendChild(h('div', { class: 'wd-settings-actions' },
          h('button', { class: 'wd-btn wd-btn-primary', type: 'button', dataset: { appAiSaveBtn: '1' }, onClick: async e => {
            const btn = e.currentTarget
            btn.disabled = true
            setStatus('正在保存应用级 AI 默认设置…')
            let chosen = null
            if (appModelSel.value) {
              const hit = models.find(m => modelValue(m) === appModelSel.value)
              chosen = hit ? { provider: hit.provider, model: hit.model } : (appModel ? { provider: appModel.provider, model: appModel.model } : null)
            }
            const tone = String(appToneIn.value || '').slice(0, 500)
            const terms = String(appTermIn.value || '').slice(0, 1000)
            saveAppPrefs({
              aiDefaultModel: chosen, aiTone: tone, aiTerminology: terms,
              aiSendNotes: !!appNotesCk.checked, aiSendFullText: !!appFullCk.checked, aiRetainChats: !!appRetainCk.checked,
              assistantWorkspaceV2: !!assistantV2Ck.checked,
            })
            try { if (typeof assistantV2PrefChanged === 'function') assistantV2PrefChanged(!!assistantV2Ck.checked) } catch { /* ignore */ }
            // 服务端同步：让所有 AI 接口在项目未设置时回落到应用默认语气 / 术语
            try {
              await api('/data/settings', { method: 'PATCH', body: { aiTone: tone, aiTerminology: terms, aiRetainChats: !!appRetainCk.checked } })
              try { data = await api('/data/status') } catch { /* ignore */ }
              setStatus('应用级 AI 默认设置已保存（跨项目生效，服务端已同步）', 'wd-ok-text')
            } catch (err) {
              setStatus('本机偏好已保存，但同步服务端失败：' + ((err && err.message) || '未知错误'), 'wd-warn-text')
            }
            toast('应用级 AI 默认设置已保存')
            btn.disabled = false
          } }, ic('check', 13), '保存应用默认'),
        ))

        frag.appendChild(h('div', { class: 'wd-data-section-t' }, '当前项目覆盖（留空则继承应用默认）'))
        if (!proj) {
          frag.appendChild(h('div', { class: 'wd-data-note' }, ic('warn', 14), h('span', null, '当前没有打开写作项目。应用默认设置已在上方生效；打开项目后可在这里为它单独固定模型、语气与术语。')))
          return frag
        }
        const curModel = proj.model && proj.model.provider && proj.model.model ? { provider: proj.model.provider, model: proj.model.model } : null
        const modelSel = h('select', { class: 'wd-input', dataset: { aiModelSel: '1' }, 'aria-label': '项目默认模型' })
        modelSel.appendChild(h('option', { value: '' }, '继承应用默认 / 跟随右上角当前模型'))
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
          placeholder: appTone ? `留空则继承应用默认：${appTone.slice(0, 40)}…` : '例如：严谨、克制的中文学术书面语；结论明确，避免空泛形容词与口水话。',
          value: proj.aiTone || '',
        })
        const termIn = h('textarea', {
          class: 'wd-input wd-form-textarea', rows: 4, maxlength: '1000', dataset: { aiTerminologyInput: '1' },
          placeholder: appTerms ? `留空则继承应用默认：${appTerms.slice(0, 40)}…` : '例如：统一使用「异化 / 归化」；人名译名以译本版权页为准；引用格式只写作者与页码。',
          value: proj.aiTerminology || '',
        })
        frag.appendChild(h('div', { class: 'wd-settings-field' },
          h('label', null, '项目默认模型'),
          modelSel,
          h('div', { class: 'wd-data-sub' }, '选择固定模型后，进入这个项目会自动切换到该模型；留空则继承应用默认。'),
        ))
        frag.appendChild(h('div', { class: 'wd-settings-field' },
          h('label', null, '长期学术语气（最多 500 字）'),
          toneIn,
          h('div', { class: 'wd-data-sub' }, '会附加到生成、修订、检查、规划、笔记摘要 / 要点、挂接建议与阅读小结的系统提示末尾；留空则使用应用默认。'),
        ))
        frag.appendChild(h('div', { class: 'wd-settings-field' },
          h('label', null, '术语与人名偏好（最多 1000 字）'),
          termIn,
          h('div', { class: 'wd-data-sub' }, '用来统一译名、理论术语、体例与引证习惯；请只写长期稳定的偏好，不要把单次任务要求写在这里。'),
        ))
        // 项目术语表入口收进「AI 辅助」：与 ④ 检查页「本机文字体检 → 术语表」、命令面板共用同一份数据与弹窗（叠在设置弹窗上方）
        {
          const termCount = typeof textLintTermsOfProject === 'function'
            ? textLintTermsOfProject().length
            : (Array.isArray(proj.terminology) ? proj.terminology.length : 0)
          const termOpenBtn = h('button', {
            class: 'wd-btn wd-btn-sm', type: 'button', dataset: { aiOpenTerminology: '1' },
            title: '维护统一术语与常见异体 / 误写；保存后 ④ 检查页会重新体检，之后的 AI 调用也会把它作为术语偏好发送',
            onClick: () => {
              if (typeof openTerminologyModal !== 'function') return
              openTerminologyModal({
                onSaved: list => {
                  const n = Array.isArray(list) ? list.length : 0
                  termOpenBtn.textContent = `管理术语表（${n} 条）…`
                  setStatus(`项目术语表已保存（${n} 条），之后发起的 AI 调用会按术语表发送偏好`, 'wd-ok-text')
                },
              })
            },
          }, ic('book', 13), `管理术语表（${termCount} 条）…`)
          frag.appendChild(h('div', { class: 'wd-settings-field' },
            h('label', null, '项目术语表（本机文字体检与 AI 术语偏好共用）'),
            h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
              termOpenBtn,
              h('span', { class: 'wd-data-sub', style: { margin: '0' } }, '每行「统一术语 / 误写变体 / 备注」；保存后自动重新体检，并在之后 AI 调用的术语偏好里生效。'),
            ),
          ))
        }
        // 第七轮：AI 任务记录入口（独立弹窗页面；记录每次模型调用的类型 / 模型 / 耗时 / 提示词与回复快照）
        frag.appendChild(h('div', { class: 'wd-settings-field' },
          h('label', null, 'AI 任务记录'),
          h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
            h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { aiOpenTasks: '1' }, onClick: () => { if (typeof openAiTasksModal === 'function') openAiTasksModal() } }, ic('spark', 13), '查看 AI 任务记录…'),
            h('span', { class: 'wd-data-sub', style: { margin: '0' } }, '每次模型调用的任务类型、模型、耗时；开启保存对话历史时另存提示词 / 回复快照，关闭后只留无内容元数据。仅在本项目 ai-tasks.json，不进版本快照。'),
          ),
        ))
        frag.appendChild(h('div', { class: 'wd-data-section-t' }, '数据说明'))
        frag.appendChild(h('div', { class: 'wd-data-note' }, ic('warn', 14), h('span', null,
          '触发生成时，所选范围内的章节文字、笔记、所选批注与相关资料会发送给当前模型服务（可在上方默认上下文与抽屉发送范围里收紧）。偏好文本会随每次调用发送；写作台不会在后台自动调用 AI，也不会把偏好写入正文或版本快照；对话历史随项目保存在 ai-threads.json，只有点「另存为笔记」才进入素材库。关闭「AI 对话历史随项目保存」后，会话不落盘，任务记录也不再保存提示词 / 回复内容。')))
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
          }, ic('check', 13), '保存项目 AI 覆盖'),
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
          h('div', { class: 'wd-settings-hero-s' }, '纸面主题、正文首行缩进与纸纹只影响显示，不改文稿内容，也不影响导出；默认作为本机偏好在跨项目间沿用，同时随项目记住上次选择。'),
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
        const densityCur = appPref('uiDensity', 'comfortable') === 'compact' ? 'compact' : 'comfortable'
        frag.appendChild(h('div', { class: 'wd-data-section-t' }, '界面密度'))
        frag.appendChild(h('div', { class: 'wd-density-opts', role: 'radiogroup', 'aria-label': '界面密度' },
          [['comfortable', '舒适', '默认间距与控件高度'], ['compact', '紧凑', '收紧顶栏、侧栏、设置与检查栏的间距和按钮高度，同屏信息更多（不改纸面排版与导出）']].map(([k, label, hint]) => h('button', {
            class: 'wd-density-opt' + (densityCur === k ? ' is-active' : ''), type: 'button', role: 'radio',
            'aria-checked': String(densityCur === k), dataset: { lookDensity: k },
            onClick: () => { if (typeof setUiDensity === 'function') setUiDensity(k); paint() },
          }, h('b', null, label), h('span', null, hint))),
        ))
        frag.appendChild(h('div', { class: 'wd-data-sub' }, '界面密度只影响写作台界面的显示密度（立即生效、跨项目生效），不会改动文稿内容与 Word 导出。'))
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


      function generalTab() {
        const frag = h('div', { class: 'wd-settings-tab' })
        frag.appendChild(h('div', { class: 'wd-settings-hero' },
          h('div', { class: 'wd-settings-hero-t' }, ic('settings', 16), ' 通用（应用级 · 跨项目生效）'),
          h('div', { class: 'wd-settings-hero-s' }, '这些偏好只保存在本机写作台上，对所有项目生效；不会改动任何文稿内容。外观主题在「外观」页，备份与云同步在右侧两个页签。'),
        ))
        const startupSel = h('select', { class: 'wd-input', dataset: { appStartupSel: '1' } },
          h('option', { value: 'home' }, '写作台首页（项目列表）'),
          h('option', { value: 'lastProject' }, '自动打开上次编辑的项目'),
        )
        startupSel.value = appPref('startup', 'home') === 'lastProject' ? 'lastProject' : 'home'
        const delaySel = h('select', { class: 'wd-input', dataset: { appAutoSaveSel: '1' } },
          h('option', { value: '700' }, '700 毫秒（推荐，几乎无感）'),
          h('option', { value: '1500' }, '1.5 秒'),
          h('option', { value: '3000' }, '3 秒（更少写入）'),
        )
        delaySel.value = String([700, 1500, 3000].includes(Number(appPref('autoSaveDelay', 700))) ? Number(appPref('autoSaveDelay', 700)) : 700)
        const shellCk = h('input', { type: 'checkbox', dataset: { appShellOverlayCk: '1' } })
        shellCk.checked = appPref('shellOverlay', true) !== false
        const twCk = h('input', { type: 'checkbox', dataset: { appFocusTypewriterCk: '1' } })
        twCk.checked = appPref('focusTypewriter', false) === true
        const dimCk = h('input', { type: 'checkbox', dataset: { appFocusDimCk: '1' } })
        dimCk.checked = appPref('focusDim', true) !== false

        frag.appendChild(h('div', { class: 'wd-data-section-t' }, '启动与窗口'))
        frag.appendChild(h('div', { class: 'wd-settings-field' },
          h('label', null, '启动时打开'),
          startupSel,
          h('div', { class: 'wd-data-sub' }, '选「自动打开上次编辑的项目」后，启动会跳过首页直接进入上次打开的项目；项目不存在或已归档时自动回首页。'),
        ))
        frag.appendChild(h('div', { class: 'wd-settings-stack' },
          h('label', { class: 'wd-settings-check' }, shellCk, ' 占满 DSH 窗口（视觉独立的写作台壳；关闭后嵌在 DSH 页面中，由宿主显示侧栏）'),
        ))
        frag.appendChild(h('div', { class: 'wd-data-sub' }, '占满窗口时，DSH 宿主侧栏会临时让位给写作台自身的三栏与左下角「设置」；点设置菜单里的「回到 Agent 模式」或关闭本开关即可恢复。'))

        const langSel = h('select', { class: 'wd-input', dataset: { appUiLanguageSel: '1' }, title: '当前版本只提供简体中文' },
          h('option', { value: 'zh-CN' }, '简体中文（zh-CN）'),
        )
        langSel.value = 'zh-CN'
        frag.appendChild(h('div', { class: 'wd-data-section-t' }, '语言'))
        frag.appendChild(h('div', { class: 'wd-settings-field' },
          h('label', null, '界面语言'),
          langSel,
          h('div', { class: 'wd-data-sub' }, '当前版本只提供简体中文界面；语言字段与偏好已预留（uiLanguage），后续版本增加其他语言时沿用这里的设置。'),
        ))

        frag.appendChild(h('div', { class: 'wd-data-section-t' }, '编辑器与保存'))
        frag.appendChild(h('div', { class: 'wd-settings-field' },
          h('label', null, '自动保存延迟'),
          delaySel,
          h('div', { class: 'wd-data-sub' }, '停止输入后多久把改动写入磁盘；查找、版本提交与关闭前都会强制落盘，不会丢稿。'),
        ))

        frag.appendChild(h('div', { class: 'wd-data-section-t' }, '专注模式默认行为'))
        frag.appendChild(h('div', { class: 'wd-settings-stack' },
          h('label', { class: 'wd-settings-check' }, twCk, ' 默认开启「居中滚动（打字机）」：光标所在行尽量保持在屏幕中部'),
          h('label', { class: 'wd-settings-check' }, dimCk, ' 默认开启「弱化其他段」：把非当前段落调淡，只看正在写的这一段'),
        ))
        frag.appendChild(h('div', { class: 'wd-data-sub' }, '进入专注模式后仍可随时在顶部浮条切换这两项；按 Esc 逐层退出（先关浮层/弹窗 → 再退出专注）。'))

        frag.appendChild(h('div', { class: 'wd-settings-actions' },
          h('button', { class: 'wd-btn wd-btn-primary', type: 'button', dataset: { appSettingsSaveBtn: '1' }, onClick: e => {
            const btn = e.currentTarget
            btn.disabled = true
            const prevShell = appPref('shellOverlay', true) !== false
            saveAppPrefs({
              startup: startupSel.value === 'lastProject' ? 'lastProject' : 'home',
              autoSaveDelay: Number(delaySel.value) || 700,
              shellOverlay: !!shellCk.checked,
              focusTypewriter: !!twCk.checked,
              focusDim: !!dimCk.checked,
              uiLanguage: 'zh-CN',
            })
            setStatus('应用设置已保存（跨项目生效）', 'wd-ok-text')
            toast('应用设置已保存')
            if (typeof focusInvalidatePrefsCache === 'function') focusInvalidatePrefsCache()
            if (typeof syncFocusDock === 'function') { try { syncFocusDock() } catch { /* ignore */ } }
            if (prevShell !== !!shellCk.checked && typeof setShellOverlay === 'function') setShellOverlay(!!shellCk.checked)
            else paint()
            btn.disabled = false
          } }, ic('check', 13), '保存应用设置'),
          h('button', { class: 'wd-btn', type: 'button', onClick: () => { closeModal(true); openDataPanel() } }, ic('save', 13), '数据与备份…'),
          h('button', { class: 'wd-btn', type: 'button', onClick: () => { closeModal(true); if (typeof openShortcutsModal === 'function') openShortcutsModal() } }, ic('note', 13), '快捷键…'),
        ))
        return frag
      }

      function projectTab() {
        const frag = h('div', { class: 'wd-settings-tab' })
        const proj = S.data.project
        if (!proj) {
          frag.appendChild(h('div', { class: 'wd-settings-hero' },
            h('div', { class: 'wd-settings-hero-t' }, ic('book', 16), ' 项目设置（当前项目）'),
            h('div', { class: 'wd-settings-hero-s' }, '还没有打开项目。先在写作台首页打开或新建一个项目，再回到这里设置作者、机构、体裁与目标字数。'),
          ))
          return frag
        }
        const archived = !!proj.archivedAt
        const meta = proj.meta || {}
        const mkInput = (value, placeholder, dataset, extra = {}) => h('input', { class: 'wd-input', value: value || '', placeholder: placeholder || '', dataset, disabled: archived, ...extra })
        const nameIn = mkInput(proj.name, '', { projectNameInput: '1' })
        const subIn = mkInput(proj.subtitle, '可选', { projectSubtitleInput: '1' })
        const authorIn = mkInput(meta.author, '如：陈林', { projectAuthorInput: '1' })
        const affIn = mkInput(meta.affiliation, '如：西南交通大学外国语学院', { projectAffiliationInput: '1' })
        const kwIn = mkInput(meta.keywords, '用逗号或分号分隔，如：翻译研究；《鹿鼎记》；语料库', { projectKeywordsInput: '1' })
        const fundIn = mkInput(meta.funding, '可选：基金项目名称与编号', { projectFundingInput: '1' })
        const dueIn = mkInput(meta.dueDate, '', { projectDueDateInput: '1' }, { type: 'date' })
        const targetIn = h('input', { class: 'wd-input wd-input-num', type: 'number', min: '0', step: '1000', value: String(Number(meta.projectTargetWords) || 0), dataset: { projectTargetWordsInput: '1' }, disabled: archived, style: { maxWidth: '180px' } })
        const kindSel = h('select', { class: 'wd-input', dataset: { projectDocKindSel: '1' }, disabled: archived },
          h('option', { value: '' }, '未指定'),
          h('option', { value: '学术论文' }, '学术论文（中文 / 英文期刊）'),
          h('option', { value: '学术专著' }, '学术专著'),
          h('option', { value: '基金申报书' }, '基金申报书 / 课题申报'),
          h('option', { value: '研究报告' }, '研究报告'),
          h('option', { value: '学位论文' }, '学位论文'),
          h('option', { value: '其他' }, '其他'),
        )
        kindSel.value = ['', '学术论文', '学术专著', '基金申报书', '研究报告', '学位论文', '其他'].includes(meta.docKind || '') ? (meta.docKind || '') : ''
        const styleSel = h('select', { class: 'wd-select', disabled: archived },
          h('option', { value: 'gb7714' }, 'GB/T 7714-2015（顺序编码制）'),
          h('option', { value: 'apa' }, 'APA 7'),
        )
        styleSel.value = proj.citationStyle || 'gb7714'
        const includeChk = h('input', { type: 'checkbox', checked: !!proj.zotero?.includeSubcollections, disabled: archived })
        const importantChk = h('input', { type: 'checkbox', checked: proj.important === true, disabled: archived })

        frag.appendChild(h('div', { class: 'wd-settings-hero' },
          h('div', { class: 'wd-settings-hero-t' }, ic('book', 16), ' 项目信息与写作目标（仅当前项目）'),
          h('div', { class: 'wd-settings-hero-s' }, '题目、作者、机构与关键词属于这篇文稿本身；之后的全文检查、导出 Word 与投稿格式提示都会读取这里。'),
        ))
        if (archived) frag.appendChild(h('div', { class: 'wd-data-note' }, ic('archive', 14), h('span', null, '此项目已归档，当前为只读；取消归档后可恢复编辑。')))
        frag.appendChild(h('div', { class: 'wd-data-section-t' }, '题名与作者'))
        frag.appendChild(h('div', { class: 'wd-settings-field' }, h('label', null, '题目（同时是项目名称）'), nameIn))
        frag.appendChild(h('div', { class: 'wd-settings-field' }, h('label', null, '副标题（可选）'), subIn))
        frag.appendChild(h('div', { class: 'wd-settings-grid2' },
          h('div', { class: 'wd-settings-field' }, h('label', null, '作者'), authorIn),
          h('div', { class: 'wd-settings-field' }, h('label', null, '机构 / 单位'), affIn),
        ))
        frag.appendChild(h('div', { class: 'wd-data-section-t' }, '文体与目标'))
        frag.appendChild(h('div', { class: 'wd-settings-grid2' },
          h('div', { class: 'wd-settings-field' }, h('label', null, '文体 / 写作类型'), kindSel),
          h('div', { class: 'wd-settings-field' }, h('label', null, '全书目标字数'), targetIn),
        ))
        frag.appendChild(h('div', { class: 'wd-settings-field' }, h('label', null, '关键词 / 主题词'), kwIn, h('div', { class: 'wd-data-sub' }, '写作台用它做全文检查与笔记挂接的相关性提示，不会自动改写正文。')))
        frag.appendChild(h('div', { class: 'wd-settings-field' }, h('label', null, '基金 / 项目资助（可选）'), fundIn))
        frag.appendChild(h('div', { class: 'wd-data-section-t' }, '计划与体例'))
        frag.appendChild(h('div', { class: 'wd-settings-grid2' },
          h('div', { class: 'wd-settings-field' }, h('label', null, '计划完成日期'), dueIn),
          h('div', { class: 'wd-settings-field' }, h('label', null, '默认引用样式'), styleSel),
        ))
        frag.appendChild(h('div', { class: 'wd-settings-stack' },
          h('label', { class: 'wd-settings-check' }, includeChk, ' 同步时包含 Zotero 子集合中的文献'),
          h('label', { class: 'wd-settings-check' }, importantChk, ' 标记为重要项目（首页置顶，删除时需输入项目名）'),
        ))
        frag.appendChild(h('div', { class: 'wd-data-sub' }, `Zotero 集合键：${proj.zotero?.collectionKey || '—'}（文库 ${proj.zotero?.libraryID ?? '—'}）`))
        frag.appendChild(h('div', { class: 'wd-settings-actions' },
          h('button', { class: 'wd-btn wd-btn-primary', type: 'button', disabled: archived, dataset: { projectSettingsSaveBtn: '1' }, onClick: async e => {
            const btn = e.currentTarget
            btn.disabled = true
            setStatus('正在保存项目设置…')
            try {
              const body = {
                name: String(nameIn.value || '').trim() || proj.name,
                subtitle: String(subIn.value || '').trim(),
                citationStyle: styleSel.value,
                includeSubcollections: !!includeChk.checked,
                important: !!importantChk.checked,
                meta: {
                  docKind: kindSel.value,
                  author: String(authorIn.value || '').trim(),
                  affiliation: String(affIn.value || '').trim(),
                  keywords: String(kwIn.value || '').trim(),
                  funding: String(fundIn.value || '').trim(),
                  dueDate: String(dueIn.value || '').trim(),
                  projectTargetWords: Math.max(0, Number(targetIn.value) || 0),
                },
              }
              const r = await api(`/projects/${proj.id}`, { method: 'PATCH', body })
              const fresh = r && r.project
              if (fresh) {
                S.data.project = { ...S.data.project, ...fresh }
                if (Array.isArray(S.data.projects)) S.data.projects = S.data.projects.map(x => x && x.id === proj.id ? { ...x, ...fresh } : x)
                if (r.stats) S.data.stats = r.stats
                if (typeof syncProjectTitleDom === 'function') syncProjectTitleDom()
              }
              if (typeof render === 'function') render()
              paint()
              setStatus('项目设置已保存', 'wd-ok-text')
              toast('项目设置已保存')
            } catch (err) {
              setStatus((err && err.message) || '保存项目设置失败', 'wd-err-text')
              toast((err && err.message) || '保存项目设置失败', 'err')
            }
            btn.disabled = false
          } }, ic('check', 13), '保存项目设置'),
          h('button', { class: 'wd-btn', type: 'button', onClick: () => { closeModal(true); if (typeof openProjectSettings === 'function') openProjectSettings() } }, ic('archive', 13), '归档 / 删除 / Zotero 同步…'),
        ))
        return frag
      }

      function exportTab() {
        const frag = h('div', { class: 'wd-settings-tab' })
        frag.appendChild(h('div', { class: 'wd-settings-hero' },
          h('div', { class: 'wd-settings-hero-t' }, ic('download', 16), ' 导出默认'),
          h('div', { class: 'wd-settings-hero-s' }, '设置导出弹窗打开时的默认值；每次导出仍可在弹窗里临时修改。资料原件是否随备份包导出在「本机备份与提醒」页设置。'),
        ))
        const fmtSel = h('select', { class: 'wd-input', dataset: { appExportFormat: '1' } },
          h('option', { value: 'docx' }, 'Word（DOCX，主按钮）'),
          h('option', { value: 'md' }, 'Markdown（主按钮）'),
        )
        fmtSel.value = appPref('exportFormat', 'docx') === 'md' ? 'md' : 'docx'
        const scopeSel = h('select', { class: 'wd-input', dataset: { appExportScope: '1' } },
          h('option', { value: 'all' }, '整书'),
          h('option', { value: 'current' }, '当前章节'),
          h('option', { value: 'selected' }, '所选章节'),
        )
        scopeSel.value = ['all', 'current', 'selected'].includes(appPref('exportScope', 'all')) ? appPref('exportScope', 'all') : 'all'
        const useProfileCk = h('input', { type: 'checkbox', dataset: { appExportUseProfile: '1' } })
        useProfileCk.checked = appPref('exportUseProfile', true) !== false
        const tplSel = h('select', { class: 'wd-input', dataset: { appExportTemplate: '1' } },
          h('option', { value: 'standard' }, '标准文稿'),
          h('option', { value: 'thesis' }, '学位论文'),
          h('option', { value: 'manuscript' }, '投稿稿件'),
        )
        const prefTpl = appPref('exportTemplate', 'standard')
        tplSel.value = ['standard', 'thesis', 'manuscript'].includes(prefTpl) ? prefTpl : 'standard'
        const tocCk = h('input', { type: 'checkbox', dataset: { appExportToc: '1' } }); tocCk.checked = appPref('exportToc', true) !== false
        const pageCk = h('input', { type: 'checkbox', dataset: { appExportPageNumbers: '1' } }); pageCk.checked = appPref('exportPageNumbers', true) !== false
        const openCk = h('input', { type: 'checkbox', dataset: { appExportOpenAfter: '1' } }); openCk.checked = appPref('exportOpenAfter', false) === true
        frag.appendChild(h('div', { class: 'wd-data-section-t' }, '默认格式与范围'))
        frag.appendChild(h('div', { class: 'wd-settings-grid2' },
          h('div', { class: 'wd-settings-field' }, h('label', null, '默认导出格式'), fmtSel, h('div', { class: 'wd-data-sub' }, '只决定导出弹窗里哪个按钮是主按钮；两种格式始终都能导出。')),
          h('div', { class: 'wd-settings-field' }, h('label', null, '默认导出范围'), scopeSel, h('div', { class: 'wd-data-sub' }, '顶栏「导出…」与命令面板打开时可使用；「导出当前章节…」菜单项仍固定当前章节。')),
        ))
        frag.appendChild(h('div', { class: 'wd-data-section-t' }, '默认 Word 排版'))
        frag.appendChild(h('div', { class: 'wd-settings-stack' },
          h('label', { class: 'wd-settings-check' }, useProfileCk, ' 默认按项目 Style Profile 排版（推荐；字体 / 字号 / 行距 / 页边距 / 三线表 / 行号 / 匿名等由规范档案驱动）'),
          h('label', { class: 'wd-settings-check' }, tocCk, ' 默认生成自动目录（Word TOC 域）'),
          h('label', { class: 'wd-settings-check' }, pageCk, ' 默认生成页脚页码'),
        ))
        frag.appendChild(h('div', { class: 'wd-data-section-t' }, '导出之后'))
        frag.appendChild(h('div', { class: 'wd-settings-stack' },
          h('label', { class: 'wd-settings-check' }, openCk, ' 导出后自动用系统默认应用打开（另存一份副本到项目目录 exports/，用 Word / 文本编辑器打开；浏览器下载仍保留）'),
        ))
        frag.appendChild(h('div', { class: 'wd-settings-field' }, h('label', null, '取消「按规范档案」时使用的旧模板'), tplSel,
          h('div', { class: 'wd-data-sub' }, '仅当导出弹窗里取消勾选「按规范档案排版」时生效。')))
        frag.appendChild(h('div', { class: 'wd-data-note' }, ic('warn', 14), h('span', null, '默认范围选「当前章节 / 所选章节」时，如果当前未选中章节会自动回落为整书；导出前预览与检查仍以弹窗中实际选择为准。')))
        frag.appendChild(h('div', { class: 'wd-settings-actions' },
          h('button', { class: 'wd-btn wd-btn-primary', type: 'button', dataset: { appExportSaveBtn: '1' }, onClick: () => {
            saveAppPrefs({
              exportFormat: fmtSel.value === 'md' ? 'md' : 'docx',
              exportScope: ['all', 'current', 'selected'].includes(scopeSel.value) ? scopeSel.value : 'all',
              exportUseProfile: !!useProfileCk.checked,
              exportTemplate: ['standard', 'thesis', 'manuscript'].includes(tplSel.value) ? tplSel.value : 'standard',
              exportToc: !!tocCk.checked,
              exportPageNumbers: !!pageCk.checked,
              exportOpenAfter: !!openCk.checked,
            })
            setStatus('导出默认设置已保存（跨项目生效）', 'wd-ok-text')
            toast('导出默认设置已保存')
          } }, ic('check', 13), '保存导出默认'),
          h('button', { class: 'wd-btn', type: 'button', onClick: () => { if (!S.data.project) { toast('请先打开一个写作项目', 'warn'); return } closeModal(true); if (typeof openExportModal === 'function') openExportModal({}) } }, ic('download', 13), '打开导出弹窗试用…'),
        ))
        return frag
      }

      function editorTab() {
        const frag = h('div', { class: 'wd-settings-tab' })
        frag.appendChild(h('div', { class: 'wd-settings-hero' },
          h('div', { class: 'wd-settings-hero-t' }, ic('pen', 16), ' 编辑器与写作'),
          h('div', { class: 'wd-settings-hero-s' }, '新建章节的默认值等跨项目写作习惯；自动保存延迟与专注默认在「通用」页。'),
        ))
        const targetIn = h('input', { class: 'wd-input wd-input-num', type: 'number', min: '0', step: '500', dataset: { appDefaultChapterTarget: '1' }, style: { maxWidth: '180px' }, value: String(Number(appPref('defaultChapterTarget', 0)) || 0) })
        frag.appendChild(h('div', { class: 'wd-data-section-t' }, '新建章节'))
        frag.appendChild(h('div', { class: 'wd-settings-field' },
          h('label', null, '新建章节默认目标字数（0 = 不预设）'),
          targetIn,
          h('div', { class: 'wd-data-sub' }, '在大纲 / 规划稿中新建章节时写入 targetWords；已在章节设置里填写的目标字数不会被覆盖。'),
        ))
        const sqCk = h('input', { type: 'checkbox', dataset: { appSmartQuotes: '1' } })
        sqCk.checked = appPref('smartQuotes', true) !== false
        frag.appendChild(h('div', { class: 'wd-data-section-t' }, '智能引号 / 自动标点'))
        frag.appendChild(h('div', { class: 'wd-settings-stack' },
          h('label', { class: 'wd-settings-check' }, sqCk, ' 智能引号：输入直引号自动替换为中文弯引号 “ ” ‘ ’（按所在段落已输入内容判断开闭；代码块与行内代码内不转换；英文缩写 don’t 仍用 ’）。只影响之后输入的文字。'),
        ))
        frag.appendChild(h('div', { class: 'wd-data-section-t' }, '粘贴与表格行为（固定规则说明）'))
        frag.appendChild(h('div', { class: 'wd-data-sub' }, '· 粘贴 Markdown 表格 / Excel TSV 自动转成表格并带表题槽位；在已有表格内粘贴表格会从当前格向右向下填充。'))
        frag.appendChild(h('div', { class: 'wd-data-sub' }, '· 复制整张表格输出 Tab 分隔文本（TSV），可直接粘贴进 Excel。'))
        frag.appendChild(h('div', { class: 'wd-data-sub' }, '· 代码块内粘贴始终按纯文本原样插入，不转换格式。'))
        frag.appendChild(h('div', { class: 'wd-settings-actions' },
          h('button', { class: 'wd-btn wd-btn-primary', type: 'button', dataset: { appEditorSaveBtn: '1' }, onClick: () => {
            const n = Math.max(0, Math.min(1000000, Math.round(Number(targetIn.value) || 0)))
            saveAppPrefs({ defaultChapterTarget: n, smartQuotes: !!sqCk.checked })
            setStatus('编辑器默认设置已保存（跨项目生效）', 'wd-ok-text')
            toast('编辑器默认设置已保存')
          } }, ic('check', 13), '保存编辑器设置'),
        ))
        return frag
      }

      function checksTab() {
        const frag = h('div', { class: 'wd-settings-tab' })
        frag.appendChild(h('div', { class: 'wd-settings-hero' },
          h('div', { class: 'wd-settings-hero-t' }, ic('check', 16), ' 写作规范与检查'),
          h('div', { class: 'wd-settings-hero-s' }, '默认 Style Profile 用于未单独保存规范档案的项目；本机文字体检规则与忽略词跨项目生效。单项目的完整规范在「项目设置 → 规范与引用」里编辑。'),
        ))
        const presetSel = h('select', { class: 'wd-input', dataset: { appDefaultStylePreset: '1' } })
        presetSel.appendChild(h('option', { value: '' }, '按项目体裁自动推导（默认）'))
        if (typeof STYLE_PRESETS !== 'undefined') for (const pr of STYLE_PRESETS) presetSel.appendChild(h('option', { value: pr.id }, pr.label))
        const curPreset = String(appPref('defaultStylePreset', '') || '')
        presetSel.value = (typeof STYLE_PRESETS !== 'undefined' && STYLE_PRESETS.some(p => p.id === curPreset)) ? curPreset : ''
        frag.appendChild(h('div', { class: 'wd-data-section-t' }, '默认规范档案'))
        frag.appendChild(h('div', { class: 'wd-settings-field' }, h('label', null, '默认 Style Profile 预设'), presetSel,
          h('div', { class: 'wd-data-sub' }, '项目没有保存自己的规范档案时，检查、Word 导出与版式预览使用这份预设；项目一旦在「规范与引用」保存过，项目档案优先。')))
        const rules = appPref('lintRules', { terminology: true, punctuation: true, typo: true }) || {}
        const mkRule = (key, label, tip) => {
          const cb = h('input', { type: 'checkbox', dataset: { appLintRule: key } })
          cb.checked = rules[key] !== false
          return h('label', { class: 'wd-settings-check', title: tip }, cb, ' ' + label)
        }
        frag.appendChild(h('div', { class: 'wd-data-section-t' }, '本机文字体检规则（只读、不调用 AI）'))
        frag.appendChild(h('div', { class: 'wd-settings-stack' },
          mkRule('terminology', '术语不一致（按项目术语表检查统一用法）', '术语表在 ④ 全文检查页「本机文字体检 → 术语表」维护'),
          mkRule('punctuation', '中文标点与重复标点', '例如英文标点混用、重复标点'),
          mkRule('typo', '常见重复用字', '例如「的的」「了了」这类明显重复'),
        ))
        const ignoreIn = h('textarea', { class: 'wd-input wd-form-textarea', rows: 3, dataset: { appLintIgnoreWords: '1' }, placeholder: '每行一个忽略词；命中问题标题 / 说明 / 命中文本的条目不再报出。例如：研究研究' })
        ignoreIn.value = (Array.isArray(appPref('lintIgnoreWords', [])) ? appPref('lintIgnoreWords', []) : []).join('\n')
        frag.appendChild(h('div', { class: 'wd-settings-field' }, h('label', null, '忽略词（每行一个）'), ignoreIn))
        frag.appendChild(h('div', { class: 'wd-settings-actions' },
          h('button', { class: 'wd-btn wd-btn-primary', type: 'button', dataset: { appChecksSaveBtn: '1' }, onClick: () => {
            const nextRules = {}
            for (const key of ['terminology', 'punctuation', 'typo']) {
              const cb = frag.querySelector(`[data-app-lint-rule="${key}"]`)
              nextRules[key] = cb ? !!cb.checked : true
            }
            const words = String(ignoreIn.value || '').split(/\n|[,，;；]/).map(x => x.trim()).filter(Boolean)
            const preset = presetSel.value && typeof STYLE_PRESETS !== 'undefined' && STYLE_PRESETS.some(p => p.id === presetSel.value) ? presetSel.value : ''
            saveAppPrefs({ defaultStylePreset: preset, lintRules: nextRules, lintIgnoreWords: words.slice(0, 200) })
            if (typeof textLintReset === 'function') textLintReset()
            setStatus('规范与检查设置已保存（跨项目生效）', 'wd-ok-text')
            toast('规范与检查设置已保存')
          } }, ic('check', 13), '保存规范与检查设置'),
          S.data.project ? h('button', { class: 'wd-btn', type: 'button', onClick: () => { closeModal(true); if (typeof openSettingsPanel === 'function') openSettingsPanel('style') } }, ic('book', 13), '当前项目规范与引用…') : null,
        ))
        return frag
      }

      /** #8 快捷键自定义：动作表编辑（录制组合键 / 单项恢复默认 / 全部恢复默认 / 保存）。 */
      function keysTab() {
        const frag = h('div', { class: 'wd-settings-tab' })
        frag.appendChild(h('div', { class: 'wd-settings-hero' },
          h('div', { class: 'wd-settings-hero-t' }, ic('note', 16), ' 快捷键'),
          h('div', { class: 'wd-settings-hero-s' }, '为写作台内的高频动作改绑组合键；点「改键…」后直接按下新组合（需包含 ⌘ 或 ⌥，Esc 取消）。改绑后原默认键让位；「快捷键速查」里仍列出默认键位说明。'),
        ))
        const draft = { ...shortcutOverridesMap() }
        const rows = {}
        const paintRows = () => {
          for (const a of SHORTCUT_ACTION_DEFS) {
            const r = rows[a.id]
            if (!r) continue
            r.kbd.textContent = formatShortcutCombo(draft[a.id] || a.def)
            r.reset.disabled = !draft[a.id]
            r.row.classList.toggle('is-custom', !!draft[a.id])
          }
        }
        for (const a of SHORTCUT_ACTION_DEFS) {
          const kbd = h('kbd', { class: 'wd-kbd', dataset: { appKeyKbd: a.id } })
          const capBtn = h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { appKeyCapture: a.id } }, '改键…')
          const resetBtn = h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { appKeyReset: a.id } }, '默认')
          const row = h('div', { class: 'wd-shortcut-row', style: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', alignItems: 'center', gap: '8px', padding: '4px 2px' } },
            h('span', null, a.label, h('span', { class: 'wd-data-sub', style: { marginLeft: '6px', display: 'inline' } }, `默认 ${formatShortcutCombo(a.def)}`)),
            h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } }, kbd, capBtn, resetBtn),
          )
          rows[a.id] = { kbd, reset: resetBtn, row }
          resetBtn.addEventListener('click', () => { delete draft[a.id]; paintRows() })
          capBtn.addEventListener('click', () => {
            let done = false
            const finish = () => {
              if (done) return
              done = true
              capBtn.textContent = '改键…'
              document.removeEventListener('keydown', onKey, true)
            }
            const onKey = ev => {
              if (done) return
              ev.preventDefault()
              ev.stopPropagation()
              if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation()
              if (ev.key === 'Escape' && !ev.metaKey && !ev.altKey && !ev.shiftKey && !ev.ctrlKey) { finish(); return }
              if (['Shift', 'Alt', 'Meta', 'Control', 'CapsLock'].includes(ev.key)) return
              const combo = eventShortcutCombo(ev)
              if (!combo) { toast('这个按键不能单独作为组合键，请加 ⌘ 或 ⌥', 'warn'); return }
              const clash = SHORTCUT_ACTION_DEFS.find(x => x.id !== a.id && (draft[x.id] || x.def) === combo)
              if (clash) { toast(`与「${clash.label}」的 ${formatShortcutCombo(combo)} 冲突，请换一个组合`, 'warn'); return }
              if (combo === a.def) delete draft[a.id]
              else draft[a.id] = combo
              paintRows()
              finish()
            }
            document.addEventListener('keydown', onKey, true)
            capBtn.textContent = '请按新组合键…（Esc 取消）'
          })
          frag.appendChild(row)
        }
        paintRows()
        frag.appendChild(h('div', { class: 'wd-data-note', style: { marginTop: '8px' } }, ic('warn', 14), h('span', null, '实测提示：覆盖壳内 ⌘/、⌘K、⌘N 会被 DSH 宿主优先响应（⌘/ 弹宿主快捷键面板、⌘N 新建会话切走写作台、⌘K 无响应）；改键时优先用带 ⌥ 的组合（默认备用键 ⌥⌘/、⌥⌘K、⌥1–⌥4 仍可用）。⌘W / ⌘Q 是 macOS 关窗 / 退出快捷键，不建议占用。')))
        frag.appendChild(h('div', { class: 'wd-settings-actions' },
          h('button', { class: 'wd-btn wd-btn-primary', type: 'button', dataset: { appKeysSaveBtn: '1' }, onClick: () => {
            const clean = {}
            for (const a of SHORTCUT_ACTION_DEFS) {
              const v = draft[a.id] ? normalizeShortcutCombo(draft[a.id]) : ''
              if (v && v !== a.def) clean[a.id] = v
            }
            saveAppPrefs({ shortcutOverrides: clean })
            setStatus('快捷键已保存（跨项目生效）', 'wd-ok-text')
            toast(Object.keys(clean).length ? `快捷键已保存（自定义 ${Object.keys(clean).length} 项）` : '快捷键已恢复全部默认')
            paint()
          } }, ic('check', 13), '保存快捷键'),
          h('button', { class: 'wd-btn', type: 'button', dataset: { appKeysResetAll: '1' }, onClick: () => {
            saveAppPrefs({ shortcutOverrides: {} })
            toast('快捷键已全部恢复默认')
            paint()
          } }, ic('refresh', 13), '全部恢复默认'),
        ))
        return frag
      }

      /** #8 应用设置导入：校验 JSON → 规范化为本机偏好写入 localStorage → 同步服务端设置 → 即时应用外观类偏好。 */
      async function applyAppSettingsPack(pack) {
        if (!pack || pack.app !== 'writing-desk' || pack.kind !== 'app-settings' || !pack.appPrefs || typeof pack.appPrefs !== 'object' || Array.isArray(pack.appPrefs)) {
          throw new Error('不是写作台应用设置文件（需要 kind=app-settings 的 JSON）')
        }
        const clean = readAppPrefs(pack.appPrefs)
        // 不把别的设备 / 别的包里的「上次打开的项目」带进来
        clean.lastProjectId = S.data.project && S.data.project.id ? S.data.project.id : ''
        try { localStorage.setItem(APP_PREFS_KEY, JSON.stringify(clean)) } catch { /* ignore */ }
        let serverSynced = false
        if (pack.serverSettings && typeof pack.serverSettings === 'object' && !Array.isArray(pack.serverSettings)) {
          const patch = {}
          for (const k of ['autoBackup', 'includeFiles', 'autoKeepRecent', 'autoKeepDays', 'importantKeepDays', 'healthReminder', 'trashRetentionDays', 'encryptBackups', 'aiTone', 'aiTerminology']) {
            if (Object.prototype.hasOwnProperty.call(pack.serverSettings, k)) patch[k] = pack.serverSettings[k]
          }
          if (Object.keys(patch).length) {
            try { await api('/data/settings', { method: 'PATCH', body: patch }); serverSynced = true } catch { serverSynced = false }
          } else serverSynced = true
        }
        try { if (typeof setPaperTheme === 'function') setPaperTheme(clean.paperTheme) } catch { /* ignore */ }
        try { if (typeof applyDensityDom === 'function') applyDensityDom() } catch { /* ignore */ }
        try { if (typeof focusInvalidatePrefsCache === 'function') focusInvalidatePrefsCache() } catch { /* ignore */ }
        const prevShell = S.ui.shellOverlay !== false
        const nextShell = clean.shellOverlay !== false
        if (prevShell !== nextShell && typeof setShellOverlay === 'function') { try { setShellOverlay(nextShell) } catch { /* ignore */ } }
        else { try { if (typeof render === 'function') render() } catch { /* ignore */ } }
        toast(serverSynced ? '应用设置已导入并生效' : '本机应用设置已导入（服务端设置未同步）')
      }

      function aboutTab() {
        const frag = h('div', { class: 'wd-settings-tab' })
        const version = (S.data.health && S.data.health.version) || '0.1.0'
        const dataDir = S.data.dataDir || (S.data.health && S.data.health.dataDir) || data.backupsDir || ''
        const diag = {
          app: 'writing-desk', version,
          dataDir,
          localStorageKeys: (() => { try { return Object.keys(localStorage).filter(k => k.startsWith('writing-desk:')).sort() } catch { return [] } })(),
          appPrefs: typeof readAppPrefs === 'function' ? readAppPrefs() : null,
          project: S.data.project ? { id: S.data.project.id, name: S.data.project.name, docKind: S.data.project.meta && S.data.project.meta.docKind, styleProfile: !!S.data.project.styleProfile } : null,
          counts: {
            projects: (S.data.projects || []).length,
            chapters: typeof flattenOutline === 'function' ? flattenOutline(S.data.outline || []).length : 0,
            notes: (S.data.notes || []).length,
            files: (S.data.files || []).length,
            refs: (S.data.refs || []).length,
            versions: (S.data.versions || []).length,
            models: (S.data.models || []).length,
          },
          plugins: 'dsh-writing-desk',
          generatedAt: new Date().toISOString(),
        }
        const diagText = () => JSON.stringify(diag, null, 2)
        frag.appendChild(h('div', { class: 'wd-settings-hero' },
          h('div', { class: 'wd-settings-hero-t' }, ic('note', 16), ' 关于与诊断'),
          h('div', { class: 'wd-settings-hero-s' }, '版本、数据目录与排障信息；诊断信息不包含正文、笔记内容或密钥。'),
        ))
        frag.appendChild(h('div', { class: 'wd-data-section-t' }, '当前环境'))
        frag.appendChild(h('div', { class: 'wd-settings-stack' },
          h('div', { class: 'wd-data-sub' }, `版本：${version} · 插件：dsh-writing-desk`),
          h('div', { class: 'wd-data-sub', title: dataDir }, `数据目录：${dataDir || '（未返回）'}`),
          h('div', { class: 'wd-data-sub' }, `项目 ${diag.counts.projects} · 章节 ${diag.counts.chapters} · 笔记 ${diag.counts.notes} · 资料 ${diag.counts.files} · 文献 ${diag.counts.refs} · 版本 ${diag.counts.versions} · 模型 ${diag.counts.models}`),
        ))
        const ta = h('textarea', { class: 'wd-input wd-form-textarea', rows: 8, readonly: 'readonly', dataset: { appAboutDiag: '1' }, style: { fontFamily: 'monospace', fontSize: '11px' } })
        ta.value = diagText()
        frag.appendChild(h('div', { class: 'wd-data-section-t' }, '诊断信息'))
        frag.appendChild(ta)
        frag.appendChild(h('div', { class: 'wd-settings-actions' },
          h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { appAboutCopyDiag: '1' }, onClick: async () => {
            try {
              if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(diagText())
              else { ta.select(); document.execCommand('copy') }
              toast('诊断信息已复制')
            } catch { toast('复制失败，请手动选择文本框内容复制', 'warn') }
          } }, ic('note', 12), '复制诊断信息'),
          h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { appAboutDownloadDiag: '1' }, onClick: () => {
            const blob = new Blob([diagText()], { type: 'application/json' })
            const url = URL.createObjectURL(blob)
            const a = document.createElement('a')
            a.href = url; a.download = 'writing-desk-diagnostics.json'; a.style.display = 'none'
            document.body.appendChild(a); a.click(); a.remove()
            setTimeout(() => { try { URL.revokeObjectURL(url) } catch { /* ignore */ } }, 2000)
          } }, ic('download', 12), '下载诊断 JSON'),
        ))
        frag.appendChild(h('div', { class: 'wd-data-section-t' }, '应用设置导入导出'))
        frag.appendChild(h('div', { class: 'wd-data-sub' }, '把本机应用偏好（外观、界面密度、编辑器、规范检查、导出默认、AI 默认、快捷键）与服务端设置（备份与 AI 语气 / 术语）打包成 JSON；换机或重装后可导入恢复。不包含正文、笔记、文献或任何密钥。'))
        const importInput = h('input', { type: 'file', accept: '.json,application/json', style: { display: 'none' }, dataset: { appSettingsImportFile: '1' } })
        importInput.addEventListener('change', async () => {
          const f = importInput.files && importInput.files[0]
          if (!f) return
          try {
            const txt = await f.text()
            await applyAppSettingsPack(JSON.parse(txt))
          } catch (e) { toast('导入失败：' + ((e && e.message) || '文件格式不正确'), 'err') }
          try { importInput.value = '' } catch { /* ignore */ }
        })
        frag.appendChild(importInput)
        frag.appendChild(h('div', { class: 'wd-settings-actions', style: { justifyContent: 'flex-start', flexWrap: 'wrap' } },
          h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { appSettingsExportBtn: '1' }, onClick: async () => {
            try {
              let serverSettings = {}
              try { const st = await api('/data/status'); serverSettings = (st && st.settings) || {} } catch { /* ignore */ }
              const pack = { app: 'writing-desk', kind: 'app-settings', version: 1, exportedAt: new Date().toISOString(), appPrefs: readAppPrefs(), serverSettings }
              if (typeof downloadBlob === 'function') downloadBlob(new Blob([JSON.stringify(pack, null, 2)], { type: 'application/json' }), 'writing-desk-app-settings.json')
              toast('应用设置已导出（writing-desk-app-settings.json）')
            } catch (e) { toast('导出设置失败：' + ((e && e.message) || '未知错误'), 'err') }
          } }, ic('download', 12), '导出应用设置 JSON'),
          h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { appSettingsImportBtn: '1' }, onClick: () => { try { importInput.click() } catch { /* ignore */ } } }, ic('note', 12), '导入应用设置…'),
        ))
        frag.appendChild(h('div', { class: 'wd-data-sub' }, '导入后：外观主题 / 界面密度 / 窗口壳立即生效；导出默认、智能引号、快捷键、AI 默认与检查规则在对应功能下一次读取时生效。'))
        frag.appendChild(h('div', { class: 'wd-data-section-t' }, '重置与清理'))
        frag.appendChild(h('div', { class: 'wd-settings-actions', style: { justifyContent: 'flex-start', flexWrap: 'wrap' } },
          h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { appAboutResetLayout: '1' }, onClick: async () => {
            const ok = await confirmDialog({ title: '重置布局偏好？', message: '会把四个视图的侧栏开关与宽度恢复默认（清除 writing-desk:layout）。不会改动任何文稿、笔记或外观主题。', confirmText: '重置布局' })
            if (!ok) return
            try { localStorage.removeItem('writing-desk:layout') } catch { /* ignore */ }
            S.ui.leftOpen = true; S.ui.rightOpen = true; S.ui.outlineWidth = 260; S.ui.rightWidth = 320
            setStatus('布局偏好已重置（侧栏开关与宽度恢复默认）', 'wd-ok-text')
            toast('布局偏好已重置')
            if (typeof render === 'function') { try { render() } catch { /* ignore */ } }
          } }, ic('refresh', 12), '重置布局偏好'),
          h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { appAboutClearCache: '1' }, onClick: async () => {
            const ok = await confirmDialog({ title: '清理客户端缓存？', message: '会清空已缓存的笔记全文、文件文本与模型列表缓存；不影响磁盘上的项目数据，下次打开时会自动重新读取。', confirmText: '清理缓存' })
            if (!ok) return
            S.cache.noteFull = {}; S.cache.fileText = {}; S.cache.candidateCount = null
            try { if (typeof MODELS_CACHE_KEY !== 'undefined') localStorage.removeItem(MODELS_CACHE_KEY) } catch { /* ignore */ }
            setStatus('客户端缓存已清理', 'wd-ok-text')
            toast('客户端缓存已清理')
            if (typeof render === 'function') { try { render() } catch { /* ignore */ } }
          } }, ic('trash', 12), '清理缓存'),
        ))
        frag.appendChild(h('div', { class: 'wd-data-note' }, ic('warn', 14), h('span', null, '快捷键速查：左下角设置菜单 →「快捷键…」；排障时先复制上面的诊断信息，再描述复现步骤。')))
        return frag
      }

      function paint() {
        body.innerHTML = ''
        const domainBar = h('div', { class: 'wd-settings-domains', role: 'tablist', 'aria-label': '设置范围' },
          h('button', {
            class: 'wd-settings-domain' + (domain === 'app' ? ' is-active' : ''), type: 'button', role: 'tab',
            'aria-selected': String(domain === 'app'), dataset: { settingsDomain: 'app' },
            onClick: () => { if (domain !== 'app') { domain = 'app'; if (!['general', 'look', 'editor', 'checks', 'export', 'keys', 'local', 'git', 'about'].includes(tab)) tab = 'general'; paint() } },
          }, ic('settings', 14), h('span', null, h('b', null, '应用设置'), h('i', null, '跨项目 · 外观 / 启动 / 编辑器 / 专注 / 备份'))),
          h('button', {
            class: 'wd-settings-domain' + (domain === 'project' ? ' is-active' : ''), type: 'button', role: 'tab',
            'aria-selected': String(domain === 'project'), dataset: { settingsDomain: 'project' },
            disabled: !S.data.project,
            title: S.data.project ? '当前项目：' + S.data.project.name : '还没有打开项目',
            onClick: () => { if (domain !== 'project') { domain = 'project'; if (!['project', 'ai', 'style'].includes(tab)) tab = 'project'; paint() } },
          }, ic('book', 14), h('span', null, h('b', null, '项目设置'), h('i', null, S.data.project ? '仅当前项目 · ' + S.data.project.name : '打开项目后可设置'))),
        )
        body.appendChild(domainBar)
        const tabBtn = (key, icon, label) => h('button', {
          class: 'wd-settings-tabbtn' + (tab === key ? ' is-active' : ''), type: 'button', role: 'tab',
          'aria-selected': String(tab === key), dataset: { settingsTab: key }, onClick: () => { tab = key; paint() },
        }, ic(icon, 13), ' ' + label)
        const tabs = domain === 'app'
          ? h('div', { class: 'wd-settings-tabs', role: 'tablist' },
              tabBtn('general', 'settings', '通用'),
              tabBtn('look', 'pen', '外观'),
              tabBtn('editor', 'pen', '编辑器'),
              tabBtn('checks', 'check', '规范与检查'),
              tabBtn('export', 'download', '导出默认'),
              tabBtn('keys', 'note', '快捷键'),
              tabBtn('local', 'history', '本机备份与提醒'),
              tabBtn('git', 'save', 'Git / GitHub 云备份'),
              tabBtn('about', 'note', '关于与诊断'),
            )
          : h('div', { class: 'wd-settings-tabs', role: 'tablist' },
              tabBtn('project', 'book', '项目信息'),
              tabBtn('style', 'check', '规范与引用'),
              tabBtn('ai', 'spark', 'AI 辅助'),
            )
        body.appendChild(tabs)
        body.appendChild(tab === 'git' ? gitTab()
          : tab === 'ai' ? aiTab()
          : tab === 'style' && typeof buildStyleProfileSettingsTab === 'function' ? buildStyleProfileSettingsTab()
          : tab === 'look' ? lookTab()
          : tab === 'general' ? generalTab()
          : tab === 'editor' ? editorTab()
          : tab === 'checks' ? checksTab()
          : tab === 'export' ? exportTab()
          : tab === 'keys' ? keysTab()
          : tab === 'about' ? aboutTab()
          : tab === 'project' ? projectTab()
          : localTab())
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
