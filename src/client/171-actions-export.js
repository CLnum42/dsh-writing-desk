    function openExportModal({ scope, format } = {}) {
      if (!S.data.project) return
      const hit = S.ui.selectedChapterId ? findChapter(S.data.outline, S.ui.selectedChapterId) : null
      // #8 应用设置 · 导出默认：未显式指定范围时使用默认范围；默认格式决定主按钮
      const prefScope = ['all', 'current', 'selected'].includes(appPref('exportScope', 'all')) ? appPref('exportScope', 'all') : 'all'
      const initScope = scope || prefScope
      let mode = initScope === 'current' && !hit ? 'all' : initScope
      const defaultFormat = format === 'md' || format === 'docx' ? format : (appPref('exportFormat', 'docx') === 'md' ? 'md' : 'docx')
      // #12：默认引用样式与注释方式来自项目的导出格式（可本次导出临时覆盖）
      const projectProfile = (styleProfileActive()) || (normalizeStyleProfile({}))
      const profileCitation = projectProfile && projectProfile.citation ? projectProfile.citation.style : ''
      let styleKey = profileCitation === 'apa' || S.data.project.citationStyle === 'apa' ? 'apa' : 'gb7714'
      let noteStyle = projectProfile && projectProfile.notes && projectProfile.notes.style === 'endnote' ? 'endnote' : 'footnote'
      // DOCX 排版：默认由项目导出格式驱动；取消勾选后退回旧三套模板（模板 + 自动目录 + 页码）
      // #8 应用设置 · 导出默认：是否按 Profile、旧模板、目录与页码默认值
      let docxUseProfile = appPref('exportUseProfile', true) !== false
      let profileChoice = '__project__'
      const prefTpl = appPref('exportTemplate', 'standard')
      let docxTemplate = ['standard', 'thesis', 'manuscript'].includes(prefTpl) ? prefTpl : 'standard'
      let docxToc = hasAppPref('exportToc') ? appPref('exportToc', true) === true : (projectProfile && projectProfile.layout ? projectProfile.layout.toc !== false : true)
      let docxPageNumbers = appPref('exportPageNumbers', true) !== false
      const profileForExport = () => {
        if (profileChoice === '__project__') return projectProfile
        try { return normalizeStyleProfile({ basedOn: profileChoice }) } catch { return projectProfile }
      }
      // P1：按历史版本导出（章节与参考文献都用该版本快照里冻结的内容）
      let versionId = ''
      let versionList = []
      const selected = new Set(hit ? subtreeIds(hit.node) : [])
      let focusId = null
      let issuesExpanded = false
      const versionLabel = () => { const v = versionList.find(x => x.id === versionId); return v ? (v.label || v.id) : versionId }
      let btnMd = null, btnDocx = null, btnPreview = null, btnWp = null
      // 上一次预览对应的「范围 + 样式」；变了就撤掉旧预览，免得照着旧内容导出新范围
      let previewKey = null
      const scopeKey = () => { const ids = idsFor(); return JSON.stringify([mode, ids ? [...ids].sort() : null, styleKey, noteStyle, versionId, docxUseProfile, profileChoice]) }
      const versionRow = h('div', { class: 'wd-form-row', style: { marginTop: '10px' } }, h('label', null, '版本'))
      const versionSel = h('select', { class: 'wd-input', 'aria-label': '导出哪个版本', style: { maxWidth: '420px' } }, h('option', { value: '' }, '当前文献库（最新稿件）'))
      versionRow.appendChild(versionSel)
      const seg = h('div', { class: 'wd-seg', role: 'group', 'aria-label': '导出范围' })
      const styleSeg = h('div', { class: 'wd-seg', role: 'group', 'aria-label': '引用样式' })
      const noteSeg = h('div', { class: 'wd-seg', role: 'group', 'aria-label': '注释导出方式' })
      const tplSeg = h('div', { class: 'wd-seg', role: 'group', 'aria-label': 'DOCX 排版模板' })
      const tplDesc = h('div', { class: 'wd-form-hint', style: { marginTop: '4px' } })
      const profileSel = h('select', { class: 'wd-input', dataset: { exportProfileSel: '1' }, 'aria-label': 'Word 排版导出格式', style: { maxWidth: '320px' } })
      profileSel.appendChild(h('option', { value: '__project__' }, `当前导出格式：${projectProfile.label || projectProfile.name || '未命名'}`))
      if (typeof STYLE_PRESETS !== 'undefined') {
        for (const pr of STYLE_PRESETS) profileSel.appendChild(h('option', { value: pr.id }, `临时使用预设：${pr.label}`))
      }
      profileSel.addEventListener('change', () => {
        profileChoice = profileSel.value || '__project__'
        const picked = profileForExport()
        const cite = picked && picked.citation ? picked.citation.style : ''
        styleKey = cite === 'apa' || (!cite && S.data.project.citationStyle === 'apa') ? 'apa' : 'gb7714'
        noteStyle = picked && picked.notes && picked.notes.style === 'endnote' ? 'endnote' : 'footnote'
        refresh()
      })
      const useProfileCb = h('input', { type: 'checkbox', checked: docxUseProfile, dataset: { exportUseProfile: '1' }, onChange: e => { docxUseProfile = !!e.target.checked; refresh() } })
      const profileRow = h('div', { class: 'wd-form-row', style: { marginTop: '10px' } },
        h('label', null, 'Word 导出格式'),
        h('div', { style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' } },
          h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: '5px', cursor: 'pointer' } }, useProfileCb, '按导出格式排版（推荐）'),
          profileSel,
        ),
        h('div', { class: 'wd-form-hint', style: { marginTop: '4px' } }, '勾选时字体 / 字号 / 行距 / 页边距 / 三线表 / 行号 / 匿名等全部由同一份导出格式驱动；导出前可先看「预览 Word 版式」。取消勾选可退回下方旧模板。'),
      )
      const tplRow = h('div', { class: 'wd-form-row', style: { marginTop: '10px' } }, h('label', null, 'Word 排版模板（旧模板）'), tplSeg, tplDesc)
      const tocCb = h('input', { type: 'checkbox', checked: docxToc, onChange: e => { docxToc = !!e.target.checked } })
      const pageCb = h('input', { type: 'checkbox', checked: docxPageNumbers, onChange: e => { docxPageNumbers = !!e.target.checked } })
      const list = h('div', { class: 'wd-pick-list', style: { maxHeight: '32vh', overflow: 'auto' } })
      const summary = h('div', { class: 'wd-form-hint', style: { marginTop: '8px' } })
      const issueBox = h('div', { class: 'wd-form-hint', style: { marginTop: '6px' } })
      const previewBox = h('div', { style: { marginTop: '8px' } })
      const idsFor = () => (mode === 'all' ? null : mode === 'current' ? (hit ? [hit.node.id] : null) : [...selected])
      const emptyScope = () => { const ids = idsFor(); return ids !== null && !ids.length }

      const refresh = () => {
        seg.replaceChildren()
        ;[['all', '全稿'], ['current', '当前章节'], ['selected', '所选章节']].forEach(([k, label]) => {
          seg.appendChild(h('button', {
            class: 'wd-seg-btn' + (mode === k && !versionId ? ' on' : ''),
            type: 'button',
            disabled: versionId ? true : (k === 'current' && !hit),
            title: versionId ? '按历史版本导出时固定导出该版本的整份快照' : undefined,
            'aria-pressed': mode === k && !versionId ? 'true' : 'false',
            onClick: () => { mode = k; refresh() },
          }, label))
        })
        styleSeg.replaceChildren()
        ;[['gb7714', 'GB/T 7714-2015'], ['apa', 'APA 7']].forEach(([k, label]) => {
          styleSeg.appendChild(h('button', {
            class: 'wd-seg-btn' + (styleKey === k ? ' on' : ''),
            type: 'button',
            'aria-pressed': styleKey === k ? 'true' : 'false',
            onClick: () => { styleKey = k; refresh() },
          }, label))
        })
        noteSeg.replaceChildren()
        ;[['footnote', '脚注'], ['endnote', '尾注']].forEach(([k, label]) => {
          noteSeg.appendChild(h('button', {
            class: 'wd-seg-btn' + (noteStyle === k ? ' on' : ''),
            type: 'button',
            'aria-pressed': noteStyle === k ? 'true' : 'false',
            onClick: () => { noteStyle = k; refresh() },
          }, label))
        })
        profileSel.value = profileChoice
        profileSel.disabled = !docxUseProfile
        tplRow.style.display = docxUseProfile ? 'none' : ''
        tplSeg.replaceChildren()
        ;[['standard', '标准文稿'], ['thesis', '学位论文'], ['manuscript', '投稿稿件']].forEach(([k, label]) => {
          tplSeg.appendChild(h('button', {
            class: 'wd-seg-btn' + (docxTemplate === k ? ' on' : ''),
            type: 'button',
            'aria-pressed': docxTemplate === k ? 'true' : 'false',
            onClick: () => { docxTemplate = k; refresh() },
          }, label))
        })
        tplDesc.textContent = ({
          standard: 'A4 · 页边距 2.54cm · 1.5 倍行距 · 正文宋体 12pt',
          thesis: 'A4 · 上下 2.54cm、左 3cm、右 2.5cm · 1.5 倍行距 · 正文小四宋体 + 首行缩进 2 字符 · 黑体标题',
          manuscript: 'A4 · 页边距 2.54cm · 2 倍行距 · 左对齐 · 正文宋体 / Times New Roman 12pt · 便于审稿批注',
        })[docxTemplate] || ''
        const ids = idsFor()
        const locked = mode !== 'selected'
        const curIds = hit ? new Set(subtreeIds(hit.node)) : new Set()
        list.replaceChildren()
        flatten(S.data.outline).forEach(({ node, depth }) => {
          const checked = ids === null ? true : mode === 'current' ? curIds.has(node.id) : selected.has(node.id)
          const partial = mode === 'selected' && !checked && subtreeIds(node).some(id => selected.has(id))
          const words = chapterWords(node)
          // 只有「所选章节」才需要复选框；整书 / 当前章节是固定范围，用勾号/空白标记代替一排不可点的禁用复选框。
          const cb = locked
            ? h('span', { class: 'wd-pick-mark' + (checked ? ' on' : ''), 'aria-hidden': 'true' }, checked ? '✓' : '')
            : h('input', {
                type: 'checkbox',
                checked,
                dataset: { id: node.id },
                'aria-label': `导出「${node.title || '未命名章节'}」`,
                ref: el => { el.indeterminate = partial },
                onChange: e => {
                  const own = subtreeIds(node)
                  if (e.target.checked) own.forEach(id => selected.add(id))
                  else own.forEach(id => selected.delete(id))
                  focusId = node.id
                  refresh()
                },
              })
          list.appendChild(h('label', { class: 'wd-pick-row' + (locked && !checked ? ' is-out' : ''), style: { paddingLeft: (6 + depth * 16) + 'px', cursor: locked ? 'default' : 'pointer' } },
            cb,
            h('span', { class: 'wd-pick-main' },
              h('span', { class: 'wd-pick-title' }, node.title || '未命名章节'),
              h('span', { class: 'wd-node-words', style: { marginLeft: '8px' } }, words ? `${words} 字` : '空白'),
            ),
          ))
        })
        if (focusId) {
          // 勾选后重绘会把复选框换掉，这里按 data-id 找回并还焦点（不依赖全局 CSS.escape）。
          // 焦点找回只是锦上添花，绝不能因为它抛错而跳过后面的摘要 / 引用检查 / 按钮状态刷新。
          try {
            const again = [...list.querySelectorAll('input[data-id]')].find(el => el.dataset.id === focusId)
            if (again) again.focus()
          } catch { /* ignore */ }
          focusId = null
        }
        const nodes = scopeChapters(ids)
        const flat = nodes ? flatten(nodes) : flatten(S.data.outline)
        // 「所选章节」一个都没勾时 scopeChapters 返回 null（整书），但导出按钮是禁用的，
        // 这里不能显示整书摘要，必须明说「请至少勾选一个章节」。
        if (versionId) {
          const snap = versionList.find(x => x.id === versionId)
          summary.textContent = `将按历史版本「${versionLabel()}」导出整份快照${snap && snap.chapterCount ? `（${snap.chapterCount} 个章节` : '（'}${snap && snap.wordCount ? ` · ${snap.wordCount} 字）` : '）'}；章节与参考文献都用该版本冻结的内容，不受之后 Zotero 元信息或正文修改影响`
          issueBox.replaceChildren()
        } else if (emptyScope() || (nodes && !nodes.length)) {
          summary.textContent = '请至少勾选一个章节。'
          issueBox.replaceChildren()
        } else {
          const pool = new Set(S.data.refs.filter(r => r && r.status !== 'missing').map(r => r.key))
          const keys = new Set()
          flat.forEach(({ node }) => {
            for (const m of String(node.draft || '').matchAll(/\[\[cite:([^\]]+)\]\]/g)) splitCiteKeys(m[1]).forEach(k => keys.add(k))
          })
          const cited = [...keys].filter(k => pool.has(k)).length
          const words = flat.reduce((sum, { node }) => sum + chapterWords(node), 0)
          summary.textContent = `将导出 ${flat.length} 个章节 · 约 ${words} 字 · 正文引用 ${cited} 篇文献（参考文献按导出范围重新编号）`
          const issues = clientIssues(nodes || S.data.outline)
          issueBox.replaceChildren()
          if (!issues.total) {
            issueBox.appendChild(h('div', null, '✓ 所选范围内没有发现引用问题'))
          } else {
            issueBox.appendChild(h('div', { style: { color: 'var(--wd-error)' } }, `⚠ 发现 ${issues.total} 处引用问题（缺失文献在正文中会显示为 [?缺失文献:键]）：`))
            const ul = h('ul', { style: { margin: '4px 0 0', paddingLeft: '18px' } })
            const shown = issuesExpanded ? issues.details : issues.details.slice(0, 4)
            shown.forEach(d => ul.appendChild(h('li', null, d)))
            issueBox.appendChild(ul)
            if (issues.details.length > 4) {
              issueBox.appendChild(h('button', { class: 'wd-linkbtn', type: 'button', style: { marginLeft: '0', marginTop: '2px' }, onClick: () => { issuesExpanded = !issuesExpanded; refresh() } }, issuesExpanded ? '收起引用问题' : `展开全部 ${issues.details.length} 处`))
            }
          }
        }
        const noScope = !versionId && emptyScope()
        if (btnMd) btnMd.disabled = noScope
        if (btnDocx) btnDocx.disabled = noScope
        if (btnPreview) btnPreview.disabled = noScope
        if (btnWp) btnWp.disabled = noScope
        if (previewKey !== null && previewKey !== scopeKey()) {
          previewKey = null
          previewBox.replaceChildren(h('div', { class: 'wd-form-hint' }, '范围或引用样式已变化，上次预览已失效，请重新点击「预览 Markdown」。'))
        }
      }

      btnPreview = h('button', { class: 'wd-btn wd-btn-sm', type: 'button', onClick: async () => {
        if (!versionId && emptyScope()) return
        const key = scopeKey()
        btnPreview.disabled = true
        previewBox.replaceChildren(h('div', { class: 'wd-form-hint' }, '正在生成预览…'))
        try {
          try { await flushSave() } catch { /* ignore */ }
          const r = await requestExport({ format: 'md', chapterIds: versionId ? null : idsFor(), styleKey, noteStyle, versionId: versionId || undefined })
          if (scopeKey() !== key) {
            // 请求在途时范围 / 样式又变了：这份预览已经不对应现在的导出内容
            previewBox.replaceChildren(h('div', { class: 'wd-form-hint' }, '范围或引用样式已变化，上次预览已失效，请重新点击「预览 Markdown」。'))
            return
          }
          previewKey = key
          const previewChildren = [
            h('div', { class: 'wd-form-hint', style: { marginBottom: '4px' } }, `预览（未下载）· ${r.filename} · 参考文献 ${r.referenceCount} 条 · 章节 ${r.chapterCount || 0} · 约 ${r.wordCount || 0} 字`),
          ]
          if (r.warnings && r.warnings.length) {
            previewChildren.push(h('div', { class: 'wd-form-hint', style: { marginBottom: '4px', color: 'var(--wd-warn)' } },
              h('div', { style: { fontWeight: 600 } }, `导出检查提醒（${r.warnings.length}）`),
              h('ul', { style: { margin: '3px 0 0', paddingLeft: '18px' } }, r.warnings.map(w => h('li', null, w)))))
          }
          previewChildren.push(h('pre', { class: 'wd-filepre', style: { maxHeight: '30vh' } }, r.markdown))
          previewBox.replaceChildren(...previewChildren)
        } catch (e) {
          previewBox.replaceChildren(h('div', { class: 'wd-err-text' }, '预览失败：' + e.message))
        } finally { btnPreview.disabled = !versionId && emptyScope() }
      } }, '预览 Markdown')

      btnWp = h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { previewWordLayout: '1' }, onClick: async () => {
        if (!versionId && emptyScope()) return
        btnWp.disabled = true
        try {
          try { await flushSave() } catch { /* ignore */ }
          const r = await api(`/projects/${S.data.project.id}/export/layout-preview`, {
            method: 'POST',
            body: {
              chapterIds: versionId ? null : idsFor(), styleKey, noteStyle,
              styleProfile: docxUseProfile ? profileForExport() : projectProfile,
            },
          })
          openWordLayoutPreviewModal(r)
        } catch (e) {
          toast('Word 版式预览失败：' + ((e && e.message) || '未知错误'), 'err')
        } finally { btnWp.disabled = !versionId && emptyScope() }
      } }, ic('eye', 12), '预览 Word 版式')

      const doExport = async format => {
        if (!versionId && emptyScope()) return
        const layout = format !== 'docx' ? undefined
          : docxUseProfile ? { styleProfile: profileForExport(), toc: docxToc, pageNumbers: docxPageNumbers }
          : { template: docxTemplate, toc: docxToc, pageNumbers: docxPageNumbers }
        const ok = await runExport({ format, chapterIds: versionId ? null : idsFor(), styleKey, noteStyle, versionId: versionId || undefined, layout })
        if (ok) closeModal()
      }

      versionSel.addEventListener('change', () => { versionId = versionSel.value || ''; focusId = null; previewBox.replaceChildren(); previewKey = null; refresh() })
      // 版本列表按需取；失败不影响当前文献库导出
      api(`/projects/${S.data.project.id}/versions`).then(r => {
        versionList = Array.isArray(r && r.versions) ? r.versions : []
        versionSel.replaceChildren(h('option', { value: '' }, '当前文献库（最新稿件）'))
        versionList.forEach(v => {
          const when = String(v.createdAt || '').slice(0, 16).replace('T', ' ')
          const meta = [when, v.chapterCount ? `${v.chapterCount} 节` : '', v.wordCount ? `${v.wordCount} 字` : ''].filter(Boolean).join(' · ')
          versionSel.appendChild(h('option', { value: v.id }, `${v.label || v.id}${meta ? '（' + meta + '）' : ''}`))
        })
        versionSel.value = versionId
      }).catch(() => { /* 版本列表不可用时保持“当前文献库” */ })
      const importInput = h('input', {
        type: 'file', accept: '.md,.markdown,.docx', style: { display: 'none' }, 'aria-hidden': 'true', tabIndex: '-1',
        onChange: e => { const f = e.target.files && e.target.files[0]; e.target.value = ''; analyzeImportFile(f) },
      })
      const importBtn = h('button', { class: 'wd-btn', type: 'button', title: '把导出的 Markdown / Word 文件在外部修改后的内容导回来，逐块合并并生成新版本', onClick: () => importInput.click() }, ic('upload', 13), '导入外部修改…')
      const footer = [
        h('span', { class: 'wd-form-hint', style: { marginRight: 'auto' } }, '引用样式与 Word 导出格式只影响本次导出（项目默认在 设置 → 当前项目 → 导出格式 保存）；外部改过的文件可从这里导回。'),
        importBtn,
        h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, '取消'),
        h('button', { class: 'wd-btn' + (defaultFormat === 'docx' ? ' wd-btn-primary' : ''), type: 'button', dataset: { exportDefaultFormat: defaultFormat }, ref: el => { btnDocx = el }, onClick: () => doExport('docx') }, ic('download', 13), '导出 Word'),
        h('button', { class: 'wd-btn' + (defaultFormat === 'md' ? ' wd-btn-primary' : ''), type: 'button', dataset: { exportDefaultFormat: defaultFormat }, ref: el => { btnMd = el }, onClick: () => doExport('md') }, ic('download', 13), '导出 Markdown'),
      ]
      refresh()
      showModal({
        title: '导出',
        width: 720,
        content: h('div', null,
          versionRow,
          h('div', { class: 'wd-form-row', style: { marginTop: '10px' } }, h('label', null, '范围'), seg),
          list,
          h('div', { class: 'wd-form-row', style: { marginTop: '10px' } }, h('label', null, '引用样式'), styleSeg),
          h('div', { class: 'wd-form-row', style: { marginTop: '10px' } }, h('label', null, '注释导出'), noteSeg),
          profileRow,
          tplRow,
          h('div', { class: 'wd-form-checkline', style: { display: 'flex', alignItems: 'center', gap: '14px', marginTop: '6px', fontSize: '12px', color: 'var(--wd-text2)' } },
            h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: '5px', cursor: 'pointer' } }, tocCb, '自动目录（Word 中右键目录 →「更新域」生成页码）'),
            h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: '5px', cursor: 'pointer' } }, pageCb, '页脚页码'),
            h('span', { style: { opacity: .7 } }, '仅影响 Word 导出'),
          ),
          summary,
          issueBox,
          h('div', { style: { marginTop: '8px', display: 'flex', gap: '8px', flexWrap: 'wrap' } }, btnPreview, btnWp),
          previewBox,
          importInput,
        ),
        footer,
      })
      // 初始焦点落在当前生效的范围按钮上（按应用设置默认范围 / 「导出当前章节 / 所选章节」入口进来时不该停在「整书」）
      const activeScope = seg.querySelector('.wd-seg-btn.on')
      if (activeScope) { try { activeScope.focus({ preventScroll: true }) } catch { /* ignore */ } }
    }
