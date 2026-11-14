import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'

const output = path.resolve(process.argv[2])
const read = (name) => JSON.parse(fs.readFileSync(path.join(output, name), 'utf8'))
const initialCandidates = read('compiled-artifacts.json').assets
const adaptedCandidates = fs.existsSync(path.join(output, 'adapted-compiled-artifacts.json')) ? read('adapted-compiled-artifacts.json').assets : []
const candidateMap = new Map(initialCandidates.map((asset) => [`${asset.kind}:${asset.code}`, asset]))
const supersededCandidateCodes = []
for (const asset of adaptedCandidates) {
  const key = `${asset.kind}:${asset.code}`
  if (candidateMap.has(key)) { supersededCandidateCodes.push(asset.code) }
  candidateMap.set(key, asset)
}
const candidates = [...candidateMap.values()]
const navigation = read('navigation-artifacts.json').assets
const checks = read('browser/checks.json')
assert(checks.checks.length >= 3 && checks.checks.every((check) => check.passed), '浏览器验收必须全绿才能生成已验证导入包')
assert.equal(checks.errors.length, 0)
assert.equal((checks.externalRequests ?? []).length, 0)
const verified = [...navigation]
const browserEvidence = []
for (const directory of fs.readdirSync(output).filter((name) => name.startsWith('browser-'))) {
  const file = path.join(output, directory, 'checks.json')
  if (!fs.existsSync(file)) { continue }
  const proof = JSON.parse(fs.readFileSync(file, 'utf8'))
  if (!proof.checks?.length || !proof.checks.every((check) => check.passed) || proof.errors?.length || proof.external?.length || !/^custom_source_[a-f0-9]+$/.test(proof.symbolCode ?? '')) { continue }
  const artifact = read(`compiled/source-${proof.symbolCode.slice('custom_source_'.length)}.json`)
  const digest = crypto.createHash('sha256').update(JSON.stringify(artifact)).digest('hex')
  if (proof.artifactSha256 !== digest) { continue }
  if ([artifact.symbol, artifact.drawing].some((asset) => JSON.stringify(candidateMap.get(`${asset.kind}:${asset.code}`)) !== JSON.stringify(asset))) { continue }
  for (const asset of [artifact.symbol, artifact.drawing]) {
    assert(candidateMap.has(`${asset.kind}:${asset.code}`), `验收资产未包含于候选：${asset.code}`)
    verified.push(asset)
  }
  browserEvidence.push({ directory, symbolCode: proof.symbolCode, artifactSha256: digest, checks: proof.checks })
}
const apis = [...read('api-adapters.json').assets, ...(fs.existsSync(path.join(output, 'host-api-assets.json')) ? read('host-api-assets.json').assets : [])]
const identities = new Set()
for (const asset of [...candidates, ...navigation, ...apis]) {
  const identity = `${asset.kind}:${asset.code}`
  assert(!identities.has(identity), `重复资产：${identity}`)
  identities.add(identity)
}
const bundle = {
  version: 1,
  assets: [...candidates, ...navigation, ...apis],
  verification: {
    browserVerifiedCodes: verified.map((asset) => asset.code),
    browserEvidence,
    compilerValidatedCodes: candidates.map((asset) => asset.code),
    apiSchemaValidatedCodes: apis.map((asset) => asset.code),
    fullInventory: read('manifest.json').summary,
    supersededCandidateCodes,
    productionWritePerformed: false
  }
}
fs.writeFileSync(path.join(output, 'import-bundle.json'), JSON.stringify(bundle, null, 2))
fs.writeFileSync(path.join(output, 'verified-artifacts.json'), JSON.stringify({ version: 1, assets: verified, verification: { navigation: checks, browserEvidence } }, null, 2))
console.log(JSON.stringify({ totalAssets: bundle.assets.length, browserVerified: verified.length, apiSchemaValidated: apis.length }))
