import path from 'node:path'

// 路由图元只在宿主授权的沙箱门面内运行；真实路由表、组件、守卫和认证上下文不进图元。
export const SOURCE_ROUTE_SUPPORTED_IMPORTS = new Set([
  'useRoute',
  'useRouter',
  'RouterLink',
  'onBeforeRouteLeave',
  'onBeforeRouteUpdate'
])
export const SOURCE_ROUTE_SUPPORTED_ROUTER_MEMBERS = new Set([
  'push',
  'replace',
  'resolve',
  'hasRoute',
  'currentRoute',
  'options',
  'isReady'
])
export const SOURCE_ROUTE_SUPPORTED_LOCATION_MEMBERS = new Set([
  'name',
  'path',
  'fullPath',
  'hash',
  'params',
  'query'
])

function importBindings(node, ts) {
  const clause = node.importClause
  if (!clause || clause.isTypeOnly) {
    return []
  }
  const bindings = []
  if (clause.name) {
    bindings.push({ imported: 'default', local: clause.name.text, typeOnly: false })
  }
  if (!clause.namedBindings) {
    return bindings
  }
  if (ts.isNamespaceImport(clause.namedBindings)) {
    bindings.push({ imported: '*', local: clause.namedBindings.name.text, typeOnly: false })
    return bindings
  }
  for (const element of clause.namedBindings.elements) {
    bindings.push({
      imported: element.propertyName?.text ?? element.name.text,
      local: element.name.text,
      typeOnly: element.isTypeOnly
    })
  }
  return bindings
}

function collectRuntimeBindings(ast, ts) {
  const imports = new Map()
  const namespaces = new Set()
  for (const statement of ast.statements) {
    if (!ts.isImportDeclaration(statement) || statement.moduleSpecifier.text !== 'vue-router') {
      continue
    }
    for (const binding of importBindings(statement, ts)) {
      if (binding.typeOnly) {
        continue
      }
      imports.set(binding.local, binding.imported)
      if (binding.imported === '*') {
        namespaces.add(binding.local)
      }
    }
  }

  const routerAliases = new Set()
  const routeAliases = new Set()
  const routerDestructured = new Set()
  const routeDestructured = new Set()
  function resolveRuntimeImport(identifier) {
    return imports.get(identifier) ?? identifier
  }
  function collectBinding(name, callName) {
    if (ts.isIdentifier(name)) {
      if (callName === 'useRouter') {
        routerAliases.add(name.text)
      } else {
        routeAliases.add(name.text)
      }
      return
    }
    if (!ts.isObjectBindingPattern(name)) {
      return
    }
    const target = callName === 'useRouter' ? routerDestructured : routeDestructured
    for (const element of name.elements) {
      if (ts.isOmittedExpression(element) || !ts.isIdentifier(element.name)) {
        target.add('*')
        continue
      }
      target.add(element.propertyName?.getText(ast) ?? element.name.text)
    }
  }
  function visit(node) {
    if (ts.isVariableDeclaration(node) && node.initializer) {
      let callName = ''
      if (ts.isCallExpression(node.initializer) && ts.isIdentifier(node.initializer.expression)) {
        callName = resolveRuntimeImport(node.initializer.expression.text)
      } else if (ts.isCallExpression(node.initializer) && ts.isPropertyAccessExpression(node.initializer.expression)) {
        const access = node.initializer.expression
        if (ts.isIdentifier(access.expression) && namespaces.has(access.expression.text)) {
          callName = access.name.text
        }
      }
      if (callName === 'useRouter' || callName === 'useRoute') {
        collectBinding(node.name, callName)
      } else if (callName === 'createRouter' && ts.isIdentifier(node.name)) {
        routerAliases.add(node.name.text)
      } else if (ts.isIdentifier(node.name) && ts.isIdentifier(node.initializer)) {
        if (routerAliases.has(node.initializer.text)) {
          routerAliases.add(node.name.text)
        }
        if (routeAliases.has(node.initializer.text)) {
          routeAliases.add(node.name.text)
        }
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(ast)
  return { imports, namespaces, routerAliases, routeAliases, routerDestructured, routeDestructured, resolveRuntimeImport }
}

function isThisProperty(node, name, ts) {
  return ts.isPropertyAccessExpression(node) && ts.isThis(node.expression) && node.name.text === name
}

/**
 * 元素访问只有在键能被静态证明时才能进入图元。
 *
 * 条件表达式的每个分支都必须是字符串字面量；只要混入变量或函数结果，
 * 就无法保证作者最终只会调用宿主门面允许的成员，整个访问仍按动态 API 阻断。
 */
function staticElementMembers(node, ts) {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return [node.text]
  }
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isTypeAssertionExpression(node)) {
    return staticElementMembers(node.expression, ts)
  }
  if (ts.isConditionalExpression(node)) {
    const whenTrue = staticElementMembers(node.whenTrue, ts)
    const whenFalse = staticElementMembers(node.whenFalse, ts)
    return whenTrue && whenFalse ? [...whenTrue, ...whenFalse] : null
  }
  return null
}

function templateText(source, filename, vue) {
  if (!filename.endsWith('.vue') || !vue) {
    return ''
  }
  return vue.parse(source, { filename }).descriptor.template?.content ?? ''
}

function auditTemplate(source, filename, vue, bindings, addSupported, addUnsupported) {
  const template = templateText(source, filename, vue)
  if (!template) {
    return
  }
  if (/<RouterView\b/i.test(template)) {
    addUnsupported('RouterView')
  }
  if (/<RouterLink\b/i.test(template)) {
    addSupported('RouterLink')
  }
  if (/\$router\s*\[/.test(template)) {
    addUnsupported('$router.*')
  } else if (/\$router\b/.test(template)) {
    addSupported('$router')
  }
  if (/\$route\s*\[/.test(template)) {
    addUnsupported('$route.*')
  } else {
    for (const match of template.matchAll(/\$route\s*\.\s*([A-Za-z_$][\w$]*)/g)) {
      if (SOURCE_ROUTE_SUPPORTED_LOCATION_MEMBERS.has(match[1])) {
        addSupported('$route.' + match[1])
      } else {
        addUnsupported('$route.' + match[1])
      }
    }
  }
  for (const route of bindings.routeAliases) {
    for (const match of template.matchAll(new RegExp(`\\b${route.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\\\$&')}\\s*\\.\\s*([A-Za-z_$][\\w$]*)`, 'g'))) {
      if (SOURCE_ROUTE_SUPPORTED_LOCATION_MEMBERS.has(match[1])) {
        addSupported('route.' + match[1])
      } else {
        addUnsupported('route.' + match[1])
      }
    }
  }
  for (const router of bindings.routerAliases) {
    for (const match of template.matchAll(new RegExp(`\\b${router.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\\\$&')}\\s*\\.\\s*([A-Za-z_$][\\w$]*)`, 'g'))) {
      if (SOURCE_ROUTE_SUPPORTED_ROUTER_MEMBERS.has(match[1])) {
        addSupported('useRouter.' + match[1])
      } else {
        addUnsupported('useRouter.' + match[1])
      }
    }
  }
}

function auditSource(source, filename, ts, vue) {
  const supported = new Set()
  const unsupported = new Set()
  const addSupported = name => supported.add(name)
  const addUnsupported = name => unsupported.add(name)
  const scriptKind = filename.endsWith('.tsx') ? ts.ScriptKind.TSX : filename.endsWith('.jsx') ? ts.ScriptKind.JSX : ts.ScriptKind.TS
  const blocks = filename.endsWith('.vue') && vue && /<script\b/i.test(source)
    ? (() => {
        const parsed = vue.parse(source, { filename }).descriptor
        return [parsed.script, parsed.scriptSetup].filter(Boolean).map(block => block.content)
      })()
    : [source]

  let templateBindings = null
  for (const block of blocks) {
    const ast = ts.createSourceFile(filename, block, ts.ScriptTarget.Latest, true, scriptKind)
    const bindings = collectRuntimeBindings(ast, ts)
    templateBindings ??= bindings
    for (const imported of bindings.imports.values()) {
      if (imported === '*') {
        continue
      }
      if (SOURCE_ROUTE_SUPPORTED_IMPORTS.has(imported)) {
        addSupported(imported)
      } else {
        addUnsupported(imported)
      }
    }
    for (const member of bindings.routerDestructured) {
      if (SOURCE_ROUTE_SUPPORTED_ROUTER_MEMBERS.has(member)) {
        addSupported('useRouter.' + member)
      } else {
        addUnsupported('useRouter.' + member)
      }
    }
    for (const member of bindings.routeDestructured) {
      if (SOURCE_ROUTE_SUPPORTED_LOCATION_MEMBERS.has(member)) {
        addSupported('route.' + member)
      } else {
        addUnsupported('route.' + member)
      }
    }

    function isUseCall(node, callName) {
      if (!ts.isCallExpression(node) || !ts.isIdentifier(node.expression)) {
        return false
      }
      return bindings.resolveRuntimeImport(node.expression.text) === callName
    }

    function isRouterExpression(node) {
      if (ts.isIdentifier(node)) {
        return bindings.routerAliases.has(node.text)
      }
      return isUseCall(node, 'useRouter')
    }

    function isRouteExpression(node) {
      if (ts.isIdentifier(node)) {
        return bindings.routeAliases.has(node.text)
      }
      return isUseCall(node, 'useRoute')
    }

    function isInsideImport(node) {
      let current = node.parent
      while (current) {
        if (ts.isImportDeclaration(current) || ts.isImportEqualsDeclaration(current)) {
          return true
        }
        current = current.parent
      }
      return false
    }

    function visit(node) {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
        const call = bindings.resolveRuntimeImport(node.expression.text)
        if (call === 'useRoute' || call === 'useRouter') {
          addSupported(call)
        }
      }
      if (ts.isPropertyAccessExpression(node)) {
        const member = node.name.text
        const object = node.expression
        if (ts.isIdentifier(object) && bindings.namespaces.has(object.text)) {
          if (SOURCE_ROUTE_SUPPORTED_IMPORTS.has(member)) {
            addSupported(member)
          } else {
            addUnsupported(member)
          }
        }
        const routerAccess = isRouterExpression(object) || isThisProperty(object, '$router', ts)
        const routeAccess = isRouteExpression(object) || isThisProperty(object, '$route', ts)
        if (isThisProperty(node, '$router', ts) || isThisProperty(node, '$route', ts)) {
          addSupported(member)
        } else if (routerAccess) {
          if (SOURCE_ROUTE_SUPPORTED_ROUTER_MEMBERS.has(member)) {
            addSupported('useRouter.' + member)
          } else {
            addUnsupported('useRouter.' + member)
          }
        } else if (routeAccess) {
          if (SOURCE_ROUTE_SUPPORTED_LOCATION_MEMBERS.has(member)) {
            addSupported('route.' + member)
          } else {
            addUnsupported('route.' + member)
          }
        }
      }
      if (ts.isElementAccessExpression(node)) {
        const object = node.expression
        const members = staticElementMembers(node.argumentExpression, ts)
        if (ts.isIdentifier(object) && bindings.namespaces.has(object.text)) {
          if (!members || members.some(member => !SOURCE_ROUTE_SUPPORTED_IMPORTS.has(member))) {
            addUnsupported('vue-router.*')
          } else {
            members.forEach(addSupported)
          }
        } else if (isRouterExpression(object) || isThisProperty(object, '$router', ts)) {
          if (!members || members.some(member => !SOURCE_ROUTE_SUPPORTED_ROUTER_MEMBERS.has(member))) {
            addUnsupported('useRouter.*')
          } else {
            members.forEach(member => addSupported('useRouter.' + member))
          }
        } else if (isRouteExpression(object) || isThisProperty(object, '$route', ts)) {
          if (!members || members.some(member => !SOURCE_ROUTE_SUPPORTED_LOCATION_MEMBERS.has(member))) {
            addUnsupported('route.*')
          } else {
            members.forEach(member => addSupported('route.' + member))
          }
        }
      }
      if (ts.isIdentifier(node)) {
        if (node.text === '$router') {
          addSupported('$router')
        } else if (node.text === '$route') {
          addSupported('$route')
        } else if (bindings.namespaces.has(node.text) && !isInsideImport(node) &&
          !ts.isPropertyAccessExpression(node.parent) && !ts.isQualifiedName(node.parent)) {
          addUnsupported('vue-router-namespace')
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(ast)
    if (!templateBindings) {
      templateBindings = bindings
    }
  }
  auditTemplate(source, filename, vue, templateBindings ?? collectRuntimeBindings(ts.createSourceFile(filename, '', ts.ScriptTarget.Latest, true, scriptKind), ts), addSupported, addUnsupported)

  return {
    required: supported.size > 0 || unsupported.size > 0,
    supported: [...supported].sort(),
    unsupported: [...unsupported].sort(),
    blockers: [...unsupported].sort().map(name => 'host-route-capability-required:' + name)
  }
}

/** 对完整源码包做静态能力审计，编译期与装配期共用同一判定。 */
export function inspectSourceRouteCapabilities(files, { ts, vue }) {
  const aggregate = { required: false, supported: new Set(), unsupported: new Set(), blockers: new Set() }
  for (const file of files) {
    const report = auditSource(file.content, file.path, ts, vue)
    aggregate.required ||= report.required
    report.supported.forEach(name => aggregate.supported.add(name))
    report.unsupported.forEach(name => aggregate.unsupported.add(name))
    report.blockers.forEach(name => aggregate.blockers.add(name))
  }
  return {
    required: aggregate.required,
    supported: [...aggregate.supported].sort(),
    unsupported: [...aggregate.unsupported].sort(),
    blockers: [...aggregate.blockers].sort()
  }
}

/** 单文件版本供 adapt/build 在转换后立即判定，避免把运行时不支持的能力放行。 */
export function inspectSourceRouteSource(source, filename, options) {
  return auditSource(source, path.normalize(filename), options.ts, options.vue)
}
