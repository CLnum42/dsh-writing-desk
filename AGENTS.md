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

- 路由处理器只做参数校验与响应写出；超过 60 行先想是不是该下沉为服务函数。
- 处理器与领域服务不直接对项目目录调 `fs`、不自行拼项目路径；文件读写走 `store` 的方法，写入走 `store.withProject`。
- 依赖单向：`api → 服务 → store`。通用工具与 `src/shared` 不得反向依赖业务模块；被多方用到的常量与纯函数下沉到叶子模块。
- `src/shared` 是服务端与客户端共用的纯函数：不 `import`、不 re-export、不碰 `node:*` / `window` / `document` / `process.env`。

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

### 体量与死代码

- 服务端模块 ≤ 500 行（`store.js` 组合层 ≤ 600 行）；`src/api` 处理器 ≤ 60 行；客户端非样式文件 ≤ 600 行；`src/editor/index.js` ≤ 1,000 行。到线即拆，拆时不改行为。
- 不再被调用的导出、函数、字段随改动删除；不留「兼容旧调用点」的空壳。
- 过期字段只读不写：读到旧数据时迁移后丢弃，不再回写。
- 重构以行为等价为前提：参数默认值必须等于原实现，审计确认的差异点逐项保留并作为验收项；不借去重顺手改提示词、错误文案或并发语义。

### 内容写回与隐私

- 会改用户内容的功能（AI 生成 / 改写 / 规划 / 整理等）一律「先预览、用户确认、再写入」；应用前先建快照，快照失败即中止，应用后可撤销。
- 模型调用只由用户显式触发：打开页面、保存、导出、Git 提交、自动归档不得触发 AI；只发送当前任务所需范围的材料；外部网页检索只由作者显式发起，结果不得自动保存为笔记或当作引用依据。
- 可再生缓存只放数据目录 `derived/`（或内存缓存），不进备份与 Git；项目目录只保存用户资产。

### 界面与样式

- 弹窗、菜单、浮层挂载到 `document.body` 并用 `position: fixed` 定位，避免被纸面 / 侧栏的 `overflow` / `transform` 裁切或随局部重绘销毁。
- 字号、间距、圆角、颜色、动效只用 `--wd-*` 令牌（`src/client/01a-styles.js`），字号 / 间距声明不得写 px 字面量；细则见 `docs/视觉规范.md`。
- 不覆盖宿主标题栏与窗口控制；顶部让位读 `--dsh-frame-top-clearance`。

### 不动的东西

- 不手改构建产物：`client.js`、`client.js.map`、`src/assets/math-omml.bundle.mjs`、`src/assets/katex.css`。
- 不写、不清真实数据目录 `~/.dsh/writing-desk`；测试与手工验证只用临时目录（`WRITING_DESK_DATA_DIR`）。
- 不改 HTTP 协议与持久化格式；必须改时兼容旧数据并自动迁移。
- 不做请求以外的顺手整理：不顺手重命名、重排或格式化无关文件。

## 改哪里，先读什么

| 要动的地方 | 先读 |
| --- | --- |
| 接口、存储与保存协议、导航与四视图 | `docs/架构与实现现状.md` §1 / §2 / §5 |
| 备份、回收站、修订历史、Git 云备份 | `docs/数据保存与安全方案.md` |
| Zotero 同步、文献 / 笔记 / 批注交换 | `docs/Zotero数据交换方案.md` |
| 富文本节点、引用 / 注释结构、回导 | `docs/富文本改造方案.md` |
| 视觉与样式（纸色 / 字号 / 间距 / 圆角 / 图标 / 动效） | `docs/视觉规范.md` |
| 功能口径、快捷键、交互 | `README.md` 对应小节；文档索引见 `docs/README.md` |

`docs/README.md` 里标为「设计背景」「已取代」「历史归档」的文档只作参考，不作口径依据。

## 动手前后

1. 读上表对应文档，确认口径；没把握的边界先问，不猜。
2. 改 `src/client/` 或 `src/editor/` 后先构建：`node scripts/build-client.mjs`。
3. 验证：`node scripts/build-client.mjs && npm test`；服务端改动可先单跑对应的 `host-test`。
4. 补测试：新后端接口在 `host-test.mjs` 补断言，新客户端交互在对应 `client-*-test.mjs` 补断言。没有测试的改动不算完成。
5. 一个改动一个目的：可独立回滚，不夹带无关改动；规则本身变了，同步改本文与护栏测试。