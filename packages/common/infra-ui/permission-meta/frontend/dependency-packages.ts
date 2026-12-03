import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

interface PackageManifest {
  dependencies?: Record<string, string>
  exports?: Record<string, string | { import?: string; default?: string }>
}

/** 从宿主的直接依赖读取包清单，兼容没有 JS 主入口的包。 */
export function installedDependencyPackages(root: string) {
  const manifestPath = path.resolve(root, 'package.json')
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as PackageManifest
  const require = createRequire(manifestPath)
  return Object.keys(manifest.dependencies ?? {}).sort().map((name) => {
    const file = (require.resolve.paths(`${name}/package.json`) ?? [])
      .map((directory) => path.join(directory, name, 'package.json'))
      .find(existsSync)
    if (!file) {
      throw new Error(`依赖未安装：${name}`)
    }
    const definition = JSON.parse(readFileSync(file, 'utf8')) as PackageManifest
    return { name, file, exports: definition.exports }
  })
}

/** 将显式导出的入口解析为包内的真实路径。 */
export function localPackageEntry(file: string, target: string, label: string): string {
  if (!target.startsWith('./')) {
    throw new Error(`${label}必须导出本地入口`)
  }
  const packageRoot = path.dirname(realpathSync(file))
  const entry = realpathSync(path.resolve(packageRoot, target))
  const relative = path.relative(packageRoot, entry)
  if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error(`${label}入口超出包目录`)
  }
  return entry
}
