// 运行期插件（.stdplug）的页面声明 → 与 v-meta 采集结果同形的菜单声明。
//
// 二进制插件的页面不经过宿主的 pageCatalog()：它们在运行期由插件的 registerPage 注册，
// 宿主拿不到 .vue 源码，也就不能在构建期扫描 v-meta。这里把 registerPage 上的 menu
// 声明翻译成同一份 MenuDeclaration / MenuCatalog，宿主就能把它和构建期目录一起同步给
// 后端（/system/menu/metadata/sync），沿用同一套菜单树、排序与角色授权。
//
// 约定与 menu-extension.ts 保持一致：
// - 页面的 metaId = `${pluginId}:${pageId}`（对应构建期的 `${packageName}:${component}`）；
// - 目录的 metaId = `directory:${fullPath}`，和 v-meta 推导出的目录逐字相同，
//   所以插件可以把页面挂到已有目录（例如「系统管理」）上，而不是另起一棵树；
// - 嵌套节点的 path 是相对父目录的段，根级节点才是绝对路径。
import type { MenuCatalog, MenuDeclaration } from './catalog/contracts.ts'

/** 与 `@zjarlin/plugin-sdk/frontend` 的 `PageMenu` 同形（两个包互不依赖，靠结构兼容）。 */
export interface PluginPageMenu {
  /** 父级中文名；传数组表示多级目录，例如 ['系统管理', '消息中心']。 */
  parentName?: string | readonly string[]
  /** 父级菜单路径（如 /system）；和 parentName 并存时按路径定位，目录不存在会补声明。 */
  parent?: string
  /** 页面地址；缺省为父目录路径 + 页面 id（根级为 /<id>）。 */
  path?: string
  /** 同一父级下的排序，缺省 0。 */
  order?: number
  /** true = 不进侧栏（详情页仍可直达）；缺省 false。 */
  hidden?: boolean
  /** 页面权限码；缺省空串 = 登录即可见。 */
  permission?: string
}

/** 页面里的受控按钮 / 操作项；与 SDK 的 `PageAction` 同形。 */
export interface PluginPageAction {
  /** 页内稳定标识；参与按钮 metaId，改文案不改它。 */
  id: string
  name: string
  /** 权限码；多个用换行分隔（与 v-meta 一致）。 */
  permission?: string
  icon?: string
  order?: number
  hidden?: boolean
}

/** registerPage 注册的页面（只取与菜单相关的字段）。 */
export interface PluginPageContribution {
  id: string
  title: string
  icon?: string
  menu?: PluginPageMenu
  actions?: readonly PluginPageAction[]
}

/** 一个插件（通常来自清单 id）声明的全部页面。 */
export interface PluginMenuSource {
  /** 清单 id，如 `std-plugin-iot`；也是菜单的 packageName 与 metaId 前缀。 */
  pluginId: string
  pages: readonly PluginPageContribution[]
}

export interface PluginMenuOptions {
  /** 构建期目录；提供时优先把插件页面挂到同名/同路径的已有目录上。 */
  catalog?: Pick<MenuCatalog, 'menus'>
  /** 没有父级也没有显式 path 时的前缀；默认 `/`，即 `/<id>`。 */
  pathPrefix?: string
}

/** 可重复调用的合并状态；同一次收集里目录与路径都只能有一个主人。 */
interface CatalogState {
  byId: Map<string, MenuDeclaration>
  added: MenuDeclaration[]
  dirsByParentAndName: Map<string, MenuDeclaration>
  dirsByPath: Map<string, MenuDeclaration>
  fullPaths: Map<string, string>
  pathOwners: Map<string, MenuDeclaration>
}

/**
 * 把运行期插件的页面声明收集成菜单声明。
 *
 * 返回的只是**新增**的目录与页面（与构建期目录里 metaId、内容都相同的声明会跳过），
 * 可以直接和 `menu-catalog.json` 合并，再交给 `createCatalogSync()`。
 */
export function collectPluginMenus(
  plugins: readonly PluginMenuSource[],
  options: PluginMenuOptions = {},
): MenuDeclaration[] {
  const state: CatalogState = {
    byId: new Map(),
    added: [],
    dirsByParentAndName: new Map(),
    dirsByPath: new Map(),
    fullPaths: new Map(),
    pathOwners: new Map(),
  }
  const baseMenus = options.catalog?.menus ?? []
  for (const menu of baseMenus) state.byId.set(menu.metaId, menu)
  for (const menu of baseMenus) if (menu.type === 1) indexDirectory(state, menu)
  // 构建期目录里的路径只建立索引，不在这里替它报错（目录自身另有门禁）。
  for (const menu of baseMenus) {
    if (menu.type === 3) continue
    const fullPath = fullPathOf(state, menu)
    if (fullPath !== '' && !state.pathOwners.has(fullPath)) state.pathOwners.set(fullPath, menu)
  }

  for (const plugin of plugins) {
    const pluginId = requireText(plugin.pluginId, 'pluginId')
    const pageIds = new Set<string>()
    for (const page of plugin.pages) {
      const pageId = requireText(page.id, `${pluginId} 页面 id`)
      if (pageIds.has(pageId)) throw new Error(`插件 ${pluginId} 重复注册页面：${pageId}`)
      pageIds.add(pageId)
      addPluginPage(state, pluginId, page, options.pathPrefix ?? '/')
    }
  }
  return state.added
}

/** 把插件菜单合并进构建期目录；同 metaId 同内容的声明幂等，不同内容直接失败。 */
export function mergePluginMenuCatalog(
  catalog: MenuCatalog,
  plugins: readonly PluginMenuSource[],
  options: Omit<PluginMenuOptions, 'catalog'> = {},
): MenuCatalog {
  const pluginMenus = collectPluginMenus(plugins, { ...options, catalog })
  return {
    ...catalog,
    packages: unique([...catalog.packages, ...plugins.map((plugin) => plugin.pluginId)]),
    menus: [...catalog.menus, ...pluginMenus],
  }
}

function addPluginPage(
  state: CatalogState,
  pluginId: string,
  page: PluginPageContribution,
  pathPrefix: string,
): void {
  const pageId = requireText(page.id, `${pluginId} 页面 id`)
  const label = `${pluginId}:${pageId}`
  const menu = page.menu ?? {}
  const chain = normalizeChain(menu.parentName, `${label} parentName`)
  const explicitParent = menu.parent === undefined
    ? undefined
    : normalizePath(menu.parent, `${label} parent`)

  // 1. 先按中文名链找到已有的目录；有显式 parent 路径时以路径为准。
  let parent: MenuDeclaration | null = null
  let matched = 0
  for (; matched < chain.length; matched += 1) {
    const found = state.dirsByParentAndName.get(dirKey(parent?.metaId ?? null, chain[matched]!))
    if (found === undefined) break
    parent = found
  }
  if (explicitParent !== undefined) {
    const found = state.dirsByPath.get(explicitParent)
    if (found !== undefined) parent = found
  }

  // 2. 页面完整路径：显式 path 优先；否则挂在已解析出的父目录下。
  const explicit = menu.path === undefined
    ? undefined
    : normalizePathOrRelative(menu.path, `${label} path`)
  let pageFull: string
  if (explicit !== undefined && explicit.startsWith('/')) {
    pageFull = explicit
  } else {
    const base = parent !== null
      ? fullPathOf(state, parent)
      : explicitParent ?? pathPrefix
    pageFull = joinPath(base, explicit ?? pageId)
  }

  // 3. 补齐缺失的目录：显式 parent 优先；否则按 parentName 链从页面路径前缀推。
  if (explicitParent !== undefined) {
    parent = ensureDirectory(state, explicitParent, chain.at(-1) ?? lastSegment(explicitParent))
  } else if (chain.length > matched) {
    parent = ensureChain(state, chain, matched, parent, pageFull)
  }
  if (parent !== null) {
    const parentPath = fullPathOf(state, parent)
    if (pageFull === parentPath || !pageFull.startsWith(`${parentPath}/`)) {
      throw new Error(`插件页面 ${label} 的路径 ${pageFull} 不在父目录 ${parent.name}(${parentPath}) 下`)
    }
  }

  const path = parent === null ? pageFull : relativePath(pageFull, fullPathOf(state, parent))
  if (path === '' || path.endsWith('/')) {
    throw new Error(`插件页面 ${label} 的路径 ${pageFull} 无效`)
  }
  const declaration: MenuDeclaration = {
    metaId: label,
    packageName: pluginId,
    name: page.title,
    component: `${pluginId}/${pageId}`,
    componentName: `${pluginId}/${pageId}`,
    path,
    parentMetaId: parent?.metaId ?? null,
    icon: page.icon ?? '',
    sort: menu.order ?? 0,
    type: 2,
    visible: menu.hidden !== true,
    keepAlive: true,
    permission: menu.permission ?? '',
    layout: 'admin',
    mobileScreen: false,
  }

  const duplicate = state.byId.get(declaration.metaId)
  if (duplicate !== undefined && !sameMenu(duplicate, declaration)) {
    throw new Error(`插件页面 metaId 冲突：${declaration.metaId} 已被 ${duplicate.packageName || '构建期目录'} 声明`)
  }
  if (duplicate === undefined) {
    const componentOwner = [...state.byId.values()].find((item) => item.component === declaration.component)
    if (componentOwner !== undefined) {
      throw new Error(`插件页面组件重名：${declaration.component}（${componentOwner.metaId}）`)
    }
    claimPath(state, pageFull, declaration)
    state.byId.set(declaration.metaId, declaration)
    state.fullPaths.set(declaration.metaId, pageFull)
    state.added.push(declaration)
  }

  const actionIds = new Set<string>()
  for (const action of page.actions ?? []) {
    const actionId = requireText(action.id, `${label} 按钮 id`)
    if (actionIds.has(actionId)) throw new Error(`插件页面 ${label} 重复注册按钮：${actionId}`)
    actionIds.add(actionId)
    const actionDeclaration: MenuDeclaration = {
      metaId: `${declaration.metaId}#btn-${actionId}`,
      packageName: pluginId,
      name: requireText(action.name, `${label} 按钮 ${actionId} name`),
      component: '',
      componentName: '',
      path: '',
      parentMetaId: declaration.metaId,
      icon: action.icon ?? '',
      sort: action.order ?? 0,
      type: 3,
      visible: action.hidden !== true,
      keepAlive: true,
      permission: action.permission ?? '',
      layout: 'admin',
      mobileScreen: false,
    }
    const actionDuplicate = state.byId.get(actionDeclaration.metaId)
    if (actionDuplicate !== undefined) {
      if (sameMenu(actionDuplicate, actionDeclaration)) continue
      throw new Error(`插件按钮 metaId 冲突：${actionDeclaration.metaId}`)
    }
    state.byId.set(actionDeclaration.metaId, actionDeclaration)
    state.added.push(actionDeclaration)
  }
}

/** 把 parentName 链里缺失的目录按 pageFull 的路径前缀补齐。 */
function ensureChain(
  state: CatalogState,
  chain: readonly string[],
  matched: number,
  parent: MenuDeclaration | null,
  pageFull: string,
): MenuDeclaration {
  let current = parent
  for (let index = matched; index < chain.length; index += 1) {
    const name = chain[index]!
    const base = current === null ? '' : fullPathOf(state, current)
    if (base !== '' && !pageFull.startsWith(`${base}/`)) {
      throw new Error(`插件页面路径 ${pageFull} 不在父目录 ${base} 下，无法补齐「${name}」`)
    }
    const remainder = base === '' ? pageFull : pageFull.slice(base.length + 1)
    const segments = remainder.split('/').filter((segment) => segment !== '')
    // 还剩 index..end 共 chain.length - index 个目录，最后一段留给页面。
    const need = chain.length - index
    if (segments.length <= need) {
      throw new Error(
        `无法为插件父目录「${name}」推导路径：请给页面写 menu.path（如 /system/notice），` +
          '或先让宿主声明同名目录',
      )
    }
    current = ensureDirectory(state, joinPath(base, segments[0]!), name)
  }
  return current!
}

function ensureDirectory(state: CatalogState, fullPath: string, name: string): MenuDeclaration {
  const normalized = normalizePath(fullPath, '目录路径')
  const existing = state.dirsByPath.get(normalized)
  if (existing !== undefined) {
    if (existing.name !== name) {
      throw new Error(`目录路径 ${normalized} 已由「${existing.name}」占用，不能改名为「${name}」`)
    }
    return existing
  }
  const parentPath = normalized.slice(0, normalized.lastIndexOf('/'))
  const parent = parentPath === ''
    ? null
    : state.dirsByPath.get(parentPath) ?? ensureDirectory(state, parentPath, lastSegment(parentPath))
  const declaration: MenuDeclaration = {
    metaId: `directory:${normalized}`,
    packageName: '',
    name,
    component: '',
    componentName: '',
    path: parent === null ? normalized : relativePath(normalized, fullPathOf(state, parent)),
    parentMetaId: parent?.metaId ?? null,
    icon: '',
    sort: 0,
    type: 1,
    visible: true,
    keepAlive: true,
    permission: '',
    layout: 'admin',
    mobileScreen: false,
  }
  const duplicate = state.byId.get(declaration.metaId)
  if (duplicate !== undefined) {
    if (sameMenu(duplicate, declaration)) return duplicate
    throw new Error(`目录声明冲突：${declaration.metaId}（已有「${duplicate.name}」，新声明「${name}」）`)
  }
  claimPath(state, normalized, declaration)
  state.byId.set(declaration.metaId, declaration)
  state.fullPaths.set(declaration.metaId, normalized)
  indexDirectory(state, declaration)
  state.added.push(declaration)
  return declaration
}

function indexDirectory(state: CatalogState, menu: MenuDeclaration): void {
  state.dirsByParentAndName.set(dirKey(menu.parentMetaId, menu.name), menu)
  const fullPath = fullPathOf(state, menu)
  if (fullPath !== '') state.dirsByPath.set(fullPath, menu)
}

function dirKey(parentMetaId: string | null, name: string): string {
  return `${parentMetaId ?? ''}\u0000${name}`
}

function fullPathOf(state: CatalogState, menu: MenuDeclaration): string {
  const cached = state.fullPaths.get(menu.metaId)
  if (cached !== undefined) return cached
  const parent = menu.parentMetaId === null ? undefined : state.byId.get(menu.parentMetaId)
  const parentPath = parent === undefined ? '' : fullPathOf(state, parent)
  const path = menu.path.startsWith('/') ? menu.path : joinPath(parentPath, menu.path)
  state.fullPaths.set(menu.metaId, path)
  return path
}

function claimPath(state: CatalogState, path: string, menu: MenuDeclaration): void {
  const owner = state.pathOwners.get(path)
  if (owner !== undefined && owner.metaId !== menu.metaId) {
    throw new Error(`菜单路径冲突：${path} 已由 ${owner.metaId} 占用（${menu.metaId}）`)
  }
  state.pathOwners.set(path, menu)
}

function sameMenu(left: MenuDeclaration, right: MenuDeclaration): boolean {
  return left.metaId === right.metaId &&
    left.packageName === right.packageName &&
    left.name === right.name &&
    left.component === right.component &&
    left.componentName === right.componentName &&
    left.path === right.path &&
    left.parentMetaId === right.parentMetaId &&
    left.icon === right.icon &&
    left.sort === right.sort &&
    left.type === right.type &&
    left.visible === right.visible &&
    left.keepAlive === right.keepAlive &&
    left.permission === right.permission &&
    left.layout === right.layout &&
    left.mobileScreen === right.mobileScreen
}

function normalizeChain(value: string | readonly string[] | undefined, what: string): string[] {
  if (value === undefined) return []
  const list = typeof value === 'string' ? [value] : value
  const names = list.map((item) => requireText(item, what))
  if (new Set(names).size !== names.length) {
    throw new Error(`${what} 不能包含重复目录：${names.join(' / ')}`)
  }
  return names
}

function normalizePath(value: string, what: string): string {
  const trimmed = value.trim()
  const normalized = trimmed.replace(/\/+/g, '/').replace(/\/$/, '')
  if (
    !normalized.startsWith('/') ||
    normalized === '/' ||
    trimmed.startsWith('//') ||
    trimmed.includes('://') ||
    normalized.split('/').includes('..')
  ) {
    throw new Error(`${what} 必须是非根绝对路径：${value}`)
  }
  return normalized
}

function normalizePathOrRelative(value: string, what: string): string {
  const trimmed = value.trim()
  const normalized = trimmed.replace(/\/+/g, '/').replace(/\/$/, '')
  if (
    normalized === '' ||
    trimmed.startsWith('//') ||
    trimmed.includes('://') ||
    normalized.split('/').includes('..')
  ) {
    throw new Error(`${what} 不是合法路径：${value}`)
  }
  return normalized
}

function joinPath(base: string, segment: string): string {
  const left = base.replace(/\/+$/, '')
  const right = segment.replace(/^\/+/, '')
  return `${left}/${right}`.replace(/\/{2,}/g, '/') || '/'
}

function relativePath(path: string, prefix: string): string {
  const value = prefix === '/' ? path.slice(1) : path.slice(prefix.length + 1)
  return value.replace(/^\/+/, '')
}

function lastSegment(path: string): string {
  const parts = path.split('/').filter((part) => part !== '')
  return parts.at(-1) ?? path
}

function requireText(value: string, what: string): string {
  const text = value.trim()
  if (text === '') throw new Error(`${what} 不能为空`)
  return text
}

function unique<T>(values: readonly T[]): T[] {
  return [...new Set(values)]
}
