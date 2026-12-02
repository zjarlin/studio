import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { hostRootFrom } from '../lib/packages.mjs'

const script = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(process.argv[2] ?? hostRootFrom(import.meta.url))
// 与 build.mjs 同一个默认输出目录：仓库根的 `output/`（生成物，不进版本库）。
const output = path.resolve(process.argv[3] ?? path.join(root, 'output/page-symbol-assets'))
const result = spawnSync(process.execPath, [path.join(script, 'build.mjs'), root, output], { stdio: 'inherit' })
assert.equal(result.status, 0, '源码盘点生成失败')
const manifest = JSON.parse(fs.readFileSync(path.join(output, 'manifest.json'), 'utf8'))
const ids = new Set()
const names = new Set()
const hash = (value) => crypto.createHash('sha256').update(value).digest('hex')
const records = new Map(manifest.sources.map((source) => [source.path, source]))
for (const entry of manifest.entries) {
  assert(!ids.has(entry.id), `重复 ID：${entry.id}`)
  assert(!names.has(entry.entry), `重复入口：${entry.entry}`)
  ids.add(entry.id)
  names.add(entry.entry)
  const pack = JSON.parse(fs.readFileSync(path.join(output, entry.package), 'utf8'))
  const files = new Map(pack.files.map((file) => [file.path, file]))
  assert.equal(files.size, pack.files.length, `重复文件：${entry.entry}`)
  assert(files.has(pack.entry), `缺少入口：${pack.entry}`)
  for (const record of entry.files) {
    const file = files.get(record.path)
    assert(file, `缺少闭包文件：${record.path}`)
    const bytes = Buffer.from(file.content, file.encoding === 'base64' ? 'base64' : 'utf8')
    assert.equal(hash(bytes), record.sha256, `内容哈希不符：${record.path}`)
    assert.deepEqual(bytes, fs.readFileSync(path.join(root, record.path)), `内容被改写：${record.path}`)
    for (const dependency of records.get(record.path).imports) {
      if (dependency.target) { assert(files.has(dependency.target), `悬空引用：${record.path} -> ${dependency.target}`) }
    }
  }
  assert(!('vue' in pack.npmDependencies) && !('echarts' in pack.npmDependencies))
  assert(!Object.keys(pack.npmDependencies).some((name) => name.startsWith('@vue/')))
  assert(['needs-host-adaptation', 'awaiting-compile-and-browser-verification'].includes(entry.status), '未运行验收的资产不能标为可运行')
}
assert.equal(names.size, manifest.summary.entries)
assert.equal(manifest.entries.filter((entry) => entry.pages).length, manifest.summary.globEntries)
console.log(`PASS source archive integrity: ${names.size} entries; runnable=0; host adaptation outstanding`)

const plans = spawnSync(process.execPath, [path.join(script, 'plans.mjs'), root, output], { stdio: 'inherit' })
assert.equal(plans.status, 0, '图纸及接口迁移计划生成失败')
const normalized = spawnSync(process.execPath, [path.join(script, 'materialize.mjs'), output], { stdio: 'inherit' })
assert.equal(normalized.status, 0, '别名规范化失败')
const count = (key) => Object.fromEntries([...new Set(manifest.entries.map((entry) => entry[key]))].sort().map((value) => [value, manifest.entries.filter((entry) => entry[key] === value).length]))
const blockersBySource = {}
for (const source of manifest.sources) {
  for (const blocker of source.blockers) {
    const name = blocker.split(':')[0]
    blockersBySource[name] = (blockersBySource[name] ?? 0) + 1
  }
}
const report = {
  summary: manifest.summary,
  roles: count('role'),
  statuses: count('status'),
  blockersBySource,
  eligible: manifest.entries.filter((entry) => !entry.blockers.length).map((entry) => ({ entry: entry.entry, package: entry.package })),
  unresolved: manifest.sources.filter((source) => source.blockers.some((blocker) => blocker.startsWith('unresolved-import:'))).map((source) => ({ path: source.path, issues: source.blockers.filter((blocker) => blocker.startsWith('unresolved-import:')) }))
}
fs.writeFileSync(path.join(output, 'audit-summary.json'), JSON.stringify(report, null, 2) + '\n')
