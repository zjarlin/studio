// 只发现宿主显式声明的运行时依赖；目录存在或传递依赖都不代表安装了页面能力。
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

export interface PagePackage {
  name: string
  entry: string
  views: string
}

export function discoverPagePackages(root: string): PagePackage[] {
  const manifestPath = path.resolve(root, 'package.json')
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
    dependencies?: Record<string, string>
  }
  const require = createRequire(manifestPath)
  return Object.keys(manifest.dependencies ?? {}).sort().flatMap((name) => {
    // 资源包可能没有 JS 主入口；通过包清单识别 pages，避免把它们误判为未安装。
    const packageFile = (require.resolve.paths(`${name}/package.json`) ?? [])
      .map((directory) => path.join(directory, name, 'package.json'))
      .find(existsSync)
    if (!packageFile) {
      throw new Error(`依赖未安装：${name}`)
    }
    const definition = JSON.parse(readFileSync(packageFile, 'utf8')) as {
      exports?: Record<string, string | { import?: string; default?: string }>
    }
    const exported = definition.exports?.['./pages']
    if (!exported) {
      return []
    }
    const target = typeof exported === 'string' ? exported : exported.import ?? exported.default
    if (!target?.startsWith('./')) {
      throw new Error(`页面包必须导出本地 pages 入口：${name}`)
    }
    const packageRoot = path.dirname(realpathSync(packageFile))
    const entry = realpathSync(path.resolve(packageRoot, target))
    if (path.relative(packageRoot, entry).startsWith('..')) {
      throw new Error(`页面入口超出包目录：${name}`)
    }
    return [{ name, entry, views: path.join(path.dirname(entry), 'src/views') }]
  })
}
