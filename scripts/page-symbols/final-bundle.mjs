import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { validateBundleAssets } from './validate-bundle.mjs'

const configFile = path.resolve(process.argv[2])
const config = JSON.parse(fs.readFileSync(configFile))
const resolve = file => path.resolve(path.dirname(configFile), file)
const read = file => JSON.parse(fs.readFileSync(resolve(file)))
const fileHash = file => crypto.createHash('sha256').update(fs.readFileSync(resolve(file))).digest('hex')
const hash = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex')
const assets = new Map()
const artifacts = new Map()
const classifications = new Map(read(`${config.primary}/adapted-report.json`).map(record => [record.id, { ...record, status: 'adaptation-blocked' }]))
const history = []
const insert = asset => assets.set(`${asset.kind}:${asset.code}`, asset)
for (const directory of [config.primary, ...(config.supplements ?? [])]) {
  const records = read(`${directory}/adapted-compile-report.json`)
  for (const record of records) {
    assert(classifications.has(record.id), `补充源码不属于原始总账：${record.id}`)
    history.push({ directory, ...record })
    const previous = classifications.get(record.id)
    if (record.status !== 'compiled-awaiting-browser-verification') {
      if (previous.status !== 'compiled-awaiting-browser-verification') { classifications.set(record.id, { ...previous, ...record, directory }) }
      continue
    }
    const file = `${directory}/compiled/${record.id}.json`
    const artifact = read(file)
    assert.equal(artifact.symbol.code, `custom_source_${record.id.slice(7)}`)
    for (const asset of [artifact.symbol, artifact.drawing]) { insert(asset) }
    artifacts.set(artifact.symbol.code, { file, sha256: hash(artifact), fileSha256: fileHash(file), assetCodes: [artifact.symbol.code, artifact.drawing.code] })
    classifications.set(record.id, { ...previous, ...record, directory, artifactSha256: hash(artifact) })
  }
}
for (const file of config.additionalArtifacts ?? []) {
  const artifact = read(file)
  const entries = artifact.assets ?? [artifact.symbol, artifact.drawing]
  assert(entries.every(Boolean), `附加产物格式错误：${file}`)
  for (const asset of entries) { insert(asset) }
  for (const symbol of entries.filter(asset => asset.kind === 'SYMBOL')) {
    artifacts.set(symbol.code, { file, sha256: hash(artifact), fileSha256: fileHash(file), assetCodes: entries.filter(asset => asset.kind !== 'API').map(asset => asset.code) })
    const id = config.sourceIds?.[symbol.code] ?? symbol.code.replace(/^custom_source_/, 'source-')
    if (classifications.has(id)) { classifications.set(id, { ...classifications.get(id), status: 'compiled-awaiting-browser-verification', previousBlockers: classifications.get(id).blockers, blockers: [], artifactSha256: hash(artifact), file }) }
  }
}
for (const file of config.apiFiles) {
  for (const asset of read(file).assets) {
    assert.equal(asset.kind, 'API')
    const previous = assets.get(`API:${asset.code}`)
    assert(!previous || hash(previous) === hash(asset), `同code API内容冲突：${asset.code}`)
    insert(asset)
  }
}
const proofFiles = [...(config.proofs ?? [])]
for (const directory of [config.primary, ...(config.supplements ?? [])]) {
  for (const name of fs.readdirSync(resolve(directory)).filter(name => name.startsWith('browser-'))) {
    const file = `${directory}/${name}/checks.json`
    if (fs.existsSync(resolve(file))) { proofFiles.push(file) }
  }
}
const browserVerifiedCodes = new Set()
const browserEvidence = []
const rejectedBrowserEvidence = []
for (const file of [...new Set(proofFiles)]) {
  const proof = read(file)
  const artifact = artifacts.get(proof.symbolCode)
  const expectedChecks = config.proofExpectations?.[proof.symbolCode]
  if (!Number.isInteger(expectedChecks) || proof.checks?.length !== expectedChecks) {
    rejectedBrowserEvidence.push({ file, symbolCode: proof.symbolCode, reason: '验收数量未配置或不匹配', expectedChecks, actualChecks: proof.checks?.length })
    continue
  }
  if (!artifact || ![artifact.sha256, artifact.fileSha256].includes(proof.artifactSha256) || !proof.checks?.length || !proof.checks.every(check => check.passed) || proof.errors?.length || proof.external?.length || proof.externalRequests?.length) { continue }
  for (const code of artifact.assetCodes) { browserVerifiedCodes.add(code) }
  browserEvidence.push({ file, symbolCode: proof.symbolCode, artifactSha256: proof.artifactSha256, checks: proof.checks })
}
const results = [...classifications.values()]
assert.equal(results.length, 405, '原始405源码总账不可缩水')
const allAssets = [...assets.values()]
const modelValidation = validateBundleAssets(allAssets)
const verification = {
  modelValidation,
  priorFailures: (config.priorFailureFiles ?? []).map(file => read(file)),
  fullInventory: read(`${config.primary}/manifest.json`).summary,
  browserVerifiedCodes: [...browserVerifiedCodes], browserEvidence, rejectedBrowserEvidence,
  compilerValidatedCodes: allAssets.filter(asset => asset.kind !== 'API').map(asset => asset.code),
  apiSchemaValidatedCodes: allAssets.filter(asset => asset.kind === 'API').map(asset => asset.code),
  sourceClassification: results, compilationHistory: history,
  artifactProvenance: [...artifacts.entries()].map(([symbolCode, entry]) => ({ symbolCode, ...entry })),
  additionalProvenance: (config.provenanceFiles ?? []).map(file => ({ file, sha256: fileHash(file) })),
  compilerProvenance: config.compilerProvenance ?? { note: '各产物保留实际批次源码与npmLock；未重编的批次不声明使用后来变更的npm peer解析器。' },
  inheritedSymbolCodes: [], productionWritePerformed: false
}
const bundle = { version: 1, assets: allAssets, verification }
const data = JSON.stringify(bundle)
fs.writeFileSync(resolve(config.destination), data, { flag: 'wx' })
console.log(JSON.stringify({ file: resolve(config.destination), assets: allAssets.length, compiledSources: results.filter(record => record.status === 'compiled-awaiting-browser-verification').length, blockedSources: results.filter(record => record.status !== 'compiled-awaiting-browser-verification').length, browserVerified: browserVerifiedCodes.size, sha256: crypto.createHash('sha256').update(data).digest('hex') }))
