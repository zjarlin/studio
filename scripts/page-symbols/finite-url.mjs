// 只收敛源码闭包内可证明的字符串集合；不把动态URL透传为宿主代理。
export function analyzeFiniteUrl(ts, source, offset) {
  const ast = ts.createSourceFile('source.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const host = { getSourceFile: (name) => name === 'source.ts' ? ast : undefined, getDefaultLibFileName: () => '', writeFile: () => {}, getCurrentDirectory: () => '', getDirectories: () => [], fileExists: (name) => name === 'source.ts', readFile: () => '', getCanonicalFileName: (name) => name, useCaseSensitiveFileNames: () => true, getNewLine: () => '\n' }
  const checker = ts.createProgram(['source.ts'], { noLib: true, noResolve: true }, host).getTypeChecker()
  const proof = []
  let call
  const locate = (node) => { if (ts.isCallExpression(node) && node.getStart(ast) === offset) { call = node }; ts.forEachChild(node, locate) }
  locate(ast)
  const options = call?.arguments[0]
  const property = options && ts.isObjectLiteralExpression(options) ? options.properties.find((item) => ts.isPropertyAssignment(item) && item.name.getText(ast).replace(/['"]/g, '') === 'url') : null
  if (!property) { throw new Error('finite-url-missing-source-call') }
  const active = new Set()
  const unique = (values) => {
    const result = [...new Set(values)]
    if (!result.length || result.length > 64) { throw new Error('finite-url-set-limit') }
    return result
  }
  const combine = (left, right) => unique(left.flatMap((a) => right.map((b) => a + b)))
  const unwrap = (node) => {
    while (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isTypeAssertionExpression(node) || ts.isNonNullExpression(node)) { node = node.expression }
    return node
  }
  function strings(raw) {
    const node = unwrap(raw)
    if (active.has(node)) { throw new Error('finite-url-recursive-value') }
    active.add(node)
    try { return evaluate(node) } finally { active.delete(node) }
  }
  function evaluate(node) {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) { return [node.text] }
    if (ts.isConditionalExpression(node)) { return unique([...strings(node.whenTrue), ...strings(node.whenFalse)]) }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) { return combine(strings(node.left), strings(node.right)) }
    if (ts.isTemplateExpression(node)) {
      let values = [node.head.text]
      for (const span of node.templateSpans) { values = combine(values, strings(span.expression).map((value) => value + span.literal.text)) }
      return values
    }
    if (!ts.isIdentifier(node)) { throw new Error('finite-url-unproven-expression') }
    const symbol = checker.getSymbolAtLocation(node)
    if (symbol?.declarations?.length !== 1) { throw new Error('finite-url-ambiguous-binding') }
    const declaration = symbol.declarations[0]
    if (ts.isVariableDeclaration(declaration) && declaration.initializer && (declaration.parent.flags & ts.NodeFlags.Const)) { return strings(declaration.initializer) }
    if (ts.isBindingElement(declaration)) { return tupleValues(declaration) }
    if (ts.isParameter(declaration)) { return parameterValues(declaration) }
    throw new Error('finite-url-mutable-or-external-binding')
  }
  function tupleValues(binding) {
    const pattern = binding.parent
    const declaration = pattern.parent
    const list = declaration.parent
    const loop = list.parent
    if (!ts.isArrayBindingPattern(pattern) || !ts.isVariableDeclaration(declaration) || !ts.isForOfStatement(loop) || !(list.flags & ts.NodeFlags.Const)) { throw new Error('finite-url-unproven-destructuring') }
    const array = unwrap(loop.expression)
    if (!ts.isArrayLiteralExpression(array)) { throw new Error('finite-url-dynamic-iteration') }
    const index = pattern.elements.indexOf(binding)
    const values = array.elements.flatMap((element) => {
      const tuple = unwrap(element)
      if (!ts.isArrayLiteralExpression(tuple) || !tuple.elements[index]) { throw new Error('finite-url-incomplete-tuple') }
      return strings(tuple.elements[index])
    })
    proof.push({ kind: 'const-iteration', binding: binding.name.getText(ast), offset: loop.getStart(ast), values: unique(values) })
    return unique(values)
  }
  function parameterValues(parameter) {
    const owner = parameter.parent
    const declaration = ts.isFunctionDeclaration(owner) ? owner : owner.parent
    const name = declaration.name
    if (!name || !ts.isIdentifier(name)) { throw new Error('finite-url-unproven-function') }
    let parent = declaration.parent
    while (parent && !ts.isFunctionLike(parent)) { parent = parent.parent }
    if (!parent) { throw new Error('finite-url-open-function-boundary') }
    if (ts.isVariableDeclaration(declaration) && !(declaration.parent.flags & ts.NodeFlags.Const)) { throw new Error('finite-url-mutable-function') }
    const functionSymbol = checker.getSymbolAtLocation(name)
    const references = []
    const inspect = (node) => {
      if (ts.isIdentifier(node) && node !== name) {
        const current = ts.isShorthandPropertyAssignment(node.parent) ? checker.getShorthandAssignmentValueSymbol(node.parent) : checker.getSymbolAtLocation(node)
        if (current === functionSymbol) {
          if (!ts.isCallExpression(node.parent) || node.parent.expression !== node) { throw new Error('finite-url-escaped-function-reference') }
          references.push(node.parent)
        }
      }
      ts.forEachChild(node, inspect)
    }
    inspect(ast)
    if (!references.length) { throw new Error('finite-url-no-call-sites') }
    const index = owner.parameters.indexOf(parameter)
    const values = references.flatMap((reference) => {
      const argument = reference.arguments[index]
      if (!argument || ts.isSpreadElement(argument)) { throw new Error('finite-url-missing-call-argument') }
      return strings(argument)
    })
    proof.push({ kind: 'closed-function-calls', function: name.text, parameter: parameter.name.getText(ast), calls: references.map((reference) => ({ offset: reference.getStart(ast), argument: reference.arguments[index].getText(ast) })), values: unique(values) })
    return unique(values)
  }
  const values = strings(property.initializer)
  if (values.some((value) => !value.startsWith('/') || value.startsWith('//') || value.includes('://'))) { throw new Error('finite-url-not-host-path') }
  return { values, expression: property.initializer.getText(ast), proof }
}

export function finiteCodeExpression(expression, choices) {
  return `((url) => { const codes = ${JSON.stringify(choices)}; if (!Object.prototype.hasOwnProperty.call(codes, url)) { throw new Error('URL不在已证明的接口集合中') }; return codes[url] })(${expression})`
}
