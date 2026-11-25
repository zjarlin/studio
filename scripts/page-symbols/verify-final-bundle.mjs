import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { symbolContentFromHtml } from '../../packages/biz/scada/scada-symbols/frontend/graphics/symbol-editor/symbol-html-model.mjs'
import { emptyScene } from '../../packages/biz/scada/scada-kernel/frontend/graphics/scene.mjs'
import { validateBundleAssets } from './validate-bundle.mjs'
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'page-bundle-proof-'))
const write = (name, value) => fs.writeFileSync(path.join(directory, name), JSON.stringify(value))
try {
  fs.mkdirSync(path.join(directory, 'primary'))
  write('primary/adapted-report.json', Array.from({ length: 405 }, (_, index) => ({ id: `source-${index}`, blockers: ['fixture-blocker'] })))
  write('primary/adapted-compile-report.json', [])
  write('primary/manifest.json', { summary: { count: 405 } })
  write('apis.json', { assets: [] })
  const content = symbolContentFromHtml({ category: '源码界面', width: 1024, height: 768, source: '<div>fixture</div>' })
  const scene = emptyScene()
  scene.nodes = [{ id: 'fixture', symbol: 'custom_source_0', x: 0, y: 0, scale: 1, rotation: 0, label: '', state: 'idle' }]
  const artifact = { symbol: { kind: 'SYMBOL', code: 'custom_source_0', name: '测试图元', content }, drawing: { kind: 'SCREEN', code: 'drawing_custom_source_0', name: '测试图纸', content: { id: 'drawing_custom_source_0', name: '测试图纸', editor: 'drawing', scadaDrawing: scene } }, npmLock: [] }
  const valid = [artifact.symbol, artifact.drawing, { kind: 'API', code: 'fixture_api', content: { transport: 'host', method: 'GET', url: '/fixture' } }]
  assert.deepEqual(validateBundleAssets(valid), { symbols: 1, screens: 1, apis: 1 })
  const oversized = structuredClone(valid)
  oversized[0].content.width = 1180
  assert.throws(() => validateBundleAssets(oversized), /SYMBOL:custom_source_0/)
  const dangling = structuredClone(valid)
  dangling[1].content.scadaDrawing.nodes[0].symbol = 'custom_missing'
  assert.throws(() => validateBundleAssets(dangling), /SCREEN:drawing_custom_source_0/)
  const invalidApi = structuredClone(valid)
  invalidApi[2].content.method = 'INVALID'
  assert.throws(() => validateBundleAssets(invalidApi), /API:fixture_api/)
  write('artifact.json', artifact)
  const proof = { symbolCode: artifact.symbol.code, artifactSha256: crypto.createHash('sha256').update(JSON.stringify(artifact)).digest('hex'), checks: [{ passed: true }], errors: [], external: [] }
  const config = { primary: 'primary', additionalArtifacts: ['artifact.json'], apiFiles: ['apis.json'], proofs: ['checks.json'], proofExpectations: { custom_source_0: 2 } }
  for (const [name, checks, digest, expected] of [['partial', [{ passed: true }], proof.artifactSha256, 0], ['complete', [{ passed: true }, { passed: true }], proof.artifactSha256, 2], ['tampered', [{ passed: true }, { passed: true }], 'wrong-hash', 0]]) {
    write('checks.json', { ...proof, checks, artifactSha256: digest })
    write('config.json', { ...config, destination: `${name}.json` })
    const run = spawnSync(process.execPath, [new URL('./final-bundle.mjs', import.meta.url).pathname, path.join(directory, 'config.json')], { encoding: 'utf8' })
    assert.equal(run.status, 0, run.stderr)
    const result = JSON.parse(fs.readFileSync(path.join(directory, `${name}.json`)))
    assert.equal(result.verification.browserVerifiedCodes.length, expected, name)
    assert.equal(result.verification.sourceClassification.length, 405)
    assert.equal(result.verification.inheritedSymbolCodes.length, 0)
  }
  console.log(JSON.stringify({ checks: 7, passed: true, scenarios: ['partial-rejected', 'complete-accepted', 'hash-mismatch-rejected', 'valid-models', 'oversized-symbol-rejected', 'dangling-scene-rejected', 'invalid-api-rejected'] }))
} finally { fs.rmSync(directory, { recursive: true }) }
