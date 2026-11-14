import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'

const root = path.resolve(process.argv[2])
const output = path.resolve(process.argv[3])
const first = Number(process.argv[4] ?? 0)
const candidates = JSON.parse(fs.readFileSync(path.join(output, 'adapted-report.json'), 'utf8')).filter((entry) => !entry.blockers.length)
if (!Number.isInteger(first) || first < 0 || first % 10) { throw new Error('起点必须为非负的10倍数') }
const directory = path.join(output, 'batches')
fs.mkdirSync(directory, { recursive: true })
for (let start = first; start < candidates.length; start += 10) {
  const prefix = String(start).padStart(4, '0')
  const reportFile = path.join(directory, `${prefix}.json`)
  const expected = candidates.slice(start, start + 10).map((entry) => entry.id).sort()
  if (fs.existsSync(reportFile)) {
    const previous = JSON.parse(fs.readFileSync(reportFile, 'utf8'))
    if (previous.status === 'complete' && previous.totalCandidates === candidates.length && JSON.stringify(previous.results.map((entry) => entry.id).sort()) === JSON.stringify(expected)) {
      console.log(JSON.stringify({ start, status: 'already-complete', attempted: previous.attempted }))
      continue
    }
  }
  const logFile = path.join(directory, `${prefix}.log`)
  const log = fs.openSync(logFile, 'w')
  const run = spawnSync(process.execPath, [path.join(root, 'studio/scripts/page-symbols/batch.mjs'), root, output, String(start), '10'], { stdio: ['ignore', log, log], timeout: 1500000 })
  fs.closeSync(log)
  if (run.status !== 0) { throw new Error(`${run.error?.message ?? '批次失败'}：${logFile}\n${fs.readFileSync(logFile, 'utf8').slice(-4000)}`) }
  const result = JSON.parse(fs.readFileSync(reportFile, 'utf8'))
  console.log(JSON.stringify({ start, attempted: result.attempted, compiled: result.results.filter((entry) => entry.status === 'compiled-awaiting-browser-verification').length, blocked: result.results.filter((entry) => entry.status !== 'compiled-awaiting-browser-verification').length, next: result.next }))
}
