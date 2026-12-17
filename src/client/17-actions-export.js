    /* ───────────────────────── actions: export ───────────────────────── */

    function clientIssues() {
      const pool = new Set(S.refs.map(r => r.key))
      let missing = 0, unassigned = 0
      const details = []
      const re = /\[\[cite:([^\]]+)\]\]/g
      for (const { node } of flatten(S.outline)) {
        const draft = String(node.draft || '')
        let m
        re.lastIndex = 0
        while ((m = re.exec(draft))) {
          for (const key of splitCiteKeys(m[1])) {
            if (!pool.has(key)) { missing++; details.push(`「${node.title}」引用了不在文献池中的键 ${key}`) }
            else if (node.refKeys?.length && !node.refKeys.includes(key)) { unassigned++; details.push(`「${node.title}」引用了未分配给本章的文献 ${key}`) }
          }
        }
      }
      return { missing, unassigned, total: missing + unassigned, details }
    }

    function downloadBlob(blob, filename) {
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = filename || 'download'
      a.style.display = 'none'
      document.body.appendChild(a)
      a.click()
      setTimeout(() => { a.remove(); URL.revokeObjectURL(url) }, 4000)
    }

    async function exportProject(format) {
      if (!S.project) return
      try { await flushSave() } catch { /* ignore */ }
      const issues = clientIssues()
      if (issues.total > 0) {
        const ok = await confirmDialog({
          title: '引用检查提醒',
          message: `发现 ${issues.total} 处引用问题：\n${issues.details.slice(0, 8).join('\n')}${issues.details.length > 8 ? '\n…' : ''}\n\n仍要继续导出吗？（缺失文献会在正文中显示为 [?缺失文献:键]）`,
          confirmText: '仍然导出',
        })
        if (!ok) return
      }
      toast(format === 'docx' ? '正在生成 Word 文档…' : '正在生成 Markdown…')
      try {
        const res = await fetch(BASE + `/projects/${S.project.id}/export`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ format }),
          credentials: 'same-origin',
        })
        if (!res.ok) {
          let msg = ''
          try { const j = await res.json(); msg = j.error || '' } catch { /* ignore */ }
          throw new Error(msg || `导出失败（HTTP ${res.status}）`)
        }
        if (format === 'md') {
          const r = await res.json()
          downloadBlob(new Blob([r.markdown], { type: 'text/markdown;charset=utf-8' }), r.filename || `${S.project.name}.md`)
          if (r.warnings?.length) toast(r.warnings[0], 'warn')
          toast(`已导出 Markdown（${r.referenceCount || 0} 条参考文献）`)
        } else {
          const blob = await res.blob()
          const fnRaw = res.headers.get('x-writing-desk-filename')
          const filename = fnRaw ? decodeURIComponent(fnRaw) : `${S.project.name}.docx`
          downloadBlob(blob, filename)
          const warnRaw = res.headers.get('x-writing-desk-warnings')
          if (warnRaw) {
            try { const w = JSON.parse(decodeURIComponent(warnRaw)); if (w.length) toast(w[0], 'warn') } catch { /* ignore */ }
          }
          toast('已导出 Word 文档')
        }
      } catch (e) { toast('导出失败：' + e.message, 'err') }
    }
