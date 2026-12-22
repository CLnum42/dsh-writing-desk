// B2-2 单测：extractReadRequests（wd-need 解析：白名单 / 存在性 / 去重 / 上限 / 剔除代码块）
import { extractReadRequests } from '../src/shared/assistant-format.js'

let pass = 0
function ok(cond, msg) { if (!cond) throw new Error('FAIL: ' + msg); pass++ }

{
  const raw = '前言。\n```wd-need\n' + JSON.stringify({
    read: [
      { kind: 'note', id: 'n1', locator: 'p1' },
      { kind: 'chapter', id: 'c1' },
      { kind: 'bogus', id: 'x' },
      { kind: 'note', id: 'n1' },
      { kind: 'note', id: 'n2' },
      { kind: 'ref', id: 'K1' },
    ],
    question: '想核对',
  }) + '\n```\n后记。'
  const r = extractReadRequests(raw, { validIds: new Set(['note:n1', 'note:n2', 'chapter:c1']) })
  ok(r.requests.length === 3, '最多 3 条')
  ok(r.requests[0].kind === 'note' && r.requests[0].id === 'n1' && r.requests[0].locator === 'p1', '保留 locator')
  ok(r.requests[1].kind === 'chapter' && r.requests[1].id === 'c1', '第二条 chapter')
  ok(r.requests[2].kind === 'note' && r.requests[2].id === 'n2', '去重后补上 n2')
  ok(!r.requests.some(x => x.kind === 'bogus'), '非法 kind 被过滤')
  ok(!r.requests.some(x => x.id === 'K1'), '不在可读取清单的 id 被过滤')
  ok(r.question === '想核对', 'question 提取')
  ok(r.displayText === '前言。\n\n后记。', 'displayText 去掉 wd-need 代码块：' + JSON.stringify(r.displayText))
}
{
  const r = extractReadRequests('普通回答，没有申请。')
  ok(r.displayText === '普通回答，没有申请。' && r.requests.length === 0 && r.question === '', '无代码块原样返回')
}
{
  const r = extractReadRequests('A\n```wd-need\n不是JSON\n```\nB')
  ok(r.requests.length === 0 && r.displayText === 'A\n\nB', '坏 JSON：不抛错、仍剔除代码块')
}
{
  const raw = '```wd-need\n{"requests":[{"kind":"ref","id":"K1"},{"kind":"refFulltext","id":"ATT1"},{"kind":"fileChunk","id":"f1"}],"question":"' + 'q'.repeat(400) + '"}\n```'
  const r = extractReadRequests(raw, { max: 1 })
  ok(r.requests.length === 1 && r.requests[0].kind === 'ref', '兼容 requests 字段；已下线的 refFulltext / fileChunk 申请被过滤')
  ok(r.question.length === 300, 'question 截断 300')
  ok(r.displayText === '', '整段只有代码块时 displayText 为空')
}
{
  const r = extractReadRequests('```wd-need\n{"read":[{"kind":"note","id":"n1"}]}\n```\n```wd-need\n{"read":[{"kind":"note","id":"n1"}]}\n```\n结论')
  ok(r.requests.length === 1 && r.displayText === '结论', '多个代码块去重、全部剔除')
}
console.log('read requests ok（' + pass + ' 项）')
