import { pathToFileURL } from 'node:url'
import type { Plugin } from 'vite'
import { installedDependencyPackages, localPackageEntry } from './dependency-packages.ts'

/** 发现声明了 ./vite-plugin 的直接依赖，让 Vite 按正常生命周期装载插件。 */
export async function vitePlugins(root: string): Promise<Plugin[]> {
  const plugins: Plugin[] = []
  for (const pkg of installedDependencyPackages(root)) {
    const entry = pkg.exports?.['./vite-plugin']
    if (!entry) {
      continue
    }
    const target = typeof entry === 'string' ? entry : entry.import ?? entry.default
    if (!target) {
      throw new Error(`Vite 插件缺少入口：${pkg.name}`)
    }
    const file = localPackageEntry(pkg.file, target, `Vite 插件（${pkg.name}）`)
    const { default: factory } = await import(pathToFileURL(file).href)
    if (typeof factory !== 'function') {
      throw new Error(`Vite 插件默认导出必须是工厂函数：${pkg.name}`)
    }
    const plugin = await factory()
    if (typeof plugin?.name !== 'string' || !plugin.name.trim()) {
      throw new Error(`Vite 插件工厂必须返回有名称的插件：${pkg.name}`)
    }
    plugins.push(plugin)
  }
  return plugins
}
