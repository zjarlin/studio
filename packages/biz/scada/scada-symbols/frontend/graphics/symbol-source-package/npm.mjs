import { resolvePackageImport, SourcePackageError, validateSourcePackage } from '@studio/common/components/canvas-kernel/frontend/template/source-package.mjs'
import { resolveSourceRuntime } from '@studio/common/components/canvas-kernel/frontend/template/source-runtime.mjs'
import { compileStyle, parse } from 'vue/compiler-sfc'
import { compileSfc, compileSourcePackage, importsOf, transpileRuntimeSource } from './compiler.mjs'
import { SOURCE_COMPILE_LIMITS } from './limits.mjs'
import { normalizeNpmGlobals, sha256 } from './npm-integrity.mjs'

const MAX_BYTES = SOURCE_COMPILE_LIMITS.npmBytes
const MAX_MODULES = 128
const EXTERNALS = 'vue,echarts,@vue/runtime-core,@vue/runtime-dom,@vue/reactivity,@vue/compiler-core,@vue/compiler-dom,@vue/compiler-sfc,@vue/server-renderer'
const fail = (file, message) => { throw new SourcePackageError('NPM', file, message) }

// CDN 仅在编译阶段访问；宿主可注入同协议的解析器接企业缓存/离线制品库。
export function createNpmResolver({ fetch: fetcher = globalThis.fetch, origin = 'https://esm.sh' } = {}) {
    const cache = new Map()
    return async (url) => {
        if (new URL(url).origin !== origin) fail(url, '依赖解析地址不属于配置的 npm 源')
        if (cache.has(url)) return cache.get(url)
        let response
        try {
            response = await fetcher(url, { signal: AbortSignal.timeout(30000), credentials: 'omit' })
        } catch (cause) {
            fail(url, `npm 下载失败：${cause.message}`)
        }
        if (!response.ok) fail(url, `npm 下载失败：HTTP ${response.status}`)
        if (response.url && new URL(response.url).origin !== origin) fail(url, 'npm 源重定向到未授权域名')
        if (Number(response.headers.get('content-length')) > MAX_BYTES) fail(url, `npm 模块超过 ${MAX_BYTES / 1048576} MiB`)
        const reader = response.body.getReader()
        const chunks = []
        let size = 0
        try {
            while (true) {
                const { done, value } = await reader.read()
                if (done) break
                size += value.byteLength
                if (size > MAX_BYTES) {
                    await reader.cancel()
                    fail(url, `npm 模块超过 ${MAX_BYTES / 1048576} MiB`)
                }
                chunks.push(value)
            }
        } catch (cause) {
            fail(url, `npm 下载未完成：${cause.message}`)
        }
        const bytes = new Uint8Array(size)
        let offset = 0
        for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length }
        const result = { code: new TextDecoder().decode(bytes), url: response.url || url }
        cache.set(url, result)
        if (cache.size > MAX_MODULES) cache.delete(cache.keys().next().value)
        return result
    }
}

// esm.sh 对 package peer 默认返回未打包根入口；保留全部导出与副作用，要求其闭合成 bundle。
// 不改写真正的子路径/chunk，也不裁剪namespace或推断未使用组件。
function bundledPeerUrl(specifier, importer, declarations) {
    let url = new URL(specifier, importer)
    // deps约束会让CDN直接引用已定位的根ESM；仅规范化已声明的同版本包根，不能改真实子路径。
    const entry = /^\/((?:@[^/]+\/)?[^/@]+)@([^/]+)\/(?:X-[^/]+\/)?(es\d+)\/([^/]+)\.mjs$/.exec(url.pathname)
    if (entry && !new URL(importer).pathname.startsWith(`/${entry[1]}@`) && declarations?.[entry[1]] === entry[2] && entry[4] === entry[1].split('/').at(-1)) {
        url = new URL(`/${entry[1]}@${entry[2]}?bundle&external=${EXTERNALS}&target=${entry[3]}`, importer)
    }
    if (specifier.startsWith('/') && /^\/(?:@[^/]+\/)?[^/]+$/.test(url.pathname) && !/\.(?:mjs|cjs|js|css|json|map)$/.test(url.pathname) && !url.searchParams.has('bundle')) {
        url.searchParams.set('bundle', '')
        const external = new Set([...EXTERNALS.split(','), ...(url.searchParams.get('external') ?? '').split(',').filter(Boolean)])
        url.searchParams.set('external', [...external].join(','))
    }
    return url.href
}

const defaultResolver = createNpmResolver()

export async function resolveNpmDependencies(input, { npmResolver = defaultResolver, npmOrigin = 'https://esm.sh', typescript, previewEntry } = {}) {
    const source = validateSourcePackage(input)
    const overrides = Object.entries(source.npmDependencies ?? {}).filter(([name]) => !EXTERNALS.split(',').includes(name)).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0).map(([name, version]) => `${name}@${version}`).join(',')
    // 只给CDN构建入口加显式版本约束；具体已解析chunk保留原URL与构建身份。
    const dependencyUrl = (value) => {
        const url = new URL(value)
        if (overrides && url.searchParams.has('bundle')) url.searchParams.set('deps', overrides)
        return url.searchParams.has('deps') ? url.href : value
    }
    const entries = Object.create(null)
    const modules = []
    const lock = []
    const visited = new Map()
    let total = 0
    async function visit(url, importer) {
        url = dependencyUrl(url)
        if (visited.has(url)) return visited.get(url)
        if (visited.size >= MAX_MODULES) fail(importer, `npm 模块图超过 ${MAX_MODULES} 项`)
        if (/\/@vue\/(?:runtime-core|runtime-dom|reactivity|compiler-core|compiler-dom|compiler-sfc|server-renderer)(?:@|\/|\?|$)/.test(url)) fail(importer, `依赖尝试引入第二份 Vue 运行时/编译器：${url}`)
        if (new URL(url).origin !== npmOrigin || /\/node\/|\/error\.js(?:\?|$)/.test(url)) {
            fail(importer, `不支持 Node-only 或跨源依赖：${url}`)
        }
        const id = `npm:${visited.size}${new URL(url).pathname.endsWith('.css') ? '.css' : '.mjs'}`
        visited.set(url, id)
        let resolved
        try { resolved = await npmResolver(url) } catch (cause) { fail(importer, `${url}：${cause.message}`) }
        if (!resolved || typeof resolved.code !== 'string') fail(importer, `解析器没有返回模块文本：${url}`)
        const normalized = id.endsWith('.css') ? { code: resolved.code, transforms: [] } : normalizeNpmGlobals(resolved.code)
        const code = normalized.code
        const bytes = new TextEncoder().encode(resolved.code)
        total += bytes.length
        if (total > MAX_BYTES) fail(importer, `npm 依赖图总量超过 ${MAX_BYTES / 1048576} MiB`)
        if (/\bimport\.meta\b|\bprocess\.(?:env|versions|cwd)|\b__dirname\b|\b__filename\b/.test(code)) {
            fail(importer, `依赖包含 Node 环境或外部资源定位，不能离线内联：${url}`)
        }
        const links = Object.create(null)
        modules.push({ id, code, links })
        lock.push({ id, requestedUrl: url, url: resolved.url || url, sha256: await sha256(code), originalSha256: await sha256(resolved.code), bytes: bytes.length, transforms: normalized.transforms })
        if (id.endsWith('.css')) {
            const parsed = compileStyle({ source: code, filename: url, id: 'npm-css' })
            if (parsed.errors.length) fail(url, String(parsed.errors[0]))
            const imports = []
            parsed.rawResult.root.walkAtRules(/^import$/i, (rule) => {
                const target = rule.params.match(/^(?:["']([^"'\\]+)["']|url\(\s*["']?([^\s)"'\\]+)["']?\s*\))$/i)
                const path = target?.[1] ?? target?.[2]
                if (!path || !/^(?:\.\.?\/|\/(?!\/))/.test(path)) fail(url, `CSS @import 只支持无条件的包内相对路径：${rule.params}`)
                imports.push(path)
                rule.remove()
            })
            for (const [index, path] of imports.entries()) links[`css:${index}`] = await visit(new URL(path, url).href, url)
            const flattened = parsed.rawResult.root.toString()
            modules.find((module) => module.id === id).code = flattened
            const entry = lock.find((item) => item.id === id)
            entry.sha256 = await sha256(flattened)
            return id
        }
        for (const { specifier } of importsOf(code, url)) {
            const runtime = resolveSourceRuntime(specifier)
            if (runtime) {
                if (!source.dependencies.includes(runtime.dependency)) fail(importer, `传递依赖 ${specifier} 必须在宿主依赖中显式声明`)
                links[specifier] = runtime.id
                continue
            }
            if (specifier.startsWith('@vue/') && specifier !== '@vue/shared') fail(importer, `依赖尝试引入第二份 Vue 运行时/编译器：${specifier}`)
            if (!/^(?:\.\.?\/|\/)/.test(specifier) || specifier.startsWith('//')) {
                fail(importer, `CDN 未闭合依赖 ${specifier}，Node-only 包不受支持（${url}）`)
            }
            links[specifier] = await visit(bundledPeerUrl(specifier, url, source.npmDependencies), url)
        }
        return id
    }
    const requests = new Map()
    const localVisited = new Set()
    function visitLocal(path) {
        if (localVisited.has(path)) return
        localVisited.add(path)
        const file = source.files.find((item) => item.path === path)
        if (!file) fail(path, '编译入口不在源码包内')
        if (file.path.endsWith('.css') || file.path.endsWith('.html') || /\.d\.(?:ts|mts)$/.test(file.path)) return
        const descriptor = file.path.endsWith('.vue') ? parse(file.content, { filename: file.path }).descriptor : undefined
        const jsx = descriptor ? [descriptor.script, descriptor.scriptSetup].some((block) => ['tsx', 'jsx'].includes(block?.lang)) : /\.(tsx|jsx)$/.test(file.path)
        const compiled = descriptor && typescript ? compileSfc(file.content, file.path, 'data-v-dependency', new Map(source.files.map((item) => [item.path, item.content]))).code : undefined
        const scripts = compiled !== undefined ? [compiled] : descriptor ? [descriptor.script, descriptor.scriptSetup].filter(Boolean).map((block) => block.content) : [file.content]
        for (const original of scripts) {
            const script = transpileRuntimeSource(original, file.path, typescript, jsx)
            for (const { specifier, node } of importsOf(script, file.path, jsx)) {
                const resolved = resolvePackageImport(source, file.path, specifier)
                if (resolved.kind === 'file') visitLocal(resolved.id)
                if (resolved.kind !== 'npm') continue
                const names = node.type === 'ExportAllDeclaration' || !node.specifiers?.length || node.specifiers.some((item) => ['ImportNamespaceSpecifier', 'ExportNamespaceSpecifier'].includes(item.type))
                    ? null
                    : node.specifiers.filter((item) => item.importKind !== 'type' && item.exportKind !== 'type').map((item) => item.type === 'ImportDefaultSpecifier' ? 'default' : (item.imported ?? item.local).name ?? (item.imported ?? item.local).value)
                const previous = requests.get(specifier)
                requests.set(specifier, { importer: file.path, names: names === null || previous?.names === null ? null : new Set([...(previous?.names ?? []), ...names]) })
            }
        }
    }
    visitLocal(previewEntry ?? source.entry)
    for (const [specifier, request] of requests) {
        const segments = specifier.split('/')
        const name = segments.splice(0, specifier.startsWith('@') ? 2 : 1).join('/')
        const path = segments.length ? `/${segments.join('/')}` : ''
        if (name === 'lodash-es' && !path && request.names && !request.names.has('default')) {
            // lodash-es 根入口带 template 动态编译器；具名导出与同名独立模块一一对应。
            const id = `npm:lodash-barrel-${modules.length}.mjs`
            const links = Object.create(null)
            const lines = []
            for (const exported of [...request.names].sort()) {
                if (!/^[A-Za-z_$][\w$]*$/.test(exported)) fail(request.importer, `不支持 lodash-es 导出名 ${exported}`)
                const url = `${npmOrigin}/${name}@${source.npmDependencies[name]}/${exported}.js?bundle&external=${EXTERNALS}&target=es2020&exports=default`
                links[exported] = await visit(url, request.importer)
                lines.push(`export { default as ${exported} } from ${JSON.stringify(exported)};`)
            }
            const code = lines.join('\n')
            modules.push({ id, code, links })
            const hash = await sha256(code)
            lock.push({ id, url: `generated:lodash-es@${source.npmDependencies[name]}/named-exports`, sha256: hash, originalSha256: hash, bytes: new TextEncoder().encode(code).length, transforms: [] })
            entries[specifier] = id
            continue
        }
        // 让 CDN 先按真实静态导出摇树，避免把未引用的模板编译器或整套 UI 装进图元。
        const exports = request.names ? `&exports=${[...request.names].sort().map(encodeURIComponent).join(',')}` : ''
        const url = `${npmOrigin}/${name}@${source.npmDependencies[name]}${path}?bundle&external=${EXTERNALS}&target=es2020${exports}`
        entries[specifier] = await visit(url, request.importer)
    }
    return { entries, modules, lock }
}

export async function compileSourcePackageWithNpm(input, options) {
    const npmGraph = await resolveNpmDependencies(input, options)
    async function emit(compactTransform) {
        const result = compileSourcePackage(input, { ...options, npmGraph, compactTransform })
        const style = result.html.match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? ''
        const npmLock = await Promise.all(result.npmLock.map(async (entry) => ({
            ...entry,
            embeddedSha256: await sha256(`\n${result.npmFactories[entry.id]}\n`.replace(/<\/script/gi, '<\\/script')),
            ...(entry.id.endsWith('.css') ? { embeddedStyleSha256: await sha256(style) } : {})
        })))
        const marker = `const __npmLock = ${JSON.stringify(result.npmLock)};`
        const html = result.html.replace(marker, `const __npmLock = ${JSON.stringify(npmLock)};`)
        const htmlBytes = new TextEncoder().encode(html).length
        if (htmlBytes > SOURCE_COMPILE_LIMITS.htmlBytes) throw new SourcePackageError('LIMIT', result.entry, `含 npm 锁的编译产物超过 ${SOURCE_COMPILE_LIMITS.htmlBytes / 1048576} MiB（实际 ${htmlBytes} 字节，上限 ${SOURCE_COMPILE_LIMITS.htmlBytes} 字节）`)
        return { ...result, html, npmLock }
    }
    try {
        return await emit(options.compactTransform)
    } catch (error) {
        if (options.compactTransform || error?.diagnostic?.code !== 'LIMIT' || !/^(?:含 npm 锁的 )?编译产物超过/.test(error.diagnostic.message)) throw error
        // 普通 Vue 不加载 Babel；仅完整产物实测超限才重发紧凑工厂，图/源码/预算都不变。
        const { compactModule } = await import('./compact.mjs')
        return emit(compactModule)
    }
}
