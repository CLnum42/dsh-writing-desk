#!/usr/bin/env node
/**
 * 修复被 Zotero MCP「token 预算」截断的笔记 / 批注。
 *
 * 背景：get_annotations 在不带 maxTokens 时按用户默认预算返回，会把内容截断并追加 "..."
 * （真实项目里出现过 53 字符的 `<div data-citation-items="…` 残片）。本脚本逐条用大预算
 * 重新拉取，只有拿到更长内容时才覆盖；手动修改过的笔记（edited）一律跳过。
 *
 * 用法：
 *   node scripts/repair-truncated-notes.mjs --project p_xxx [--dry-run]
 *   node scripts/repair-truncated-notes.mjs --all [--dry-run]
 *   环境变量 WRITING_DESK_DATA_DIR 可指定数据目录（默认 ~/.dsh/writing-desk）
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createStore } from '../src/store.js'
import { ZoteroClient } from '../src/zotero.js'
import { looksCut, looksTruncated, refetchAnnotation } from '../src/zotero-sync.js'

const argv = process.argv.slice(2)
const dryRun = argv.includes('--dry-run')
const projectArg = argv.includes('--project') ? argv[argv.indexOf('--project') + 1] : null
const all = argv.includes('--all')
const dataDir = process.env.WRITING_DESK_DATA_DIR || path.join(os.homedir(), '.dsh', 'writing-desk')

if (!projectArg && !all) {
  console.error('用法：node scripts/repair-truncated-notes.mjs --project <id> | --all [--dry-run]')
  process.exit(1)
}

const store = createStore(dataDir)
const zotero = new ZoteroClient()
if (!(await zotero.ping())) {
  console.error('无法连接 Zotero MCP（http://127.0.0.1:23120/mcp），已中止')
  process.exit(1)
}

const projects = (projectArg ? [store.getProject(projectArg)] : store.listProjects()).filter(Boolean)
if (!projects.length) {
  console.error('没有找到项目')
  process.exit(1)
}

let fixed = 0
let failed = 0
let untouched = 0

for (const project of projects) {
  const libraryID = project.zotero?.libraryID
  const notes = store.getNotes(project.id)
  const targets = notes.filter(n =>
    n.source
    && (n.source.kind === 'zotero-note' || n.source.kind === 'zotero-annotation')
    && !n.edited
    && looksCut(n.content))
  if (!targets.length) {
    console.log(`[${project.id}] 没有需要修复的条目`)
    continue
  }
  console.log(`[${project.id}] 待修复 ${targets.length} 条`)

  const fixes = []
  for (const note of targets) {
    const before = String(note.content || '').trim()
    let content = null
    try {
      content = await refetchAnnotation(zotero, note, libraryID)
    } catch (error) {
      console.log(`  拉取失败 ${note.source.annotationId}：${error.message}`)
    }
    if (!content) {
      failed++
      console.log(`  未拿到更长内容：${note.id}（${note.source.annotationId}，${before.length} 字）`)
      continue
    }
    fixes.push({ id: note.id, annotationId: note.source.annotationId, before: before.length, content })
  }
  if (!fixes.length) continue

  if (dryRun) {
    for (const f of fixes) console.log(`  [dry-run] ${f.id}（${f.annotationId}）${f.before} → ${f.content.length} 字`)
    continue
  }

  const notesPath = path.join(dataDir, 'projects', project.id, 'notes.json')
  const backup = `${notesPath}.repair-${Date.now()}`
  fs.copyFileSync(notesPath, backup)
  await store.withProject(project.id, async () => {
    const live = store.getNotes(project.id)
    const now = new Date().toISOString()
    let applied = 0
    for (const f of fixes) {
      const target = live.find(n => n.id === f.id)
      if (!target || target.edited) { untouched++; continue }
      target.content = f.content
      target.truncated = looksTruncated(f.content)
      target.updatedAt = now
      applied++
    }
    store.saveNotes(project.id, live)
    store.touchProject(project.id)
    fixed += applied
    console.log(`  已修复 ${applied} 条；备份：${path.basename(backup)}`)
  })
}

console.log(`完成：修复 ${fixed} 条，未修复 ${failed} 条，跳过 ${untouched} 条${dryRun ? '（dry-run，未写入）' : ''}`)
