import path from 'node:path'

// 只按运行时导入的能力判定；字典常量和类型不要求拉取宿主数据。
export function providerNeeds(files, ts, vue) {
  const consumers = { dict: [], user: [] }
  const dictReaders = new Set(['getDictOptions', 'getDictMap', 'getDictTypes', 'getIntDictOptions', 'getStrDictOptions', 'getBoolDictOptions', 'getDictObj', 'getDictLabel', 'loadDictOptions', 'resetDict', 'useDictStore'])
  for (const file of files) {
    const descriptor = file.path.endsWith('.vue') ? vue.parse(file.content).descriptor : null
    const blocks = descriptor ? [descriptor.script, descriptor.scriptSetup].filter(Boolean).map((block) => block.content) : [file.content]
    for (const block of blocks) {
      const ast = ts.createSourceFile(file.path, block, ts.ScriptTarget.Latest, true, file.path.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
      for (const node of ast.statements.filter(ts.isImportDeclaration)) {
        if (node.importClause?.isTypeOnly) { continue }
        const module = node.moduleSpecifier.text
        const target = module.startsWith('.') ? path.posix.normalize(path.posix.join(path.posix.dirname(file.path), module)) : module
        // 字典读模型的本体在 `system-dict`（`/dict` 入口），宿主端口是 `HOST_DICT`；
        // 两者都算「这一页要字典」，因为真正决定要不要拉数据的是读了哪一组符号。
        const kind = /(?:\/host\/dict|@ui-kit\/host\/dict|@zjarlin\/system-dict-ui\/dict|system-dict-ui\/frontend\/dict-store)(?:\.ts)?$/.test(target) ? 'dict' : /(?:\/host\/user|@ui-kit\/host\/user)(?:\.ts)?$/.test(target) ? 'user' : null
        if (!kind) { continue }
        const bindings = node.importClause?.namedBindings
        if (!bindings) { continue }
        const names = ts.isNamedImports(bindings)
          ? bindings.elements.filter((item) => !item.isTypeOnly).map((item) => item.propertyName?.text ?? item.name.text)
          : [...block.matchAll(new RegExp(`\\b${bindings.name.text}\\.(\\w+)`, 'g'))].map((match) => match[1])
        const consumed = names.filter((name) => kind === 'dict' ? dictReaders.has(name) : name === 'useUserStore')
        if (consumed.length) { consumers[kind].push({ path: file.path, names: [...new Set(consumed)] }) }
      }
    }
  }
  return { dict: consumers.dict.length > 0, user: consumers.user.length > 0, consumers }
}
