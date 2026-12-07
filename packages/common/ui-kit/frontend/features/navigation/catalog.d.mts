export interface MenuRecord {
  id: number | string
  name: string
  path: string
  parentId?: number | string
  permission?: string
  type?: number
  sort?: number
  visible?: boolean
  icon?: string
  component?: string
  componentName?: string
  runtimeResource?: string
  keepAlive?: boolean
  createTime?: string
  children?: MenuRecord[]
}

/**
 * 侧栏节点携带的菜单身份，供宿主右键快捷管理回读；导航计算不解释它。
 *
 * `menuId` / `menuParentId` 是**编号的字符串形态**：`system_menu.id` 是 `BIGINT`，
 * 读接口按字符串下发，`el-tree` 的 `node-key` 与右键管理回填的表单也按字符串比较。
 * 写成 `number` 会逼调用方在边界上再转一次，那一步既会丢 19 位编号的末位，
 * 也会重新长出 `typeof === 'number'` 这种把字符串键整批丢掉的判据。
 */
export interface MenuNodeData {
  menuId?: string
  menuType?: number
  menuParentId?: string
  /**
   * 运行期资源编码：这类节点由 `runtime_resource` 派生，id 是字符串，
   * 因此没有 `menuId`。它的「上级」在资源登记的 `definition.menu.parentPath` 里（目录绝对路径）。
   */
  runtimeResource?: string
}

export interface NavigationItem {
  path: string
  title: string
  icon: string
  data?: MenuNodeData
  children?: NavigationItem[]
}

/** 给旧系统页面追加「（已弃用）」标记，不修改菜单存储。 */
export function markDeprecatedSystemMenus(
  menus: readonly MenuRecord[] | null | undefined
): MenuRecord[]

/**
 * 菜单显隐的唯一判据：只看后端行的 `visible`（源码里是 `v-meta` 的 `hidden`）。
 *
 * PC 侧栏与移动业务壳消费同一棵导航树，不存在「PC 显示、手机隐藏」的第二套开关：
 * 移动壳根本不挂菜单，只有可选的顶栏 / 底栏插槽。需要两端都不出现就写 `hidden: true`。
 */
export function isMenuVisible(row: { visible?: unknown } | null | undefined): boolean

export function buildNavigation(
  menus: readonly MenuRecord[],
  availablePaths: Iterable<string>
): NavigationItem[]
export function collectAccessiblePaths(
  menus: readonly MenuRecord[] | null | undefined,
  availablePaths: Iterable<string>
): Set<string> | null
export function collectNoCachePaths(
  menus: readonly MenuRecord[] | null | undefined,
  availablePaths?: Iterable<string>
): Set<string>

/** 构建产物声明的「完整 URL → 组件」。菜单组件名与当前构建不一致时按路径兜底。 */
export function declaredComponentsByPath(catalog: unknown): Map<string, string>

/**
 * 「数据库写了组件名，但这次构建里没有它」——真漂移的唯一判据。
 *
 * 空 `component` 不是漂移（目录型页面行的常态），路由兜底与漂移判定共用这一条。
 */
export function isStaleComponent(
  row: { component?: string } | null | undefined,
  expectedComponent: string | undefined
): boolean

/** 按路径兜底时的告警文案；`null` = 正常兜底，不告警。 */
export function menuComponentWarning(
  row: MenuRecord,
  path: string,
  resolvedComponent: string
): string | null

/**
 * 菜单树与构建产物声明的组件差异（空数组 = 一致）。
 *
 * 数据库 `component` 可能被后台手工编辑或旧版本客户端同步成过期值，
 * 此时路由挂不上、侧栏条目消失；宿主据此判断要不要重发一次菜单声明。
 */
export function collectCatalogDrift(
  menus: readonly MenuRecord[] | null | undefined,
  catalog: unknown
): { path: string; expected: string; actual: string }[]
