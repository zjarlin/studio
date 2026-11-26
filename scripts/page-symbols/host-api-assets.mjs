import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { analyzeFiniteUrl, finiteCodeExpression } from './finite-url.mjs'
import { createArchiveReader } from './archive-source.mjs'

/**
 * 接口调用 → 接口库资产的映射器。
 *
 * 抽成工厂是为了**可测**：本文件原先是一段「读 manifest → 写 JSON」的一次性脚本，
 * 里面的三处判定（`mode:'api'` 可以发布、`mode:'demo'` 必须阻塞、资产签名与对象属性
 * 书写顺序无关）只能靠跑完整流水线才能观察。现在纯逻辑留在这里，脚本只负责读写文件。
 *
 * 依赖全部显式注入，测试不需要 TypeScript 编译器以外的任何环境。
 */
export function createApiAssetMapper({ ts, validateApiContent, readSource }) {
  if (!ts || typeof validateApiContent !== 'function' || typeof readSource !== 'function') {
    throw new Error('映射器需要 ts、validateApiContent 与 readSource')
  }
  const assets = new Map()
  const sourceCache = new Map()
  function registerContent(content) {
    validateApiContent(content)
    const signature = JSON.stringify({ transport: content.transport, method: content.method, url: content.url, ...(content.params === undefined ? {} : { params: content.params }), ...(content.data === undefined ? {} : { data: content.data }), ...(content.responseType ? { responseType: content.responseType } : {}), ...(content.requestType ? { requestType: content.requestType } : {}) })
    const code = `page_api_${crypto.createHash('sha256').update(signature).digest('hex').slice(0, 20)}`
    if (!assets.has(code)) { assets.set(code, { kind: 'API', code, name: `${content.method} ${content.url}`.slice(0, 80), content }) }
    return code
  }
  function constants(file, offset) {
    if (sourceCache.has(file)) { return inScope(sourceCache.get(file), offset) }
    const source = readSource(file).content
    const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true)
    const values = new Map()
    for (const statement of ast.statements) {
      if (!ts.isVariableStatement(statement) || !(statement.declarationList.flags & ts.NodeFlags.Const)) { continue }
      for (const node of statement.declarationList.declarations) {
        if (ts.isIdentifier(node.name) && node.initializer && (ts.isStringLiteral(node.initializer) || ts.isNoSubstitutionTemplateLiteral(node.initializer))) { values.set(node.name.text, node.initializer.text) }
      }
    }
    const record = { ast, values }
    sourceCache.set(file, record)
    return inScope(record, offset)
  }
  function inScope(record, offset) {
    const values = new Map(record.values)
    const removeBinding = (name) => {
      if (ts.isIdentifier(name)) { values.delete(name.text) }
      if (ts.isObjectBindingPattern(name) || ts.isArrayBindingPattern(name)) { for (const element of name.elements) { if (ts.isBindingElement(element)) { removeBinding(element.name) } } }
    }
    const visit = (node) => {
      if (node.pos > offset || node.end < offset) { return }
      if (ts.isFunctionLike(node)) {
        for (const parameter of node.parameters) { removeBinding(parameter.name) }
        const removeLocals = (child) => {
          if (ts.isVariableDeclaration(child)) { removeBinding(child.name) }
          ts.forEachChild(child, removeLocals)
        }
        if (node.body) { removeLocals(node.body) }
      }
      ts.forEachChild(node, visit)
    }
    visit(record.ast)
    return values
  }
  function mapCall(mapping) {
    const ast = ts.createSourceFile('call.ts', mapping.source.call, ts.ScriptTarget.Latest, true)
    const call = ast.statements[0]?.expression
    const options = call && ts.isCallExpression(call) ? call.arguments[0] : null
    const result = { ...mapping, transport: 'host', blockers: [], variables: {}, assetCode: null, replacement: null }
    if (!options || !ts.isObjectLiteralExpression(options)) { result.blockers.push('dynamic-request-options'); return result }
    const download = mapping.method === 'DOWNLOAD'
    const multipart = mapping.method === 'UPLOAD'
    if (!download && !multipart && !['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'].includes(mapping.method)) { result.blockers.push('non-json-transport-method'); return result }
    const content = { transport: 'host', method: download ? 'GET' : multipart ? 'POST' : mapping.method, url: '', ...(download ? { responseType: 'blob' } : {}), ...(multipart ? { requestType: 'multipart' } : {}) }
    let uploadData
    const values = constants(mapping.source.path, mapping.source.offset)
    let variableIndex = 0
    function urlPart(node, first = false) {
      if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) { return node.text }
      if (ts.isIdentifier(node) && values.has(node.text)) { return values.get(node.text) }
      if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) { return urlPart(node.left, first) + urlPart(node.right) }
      if (ts.isTemplateExpression(node)) {
        return node.head.text + node.templateSpans.map((span, index) => urlPart(span.expression, first && !node.head.text && index === 0) + span.literal.text).join('')
      }
      if (first) { throw new Error('dynamic-path-prefix') }
      const name = `url${variableIndex++}`
      const value = ts.isCallExpression(node) && node.expression.getText(ast) === 'encodeURIComponent' && node.arguments.length === 1 ? node.arguments[0] : node
      result.variables[name] = value.getText(ast)
      return `{{${name}}}`
    }
    try {
      for (const property of options.properties) {
        if (!ts.isPropertyAssignment(property) && !ts.isShorthandPropertyAssignment(property)) { throw new Error('spread-request-options') }
        const name = property.name.getText(ast).replace(/^['"]|['"]$/g, '')
        const value = ts.isPropertyAssignment(property) ? property.initializer : property.name
        if (name === 'url') { content.url = urlPart(value, true); continue }
        // 图元请求始终由宿主真实传输执行；源码显式 mode:'api' 只影响旧客户端选 demo/api，
        // 对 host transport 是无操作。demo 或其他模式不得被静默提升成真实请求。
        if (name === 'mode' && ts.isStringLiteral(value) && value.text === 'api') { continue }
        if (!['params', 'data'].includes(name)) { throw new Error(`request-option-requires-adapter:${name}`) }
        if (multipart && name === 'data') { uploadData = value.getText(ast); continue }
        content[name] = `{{${name}}}`
        result.variables[name] = value.getText(ast)
      }
      if (multipart && !uploadData) { throw new Error('multipart-data-required') }
      if (multipart && mapping.source.path === 'studio/packages/common/ui-kit/frontend/system-services/infra/file/index.ts' && content.url === '/infra/file/upload') {
        // 后端receiveSingleUpload仅识别这三个字段，布尔值要求true/false文本。
        uploadData = `((value) => { if (value instanceof FormData) { return value }; if (!value || !(value.file instanceof Blob) || Object.keys(value).some((key) => !['file', 'directory', 'keepOriginalName'].includes(key))) { throw new Error('单文件上传参数不符合后端契约') }; const form = new FormData(); form.append('file', value.file); if (value.directory !== undefined) { form.append('directory', String(value.directory)) }; if (value.keepOriginalName !== undefined) { if (typeof value.keepOriginalName !== 'boolean') { throw new Error('keepOriginalName必须是布尔值') }; form.append('keepOriginalName', String(value.keepOriginalName)) }; return form })(${uploadData})`
        result.multipartObjectSource = 'studio/lib/system/file/src/main/kotlin/site/addzero/biz/system/file/FileUploadSupport.kt#receiveSingleUpload'
      }
      const code = registerContent(content)
      result.assetCode = code
      const variables = `{ ${Object.entries(result.variables).map(([name, expression]) => `${JSON.stringify(name)}: (${expression})`).join(', ')} }`
      result.replacement = multipart ? `globalThis.scada.uploadApi(${JSON.stringify(code)}, ${uploadData}, ${variables})` : `globalThis.scada.invokeApi(${JSON.stringify(code)}, ${variables})`
      result.status = 'schema-validated-awaiting-host-execution'
      result.publishable = true
    } catch (error) {
      if (multipart || error.message !== 'dynamic-path-prefix' || !mapping.source.path.endsWith('.ts')) { result.blockers.push(error.message); return result }
      try {
        const finite = analyzeFiniteUrl(ts, readSource(mapping.source.path).content, mapping.source.offset)
        const variables = {}
        const shape = { transport: 'host', method: download ? 'GET' : mapping.method, ...(download ? { responseType: 'blob' } : {}) }
        for (const property of options.properties) {
          if (!ts.isPropertyAssignment(property) && !ts.isShorthandPropertyAssignment(property)) { throw new Error('spread-request-options') }
          const name = property.name.getText(ast).replace(/^['"]|['"]$/g, '')
          const value = ts.isPropertyAssignment(property) ? property.initializer : property.name
          if (name === 'url') { continue }
          if (name === 'mode' && ts.isStringLiteral(value) && value.text === 'api') { continue }
          if (!['params', 'data'].includes(name)) { throw new Error(`request-option-requires-adapter:${name}`) }
          shape[name] = `{{${name}}}`
          variables[name] = (ts.isPropertyAssignment(property) ? property.initializer : property.name).getText(ast)
        }
        for (const url of finite.values) { validateApiContent({ ...shape, url }) }
        const choices = Object.fromEntries(finite.values.map((url) => [url, registerContent({ ...shape, url })]))
        result.assetCodes = [...new Set(Object.values(choices))]
        result.assetCode = result.assetCodes[0]
        result.variables = variables
        result.finiteUrl = { ...finite, choices }
        result.replacement = `globalThis.scada.invokeApi(${finiteCodeExpression(finite.expression, choices)}, { ${Object.entries(variables).map(([name, expression]) => `${JSON.stringify(name)}: (${expression})`).join(', ')} })`
        result.status = 'schema-validated-awaiting-host-execution'
        result.publishable = true
      } catch (finiteError) { result.blockers.push(error.message, finiteError.message) }
    }
    return result
  }

  return { assets, registerContent, mapCall }
}

const cliEntry = pathToFileURL(process.argv[1] ?? '').href === import.meta.url
if (cliEntry) {
  const root = path.resolve(process.argv[2])
  const output = path.resolve(process.argv[3])
  const require = createRequire(path.join(root, 'ui/package.json'))
  const ts = require('typescript')
  const { validateApiContent } = await import(pathToFileURL(path.join(root, 'studio/packages/common/components/online-openapi/frontend/api-content.mjs')))
  const plans = JSON.parse(fs.readFileSync(path.join(output, 'migration-plans.json'), 'utf8'))
  const archivedSource = createArchiveReader(root, output, JSON.parse(fs.readFileSync(path.join(output, 'manifest.json'), 'utf8')))
  const mapper = createApiAssetMapper({ ts, validateApiContent, readSource: (file) => archivedSource(file) })
  const mappings = plans.apiMappings.map((mapping) => mapper.mapCall(mapping))
  fs.writeFileSync(path.join(output, 'host-api-assets.json'), JSON.stringify({ version: 1, assets: [...mapper.assets.values()], mappings }, null, 2) + '\n')
  console.log(JSON.stringify({ calls: mappings.length, mappedCalls: mappings.filter((mapping) => mapping.assetCode).length, uniqueAssets: mapper.assets.size, blocked: mappings.filter((mapping) => mapping.blockers.length).length }))
}
