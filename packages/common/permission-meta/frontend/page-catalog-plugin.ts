// 宿主仅依赖这一插件；页面包通过公开 pages 入口反向贡献页面和模板菜单声明。
// 扩展点：options.extensions 里的 CatalogExtension 会参与同一套构建生命周期。
import path from 'node:path'
import type { Plugin } from 'vite'
import { discoverPagePackages, viewsDirOf, type PagePackage } from './page-packages.ts'
import { collectCatalogSnapshot } from './menu-catalog.ts'
import { toMenuCatalog } from './catalog/lifecycle.ts'
import type { CatalogExtension } from './catalog/contracts.ts'
import { settingsFiles } from './catalog/page-settings.ts'
import { permissionMeta } from './vite.ts'

const publicId = 'virtual:page-catalog'
const resolvedId = '\0virtual:page-catalog'

export interface PageCatalogOptions {
  // 宿主页面目录，相对 Vite root；复用包的页面目录由包清单决定（`frontend/views`，历史布局是 `src/views`）。
  hostViews?: readonly string[]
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
        const imports = packages.map((pkg, index) =>
          `import { pages as package${index} } from ${JSON.stringify(pkg.entry.replaceAll('\\', '/'))}`,
        ).join('\n')
        // 前缀必须按包自己的页面目录算：`frontend/views` 的包写成 `src/views` 会让
        // `file.slice(file.lastIndexOf(prefix))` 找不到，组件键变成整条相对路径。
        const registries = packages.map((pkg, index) =>
          `[${JSON.stringify(pkg.name)}, package${index}, ${JSON.stringify(`/${viewsDirOf(pkg.views)}/`)}]`,
        ).join(',\n  ')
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
    const component = file.slice(file.lastIndexOf(prefix) + prefix.length).replace(/\\.(vue|tsx)$/, '')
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
  if (!pages[component]) throw new Error("页面锚点没有通过 /pages 导出: " + component)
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
        // `pages.config.json` 与 `.vue` 同级：目录表改一个 URL、页面改 hidden，
        // 都要像改页面一样立刻重建菜单 —— 否则 dev 里改了配置得手动重启才生效。
        server.watcher.add([
          path.join(root, 'package.json'),
          ...settingsFiles(root, packages),
          ...hostViews.map((views) => path.resolve(root, views)),
          ...packages.map((pkg) => pkg.views),
        ])
        server.watcher.on('all', (event, file) => {
          if (file === path.join(root, 'package.json')) {
            void server.restart()
          } else if (!['add', 'unlink', 'change'].includes(event)) {
            return
          } else if (file.endsWith('.vue') || path.basename(file) === 'pages.config.json') {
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

function catalogOptions(options: PageCatalogOptions): { extensions?: readonly CatalogExtension[] } {
  return options.extensions === undefined ? {} : { extensions: options.extensions }
}
