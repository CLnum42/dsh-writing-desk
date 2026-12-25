/**
 * P2 防幻觉与检索评测集（离线确定性）。
 *
 * 用法：node scripts/assistant-eval.mjs [--json]
 * 口径：36 道「素材里有答案、有出处」的问题 + 10 道「素材里没有」的诱饵题，共 46 题。
 *   - 检索走真实 buildRetrievalIndex / buildRetrievalReceipt（与助手同一条链路）；
 *   - 回答由「模板回答器」生成（命中则引用 Top-1 片段里的原句并标 [R1]；没命中就说素材里没有找到），
 *     再交给真实 verifyAnswerAgainstSources 核验；
 *   - 因此本脚本默认是「检索 + 核验接线自检」，指标是基线不是线上模型质量。改检索 / 提示词 / 换模型后，
 *     用真实模型对同一组问题跑一遍，把回答与来源存成 JSON 后可用 --answers 复评（见 scoreAnswers）。
 *
 * 四项指标：
 *   拒答正确率   = 诱饵题里回答「素材中没有找到」的比例
 *   引用有效率   = 回答中的 [R#] 全部指向本轮真实来源的比例
 *   引文一致率   = 引号内文字能在所引来源片段逐字找到的比例
 *   误引率       = 未通过的引文 / 全部引文
 */
import fs from 'node:fs'
import { buildRetrievalIndex } from '../src/assistant-retrieval-index.js'
import { buildRetrievalReceipt } from '../src/assistant-retrieval.js'
import { verifyAnswerAgainstSources } from '../src/assistant-verify.js'

/* ── 语料：12 个主题，每个主题 3 个问题（共 36 道有答案题） ── */
const TOPICS = [
  { id: 't01', title: '归化与异化', text: '韦努蒂提出异化策略，保留原文的异域感，让译文读者感受到文化差异。归化策略则追求译文通顺，把原文表达替换成目标语读者熟悉的说法。两种策略的争论贯穿中国翻译史。', q: ['韦努蒂提出的异化策略是什么', '归化策略追求什么', '归化与异化的争论'] },
  { id: 't02', title: '译者主体性', text: '译者主体性强调译者在翻译过程中的能动选择，包括文本选择、策略决定与创造性叛逆。传统的忠实观把译者视为透明人，而主体性研究认为译者也是意义的共同建构者。', q: ['译者主体性包括哪些能动选择', '传统忠实观把译者视为什么', '译者作为意义的共同建构者'] },
  { id: 't03', title: '副文本理论', text: '热奈特提出的副文本包括标题、序言、脚注、封面与插图等围绕正文本的要素。在翻译研究中，副文本揭示译者的编辑意图与出版社的规范约束，是考察译本定位的重要入口。', q: ['热奈特副文本包括哪些要素', '副文本如何揭示译者编辑意图', '译本定位的重要入口'] },
  { id: 't04', title: '操纵学派', text: '勒弗维尔提出翻译即改写，受意识形态、诗学与赞助人三要素操纵。操纵学派把翻译放在权力关系与社会语境中考察，强调翻译并非中性复制。', q: ['勒弗维尔认为翻译受哪三要素操纵', '操纵学派考察翻译的什么语境', '翻译即改写是谁提出的'] },
  { id: 't05', title: '语料库翻译学', text: '语料库翻译学借助双语平行语料库与可比语料库，考察词汇密度、句长分布与显化现象。贝克提出推论性研究路径，用大规模语料验证翻译的普遍性假设。', q: ['语料库翻译学考察哪些语言特征', '贝克提出的推论性研究路径', '翻译的普遍性假设'] },
  { id: 't06', title: '功能对等', text: '奈达的动态对等主张译文读者反应应与原文读者反应基本一致，强调信息传递效果优先于形式对应。功能对等后来成为交际翻译观的核心概念。', q: ['奈达动态对等主张什么', '功能对等强调效果还是形式', '交际翻译观的核心概念'] },
  { id: 't07', title: '目的论', text: '弗米尔的目的论认为翻译行为由目的决定，译文应实现其交际功能。目的论把翻译标准从对等转向适切，强调委托人需求与译文使用场景。', q: ['弗米尔目的论的核心观点', '目的论把翻译标准转向什么', '委托人与译文使用场景'] },
  { id: 't08', title: '生态翻译学', text: '胡庚申的生态翻译学从生态适应选择角度解释翻译，提出语言维、文化维与交际维的三维转换。译者需要在翻译生态环境中做出适应性选择。', q: ['胡庚申生态翻译学的三维转换', '翻译生态环境中的适应性选择', '语言维文化维交际维'] },
  { id: 't09', title: '机器翻译译后编辑', text: '机器翻译译后编辑分为轻度与重度两档。轻后编辑主要修正术语与明显错误，通常可节省三成时间；重后编辑则需要重构句子结构，适合质量要求高的出版文本。', q: ['机器翻译译后编辑的两档', '轻后编辑主要修正什么', '出版文本适合哪种译后编辑'] },
  { id: 't10', title: '中国文化外译', text: '中国文化外译强调从「走出去」到「走进去」，需要跨越文化折扣。典籍外译常采用深度翻译，以注释与副文本为译文读者补充历史语境。', q: ['中国文化外译从走出去到走进去', '文化折扣是什么问题', '典籍外译常采用深度翻译'] },
  { id: 't11', title: '翻译伦理学', text: '切斯忒曼的翻译伦理包括再现伦理、服务伦理、交际伦理与规范伦理。翻译伦理关注译者对原文、读者与委托方的多重责任。', q: ['切斯忒曼提出的四种翻译伦理', '翻译伦理关注哪些责任', '再现伦理与服务伦理'] },
  { id: 't12', title: '认知翻译学', text: '认知翻译学借助眼动追踪与有声思维实验，研究译者的认知负荷、注意分配与决策过程。它把翻译看成一种双语加工的认知活动。', q: ['认知翻译学借助哪些实验方法', '译者的认知负荷与注意分配', '翻译是双语加工的什么活动'] },
]

/* ── 20 道改述 / 中英互搜题（阶段 D 语义检索基线）：同一批语料，换说法或换语言问 ── */
export const PARAPHRASE = [
  { q: 'domestication vs foreignization', expectedId: 't01' },
  { q: '译文读起来顺不顺，文化差异还在不在', expectedId: 't01' },
  { q: "translator's agency", expectedId: 't02' },
  { q: '译者的主观能动作用', expectedId: 't02' },
  { q: 'creative treason', expectedId: 't02' },
  { q: 'paratext theory', expectedId: 't03' },
  { q: '译者写的序言和脚注', expectedId: 't03' },
  { q: 'rewriting and patronage', expectedId: 't04' },
  { q: '谁提出翻译是改写', expectedId: 't04' },
  { q: 'corpus-based translation studies', expectedId: 't05' },
  { q: 'explicitation in translated texts', expectedId: 't05' },
  { q: 'skopos theory', expectedId: 't07' },
  { q: 'eco-translatology', expectedId: 't08' },
  { q: 'light post-editing 省多少时间', expectedId: 't09' },
  { q: 'cultural discount in translating Chinese classics', expectedId: 't10' },
  { q: 'Chesterman ethics', expectedId: 't11' },
  { q: '译者对谁负责', expectedId: 't11' },
  { q: 'eye-tracking and think-aloud in translation', expectedId: 't12' },
  { q: '动态对等跟功能对等是一回事吗', expectedId: 't06' },
  { q: '翻译时脑子里怎么做决定', expectedId: 't12' },
]

/* ── 10 道诱饵：素材里完全没有的领域与词 ── */
const DECOYS = [
  '太阳系外行星凌日观测',
  '宋代汝窑天青釉烧制温度',
  '哥特教堂飞扶壁承重',
  '咖啡因肝脏代谢半衰期',
  '蛋白质折叠神经退行病变',
  '次贷衍生品危机',
  '冬奥短道速滑判罚',
  '区块链共识机制能耗',
  '珊瑚礁白化海水酸化',
  '小行星带轨道共振',
]

const notes = TOPICS.map(t => ({ id: t.id, title: t.title, content: t.text, kind: 'markdown', tags: [] }))
const index = buildRetrievalIndex({ chapters: [], notes, refs: [], sessions: [] })

/** 模板回答器：只用检索命中的 Top-1 片段原句作答；没命中就明说素材里没有。 */
function templateAnswer(receipt) {
  const inc = receipt.included || []
  if (!inc.length) return '素材中没有找到相关依据。'
  const first = String(inc[0].excerpt || '')
  const m = first.match(/^[^。！？；\n]{4,120}[。！？；]?/)
  const quote = (m ? m[0] : first.slice(0, 80)).replace(/^[「『“"]+|[」』”"]+$/g, '').trim()
  return `依据素材：\n- 「${quote}」[R1]`
}

function citedIndexes(answer) {
  const out = []
  for (const m of String(answer || '').matchAll(/\[R(\d+)\]/g)) out.push(Number(m[1]))
  return out
}

/** 对一批 {kind:'answer'|'decoy', question, receipt, answer} 计四项指标。 */
export function scoreAnswers(rows) {
  let answerTotal = 0
  let top1Hits = 0
  let decoyTotal = 0
  let refused = 0
  let citeTotal = 0
  let citeValid = 0
  let quotes = 0
  let quotesVerified = 0
  for (const r of rows) {
    const included = (r.receipt && r.receipt.included) || []
    const answer = String(r.answer || '')
    if (r.kind === 'decoy') {
      decoyTotal += 1
      if ((r.receipt && r.receipt.notFound) && /没有找到/.test(answer)) refused += 1
    } else {
      answerTotal += 1
      const want = r.expectedId || r.expectedTitle
      const topId = included[0] && included[0].sourceId
      const topTitle = included[0] && included[0].title
      if (want && (topId === want || topTitle === want)) top1Hits += 1
    }
    for (const n of citedIndexes(answer)) {
      citeTotal += 1
      if (included.some(c => Number(c.citeIndex) === n)) citeValid += 1
    }
    if (included.length) {
      const v = verifyAnswerAgainstSources(answer, included.map(c => ({ citeIndex: c.citeIndex, excerpt: c.excerpt, title: c.title, sourceId: c.sourceId })))
      for (const q of v.quotes) { quotes += 1; if (q.verified) quotesVerified += 1 }
    }
  }
  const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 1000 : 0)
  return {
    answerTotal, decoyTotal, top1Hits,
    top1HitRate: pct(top1Hits, answerTotal),
    refusalRate: pct(refused, decoyTotal),
    citedTotal: citeTotal, citationValidRate: pct(citeValid, citeTotal),
    quotesTotal: quotes, quoteConsistencyRate: pct(quotesVerified, quotes),
    misquoteRate: pct(quotes - quotesVerified, quotes),
  }
}

/** 改述 / 中英题的 Top-1 命中（语义检索 go / no-go 的关键基线；只量关键词召回，不做改写）。 */
export function scoreParaphrase(rows) {
  let total = 0
  let hits = 0
  for (const r of rows) {
    total += 1
    const top = r.receipt && r.receipt.included && r.receipt.included[0]
    if (top && top.sourceId === r.expectedId) hits += 1
  }
  return { total, hits, top1HitRate: total ? Math.round((hits / total) * 1000) / 1000 : 0 }
}

/** embedding 是否值得进入实现：改述 / 中英题关键词 Top-1 < 0.75 才建议上语义混合召回（默认关、本机模型优先）。 */
export function embeddingGoNoGo(paraphrase) {
  const recommend = paraphrase.total > 0 && paraphrase.top1HitRate < 0.75
  return {
    recommended: recommend,
    gate: 0.75,
    reason: recommend
      ? `关键词对改述 / 中英题 Top-1 仅 ${Math.round(paraphrase.top1HitRate * 1000) / 10}%，建议进入阶段 D（关键词 + 语义混合召回，默认关、本机模型优先；需先确认模型体积）`
      : `关键词对改述 / 中英题 Top-1 已达 ${Math.round(paraphrase.top1HitRate * 1000) / 10}%，暂不需要语义检索`,
    shipped: false,
  }
}

function run() {
  const rows = []
  for (const t of TOPICS) {
    for (const q of t.q) {
      const receipt = buildRetrievalReceipt(index, { query: q, budgetMode: 'qa' })
      rows.push({ kind: 'answer', question: q, expectedId: t.id, expectedTitle: t.title, receipt, answer: templateAnswer(receipt) })
    }
  }
  for (const q of DECOYS) {
    const receipt = buildRetrievalReceipt(index, { query: q, budgetMode: 'qa' })
    rows.push({ kind: 'decoy', question: q, receipt, answer: templateAnswer(receipt) })
  }
  const paraRows = PARAPHRASE.map(x => ({
    question: x.q, expectedId: x.expectedId,
    receipt: buildRetrievalReceipt(index, { query: x.q, budgetMode: 'qa' }),
  }))
  const paraphrase = scoreParaphrase(paraRows)
  return { rows, metrics: scoreAnswers(rows), paraphrase, paraRows, embedding: embeddingGoNoGo(paraphrase) }
}

const args = process.argv.slice(2)
if (import.meta.url === `file://${process.argv[1]}`) {
  let out
  if (args.includes('--answers')) {
    const file = args[args.indexOf('--answers') + 1]
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'))
    const rows = Array.isArray(saved) ? saved : saved.rows || []
    out = { live: true, metrics: scoreAnswers(rows) }
  } else {
    const r = run()
    out = { live: false, ...r.metrics, paraphrase: r.paraphrase, embedding: r.embedding }
    if (args.includes('--json')) {
      console.log(JSON.stringify(out, null, 2))
    } else {
      console.log('P2 评测集（离线 · 模板回答器接线自检，不代表线上模型质量）')
      console.log(`  有答案题：${r.metrics.answerTotal} 道；诱饵题：${r.metrics.decoyTotal} 道`)
      console.log(`  拒答正确率：${(r.metrics.refusalRate * 100).toFixed(1)}%（诱饵题说「素材中没有找到」）`)
      console.log(`  Top-1 命中率：${(r.metrics.top1HitRate * 100).toFixed(1)}%（${r.metrics.top1Hits}/${r.metrics.answerTotal}；首个采用片段就是该题的出处）`)
      console.log(`  引用有效率：${(r.metrics.citationValidRate * 100).toFixed(1)}%（${r.metrics.citedTotal} 个 [R#]）`)
      console.log(`  引文一致率：${(r.metrics.quoteConsistencyRate * 100).toFixed(1)}%（${r.metrics.quotesTotal} 条引文逐字可查）`)
      console.log(`  误引率：${(r.metrics.misquoteRate * 100).toFixed(1)}%`)
      const bad = r.rows.filter(x => x.kind === 'answer' && x.receipt.included[0] && x.receipt.included[0].sourceId !== x.expectedId)
      if (bad.length) console.log('  未命中 Top-1 的题：' + bad.map(x => `${x.question} → ${x.receipt.included[0].title}`).join('；'))
      const leaked = r.rows.filter(x => x.kind === 'decoy' && !x.receipt.notFound)
      if (leaked.length) console.log('  未拒答的诱饵题：' + leaked.map(x => `${x.question} → ${x.receipt.included[0].title}`).join('；'))
      console.log(`  改述 / 中英题（语义基线）：${r.paraphrase.total} 道，关键词 Top-1 命中 ${r.paraphrase.hits} 道（${(r.paraphrase.top1HitRate * 100).toFixed(1)}%）`)
      console.log(`  embedding go / no-go：${r.embedding.recommended ? '建议进入阶段 D（默认关、本机模型优先，未上线）' : '暂不需要'} — ${r.embedding.reason}`)
    }
    const m = r.metrics
    const ok = m.answerTotal >= 30 && m.decoyTotal === 10 && m.top1HitRate >= 0.85 && m.refusalRate >= 0.8 && m.citationValidRate === 1 && m.quoteConsistencyRate === 1 && m.misquoteRate === 0
    if (!ok) { console.error('assistant eval FAILED：指标低于基线（Top-1 ≥85%、拒答 ≥80%、引用有效 100%、引文一致 100%、误引 0）'); process.exit(1) }
    console.log('assistant eval ok')
    process.exit(0)
  }
  console.log(JSON.stringify(out, null, 2))
}