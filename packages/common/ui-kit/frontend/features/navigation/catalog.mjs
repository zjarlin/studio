import { toIntText } from '@zjarlin/ui-foundation/value/id'

function resolvePath(parentPath, path) {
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

// 权限接口（AuthMenu）只承诺 id/name/path/component/visible/keepAlive/children，不带 type：
// 视图管理接口的扁平记录才带。因此「目录」判定必须以 payload 实际字段为准 ——
// 有 component 就是可挂载页面，没有才是纯目录；只有显式给了 type 时才按 type=1/2/3 解释。
const menuType = (row) => {
  const value = Number(row?.type)
  return Number.isFinite(value) ? value : null
}
const isDirectory = (row) => {
  const type = menuType(row)
  return type === null ? !row.component : type === 1
}
const isButton = (row) => menuType(row) === 3

/**
 * 菜单显隐的唯一判据：只看后端行的 `visible`（`v-meta` 里对应 `hidden`）。
 *
 * 为什么只有一条：侧栏（PC）与移动业务壳消费的是**同一份**菜单项 —— `useAppShell`（宿主 `App.vue`）把
 * 导航树映射一次、经 `MENU_ITEMS` 注入，两个壳都只是消费者；而移动壳默认压根不挂菜单
 * （只有可选的顶栏 / 导航区 / 底栏插槽，见 `@zjarlin/layout` 的 `MOBILE_*_SLOT`）。
 * 所以不存在「PC 显示、手机隐藏」的第二套开关 —— 要两端都不出现就写 `hidden: true`
 * （落库 `visible = false`），这是管理员在视图管理里也能改的字段。
 *
 * 反过来，给菜单行加一个「只对手机生效」的显隐字段，会让同一行在两端有两种含义：源码里看着
 * 「手机不显示」，数据库里却是一条 `visible = true`，管理员改它没有任何效果，排查时必然
 * 以为是采集器漏了字段。这类字段由门禁第十四条拦下（`checkSingleMenuVisibility`）。
 * 移动壳若要缩掉某个入口，应该是「不注册 `MOBILE_NAV_SLOT`」或在那个导航条里不渲染该条，
 * 而不是改菜单行。
 */
export const isMenuVisible = (row) => ![false, 0, 'false', '0'].includes(row?.visible)

// 权限接口的树和视图管理的扁平记录共用同一层级解析。
//
// **这里不判 `visible`**：`menuTree` 是两个消费者的公共骨架 ——
// `buildNavigation`（侧栏，要滤掉详情页）与 `collectAccessiblePaths`（可直达的 URL，
// **必须**包含详情页）。把显隐判据塞进骨架，会让「详情页不出现」变成
// 「详情页打不开」，而后者才是 2083 那类事故里最贵的一半（管理员把菜单藏起来，
// 书签/直链也跟着 404）。所以显隐只在 `buildNavigation` 那一侧判。
function menuTree(menus) {
  const records = new Map()
  const collect = (items, parentId = 0) => {
    for (const row of items ?? []) {
      const id = String(row.id)
      if (records.has(id)) continue
      records.set(id, { ...row, parentId: row.parentId ?? parentId })
      collect(row.children, row.id)
    }
  }
  collect(menus)
  const children = new Map()
  for (const row of records.values()) {
    const key = String(row.parentId)
    const siblings = children.get(key) ?? []
    siblings.push(row)
    children.set(key, siblings)
  }
  const branch = (parentId, parentPath, visited) => {
    const siblings = [...(children.get(parentId) ?? [])].sort(
      (a, b) => Number(a.sort ?? 0) - Number(b.sort ?? 0)
    )
    return siblings.flatMap((row) => {
      const id = String(row.id)
      const path = resolvePath(parentPath, row.path)
      if (visited.has(id) || !path || isButton(row)) return []
      return [{ row, path, children: branch(id, path, new Set([...visited, id])) }]
    })
  }
  return branch('0', '', new Set())
}

// 侧栏节点携带菜单身份：右键快捷管理要回读「改哪一条、新菜单挂在谁下面」。
// 导航计算不解释它，只随节点透传给宿主的右键管理；静态壳路由没有身份，右键不出现管理动作。
//
// `runtimeResource` 是身份的第二种来源：运行期资源的节点 id 是
// `runtime-resource:<code>` 这种**字符串**（它们不在 `system_menu` 里），
// 所以 `menuId` 必然是 undefined。只判数字 id 的话，这些页面连右键都弹不出来 ——
// 「基础设施」下那一串正好全是这类节点。它们的「上级」写在资源登记的
// `definition.menu.parentPath` 里（目录绝对路径），不是 `system_menu.parent_id`，因此必须带上这一位
// 才能让右键知道该走哪条写通道。
// 编号只保留十进制字符串：`system_menu.id` 是 BIGINT，`9000000000021` 过 `Number()`
// 就可能丢末位；而 `el-tree` 的 `node-key`、右键管理回填的表单都按字符串严格比较。
// 统一走 `toIntText`（`@zjarlin/ui-foundation/value/id`），不在本文件再写一份判据。
function menuData(row) {
  return {
    menuId: toIntText(row.id),
    menuType: menuType(row) ?? undefined,
    menuParentId: toIntText(row.parentId),
    ...(typeof row.runtimeResource === 'string' && row.runtimeResource.length > 0
      ? { runtimeResource: row.runtimeResource }
      : {})
  }
}

const DEPRECATED_SYSTEM_SUFFIX = '（已弃用）'

function normalizedMenuPath(path) {
  return String(path ?? '')
    .trim()
    .replace(/^\/+|\/+$/g, '')
}

function flattenMenuRecords(menus) {
  const rows = new Map()
  const collect = (items, parentId = 0) => {
    for (const row of items ?? []) {
      const id = String(row.id)
      if (rows.has(id)) continue
      rows.set(id, { ...row, parentId: row.parentId ?? parentId })
      collect(row.children, row.id)
    }
  }
  collect(menus)
  return rows
}

function isPageMenu(row) {
  const type = menuType(row)
  // 权限接口不返回 type 时，有 component 的菜单仍然是页面；按钮不会带 component。
  return type === 2 || (type === null && Boolean(row.component))
}

function isMenuManagementPage(row) {
  return row.name === '视图管理'
    || normalizedMenuPath(row.path) === 'menu'
    || String(row.component ?? '').startsWith('system/menu/')
}

/**
 * 给可由运行期 CRUD 替代的旧系统页面追加「（已弃用）」标记。
 *
 * 这里只改登录态内存中的菜单副本，不写回 system_menu，确保旧页面仍可继续对照验证；
 * 运行期资源在调用方追加到结果之后才会进入菜单，因此不会被误标记。
 */
export function markDeprecatedSystemMenus(menus) {
  if (!Array.isArray(menus) || menus.length === 0) return [...(menus ?? [])]

  const rows = flattenMenuRecords(menus)
  const deprecatedIds = new Set()
  for (const row of rows.values()) {
    if (row.runtimeResource || !isPageMenu(row) || isMenuManagementPage(row)) continue
    const visited = new Set()
    let current = row
    while (current) {
      const id = String(current.id)
      if (visited.has(id)) break
      visited.add(id)
      if (normalizedMenuPath(current.path) === 'system' || current.name === '系统管理') {
        deprecatedIds.add(String(row.id))
        break
      }
      current = rows.get(String(current.parentId))
    }
  }

  const clone = (items) =>
    items.map((row) => {
      const next = { ...row }
      if (Array.isArray(row.children)) next.children = clone(row.children)
      if (deprecatedIds.has(String(row.id))) {
        const name = String(row.name ?? '')
        if (!name.endsWith(DEPRECATED_SYSTEM_SUFFIX)) {
          next.name = `${name}${DEPRECATED_SYSTEM_SUFFIX}`
        }
      }
      return next
    })
  return clone(menus)
}

export function buildNavigation(menus, availablePaths) {
  const available = new Set(availablePaths)
  const branch = (entries) =>
    entries.flatMap(({ row, path, children }) => {
      if (!isMenuVisible(row)) return []
      const nested = branch(children)
      if (!nested.length && (isDirectory(row) || !available.has(path))) return []
      if (path === '/iot/alert-center' && nested.length && nested.every(item => !item.children)) {
        const first = children.find(child => child.row.component === 'iot/rule/engine/index')
        return [{ path: nested.find(item => item.path === first?.path)?.path ?? nested[0].path,
          title: row.name, icon: row.icon || 'ep:bell', data: menuData(row) }]
      }
      return [
        {
          path,
          title: row.name,
          icon: row.icon || 'ep:document',
          data: menuData(row),
          ...(nested.length ? { children: nested } : {})
        }
      ]
    })
  return branch(menuTree(menus))
}

function pageEntries(menus) {
  const flatten = (entries) => entries.flatMap((entry) => [entry, ...flatten(entry.children)])
  return flatten(menuTree(menus)).filter(({ row }) => !isDirectory(row) && !isButton(row))
}

// 未加载是 null，空授权是空集合；不按组件文件名猜测可访问路径。
export function collectAccessiblePaths(menus, availablePaths) {
  if (!Array.isArray(menus)) return null
  const available = new Set(availablePaths)
  return new Set(
    pageEntries(menus)
      .filter(({ path }) => available.has(path))
      .map(({ path }) => path)
  )
}

export function collectNoCachePaths(menus, availablePaths) {
  const available = new Set(availablePaths ?? [])
  return new Set(
    pageEntries(menus)
      .filter(
        ({ row, path }) => row.keepAlive === false && (available.size === 0 || available.has(path))
      )
      .map(({ path }) => path)
  )
}

/**
 * 构建产物声明的「完整 URL → 组件」。
 *
 * 菜单的 `component` 是构建产物的事实，URL 才是用户输入/收藏的契约。两者必须能对上：
 * 数据库里的组件名会被后台手工编辑或旧版本客户端同步成过期值，此时路由不该消失。
 */
export function declaredComponentsByPath(catalog) {
  const directoryPaths = new Map(
    (catalog?.menus ?? [])
      .filter((menu) => menu.type === 1)
      .map((menu) => [menu.metaId, menu.path ?? ''])
  )
  const declared = new Map()
  for (const menu of catalog?.menus ?? []) {
    if (menu.type !== 2 || !menu.component) continue
    const directory = menu.parentMetaId == null ? '' : directoryPaths.get(menu.parentMetaId) ?? ''
    const path = `${directory}/${menu.path}`.replace(/\/{2,}/g, '/')
    if (!declared.has(path)) declared.set(path, menu.component)
  }
  return declared
}

/**
 * 「数据库写了组件名，但这次构建里没有它」——真漂移的唯一判据。
 *
 * 空 `component` **不是**漂移：数据库里存在「有子级页面、自身没有组件」的目录型页面行
 * （线上实例 `/infra/file` 下挂着 `/infra/file/file`），同步不会给它写组件，
 * 按空值判差异会让每次登录都白跑一次全量同步且永不收敛。
 *
 * 路由兜底（宿主 `router.ts` 的 `installMenuRoutes`）与漂移判定必须用同一个判据：
 * 两处各写一份「要不要告警 / 要不要同步」时，同一行会一边「不算漂移」
 * 一边每轮刷一条 warn —— 线上就出现过（`/infra/file` 的「组件 (空)」告警）。
 */
export function isStaleComponent(row, expectedComponent) {
  const declared = String(row?.component ?? '').trim()
  return declared.length > 0 && declared !== expectedComponent
}

/**
 * 路由按路径兜底时该不该留一条告警；返回 null 表示这是正常路径、不告警。
 *
 * 告警文案里的 `(空)` 曾经也是走这条路径打出来的，但它只是「目录型页面行」的常态，
 * 不是需要人处理的事件 —— 真正的漂移一定带着一个过期组件名。
 */
export function menuComponentWarning(row, path, resolvedComponent) {
  if (!isStaleComponent(row, resolvedComponent)) return null
  return `菜单 ${row.name}（${path}）的组件 ${row.component} 不在当前构建中，按路径挂载为 ${resolvedComponent}`
}

/**
 * 菜单树与构建产物声明的组件差异（空数组 = 一致）。
 *
 * 数据库 `component` 是唯一会被外部改写的字段：后台手工编辑、或别的客户端用旧版本
 * 同步过菜单目录之后，这一行就永久停在旧组件名上 —— 本次构建里没有这个文件，
 * 路由不会注册，侧栏条目按路径判为不可用而消失（线上实例：`Fault/faultList` →
 * `Repair/faultList`）。宿主据此判断「要不要重新同步声明」，不能只看构建产物摘要：
 * 摘要只反映构建，数据库被写脏时摘要不变。
 *
 * 只比「构建产物也声明了的路径」：数据库里多出来的旧菜单归同步逻辑处理，
 * 不在这里判成差异，否则每次登录都会重发一次同步请求。
 *
 * 空 `component` 不算漂移：数据库里存在「有子级页面、自身没有组件」的目录型页面行
 * （线上实例 `/infra/file` 下挂着 `/infra/file/file`），同步不会给它写组件，
 * 按空值判差异会让每次登录都白跑一次全量同步且永不收敛。
 * 这类行的可用性由 `collectAccessiblePaths` 按路径判定，与漂移无关。
 */
export function collectCatalogDrift(menus, catalog) {
  if (!Array.isArray(menus)) return []
  const declared = declaredComponentsByPath(catalog)
  return pageEntries(menus)
    .filter(({ row, path }) => declared.has(path) && isStaleComponent(row, declared.get(path)))
    .map(({ row, path }) => ({ path, expected: declared.get(path), actual: row.component ?? '' }))
}
