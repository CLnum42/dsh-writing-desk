/**
 * AI 助手回答 Markdown 渲染测试（B1-2）：
 * shared/markdown-lite.js 的 renderChatMarkdown / mdLiteInline / escapeMdHtml 纯函数断言。
 *   - note 模式与旧笔记渲染输出一致（标题按原级、无表格 / 引用占位）；
 *   - chat 模式：标题降级 h3/h4、GFM 表格与对齐、任务清单、删除线、列表两级嵌套、围栏代码（含流式未闭合）、
 *     [R#] / [M#] 引用占位、原始 HTML 一律转义。
 */
import {
  escapeMdHtml, mdLiteInline, renderChatMarkdown, splitMdTopBlocks,
} from '../src/shared/markdown-lite.js'

let passed = 0
function check(name, cond, extra) {
  if (!cond) throw new Error('FAIL: ' + name + (extra !== undefined ? ' :: ' + extra : ''))
  passed++
  console.log('ok:', name)
}
const chat = (src, opts) => renderChatMarkdown(src, { mode: 'chat', ...(opts || {}) })
const note = src => renderChatMarkdown(src, { mode: 'note' })

/* ── 转义与行内规则 ── */
check('escapeMdHtml：& < > " 转义', escapeMdHtml('a & b <c> "d"') === 'a &amp; b &lt;c&gt; &quot;d&quot;')
check('行内：粗体 / 斜体 / 行内代码', mdLiteInline(escapeMdHtml('**粗** *斜* `x<y`'), true) === '<strong>粗</strong> <em>斜</em> <code>x&lt;y</code>')
check('行内：__粗__ 也识别', mdLiteInline('__重点__', true) === '<strong>重点</strong>')
check('行内：http 链接带 noopener', mdLiteInline('[示例](https://example.com/a?b=1)', true) === '<a href="https://example.com/a?b=1" target="_blank" rel="noopener noreferrer">示例</a>')
check('行内：链接地址里的 __ 与 * 不被强调规则改写', mdLiteInline('[文档](https://example.com/a__b__c) 与 [*x*](https://example.com/*p*)', true) === '<a href="https://example.com/a__b__c" target="_blank" rel="noopener noreferrer">文档</a> 与 <a href="https://example.com/*p*" target="_blank" rel="noopener noreferrer"><em>x</em></a>', mdLiteInline('[文档](https://example.com/a__b__c) 与 [*x*](https://example.com/*p*)', true))
check('行内：删除线只在 chat 模式', mdLiteInline('~~旧~~', true) === '<del>旧</del>' && mdLiteInline('~~旧~~', false) === '~~旧~~')
check('行内：引用标记只在 chat 模式且不在代码里', mdLiteInline('[R1]与[M12] `[R2]`', true) === '<span data-cite="R1"></span>与<span data-cite="M12"></span> <code>[R2]</code>' && mdLiteInline('[R1]', false) === '[R1]')
check('行内：引用标记前加粗不影响', chat('**见 [R3]**') === '<p><strong>见 <span data-cite="R3"></span></strong></p>', chat('**见 [R3]**'))

/* ── 标题 / 段落 / 引用 / 分隔线 ── */
check('标题：chat 模式 # → h3、### → h4、##### → h4', chat('# 一\n\n## 二\n\n### 三\n\n##### 五') === '<h3>一</h3><h3>二</h3><h4>三</h4><h4>五</h4>', chat('# 一\n\n## 二\n\n### 三\n\n##### 五'))
check('标题：note 模式保持原级', note('# 一\n\n### 三') === '<h1>一</h1><h3>三</h3>')
check('标题：尾部 # 去掉', chat('## 标题 ##') === '<h3>标题</h3>')
check('段落：单换行 → br，空行分段', chat('第一行\n第二行\n\n第二段') === '<p>第一行<br>第二行</p><p>第二段</p>')
check('引用块与分隔线', chat('> 引文一\n> 引文二\n\n---\n\n正文') === '<blockquote>引文一<br>引文二</blockquote><hr><p>正文</p>')

/* ── 列表 ── */
check('任务清单：☐ / ☑', chat('- [ ] 待办\n- [x] 已办\n- [X] 也办了') === '<ul><li>☐ 待办</li><li>☑ 已办</li><li>☑ 也办了</li></ul>', chat('- [ ] 待办\n- [x] 已办\n- [X] 也办了'))
check('任务清单：note 模式不转换', note('- [x] 项') === '<ul><li>[x] 项</li></ul>')
const nested = chat('1. 第一条\n   - 子项甲\n   - 子项乙\n2. 第二条')
check('列表：有序 + 两级嵌套', nested === '<ol><li>第一条<ul><li>子项甲</li><li>子项乙</li></ul></li><li>第二条</li></ol>', nested)
const cont = chat('- 首行\n  续行文字')
check('列表：续行并入上一项', cont === '<ul><li>首行 续行文字</li></ul>', cont)

/* ── 表格（仅 chat） ── */
const tableSrc = '| 维度 | 左对齐 | 居中 | 右对齐 |\n| --- | :--- | :---: | ---: |\n| 甲 | **粗** | 中 | 1 |\n| 乙 | x | y | 2 |'
const tableHtml = chat(tableSrc)
check('表格：包装 + thead + tbody', tableHtml.startsWith('<div class="wd-md-tablewrap"><table class="wd-md-table"><thead><tr><th>维度</th>') && tableHtml.includes('</thead><tbody><tr><td>甲</td>') && tableHtml.endsWith('</tbody></table></div>'), tableHtml)
check('表格：列对齐落到 style', tableHtml.includes('<th style="text-align:left">左对齐</th>') && tableHtml.includes('<th style="text-align:center">居中</th>') && tableHtml.includes('<th style="text-align:right">右对齐</th>') && tableHtml.includes('<td style="text-align:left"><strong>粗</strong></td>'), tableHtml)
check('表格：chat 才识别，note 按段落输出', !note(tableSrc).includes('<table') && note(tableSrc).startsWith('<p>| 维度 |'))
check('表格：列数不匹配的分隔行不算表格', !chat('| a | b |\n| --- |').includes('<table'))

/* ── 围栏代码 ── */
check('代码块：闭合 + 语言', chat('```js\nconst a = 1 < 2\n```') === '<pre class="wd-md-pre" data-lang="js"><code>const a = 1 &lt; 2</code></pre>')
const open = chat('说明\n```python\nprint(1)\nprint(2)', { streaming: true })
check('代码块：流式未闭合也按 pre 输出', open === '<p>说明</p><pre class="wd-md-pre" data-lang="python"><code>print(1)\nprint(2)</code></pre>', open)
check('代码块：围栏内的 # 与 [R1] 不当 Markdown', chat('```\n# 不是标题\n[R1]\n```') === '<pre class="wd-md-pre"><code># 不是标题\n[R1]</code></pre>')

/* ── 安全：原始 HTML 一律转义 ── */
const xss = chat('<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>')
check('原始 HTML 被转义，不出现真实标签', xss === '<p>&lt;script&gt;alert(1)&lt;/script&gt;</p><p>&lt;img src=x onerror=alert(1)&gt;</p>', xss)
check('非 http 协议链接不生成 a', chat('[x](javascript:alert(1))') === '<p>[x](javascript:alert(1))</p>')

/* ── 组合场景：一段真实回答 ── */
const sample = [
  '## 修改建议',
  '',
  '这段论证可以更紧凑：',
  '',
  '1. 先给结论 [R1]',
  '2. 再补证据 [R2]',
  '   - 注释说明',
  '',
  '| 位置 | 问题 |',
  '| --- | --- |',
  '| 第 2 段 | 重复 |',
  '',
  '- [ ] 删重复句',
  '- [x] 补引文',
].join('\n')
const sampleHtml = chat(sample)
check('组合：标题降级 + 引用占位 + 嵌套列表 + 表格 + 任务清单', sampleHtml.includes('<h3>修改建议</h3>') && sampleHtml.includes('<span data-cite="R1"></span>') && sampleHtml.includes('<ul><li>注释说明</li></ul>') && sampleHtml.includes('<table class="wd-md-table">') && sampleHtml.includes('<li>☐ 删重复句</li><li>☑ 补引文</li>'), sampleHtml)

/* ── 顶层块切分（流式增量绘制只重画尾巴） ── */
const blocksOf = src => splitMdTopBlocks(chat(src, { streaming: true }))
check('顶层块：段落 / 标题 / 列表 / 引用 / 代码 / 表格各成一块',
  JSON.stringify(blocksOf('# 标题\n\n段落\n\n- 甲\n- 乙\n\n> 引文\n\n```js\nx\n```')) === JSON.stringify(['<h3>标题</h3>', '<p>段落</p>', '<ul><li>甲</li><li>乙</li></ul>', '<blockquote>引文</blockquote>', '<pre class="wd-md-pre" data-lang="js"><code>x</code></pre>']),
  blocksOf('# 标题\n\n段落\n\n- 甲\n- 乙\n\n> 引文\n\n```js\nx\n```'))
check('顶层块：hr 是独立块且不算深度', JSON.stringify(blocksOf('甲\n\n---\n\n乙')) === JSON.stringify(['<p>甲</p>', '<hr>', '<p>乙</p>']), blocksOf('甲\n\n---\n\n乙'))
check('顶层块：表格整块（不按 tr 拆）', blocksOf('| a | b |\n| --- | --- |\n| 1 | 2 |').length === 1, blocksOf('| a | b |\n| --- | --- |\n| 1 | 2 |'))
check('顶层块：块内嵌套不影响切分', blocksOf('1. 甲\n   - 子项\n2. 乙').length === 1, blocksOf('1. 甲\n   - 子项\n2. 乙'))
check('顶层块：空输入 → 空数组', splitMdTopBlocks('').length === 0 && splitMdTopBlocks(null).length === 0)
const prefixBlocks = blocksOf('第一段\n\n第二段正在长')
const nextBlocks = blocksOf('第一段\n\n第二段正在长大')
check('顶层块：追加文字时只有最后一块变（前缀稳定）',
  prefixBlocks.length === 2 && nextBlocks.length === 2 && prefixBlocks[0] === nextBlocks[0] && prefixBlocks[1] !== nextBlocks[1])

console.log(`\nmarkdown-chat-test: ${passed} passed`)