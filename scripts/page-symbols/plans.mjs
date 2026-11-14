import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import crypto from 'node:crypto'

const root = path.resolve(process.argv[2])
const output = path.resolve(process.argv[3])
const manifest = JSON.parse(fs.readFileSync(path.join(output, 'manifest.json'), 'utf8'))
const { emptyScene, validateScene } = await import(pathToFileURL(path.join(root, 'studio/packages/biz/scada-ui/src/graphics/scene.mjs')))
const drawings = manifest.entries.map((entry) => {
  const scene = emptyScene()
  validateScene(scene)
  return {
    sourceEntry: entry.entry,
    sourcePackage: entry.package,
    symbolCode: `custom_source_${entry.id.slice('source-'.length)}`,
    status: entry.status,
    viewport: { width: scene.width, height: scene.height },
    plannedNode: { id: `node-${entry.id}`, symbol: `custom_source_${entry.id.slice('source-'.length)}`, x: 16, y: 0, scale: 1, rotation: 0, label: '', state: 'idle' },
    blockers: [...entry.blockers, 'compile-source-package', 'save-global-symbol', 'validate-scene-with-saved-symbol', 'browser-real-input-verification'],
    publishable: false
  }
})
const apiMappings = manifest.sources.flatMap((source) => source.apiCalls.filter((call) => /request|http|axios|client/i.test(call.receiver)).map((call) => ({
  id: `api-${crypto.createHash('sha256').update(`${source.path}:${call.offset}:${call.call}`).digest('hex').slice(0, 20)}`,
  source: { path: source.path, sha256: source.sha256, offset: call.offset, call: call.call },
  method: call.method.toUpperCase(),
  consumerEntries: manifest.entries.filter((entry) => entry.files.some((file) => file.path === source.path)).map((entry) => entry.entry),
  contract: 'studio/packages/common/online-openapi/src/api-content.mjs#validateApiContent',
  transport: 'host-authenticated-request',
  status: 'requires-request-argument-and-response-adapter',
  publishable: false
})))
fs.writeFileSync(path.join(output, 'migration-plans.json'), JSON.stringify({ version: 1, drawings, apiMappings }, null, 2) + '\n')
console.log(JSON.stringify({ drawingPlans: drawings.length, apiCallMappings: apiMappings.length, publishable: 0 }))
