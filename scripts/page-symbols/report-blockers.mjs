import fs from 'node:fs'
import path from 'node:path'
const bundleFile = path.resolve(process.argv[2])
const bundle = JSON.parse(fs.readFileSync(bundleFile))
const entries = bundle.verification.sourceClassification.filter(record => record.status !== 'compiled-awaiting-browser-verification')
const groups = new Map()
for (const record of entries) {
  const reasons = record.status === 'compile-blocked' ? [`compile:${record.diagnostic?.code ?? 'UNKNOWN'}`] : record.blockers
  for (const reason of reasons ?? ['unclassified']) {
    const key = reason.split(':').slice(0, reason.startsWith('compile:') ? 2 : 1).join(':')
    if (!groups.has(key)) { groups.set(key, []) }
    groups.get(key).push(record.id)
  }
}
const report = { bundle: bundleFile, originalSources: 405, compiledSources: 405 - entries.length, blockedSources: entries.length, categoriesOverlap: true, categories: [...groups].map(([reason, ids]) => ({ reason, count: ids.length, ids })), entries }
const destination = path.resolve(process.argv[3])
fs.writeFileSync(destination, JSON.stringify(report, null, 2))
console.log(JSON.stringify({ file: destination, compiledSources: report.compiledSources, blockedSources: report.blockedSources, categories: report.categories.map(({ reason, count }) => ({ reason, count })) }))
