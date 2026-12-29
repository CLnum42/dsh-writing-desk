/* ───────────────────────── P0-3 修订清单核心：稳定指纹、状态读写与持久化 API ─────────────────────────
     * 指纹与记录规范化来自 src/shared/review-checklist.js（客户端 / 服务端共用）。
     * 本模块只做「当前检查问题 → 修订条目」的字段映射与状态写入，不直接刷新界面；
     * 调用方传 opts.onChanged 在写入成功后重绘自己的区块 / 行内标记。 */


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
        categoryLabel: buildRevisionAcademicCategoryLabel(group),
        severity: raw.severity || 'info',
        status: revisionStatusOfAcademic(raw),
      }
    }

    function revisionRecordOfLint(it) {
      const raw = it || {}
      const canonical = revisionCanonicalOfLint(raw)
      const cat = raw.category || 'typo'
      const catLabel = buildRevisionLintCategoryLabel(raw, cat)
      const rt = buildRevisionLintRecordText(raw)
      return {
        fingerprint: revisionFingerprint(canonical),
        source: 'text-lint',
        ruleId: canonical.ruleId,
        chapterId: canonical.chapterId,
        quote: canonical.quote,
        title: rt.title,
        detail: rt.detail,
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
      const ct = buildRevisionCitationRecordText(raw)
      const canonical = revisionCanonicalOfCitation(raw)
      return {
        fingerprint: revisionFingerprint(canonical),
        source: 'citation',
        ruleId: canonical.ruleId,
        chapterId: canonical.chapterId,
        quote: canonical.quote,
        title: ct.title,
        detail: ct.detail,
        chapterTitle: String(raw.chapterTitle || ''),
        category: 'citation',
        categoryLabel: ct.categoryLabel,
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
      if (projectIsArchived()) { toast(tr('review.projectArchivedReadOnlyUnarchive'), 'warn'); return null }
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
          toast(status === 'ignored' ? tr('review.ignoredWillNotBeFlagged') : status === 'resolved' ? tr('review.markedAsResolved') : tr('review.restoredOpen'))
        }
        return S.data.reviewList
      } catch (e) {
        toast(tr('review.failedSaveRevisionStatus', { v1: (((e && e.message) || String(e))) }), 'err')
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