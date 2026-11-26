import { HOST_BUILD_CONFIG_KEYS, isHostBuildConfigKey } from '../../packages/common/components/canvas-kernel/frontend/template/build-config.mjs'

export const HOST_AUTH_IMPLEMENTATION = 'studio/packages/system/system-auth/frontend/host/auth.ts'
const HOST_AUTH_SAFE_EXPORTS = new Set(['getVisitTenantId', 'setVisitTenantId', 'getTenantId', 'hasSession', 'sessionRevision'])
const AUTH_MODULE_SUFFIX = /\/(?:host\/auth|utils\/auth|system-auth\/frontend\/(?:session|di))\.ts$/

export { HOST_BUILD_CONFIG_KEYS }
const HOST_BUILD_CONFIG_REFERENCE = 'globalThis.scada.buildConfig'
const CONFIG_CENTER_MODULE = /(?:^|\/)config-center(?:\/|$)/
const READ_BUILD_CONFIGURATION = 'readBuildConfiguration'

// 返回源码片段及其绝对偏移。Vue 模板表达式也不可直接改写成普通脚本，
// 因此单独标成 template；发现环境访问时由调用方保守阻塞。
function runtimeScripts(content, file, vue, dom, ts) {
  const scripts = []
  const parsed = file.endsWith('.vue') ? vue.parse(content, { filename: file }).descriptor : null
  if (parsed) {
    for (const block of [parsed.script, parsed.scriptSetup].filter(Boolean)) {
      scripts.push({ source: block.content, offset: block.loc.start.offset, kind: block.lang === 'tsx' ? 'tsx' : 'ts' })
    }
    if (parsed.template) {
      const template = dom.baseParse(parsed.template.content)
      const visit = node => {
        if (node.type === 5) {
          scripts.push({
            source: node.content.content,
            offset: parsed.template.loc.start.offset + node.content.loc.start.offset,
            kind: 'template'
          })
        }
        for (const property of node.props ?? []) {
          if (property.type === 7 && property.exp) {
            scripts.push({
              source: property.exp.content,
              offset: parsed.template.loc.start.offset + property.exp.loc.start.offset,
              kind: 'template'
            })
          }
        }
        for (const child of node.children ?? []) { visit(child) }
      }
      visit(template)
    }
  } else {
    scripts.push({
      source: content,
      offset: 0,
      kind: file.endsWith('.tsx') || file.endsWith('.jsx') ? 'tsx' : 'ts'
    })
  }
  return scripts
}

function scriptKind(ts, kind) {
  return kind === 'tsx' ? ts.ScriptKind.TSX : ts.ScriptKind.TS
}

// 仅识别运行时访问，避免把安全检测字符串、注释和类型字段当作私有上下文依赖。
// 宿主鉴权端口的实现内部必须读取注入端口；页面消费者仍按导出名和实际调用继续审查。
export function privateContextAccesses(content, file, ts, vue, dom) {
  const normalizedFile = file.replaceAll('\\', '/')
  if (normalizedFile.endsWith(HOST_AUTH_IMPLEMENTATION)) { return [] }
  return contextAccesses(content, file, ts, vue, dom, new Set(['getAccessToken', 'getRefreshToken']))
}

// Storage 已在沙箱里安装按图元、租户、文档隔离的 facade；这里单独收集证据，
// 用于确认编译时确实依赖了该能力，而不是继续把它当作宿主私有上下文阻断。
export function storageContextAccesses(content, file, ts, vue, dom) {
  return contextAccesses(content, file, ts, vue, dom, new Set(['localStorage', 'sessionStorage']))
}

function contextAccesses(content, file, ts, vue, dom, names) {
  const accesses = new Set()
  for (const script of runtimeScripts(content, file, vue, dom, ts)) {
    const ast = ts.createSourceFile(file, script.source, ts.ScriptTarget.Latest, true, scriptKind(ts, script.kind))
    const tokenAliases = new Set(names)
    for (const statement of ast.statements.filter(ts.isImportDeclaration)) {
      if (statement.importClause?.isTypeOnly || !statement.importClause?.namedBindings || !ts.isNamedImports(statement.importClause.namedBindings)) { continue }
      for (const binding of statement.importClause.namedBindings.elements) {
        if (!binding.isTypeOnly && names.has(binding.propertyName?.text ?? binding.name.text)) { tokenAliases.add(binding.name.text) }
      }
    }
    const isNameOnly = node => {
      const parent = node.parent
      if (!parent) { return false }
      if (ts.isPropertyAccessExpression(parent)) { return parent.name === node }
      if (ts.isPropertyAssignment(parent)) { return parent.name === node }
      if (ts.isBindingElement(parent)) { return parent.name === node || parent.propertyName === node }
      return parent.name === node && (ts.isVariableDeclaration(parent) || ts.isParameter(parent) || ts.isFunctionDeclaration(parent) || ts.isClassDeclaration(parent) || ts.isMethodDeclaration(parent) || ts.isPropertyDeclaration(parent) || ts.isGetAccessorDeclaration(parent) || ts.isSetAccessorDeclaration(parent))
    }
    const visit = node => {
      if (ts.isTypeNode(node) || ts.isInterfaceDeclaration(node) || ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) { return }
      if (ts.isPropertyAccessExpression(node) && names.has(node.name.text)) {
        accesses.add(node.getText(ast))
      }
      if (ts.isElementAccessExpression(node) && node.argumentExpression && ts.isStringLiteral(node.argumentExpression) && names.has(node.argumentExpression.text)) {
        accesses.add(node.getText(ast))
      }
      if (ts.isIdentifier(node) && tokenAliases.has(node.text) && !isNameOnly(node)) { accesses.add(node.text) }
      ts.forEachChild(node, visit)
    }
    visit(ast)
  }
  return [...accesses]
}

// 安全租户/会话元数据可以经宿主端口使用；令牌读取、命名空间导入和旧宿主实现仍须阻断。
export function privateContextImportBlocked(imports) {
  return imports.some(item => {
    if (item.typeOnly) { return false }
    const target = (item.target ?? '').replaceAll('\\', '/')
    if (!AUTH_MODULE_SUFFIX.test(target)) { return false }
    if (!target.endsWith('/host/auth.ts')) { return true }
    const names = item.names ?? []
    return names.length === 0 || names.some(name => !HOST_AUTH_SAFE_EXPORTS.has(name))
  })
}

function importMetaEnvironment(node, ts) {
  if (!ts.isPropertyAccessExpression(node) && !ts.isElementAccessExpression(node)) { return null }
  const environmentName = ts.isPropertyAccessExpression(node)
    ? node.name.text
    : node.argumentExpression && ts.isStringLiteralLike(node.argumentExpression) ? node.argumentExpression.text : null
  if (environmentName !== 'env') { return null }
  const meta = node.expression
  if (ts.isMetaProperty(meta) && meta.keywordToken === ts.SyntaxKind.ImportKeyword && meta.name.text === 'meta') { return node }
  return null
}

function configReaderNames(ast, ts) {
  const readers = new Set()
  const namespaces = new Set()
  for (const statement of ast.statements.filter(ts.isImportDeclaration)) {
    if (!ts.isStringLiteralLike(statement.moduleSpecifier) || !CONFIG_CENTER_MODULE.test(statement.moduleSpecifier.text)) { continue }
    const clause = statement.importClause
    if (!clause || clause.isTypeOnly) { continue }
    const bindings = clause.namedBindings
    if (bindings && ts.isNamedImports(bindings)) {
      for (const binding of bindings.elements) {
        if (!binding.isTypeOnly && (binding.propertyName?.text ?? binding.name.text) === READ_BUILD_CONFIGURATION) {
          readers.add(binding.name.text)
        }
      }
    }
    if (bindings && ts.isNamespaceImport(bindings)) { namespaces.add(bindings.name.text) }
  }
  return { readers, namespaces }
}

function isConfigReaderCall(parent, ts, readers, namespaces) {
  if (!ts.isCallExpression(parent) || parent.arguments.length !== 1) { return false }
  const callee = parent.expression
  if (ts.isIdentifier(callee) && readers.has(callee.text)) { return true }
  return ts.isPropertyAccessExpression(callee) &&
    ts.isIdentifier(callee.expression) &&
    namespaces.has(callee.expression.text) &&
    callee.name.text === READ_BUILD_CONFIGURATION
}

function position(ast, node) {
  const start = ast.getLineAndCharacterOfPosition(node.getStart(ast))
  const end = ast.getLineAndCharacterOfPosition(node.end)
  return {
    line: start.line + 1,
    column: start.character + 1,
    endLine: end.line + 1,
    endColumn: end.character + 1
  }
}

function accessRecord({ script, ast, environment, consumer, key, kind, supported, reason, replacement, keys }) {
  return {
    expression: consumer.getText(ast),
    environment: environment.getText(ast),
    key,
    kind,
    supported,
    ...(reason ? { reason } : {}),
    ...(replacement ? { replacement } : {}),
    requiredKeys: [...new Set(keys ?? [])].sort(),
    start: script.offset + environment.getStart(ast),
    end: script.offset + environment.end,
    editStart: script.offset + consumer.getStart(ast),
    editEnd: script.offset + consumer.end,
    source: script.kind,
    ...position(ast, consumer),
    ...(script.kind === 'template' ? { editable: false } : {})
  }
}

/**
 * 分析构建期环境访问，并给出可按源码区间执行的确定性替换。
 *
 * - `VITE_*` 六键可直接读到宿主冻结的构建配置；
 * - `BASE_URL` 与 `VITE_BASE_PATH` 是同一部署前缀；
 * - `DEV` 对已编译图元恒为 `false`；
 * - 只有来自 config-center 的 readBuildConfiguration 可以消费完整环境对象；
 * - 其余完整对象、动态键和未知键均保留阻塞，禁止猜测。
 */
export function buildEnvironmentTransform(content, file, ts, vue, dom) {
  const accesses = []
  for (const script of runtimeScripts(content, file, vue, dom, ts)) {
    const ast = ts.createSourceFile(file, script.source, ts.ScriptTarget.Latest, true, scriptKind(ts, script.kind))
    const { readers, namespaces } = configReaderNames(ast, ts)
    const visit = node => {
      if (ts.isTypeNode(node) || ts.isInterfaceDeclaration(node) || ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) { return }
      const environment = importMetaEnvironment(node, ts)
      if (!environment) { ts.forEachChild(node, visit); return }

      const parent = environment.parent
      if (isConfigReaderCall(parent, ts, readers, namespaces)) {
        accesses.push(accessRecord({
          script, ast, environment, consumer: environment,
          key: null, kind: 'config-reader', supported: true,
          replacement: HOST_BUILD_CONFIG_REFERENCE,
          keys: HOST_BUILD_CONFIG_KEYS
        }))
        return
      }

      let key = null
      let reason = null
      if (ts.isPropertyAccessExpression(parent) && parent.expression === environment) {
        key = parent.name.text
      } else if (ts.isElementAccessExpression(parent) && parent.expression === environment) {
        const argument = parent.argumentExpression
        if (argument && ts.isStringLiteralLike(argument)) { key = argument.text }
        else { reason = 'dynamic-key' }
      } else {
        reason = 'whole-environment'
      }

      if (!reason && key === 'BASE_URL') {
        accesses.push(accessRecord({
          script, ast, environment, consumer: parent,
          key, kind: 'compatibility', supported: true,
          replacement: `${HOST_BUILD_CONFIG_REFERENCE}.VITE_BASE_PATH`,
          keys: ['VITE_BASE_PATH']
        }))
        return
      }
      if (!reason && key === 'DEV') {
        accesses.push(accessRecord({
          script, ast, environment, consumer: parent,
          key, kind: 'compile-mode', supported: true,
          replacement: 'false', keys: []
        }))
        return
      }
      if (!reason && !isHostBuildConfigKey(key)) { reason = 'unknown-key' }
      const supported = !reason && script.kind !== 'template'
      const optional = parent?.questionDotToken ? '?.' : ''
      const element = ts.isElementAccessExpression(parent) ? `[${JSON.stringify(key)}]` : `.${key}`
      const replacement = supported ? `${HOST_BUILD_CONFIG_REFERENCE}${optional}${optional ? element.slice(1) : element}` : undefined
      accesses.push(accessRecord({
        script, ast, environment,
        consumer: reason === 'whole-environment' || reason === 'dynamic-key' ? environment : parent,
        key, kind: 'property', supported,
        reason: script.kind === 'template' && !reason ? 'template-expression' : reason,
        replacement,
        keys: supported ? [key] : []
      }))
    }
    visit(ast)
  }
  accesses.sort((left, right) => left.start - right.start || left.end - right.end || left.expression.localeCompare(right.expression))
  const keys = [...new Set(accesses.filter((access) => access.supported).flatMap((access) => access.requiredKeys))].sort()
  const edits = accesses
    .filter((access) => access.supported && access.replacement && access.editStart >= 0)
    .map((access) => ({ start: access.editStart, end: access.editEnd, text: access.replacement, key: access.key, kind: access.kind, requiredKeys: access.requiredKeys }))
  const blockers = [...new Set(accesses.filter((access) => !access.supported).map((access) => `host-build-env-required:${access.reason}`))]
  return { accesses, edits, keys, blockers }
}

// 兼容只关心“有没有环境依赖”的调用方；新适配器应使用带位置和替换计划的 buildEnvironmentTransform。
export function buildEnvironmentAccesses(content, file, ts, vue, dom) {
  return buildEnvironmentTransform(content, file, ts, vue, dom).accesses.map((access) => access.expression)
}
