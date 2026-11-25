import { SourcePackageError } from '@studio/common/components/canvas-kernel/frontend/template/source-package.mjs'
import { babelParse, walk } from 'vue/compiler-sfc'

export async function sha256(text) {
    const bytes = new TextEncoder().encode(text)
    const digest = await crypto.subtle.digest('SHA-256', bytes)
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

// 只转换成熟 npm 包常见的常量全局探测；作者源码与其它动态执行不经过此转换。
export function normalizeNpmGlobals(source) {
    const transforms = []
    const ast = babelParse(source, { sourceType: 'module' })
    const bound = new Set()
    const defines = { __VUE_OPTIONS_API__: 'true', __VUE_PROD_DEVTOOLS__: 'false', __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false' }
    const collectBindings = (pattern) => {
        if (!pattern) return
        if (pattern.type === 'Identifier') bound.add(pattern.name)
        else if (pattern.type === 'RestElement') collectBindings(pattern.argument)
        else if (pattern.type === 'AssignmentPattern') collectBindings(pattern.left)
        else if (pattern.type === 'ArrayPattern') pattern.elements.forEach(collectBindings)
        else if (pattern.type === 'ObjectPattern') pattern.properties.forEach((property) => collectBindings(property.type === 'RestElement' ? property.argument : property.value))
    }
    walk(ast, {
        enter(node) {
            if (node.type === 'VariableDeclarator') collectBindings(node.id)
            if (['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression', 'ObjectMethod', 'ClassMethod'].includes(node.type)) {
                collectBindings(node.id)
                node.params.forEach(collectBindings)
            }
            if (['ImportSpecifier', 'ImportDefaultSpecifier', 'ImportNamespaceSpecifier'].includes(node.type)) collectBindings(node.local)
            if (node.type === 'CatchClause') collectBindings(node.param)
            if (['ClassDeclaration', 'ClassExpression'].includes(node.type)) collectBindings(node.id)
            if (node.type === 'AssignmentExpression') collectBindings(node.left)
            if (node.type === 'UpdateExpression') collectBindings(node.argument)
        }
    })
    walk(ast, {
        enter(node, parent) {
            // 官方 Vue 构建常量：保留 Options API，关闭生产开发工具和详细 hydration 诊断。
            // 仅依赖模块的自由引用参与 define；作者源码不经过此函数。
            if (node.type === 'Identifier' && Object.hasOwn(defines, node.name) && !bound.has(node.name)) {
                const propertyName = parent && ((['MemberExpression', 'OptionalMemberExpression'].includes(parent.type) && parent.property === node && !parent.computed) || (['ObjectProperty', 'ObjectMethod', 'ClassProperty', 'ClassMethod'].includes(parent.type) && parent.key === node && !parent.computed))
                const nonReference = parent && (['ImportSpecifier', 'ExportSpecifier', 'LabeledStatement', 'BreakStatement', 'ContinueStatement'].includes(parent.type))
                if (!propertyName && !nonReference) transforms.push({ kind: 'vue-production-define', start: node.start, end: node.end, original: node.name, replacement: parent?.type === 'ObjectProperty' && parent.shorthand ? `${node.name}: ${defines[node.name]}` : defines[node.name] })
            }
            if (bound.has('Function') || bound.has('globalThis')) return
            if (node.type !== 'CallExpression' || node.arguments.length !== 0) return
            const constructor = node.callee
            if (!['CallExpression', 'NewExpression'].includes(constructor.type) || constructor.callee.type !== 'Identifier' || constructor.callee.name !== 'Function' || constructor.arguments.length !== 1) return
            const argument = constructor.arguments[0]
            if (argument.type !== 'StringLiteral' || !/^\s*return\s+this\s*;?\s*$/.test(argument.value)) return
            transforms.push({ kind: 'constant-global-object', start: node.start, end: node.end, original: source.slice(node.start, node.end), replacement: 'globalThis' })
            this.skip()
        }
    })
    let code = source
    for (const change of [...transforms].sort((a, b) => b.start - a.start)) {
        code = code.slice(0, change.start) + change.replacement + code.slice(change.end)
    }
    return { code, transforms }
}

// 只读解析已保存 HTML 的工厂函数体，不执行作者或依赖代码。
export async function verifyCompiledNpmIntegrity(html) {
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
    const candidates = []
    for (const script of scripts) {
        const ast = babelParse(script[1], { sourceType: 'script' })
        walk(ast, {
            enter(node) {
                if (!['ArrowFunctionExpression', 'FunctionExpression'].includes(node.type) || node.body.type !== 'BlockStatement') return
                const declarations = node.body.body.filter((item) => item.type === 'VariableDeclaration').flatMap((item) => item.declarations)
                const lock = declarations.find((item) => item.id.type === 'Identifier' && item.id.name === '__npmLock')
                const factories = declarations.find((item) => item.id.type === 'Identifier' && item.id.name === '__factories')
                if (lock && factories) candidates.push({ source: script[1], lock: lock.init, factories: factories.init })
            }
        })
    }
    if (candidates.length !== 1) throw new SourcePackageError('INTEGRITY', '', '找不到唯一 npm 锁与静态工厂')
    const candidate = candidates[0]
    const lock = JSON.parse(candidate.source.slice(candidate.lock.start, candidate.lock.end))
    if (!Array.isArray(lock) || candidate.factories.type !== 'ObjectExpression') throw new SourcePackageError('INTEGRITY', '', 'npm 锁或工厂格式无效')
    const factories = new Map(candidate.factories.properties.filter((item) => item.type === 'ObjectProperty' && item.key.type === 'StringLiteral' && item.key.value.startsWith('npm:')).map((item) => [item.key.value, item.value]))
    if (lock.length !== factories.size || new Set(lock.map((item) => item.id)).size !== lock.length) throw new SourcePackageError('INTEGRITY', '', 'npm 锁与工厂数量不一致')
    for (const entry of lock) {
        if (entry.id.endsWith('.css') && await sha256(html.match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? '') !== entry.embeddedStyleSha256) throw new SourcePackageError('INTEGRITY', entry.id, 'npm CSS 内容与保存哈希不一致')
        const factory = factories.get(entry.id)
        if (factory?.type !== 'FunctionExpression' || !/^[a-f0-9]{64}$/.test(entry.embeddedSha256 ?? '')) throw new SourcePackageError('INTEGRITY', entry.id, 'npm 工厂或嵌入哈希缺失')
        const code = candidate.source.slice(factory.body.start + 1, factory.body.end - 1)
        if (await sha256(code) !== entry.embeddedSha256) throw new SourcePackageError('INTEGRITY', entry.id, 'npm 工厂内容与保存哈希不一致')
    }
    return lock
}
