import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'

const baseFile = path.resolve(process.argv[2])
const output = path.resolve(process.argv[3])
const base = JSON.parse(fs.readFileSync(baseFile))
const reports = fs.readdirSync(path.join(output, 'batches')).filter(file => file.endsWith('.json')).sort().map(file => JSON.parse(fs.readFileSync(path.join(output, 'batches', file)))).filter(report => report.status === 'complete')
const results = reports.flatMap(report => report.results)
const assets = new Map(base.assets.map(asset => [`${asset.kind}:${asset.code}`, asset]))
const replaced = new Set()
const compiled = []
for (const record of results) {
  const symbolCode = `custom_source_${record.id.slice('source-'.length)}`
  for (const code of [symbolCode, `drawing_${symbolCode}`]) { replaced.add(code) }
  if (record.status !== 'compiled-awaiting-browser-verification') {
    assets.delete(`SYMBOL:${symbolCode}`); assets.delete(`SCREEN:drawing_${symbolCode}`)
    continue
  }
  const artifact = JSON.parse(fs.readFileSync(path.join(output, 'compiled', `${record.id}.json`)))
  for (const asset of [artifact.symbol, artifact.drawing]) { assets.set(`${asset.kind}:${asset.code}`, asset); compiled.push(asset.code) }
}
const verifiedCodes = new Set(base.verification.browserVerifiedCodes.filter(code => !replaced.has(code)))
const browserEvidence = (base.verification.browserEvidence ?? []).filter(proof => verifiedCodes.has(proof.symbolCode))
for (const directory of fs.readdirSync(output).filter(name => name.startsWith('browser-'))) {
  const file = path.join(output, directory, 'checks.json')
  if (!fs.existsSync(file)) { continue }
  const proof = JSON.parse(fs.readFileSync(file))
  if (!proof.checks?.length || !proof.checks.every(check => check.passed) || proof.errors?.length || proof.external?.length || !/^custom_source_[a-f0-9]+$/.test(proof.symbolCode ?? '')) { continue }
  const artifact = JSON.parse(fs.readFileSync(path.join(output, 'compiled', `source-${proof.symbolCode.slice('custom_source_'.length)}.json`)))
  const digest = crypto.createHash('sha256').update(JSON.stringify(artifact)).digest('hex')
  if (proof.artifactSha256 !== digest) { continue }
  if ([artifact.symbol, artifact.drawing].some(asset => JSON.stringify(assets.get(`${asset.kind}:${asset.code}`)) !== JSON.stringify(asset))) { continue }
  for (const asset of [artifact.symbol, artifact.drawing]) { verifiedCodes.add(asset.code) }
  browserEvidence.push({ directory, symbolCode: proof.symbolCode, artifactSha256: digest, checks: proof.checks })
}
const allAssets = [...assets.values()]
assert.equal(new Set(allAssets.map(asset => `${asset.kind}:${asset.code}`)).size, allAssets.length)
const currentCompilerSymbolCodes = allAssets.filter(asset => asset.kind === 'SYMBOL' && compiled.includes(asset.code)).map(asset => asset.code)
const inheritedSymbolCodes = allAssets.filter(asset => asset.kind === 'SYMBOL' && !compiled.includes(asset.code)).map(asset => asset.code)
const bundle = { version: 1, assets: allAssets, verification: { ...base.verification, browserVerifiedCodes: [...verifiedCodes], browserEvidence, compilerValidatedCodes: [...new Set([...base.verification.compilerValidatedCodes.filter(code => !replaced.has(code)), ...compiled])], stage: { completed: results.length, compiled: results.filter(record => record.status === 'compiled-awaiting-browser-verification').length, blocked: results.filter(record => record.status !== 'compiled-awaiting-browser-verification').length, currentCompilerSymbolCodes, inheritedSymbolCodes, results }, supersededCandidateCodes: [...replaced], productionWritePerformed: false } }
const file = path.join(output, process.argv[4] ?? `import-bundle-stage-${String(results.length).padStart(4, '0')}.json`)
const data = JSON.stringify(bundle)
fs.writeFileSync(file, data, { flag: 'wx' })
console.log(JSON.stringify({ file, assets: allAssets.length, browserVerified: verifiedCodes.size, completed: bundle.verification.stage.completed, compiled: bundle.verification.stage.compiled, blocked: bundle.verification.stage.blocked, sha256: crypto.createHash('sha256').update(data).digest('hex') }))
