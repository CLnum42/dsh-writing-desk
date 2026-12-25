/* ───────────────────────── P0-3 修订清单核心：稳定指纹、状态读写与持久化 API ─────────────────────────
     * 指纹与记录规范化来自 src/shared/review-checklist.js（客户端 / 服务端共用）。
     * 本模块只做「当前检查问题 → 修订条目」的字段映射与状态写入，不直接刷新界面；
     * 调用方传 opts.onChanged 在写入成功后重绘自己的区块 / 行内标记。 */

    const REVISION_ACADEMIC_GROUP_LABELS = {
      structure: '结构与篇幅',
      citations: '引文与参考文献',
      format: '格式与规范',
      language: '文字与用词',
      submission: '投稿清单',
    }

    function revisionCanonicalOfAcademic(it) {
      const raw = it || {}
      const title = String(raw.title || '').replace(/（[^（）]*\d[^（）]*）\s*$/, '').trim()
      return {
        ruleId: `academic:${raw.ruleId || ''}`,
        chapterId: raw.chapterId || '',
        quote: `${raw.location || ''}|${raw.chapterTitle || ''}|${title}`,
      }
    }

    function revisionCanonicalOfLint(it) {
      const raw = it || {}
      return {
        ruleId: `text-lint:${raw.category || ''}:${raw.problem || ''}`,
        chapterId: raw.chapterId || '',
        quote: String(raw.quote || raw.match || ''),
      }
    }

    function revisionCanonicalOfCitation(it) {
      const raw = it || {}
      return {
        ruleId: `citation:${raw.reason || ''}`,
        chapterId: raw.chapterId || '',
        quote: `${raw.key || ''}|${raw.chapterTitle || ''}`,
      }
    }

    function revisionFingerprintOfAcademic(it) { return revisionFingerprint(revisionCanonicalOfAcademic(it)) }
    function revisionFingerprintOfLint(it) { return revisionFingerprint(revisionCanonicalOfLint(it)) }
    function revisionFingerprintOfCitation(it) { return revisionFingerprint(revisionCanonicalOfCitation(it)) }

    function revisionStatusOfFingerprint(fp) {
      return reviewStatusOf(S.data.reviewList, fp)
    }
    function revisionStatusOfAcademic(it) { return revisionStatusOfFingerprint(revisionFingerprintOfAcademic(it)) }
    function revisionStatusOfLint(it) { return revisionStatusOfFingerprint(revisionFingerprintOfLint(it)) }
    function revisionStatusOfCitation(it) { return revisionStatusOfFingerprint(revisionFingerprintOfCitation(it)) }
    function revisionIsHandledStatus(status) { return status === 'ignored' || status === 'resolved' }

    function revisionRecordOfAcademic(it) {
      const raw = it || {}
      const canonical = revisionCanonicalOfAcademic(raw)
      const group = raw.group || 'general'
      return {
        fingerprint: revisionFingerprint(canonical),
        source: 'academic',
        ruleId: canonical.ruleId,
        chapterId: canonical.chapterId,
        quote: canonical.quote,
        title: String(raw.title || ''),
        detail: String(raw.detail || ''),
        chapterTitle: String(raw.chapterTitle || ''),
        category: `academic.${group}`,
        categoryLabel: `规范 · ${REVISION_ACADEMIC_GROUP_LABELS[group] || group}`,
        severity: raw.severity || 'info',
        status: revisionStatusOfAcademic(raw),
      }
    }

    function revisionRecordOfLint(it) {
      const raw = it || {}
      const canonical = revisionCanonicalOfLint(raw)
      const cat = raw.category || 'typo'
      const catLabel = raw.categoryLabel || (typeof TEXT_HEALTH_CATEGORY_LABELS === 'object' && TEXT_HEALTH_CATEGORY_LABELS[cat]) || '文字体检'
      return {
        fingerprint: revisionFingerprint(canonical),
        source: 'text-lint',
        ruleId: canonical.ruleId,
        chapterId: canonical.chapterId,
        quote: canonical.quote,
        title: String(raw.problem || `文字体检：${raw.match || ''}`),
        detail: raw.suggestion ? `建议：${raw.suggestion}` : (raw.match ? `原文：「${raw.match}」` : ''),
        chapterTitle: String(raw.chapterTitle || ''),
        category: `lint.${cat}`,
        categoryLabel: catLabel,
        severity: 'info',
        status: revisionStatusOfLint(raw),
        match: raw.match || '',
      }
    }

    function revisionRecordOfCitation(it) {
      const raw = it || {}
      const canonical = revisionCanonicalOfCitation(raw)
      return {
        fingerprint: revisionFingerprint(canonical),
        source: 'citation',
        ruleId: canonical.ruleId,
        chapterId: canonical.chapterId,
        quote: canonical.quote,
        title: String(raw.text || `引用问题：${raw.key || ''}`),
        detail: raw.reason === 'missing'
          ? '文献池中没有这个引用键，请补充文献或改正正文引用键。'
          : '这条文献未分配给本章，可调整本节可引范围，或忽略本条。',
        chapterTitle: String(raw.chapterTitle || ''),
        category: 'citation',
        categoryLabel: '引用检查',
        severity: raw.reason === 'missing' ? 'warn' : 'info',
        status: revisionStatusOfCitation(raw),
        key: raw.key || '',
        reason: raw.reason || '',
      }
    }

    async function revisionSetItemStatus(item, status, opts = {}) {
      const pid = S.data.project && S.data.project.id
      if (!pid || !item || !isValidRevisionFingerprint(item.fingerprint)) return null
      if (!['pending', 'ignored', 'resolved'].includes(status)) return null
      if (projectIsArchived()) { toast('项目已归档，当前为只读；取消归档后才能修改修订清单', 'warn'); return null }
      const body = {
        status,
        source: item.source || 'academic',
        ruleId: item.ruleId || '',
        chapterId: item.chapterId || '',
        quote: item.quote || '',
        title: item.title || '',
        detail: item.detail || '',
        chapterTitle: item.chapterTitle || '',
        category: item.category || '',
        categoryLabel: item.categoryLabel || '',
        severity: item.severity || 'info',
      }
      try {
        const r = await api(`/projects/${pid}/review-list/${item.fingerprint}`, { method: 'PATCH', body })
        if (!S.data.project || S.data.project.id !== pid) return null
        if (r && r.reviewList) S.data.reviewList = normalizeReviewList(r.reviewList)
        if (opts && typeof opts.onChanged === 'function') {
          try { opts.onChanged(status) } catch { /* 重绘失败不影响已保存状态 */ }
        }
        if (!opts || opts.silent !== true) {
          toast(status === 'ignored' ? '已忽略，不再重复报警' : status === 'resolved' ? '已标记为已解决' : '已恢复为未处理')
        }
        return S.data.reviewList
      } catch (e) {
        toast('保存修订状态失败：' + ((e && e.message) || String(e)), 'err')
        return null
      }
    }

    function revisionSetAcademicStatus(it, status, opts = {}) {
      return revisionSetItemStatus(revisionRecordOfAcademic(it), status, opts)
    }
    function revisionSetLintStatus(it, status, opts = {}) {
      return revisionSetItemStatus(revisionRecordOfLint(it), status, opts)
    }
    function revisionSetCitationStatus(it, status, opts = {}) {
      return revisionSetItemStatus(revisionRecordOfCitation(it), status, opts)
    }

    /** 项目里已保存的状态记录列表（用于计算「原文已变，待复核」的孤儿条目）。 */
    function revisionStoredRecords() {
      const items = S.data.reviewList && S.data.reviewList.items && typeof S.data.reviewList.items === 'object' ? S.data.reviewList.items : {}
      return Object.values(items).filter(Boolean)
    }