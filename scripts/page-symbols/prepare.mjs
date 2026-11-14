import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
const root = path.resolve(process.argv[2])
const output = path.resolve(process.argv[3])
const records = JSON.parse(fs.readFileSync(path.join(output, 'adapted-report.json'))).filter(entry => !entry.blockers.length)
const results = []
for (const entry of records) {
  const file = path.join(output, 'adapted', `${entry.id}.json`)
  let pack = JSON.parse(fs.readFileSync(file))
  if (!pack.entry.startsWith('__page_symbols__/')) {
    const run = spawnSync(process.execPath, ['--dns-result-order=ipv4first', path.join(root, 'studio/scripts/page-symbols/bootstrap.mjs'), root, output, entry.id], { encoding: 'utf8', timeout: 180000, maxBuffer: 2 * 1024 * 1024 })
    if (run.status !== 0) {
      results.push({ id: entry.id, entry: entry.entry, status: 'bootstrap-blocked', error: run.error?.message ?? run.stderr.trim() })
      fs.writeFileSync(path.join(output, 'prepare-report.json'), JSON.stringify(results, null, 2))
      console.log(JSON.stringify(results.at(-1)))
      continue
    }
    pack = JSON.parse(fs.readFileSync(file))
  }
  const sizes = pack.files.map(file => ({ path: file.path, bytes: Buffer.byteLength(file.content) }))
  const record = { id: entry.id, entry: entry.entry, status: 'prepared-awaiting-compile', files: pack.files.length, sourceBytes: sizes.reduce((sum, file) => sum + file.bytes, 0), largestFile: sizes.reduce((a, b) => a.bytes > b.bytes ? a : b, { path: '', bytes: 0 }) }
  results.push(record)
  fs.writeFileSync(path.join(output, 'prepare-report.json'), JSON.stringify(results, null, 2))
  console.log(JSON.stringify({ completed: results.length, total: records.length, ...record }))
}
