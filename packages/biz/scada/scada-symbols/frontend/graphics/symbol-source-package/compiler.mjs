import { resolveSourceRuntime, SOURCE_RUNTIME_DEPENDENCIES } from '@studio/common/components/canvas-kernel/frontend/template/source-runtime.mjs'
// 编译器运行在宿主；生成的作者代码交给实时 iframe 执行（该文档不设 sandbox、
// 不限制 CSP，见 `canvas-kernel/template/html-symbol.mjs`）。所以这里不做「运行环境
// 该不该允许某件事」的判断 —— `eval` / `new Function` 是作者的自由。
//
// 仍然会报错的只有**这个编译模型真的做不到**的形态，与安全无关：
// - 顶层 await：每个模块编译成同步工厂，挂载时同步执行；
// - `import.meta`：工厂是 CommonJS 形态，没有模块元信息；
// - 变量说明符的动态 import：依赖图在编译期就要定下来（打包 / 内联 / 锁定）。
import { resolvePackageImport, SourcePackageError, validateSourcePackage } from '@studio/common/components/canvas-kernel/frontend/template/source-package.mjs'
import { babelParse, compileScript, compileStyle, compileTemplate, parse, walk } from 'vue/compiler-sfc'
import { mountSourceComponent } from './component-runtime.mjs'
import { SOURCE_COMPILE_LIMITS } from './limits.mjs'

const fail = (code, file, message, node) => {
    throw new SourcePackageError(code, file, message, node?.loc?.start?.line, node?.loc?.start ? node.loc.start.column + 1 : undefined)
}

function compilerErrors(errors, file) {
    if (errors?.length) {
        const error = errors[0]
        throw new SourcePackageError('COMPILE', file, error.message ?? String(error), error.loc?.start?.line, error.loc?.start?.column)
    }
}

/**
 * 样式块的语法校验。
 *
 * 只做语法：`@import`、`url(https://…)`、转义选择器全部原样保留。运行时文档不设
 * sandbox、CSP 全放开，所以「样式里引用远程资源」是作者的正常写法，不是需要拦下的
 * 逃逸手段。早先这里把「未解析的 url()」当错误，实际后果是 `background-image:
 * url(https://cdn/…)` 这种最常见的一行样式存不进去。
 *
 * 仍然编译一次是为了拿到 `@import` / 花括号 / 声明值里的真语法错误（`p{` 这种）。
 */
function styleSource(content, file) {
    const parsed = compileStyle({ source: content, filename: file, id: 'source-style-validation' })
    compilerErrors(parsed.errors, file)
    return content
}

export function compileSfc(source, file, id, sources) {
    const { descriptor, errors } = parse(source, { filename: file })
    compilerErrors(errors, file)
    if (!descriptor.template && !descriptor.script) {
        fail('SFC', file, 'Vue 组件需要 template 或导出组件的 script')
    }
    if (descriptor.customBlocks.length) {
        fail('SFC', file, '暂不支持自定义 SFC 块')
    }
    const blocks = [descriptor.template, descriptor.script, descriptor.scriptSetup, ...descriptor.styles].filter(Boolean)
    if (blocks.some((block) => block.src)) {
        const resources = []
        const expanded = blocks.map((block) => {
            let content = block.content
            let lang = block.lang
            if (block.src) {
                const resolved = resolvePackageImport({ files: [...sources.keys()].map((path) => ({ path })), dependencies: [] }, file, block.src)
                if (resolved.kind !== 'file') fail('SFC', file, `SFC src 只能引用包内文件：${block.src}`)
                resources.push(resolved.id)
                content = block.type === 'script' ? `import component from ${JSON.stringify(block.src)}; export default component;` : sources.get(resolved.id)
                if (block.type === 'script') lang = undefined
            }
            const attributes = [lang ? `lang=${JSON.stringify(lang)}` : '', block === descriptor.scriptSetup ? 'setup' : '', block.scoped ? 'scoped' : '', block.module ? 'module' : ''].filter(Boolean).join(' ')
            return `<${block.type} ${attributes}>${content}</${block.type}>`
        }).join('\n')
        const compiled = compileSfc(expanded, file, id, sources)
        return { ...compiled, resources: [...resources, ...(compiled.resources ?? [])] }
    }
    for (const block of [descriptor.template, descriptor.script, descriptor.scriptSetup, ...descriptor.styles].filter(Boolean)) {
        if (block.module) {
            fail('SFC', file, '暂不支持 CSS Modules')
        }
        const allowed = block.type === 'script' ? ['js', 'javascript', 'ts', 'tsx', 'jsx'] : block.type === 'style' ? ['css'] : ['html']
        if (block.lang && !allowed.includes(block.lang)) {
            fail('SFC', file, `不支持 ${block.type} lang=${block.lang}`)
        }
    }
    const originalImports = [descriptor.script, descriptor.scriptSetup].filter(Boolean).flatMap((block) => importsOf(block.content, file, ['tsx', 'jsx'].includes(block.lang)))
    const scoped = descriptor.styles.some((style) => style.scoped)
    // 参数契约也是图元运行协议；保留 TS props 的 required 元数据，防止生产裁剪后提前挂载。
    const compiled = descriptor.script || descriptor.scriptSetup
        ? compileScript(descriptor, { fs: { fileExists: (path) => sources.has(path), readFile: (path) => sources.get(path) }, id, genDefaultAs: '__source_component', inlineTemplate: true, isProd: false })
        : { content: 'const __source_component = {};', bindings: {} }
    let code = compiled.content
    if (descriptor.template && !descriptor.scriptSetup) {
        const template = compileTemplate({ source: descriptor.template.content, filename: file, id, scoped, isProd: true, compilerOptions: { bindingMetadata: compiled.bindings } })
        compilerErrors(template.errors, file)
        code += `\n${template.code}\n__source_component.render = render;`
    }
    if (scoped) {
        code += `\n__source_component.__scopeId = ${JSON.stringify(id)};`
    }
    code += '\nexport default __source_component;'
    const css = descriptor.styles.map((style) => {
        const result = compileStyle({ source: styleSource(style.content, file), filename: file, id, scoped: !!style.scoped })
        compilerErrors(result.errors, file)
        return result.code
    }).join('\n')
    return { code, css, originalImports, jsx: [descriptor.script, descriptor.scriptSetup].some((block) => ['tsx', 'jsx'].includes(block?.lang)) }
}

export function importsOf(code, file, jsx = /\.(tsx|jsx)$/.test(file)) {
    let ast
    try {
        ast = babelParse(code, { sourceType: 'module', plugins: jsx ? ['typescript', 'jsx'] : ['typescript'] })
    } catch (error) {
        throw new SourcePackageError('SYNTAX', file, error.message, error.loc?.line, error.loc ? error.loc.column + 1 : undefined)
    }
    const imports = []
    const functions = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression', 'ObjectMethod', 'ClassMethod', 'ClassPrivateMethod'])
    let functionDepth = 0
    walk(ast, {
        enter(node) {
            if (functions.has(node.type)) {
                functionDepth += 1
            }
            if ((node.type === 'AwaitExpression' || (node.type === 'ForOfStatement' && node.await)) && !functionDepth) {
                fail('MODULE', file, '编译模型不支持顶层 await：模块会编译成同步工厂，请把 await 放进 setup / 生命周期里', node)
            }
            if (node.type === 'ImportExpression' || (node.type === 'CallExpression' && node.callee.type === 'Import')) {
                const target = node.type === 'ImportExpression' ? node.source : node.arguments[0]
                if (target?.type !== 'StringLiteral' || node.options || (node.arguments && node.arguments.length !== 1)) fail('IMPORT', file, '编译模型只能处理单一静态字符串的动态 import：依赖图要在编译期锁定，变量说明符无法打包', node)
                imports.push({ specifier: target.value, node })
            }
            if (node.type === 'TSImportEqualsDeclaration') {
                fail('IMPORT', file, '请使用静态 ES 模块导入', node)
            }
            // `require` 不是安全策略：编译后的模块是同步工厂，注入的 `require` 只接受
            // 编译期已解析过的说明符（`__links[id][specifier]`），变量说明符在这里没有查表项。
            // `eval` / `new Function` 不再拦：运行时文档本来就允许任意代码。
            if ((node.type === 'CallExpression' || node.type === 'NewExpression') && node.callee.type === 'Identifier' && node.callee.name === 'require') {
                fail('EXECUTION', file, '编译模型不提供 require：请改用 ES 模块 import（工厂按静态依赖图注入）', node)
            }
            if (['ImportDeclaration', 'ExportNamedDeclaration', 'ExportAllDeclaration'].includes(node.type) && node.source && node.importKind !== 'type' && node.exportKind !== 'type' && !(node.type === 'ImportDeclaration' && node.specifiers.length && node.specifiers.every((item) => item.importKind === 'type'))) {
                imports.push({ specifier: node.source.value, node })
            }
        },
        leave(node) {
            if (functions.has(node.type)) {
                functionDepth -= 1
            }
        }
    })
    return imports
}

function isImportMeta(node) {
    return node?.type === 'MetaProperty' && node.meta?.name === 'import' && node.property?.name === 'meta'
}

function isImportMetaHot(node) {
    if (!['MemberExpression', 'OptionalMemberExpression'].includes(node?.type) || node.computed) return false
    return node.property?.type === 'Identifier' && node.property.name === 'hot' && isImportMeta(node.object)
}

/**
 * 构建期 HMR 钩子对静态沙箱没有运行意义，且 classic script 不能解析 import.meta。
 * 只移除 `if (import.meta.hot) { ... }` 这种无 else 的完整条件；其余 import.meta
 * 继续明确拒绝，避免把 import.meta.url、import.meta.glob 等误生成为不可执行代码。
 */
export function stripBuildOnlyHmr(code, file, jsx = /\.(tsx|jsx)$/.test(file)) {
    let ast
    try {
        ast = babelParse(code, { sourceType: 'module', plugins: jsx ? ['typescript', 'jsx'] : ['typescript'] })
    } catch (error) {
        throw new SourcePackageError('SYNTAX', file, error.message, error.loc?.line, error.loc ? error.loc.column + 1 : undefined)
    }
    const removals = []
    let unsupported
    walk(ast, {
        enter(node) {
            if (node.type === 'IfStatement' && !node.alternate && isImportMetaHot(node.test)) {
                removals.push({ start: node.start, end: node.end })
                this.skip()
                return
            }
            if (isImportMeta(node) && !unsupported) unsupported = node
        }
    })
    if (unsupported) fail('MODULE', file, '编译模型不支持 import.meta：模块按 CommonJS 工厂产出，没有模块元信息（只有构建期 `if (import.meta.hot)` 无 else 守卫会被移除）', unsupported)
    let result = code
    for (const removal of removals.sort((left, right) => right.start - left.start)) {
        result = result.slice(0, removal.start) + result.slice(removal.end)
    }
    return result
}

export function sourcePackageNeedsJsx(input) {
    const source = validateSourcePackage(input)
    return source.files.some((file) => {
        if (/\.(tsx|jsx)$/.test(file.path)) return true
        if (!file.path.endsWith('.vue')) return false
        const { descriptor } = parse(file.content, { filename: file.path })
        return [descriptor.script, descriptor.scriptSetup].some((block) => ['tsx', 'jsx'].includes(block?.lang))
    })
}

export function transpileRuntimeSource(code, file, ts, jsx = false) {
    if (!ts) return code
    const result = ts.transpileModule(code, {
        fileName: file + (jsx ? '.tsx' : '.ts'),
        compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.Preserve },
        reportDiagnostics: true
    })
    const diagnostic = result.diagnostics?.find((item) => item.category === ts.DiagnosticCategory.Error)
    if (diagnostic) fail('TYPESCRIPT', file, ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'))
    return result.outputText
}

export function compileSourcePackage(input, options) {
    const sourcePackage = validateSourcePackage(input)
    const ts = options?.typescript
    if (!ts?.transpileModule || !options?.vueRuntime) {
        fail('COMPILER', sourcePackage.entry, '宿主必须提供 TypeScript transpileModule 与固定 Vue runtime 源码')
    }
    const entry = options.previewEntry ?? sourcePackage.entry
    if (!sourcePackage.files.some((file) => file.path === entry && file.path.endsWith('.vue'))) {
        fail('ENTRY', entry, '预览入口必须是包内 Vue SFC')
    }
    const sources = new Map(sourcePackage.files.map((file) => [file.path, file.content]))
    const npm = options.npmGraph
    for (const module of npm?.modules ?? []) sources.set(module.id, module.code)
    const modules = new Map()
    const active = new Set()
    const css = []
    const runtimes = new Set(['vue'])
    const resources = new Set()
    function visit(file) {
        if (active.has(file)) {
            return
        }
        if (modules.has(file)) {
            return
        }
        active.add(file)
        let code = sources.get(file)
        let style = ''
        let originalImports = []
        let jsx = /\.(tsx|jsx)$/.test(file)
        if (file.endsWith('.css')) {
            const npmModule = npm?.modules.find((item) => item.id === file)
            for (const [specifier, target] of Object.entries(npmModule?.links ?? {})) {
                if (specifier.startsWith('css:')) visit(target)
            }
            const compiledStyle = compileStyle({ source: styleSource(code, file), filename: file, id: 'source-package' })
            compilerErrors(compiledStyle.errors, file)
            style = compiledStyle.code
            code = ''
        } else if (file.endsWith('.vue')) {
            try {
                const compiled = compileSfc(code, file, `data-v-source-${sourcePackage.files.findIndex((item) => item.path === file)}`, sources)
                code = compiled.code
                style = compiled.css
                originalImports = compiled.originalImports
                jsx = compiled.jsx
                for (const resource of compiled.resources ?? []) resources.add(resource)
            } catch (error) {
                if (error instanceof SourcePackageError) {
                    throw error
                }
                throw new SourcePackageError('COMPILE', file, error.message)
            }
        }
        code = stripBuildOnlyHmr(code, file, jsx)
        if (!file.startsWith('npm:')) {
            for (const { specifier } of [...originalImports, ...importsOf(code, file, jsx)]) resolvePackageImport(sourcePackage, file, specifier)
        }
        code = transpileRuntimeSource(code, file, ts, jsx)
        if (jsx) {
            if (!options.jsxTransform) fail('JSX', file, '宿主必须注入官方 Vue JSX 编译器 jsxTransform')
            try { code = options.jsxTransform(code, file) } catch (cause) { fail('JSX', file, cause.message) }
        }
        const links = Object.create(null)
        for (const { specifier, node } of importsOf(code, file)) {
            const npmModule = npm?.modules.find((item) => item.id === file)
            let resolved = npmModule
                ? { kind: resolveSourceRuntime(specifier) ? 'runtime' : 'file', id: npmModule.links[specifier] }
                : resolvePackageImport(sourcePackage, file, specifier)
            if (resolved.kind === 'npm') {
                const id = npm?.entries[specifier]
                if (!id) fail('NPM', file, `依赖 ${specifier} 尚未解析，请使用异步 npm 编译器`, node)
                resolved = { kind: 'file', id }
            }
            if (!resolved.id) fail('NPM', file, `依赖未锁定：${specifier}`, node)
            links[specifier] = resolved.id
            if (resolved.kind === 'runtime') {
                runtimes.add(resolveSourceRuntime(resolved.id).dependency)
            } else {
                if (resolved.id.endsWith('.css') && (node.type !== 'ImportDeclaration' || node.specifiers.length)) {
                    fail('CSS', file, 'CSS 仅支持副作用导入', node)
                }
                visit(resolved.id)
            }
        }
        const result = ts.transpileModule(code, {
            // .mjs 会强制 TypeScript 保留 ESM；工厂统一通过虚拟 .ts 文件生成 CommonJS。
            fileName: file + '.ts',
            compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, esModuleInterop: true, alwaysStrict: true, sourceMap: false },
            reportDiagnostics: true
        })
        const error = result.diagnostics?.find((item) => item.category === ts.DiagnosticCategory.Error)
        if (error) {
            const pos = error.file?.getLineAndCharacterOfPosition(error.start ?? 0)
            throw new SourcePackageError('TYPESCRIPT', file, ts.flattenDiagnosticMessageText(error.messageText, '\n'), pos ? pos.line + 1 : undefined, pos ? pos.character + 1 : undefined)
        }
        const emitted = options.compactTransform ? options.compactTransform(result.outputText, file) : result.outputText
        modules.set(file, { code: emitted, links })
        css.push(style)
        active.delete(file)
    }
    visit(entry)
    const activeLock = (npm?.lock ?? []).filter((entry) => modules.has(entry.id)).map((entry) => options.compactTransform ? { ...entry, emission: 'babel-compact-commonjs' } : entry)
    const factories = [...modules].map(([file, module]) => `${JSON.stringify(file)}: function(module, exports, require) {\n${module.code}\n}`).join(',\n')
    const links = Object.fromEntries([...modules].map(([file, module]) => [file, module.links]))
    // 每个模块使用静态函数工厂；无 eval、Function、外链模块或动态脚本加载。
    const moduleCode = `const __npmLock = ${JSON.stringify(activeLock)};
const __factories = {${factories}};
const __links = ${JSON.stringify(links)};
const __cache = Object.create(null);
function __load(id) {
  if (id === 'vue') return Vue;
  if (Object.hasOwn(${JSON.stringify(SOURCE_RUNTIME_DEPENDENCIES)}, id)) {
    const runtime = window.__symbolEchartsModules?.[id];
    if (!runtime) throw new Error('宿主运行时不可用：' + id);
    return runtime;
  }
  if (__cache[id]) return __cache[id].exports;
  const module = { exports: {} };
  __cache[id] = module;
  const factory = __factories[id];
  factory(module, module.exports, specifier => __load(__links[id][specifier]));
  return module.exports;
}
const __component = __load(${JSON.stringify(entry)}).default;`
    const script = `${options.vueRuntime}\n;(() => {\n${moduleCode}
(${mountSourceComponent.toString()})(Vue, __component, scada, ${JSON.stringify(options.previewInputs ?? {})});
})();`
    const html = `<style>#symbol-vue-root{width:100%;height:100%}\n${css.join('\n').replace(/<\/style/gi, '<\\/style')}</style>\n<div id="symbol-vue-root"${runtimes.has('echarts') ? ' data-symbol-runtime="echarts"' : ''}></div>\n<script>${script.replace(/<\/script/gi, '<\\/script')}</script>`
    const htmlBytes = new TextEncoder().encode(html).length
    if (htmlBytes > SOURCE_COMPILE_LIMITS.htmlBytes) {
        fail('LIMIT', entry, `编译产物超过 3 MiB（实际 ${htmlBytes} 字节，上限 ${SOURCE_COMPILE_LIMITS.htmlBytes} 字节）；未生成可保存产物`)
    }
    return { html, entry, compacted: Boolean(options.compactTransform), files: [...new Set([...modules.keys(), ...resources])], dependencies: [...runtimes], npmLock: activeLock, npmFactories: Object.fromEntries([...modules].filter(([id]) => id.startsWith('npm:')).map(([id, module]) => [id, module.code])) }
}
