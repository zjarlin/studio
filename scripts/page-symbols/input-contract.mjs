// 记录原组件的输入契约；不为业务必填属性伪造数据。
export function inspectInputContract(pack, ts, vue) {
  const wrapper = pack.files.find(file => file.path === pack.entry)?.content ?? ''
  const originalEntry = pack.entry.startsWith('__page_symbols__/') ? /import Page from ['"]\.\.\/([^'"]+)['"]/.exec(wrapper)?.[1] : pack.entry
  const file = pack.files.find(file => file.path === originalEntry)
  if (!file) { return { status: 'unresolved', reason: '原入口未找到', required: [] } }
  const parsed = file.path.endsWith('.vue') ? vue.parse(file.content, { filename: file.path }).descriptor : null
  const blocks = parsed ? [parsed.script, parsed.scriptSetup].filter(Boolean).map(block => block.content) : [file.content]
  const fields = []
  const unresolved = []
  const exposed = []
  const slots = []
  const visitTemplate = node => {
    if (node.type === 1 && node.tag === 'slot') {
      const staticName = node.props.find(property => property.type === 6 && property.name === 'name')
      const dynamicName = node.props.find(property => property.type === 7 && property.name === 'bind' && property.arg?.content === 'name')
      slots.push({ name: dynamicName ? null : staticName?.value?.content ?? 'default', expression: dynamicName?.exp?.content ?? null, hasFallback: node.children.some(child => child.type !== 3 && (child.type !== 2 || child.content.trim())) })
    }
    for (const child of node.children ?? []) { visitTemplate(child) }
  }
  if (parsed?.template?.ast) { visitTemplate(parsed.template.ast) }
  for (const source of blocks) {
    const ast = ts.createSourceFile(file.path, source, ts.ScriptTarget.Latest, true, file.path.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
    const aliases = new Map(ast.statements.filter(ts.isTypeAliasDeclaration).map(node => [node.name.text, node.type]))
    const interfaces = new Map(ast.statements.filter(ts.isInterfaceDeclaration).map(node => [node.name.text, node]))
    const name = node => ts.isIdentifier(node) || ts.isStringLiteral(node) ? node.text : null
    const typeFields = (type, defaults, seen = new Set()) => {
      if (ts.isTypeReferenceNode(type)) {
        const key = type.typeName.getText(ast)
        if (seen.has(key)) { unresolved.push(key); return }
        seen.add(key)
        const resolved = aliases.get(key) ?? interfaces.get(key)
        if (!resolved) { unresolved.push(key); return }
        typeFields(resolved, defaults, seen); return
      }
      if (!ts.isTypeLiteralNode(type) && !ts.isInterfaceDeclaration(type)) { unresolved.push(type.getText(ast)); return }
      if (type.heritageClauses?.length) { unresolved.push(type.heritageClauses.map(item => item.getText(ast)).join(';')) }
      for (const member of type.members) {
        if ((!ts.isPropertySignature(member) && !ts.isMethodSignature(member)) || !member.name) { continue }
        const key = name(member.name)
        if (!key) { unresolved.push(member.getText(ast)); continue }
        const type = ts.isMethodSignature(member) ? member.getText(ast) : member.type?.getText(ast) ?? 'unknown'
        fields.push({ name: key, required: !member.questionToken && !defaults.has(key), type, callable: ts.isMethodSignature(member) || type.includes('=>'), defaulted: defaults.has(key) })
      }
    }
    const visit = node => {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'defineModel') {
        const named = node.arguments[0] && ts.isStringLiteral(node.arguments[0])
        const key = named ? node.arguments[0].text : 'modelValue'
        const value = node.arguments[named ? 1 : 0]
        const options = value && ts.isObjectLiteralExpression(value) ? value.properties.filter(ts.isPropertyAssignment) : []
        const defaulted = options.some(item => name(item.name) === 'default')
        const type = node.typeArguments?.[0]?.getText(ast) ?? 'unknown'
        fields.push({ name: key, required: !defaulted && options.some(item => name(item.name) === 'required' && item.initializer.kind === ts.SyntaxKind.TrueKeyword), type, callable: type.includes('=>'), defaulted, model: true })
      }
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'defineExpose') {
        const value = node.arguments[0]
        if (value && ts.isObjectLiteralExpression(value)) {
          for (const property of value.properties) { exposed.push(property.name ? name(property.name) ?? property.name.getText(ast) : property.getText(ast)) }
        } else { exposed.push(value?.getText(ast) ?? '*') }
      }
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'defineProps') {
        const parent = node.parent
        const defaultObject = ts.isCallExpression(parent) && parent.expression.getText(ast) === 'withDefaults' ? parent.arguments[1] : null
        const defaults = new Set(defaultObject && ts.isObjectLiteralExpression(defaultObject) ? defaultObject.properties.map(item => item.name && name(item.name)).filter(Boolean) : [])
        if (node.typeArguments?.[0]) { typeFields(node.typeArguments[0], defaults) }
        else if (node.arguments[0] && ts.isObjectLiteralExpression(node.arguments[0])) {
          for (const property of node.arguments[0].properties) {
            if (!ts.isPropertyAssignment(property)) { unresolved.push(property.getText(ast)); continue }
            const initializer = property.initializer
            const options = ts.isObjectLiteralExpression(initializer) ? initializer.properties.filter(ts.isPropertyAssignment) : []
            const defaulted = options.some(item => name(item.name) === 'default')
            const callable = initializer.getText(ast) === 'Function' || options.some(item => name(item.name) === 'type' && item.initializer.getText(ast) === 'Function')
            fields.push({ name: name(property.name), required: !defaulted && options.some(item => name(item.name) === 'required' && item.initializer.kind === ts.SyntaxKind.TrueKeyword), type: initializer.getText(ast), callable, defaulted })
          }
        } else if (node.arguments[0] && ts.isArrayLiteralExpression(node.arguments[0])) {
          for (const property of node.arguments[0].elements) { fields.push({ name: name(property), required: false, type: 'unknown', defaulted: false }) }
        } else { unresolved.push(node.getText(ast)) }
      }
      ts.forEachChild(node, visit)
    }
    visit(ast)
  }
  const required = fields.filter(field => field.required).map(field => field.name)
  return { originalEntry, status: unresolved.length ? 'requires-contract-resolution' : required.length ? 'requires-runtime-inputs' : 'no-required-props-detected', required, callable: fields.filter(field => field.callable).map(field => field.name), exposed, slots, fields, unresolved }
}
