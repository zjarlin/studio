// 宿主仅依赖这一插件；页面包通过公开 pages 入口反向贡献页面和模板菜单声明。
// 扩展点：options.extensions 里的 CatalogExtension 会参与同一套构建生命周期。
import path from 'node:path'
import type { Plugin } from 'vite'
import { discoverPagePackages, viewsDirOf, type PagePackage } from './page-packages.ts'
import { collectCatalogSnapshot } from './menu-catalog.ts'
import { toMenuCatalog } from './catalog/lifecycle.ts'
import type { CatalogExtension } from './catalog/contracts.ts'
import { collectVueFiles, permissionMeta } from './vite.ts'

const publicId = 'virtual:page-catalog'
const resolvedId = '\0virtual:page-catalog'

export interface PageCatalogOptions {
  // 宿主页面目录，相对 Vite root；复用包的页面目录由包清单决定（`frontend/views`，历史布局是 `src/views`）。
  hostViews?: readonly string[]
  /**
   * 菜单目录的应用标识（`system_menu_metadata.id` 的前缀）。
   *
   * 调用方应从**构建期环境变量**传进来（宿主用 `APP_CATALOG_APPLICATION`），
   * 不要在页面包或插件里推断：标识一旦与后端 `MenuCatalog.application` 不一致，
   * 同步会把整套菜单当成「另一个应用声明的新菜单」重新种一遍，而两边都不报错。
   * 省略时回落到 `root/package.json` 的 `name`（历史行为，Studio 自身的夹具靠它）。
   */
  application?: string
  // 宿主显式替换同路径的包页面，其他重复组件仍视为装配错误。
  hostOverrides?: readonly string[]
  // 追加的资源贡献者（动作、接口、字典……）；菜单扩展已内置，不要重复添加。
  extensions?: readonly CatalogExtension[]
}

export function pageCatalog(options: PageCatalogOptions = {}): Plugin[] {
  const hostViews = options.hostViews ?? ['src/views']
  let root = process.cwd()
  let packages: PagePackage[] = []
  const directories: string[] = ['src']
  const markers = permissionMeta({ directories, output: 'node_modules/.cache/permission-meta/meta-tree.json', log: false })
  return [
    markers,
    {
      name: 'page-catalog',
      enforce: 'pre',
      configResolved(config) {
        root = config.root
        packages = discoverPagePackages(root)
        directories.splice(0, directories.length, 'src', ...packages.map((pkg) => path.relative(root, pkg.views)))
      },
      resolveId(id) {
        return id === publicId ? resolvedId : undefined
      },
      load(id) {
        if (id !== resolvedId) {
          return undefined
        }
        const snapshot = collectCatalogSnapshot(root, packages, hostViews, catalogOptions(options))
        const catalog = toMenuCatalog(snapshot)
        // 入口可有可无：写了 `pages.ts` 的包用它（可以收窄「哪些文件算页面」），
        // 没写的按目录约定装配 —— 少一份手抄、也少一种「装了但没注册」的坏法。
        //
        // 没写入口的包**在这里就展开成静态 import 表**，不用 `import.meta.glob`：
        // 虚拟模块里的 glob 只接受 `/` 开头且相对构建根求值，而包目录常在构建根之外
        // （本仓 `studio/` 是子模块），拼出来的路径会落到错误的位置。文件清单本来就
        // 在 Node 侧算过一遍（`collectVueFiles`），直接生成逐个 `import()` 最稳。
        const imports = packages.map((pkg, index) => pkg.entry === undefined
          ? ''
          : `import { pages as package${index} } from ${JSON.stringify(pkg.entry.replaceAll('\\', '/'))}`,
        ).filter((line) => line !== '').join('\n')
        // 前缀必须按包自己的页面目录算：`frontend/views` 的包写成 `src/views` 会让
        // `file.slice(file.lastIndexOf(prefix))` 找不到，组件键变成整条相对路径。
        // 第三项为 `null` 表示 entries 已经是 `component → loader`，不再切前缀。
        const registries = packages.map((pkg, index) => {
          if (pkg.entry !== undefined) {
            const prefix = `/${viewsDirOf(pkg.views)}/`
            return `[${JSON.stringify(pkg.name)}, package${index}, ${JSON.stringify(prefix)}]`
          }
          const entries = collectVueFiles(pkg.views, ['.']).map((relative) => {
            const component = relative.replace(/\.(vue|tsx)$/, '')
            const absolute = path.join(pkg.views, relative).replaceAll('\\', '/')
            return `${JSON.stringify(component)}: () => import(${JSON.stringify(absolute)})`
          })
          return `[${JSON.stringify(pkg.name)}, { ${entries.join(', ')} }, null]`
        }).join(',\n  ')
        return `${imports}
export const catalog = ${JSON.stringify(catalog)}
export const metadata = ${JSON.stringify(snapshot.metadata)}
const declared = new Set(catalog.menus.filter(menu => menu.type === 2).map(menu => menu.component))
const registries = [
  ${hostViews.map((views) => {
    const directory = '/' + path.relative(root, path.resolve(root, views)).replaceAll('\\', '/') + '/'
    return `['application', import.meta.glob(${JSON.stringify(directory + '**/*.{vue,tsx}')}), ${JSON.stringify(directory)}]`
  }).join(',\n  ')},
  ${registries}
]
export const pages = {}
const owners = new Map()
const hostOverrides = new Set(${JSON.stringify(options.hostOverrides ?? [])})
for (const [owner, entries, prefix] of registries) {
  for (const [file, loader] of Object.entries(entries)) {
    const component = prefix === null
      ? file
      : file.slice(file.lastIndexOf(prefix) + prefix.length).replace(/\\.(vue|tsx)$/, '')
    if (!declared.has(component)) continue
    if (pages[component]) {
      if (owner !== 'application' && owners.get(component) === 'application' && hostOverrides.has(component)) continue
      throw new Error('页面路径重复: ' + component + ' (' + owner + ')')
    }
    owners.set(component, owner)
    pages[component] = loader
  }
}
for (const component of declared) {
  if (!pages[component]) {
    throw new Error(
      "页面锚点不在所属包的 " + component.split('/')[0] + " 页面目录里: " + component +
      "（检查该包的 frontend/views 布局，或它显式 pages.ts 的 glob 是否收窄过头）",
    )
  }
}
`
      },
      generateBundle() {
        collectCatalogSnapshot(root, packages, hostViews, {
          ...catalogOptions(options),
          emit: (snapshot) => this.emitFile({
            type: 'asset',
            fileName: 'menu-catalog.json',
            source: JSON.stringify(toMenuCatalog(snapshot), null, 2) + '\n',
          }),
        })
      },
      configureServer(server) {
        // 页面目录里任何一个 `.vue` 变更都要立刻重建菜单：`v-meta` 就是唯一的菜单来源。
        server.watcher.add([
          path.join(root, 'package.json'),
          ...hostViews.map((views) => path.resolve(root, views)),
          ...packages.map((pkg) => pkg.views),
        ])
        server.watcher.on('all', (event, file) => {
          if (file === path.join(root, 'package.json')) {
            void server.restart()
          } else if (!['add', 'unlink', 'change'].includes(event)) {
            return
          } else if (file.endsWith('.vue')) {
            // 显式 `pages.ts` 的 `import.meta.glob` 结果也会随页面文件增删而变。
            // Vite 的 glob 插件通常能自己作废它，但包目录是后创建 / 被整体替换时，
            // 那份结果可能还停在空对象上 —— 虚拟模块重建后仍然 import 到空表，
            // 于是 `resource/index` 这类锚点会报「不在页面目录里」。这里把入口模块
            // 一并作废，下一次请求就会重新扫描目录。
            for (const pkg of packages) {
              if (pkg.entry === undefined) continue
              const entry = server.moduleGraph.getModuleById(pkg.entry)
              if (entry) server.moduleGraph.invalidateModule(entry)
            }
            const module = server.moduleGraph.getModuleById(resolvedId)
            if (module) {
              server.moduleGraph.invalidateModule(module)
              server.ws.send({ type: 'full-reload' })
            }
          }
        })
      },
    },
  ]
}

function catalogOptions(
  options: PageCatalogOptions
): { application?: string; extensions?: readonly CatalogExtension[] } {
  return {
    ...(options.application === undefined ? {} : { application: options.application }),
    ...(options.extensions === undefined ? {} : { extensions: options.extensions })
  }
}
