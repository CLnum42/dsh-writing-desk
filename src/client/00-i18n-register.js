    /* 把 shared/i18n-en.js 的英文词典显式登记进 i18n 运行时（客户端唯一登记入口）。
       shared/i18n.js 只读已登记的词典，不再探测兄弟文件的全局变量；Node 测试自行登记。 */
    registerLocaleDict('en', I18N_EN)
    registerLocalePatterns('en', I18N_EN_PATTERNS)
