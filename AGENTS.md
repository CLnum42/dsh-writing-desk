# AGENTS.md

> 写给在这个仓库里动手的 AI agent。这里是**行为边界**，不是架构说明书——规则背后的原因与现状见 `docs/架构与实现现状.md`。
> 红线与文档冲突时以本文为准；需要放宽某条红线时，先改本文并写明理由，再改代码。

## 一眼看清

- 一个 DSH 写作台插件：`index.js` 只做装配，`client.js` 是构建产物。
- 服务端链路：`index.js` → `src/router.js`（路由表）→ `src/api/*`（处理器）→ `src/*`（领域服务）→ `src/store.js`（持久化）→ `~/.dsh/writing-desk`。
- 客户端：`src/shared/*`（纯函数）与 `src/client/*`（按文件名序号拼接）共用一个闭包，构建为 `client.js`。
- 富文本：ProseMirror 源码在 `src/editor/`，经 esbuild 打包为 `client.js` 内的 `__WD_RICH_EDITOR__`。

## 红线

### 分层

- 路由处理器只做参数校验与响应写出，业务下沉到服务层（体量上限见「体量与死代码」）。
- 处理器与领域服务不直接对项目目录调 `fs`、不自行拼项目路径；文件读写走 `store` 的方法，写入走 `store.withProject`。
- 依赖单向：`api → 服务 → store`。通用工具与 `src/shared` 不得反向依赖业务模块；被多方用到的常量与纯函数下沉到叶子模块。
- `src/shared` 是服务端与客户端共用的纯函数：不 re-export、不碰 `node:*` / `window` / `document` / `process.env`；只允许 `import { ... } from './同目录模块.js'` 形式的同目录单行具名导入（拼接时剥离）。

### 耦合

- 服务端模块之间不得 import 成环；客户端逻辑模块（按原逻辑文件名合并拆分文件）之间函数调用不得成环，也不得跨文件重名顶层函数（护栏 `scripts/architecture-guard-test.mjs`）。
- 不新增隐式的跨文件全局：不用 `typeof X === 'function'` 探测别的文件，不往 `window` 挂标记，不在模块加载时注册全局监听。
- 进程级缓存必须带作用域键与容量上限；跨请求状态不放在模块级变量里。
- 服务端模块级可变状态只允许两处：`store` 的项目写队列与 `ai-tasks` 的异步任务上下文。新增前先说明为什么不能放进请求参数。

### 客户端状态

- 状态只住 `S.data` / `S.ui` / `S.transient` / `S.cache` 四组，字段先登记（`scripts/client-state-test.mjs`）。
- 不新增模块级 `let / var` 承载界面状态；弹窗、缓存、局部刷新回调也归 `S`。
- 不跨文件直接写 `S.data.outline` / `S.data.notes`；走动作函数与 `markOutlineSynced` 等既有入口。
- 渲染层（`src/client/19*`）不调 `api(...)`、不改写 `S.data`；接口调用放在 08–18 动作层。

### 多语言与界面文案

- **新代码 / 已迁业务域一律用点分语义 key**：`tr('domain.key', { n })`（如 `tr('shell.brand')`、`tr('home.cardMeta', { count, words, updated })`），词条同步写进对应的按域资源文件 `src/locales/zh-<domain>.js` 与 `en-<domain>.js`（如 `zh-core.js` / `en-core.js`、`zh-home.js` / `en-home.js`、`zh-settings.js` / `en-settings.js`、`zh-settings-git.js` / `en-settings-git.js` 及 `lib-ref` / `lib-material` / `lib-import` / `lib-note` / `lib-library` / `lib-detail`、`outline`、`board`、`editor`、`rich`、`review`、`export`、`version`、`ai`、`aiw`、`awsp`、`aichat` 等子域文件；同域中英文文件 key 集合必须一致、跨文件不得重名，key 命名 `<domain>.<camelCase>`，单文件 ≤500 行，新增子域文件须同步 `00-i18n-register.js`；`i18n-locales-test.mjs` 自动扫描加载全部 `zh-*.js`/`en-*.js`）。禁止在已迁代码里再写 `tr('中文原文')`。
- **枚举与常量表不提前 `tr()`**：模块加载时求值的常量表（选项组、搜索索引、严重度 / 动作标签映射）存 `labelKey` 或 `*_KEYS` 字符串并在渲染/搜索时调 `tr()`，**禁止在模块顶层常量表（含对象字面量内联映射）直接调用 `tr()`**（会把启动语言冻结到切换语言之后）；下拉框 `option` 的持久化枚举 `value`（如 `docKind` 的中文枚举值）保持原字面量，只翻译显示标签，也不得把 `tr()` 放进 `.includes()` / 相等比较等逻辑判断；消费 `labelKey` 结构的每一处渲染 / 菜单函数都要同步改读 `labelKey` 并调 `tr()`，防漏改出现空标签。写入文档或持久化数据的标识（如默认章名 `defaultNewChapterTitle`、交叉引用标签 `xrefChapterLabel` / `xrefTableLabel`）保持固定中文，不随界面语言 `tr()`；仅翻译其界面标签与提示。
- **语言资源文件是纯数据**：`src/locales/*.js` 只 `export const` 扁平对象（不写 import / 函数 / 正则 / `window` / `process`），由 `scripts/shared-source.mjs` 拼进客户端闭包（`src/shared` 之后、`src/client` 之前），并在 `00-i18n-register.js` 调 `registerLocaleMessages` 登记。
- **AI 写作共享注册表与模型提示词固定中文**：`src/shared/writing-ai-actions.js` 的 `ACTIONS.label` / `instruction` / `WRITING_AI_APPLY_LABELS`、`AI_REVISE_PRESET_INSTRUCTIONS`、`AIW_NO_CITE_INSTRUCTION` 以及 `src/shared/ai-revision-prompts.js` 的指令构造函数是模型提示词或服务端校验依据，禁止改值或随界面语言翻译；客户端按钮与选项标签用 `15d` 的 `WRITING_AI_ACTION_LABEL_KEYS` / `WRITING_AI_APPLY_LABEL_KEYS` 与 `15` 的 `AI_REVISE_PRESET_LABEL_KEYS` 映射后调 `tr()`。仅被动态 `tr(MAP[id])` 消费的 key 映射表须定义在客户端文件（死键引用扫描只覆盖 `src/client` 与 `src/editor`，不扫 `src/shared`）。
- **`src/editor` 不直接 import `src/shared/i18n.js`**：编辑器经 esbuild 打成独立 IIFE，直接 import 会打包出第二份独立的 `semanticDicts` 状态副本。编辑器内嵌文案一律走 `src/editor/i18n-bridge.js` 的 `etr(key, vars, zhFallback)`（词条前缀 `rich.ed.*` 或 `editor.*` / `rich.*`），由主闭包在 `richEditorRuntime()` 里幂等调用 `setEditorTranslator(tr)` 注入；模型提示词与写入正文的持久化标识保持固定中文，不随 `tr()` 翻译。
- **复数与数字用 ICU 子集**：`{name}` 传字符串原样插入；`{n, plural, =0 {…} one {# section} other {# sections}}` 与 `{words, number}` 传**原始数值**（ICU 负责千分位与单复数）；`{x, select, a {…} other {…}}` 枚举分支；plural / select 必须带 `other`。英文缩写撇号（`Don't`）直接写，不双写。新键不再用 `_one / _other` 后缀或依赖 `polishEn` 改词尾。
- **缺词回退英文，不回退中文**：`t()` 对语义 key 查当前语言词典 → 回退 `en`（按英文规则格式化复数）→ 都没有则记 `missingKeys` 并返回 key 本身。
- **界面语言偏好三档**：`appPrefs.uiLanguage` = `'auto'`（默认，跟随宿主 `ctx.locale.getSnapshot().active`，宿主非中文语言统一显示英文）| `'zh-CN'` | `'en'`；已有持久化的 `'zh-CN' / 'en'` 原样保留。切换唯一入口 `setUiLanguage()`；覆盖只改写作台，**严禁调用宿主 `setLocale`**（不改宿主持久化 `locale.preference`）。语义词典经 `ctx.locale.register('writingDesk', locale, dict)` 注册（先注销旧 disposer 再注册），侧栏标签用 `label: () => tr('shell.brand')` 函数形式联动宿主。
- **存量过渡域**：未迁业务域暂保留中文原文 key 的 `tr('中文')` / `tn()`、`I18N_EN`（只放 `src/shared/i18n-en.js`）+ `I18N_EN_PATTERNS`（只放 `src/shared/i18n-en-patterns.js`）与展示层兜底 `applyI18nDom()`；新写文案也要按上面规则走语义 key，不再给旧路径加负担。已完成迁移的文件（见《架构与实现现状》多语言小节清单）不得再写 `tr('中文原文')`（`legacyTrRe` 门禁），其中标注不依赖 DOM 替换的新迁文件还禁止出现 `applyI18nDom(` 调用，不得依赖 `applyI18nDom()` 才能显示英文，其 `scanUiStrings` 与全量中文字面量扫描 `findResidualChineseLiterals`（排除 `keywords`/`nativeName`/稳定枚举 `value` 属性、对象键、`===`/`case` 枚举比对值与 `.includes()`/`.indexOf()` 等枚举匹配参数，同时禁止英文词条混入汉字或全角标点）结果必须为 0（`i18n-locales-test.mjs` 硬门禁），且界面文案扫描只减不增的 `scanUiStrings` 基线不能代替全量清零。隔离 `new Function` 单测沙箱引用含 `tr()` 的模块时须显式传入 `tr`（可用 `scripts/i18n-zh-test-util.mjs` 的 `trZh` 断言中文输出）。
- 禁止在 UI 位置拼接未翻译中文片段（如 `'前缀 ' + x`、含中文静态片段的模板字符串）；确需多段拼接时各段先 `tr()` 且拼接符本身不夹中文（优先整句带占位符）。语言选择器等需保留原生名称（`简体中文` / `English`）的下拉框加 `wd-no-i18n` 类。
- 存量未显式语义 `tr()` 的裸串与拼接登记在 `scripts/i18n-ui-baseline.json`，只减不增、不留过期项（清理后运行 `node scripts/i18n-ui-guard-test.mjs --write-baseline` 收缩）；由 `scripts/i18n-ui-guard-test.mjs` 与 `scripts/i18n-locales-test.mjs`（均已接入 `npm test`）强制。

### 体量与死代码

- 服务端模块 ≤ 500 行（`store.js` 组合层 ≤ 600 行）；`src/api` 处理器 ≤ 60 行；客户端非样式文件 ≤ 600 行；`src/editor/index.js` ≤ 1,000 行。到线即拆，拆时不改行为。
- 不再被调用的导出、函数、字段随改动删除；不留「兼容旧调用点」的空壳。
- 过期字段只读不写：读到旧数据时迁移后丢弃，不再回写。
- 重构以行为等价为前提：参数默认值必须等于原实现，审计确认的差异点逐项保留并作为验收项；不借去重顺手改提示词、错误文案或并发语义。

### 内容写回与隐私

- 会改用户内容的功能（AI 生成 / 改写 / 规划 / 整理等）一律「先预览、用户确认、再写入」；应用前先建快照，快照失败即中止，应用后可撤销。
- 模型调用只由用户显式触发，只发送当前任务所需材料；外部检索仅作者显式发起，结果不自动保存或当作引用依据。
- 可再生缓存只放数据目录 `derived/`（或内存缓存），不进备份与 Git；项目目录只保存用户资产。

### 界面与样式

- 弹窗、菜单、浮层挂载到 `document.body`，不覆盖宿主标题栏与窗口控制。
- 字号、间距、圆角、颜色、动效只用 `--wd-*` 令牌，字号 / 间距不写 px 字面量；具体规则见 `docs/视觉规范.md`。

### 不动的东西

- 不手改构建产物：`client.js`、`client.js.map`、`src/assets/math-omml.bundle.mjs`、`src/assets/katex.css`。
- 不写、不清真实数据目录 `~/.dsh/writing-desk`；测试与手工验证只用临时目录（`WRITING_DESK_DATA_DIR`）。
- 不改 HTTP 协议与持久化格式；必须改时兼容旧数据并自动迁移。
- 不做请求以外的顺手整理：不顺手重命名、重排或格式化无关文件。

### 文档同步

- 改变用户可见行为、HTTP 接口、持久化格式、AI 流程或视觉令牌时，必须在**同一个提交**里同步更新对应现行文档（见下表）。
- 现行文档只写现行行为、不写批次日志；归档只用 `git mv` 到 `docs/archive/`（不删除、正文冻结），每篇在 `docs/README.md` 登记。机械项由 `scripts/docs-guard-test.mjs` 把关（已接入 `npm test`），口径是否与实现一致由改动人判断；细则见 `docs/README.md` 维护约定。

## 改哪里，先读什么、改完同步哪里

> 下表「架构」= `docs/架构与实现现状.md`；其余现行文档均在 `docs/`（`使用说明.md` 是用户功能与配置的全量说明，`开发与测试.md` 是构建测试与目录结构），`README.md` 指仓库根目录入口页。

| 要动的地方 | 先读 | 改完同步 |
| --- | --- | --- |
| 接口、存储与保存协议、导航与四视图 | 架构 §1 / §2 / §5 | 架构对应章节；用户可见变化同步 `使用说明.md` |
| 备份、回收站、修订历史、Git 云备份 | `数据保存与安全方案.md` | 该方案 + 架构 §5 / §7；交互变化再改 `使用说明.md` |
| Zotero 同步、文献 / 笔记 / 批注交换 | `Zotero数据交换方案.md` | 该方案 + 架构 §6；交互变化再改 `使用说明.md` |
| 富文本节点、引用 / 注释结构、回导 | `富文本改造方案.md` | 该方案 §3 / §4 + 架构 §3；样式同步 `视觉规范.md` |
| 视觉与样式（纸色 / 字号 / 间距 / 圆角 / 图标 / 动效） | `视觉规范.md` | 视觉规范 + 架构 §3；外观变化再改 `使用说明.md` |
| 功能口径、快捷键、交互 | `使用说明.md` 对应小节；索引见 `docs/README.md` | `使用说明.md` + 架构 §2 / §3；文档变动更新 `docs/README.md`；`README.md` 入口页只保留概览与入口 |
| AI 助手来源、上下文边界、只读工具、提示词与引用 | `AI助手功能与设计.md` + 架构 §8.1 | 该两处 + `使用说明.md`「AI 辅助」；参考卡片 / 界面细节再同步 `视觉规范.md` |
| 英文界面文案、术语、英文词典 | `英文术语表.md` + `docs/架构与实现现状.md` 多语言小节 | `英文术语表.md` + `src/locales/zh-<domain>.js` 与 `en-<domain>.js`（按域成对同步改）；涉及未迁存量时同步 `src/shared/i18n-en.js` / `src/shared/i18n-en-patterns.js` |

`docs/README.md` 里标为「设计背景」「已取代」「历史归档」的文档只作参考，不作口径依据。

## 动手前后

1. 读上表对应文档，确认口径；没把握的边界先问，不猜。
2. 改 `src/client/` 或 `src/editor/` 后验证：`node scripts/build-client.mjs && npm test`；服务端改动可先单跑对应的 `host-test`。
3. 补测试：新后端接口在 `host-test.mjs` 补断言，新客户端交互在对应 `client-*-test.mjs` 补断言。没有测试的改动不算完成。
4. 一个改动一个目的：可独立回滚，不夹带无关改动；规则本身变了，同步改本文件与护栏测试。