// 「运行期资源 → 菜单行」的纯函数。
//
// 为什么单独成文：这段逻辑原来整块长在 `useMenuNavigation.ts` 里，与 `ref`、请求、
// 会话状态缠在一起，只能靠浏览器验收间接验证。而它判的每一条都是纯规则 ——
// 父级怎么解析、路径撞了怎么办、目录不存在时建什么。拆出来之后同一批规则可以在
// `node --test` 里逐条钉住，`useMenuNavigation` 只剩「取数 → 调它 → 装路由」。
//
// ## 父级只认**绝对路径**（2026-12-01 改）
//
// 旧实现按 `definition.menu.parent` 里的**目录中文名**去找同名目录，找不到就自建
// 「基础设施」。两条实测缺陷：
//
// 1. **改名即翻车**：管理员把「基础设施」改名成「平台」，所有资源当场掉回缺省目录；
// 2. **顺序相关**：自建目录的 `path` 取的是 `runtime-${第一个遍历到的资源 code}`，
//    于是「哪些资源先被遍历」决定了 URL 前缀，书签与收藏全成了运气。
//
// 现在只认 `menu.parentPath`（如 `/infra`、`/ops/monitor`）。中文名匹配**整段删除**，
// 存量由迁移 `V20261210_100000__runtime_menu_parent_path.sql` 一次性补成路径。
// 好处是三条：改名不动 URL；同样的登记无论遍历顺序如何都拼出同一棵树；父级就是
// 目录行的 `path`，与 `v-meta` 的 `parent: '/infra'` 是同一个概念。

/** 目录判定：与 `catalog.mjs` 的 `isDirectory` 同源（`type` 缺省时有 `component` 才是页面）。 */
const isDirectoryRow = (row) => {
  const type = Number(row?.type)
  if (Number.isFinite(type)) return type === 1
  return !row?.component
}

/** 与 `catalog.mjs` 的 `resolvePath` 同一判据：拒绝协议、`//`、`.` / `..` 段。 */
function joinPath(parentPath, path) {
  const value = String(path ?? '').trim()
  if (
    !value ||
    value.includes('://') ||
    value.startsWith('//') ||
    value.split('/').some((part) => ['.', '..'].includes(part))
  )
    return ''
  const absolute = value.startsWith('/') ? value : `${parentPath}/${value}`
  return absolute.replace(/\/{2,}/g, '/').replace(/\/$/, '') || '/'
}

/**
 * `menu.parentPath` 的归一：绝对、单段或多段、无尾斜杠。
 *
 * 可用返回路径，不可用返回 `null`（调用方据此告警并按「顶层」处理）。
 * 登记侧 `parseResource()` 已经挡过一遍，这里是**运行期**的同一判据 ——
 * 库里的旧行可能早于那条校验，不能在渲染时抛错把整棵侧栏带下去。
 */
export function normalizeParentPath(value) {
  const text = String(value ?? '').trim()
  if (text === '') return null
  if (!text.startsWith('/')) return null
  if (text.includes('//') || /[?#\\\s]/.test(text)) return null
  const segments = text.replace(/^\/+/, '').replace(/\/+$/, '').split('/')
  if (segments.length === 0 || segments.some((part) => !/^[A-Za-z0-9_-]+$/.test(part))) return null
  return `/${segments.join('/')}`
}

/** 目录树摊平成一维，父级来自树上下文（同一行只认第一次出现）。 */
export function flattenMenuRows(menus) {
  const rows = []
  const seen = new Set()
  const walk = (items, parentId) => {
    for (const item of items ?? []) {
      const id = String(item.id)
      if (seen.has(id)) continue
      seen.add(id)
      rows.push({ row: item, parentId: item.parentId === undefined ? parentId : item.parentId })
      walk(item.children, item.id)
    }
  }
  walk(menus, 0)
  return rows
}

/** 「绝对路径 → 目录行」索引；只收目录，页面行不参与父级解析。 */
export function indexDirectoryPaths(menus) {
  const entries = flattenMenuRows(menus)
  const byId = new Map(entries.map(({ row }) => [String(row.id), row]))
  const pathById = new Map()
  const absolutePathOf = (row, visiting = new Set()) => {
    const id = String(row.id)
    const cached = pathById.get(id)
    if (cached !== undefined) return cached
    if (visiting.has(id)) return ''
    visiting.add(id)
    const parentId = row.parentId ?? 0
    const parent = parentId === 0 || parentId === '0' ? undefined : byId.get(String(parentId))
    const parentPath = parent === undefined ? '' : absolutePathOf(parent, visiting)
    const path = parentPath === null ? '' : joinPath(parentPath, row.path)
    pathById.set(id, path)
    return path
  }
  const index = new Map()
  for (const { row } of entries) {
    if (!isDirectoryRow(row)) continue
    const path = absolutePathOf(row)
    // 同一个路径出现两次时保留先到的：`system_menu` 允许历史重复行，
    // 但父级解析必须**确定性**，不能轮流挑一个。
    if (path !== '' && path !== '/' && !index.has(path)) index.set(path, row)
  }
  return index
}

const lastSegment = (path) => path.slice(path.lastIndexOf('/') + 1)

/** 合成目录的 id：只由路径决定，遍历顺序变了 id 也不变。 */
const syntheticIdOf = (path) => `runtime-directory:${path}`

/**
 * 把运行期资源拼进菜单树。
 *
 * 返回 `{ menus, warnings }`：`warnings` 交给调用方打日志 —— 一个路径没有对应目录时
 * 会建占位目录（否则这些页面在侧栏里彻底消失），而占位目录的名字只能是路径末段；
 * 这份「你该去建真目录」的提示不能只活在注释里。
 *
 * @param {readonly object[]} menus 后端下发的菜单行（可嵌套，也可扁平 + parentId）
 * @param {readonly {code: string, label?: string, menu?: object}[]} resources `/runtime-crud/resources` 的条目
 */
export function runtimeResourceMenusOf(menus, resources) {
  const base = [...(menus ?? [])]
  const usable = (resources ?? []).filter((resource) => resource?.code && resource.menu?.visible !== false)
  if (!usable.length) return { menus: base, warnings: [] }

  const result = [...base]
  const warnings = []
  const dirsByPath = indexDirectoryPaths(result)
  const usedPaths = new Set(flattenMenuRows(result).map(({ row }) => row.path))
  const synthetic = new Map()

  /** 路径前缀逐级补齐占位目录：`/ops/monitor` 会先建 `/ops`，否则树是断的。 */
  const ensureParent = (parentPath) => {
    if (parentPath === null) return 0
    const hit = dirsByPath.get(parentPath)
    if (hit !== undefined) return hit.id
    const existing = synthetic.get(parentPath)
    if (existing !== undefined) return existing.id
    const segments = parentPath.replace(/^\//, '').split('/')
    const parentOfPath = segments.length === 1 ? null : `/${segments.slice(0, -1).join('/')}`
    const parentId = ensureParent(parentOfPath)
    const row = {
      id: syntheticIdOf(parentPath),
      parentId,
      name: lastSegment(parentPath),
      path: parentPath,
      icon: 'ep:collection',
      type: 1,
      visible: true,
      sort: 9000,
      alwaysShow: true
    }
    synthetic.set(parentPath, row)
    dirsByPath.set(parentPath, row)
    result.push(row)
    warnings.push(
      `运行期资源菜单的上级 ${parentPath} 没有对应的目录行，已按路径建占位目录「${lastSegment(parentPath)}」；` +
        '请在「视图管理」建一个同路径的目录并改名，或把登记的 menu.parentPath 改成已有目录'
    )
    return row.id
  }

  for (const resource of usable) {
    const code = String(resource.code)
    const menu = resource.menu ?? {}
    const rawParentPath = menu.parentPath
    const parentPath = normalizeParentPath(rawParentPath)
    if (String(rawParentPath ?? '').trim() !== '' && parentPath === null) {
      warnings.push(
        `运行期资源 ${code} 的 menu.parentPath=${JSON.stringify(rawParentPath)} 不是合法的绝对路径（形如 /infra），已按顶层处理`
      )
    }
    // 退役的旧键：`menu.parent` 存的是目录中文名。名字匹配已整段删除，
    // 所以这行会掉到顶层 —— 说得出来，比让它安静地待在错地方强。
    // 迁移 `V20261210_100000__runtime_menu_parent_path.sql` 会把存量改成路径。
    if (rawParentPath === undefined && String(menu.parent ?? '').trim() !== '') {
      warnings.push(
        `运行期资源 ${code} 仍在使用退役的 menu.parent=${JSON.stringify(menu.parent)}（目录中文名），已按顶层处理；` +
          '请改写成 menu.parentPath（目录绝对路径，形如 /infra）'
      )
    }
    const parentId = ensureParent(parentPath)

    const basePath = String(menu.path ?? '').trim() || code
    const used = usedPaths.has(basePath)
    const path = used ? `resource-${code}` : basePath
    usedPaths.add(path)
    if (used) {
      warnings.push(`运行期资源 ${code} 的 menu.path=${basePath} 与已有菜单撞名，已改写成 ${path}`)
    }

    result.push({
      id: `runtime-resource:${code}`,
      parentId,
      name: String(menu.name ?? '').trim() || resource.label || code,
      path,
      icon: menu.icon || 'ep:grid',
      sort: Number.isFinite(menu.sort) ? menu.sort : 0,
      type: 2,
      visible: menu.visible !== false,
      keepAlive: true,
      component: 'data/index',
      componentName: 'RuntimeData',
      runtimeResource: code
    })
  }
  return { menus: result, warnings }
}
