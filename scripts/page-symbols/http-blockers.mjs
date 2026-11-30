import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { requireFrom } from '../lib/packages.mjs'

const root = path.resolve(process.argv[2])
const output = path.resolve(process.argv[3])
const require = requireFrom(root)
const ts = require('typescript')
const vue = require('@vue/compiler-sfc')
const reports = JSON.parse(fs.readFileSync(path.join(output, 'adapted-report.json'), 'utf8'))
const mappings = JSON.parse(fs.readFileSync(path.join(output, 'host-api-assets.json'), 'utf8')).mappings
const files = new Map()
const entries = []
for (const report of reports.filter((entry) => entry.blockers.includes('host-http-provider-required'))) {
  const pack = JSON.parse(fs.readFileSync(path.join(output, 'adapted', `${report.id}.json`), 'utf8'))
  const dependencies = []
  for (const file of pack.files) {
    if (!files.has(file.path)) {
      const parsed = file.path.endsWith('.vue') ? vue.parse(file.content).descriptor : null
      const blocks = parsed ? [parsed.script, parsed.scriptSetup].filter(Boolean).map((block) => block.content) : [file.content]
      const imports = []
      const calls = []
      for (const block of blocks) {
        const ast = ts.createSourceFile(file.path, block, ts.ScriptTarget.Latest, true, file.path.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
        const nodes = ast.statements.filter(ts.isImportDeclaration).filter((node) => node.moduleSpecifier.text.endsWith('/http/index.ts'))
        for (const node of nodes) {
          imports.push({ statement: node.getText(ast), typeOnly: Boolean(node.importClause?.isTypeOnly), defaultName: node.importClause?.name?.text })
          const local = node.importClause?.name?.text
          if (!local) { continue }
          const visit = (item) => {
            if (ts.isCallExpression(item) && ts.isPropertyAccessExpression(item.expression) && item.expression.expression.getText(ast) === local) {
              calls.push({ method: item.expression.name.text, source: item.getText(ast) })
            }
            ts.forEachChild(item, visit)
          }
          visit(ast)
        }
      }
      const blockedMappings = mappings.filter((mapping) => mapping.source.path === file.path && mapping.blockers.length)
      const groups = new Set()
      for (const call of calls) { groups.add(['download', 'upload'].includes(call.method) ? call.method : 'unmapped-json') }
      if (blockedMappings.some((mapping) => mapping.blockers.includes('dynamic-path-prefix'))) { groups.add('dynamic-url') }
      if (imports.some((item) => !item.typeOnly) && !calls.length) { groups.add('provider-or-client-injection') }
      files.set(file.path, { path: file.path, imports, calls, blockedMappings, groups: [...groups] })
    }
    if (files.get(file.path).imports.length) { dependencies.push(file.path) }
  }
  entries.push({ id: report.id, entry: report.entry, dependencies, groups: [...new Set(dependencies.flatMap((file) => files.get(file).groups))] })
}
const dependencies = [...files.values()].filter((file) => file.imports.length)
const groups = ['download', 'upload', 'dynamic-url', 'unmapped-json', 'provider-or-client-injection']
const summary = {
  entries: entries.length,
  files: dependencies.length,
  typeOnlyOnlyFiles: dependencies.filter((file) => file.imports.every((item) => item.typeOnly)).length,
  groups: Object.fromEntries(groups.map((group) => [group, { entries: entries.filter((entry) => entry.groups.includes(group)).length, files: dependencies.filter((file) => file.groups.includes(group)).length }])),
  calls: dependencies.reduce((result, file) => { for (const call of file.calls) { result[call.method] = (result[call.method] ?? 0) + 1 }; return result }, {})
}
fs.writeFileSync(path.join(output, 'http-blockers.json'), JSON.stringify({ summary, entries, files: dependencies }, null, 2))
console.log(JSON.stringify(summary, null, 2))
