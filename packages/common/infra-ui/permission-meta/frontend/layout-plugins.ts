import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import type { Plugin } from 'vite'

const publicId = 'virtual:layout-plugins'
const resolvedId = '\0virtual:layout-plugins'

interface LayoutPluginPackage {
    name: string
    entry: string
}

/** 只发现宿主 package.json 直接声明、且导出 ./layout-plugin 的功能包。 */
export function discoverLayoutPluginPackages(root: string): LayoutPluginPackage[] {
    const manifestPath = path.resolve(root, 'package.json')
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
        dependencies?: Record<string, string>
    }
    const require = createRequire(manifestPath)
    return Object.keys(manifest.dependencies ?? {}).sort().flatMap((name) => {
        const packageFile = (require.resolve.paths(`${name}/package.json`) ?? [])
            .map((directory) => path.join(directory, name, 'package.json'))
            .find(existsSync)
        if (!packageFile) {
            throw new Error(`依赖未安装：${name}`)
        }
        const definition = JSON.parse(readFileSync(packageFile, 'utf8')) as {
            exports?: Record<string, string | { import?: string; default?: string }>
        }
        const exported = definition.exports?.['./layout-plugin']
        if (!exported) return []
        const target = typeof exported === 'string' ? exported : exported.import ?? exported.default
        if (!target?.startsWith('./')) {
            throw new Error(`布局插件必须导出本地入口：${name}`)
        }
        const packageRoot = path.dirname(realpathSync(packageFile))
        const entry = realpathSync(path.resolve(packageRoot, target))
        if (path.relative(packageRoot, entry).startsWith('..')) {
            throw new Error(`布局插件入口超出包目录：${name}`)
        }
        return [{ name, entry }]
    })
}

/** 生成宿主的布局插件虚拟模块；宿主不需要知道任何具体功能包名。 */
export function layoutPlugins(): Plugin {
    let root = process.cwd()
    let packages: LayoutPluginPackage[] = []
    return {
        name: 'layout-plugins',
        enforce: 'pre',
        configResolved(config) {
            root = config.root
            packages = discoverLayoutPluginPackages(root)
        },
        resolveId(id) {
            return id === publicId ? resolvedId : undefined
        },
        load(id) {
            if (id !== resolvedId) return undefined
            const imports = packages
                .map((pkg, index) => `import plugin${index} from ${JSON.stringify(pkg.entry.replaceAll('\\', '/'))}`)
                .join('\n')
            const values = packages.map((_, index) => `plugin${index}`).join(', ')
            return `${imports}\nexport const layoutPlugins = [${values}]\n`
        },
        configureServer(server) {
            server.watcher.add(path.join(root, 'package.json'))
            for (const pkg of packages) server.watcher.add(pkg.entry)
            server.watcher.on('change', (file) => {
                if (file === path.join(root, 'package.json')) void server.restart()
            })
        },
    }
}
