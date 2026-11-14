function runtimeScripts(content, file, vue, dom) {
  const scripts = []
  const parsed = file.endsWith('.vue') ? vue.parse(content, { filename: file }).descriptor : null
  if (parsed) {
    scripts.push(...[parsed.script, parsed.scriptSetup].filter(Boolean).map(block => block.content))
    if (parsed.template) {
      const template = dom.baseParse(parsed.template.content)
      const visit = node => {
        if (node.type === 5) { scripts.push(node.content.content) }
        for (const property of node.props ?? []) { if (property.type === 7 && property.exp) { scripts.push(property.exp.content) } }
        for (const child of node.children ?? []) { visit(child) }
      }
      visit(template)
    }
  } else { scripts.push(content) }
  return scripts
}

// 仅识别运行时访问，避免把安全检测字符串、注释和类型字段当作私有上下文依赖。
export function privateContextAccesses(content, file, ts, vue, dom) {
  const names = new Set(['getAccessToken', 'getRefreshToken', 'localStorage', 'sessionStorage'])
  const accesses = new Set()
  for (const source of runtimeScripts(content, file, vue, dom)) {
    const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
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

// 构建期环境依赖同样按语法判定，不因文档提到import.meta.env而封禁组件。
export function buildEnvironmentAccesses(content, file, ts, vue, dom) {
  const accesses = new Set()
  for (const source of runtimeScripts(content, file, vue, dom)) {
    const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
    const visit = node => {
      if (ts.isTypeNode(node)) { return }
      if (ts.isMetaProperty(node) && node.keywordToken === ts.SyntaxKind.ImportKeyword && node.name.text === 'meta') {
        const parent = node.parent
        if ((ts.isPropertyAccessExpression(parent) && parent.name.text === 'env') || (ts.isElementAccessExpression(parent) && ts.isStringLiteral(parent.argumentExpression) && parent.argumentExpression.text === 'env')) { accesses.add(parent.getText(ast)) }
      }
      ts.forEachChild(node, visit)
    }
    visit(ast)
  }
  return [...accesses]
}
