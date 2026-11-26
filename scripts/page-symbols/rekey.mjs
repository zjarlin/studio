import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
const root = path.resolve(process.argv[2])
const output = path.resolve(process.argv[3])
const { validateSymbolDefinition } = await import(pathToFileURL(path.join(root, 'studio/packages/common/components/canvas-kernel/frontend/catalog/catalog.mjs')))
const { validateScene } = await import(pathToFileURL(path.join(root, 'studio/packages/biz/scada/scada-kernel/frontend/graphics/scene.mjs')))
const files = ['compiled-artifacts.json', 'navigation-artifacts.json', 'pagination-artifacts.json', ...fs.readdirSync(path.join(output, 'compiled')).map((name) => `compiled/${name}`)]
const code = (value) => value.startsWith('custom_') ? value : value.startsWith('source-') ? `custom_source_${value.slice(7)}` : `custom_${value}`
for (const file of files) {
  const target = path.join(output, file)
  if (!fs.existsSync(target)) { continue }
  const document = JSON.parse(fs.readFileSync(target, 'utf8'))
  const assets = document.assets ?? [document.symbol, document.drawing]
  for (const asset of assets) {
    if (asset.kind === 'SYMBOL') { asset.code = code(asset.code) }
    if (asset.kind === 'SCREEN') {
      for (const node of asset.content.scadaDrawing.nodes) { node.symbol = code(node.symbol) }
      asset.code = `drawing_${asset.content.scadaDrawing.nodes[0].symbol}`
      asset.content.id = asset.code
    }
  }
  const catalog = assets.filter((asset) => asset.kind === 'SYMBOL').map((asset) => validateSymbolDefinition({ code: asset.code, name: asset.name, ...asset.content }))
  for (const asset of assets.filter((asset) => asset.kind === 'SCREEN')) { validateScene(asset.content.scadaDrawing, catalog) }
  fs.writeFileSync(target, JSON.stringify(document, null, 2))
}
