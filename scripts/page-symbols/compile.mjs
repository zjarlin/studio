import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import crypto from 'node:crypto'
import { inspectInputContract } from './input-contract.mjs'
import { packagePath } from '../lib/packages.mjs'

const root = path.resolve(process.argv[2])
const output = path.resolve(process.argv[3])
const require = requireFrom(root)
const ts = require('typescript')
const vue = require('@vue/compiler-sfc')
const babel = require('@babel/core')
const jsxPlugin = require('@vue/babel-plugin-jsx')
const jsxTransform = (code, filename) => babel.transformSync(code, { filename, configFile: false, babelrc: false, plugins: [jsxPlugin] }).code
const vueRuntime = fs.readFileSync(packagePath(root, 'vue', 'dist/vue.runtime.global.prod.js'), 'utf8')
const load = (name) => import(pathToFileURL(path.join(root, name)))
const { compileSourcePackageWithNpm, createNpmResolver } = await load('studio/packages/biz/scada/scada-symbols/frontend/graphics/symbol-source-package/index.mjs')
const { symbolContentFromHtml } = await load('studio/packages/biz/scada/scada-symbols/frontend/graphics/symbol-editor/symbol-html-model.mjs')
const { validateSymbolDefinition } = await load('studio/packages/common/components/canvas-kernel/frontend/catalog/catalog.mjs')
const { emptyScene, validateScene } = await load('studio/packages/biz/scada/scada-kernel/frontend/graphics/scene.mjs')
const manifest = JSON.parse(fs.readFileSync(path.join(output, 'manifest.json'), 'utf8'))
const adapted = process.argv[4] === 'adapted'
const selected = process.argv[5]
const candidates = adapted ? JSON.parse(fs.readFileSync(path.join(output, selected ? 'adapted-selected-report.json' : 'adapted-report.json'), 'utf8')) : manifest.entries
const reportName = adapted ? 'adapted-compile-report.json' : 'compile-report.json'
const artifactName = adapted ? 'adapted-compiled-artifacts.json' : 'compiled-artifacts.json'
const results = []
const assets = []
const previousResults = selected && fs.existsSync(path.join(output, reportName)) ? JSON.parse(fs.readFileSync(path.join(output, reportName), 'utf8')) : []
const previousAssets = selected && fs.existsSync(path.join(output, artifactName)) ? JSON.parse(fs.readFileSync(path.join(output, artifactName), 'utf8')).assets : []
const selectedIds = new Set(candidates.map((entry) => entry.id))
const selectedCodes = new Set(candidates.flatMap((entry) => [`custom_source_${entry.id.slice('source-'.length)}`, `drawing_custom_source_${entry.id.slice('source-'.length)}`]))
const resolver = createNpmResolver()
const cache = new Map()
const cacheDirectory = path.join(root, '.page-symbol-cache/npm')
fs.mkdirSync(cacheDirectory, { recursive: true })
const digest = (value) => crypto.createHash('sha256').update(value).digest('hex')
async function resolveCached(url) {
  if (new URL(url).origin !== 'https://esm.sh') { throw new Error('依赖解析地址不属于配置的npm源') }
  const file = path.join(cacheDirectory, `${digest(url)}.json`)
  if (fs.existsSync(file)) {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (saved.request !== url || saved.sha256 !== digest(saved.result.code) || new URL(saved.result.url).origin !== 'https://esm.sh') { throw new Error('npm缓存来源或hash不匹配') }
    return saved.result
  }
  const result = await resolver(url)
  fs.writeFileSync(file, JSON.stringify({ request: url, result, sha256: digest(result.code) }))
  return result
}
const npmResolver = (url) => {
  if (!cache.has(url)) { cache.set(url, resolveCached(url)) }
  return cache.get(url)
}
fs.mkdirSync(path.join(output, 'compiled'), { recursive: true })
for (const entry of candidates.filter((entry) => !entry.blockers.length)) {
  const sourcePackage = JSON.parse(fs.readFileSync(path.join(output, adapted ? 'adapted' : 'normalized', `${entry.id}.json`), 'utf8'))
  const fileSizes = sourcePackage.files.map((file) => ({ path: file.path, bytes: Buffer.byteLength(file.content) }))
  const report = { entry: entry.entry, id: entry.id, files: sourcePackage.files.length, sourceBytes: fileSizes.reduce((sum, file) => sum + file.bytes, 0), largestFile: fileSizes.reduce((largest, file) => file.bytes > largest.bytes ? file : largest, { path: '', bytes: 0 }) }
  report.inputContract = inspectInputContract(sourcePackage, ts, vue)
  try {
    const compiled = await compileSourcePackageWithNpm(sourcePackage, { typescript: ts, vueRuntime, npmResolver, jsxTransform })
    const symbolCode = `custom_source_${entry.id.slice('source-'.length)}`
    report.symbolCode = symbolCode
    const content = symbolContentFromHtml({ category: '源码界面', width: 1024, height: 768, source: compiled.html, sourcePackage })
    const name = path.basename(entry.entry).replace(/\.vue$/, '')
    const definition = validateSymbolDefinition({ code: symbolCode, name, ...content })
    const scene = emptyScene()
    scene.nodes = [{ id: `node-${entry.id}`, symbol: symbolCode, x: 16, y: 0, scale: 1, rotation: 0, label: '', state: 'idle' }]
    validateScene(scene, [definition])
    const symbol = { code: symbolCode, name, kind: 'SYMBOL', content }
    const drawing = { code: `drawing_${symbolCode}`, name, kind: 'SCREEN', content: { id: `drawing_${symbolCode}`, name, editor: 'drawing', scadaDrawing: scene } }
    assets.push(symbol, drawing)
    fs.writeFileSync(path.join(output, 'compiled', `${entry.id}.json`), JSON.stringify({ symbol, drawing, npmLock: compiled.npmLock }))
    Object.assign(report, { status: 'compiled-awaiting-browser-verification', htmlBytes: Buffer.byteLength(compiled.html), assetBytes: Buffer.byteLength(JSON.stringify(content)), npmModules: compiled.npmLock.length })
  } catch (error) {
    Object.assign(report, { status: 'compile-blocked', error: error.message, diagnostic: error.diagnostic ?? null })
  }
  results.push(report)
  console.log(JSON.stringify(report))
  fs.writeFileSync(path.join(output, reportName), JSON.stringify([...previousResults.filter((entry) => !selectedIds.has(entry.id)), ...results], null, 2) + '\n')
}
fs.writeFileSync(path.join(output, artifactName), JSON.stringify({ version: 1, status: 'awaiting-browser-verification', assets: [...previousAssets.filter((asset) => !selectedCodes.has(asset.code)), ...assets] }, null, 2) + '\n')
console.log(JSON.stringify({ attempted: results.length, compiled: results.filter((result) => result.status.startsWith('compiled')).length, assets: assets.length }))
