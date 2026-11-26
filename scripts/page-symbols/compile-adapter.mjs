import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'

const root = path.resolve(process.argv[2])
const output = path.resolve(process.argv[3])
const require = createRequire(path.join(root, 'ui/package.json'))
const load = (name) => import(pathToFileURL(path.join(root, name)))
const { compileSourcePackageWithNpm } = await load('studio/packages/biz/scada/scada-symbols/frontend/graphics/symbol-source-package/index.mjs')
const { symbolContentFromHtml } = await load('studio/packages/biz/scada/scada-symbols/frontend/graphics/symbol-editor/symbol-html-model.mjs')
const { validateSymbolDefinition } = await load('studio/packages/common/components/canvas-kernel/frontend/catalog/catalog.mjs')
const { emptyScene, validateScene } = await load('studio/packages/biz/scada/scada-kernel/frontend/graphics/scene.mjs')
const pagination = process.argv[4] === 'pagination'
const entry = pagination ? 'studio/packages/biz/scada/scada-ui/frontend/page-symbols/PaginationAdapter.vue' : 'studio/packages/biz/scada/scada-ui/frontend/page-symbols/CanvasNavigationAdapter.vue'
const child = pagination ? 'studio/packages/common/ui-kit/frontend/components/pagination/Pagination.vue' : 'studio/packages/biz/scada/scada-editor/frontend/graphics/CanvasNavigation.vue'
const sourcePackage = { version: 1, entry, dependencies: ['vue'], files: [entry, child].map((name) => ({ path: name, content: fs.readFileSync(path.join(root, name), 'utf8') })) }
if (process.env.PAGE_SYMBOL_NEGATIVE === 'interaction') {
  const adapter = sourcePackage.files.find((file) => file.path === entry)
  adapter.content = adapter.content.replace('@zoom-in="scale += 0.25"', '@zoom-in="scale += 0"')
}
fs.mkdirSync(output, { recursive: true })
if (pagination) { sourcePackage.npmDependencies = { 'element-plus': JSON.parse(fs.readFileSync(path.join(root, 'ui/node_modules/element-plus/package.json'), 'utf8')).version } }
const compiled = await compileSourcePackageWithNpm(sourcePackage, { typescript: require('typescript'), vueRuntime: fs.readFileSync(path.join(root, 'ui/node_modules/vue/dist/vue.runtime.global.prod.js'), 'utf8') })
const code = pagination ? 'custom_existing_pagination' : 'custom_existing_canvas_navigation'
const name = pagination ? '分页控件' : '画布导航控件'
const content = symbolContentFromHtml({ category: '源码界面', width: pagination ? 1024 : 480, height: 240, parameters: pagination ? [{ name: 'total', type: 'number', value: 200 }] : [], source: compiled.html, sourcePackage })
const definition = validateSymbolDefinition({ code, name, ...content })
const scene = emptyScene()
scene.nodes = [{ id: 'navigation', symbol: code, x: 60, y: 80, scale: 1, rotation: 0, label: '', state: 'idle' }]
validateScene(scene, [definition])
const assets = [{ kind: 'SYMBOL', code, name, content }, { kind: 'SCREEN', code: `drawing_${code}`, name, content: { id: `drawing_${code}`, name, editor: 'drawing', scadaDrawing: scene } }]
fs.writeFileSync(path.join(output, pagination ? 'pagination-artifacts.json' : 'navigation-artifacts.json'), JSON.stringify({ version: 1, assets }, null, 2))
console.log(JSON.stringify({ adapter: code, sourceFiles: sourcePackage.files.length, bytes: Buffer.byteLength(compiled.html) }))
