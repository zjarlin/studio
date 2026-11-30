import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import crypto from 'node:crypto'
import { createRequire } from 'node:module'
import { createArchiveReader } from './archive-source.mjs'
import { extractSourceApiCalls } from './source-api-calls.mjs'
import { requireFrom } from '../lib/packages.mjs'

const root = path.resolve(process.argv[2])
const output = path.resolve(process.argv[3])
const manifest = JSON.parse(fs.readFileSync(path.join(output, 'manifest.json'), 'utf8'))
const require = requireFrom(root)
const ts = require('typescript')
const archivedSource = createArchiveReader(root, output, manifest)
const overrideFile = path.join(output, 'source-overrides.json')
const overrideSources = fs.existsSync(overrideFile)
  ? JSON.parse(fs.readFileSync(overrideFile, 'utf8')).sources
  : []
const overridePaths = new Set(overrideSources.map((source) => source.path))
const hash = (value) => crypto.createHash('sha256').update(value).digest('hex')
const sources = manifest.sources.map((source) => {
  if (!overridePaths.has(source.path)) { return source }
  const archived = archivedSource(source.path)
  if (!archived.override) { throw new Error(`源码覆盖未生效：${source.path}`) }
  return { ...source, sha256: hash(archived.content), apiCalls: extractSourceApiCalls(ts, archived.content, source.path) }
})
const baselinePaths = new Set(manifest.sources.map((source) => source.path))
for (const source of overrideSources) {
  if (baselinePaths.has(source.path) || source.newSource !== true) { continue }
  const archived = archivedSource(source.path)
  if (!archived.override) { throw new Error(`新增源码覆盖未生效：${source.path}`) }
  sources.push({
    path: source.path,
    sha256: hash(archived.content),
    apiCalls: extractSourceApiCalls(ts, archived.content, source.path)
  })
}
const { emptyScene, validateScene } = await import(pathToFileURL(path.join(root, 'studio/packages/biz/scada/scada-kernel/frontend/graphics/scene.mjs')))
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
const apiMappings = sources.flatMap((source) => source.apiCalls.filter((call) => /request|http|axios|client/i.test(call.receiver)).map((call) => ({
  id: `api-${crypto.createHash('sha256').update(`${source.path}:${call.offset}:${call.call}`).digest('hex').slice(0, 20)}`,
  source: { path: source.path, sha256: source.sha256, offset: call.offset, call: call.call },
  method: call.method.toUpperCase(),
  consumerEntries: manifest.entries.filter((entry) => entry.files.some((file) => file.path === source.path)).map((entry) => entry.entry),
  contract: 'studio/packages/common/components/online-openapi/frontend/api-content.mjs#validateApiContent',
  transport: 'host-authenticated-request',
  status: 'requires-request-argument-and-response-adapter',
  publishable: false
})))
fs.writeFileSync(path.join(output, 'migration-plans.json'), JSON.stringify({ version: 1, drawings, apiMappings }, null, 2) + '\n')
console.log(JSON.stringify({ drawingPlans: drawings.length, apiCallMappings: apiMappings.length, publishable: 0 }))
