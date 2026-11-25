import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import type { Plugin } from 'vite'

const publicId = 'virtual:cordis-plugins'
const resolvedId = '\0virtual:cordis-plugins'

interface CordisPluginPackage {
  name: string
  entry?: string
  diEntry?: string
}

/** 发现宿主直接声明的 Cordis 插件和 DI 入口；不扫描源码目录。 */
export function discoverCordisPluginPackages(root: string): CordisPluginPackage[] {
  const manifestPath = path.resolve(root, 'package.json')
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
    dependencies?: Record<string, string>
  }
  const require = createRequire(manifestPath)
  return Object.keys(manifest.dependencies ?? {}).sort().flatMap((name) => {
    const packageFile = (require.resolve.paths(`${name}/package.json`) ?? [])
      .map((directory) => path.join(directory, name, 'package.json'))
      .find(existsSync)
    if (!packageFile) throw new Error(`依赖未安装：${name}`)
    const definition = JSON.parse(readFileSync(packageFile, 'utf8')) as {
      exports?: Record<string, string | { import?: string; default?: string }>
    }
    const exported = definition.exports?.['./cordis-plugin']
    const diExported = definition.exports?.['./di']
    if (!exported && !diExported) return []
    const target = exported && (typeof exported === 'string' ? exported : exported.import ?? exported.default)
    const diTarget = diExported && (typeof diExported === 'string' ? diExported : diExported.import ?? diExported.default)
    if (target && !target.startsWith('./')) throw new Error(`Cordis 插件必须导出本地入口：${name}`)
    if (diTarget && !diTarget.startsWith('./')) throw new Error(`DI 入口必须导出本地入口：${name}`)
    const packageRoot = path.dirname(realpathSync(packageFile))
    const entry = target ? realpathSync(path.resolve(packageRoot, target)) : undefined
    const diEntry = diTarget ? realpathSync(path.resolve(packageRoot, diTarget)) : undefined
    if (entry && path.relative(packageRoot, entry).startsWith('..')) {
      throw new Error(`Cordis 插件入口超出包目录：${name}`)
    }
    if (diEntry && path.relative(packageRoot, diEntry).startsWith('..')) {
      throw new Error(`DI 入口超出包目录：${name}`)
    }
    const result: CordisPluginPackage = { name }
    if (entry) result.entry = entry
    if (diEntry) result.diEntry = diEntry
    return [result]
  })
}

/** 生成宿主的 Cordis 插件和 DI 组合入口；宿主不需要知道任何具体功能包名。 */
export function cordisPlugins(): Plugin {
  let root = process.cwd()
  let packages: CordisPluginPackage[] = []
  return {
    name: 'cordis-plugins',
    enforce: 'pre',
    configResolved(config) {
      root = config.root
      packages = discoverCordisPluginPackages(root)
    },
    resolveId(id) {
      return id === publicId ? resolvedId : undefined
    },
    load(id) {
      if (id !== resolvedId) return undefined
      const diImports = packages
        .filter((pkg) => pkg.diEntry)
        .map((pkg) => `import ${JSON.stringify(pkg.diEntry!.replaceAll('\\', '/'))}`)
        .join('\n')
      const pluginPackages = packages.filter((pkg) => pkg.entry)
      const imports = pluginPackages
        .map((pkg, index) => `import plugin${index} from ${JSON.stringify(pkg.entry!.replaceAll('\\', '/'))}`)
        .join('\n')
      const values = pluginPackages.map((_, index) => `plugin${index}`).join(', ')
      return `${diImports}\n${imports}\nexport const cordisPlugins = [${values}]\n`
    },
    configureServer(server) {
      server.watcher.add(path.join(root, 'package.json'))
      for (const pkg of packages) {
        if (pkg.entry) server.watcher.add(pkg.entry)
        if (pkg.diEntry) server.watcher.add(pkg.diEntry)
      }
      server.watcher.on('change', (file) => {
        if (file === path.join(root, 'package.json')) void server.restart()
      })
    },
  }
}
