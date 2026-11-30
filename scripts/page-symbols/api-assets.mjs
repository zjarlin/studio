import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { requireFrom } from '../lib/packages.mjs'

const root = path.resolve(process.argv[2])
const output = path.resolve(process.argv[3])
const require = requireFrom(root)
const ts = require('typescript')
const { validateApiContent } = await import(pathToFileURL(path.join(root, 'studio/packages/common/components/online-openapi/frontend/api-content.mjs')))
const plans = JSON.parse(fs.readFileSync(path.join(output, 'migration-plans.json'), 'utf8'))
const assets = []
const mappings = plans.apiMappings.map((mapping) => {
  const ast = ts.createSourceFile('call.ts', mapping.source.call, ts.ScriptTarget.Latest, true)
  const call = ast.statements[0]?.expression
  const options = call && ts.isCallExpression(call) ? call.arguments[0] : null
  const result = { ...mapping, required: [], parameters: {}, blockers: [] }
  if (!options || !ts.isObjectLiteralExpression(options)) {
    result.required.push({ role: 'request-options', expression: options?.getText(ast) ?? '', reason: '非字面量请求参数需调用端传入' })
    result.blockers.push('dynamic-request-options')
    return result
  }
  for (const property of options.properties) {
    const name = property.name?.getText(ast).replace(/^['"]|['"]$/g, '')
    if (!ts.isPropertyAssignment(property) && !ts.isShorthandPropertyAssignment(property)) { result.blockers.push('spread-request-options'); continue }
    const value = ts.isPropertyAssignment(property) ? property.initializer : property.name
    result.parameters[name] = value.getText(ast)
    if (name === 'url' && (ts.isStringLiteral(value) || ts.isNoSubstitutionTemplateLiteral(value))) { result.url = value.text; continue }
    if (name === 'url' && ts.isTemplateExpression(value)) {
      result.required.push(...value.templateSpans.map((span) => ({ role: 'url-interpolation', expression: span.expression.getText(ast) })))
    }
    if (['params', 'data', 'url', 'headers'].includes(name)) { result.required.push({ role: name, expression: value.getText(ast) }) }
  }
  if (!result.url) { result.blockers.push('dynamic-url') }
  if (result.url?.startsWith('/')) {
    result.required.push({ role: 'api-origin', expression: 'host request baseURL', reason: '现有接口契约只接受绝对HTTP(S)地址，宿主地址不得编造或硬编码' })
    result.blockers.push('host-api-origin')
  }
  if (result.required.some((parameter) => ['params', 'data', 'headers'].includes(parameter.role))) { result.blockers.push('dynamic-arguments') }
  if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'].includes(result.method)) { result.blockers.push('transport-method-adapter') }
  if (!result.blockers.length) {
    const content = { method: result.method, url: result.url, headers: {}, description: `源码接口 ${mapping.id}` }
    try {
      validateApiContent(content)
      assets.push({ kind: 'API', code: mapping.id.replaceAll('-', '_'), name: mapping.id, content })
      result.status = 'validated-awaiting-host-execution'
    } catch (error) { result.blockers.push(error.message) }
  }
  return result
})
fs.writeFileSync(path.join(output, 'api-adapters.json'), JSON.stringify({ version: 1, assets, mappings }, null, 2) + '\n')
console.log(JSON.stringify({ requestMappings: mappings.length, validatedApiAssets: assets.length, blocked: mappings.filter((mapping) => mapping.blockers.length).length }))
