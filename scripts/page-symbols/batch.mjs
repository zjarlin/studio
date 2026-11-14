import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'

const root = path.resolve(process.argv[2])
const output = path.resolve(process.argv[3])
const start = Number(process.argv[4] ?? 0)
const size = Number(process.argv[5] ?? 10)
if (!Number.isInteger(start) || start < 0 || !Number.isInteger(size) || size < 1 || size > 10) { throw new Error('批次起点必须非负整数，每批1到10项') }
const report = JSON.parse(fs.readFileSync(path.join(output, 'adapted-report.json'), 'utf8'))
const candidates = report.filter((entry) => !entry.blockers.length)
const batch = candidates.slice(start, start + size)
const selected = []
const results = []
fs.mkdirSync(path.join(output, 'batches'), { recursive: true })
const reportFile = path.join(output, 'batches', `${String(start).padStart(4, '0')}.json`)
fs.writeFileSync(reportFile, JSON.stringify({ start, size, totalCandidates: candidates.length, status: 'running', ids: batch.map((entry) => entry.id) }, null, 2))
for (const entry of batch) {
  const pack = JSON.parse(fs.readFileSync(path.join(output, 'adapted', `${entry.id}.json`), 'utf8'))
  if (!pack.entry.startsWith('__page_symbols__/')) {
    const run = spawnSync(process.execPath, ['--dns-result-order=ipv4first', path.join(root, 'studio/scripts/page-symbols/bootstrap.mjs'), root, output, entry.id], { encoding: 'utf8', timeout: 90000, maxBuffer: 2 * 1024 * 1024 })
    if (run.status !== 0) {
      const failure = { id: entry.id, entry: entry.entry, status: 'bootstrap-blocked', error: run.error?.message ?? run.stderr.trim() }
      results.push(failure)
      console.log(JSON.stringify(failure))
      continue
    }
  }
  selected.push(entry)
  console.log(JSON.stringify({ id: entry.id, status: 'bootstrap-complete' }))
}
fs.writeFileSync(path.join(output, 'adapted-selected-report.json'), JSON.stringify(selected, null, 2))
if (selected.length) {
  const run = spawnSync(process.execPath, [path.join(root, 'studio/scripts/page-symbols/compile.mjs'), root, output, 'adapted', 'selected'], { stdio: 'inherit', timeout: 600000 })
  if (run.status !== 0) { throw new Error(run.error?.message ?? '批编译进程失败') }
  const compiled = JSON.parse(fs.readFileSync(path.join(output, 'adapted-compile-report.json'), 'utf8'))
  const ids = new Set(selected.map((entry) => entry.id))
  results.push(...compiled.filter((entry) => ids.has(entry.id)))
}
const batchReport = { start, size, totalCandidates: candidates.length, status: 'complete', attempted: batch.length, next: start + batch.length < candidates.length ? start + batch.length : null, results }
fs.writeFileSync(reportFile, JSON.stringify(batchReport, null, 2))
console.log(JSON.stringify({ start, attempted: batch.length, next: batchReport.next, compiled: results.filter((entry) => entry.status === 'compiled-awaiting-browser-verification').length, blocked: results.filter((entry) => entry.status !== 'compiled-awaiting-browser-verification').length }))
