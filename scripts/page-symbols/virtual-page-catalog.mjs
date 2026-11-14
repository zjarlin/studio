// 隔离源码包只提供空声明快照，不携带宿主页面加载器、导航或授权数据。
export const virtualPageCatalogPath = '__page_symbols__/page-catalog.mjs'
export function virtualPageCatalogSource() {
  return 'export const catalog = Object.freeze({ schemaVersion: 1, application: "", packages: Object.freeze([]), menus: Object.freeze([]) });\nexport const metadata = Object.freeze({});\n'
}

// 只接受明确的静态具名导入；重导出和类型查询也不能绕过白名单。
export function inspectVirtualImports(ast, ts) {
  const imports = []
  const blockers = new Set()
  const reject = (reason) => blockers.add(`virtual-module-rejected:${reason}`)
  const isVirtual = (value) => typeof value === 'string' && (value.startsWith('virtual:') || value.startsWith('\0'))
  const visit = (node) => {
    if (ts.isImportDeclaration(node) && isVirtual(node.moduleSpecifier.text)) {
      const module = node.moduleSpecifier.text
      const clause = node.importClause
      if (module !== 'virtual:page-catalog') { reject(module) }
      else if (!clause || clause.name || !clause.namedBindings || !ts.isNamedImports(clause.namedBindings) || !clause.namedBindings.elements.length) { reject('import-form') }
      else {
        const names = clause.namedBindings.elements.map((item) => item.propertyName?.text ?? item.name.text)
        if (names.some((name) => !['catalog', 'metadata'].includes(name))) { reject(`export:${names.join(',')}`) }
        else { imports.push(node) }
      }
    }
    if (ts.isExportDeclaration(node) && isVirtual(node.moduleSpecifier?.text)) { reject('re-export') }
    if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference) && isVirtual(node.moduleReference.expression?.text)) { reject('require') }
    if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) && isVirtual(node.argument.literal.text)) { reject('type-query') }
    if (ts.isCallExpression(node)) {
      const argument = node.arguments[0]
      const value = argument && (ts.isStringLiteralLike(argument) ? argument.text : undefined)
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword && (isVirtual(value) || value === undefined)) { reject('dynamic-import') }
      if (ts.isIdentifier(node.expression) && node.expression.text === 'require' && isVirtual(value)) { reject('require') }
    }
    ts.forEachChild(node, visit)
  }
  visit(ast)
  return { imports, blockers: [...blockers].sort() }
}
