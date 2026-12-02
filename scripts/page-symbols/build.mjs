import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { createRequire } from 'node:module'
import { inspectSourceRouteSource } from './route-capabilities.mjs'
import { fileURLToPath } from 'node:url'
import { hostRootFrom, packageManifest, requireFrom } from '../lib/packages.mjs'

const root = path.resolve(process.argv[2] ?? hostRootFrom(import.meta.url))
// 默认落仓库根的 `output/`（已被 .gitignore 覆盖）：这里是**生成物**——406 份源码闭包
// 归档 + 一份 manifest，合计 88 MB，每次 `verify.mjs` 都会整份重写。放进 `ui/scripts/**`
// 会让它看起来像源码，实际没有任何代码读它（只有 `verify.mjs` 自己回头核对）。
const output = path.resolve(process.argv[3] ?? path.join(root, 'output/page-symbol-assets'))
const require = requireFrom(root)
const ts = require('typescript')
const vue = require('@vue/compiler-sfc')
const template = require('@vue/compiler-dom')
const hash = (value) => crypto.createHash('sha256').update(value).digest('hex')
const relative = (value) => path.relative(root, value).split(path.sep).join('/')
const read = (file) => fs.readFileSync(file, 'utf8')
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)).flatMap((entry) => entry.isDirectory() ? (entry.name === 'node_modules' ? [] : walk(path.join(dir, entry.name))) : [path.join(dir, entry.name)])
const config = ts.readConfigFile(path.join(root, 'ui/tsconfig.json'), ts.sys.readFile)
if (config.error) { throw new Error(ts.flattenDiagnosticMessageText(config.error.messageText, '\n')) }
const aliases = Object.entries(config.config.compilerOptions.paths).filter(([key]) => key !== '*').sort(([a], [b]) => b.length - a.length)
const sources = new Map()
const bare = new Map()
const resolveFile = (value) => [value, ...['.ts', '.tsx', '.js', '.mjs', '.vue', '.json'].map((suffix) => value + suffix), ...['index.ts', 'index.js', 'index.mjs'].map((name) => path.join(value, name))].find((candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile())
function resolveImport(specifier, importer) {
  const clean = specifier.split('?')[0]
  if (clean.startsWith('.')) { return resolveFile(path.resolve(path.dirname(importer), clean)) }
  for (const [key, values] of aliases) {
    const prefix = key.replace(/\*$/, '')
    if (key.includes('*') ? clean.startsWith(prefix) : clean === key) {
      return resolveFile(path.resolve(root, 'ui', values[0].replace('*', clean.slice(prefix.length))))
    }
  }
  return null
}
function inspect(file) {
  if (sources.has(file)) { return sources.get(file) }
  const bytes = fs.readFileSync(file)
  const binary = /\.(png|jpe?g|gif|webp|ico|woff2?|ttf|wasm|pdf|zip)$/i.test(file)
  const content = binary ? bytes.toString('base64') : bytes.toString('utf8')
  const item = { path: relative(file), content, sha256: hash(bytes), ...(binary ? { encoding: 'base64' } : {}), imports: [], metadata: [], apiCalls: [], blockers: [] }
  sources.set(file, item)
  if (binary) { item.blockers.push('binary-asset-requires-bundler'); return item }
  if (!/\.(vue|[cm]?[jt]sx?)$/.test(file)) { return item }
  const scripts = []
  const componentTags = new Set()
  const importedNames = new Set()
  if (file.endsWith('.vue')) {
    const parsed = vue.parse(content, { filename: file })
    if (parsed.errors.length) { throw new Error(`${file}: ${parsed.errors.join('; ')}`) }
    for (const block of [parsed.descriptor.script, parsed.descriptor.scriptSetup]) {
      if (block) { scripts.push({ content: block.content, offset: block.loc.start.offset }) }
    }
    const block = parsed.descriptor.template
    if (block) {
      const ast = template.parse(block.content)
      const visit = (node) => {
        if (node.type === 1 && node.tagType === 1 && !['component', 'slot', 'template', 'Transition', 'TransitionGroup', 'KeepAlive', 'Suspense', 'Teleport'].includes(node.tag)) { componentTags.add(node.tag) }
        for (const prop of node.props ?? []) {
          if (prop.type === 7 && !['if', 'else', 'else-if', 'for', 'bind', 'on', 'model', 'show', 'html', 'text', 'once', 'memo', 'slot', 'pre', 'cloak'].includes(prop.name)) { item.blockers.push(`host-directive:${prop.name}`) }
          if (prop.type === 7 && prop.name === 'meta') { item.metadata.push({ expression: prop.exp?.content ?? '', source: prop.loc.source, offset: block.loc.start.offset + prop.loc.start.offset }) }
          if (prop.type === 6 && ['src', 'href'].includes(prop.name) && prop.value?.content.startsWith('.')) { addImport(prop.value.content, block.loc.start.offset + prop.value.loc.start.offset + 1, 'template-asset') }
        }
        for (const child of node.children ?? []) { visit(child) }
      }
      visit(ast)
    }
    for (const block of [...parsed.descriptor.styles, ...parsed.descriptor.customBlocks]) {
      if (block.src) { item.blockers.push(`external-sfc-block:${block.src}`) }
      if (block.lang && block.lang !== 'css') { item.blockers.push(`style-preprocessor:${block.lang}`) }
      for (const match of block.content.matchAll(/(?:url\(\s*['"]?|@import\s+['"])(\.[^'"\s)]+)/g)) { addImport(match[1], block.loc.start.offset + match.index + match[0].indexOf(match[1]), 'style-asset') }
    }
  } else { scripts.push({ content, offset: 0 }) }
  function addImport(specifier, offset, kind) {
    const local = resolveImport(specifier, file)
    const unresolvedLocal = specifier.startsWith('.') || aliases.some(([key]) => specifier.startsWith(key.replace(/\*$/, '')))
    const entry = { specifier, offset, kind, target: local ? relative(local) : null }
    item.imports.push(entry)
    if (local) { inspect(local); return }
    if (unresolvedLocal) { item.blockers.push(`unresolved-import:${specifier}`); return }
    const name = specifier.startsWith('@') ? specifier.split('/').slice(0, 2).join('/') : specifier.split('/')[0]
    if (!bare.has(name)) {
      const installed = packageManifest(root, name)
      bare.set(name, installed === undefined ? null : JSON.parse(read(installed)).version)
    }
    if (!bare.get(name)) { item.blockers.push(`uninstalled-package:${name}`) }
    if (name === 'pinia') { item.blockers.push(`host-context:${name}`) }
  }
  const routeCapabilities = inspectSourceRouteSource(content, file, { ts, vue })
  item.blockers.push(...routeCapabilities.blockers)
  for (const script of scripts) {
    const ast = ts.createSourceFile(file, script.content, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
    const visit = (node) => {
      if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
        if (ts.isImportDeclaration(node)) {
          const clause = node.importClause
          if (clause?.name) { importedNames.add(clause.name.text) }
          if (clause?.namedBindings && ts.isNamedImports(clause.namedBindings)) { for (const element of clause.namedBindings.elements) { importedNames.add(element.name.text) } }
        }
        addImport(node.moduleSpecifier.text, script.offset + node.moduleSpecifier.getStart(ast) + 1, 'module')
      }
      if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || node.expression.getText(ast) === 'require')) {
        const argument = node.arguments[0]
        if (argument && ts.isStringLiteral(argument)) { addImport(argument.text, script.offset + argument.getStart(ast) + 1, 'dynamic-module') }
        else { item.blockers.push(`dynamic-import:${script.offset + node.getStart(ast)}`) }
      }
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && /^(get|post|put|patch|delete|download|upload)$/.test(node.expression.name.text)) { item.apiCalls.push({ offset: script.offset + node.getStart(ast), call: node.getText(ast), method: node.expression.name.text, receiver: node.expression.expression.getText(ast) }) }
      if (ts.isCallExpression(node) && node.expression.getText(ast).startsWith('import.meta.glob')) { item.blockers.push(`nested-glob:${script.offset + node.getStart(ast)}`) }
      ts.forEachChild(node, visit)
    }
    visit(ast)
  }
  const normalizeTag = (name) => name.replace(/-/g, '').toLowerCase()
  const importedTags = new Set([...importedNames].map(normalizeTag))
  for (const tag of componentTags) { if (!importedTags.has(normalizeTag(tag))) { item.blockers.push(`host-global-component:${tag}`) } }
  const autoCalls = ['ref', 'reactive', 'computed', 'watch', 'watchEffect', 'onMounted', 'onUnmounted', 'nextTick', 'useRouter', 'useRoute', 'useI18n', 'useMessage']
  for (const name of autoCalls) { if (!importedNames.has(name) && scripts.some((script) => new RegExp(`\\b${name}\\s*\\(`).test(script.content))) { item.blockers.push(`host-auto-import:${name}`) } }
  if (content.includes('import.meta.env')) { item.blockers.push('host-build-environment') }
  if (relative(file).startsWith('ui/src/')) { item.blockers.push('host-source-service') }
  return item
}
const pageFiles = ['biz', 'system', 'common'].flatMap((group) => fs.readdirSync(path.join(root, 'studio/packages', group)).map((name) => path.join(root, 'studio/packages', group, name, 'pages.ts')).filter(fs.existsSync)).sort()
const entries = []
for (const pages of pageFiles) {
  const ast = ts.createSourceFile(pages, read(pages), ts.ScriptTarget.Latest, true)
  const patterns = []
  const visit = (node) => {
    if (ts.isCallExpression(node) && node.expression.getText(ast) === 'import.meta.glob') {
      if (!ts.isStringLiteral(node.arguments[0])) { throw new Error(`不支持的页面 glob：${pages}`) }
      patterns.push(node.arguments[0].text)
    }
    ts.forEachChild(node, visit)
  }
  visit(ast)
  if (patterns.length !== 1) { throw new Error(`页面 glob 数量异常：${pages}`) }
  const glob = patterns[0]
  const variants = glob.includes('{vue,tsx}') ? ['vue', 'tsx'].map((suffix) => glob.replace('{vue,tsx}', suffix)) : [glob]
  const expressions = variants.map((pattern) => new RegExp('^' + pattern.replace(/^\.\//, '').replace(/[.+^$()|[\]\\]/g, '\\$&').replace(/\*\*\//g, '\u0000').replace(/\*/g, '[^/]*').replace(/\u0000/g, '(?:.*/)?') + '$'))
  // 页面目录从 glob 本身推：`./frontend/views/**/*.{vue,tsx}` → `frontend/views`。
  // 不要写死 `src/views`／`frontend/views`，否则换布局后一个页面都扫不到，
  // 全被误判成 independent-component（页面符号就不再生成了）。
  const viewsDir = glob.replace(/^\.\//, '').split('/**')[0]
  const viewsRoot = path.join(path.dirname(pages), viewsDir)
  const matches = fs.existsSync(viewsRoot)
    ? walk(viewsRoot).filter((file) => expressions.some((pattern) => pattern.test(path.relative(path.dirname(pages), file))))
    : []
  for (const file of matches) {
    const item = inspect(file)
    entries.push({ id: `source-${hash(relative(file)).slice(0, 20)}`, entry: relative(file), pages: relative(pages), glob, role: item.metadata.length ? 'metadata-page' : 'glob-component', metadata: item.metadata })
  }
}
const globEntries = entries.length
const globMetadataPages = entries.filter((entry) => entry.role === 'metadata-page').length
const knownEntries = new Set(entries.map((entry) => entry.entry))
const allUi = ['biz', 'system', 'common'].flatMap((group) => walk(path.join(root, 'studio/packages', group))).concat(fs.existsSync(path.join(root, 'ui/src/pages')) ? walk(path.join(root, 'ui/src/pages')) : []).filter((file) => /\.(vue|tsx)$/.test(file) && !relative(file).includes('/src/page-symbols/'))
const adapterDirectory = path.join(root, 'studio/packages/biz/scada/scada-ui/frontend/page-symbols')
const generatedAdapters = fs.existsSync(adapterDirectory) ? walk(adapterDirectory).filter((file) => /\.(vue|tsx)$/.test(file)).map(relative) : []
for (const file of allUi) {
  if (knownEntries.has(relative(file))) { continue }
  const previouslyReferenced = sources.has(file)
  const item = inspect(file)
  entries.push({ id: `source-${hash(relative(file)).slice(0, 20)}`, entry: relative(file), pages: null, glob: null, role: relative(file).startsWith('ui/src/pages/') ? 'host-shell' : previouslyReferenced ? 'dependency-component' : 'independent-component', metadata: item.metadata })
}
const byPath = new Map([...sources.values()].map((item) => [item.path, item]))
const referenced = new Set([...sources.values()].flatMap((item) => item.imports.map((dependency) => dependency.target).filter(Boolean)))
for (const entry of entries) { if (['dependency-component', 'independent-component'].includes(entry.role)) { entry.role = referenced.has(entry.entry) ? 'dependency-component' : 'independent-component' } }
fs.mkdirSync(output, { recursive: true })
fs.mkdirSync(path.join(output, 'packages'), { recursive: true })
for (const entry of entries) {
  const closure = new Set()
  const visit = (name) => {
    if (closure.has(name)) { return }
    closure.add(name)
    for (const dependency of byPath.get(name).imports) { if (dependency.target) { visit(dependency.target) } }
  }
  visit(entry.entry)
  const files = [...closure].sort().map((name) => byPath.get(name))
  entry.blockers = [...new Set(files.flatMap((file) => file.blockers))].sort()
  entry.status = entry.blockers.length ? 'needs-host-adaptation' : 'awaiting-compile-and-browser-verification'
  entry.files = files.map((file) => ({ path: file.path, sha256: file.sha256 }))
  const names = new Set(files.flatMap((file) => file.imports.filter((dependency) => !dependency.target && !dependency.specifier.startsWith('.')).map((dependency) => dependency.specifier.startsWith('@') ? dependency.specifier.split('/').slice(0, 2).join('/') : dependency.specifier.split('/')[0])))
  const npmDependencies = Object.fromEntries([...names].sort().filter((name) => bare.get(name) && name !== 'vue' && name !== 'echarts' && !name.startsWith('@vue/')).map((name) => [name, bare.get(name)]))
  const pack = { version: 1, entry: entry.entry, files: files.map(({ path, content, encoding }) => ({ path, content, ...(encoding ? { encoding } : {}) })), dependencies: names.has('echarts') ? ['vue', 'echarts'] : ['vue'], npmDependencies }
  entry.package = `packages/${entry.id}.json`
  fs.writeFileSync(path.join(output, entry.package), JSON.stringify(pack))
}
const manifest = { version: 1, generatedAdapters, pagesFiles: pageFiles.map(relative), entries, sources: [...sources.values()].map(({ content, ...item }) => item), npmDependencies: Object.fromEntries([...bare].sort()), summary: { entries: entries.length, globEntries, globMetadataPages, metadataPages: entries.filter((entry) => entry.role === 'metadata-page').length, uniqueSources: sources.size, runnable: 0 } }
fs.writeFileSync(path.join(output, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
console.log(JSON.stringify(manifest.summary))
