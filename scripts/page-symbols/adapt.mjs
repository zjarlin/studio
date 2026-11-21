import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { providerNeeds } from './provider-needs.mjs'
import { createArchiveReader } from './archive-source.mjs'
import { privateContextAccesses, storageContextAccesses, privateContextImportBlocked, buildEnvironmentTransform } from './private-context.mjs'
import { isInlineImage, adaptedResourcePath, inlineImageModule } from './binary-resource.mjs'
import { createLockedDependencyResolver } from './locked-dependencies.mjs'
import { inspectSourceRouteSource } from './route-capabilities.mjs'
import { createSourceAliasResolver } from './source-aliases.mjs'
import { inspectVirtualImports, virtualPageCatalogPath, virtualPageCatalogSource } from './virtual-page-catalog.mjs'

const root = path.resolve(process.argv[2])
const output = path.resolve(process.argv[3])
const selected = process.argv[4]
const require = createRequire(path.join(root, 'ui/package.json'))
const ts = require('typescript')
const vue = require('@vue/compiler-sfc')
const dom = require('@vue/compiler-dom')
const lockedDependency = createLockedDependencyResolver(root, { yaml: require('js-yaml'), semver: require('semver') })
const { demotePermissionDirectives } = await import(pathToFileURL(path.join(root, 'studio/packages/common/permission-meta/frontend/directive.ts')))
const read = (name) => fs.readFileSync(path.join(root, name), 'utf8')
const hash = (value) => crypto.createHash('sha256').update(value).digest('hex')
const manifest = JSON.parse(fs.readFileSync(path.join(output, 'manifest.json'), 'utf8'))
const archivedSource = createArchiveReader(root, output, manifest)
const api = JSON.parse(fs.readFileSync(path.join(output, 'host-api-assets.json'), 'utf8'))
const mappings = new Map()
for (const mapping of api.mappings.filter((mapping) => mapping.replacement)) {
  if (!mappings.has(mapping.source.path)) { mappings.set(mapping.source.path, []) }
  mappings.get(mapping.source.path).push(mapping)
}
const sourceAlias = createSourceAliasResolver(root, { ts, fallbackConfig: path.join(root, 'ui/tsconfig.json') })
const local = (base) => [base, ...['.ts', '.tsx', '.mts', '.js', '.mjs', '.vue', '.json', '/index.ts', '/index.vue'].map((suffix) => base + suffix)].find((name) => fs.existsSync(path.join(root, name)) && fs.statSync(path.join(root, name)).isFile())
function resolve(specifier, file) {
  if (specifier.startsWith('.')) { return local(path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier))) }
  const aliased = sourceAlias.resolve(specifier, file)
  if (aliased) { return aliased }
  if (specifier.startsWith('@zjarlin/')) {
    const name = specifier.split('/').slice(0, 2).join('/')
    const installed = path.join(root, 'ui/node_modules', name)
    if (fs.existsSync(installed)) {
      const packageRoot = fs.realpathSync(installed)
      const marker = '/studio/packages/'
      const offset = packageRoot.lastIndexOf(marker)
      if (offset >= 0) {
        const resolved = require.resolve(specifier)
        if (!resolved.startsWith(packageRoot + path.sep)) { throw new Error(`workspace导出越过包根：${specifier}`) }
        const ownRoot = path.join(root, packageRoot.slice(offset + 1))
        const manifest = JSON.parse(fs.readFileSync(path.join(ownRoot, 'package.json')))
        if (manifest.name !== name) { throw new Error(`workspace包身份不符：${specifier}`) }
        const target = path.relative(root, path.join(ownRoot, path.relative(packageRoot, resolved))).split(path.sep).join('/')
        if (!fs.existsSync(path.join(root, target))) { throw new Error(`workspace源码缺失：${target}`) }
        return target
      }
    }
  }
  return null
}
const relativeImport = (file, target) => {
  const relative = path.posix.relative(path.posix.dirname(file), adaptedResourcePath(target))
  return relative.startsWith('.') ? relative : `./${relative}`
}
const autoImports = new Map([...read('studio/packages/common/ui-kit/frontend/types/auto-imports.d.ts').matchAll(/const\s+(\w+):\s*\(typeof import\('([^']+)'\)\)\['([^']+)'\]/g)].map((match) => [match[1], { module: match[2], name: match[3] }]))
// 原页面可能直接调用 ElMessageBox 等服务；按已安装包的真实公开导出补接线，不猜全局函数名。
const elementExports = ts.createSourceFile('element-plus.mjs', read('ui/node_modules/element-plus/es/index.mjs'), ts.ScriptTarget.Latest, true)
for (const declaration of elementExports.statements.filter(ts.isExportDeclaration)) {
  if (!declaration.exportClause || !ts.isNamedExports(declaration.exportClause)) { continue }
  for (const entry of declaration.exportClause.elements) {
    if (/^El[A-Z]/.test(entry.name.text)) { autoImports.set(entry.name.text, { module: 'element-plus', name: entry.name.text }) }
  }
}
const compat = ts.createSourceFile('page-components.ts', read('studio/packages/common/ui-kit/frontend/page-components.ts'), ts.ScriptTarget.Latest, true)
const globals = new Map()
for (const statement of compat.statements.filter(ts.isImportDeclaration)) {
  const clause = statement.importClause
  if (clause?.name) { globals.set(clause.name.text, { module: statement.moduleSpecifier.text, name: 'default' }) }
  if (clause?.namedBindings && ts.isNamedImports(clause.namedBindings)) {
    for (const name of clause.namedBindings.elements) { globals.set(name.name.text, { module: statement.moduleSpecifier.text, name: name.propertyName?.text ?? name.name.text }) }
  }
}
const publicComponents = new Map()
const componentRoot = 'studio/packages/common/ui-kit/frontend/components'
for (const directory of fs.readdirSync(path.join(root, componentRoot)).sort()) {
  const index = `${componentRoot}/${directory}/index.ts`
  if (!fs.existsSync(path.join(root, index))) { continue }
  const ast = ts.createSourceFile(index, read(index), ts.ScriptTarget.Latest, true)
  for (const declaration of ast.statements.filter(ts.isExportDeclaration)) {
    if (declaration.isTypeOnly || !declaration.exportClause || !ts.isNamedExports(declaration.exportClause)) { continue }
    for (const entry of declaration.exportClause.elements.filter((entry) => !entry.isTypeOnly)) {
      const name = entry.name.text
      const definition = { module: `@ui-kit/components/${directory}`, name, source: index }
      publicComponents.set(name, publicComponents.has(name) ? null : definition)
    }
  }
}
const normalizeTag = (tag) => tag.replace(/(^|-)([a-z])/g, (_, prefix, letter) => letter.toUpperCase())
const savedFileMethods = new Set(['excel', 'word', 'zip', 'html', 'markdown', 'json'])
const transformed = new Map()
const catalogSource = virtualPageCatalogSource()
transformed.set(virtualPageCatalogPath, { path: virtualPageCatalogPath, content: catalogSource, originalSha256: hash(catalogSource), imports: [], blockers: [], changes: [{ kind: 'isolated-readonly-catalog', scope: 'empty-snapshot' }], icons: [] })
function origin(module, name, file, seen = new Set()) {
  const target = resolve(module, file)
  if (!target || !target.endsWith('.ts') || seen.has(target)) { return { module, name, target } }
  seen.add(target)
  const ast = ts.createSourceFile(target, read(target), ts.ScriptTarget.Latest, true)
  for (const statement of ast.statements) {
    if (!ts.isExportDeclaration(statement) || !statement.moduleSpecifier || !statement.exportClause || !ts.isNamedExports(statement.exportClause)) { continue }
    const exported = statement.exportClause.elements.find((element) => element.name.text === name)
    if (exported) { return origin(statement.moduleSpecifier.text, exported.propertyName?.text ?? exported.name.text, target, seen) }
  }
  return { module, name, target }
}
function transform(file) {
  if (transformed.has(file)) {
    const previous = transformed.get(file)
    if (previous.failure) { throw new Error(previous.failure) }
    return previous
  }
  if (isInlineImage(file)) {
    const result = inlineImageModule(file, archivedSource(file, { binary: !file.toLowerCase().endsWith('.svg') }), { dom, vue })
    transformed.set(file, result)
    return result
  }
  const archived = archivedSource(file)
  const original = archived.content
  const result = { path: file, originalSha256: hash(original), content: original, imports: [], blockers: [], changes: [], icons: [] }
  if (archived.restored) { result.changes.push({ kind: 'restored-archived-source', archive: archived.archive }) }
  transformed.set(file, result)
  try {
  const edits = []
  for (const mapping of mappings.get(file) ?? []) {
    if (original.slice(mapping.source.offset, mapping.source.offset + mapping.source.call.length) !== mapping.source.call) { throw new Error(`API源码位置不匹配：${file}`) }
    edits.push({ start: mapping.source.offset, end: mapping.source.offset + mapping.source.call.length, text: mapping.replacement })
    result.changes.push({ kind: 'host-api-call', offset: mapping.source.offset, code: mapping.assetCode, codes: mapping.assetCodes ?? [mapping.assetCode], variables: mapping.variables, ...(mapping.finiteUrl ? { finiteUrl: mapping.finiteUrl } : {}), ...(mapping.multipartObjectSource ? { multipartObjectSource: mapping.multipartObjectSource } : {}) })
  }
  for (const edit of edits.sort((a, b) => b.start - a.start)) { result.content = result.content.slice(0, edit.start) + edit.text + result.content.slice(edit.end) }
  const parsed = file.endsWith('.vue') ? vue.parse(result.content, { filename: file }).descriptor : null
  const blocks = parsed ? [parsed.script, parsed.scriptSetup].filter(Boolean).map((block) => ({ content: block.content, offset: block.loc.start.offset, block })) : [{ content: result.content, offset: 0 }]
  const pending = []
  const injections = []
  const known = new Set([path.posix.basename(file).replace(/\.(vue|tsx|jsx)$/, '')])
  function add(localName, module, exported = localName, typeOnly = false) {
    const resolved = origin(module, exported, file)
    const specifier = resolved.target ? relativeImport(file, resolved.target) : module
    result.imports.push({ module: specifier, target: resolved.target, typeOnly, names: [exported] })
    const statement = resolved.name === 'default' ? `import ${localName} from ${JSON.stringify(specifier)};` : `import ${typeOnly ? 'type ' : ''}{ ${resolved.name === localName ? localName : `${resolved.name} as ${localName}`} } from ${JSON.stringify(specifier)};`
    return statement
  }
  for (const block of blocks) {
    const scriptKind = file.endsWith('.tsx') || block.block?.lang === 'tsx' ? ts.ScriptKind.TSX : ts.ScriptKind.TS
    const ast = ts.createSourceFile(file, block.content, ts.ScriptTarget.Latest, true, scriptKind)
    const virtualImports = inspectVirtualImports(ast, ts)
    result.blockers.push(...virtualImports.blockers)
    for (const node of virtualImports.imports) {
      pending.push({ start: block.offset + node.moduleSpecifier.getStart(ast), end: block.offset + node.moduleSpecifier.end, text: JSON.stringify(relativeImport(file, virtualPageCatalogPath)) })
      result.imports.push({ module: 'virtual:page-catalog', target: virtualPageCatalogPath, typeOnly: node.importClause.isTypeOnly, names: node.importClause.namedBindings.elements.map((item) => item.propertyName?.text ?? item.name.text) })
      result.changes.push({ kind: 'static-readonly-page-catalog', scope: 'empty-snapshot' })
    }
    const importNodes = ast.statements.filter(ts.isImportDeclaration).filter((node) => !virtualImports.imports.includes(node))
    if (file === 'studio/packages/common/ui-kit/frontend/utils/download.ts') {
      const declaration = ast.statements.filter(ts.isVariableStatement).flatMap((statement) => [...statement.declarationList.declarations]).find((item) => ts.isIdentifier(item.name) && item.name.text === 'download0')
      if (!declaration?.initializer || !ts.isArrowFunction(declaration.initializer) || !ts.isBlock(declaration.initializer.body)) { throw new Error('原下载保存函数结构已变化，需要重新审阅适配') }
      const body = declaration.initializer.body
      pending.push({ start: block.offset + body.getStart(ast), end: block.offset + body.end, text: '{ return globalThis.scada.saveFile(data, fileName, mineType) }' })
      result.changes.push({ kind: 'host-file-save', source: 'download0', bridge: 'scada.saveFile', originalBlobRequired: true })
      const forwardSave = (item) => {
        if (ts.isExpressionStatement(item) && ts.isCallExpression(item.expression) && item.expression.expression.getText(ast) === 'download0') {
          pending.push({ start: block.offset + item.getStart(ast), end: block.offset + item.end, text: `return ${item.expression.getText(ast)}` })
        }
        ts.forEachChild(item, forwardSave)
      }
      forwardSave(ast)
    }
    for (const statement of ast.statements) {
      if (ts.isVariableStatement(statement)) {
        for (const declaration of statement.declarationList.declarations) { if (ts.isIdentifier(declaration.name)) { known.add(declaration.name.text) } }
      }
      if ((ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) && statement.name) { known.add(statement.name.text) }
    }
    const dynamicImports = (node) => {
      if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        const argument = node.arguments[0]
        if (!argument || !ts.isStringLiteral(argument)) { result.blockers.push('dynamic-module-expression'); return }
        const target = resolve(argument.text, file)
        result.imports.push({ module: argument.text, target, typeOnly: false, names: ['*'] })
        if (target) { pending.push({ start: block.offset + argument.getStart(ast) + 1, end: block.offset + argument.end - 1, text: relativeImport(file, target) }) }
      }
      if (ts.isCallExpression(node) && node.expression.getText(ast).startsWith('import.meta.glob')) { result.blockers.push('nested-glob-expansion-required') }
      if (ts.isCallExpression(node) && node.expression.getText(ast) === 'hostComponent') { result.blockers.push(`host-component-provider-required:${node.arguments[0]?.getText(ast) ?? 'dynamic'}`) }
      ts.forEachChild(node, dynamicImports)
    }
    dynamicImports(ast)

    for (const declaration of ast.statements.filter(ts.isExportDeclaration)) {
      if (!declaration.moduleSpecifier || !ts.isStringLiteral(declaration.moduleSpecifier)) { continue }
      const specifier = declaration.moduleSpecifier.text
      const target = resolve(specifier, file)
      const names = declaration.exportClause && ts.isNamedExports(declaration.exportClause)
        ? declaration.exportClause.elements.map(element => element.propertyName?.text ?? element.name.text)
        : ['*']
      result.imports.push({ module: specifier, target, typeOnly: declaration.isTypeOnly, names })
      if (target) { pending.push({ start: block.offset + declaration.moduleSpecifier.getStart(ast) + 1, end: block.offset + declaration.moduleSpecifier.end - 1, text: relativeImport(file, target) }) }
    }
    for (const node of importNodes) {
      if (node.importClause?.name) { known.add(node.importClause.name.text) }
      if (node.importClause?.namedBindings && ts.isNamedImports(node.importClause.namedBindings)) { for (const name of node.importClause.namedBindings.elements) { known.add(name.name.text) } }
    }
    for (const node of importNodes) {
      const specifier = node.moduleSpecifier.text
      const clause = node.importClause
      if (clause?.name?.text === 'request') {
        let used = false
        const visit = (item) => { if (ts.isImportDeclaration(item)) { return }; if (ts.isIdentifier(item) && item.text === 'request') { used = true }; ts.forEachChild(item, visit) }
        visit(ast)
        if (!used) { pending.push({ start: block.offset + node.getStart(ast), end: block.offset + node.end, text: '' }); continue }
      }
      if (clause?.namedBindings && ts.isNamedImports(clause.namedBindings) && !clause.name) {
        const replacement = clause.namedBindings.elements.map((name) => add(name.name.text, specifier, name.propertyName?.text ?? name.name.text, clause.isTypeOnly || name.isTypeOnly)).join('\n')
        pending.push({ start: block.offset + node.getStart(ast), end: block.offset + node.end, text: replacement })
      } else {
        const target = resolve(specifier, file)
        if (target === 'studio/packages/common/ui-kit/frontend/utils/download.ts' && clause?.name) {
          const local = clause.name.text
          const visitDownload = (item) => {
            if (ts.isPropertyAccessExpression(item) && item.expression.getText(ast) === local && ['image', 'base64ToFile'].includes(item.name.text)) { result.blockers.push(`generated-file-transport-required:${item.name.text}`) }
            if (ts.isCallExpression(item) && ts.isPropertyAccessExpression(item.expression) && item.expression.expression.getText(ast) === local && savedFileMethods.has(item.expression.name.text) && !ts.isAwaitExpression(item.parent)) {
              let owner = item.parent
              while (owner && !ts.isFunctionLike(owner)) { owner = owner.parent }
              if (owner?.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword)) {
                pending.push({ start: block.offset + item.getStart(ast), end: block.offset + item.getStart(ast), text: 'await ' })
                result.changes.push({ kind: 'await-host-file-save', method: item.expression.name.text, offset: block.offset + item.getStart(ast) })
              } else { result.blockers.push('async-file-save-caller-required') }
            }
            ts.forEachChild(item, visitDownload)
          }
          visitDownload(ast)
        }
        result.imports.push({ module: specifier, target, typeOnly: clause?.isTypeOnly ?? false, names: [clause?.name ? 'default' : '*'] })
        if (target) { pending.push({ start: block.offset + node.moduleSpecifier.getStart(ast) + 1, end: block.offset + node.moduleSpecifier.end - 1, text: relativeImport(file, target) }) }
      }
    }
    const virtual = 'source.tsx'
    const host = { getSourceFile: (name) => name === virtual ? ast : undefined, getDefaultLibFileName: () => '', writeFile: () => {}, getCurrentDirectory: () => '', getDirectories: () => [], fileExists: (name) => name === virtual, readFile: () => '', getCanonicalFileName: (name) => name, useCaseSensitiveFileNames: () => true, getNewLine: () => '\n' }
    const program = ts.createProgram([virtual], { noLib: true, noResolve: true }, host)
    const checker = program.getTypeChecker()
    const free = new Set()
    const visit = (node) => {
      if (ts.isIdentifier(node) && autoImports.has(node.text) && !known.has(node.text) && !checker.getSymbolAtLocation(node)) { free.add(node.text) }
      ts.forEachChild(node, visit)
    }
    visit(ast)
    for (const name of free) { const source = autoImports.get(name); injections.push(add(name, source.module, source.name)); known.add(name); result.changes.push({ kind: 'explicit-auto-import', name, source }) }
  }
  if (parsed) {
    for (const block of [parsed.script, parsed.scriptSetup, parsed.template, ...parsed.styles].filter(Boolean)) {
      if (block.src) { result.imports.push({ module: block.src, target: resolve(block.src, file), typeOnly: false, names: ['*'] }) }
    }
  }
  if (parsed?.template) {
    const template = parsed.template
    const ast = dom.parse(template.content)
    const permissions = new Map()
    const collect = (node) => {
      const rules = (node.props ?? []).filter((prop) => prop.type === 7 && ['hasPermi', 'hasRole'].includes(prop.name))
      if (rules.length) {
        const conditional = (node.props ?? []).find((prop) => prop.type === 7 && ['if', 'else-if', 'else'].includes(prop.name))
        permissions.set(node, { rules: rules.map((prop) => ({ loc: prop.loc })), conditional: conditional ? { loc: conditional.loc } : null })
      }
      for (const child of node.children ?? []) { collect(child) }
    }
    collect(ast)
    if (permissions.size) {
      demotePermissionDirectives({ warn: false })(ast, { filename: file })
      result.permissions = true
      const escapeAttribute = (value) => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;')
      for (const [node, previous] of permissions) {
        const condition = node.props.find((prop) => prop.type === 7 && ['if', 'else-if'].includes(prop.name))
        const replacement = `v-${condition.name}="${escapeAttribute(condition.exp.content)}"`
        const location = previous.conditional?.loc ?? previous.rules[0].loc
        pending.push({ start: template.loc.start.offset + location.start.offset, end: template.loc.start.offset + location.end.offset, text: replacement })
        for (const rule of previous.rules) {
          if (rule.loc === location) { continue }
          pending.push({ start: template.loc.start.offset + rule.loc.start.offset, end: template.loc.start.offset + rule.loc.end.offset, text: '' })
        }
      }
      result.changes.push({ kind: 'permission-directive', implementation: 'studio/packages/common/permission-meta/frontend/directive.ts', nodes: permissions.size })
    }
    const components = new Set()
    let loading = false
    const visit = (node) => {
      if (node.type === 1 && node.tagType === 1 && !['component', 'slot', 'template', 'transition', 'transitiongroup', 'keepalive', 'suspense', 'teleport'].includes(node.tag.replaceAll('-', '').toLowerCase())) { components.add(node.tag) }
      for (const prop of node.props ?? []) {
        if (prop.type === 7 && prop.name === 'meta') { pending.push({ start: template.loc.start.offset + prop.loc.start.offset, end: template.loc.start.offset + prop.loc.end.offset, text: '' }); result.changes.push({ kind: 'compile-metadata', expression: prop.exp?.content }) }
        if (prop.type === 7 && prop.name === 'loading') { loading = true }
        if (prop.type === 7 && prop.name === 'permission-meta') { result.blockers.push(`permission-bridge-required:${prop.name}`) }
        if (prop.type === 6 && prop.name === 'icon' && prop.value) { result.icons.push(prop.value.content) }
        if (prop.type === 7 && prop.name === 'bind' && prop.arg?.content === 'icon') { result.icons.push(...[...(prop.exp?.content ?? '').matchAll(/['"]([a-z-]+:[a-z0-9-]+)['"]/g)].map((match) => match[1])) }
      }
      for (const child of node.children ?? []) { visit(child) }
    }
    visit(ast)
    for (const tag of components) {
      const normalized = normalizeTag(tag)
      if ([...known].some((name) => name.replaceAll('-', '').toLowerCase() === tag.replaceAll('-', '').toLowerCase())) { continue }
      if (tag.startsWith('el-') || /^El[A-Z]/.test(tag)) { injections.push(add(normalized, 'element-plus')); known.add(normalized); continue }
      if (['RouterLink', 'RouterView'].includes(normalized)) { injections.push(add(normalized, 'vue-router')); known.add(normalized); continue }
      const source = globals.get(normalized) ?? globals.get(tag) ?? publicComponents.get(normalized) ?? publicComponents.get(tag)
      if (!source) { result.blockers.push(`unknown-global-component:${tag}`); continue }
      injections.push(add(normalized, source.module, source.name)); known.add(normalized)
      result.changes.push({ kind: 'explicit-component-import', tag, source })
    }
    if (loading) { injections.push(add('ElLoading', 'element-plus')); injections.push('const vLoading = ElLoading.directive;') }
  }
  if (injections.length) {
    const setup = parsed?.scriptSetup
    if (setup) { pending.push({ start: setup.loc.start.offset, end: setup.loc.start.offset, text: '\n' + injections.join('\n') + '\n' }) }
    else if (!parsed) { pending.push({ start: 0, end: 0, text: injections.join('\n') + '\n' }) }
    else { result.blockers.push('requires-script-setup-injection') }
  }
  for (const edit of pending.sort((a, b) => b.start - a.start)) { result.content = result.content.slice(0, edit.start) + edit.text + result.content.slice(edit.end) }
  const environment = buildEnvironmentTransform(result.content, file, ts, vue, dom)
  if (environment.accesses.length) {
    const sourceSha256 = hash(result.content)
    for (const access of environment.accesses) {
      result.changes.push({
        kind: 'host-build-environment',
        access: access.kind,
        key: access.key,
        expression: access.expression,
        supported: access.supported,
        ...(access.reason ? { reason: access.reason } : {}),
        ...(access.replacement ? { replacement: access.replacement } : {}),
        requiredKeys: access.requiredKeys,
        source: access.source,
        sourceSha256,
        loc: {
          start: { line: access.line, column: access.column, offset: access.start },
          end: { line: access.endLine, column: access.endColumn, offset: access.end }
        }
      })
    }
    for (const edit of environment.edits.sort((left, right) => right.start - left.start || right.end - left.end)) {
      result.content = result.content.slice(0, edit.start) + edit.text + result.content.slice(edit.end)
    }
  }
  result.buildEnvironmentKeys = environment.keys
  result.blockers.push(...environment.blockers)
  const routeCapabilities = inspectSourceRouteSource(result.content, file, { ts, vue })
  result.blockers.push(...routeCapabilities.blockers)
  result.privateContextAccesses = privateContextAccesses(result.content, file, ts, vue, dom)
  result.storageContextAccesses = storageContextAccesses(result.content, file, ts, vue, dom)
  const blockedAuthImport = privateContextImportBlocked(result.imports)
  if (result.privateContextAccesses.length || blockedAuthImport) { result.blockers.push('host-private-context-required') }
  // 已映射请求会移除门面导入；仍依赖门面说明下载、上传或其他传输语义尚未接通。
  if (result.imports.some((item) => !item.typeOnly && item.target === 'studio/packages/common/ui-kit/frontend/http/index.ts')) {
    result.blockers.push('host-http-provider-required')
  }
  for (const dependency of result.imports) {
    if (dependency.target) { transform(dependency.target) }
    else if (dependency.module.startsWith('.') || dependency.module.startsWith('@ui-kit/') || dependency.module.startsWith('@/')) { result.blockers.push(`unresolved:${dependency.module}`) }
  }
  return result
  } catch (error) {
    result.failure = error.message
    result.blockers.push(`transform-error:${error.message}`)
    throw error
  }
}
const results = []
fs.mkdirSync(path.join(output, 'adapted'), { recursive: true })
for (const entry of manifest.entries.filter((entry) => !selected || entry.entry === selected)) {
  try {
    transform(entry.entry)
    const closure = new Set()
    const visit = (file) => { if (closure.has(file)) { return }; closure.add(file); for (const dependency of transformed.get(file).imports) { if (dependency.target) { visit(dependency.target) } } }
    visit(entry.entry)
    const files = [...closure].sort().map((file) => transformed.get(file))
    const dataProviders = providerNeeds(files, ts, vue)
    const blockers = [...new Set(files.flatMap((file) => file.blockers))]
    const bare = new Set(files.flatMap((file) => file.imports.filter((item) => !item.target && !item.typeOnly).map((item) => item.module.startsWith('@') ? item.module.split('/').slice(0, 2).join('/') : item.module.split('/')[0])))
    const npmDependencies = {}
    const npmLockSources = {}
    for (const name of bare) {
      if (['vue', 'echarts'].includes(name) || name.startsWith('@vue/')) { continue }
      const installed = path.join(root, 'ui/node_modules', name, 'package.json')
      if (!fs.existsSync(installed)) {
        const locked = lockedDependency(name, files)
        if (!locked) { blockers.push(`uninstalled-package:${name}`); continue }
        npmDependencies[name] = locked.version
        npmLockSources[name] = locked
        continue
      }
      npmDependencies[name] = JSON.parse(fs.readFileSync(installed, 'utf8')).version
    }
    const sourcePackage = { version: 1, entry: entry.entry, dependencies: bare.has('echarts') ? ['vue', 'echarts'] : ['vue'], npmDependencies, files: files.map(({ path, content }) => ({ path, content })) }
    fs.writeFileSync(path.join(output, 'adapted', `${entry.id}.json`), JSON.stringify(sourcePackage))
    const record = { entry: entry.entry, id: entry.id, requiresPermission: files.some((file) => file.permissions || file.path.endsWith('/host/permission.ts')), dataProviders, files: files.length, sourceBytes: files.reduce((sum, file) => sum + Buffer.byteLength(file.content), 0), blockers, status: blockers.length ? 'adaptation-blocked' : 'adapted-awaiting-compile', provenance: files.map(({ path, originalSha256, changes }) => ({ path, originalSha256, changes })) }
    results.push(record)
    record.npmLockSources = npmLockSources
    console.log(JSON.stringify({ entry: record.entry, files: record.files, blockers: record.blockers }))
  } catch (error) { results.push({ entry: entry.entry, id: entry.id, status: 'adaptation-blocked', blockers: [error.message] }); console.error(entry.entry, error.message) }
}
fs.writeFileSync(path.join(output, selected ? 'adapted-selected-report.json' : 'adapted-report.json'), JSON.stringify(results, null, 2))
