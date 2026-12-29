    /* ───────────────────────── 数据目录位置：首次引导 / 不可用降级 / 迁移后只读 / 更改位置 ───────────────────────── */

    let hostWorkspaceCtx = null

    /** 宿主 ctx 由插件入口注入；按需读取 uiWorkspace.pickDirectory()（宿主原生目录选择窗口）。 */
    function setHostWorkspaceContext(ctx) {
      hostWorkspaceCtx = ctx || null
    }

    function desktopFolderPickerBridge() {
      try {
        const bridge = typeof globalThis !== 'undefined' ? globalThis.__DSH_DIRECTORY_PICKER__ : null
        return bridge && typeof bridge.pick === 'function' ? bridge : null
      } catch { return null }
    }

    function hostFolderPickerService() {
      const ctx = hostWorkspaceCtx
      if (!ctx) return null
      try {
        const svc = ctx.uiWorkspace || (typeof ctx.get === 'function' ? ctx.get('uiWorkspace') : null)
        return svc && typeof svc.pickDirectory === 'function' ? svc : null
      } catch { return null }
    }

    function hostFolderPickerAvailable() {
      return !!(desktopFolderPickerBridge() || hostFolderPickerService())
    }

    /** 返回 { available, path, error }：available=false 表示拿不到可用选择器，path='' 表示用户取消。 */
    async function pickHostFolderPath() {
      const pickers = []
      const desktop = desktopFolderPickerBridge()
      if (desktop) pickers.push(() => desktop.pick())
      const svc = hostFolderPickerService()
      if (svc) pickers.push(() => svc.pickDirectory())
      if (!pickers.length) return { available: false, path: '', error: '' }
      let lastErr = null
      for (const run of pickers) {
        try {
          const picked = await run()
          return { available: true, path: picked ? String(picked).trim() : '', error: '' }
        } catch (e) { lastErr = e }
      }
      return { available: false, path: '', error: (lastErr && lastErr.message) || String(lastErr || '') }
    }

    async function chooseLocationFolderInto(input, onPicked) {
      const picked = await pickHostFolderPath()
      if (!picked.available) {
        toast(picked.error ? '系统文件夹选择窗口打不开，请手动填写路径' : '当前宿主不支持系统文件夹选择，请手动填写路径', 'warn')
        return false
      }
      if (!picked.path) return false
      input.value = picked.path
      S.transient.locationInput = picked.path
      if (onPicked) onPicked(picked.path)
      return true
    }

    function dataLocationGateMode() {
      const loc = S.data.dataLocation
      if (!loc) return ''
      if (loc.needsSetup) return 'setup'
      if (loc.readOnly) return 'readonly'
      if (loc.available === false) return 'unavailable'
      return ''
    }

    function parseLocationSuggestion(message) {
      const m = /[：:]\s*(\/[^\n]+)$/.exec(String(message || ''))
      return m ? m[1].trim() : ''
    }

    function locationRiskNotes(loc, wrap) {
      if (!loc) return
      if (loc.syncRisk) wrap.appendChild(h('div', { class: 'wd-data-note' }, ic('alert', 14), h('span', null, loc.syncRisk)))
      if (loc.gitRisk) wrap.appendChild(h('div', { class: 'wd-data-note' }, ic('alert', 14), h('span', null, loc.gitRisk)))
      if (Array.isArray(loc.conflicts) && loc.conflicts.length) {
        const names = loc.conflicts.map(c => c.folder).filter(Boolean).join('、')
        wrap.appendChild(h('div', { class: 'wd-data-note' }, ic('alert', 14), h('span', null, `发现 ${loc.conflicts.length} 份重复项目副本（项目 ID 相同）：${names || '已隔离'}。较旧的一份已移入 projects/.conflicts/，未删除，可人工核对。`)))
      }
    }

    function appendLocationMeta(loc, frag) {
      if (loc.sourceLabel) frag.appendChild(h('div', { class: 'wd-loc-inline-meta', dataset: { dataLocationMeta: '1' } }, `位置来源：${loc.sourceLabel}` + (loc.fixed ? '（固定，不可在界面更改）' : '')))
      locationRiskNotes(loc, frag)
    }

    function renderLocationCard(title, subtitle, children, narrow) {
      return h('div', { class: 'wd-loc-gate' + (narrow ? ' is-narrow' : '') },
        h('div', { class: 'wd-loc-card' },
          h('div', { class: 'wd-loc-head' },
            h('div', { class: 'wd-loc-badge' }, ic('folder', 20)),
            h('div', null,
              h('h1', { class: 'wd-loc-title' }, title),
              h('div', { class: 'wd-loc-sub' }, subtitle),
            ),
          ),
          ...children,
        ),
      )
    }

    function renderLocationError() {
      if (!S.transient.locationError) return null
      return h('div', { class: 'wd-loc-error', role: 'alert' }, S.transient.locationError)
    }

    function renderLocationBusyButton(label, busyLabel, onClick, primary) {
      const busy = !!S.transient.locationBusy
      return h('button', {
        class: 'wd-btn ' + (primary === false ? '' : 'wd-btn-primary'),
        type: 'button', disabled: busy, dataset: { locationAction: label },
        onClick: () => { if (!busy) onClick() },
      }, busy ? busyLabel : label)
    }

    function renderLocationSetup() {
      const loc = S.data.dataLocation || {}
      const input = h('input', {
        class: 'wd-input wd-loc-input', type: 'text', value: S.transient.locationInput || '~/写作台',
        placeholder: '例如 ~/写作台 或 /Volumes/移动硬盘/写作台', dataset: { locationPathInput: '1' },
        onInput: e => { S.transient.locationInput = e.target.value || '' },
        onKeydown: e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); void dataLocationSetInitial(input.value) } },
      })
      S.transient.locationInput = input.value
      const wrap = renderLocationCard('选择写作台数据放在哪里', '当前是首次使用。写作台会把你的书稿、资料和备份放进一个独立的项目文件夹，之后可在「设置 → 数据与备份」中更改位置。', [
        h('div', { class: 'wd-loc-field' },
          h('label', null, '数据文件夹位置'),
          input,
          h('div', { class: 'wd-loc-hint' }, '建议使用独立文件夹（如 ~/写作台）。不建议放在桌面、文稿或网盘同步目录，避免云同步产生冲突副本。'),
        ),
        renderLocationError(),
        S.transient.locationSuggest ? h('button', { class: 'wd-btn wd-btn-sm wd-loc-suggest', type: 'button', dataset: { locationUseSuggest: '1' }, onClick: () => void dataLocationSetInitial(S.transient.locationSuggest) }, `改用子文件夹：${S.transient.locationSuggest}`) : null,
        h('div', { class: 'wd-loc-actions' },
          renderLocationBusyButton('在此位置开始使用', '正在准备…', () => void dataLocationSetInitial(input.value)),
          hostFolderPickerAvailable() ? h('button', { class: 'wd-btn', type: 'button', disabled: !!S.transient.locationBusy, dataset: { locationPickFolder: '1' }, onClick: async () => {
            if (S.transient.locationBusy) return
            await chooseLocationFolderInto(input, () => input.focus())
          } }, ic('folder', 13), '选择文件夹…') : null,
          h('button', { class: 'wd-btn', type: 'button', disabled: !!S.transient.locationBusy, onClick: () => { input.value = '~/写作台'; S.transient.locationInput = input.value; input.focus() } }, '填入推荐位置 ~/写作台'),
        ),
        h('div', { class: 'wd-loc-foot' }, `默认位置：${loc.defaultDataDir || '~/.dsh/writing-desk'}（已有数据的老用户会自动沿用，不会弹此页）`),
      ])
      return wrap
    }

    function renderLocationUnavailable() {
      const loc = S.data.dataLocation || {}
      const wrapChildren = [
        h('div', { class: 'wd-loc-info' },
          h('div', { class: 'wd-loc-row' }, h('span', { class: 'k' }, '当前数据位置'), h('code', { class: 'v' }, loc.dataDir || '—')),
          h('div', { class: 'wd-loc-row' }, h('span', { class: 'k' }, '来源'), h('span', { class: 'v' }, loc.sourceLabel || loc.source || '—')),
          h('div', { class: 'wd-loc-row' }, h('span', { class: 'k' }, '原因'), h('span', { class: 'v' }, loc.reason || '数据目录暂不可用')),
        ),
        h('div', { class: 'wd-loc-hint' }, '为了不让写作台在错误位置悄悄建一个空库，当前所有读写接口已暂停；原位置里的文件没有被改动。恢复磁盘/同步盘后点「重试」即可。'),
        loc.fixed ? h('div', { class: 'wd-data-note' }, ic('alert', 14), h('span', null, '当前位置由环境变量或插件配置固定，不能在这里更改；请修改对应配置后重启 DSH。')) : null,
        renderLocationError(),
      ]
      if (!loc.fixed) {
        const input = h('input', {
          class: 'wd-input wd-loc-input', type: 'text', value: S.transient.locationInput || '', placeholder: '改选其他可用文件夹（例如 ~/写作台）',
          dataset: { locationPathInput: '1' }, onInput: e => { S.transient.locationInput = e.target.value || '' },
          onKeydown: e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); void dataLocationSetInitial(input.value) } },
        })
        wrapChildren.push(h('div', { class: 'wd-loc-field' }, h('label', null, '或改选一个位置'), input,
          h('div', { class: 'wd-loc-field-acts' },
            hostFolderPickerAvailable() ? h('button', { class: 'wd-btn', type: 'button', disabled: !!S.transient.locationBusy, dataset: { locationPickFolder: '1' }, onClick: async () => {
              if (S.transient.locationBusy) return
              await chooseLocationFolderInto(input, () => input.focus())
            } }, ic('folder', 13), '选择文件夹…') : null,
            renderLocationBusyButton('使用这个位置', '正在检查…', () => void dataLocationSetInitial(input.value)))))
      }
      const acts = [renderLocationBusyButton('重试打开', '正在重试…', () => void retryDataLocation(), true)]
      if (loc.canRevert && loc.previousDataDir) acts.push(h('button', { class: 'wd-btn', type: 'button', disabled: !!S.transient.locationBusy, dataset: { locationRevert: '1' }, onClick: () => void revertDataLocation(false) }, `回退到旧位置：${loc.previousDataDir}`))
      if (/残留|\.migrating|迁移中断/.test(String(loc.reason || ''))) {
        acts.push(h('button', { class: 'wd-btn wd-btn-danger', type: 'button', disabled: !!S.transient.locationBusy, dataset: { locationCleanup: '1' }, onClick: () => void cleanupIncompleteDataLocation(loc.dataDir) }, '清理上次迁移残留…'))
      }
      wrapChildren.push(h('div', { class: 'wd-loc-actions' }, ...acts))
      locationRiskNotes(loc, { appendChild: el => wrapChildren.push(el) })
      const wrap = renderLocationCard('无法打开写作台数据目录', '写作台没有自动新建空库，以免让你误以为数据丢失。', wrapChildren)
      return wrap
    }

    function renderLocationReadonly() {
      const loc = S.data.dataLocation || {}
      const reverted = loc.readOnlyMode === 'reverted'
      const children = [
        h('div', { class: 'wd-loc-info' },
          h('div', { class: 'wd-loc-row' }, h('span', { class: 'k' }, '原数据位置'), h('code', { class: 'v' }, loc.previousDataDir || '—')),
          h('div', { class: 'wd-loc-row' }, h('span', { class: 'k' }, reverted ? '将回到的位置' : '新数据位置'), h('code', { class: 'v' }, loc.dataDir || '—')),
          h('div', { class: 'wd-loc-row' }, h('span', { class: 'k' }, '当前状态'), h('span', { class: 'v' }, loc.readOnlyMessage || '已切换位置，当前只读')),
        ),
        h('div', { class: 'wd-loc-hint' }, '为保证不会同时写两个位置，本次会话已停止写入。请完全退出并重新打开 DSH（或在宿主里重新进入写作台），新位置就会生效；原位置的文件仍完整保留。'),
        h('div', { class: 'wd-loc-steps' },
          h('div', null, '1. 完全退出 DSH（不是只关写作台标签）。'),
          h('div', null, '2. 重新打开 DSH 并进入写作台，确认数据已在新位置。'),
          h('div', null, '3. 确认无误后，原位置可自行备份或保留；写作台不会自动删除它。'),
        ),
      ]
      if (loc.canRevert && loc.previousDataDir) {
        children.push(h('div', { class: 'wd-loc-actions' },
          h('button', { class: 'wd-btn', type: 'button', disabled: !!S.transient.locationBusy, dataset: { locationRevert: '1' }, onClick: () => void revertDataLocation(true) }, reverted ? '再次确认回退旧位置' : '没成功？回退到旧位置（重启后生效）'),
        ))
      }
      return renderLocationCard(reverted ? '已设为回到旧位置，请重启 DSH' : '数据位置已更改，请重启 DSH', '当前会话只读，不会继续写入任何文件。', children)
    }

    function renderLocationGate(mode) {
      if (mode === 'setup') return renderLocationSetup()
      if (mode === 'readonly') return renderLocationReadonly()
      return renderLocationUnavailable()
    }

    async function reloadAppAfterLocation() {
      S.transient.locationBusy = false
      S.transient.ready = false
      S.transient.initError = ''
      try {
        const loc = await api('/data/location', { timeout: 8000 })
        S.data.dataLocation = loc
        if (loc && loc.dataDir) S.data.dataDir = loc.dataDir
      } catch (e) {
        S.transient.ready = true
        S.transient.locationError = (e && e.message) || '读取数据位置失败'
        render()
        return
      }
      if (S.data.dataLocation && (S.data.dataLocation.needsSetup || S.data.dataLocation.readOnly || S.data.dataLocation.available === false)) {
        S.transient.ready = true
        render()
        return
      }
      await bootstrap()
    }

    async function dataLocationSetInitial(rawTarget, confirmRisk = false) {
      const target = String(rawTarget ?? '').trim()
      if (!target) { S.transient.locationError = '请填写数据文件夹路径'; render(); return }
      S.transient.locationInput = target
      S.transient.locationBusy = true
      S.transient.locationError = ''
      S.transient.locationSuggest = ''
      render()
      try {
        const r = await api('/data/location/set', { method: 'POST', body: { dataDir: target, confirmRisk } })
        S.transient.locationBusy = false
        S.data.dataLocation = r
        S.transient.locationInput = ''
        await reloadAppAfterLocation()
      } catch (e) {
        S.transient.locationBusy = false
        const code = e && e.code
        if (code === 'DATA_DIR_SYNC_RISK' && !confirmRisk) {
          S.transient.locationError = (e && e.message) || ''
          render()
          const ok = await confirmDialog({ title: '所选位置有同步风险', message: (e && e.message) || '该位置可能被云同步，继续吗？', confirmText: '仍然继续', danger: true })
          if (ok) return dataLocationSetInitial(target, true)
          return
        }
        S.transient.locationError = (e && e.message) || '设置数据位置失败'
        S.transient.locationSuggest = code === 'TARGET_NOT_EMPTY' ? parseLocationSuggestion(e.message) : ''
        render()
      }
    }

    async function retryDataLocation() {
      if (S.transient.locationBusy) return
      S.transient.locationBusy = true
      S.transient.locationError = ''
      render()
      try {
        const r = await api('/data/location/retry', { method: 'POST', body: {} })
        S.transient.locationBusy = false
        if (r && r.ok && r.needsSetup) { S.data.dataLocation = r; render(); return }
        if (r && r.ok && r.available && !r.readOnly) { S.data.dataLocation = r; await reloadAppAfterLocation(); return }
        S.data.dataLocation = { ...(S.data.dataLocation || {}), ...(r || {}) }
        S.transient.locationError = (r && r.reason) || '目录仍不可用，请确认磁盘已连接或目录存在'
        render()
      } catch (e) {
        S.transient.locationBusy = false
        S.transient.locationError = (e && e.message) || '重试失败'
        render()
      }
    }

    async function revertDataLocation(fromReadonly = false) {
      const loc = S.data.dataLocation || {}
      if (!loc.previousDataDir) return
      const ok = await confirmDialog({
        title: fromReadonly ? '回退到旧位置？' : '回到旧位置？',
        message: fromReadonly
          ? `将把位置改回「${loc.previousDataDir}」，重启 DSH 后生效。当前新位置里已写入的内容不会带回旧位置。`
          : `将把数据位置改回「${loc.previousDataDir}」，旧位置里的数据会重新启用。当前新位置中的文件不会被删除。`,
        confirmText: '回退到旧位置',
      })
      if (!ok) return
      S.transient.locationBusy = true
      S.transient.locationError = ''
      render()
      try {
        const r = await api('/data/location/revert', { method: 'POST', body: {} })
        S.transient.locationBusy = false
        S.data.dataLocation = { ...(S.data.dataLocation || {}), ...(r || {}) }
        if (r && r.restartRequired) { render(); return }
        await reloadAppAfterLocation()
      } catch (e) {
        S.transient.locationBusy = false
        S.transient.locationError = (e && e.message) || '回退失败'
        render()
      }
    }

    async function cleanupIncompleteDataLocation(target) {
      if (!target) return
      const ok = await confirmDialog({
        title: '清理上次迁移残留？',
        message: `文件夹「${target}」里只有上次未完成的迁移残留（带 .migrating 标记）。清理会删除这份残留，不会动原位置数据。`,
        confirmText: '清理残留', danger: true,
      })
      if (!ok) return
      S.transient.locationBusy = true
      render()
      try {
        await api('/data/location/cleanup', { method: 'POST', body: { dataDir: target } })
        S.transient.locationBusy = false
        await retryDataLocation()
      } catch (e) {
        S.transient.locationBusy = false
        S.transient.locationError = (e && e.message) || '清理残留失败'
        render()
      }
    }

    async function openChangeLocationModal(prefillPath) {
      const loc = S.data.dataLocation || {}
      if (!loc.canChange) {
        if (loc.fixed) toast('数据位置由环境变量或插件配置固定，请修改对应配置后重启 DSH', 'warn')
        else if (loc.readOnly) toast('当前会话只读，请先重启 DSH', 'warn')
        else toast('当前状态不能更改数据位置', 'warn')
        return
      }
      // 设置里的「更改位置…」先弹宿主原生目录选择窗口；拿不到宿主能力时退回手动输入弹窗。
      if (prefillPath === undefined) {
        const picked = await pickHostFolderPath()
        if (picked.available) {
          if (!picked.path) return
          prefillPath = picked.path
        } else if (picked.error) {
          toast('系统文件夹选择窗口打不开，请手动填写路径', 'warn')
        }
      }
      let busy = false
      const errEl = h('div', { class: 'wd-loc-error', role: 'alert', style: { display: 'none' } })
      const statusEl = h('div', { class: 'wd-data-sub' }, '')
      const input = h('input', {
        class: 'wd-input wd-loc-input', type: 'text', value: prefillPath !== undefined ? prefillPath : (S.transient.locationInput || loc.dataDir || ''),
        placeholder: '目标文件夹路径，例如 /Volumes/移动硬盘/写作台', dataset: { locationPathInput: '1' },
        onInput: e => { S.transient.locationInput = e.target.value || '' },
        onKeydown: e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); void submit(false) } },
      })
      const submitBtn = h('button', { class: 'wd-btn wd-btn-primary', type: 'button', dataset: { locationChangeSubmit: '1' }, onClick: () => void submit(false) }, '开始迁移 / 切换')
      const revertBtn = (loc.canRevert && loc.previousDataDir)
        ? h('button', { class: 'wd-btn', type: 'button', dataset: { locationRevert: '1' }, onClick: async () => {
          if (busy) return
          busy = true; submitBtn.disabled = true; revertBtn.disabled = true
          try { await revertDataLocation(false) } finally { busy = false; if (submitBtn.isConnected) { submitBtn.disabled = false; revertBtn.disabled = false } }
        } }, `回退到旧位置：${loc.previousDataDir}`)
        : null
      const setErr = msg => { errEl.textContent = msg || ''; errEl.style.display = msg ? '' : 'none' }
      const pickBtn = hostFolderPickerAvailable()
        ? h('button', { class: 'wd-btn', type: 'button', dataset: { locationPickFolder: '1' }, onClick: async () => {
          if (busy) return
          await chooseLocationFolderInto(input, () => { setErr(''); input.focus() })
        } }, ic('folder', 13), '选择文件夹…')
        : null
      async function submit(confirmRisk) {
        const target = String(input.value || '').trim()
        if (!target) { setErr('请填写目标文件夹路径'); input.focus(); return }
        if (busy) return
        busy = true; submitBtn.disabled = true; setErr(''); statusEl.textContent = '正在检查目标文件夹并复制数据，请勿关闭 DSH…'
        try {
          const r = await api('/data/location/change', { method: 'POST', body: { dataDir: target, confirmRisk } })
          S.transient.locationInput = ''
          S.data.dataLocation = { ...(S.data.dataLocation || {}), ...(r || {}) }
          S.data.dataDir = (r && r.dataDir) || target
          closeModal(true)
          if (r && r.restartRequired) {
            render()
            toast(r.mode === 'switched' ? '已切换数据位置，请重启 DSH' : '迁移完成，请重启 DSH', 'ok')
            return
          }
          await reloadAppAfterLocation()
          toast('数据位置已更新', 'ok')
        } catch (e) {
          const code = e && e.code
          if (code === 'DATA_DIR_SYNC_RISK' && !confirmRisk) {
            setErr(e.message || '所选位置有同步风险')
            busy = false
            if (typeof submitBtn !== 'undefined' && submitBtn.isConnected) submitBtn.disabled = false
            const ok = await confirmDialog({ title: '所选位置有同步风险', message: e.message || '该位置可能被云同步，继续吗？', confirmText: '仍然继续', danger: true })
            if (ok) return submit(true)
            return
          }
          if (code === 'TARGET_INCOMPLETE') {
            setErr(e.message || '目标文件夹是上次迁移中断的残留')
            busy = false
            if (submitBtn.isConnected) submitBtn.disabled = false
            const ok = await confirmDialog({
              title: '清理上次迁移残留？',
              message: `${e.message || '目标文件夹里有未完成的迁移残留。'}\n\n是否清理该文件夹里的残留并继续？原位置数据不会受影响。`,
              confirmText: '清理残留并继续', danger: true,
            })
            if (!ok) return
            busy = true; submitBtn.disabled = true; statusEl.textContent = '正在清理残留…'
            try { await api('/data/location/cleanup', { method: 'POST', body: { dataDir: target } }) } catch (ce) {
              busy = false; submitBtn.disabled = false; statusEl.textContent = ''
              setErr((ce && ce.message) || '清理残留失败')
              return
            }
            busy = false
            return submit(confirmRisk)
          }
          busy = false
          if (submitBtn.isConnected) submitBtn.disabled = false
          statusEl.textContent = ''
          setErr((e && e.message) || '更改数据位置失败')
        }
      }
      S.transient.locationInput = input.value
      const content = h('div', { class: 'wd-loc-modal' },
        h('div', { class: 'wd-loc-info' },
          h('div', { class: 'wd-loc-row' }, h('span', { class: 'k' }, '当前位置'), h('code', { class: 'v' }, loc.dataDir || '—')),
          h('div', { class: 'wd-loc-row' }, h('span', { class: 'k' }, '来源'), h('span', { class: 'v' }, loc.sourceLabel || loc.source || '—')),
          loc.previousDataDir ? h('div', { class: 'wd-loc-row' }, h('span', { class: 'k' }, '可回退旧位置'), h('code', { class: 'v' }, loc.previousDataDir)) : null,
        ),
        h('div', { class: 'wd-loc-field' }, h('label', null, '新的数据文件夹'), pickBtn ? h('div', { class: 'wd-loc-path-row' }, input, pickBtn) : input),
        h('div', { class: 'wd-loc-hint' }, '若目标文件夹是空的（或还不存在）：会把当前数据完整复制过去，校验通过后再切换，旧位置原样保留。若目标已有写作台数据：只切换过去，不覆盖任何一方。磁盘上的项目文件夹会使用可读题名，不再像以前那样是一串 p_xxx。'),
        errEl, statusEl,
      )
      locationRiskNotes(loc, content)
      showModal({
        title: '更改数据位置',
        width: 620,
        content,
        onClose: () => { S.transient.locationInput = '' },
        footer: [
          revertBtn,
          h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, '取消'),
          submitBtn,
        ],
      })
    }

    function projectFolderRenameButton(proj, archived) {
      return h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { projectRenameFolder: '1' }, disabled: archived, title: '把磁盘上的项目文件夹改成和当前题名一致的可读名称；项目 ID 与数据不变', onClick: async () => {
        const title = String((S.data.project && S.data.project.name) || '').trim()
        if (!title) { toast('请先填写项目题名', 'warn'); return }
        const ok = await confirmDialog({
          title: '按标题重命名项目文件夹',
          message: `写作台会把磁盘上的项目文件夹改成与题名「${title}」对应的可读名称。项目 ID、引用、批注链接和设置都不变；如果文件夹名已经一致，不会改动。`,
          confirmText: '重命名文件夹',
        })
        if (!ok) return
        try {
          const r = await api(`/projects/${proj.id}/folder/rename`, { method: 'POST', body: {} })
          if (r && r.unchanged) toast('项目文件夹名已经和题名一致')
          else toast('项目文件夹已重命名为「' + (r && r.folder ? r.folder : title) + '」', 'ok')
        } catch (e) { toast((e && e.message) || '重命名项目文件夹失败', 'err') }
      } }, '按标题重命名文件夹')
    }
