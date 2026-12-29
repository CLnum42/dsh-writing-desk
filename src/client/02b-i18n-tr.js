    /* ───────────────────────── 多语言：客户端辅助 ─────────────────────────
     * tr() = 共享运行时 t() 的别名（避免与各模块局部变量 t 重名），仅接受点分语义 key。
     */
    function tr(key, vars, ctx) {
      return t(key, vars, ctx)
    }

    /** 无宿主语言服务时（如独立测试）按浏览器语言推导回退界面语言（'zh-CN' | 'en'）。 */
    /** 当前项目写作语言是否为英文（与界面语言独立；用于单位、图表题注、导出等随写作语言变化的文案）。 */
    function writingLanguageIsEnglish() {
      try { return !!(S.data && S.data.project && S.data.project.language === 'en') } catch { return false }
    }

    /** 项目字数/词数文案：中文项目按「字 / characters」，英文项目按「词 / words」，并与界面语言一起本地化。 */
    const WRITING_COUNT_KEYS = {
      written: ['outline.writtenChars', 'outline.writtenWords'],
      manuscript: ['outline.manuscriptCharsSectionsHaveBody', 'outline.manuscriptWordsSectionsHaveBody'],
      short: ['outline.wordsChars', 'outline.words'],
      exportWord: ['export.wordsChars', 'export.words'],
      exporting: ['export.exportingSectionsAboutCharsReferences', 'export.exportingSectionsAboutWordsReferences'],
      preview: ['export.previewNotDownloadedReferencesSectionsChars', 'export.previewNotDownloadedReferencesSections'],
      checked: ['review.checkedSectionsBodyTextChars', 'review.checkedSectionsBodyTextWords'],
      reviewWord: ['review.wordsChars', 'review.words'],
      manuscriptTotal: ['review.wordsManuscriptChars', 'review.wordsManuscript'],
      wordsSections: ['review.wordsSectionsChars', 'review.wordsSections'],
      versionSections: ['version.sectionsChars', 'version.sectionsWords'],
      metaSuffix: ['editor.metaWordsSuffixChars', 'editor.metaWordsSuffix'],
      editorShort: ['editor.wordsCountShortChars', 'editor.wordsCountShort'],
      targetProgress: ['editor.wordTargetProgressChars', 'editor.wordTargetProgress'],
      versionWords: ['version.wordsChars', 'version.words'],
      versionDelta: ['version.deltaWordsChars', 'version.deltaWords'],
      statsWords: ['wstats.wordsChars', 'wstats.words'],
      statsWords2: ['wstats.words2Chars', 'wstats.words2'],
      sessionMinus: ['wstats.words3Chars', 'wstats.words3'],
      sessionPlus: ['wstats.words4Chars', 'wstats.words4'],
      boardWords: ['board.wordsChars', 'board.words'],
      selectedCount: ['editor.selectedWordsCountChars', 'editor.selectedWordsCount'],
      editorUnit: ['editor.wordsChars', 'editor.words'],
      homeCard: ['home.cardMetaChars', 'home.cardMeta'],
      homeToday: ['home.todayWordsChars', 'home.todayWords'],
      statsBestDay: ['wstats.bestDayWordsChars', 'wstats.bestDayWords'],
      statsChartAria: ['wstats.dailyWordCountBarChartChars', 'wstats.dailyWordCountBarChart'],
      statsDay: ['wstats.dayCellTitleChars', 'wstats.dayCellTitle'],
      planPastWords: ['wstats.daysPastPlannedFinishWordsChars', 'wstats.daysPastPlannedFinishWords'],
      planWordsLeft: ['wstats.daysPlannedFinishWordsLeftChars', 'wstats.daysPlannedFinishWordsLeft'],
      planToday: ['wstats.plannedFinishTodayWordsLeftChars', 'wstats.plannedFinishTodayWordsLeft'],
      statsGoal: ['wstats.goalWordsChars', 'wstats.goalWords'],
      statsLast30: ['wstats.last30DaysWordsWrittenChars', 'wstats.last30DaysWordsWritten'],
      statsWordDist: ['wstats.sectionWordDistributionChars', 'wstats.sectionWordDistribution'],
      statsSessionHint: ['wstats.sessionTimeWordCountSinceChars', 'wstats.sessionTimeWordCountSince'],
      statsToday: ['wstats.todayWordsChars', 'wstats.todayWords'],
    }

    function writingCountTextFor(language, kind, vars) {
      const pair = WRITING_COUNT_KEYS[kind] || WRITING_COUNT_KEYS.short
      return tr(language === 'en' ? pair[1] : pair[0], vars)
    }

    function writingCountText(kind, vars) {
      return writingCountTextFor(writingLanguageIsEnglish() ? 'en' : 'zh', kind, vars)
    }

    function browserFallbackLocale() {
      try {
        const nav = (typeof navigator !== 'undefined' && ((navigator.languages && navigator.languages[0]) || navigator.language)) || ''
        return /^zh\b/i.test(nav) ? 'zh-CN' : 'en'
      } catch { return 'en' }
    }
