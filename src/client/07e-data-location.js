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
        toast(picked.error ? tr('dataLoc.systemFolderPickerCouldNot') : tr('dataLoc.hostDoesNotSupportSystem'), 'warn')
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
        wrap.appendChild(h('div', { class: 'wd-data-note' }, ic('alert', 14), h('span', null, tr('dataLoc.foundDuplicateProjectCopiesSame', { n: (loc.conflicts.length), v2: (names || tr('awsp.isolated')) }))))
      }
    }

    function appendLocationMeta(loc, frag) {
      if (loc.sourceLabel) frag.appendChild(h('div', { class: 'wd-loc-inline-meta', dataset: { dataLocationMeta: '1' } }, tr('dataLoc.locationSource', { sourceLabel: (loc.sourceLabel), v2: ((loc.fixed ? tr('dataLoc.fixedCannotBeChangedUI') : '')) })))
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
        class: 'wd-input wd-loc-input', type: 'text', value: S.transient.locationInput || tr('dataLoc.writingDesk'),
        placeholder: tr('dataLoc.eGWritingDeskVolumes'), dataset: { locationPathInput: '1' },
        onInput: e => { S.transient.locationInput = e.target.value || '' },
        onKeydown: e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); void dataLocationSetInitial(input.value) } },
      })
      S.transient.locationInput = input.value
      const wrap = renderLocationCard(tr('dataLoc.chooseWhereWritingDeskData'), tr('dataLoc.isFirstTimeHereWriting'), [
        h('div', { class: 'wd-loc-field' },
          h('label', null, tr('dataLoc.dataFolder')),
          input,
          h('div', { class: 'wd-loc-hint' }, tr('dataLoc.weRecommendDedicatedFolderSuch')),
        ),
        renderLocationError(),
        S.transient.locationSuggest ? h('button', { class: 'wd-btn wd-btn-sm wd-loc-suggest', type: 'button', dataset: { locationUseSuggest: '1' }, onClick: () => void dataLocationSetInitial(S.transient.locationSuggest) }, tr('dataLoc.useSubfolderInstead', { locationSuggest: (S.transient.locationSuggest) })) : null,
        h('div', { class: 'wd-loc-actions' },
          renderLocationBusyButton(tr('dataLoc.useFolder'), tr('dataLoc.preparing'), () => void dataLocationSetInitial(input.value)),
          hostFolderPickerAvailable() ? h('button', { class: 'wd-btn', type: 'button', disabled: !!S.transient.locationBusy, dataset: { locationPickFolder: '1' }, onClick: async () => {
            if (S.transient.locationBusy) return
            await chooseLocationFolderInto(input, () => input.focus())
          } }, ic('folder', 13), tr('lib.import.chooseFolder2')) : null,
          h('button', { class: 'wd-btn', type: 'button', disabled: !!S.transient.locationBusy, onClick: () => { input.value = tr('dataLoc.writingDesk'); S.transient.locationInput = input.value; input.focus() } }, tr('dataLoc.useWritingDesk')),
        ),
        h('div', { class: 'wd-loc-foot' }, tr('dataLoc.defaultLocationExistingUsersData', { v1: (loc.defaultDataDir || '~/.dsh/writing-desk') })),
      ])
      return wrap
    }

    function renderLocationUnavailable() {
      const loc = S.data.dataLocation || {}
      const wrapChildren = [
        h('div', { class: 'wd-loc-info' },
          h('div', { class: 'wd-loc-row' }, h('span', { class: 'k' }, tr('dataLoc.currentDataLocation')), h('code', { class: 'v' }, loc.dataDir || '—')),
          h('div', { class: 'wd-loc-row' }, h('span', { class: 'k' }, tr('aiScope.kindSource')), h('span', { class: 'v' }, loc.sourceLabel || loc.source || '—')),
          h('div', { class: 'wd-loc-row' }, h('span', { class: 'k' }, tr('dataLoc.reason')), h('span', { class: 'v' }, loc.reason || tr('dataLoc.dataFolderIsNotAvailable'))),
        ),
        h('div', { class: 'wd-loc-hint' }, tr('dataLoc.preventCreatingEmptyLibraryWrong')),
        loc.fixed ? h('div', { class: 'wd-data-note' }, ic('alert', 14), h('span', null, tr('dataLoc.locationIsFixedByEnvironment'))) : null,
        renderLocationError(),
      ]
      if (!loc.fixed) {
        const input = h('input', {
          class: 'wd-input wd-loc-input', type: 'text', value: S.transient.locationInput || '', placeholder: tr('dataLoc.chooseAnotherAvailableFolderE'),
          dataset: { locationPathInput: '1' }, onInput: e => { S.transient.locationInput = e.target.value || '' },
          onKeydown: e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); void dataLocationSetInitial(input.value) } },
        })
        wrapChildren.push(h('div', { class: 'wd-loc-field' }, h('label', null, tr('dataLoc.chooseDifferentLocation')), input,
          h('div', { class: 'wd-loc-field-acts' },
            hostFolderPickerAvailable() ? h('button', { class: 'wd-btn', type: 'button', disabled: !!S.transient.locationBusy, dataset: { locationPickFolder: '1' }, onClick: async () => {
              if (S.transient.locationBusy) return
              await chooseLocationFolderInto(input, () => input.focus())
            } }, ic('folder', 13), tr('lib.import.chooseFolder2')) : null,
            renderLocationBusyButton(tr('dataLoc.useLocation'), tr('dataLoc.checking'), () => void dataLocationSetInitial(input.value)))))
      }
      const acts = [renderLocationBusyButton(tr('dataLoc.retryOpening'), tr('dataLoc.retrying'), () => void retryDataLocation(), true)]
      if (loc.canRevert && loc.previousDataDir) acts.push(h('button', { class: 'wd-btn', type: 'button', disabled: !!S.transient.locationBusy, dataset: { locationRevert: '1' }, onClick: () => void revertDataLocation(false) }, tr('dataLoc.revertPreviousLocation', { previousDataDir: (loc.previousDataDir) })))
      if (/残留|\.migrating|迁移中断/.test(String(loc.reason || ''))) {
        acts.push(h('button', { class: 'wd-btn wd-btn-danger', type: 'button', disabled: !!S.transient.locationBusy, dataset: { locationCleanup: '1' }, onClick: () => void cleanupIncompleteDataLocation(loc.dataDir) }, tr('dataLoc.cleanLeftovers')))
      }
      wrapChildren.push(h('div', { class: 'wd-loc-actions' }, ...acts))
      locationRiskNotes(loc, { appendChild: el => wrapChildren.push(el) })
      const wrap = renderLocationCard(tr('dataLoc.cannotOpenWritingDeskData'), tr('dataLoc.writingDeskDidNotCreate'), wrapChildren)
      return wrap
    }

    function renderLocationReadonly() {
      const loc = S.data.dataLocation || {}
      const reverted = loc.readOnlyMode === 'reverted'
      const children = [
        h('div', { class: 'wd-loc-info' },
          h('div', { class: 'wd-loc-row' }, h('span', { class: 'k' }, tr('dataLoc.previousDataLocation')), h('code', { class: 'v' }, loc.previousDataDir || '—')),
          h('div', { class: 'wd-loc-row' }, h('span', { class: 'k' }, reverted ? tr('dataLoc.locationRestore') : tr('dataLoc.newDataLocation')), h('code', { class: 'v' }, loc.dataDir || '—')),
          h('div', { class: 'wd-loc-row' }, h('span', { class: 'k' }, tr('dataLoc.currentStatus')), h('span', { class: 'v' }, loc.readOnlyMessage || tr('dataLoc.locationChangedReadOnlyNow'))),
        ),
        h('div', { class: 'wd-loc-hint' }, tr('dataLoc.avoidWritingTwoLocationsAt')),
        h('div', { class: 'wd-loc-steps' },
          h('div', null, tr('dataLoc.k1QuitDSHCompletelyNot')),
          h('div', null, tr('dataLoc.k2ReopenDSHOpenWriting')),
          h('div', null, tr('dataLoc.k3OnceConfirmedKeepBack')),
        ),
      ]
      if (loc.canRevert && loc.previousDataDir) {
        children.push(h('div', { class: 'wd-loc-actions' },
          h('button', { class: 'wd-btn', type: 'button', disabled: !!S.transient.locationBusy, dataset: { locationRevert: '1' }, onClick: () => void revertDataLocation(true) }, reverted ? tr('dataLoc.confirmRevert') : tr('dataLoc.revertPrevious')),
        ))
      }
      return renderLocationCard(reverted ? tr('dataLoc.setReturnPreviousLocationRestart') : tr('dataLoc.dataLocationChangedRestartDSH'), tr('dataLoc.sessionIsReadOnlyWill'), children)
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
        S.transient.locationError = (e && e.message) || tr('dataLoc.failedReadDataLocation')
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
      if (!target) { S.transient.locationError = tr('dataLoc.enterDataFolderPath'); render(); return }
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
          const ok = await confirmDialog({ title: tr('dataLoc.selectedLocationHasSyncRisk'), message: (e && e.message) || tr('dataLoc.locationMayBeSyncedCloud'), confirmText: tr('dataLoc.continueAnyway'), danger: true })
          if (ok) return dataLocationSetInitial(target, true)
          return
        }
        S.transient.locationError = (e && e.message) || tr('dataLoc.failedSetDataLocation')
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
        S.transient.locationError = (r && r.reason) || tr('dataLoc.folderIsStillUnavailableCheck')
        render()
      } catch (e) {
        S.transient.locationBusy = false
        S.transient.locationError = (e && e.message) || tr('dataLoc.retryFailed')
        render()
      }
    }

    async function revertDataLocation(fromReadonly = false) {
      const loc = S.data.dataLocation || {}
      if (!loc.previousDataDir) return
      const ok = await confirmDialog({
        title: fromReadonly ? tr('dataLoc.revertPreviousLocation2') : tr('dataLoc.returnPreviousLocation'),
        message: fromReadonly
          ? tr('dataLoc.locationWillChangeBackAfter', { previousDataDir: (loc.previousDataDir) })
          : tr('dataLoc.dataLocationWillChangeBack', { previousDataDir: (loc.previousDataDir) }),
        confirmText: tr('dataLoc.revertPreviousLocation3'),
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
        S.transient.locationError = (e && e.message) || tr('dataLoc.revertFailed')
        render()
      }
    }

    async function cleanupIncompleteDataLocation(target) {
      if (!target) return
      const ok = await confirmDialog({
        title: tr('dataLoc.cleanUpIncompleteMigration'),
        message: tr('dataLoc.folderOnlyContainsLeftoversFrom', { target: (target) }),
        confirmText: tr('dataLoc.cleanUp'), danger: true,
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
        S.transient.locationError = (e && e.message) || tr('dataLoc.failedCleanUp')
        render()
      }
    }

    async function openChangeLocationModal(prefillPath) {
      const loc = S.data.dataLocation || {}
      if (!loc.canChange) {
        if (loc.fixed) toast(tr('dataLoc.dataLocationIsFixedBy'), 'warn')
        else if (loc.readOnly) toast(tr('dataLoc.sessionIsReadOnlyRestart'), 'warn')
        else toast(tr('dataLoc.dataLocationCannotBeChanged'), 'warn')
        return
      }
      // 设置里的「更改位置…」先弹宿主原生目录选择窗口；拿不到宿主能力时退回手动输入弹窗。
      if (prefillPath === undefined) {
        const picked = await pickHostFolderPath()
        if (picked.available) {
          if (!picked.path) return
          prefillPath = picked.path
        } else if (picked.error) {
          toast(tr('dataLoc.systemFolderPickerCouldNot'), 'warn')
        }
      }
      let busy = false
      const errEl = h('div', { class: 'wd-loc-error', role: 'alert', style: { display: 'none' } })
      const statusEl = h('div', { class: 'wd-data-sub' }, '')
      const input = h('input', {
        class: 'wd-input wd-loc-input', type: 'text', value: prefillPath !== undefined ? prefillPath : (S.transient.locationInput || loc.dataDir || ''),
        placeholder: tr('dataLoc.targetFolderPathEG'), dataset: { locationPathInput: '1' },
        onInput: e => { S.transient.locationInput = e.target.value || '' },
        onKeydown: e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); void submit(false) } },
      })
      const submitBtn = h('button', { class: 'wd-btn wd-btn-primary', type: 'button', dataset: { locationChangeSubmit: '1' }, onClick: () => void submit(false) }, tr('dataLoc.migrateSwitch'))
      const revertBtn = (loc.canRevert && loc.previousDataDir)
        ? h('button', { class: 'wd-btn', type: 'button', dataset: { locationRevert: '1' }, onClick: async () => {
          if (busy) return
          busy = true; submitBtn.disabled = true; revertBtn.disabled = true
          try { await revertDataLocation(false) } finally { busy = false; if (submitBtn.isConnected) { submitBtn.disabled = false; revertBtn.disabled = false } }
        } }, tr('dataLoc.revertPreviousLocation', { previousDataDir: (loc.previousDataDir) }))
        : null
      const setErr = msg => { errEl.textContent = msg || ''; errEl.style.display = msg ? '' : 'none' }
      const pickBtn = hostFolderPickerAvailable()
        ? h('button', { class: 'wd-btn', type: 'button', dataset: { locationPickFolder: '1' }, onClick: async () => {
          if (busy) return
          await chooseLocationFolderInto(input, () => { setErr(''); input.focus() })
        } }, ic('folder', 13), tr('lib.import.chooseFolder2'))
        : null
      async function submit(confirmRisk) {
        const target = String(input.value || '').trim()
        if (!target) { setErr(tr('dataLoc.enterTargetFolderPath')); input.focus(); return }
        if (busy) return
        busy = true; submitBtn.disabled = true; setErr(''); statusEl.textContent = tr('dataLoc.checkingTargetFolderCopyingData')
        try {
          const r = await api('/data/location/change', { method: 'POST', body: { dataDir: target, confirmRisk } })
          S.transient.locationInput = ''
          S.data.dataLocation = { ...(S.data.dataLocation || {}), ...(r || {}) }
          S.data.dataDir = (r && r.dataDir) || target
          closeModal(true)
          if (r && r.restartRequired) {
            render()
            toast(r.mode === 'switched' ? tr('dataLoc.dataLocationSwitchedRestartDSH') : tr('dataLoc.migrationCompleteRestartDSH'), 'ok')
            return
          }
          await reloadAppAfterLocation()
          toast(tr('dataLoc.dataLocationUpdated'), 'ok')
        } catch (e) {
          const code = e && e.code
          if (code === 'DATA_DIR_SYNC_RISK' && !confirmRisk) {
            setErr(e.message || tr('dataLoc.selectedLocationHasSyncRisk'))
            busy = false
            if (typeof submitBtn !== 'undefined' && submitBtn.isConnected) submitBtn.disabled = false
            const ok = await confirmDialog({ title: tr('dataLoc.selectedLocationHasSyncRisk'), message: e.message || tr('dataLoc.locationMayBeSyncedCloud'), confirmText: tr('dataLoc.continueAnyway'), danger: true })
            if (ok) return submit(true)
            return
          }
          if (code === 'TARGET_INCOMPLETE') {
            setErr(e.message || tr('dataLoc.targetFolderContainsRemnantsInterrupted'))
            busy = false
            if (submitBtn.isConnected) submitBtn.disabled = false
            const ok = await confirmDialog({
              title: tr('dataLoc.cleanUpIncompleteMigration'),
              message: tr('dataLoc.cleanUpLeftoversFolderContinue', { v1: (e.message || tr('dataLoc.targetFolderContainsLeftoversFrom')) }),
              confirmText: tr('dataLoc.cleanUpContinue'), danger: true,
            })
            if (!ok) return
            busy = true; submitBtn.disabled = true; statusEl.textContent = tr('dataLoc.cleaningUp')
            try { await api('/data/location/cleanup', { method: 'POST', body: { dataDir: target } }) } catch (ce) {
              busy = false; submitBtn.disabled = false; statusEl.textContent = ''
              setErr((ce && ce.message) || tr('dataLoc.failedCleanUp'))
              return
            }
            busy = false
            return submit(confirmRisk)
          }
          busy = false
          if (submitBtn.isConnected) submitBtn.disabled = false
          statusEl.textContent = ''
          setErr((e && e.message) || tr('dataLoc.failedChangeDataLocation'))
        }
      }
      S.transient.locationInput = input.value
      const content = h('div', { class: 'wd-loc-modal' },
        h('div', { class: 'wd-loc-info' },
          h('div', { class: 'wd-loc-row' }, h('span', { class: 'k' }, tr('dataLoc.currentLocation')), h('code', { class: 'v' }, loc.dataDir || '—')),
          h('div', { class: 'wd-loc-row' }, h('span', { class: 'k' }, tr('aiScope.kindSource')), h('span', { class: 'v' }, loc.sourceLabel || loc.source || '—')),
          loc.previousDataDir ? h('div', { class: 'wd-loc-row' }, h('span', { class: 'k' }, tr('dataLoc.previousLocationAvailable')), h('code', { class: 'v' }, loc.previousDataDir)) : null,
        ),
        h('div', { class: 'wd-loc-field' }, h('label', null, tr('dataLoc.newDataFolder')), pickBtn ? h('div', { class: 'wd-loc-path-row' }, input, pickBtn) : input),
        h('div', { class: 'wd-loc-hint' }, tr('dataLoc.ifTargetFolderIsEmpty')),
        errEl, statusEl,
      )
      locationRiskNotes(loc, content)
      showModal({
        title: tr('dataLoc.changeDataLocation'),
        width: 620,
        content,
        onClose: () => { S.transient.locationInput = '' },
        footer: [
          revertBtn,
          h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, tr('common.cancel')),
          submitBtn,
        ],
      })
    }

    function projectFolderRenameButton(proj, archived) {
      return h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { projectRenameFolder: '1' }, disabled: archived, title: tr('dataLoc.renameProjectFolderDiskMatch'), onClick: async () => {
        const title = String((S.data.project && S.data.project.name) || '').trim()
        if (!title) { toast(tr('dataLoc.enterProjectTitleFirst'), 'warn'); return }
        const ok = await confirmDialog({
          title: tr('dataLoc.renameFolder'),
          message: tr('dataLoc.writingDeskWillRenameProject', { title: (title) }),
          confirmText: tr('dataLoc.renameFolder2'),
        })
        if (!ok) return
        try {
          const r = await api(`/projects/${proj.id}/folder/rename`, { method: 'POST', body: {} })
          if (r && r.unchanged) toast(tr('dataLoc.projectFolderNameAlreadyMatches'))
          else toast(tr('dataLoc.projectFolderRenamed', { v1: ((r && r.folder ? r.folder : title)) }), 'ok')
        } catch (e) { toast((e && e.message) || tr('dataLoc.failedRenameProjectFolder'), 'err') }
      } }, tr('dataLoc.renameFolder3'))
    }
