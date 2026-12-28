// 「后端菜单行 → 路由记录规格」的纯函数。
//
// 为什么单独成文：这段逻辑以前整块长在宿主 `ui/src/host/routing/index.ts` 的 `installMenuRoutes()` 里，
// 与 `createRouter`、`router.addRoute`、`homePage` 的赋值缠在一起，只能靠浏览器验收间接验证。
// 而它判的每一条都是纯规则 —— 层级拼接、成环、壳入口占用、同址冲突、组件漂移 —— 与 Vue
// 一点关系都没有。拆出来之后同一批规则可以在 `node --test` 里逐条钉住，宿主只剩「把规格变成
// RouteRecordRaw 并挂上去」这层适配。
//
// 它返回**规格**而不是路由记录：组件对象属于 Vue（`defineAsyncComponent`），本模块不 import vue。
import { isMenuVisible, menuComponentWarning } from './catalog.mjs'

/**
 * 单条菜单行能拼出的路径；`null` 表示这一行不该生成路由。
 *
 * 拒绝形状与 `catalog.resolvePath` 保持同源：带 `?` / `#` / 反斜杠、带协议、或路径段里有
 * `.` / `..` 的一律拒绝。区别只在这里**额外**返回 `null` 而不是空串 —— 调用方要区分
 * 「拼不出来」和「拼出来是根路径」。
 */
function resolveMenuPath(row, rows, visited = new Set()) {
  const id = String(row.id)
  if (visited.has(id)) return null
  visited.add(id)
  const parent = rows.get(String(row.parentId))
  const parentPath = parent ? resolveMenuPath(parent, rows, visited) : ''
  if (
    parentPath === null ||
    !row.path ||
    /[?#\\]/.test(row.path) ||
    row.path.includes('://') ||
    row.path.split('/').some((part) => part === '..' || part === '.')
  )
    return null
  return row.path.startsWith('/') ? row.path : `${parentPath}/${row.path}`.replace(/\/{2,}/g, '/')
}

/** 扁平化菜单树：`parentId` 缺省时按「父行 id」补，同 id 只认第一次出现。 */
function flattenMenus(menus) {
  const rows = new Map()
  const collect = (items, parentId = 0) => {
    for (const item of items ?? []) {
      if (rows.has(String(item.id))) continue
      rows.set(String(item.id), { ...item, parentId: item.parentId ?? parentId })
      collect(item.children, item.id)
    }
  }
  collect(menus)
  return rows
}

/**
 * 合法的壳；写错的值在这里被丢掉（构建期已由 `meta-fields` 的枚举拦一次）。
 */
const SHELLS = new Set(['admin', 'mobile', 'fullscreen'])

/**
 * 从「页面声明」或「运行期页面对象」读出壳。
 *
 * `mobileScreen: true` 是 `layout: 'mobile'` 的旧写法：采集时已在 `MenuDeclaration` 归一到
 * `layout`，但运行期页面对象（`Page.meta`）仍可能只有旧字段，所以这里再兜一次。
 */
function shellOf(source) {
  if (!source) return undefined
  if (typeof source.layout === 'string' && SHELLS.has(source.layout)) return source.layout
  if (source.mobileScreen === true) return 'mobile'
  return undefined
}

/**
 * 把菜单行规划成路由规格。
 *
 * @param {readonly object[]} menus 后端下发的菜单行（可嵌套，也可扁平 + parentId）
 * @param {object} options
 * @param {readonly string[]} options.reservedPaths 壳自己的路由（菜单不得占用同一地址）
 * @param {Map<string, {componentName?: string, layout?: string, mobileScreen?: boolean,
 *   mobileFooter?: boolean}>} options.declarations
 *   构建期 catalog 的「组件名 → 页面声明」
 * @param {Map<string, string>} options.componentByPath 构建期 catalog 的「完整 URL → 组件」
 * @param {(component: string) => {kind: string, layout?: string} | undefined} options.describePage
 *   该组件名在本次运行期解析成哪种页面（`kind` 同 `PageKind`）；`undefined` = 这个组件不存在
 * @param {ReadonlySet<string>} [options.uninstalledComponents]
 *   属于某个**未安装**市场条目的页面组件名（`PluginMarketManifest.pages`）。命中的菜单行
 *   不挂路由、也不进侧栏 —— 卸载一个功能包之后，侧栏不能还留着一个点进去白屏的入口。
 *   省略 = 没有市场（单测、独立预览），全部照常挂载。
 * @returns {{routes: object[], home: {path: string, title: string, icon: string} | null,
 *   warnings: string[], blockedPaths: string[]}}
 *
 * 返回的每条 route 是 `{ path, name, pageComponent, mode, meta }`：
 *   - `mode: 'component'` —— 页面自带 Vue 组件，宿主取 `page.routeComponent`；
 *   - `mode: 'metadata' | 'canvas'` —— 走 `PageHost` + 页面 payload。
 *
 * `mode` 由 `describePage()` 逐字决定，不看它是否来自构建期 catalog：运行期也能注册
 * `ComponentPage`（页面助手就是），那种页面同样该直接挂 `routeComponent`。
 */
export function planMenuRoutes(menus, options) {
  const {
    reservedPaths = [],
    declarations = new Map(),
    componentByPath = new Map(),
    describePage = () => undefined,
    uninstalledComponents = new Set()
  } = options ?? {}

  const rows = flattenMenus(menus)
  // 每个组件被多少条菜单行引用：只有一个页面锚点时用组件名做路由名，多个时必须按 id 区分。
  const componentUses = new Map()
  for (const row of rows.values()) {
    if (!row.component) continue
    componentUses.set(row.component, (componentUses.get(row.component) ?? 0) + 1)
  }
  const routesByPath = new Map()
  const blockedPaths = new Set(reservedPaths)
  const warnings = []

  for (const row of rows.values()) {
    // 停用的菜单行（`status: 0`）既不出现在侧栏，也不装配路由：直链应落到兜底路由
    // 并提示「已下线」，而不是打开一个管理员已经停用的页面。缺键 / 1 仍是启用，
    // 兼容旧行没有状态列的情况。
    if (Number(row.status) === 0) continue
    // 权限接口不返回 type：有 component 即可挂载页面，只有显式 type=1/3 才是目录/按钮。
    //
    // 路由装配**不看** `visible`：详情页（`visible = false`）也要能直达，只是不进侧栏
    // （`meta.hidden` 已经表达那件事）。这里只挡成环与非法路径。
    const type = Number(row.type)
    if (Number.isFinite(type) && type !== 2) continue
    const path = resolveMenuPath(row, rows)
    if (!path) continue

    // 组件名优先用数据库值；本次运行期里没有就按路径找回本次构建的组件。
    const byName = row.component ? describePage(row.component) : undefined
    const component = byName ? row.component : componentByPath.get(path)
    const page = component ? describePage(component) : undefined
    if (!component || !page) continue

    // 页面归属的判据只有一处：`component`（与侧栏过滤用的是同一个字段）。
    //
    // 为什么在**路由装配**这一层也拦：菜单树被 `buildNavigation` 过滤只能让侧栏不显示，
    // 直链（书签、外部系统里的地址）仍然会命中这条路由。真正的「卸载」必须是
    // 「侧栏没有 + 直链 404」；只做前者的话，用户点一个收藏就白屏。
    //
    // 放在告警之前：这一行是「功能被关掉了」，不是「数据库写了个过期组件名」。
    // 顺序反过来会给每次卸载刷一条 `菜单 … 的组件 … 不在当前构建中` 的假漂移告警。
    if (uninstalledComponents.has(component)) continue

    // 该不该告警由 `menuComponentWarning()` 判，和 `collectCatalogDrift()` 同一条判据。
    // 空 `component` 是「自身没有组件、只有子页面」的目录型页面行的常态，按路径兜底是它
    // 该走的路径，不该每轮刷一条 warn；只有数据库写了组件名、本次构建却没有它才是真漂移。
    const staleComponent = menuComponentWarning(row, path, component)
    if (staleComponent) warnings.push(staleComponent)

    // 壳入口优先；两个业务菜单争用同一地址时，两者都不挂载，不按返回顺序猜页面。
    if (blockedPaths.has(path)) {
      warnings.push(`菜单 ${row.id} 的路径已保留或存在冲突，跳过：${path}`)
      continue
    }
    if (routesByPath.delete(path)) {
      blockedPaths.add(path)
      warnings.push(`多个菜单使用同一路径，已停用该地址：${path}`)
      continue
    }

    const declared = declarations.get(component)
    // 选壳：构建期声明优先，退回运行期页面对象；都没有就不写这条 meta（= 后台壳）。
    const layout = shellOf(declared) ?? shellOf(page)
    routesByPath.set(path, {
      path,
      // 路由名是**代码锚点**（页面 `defineOptions({ name })`），与 URL 无关。
      //
      // 以前这里还要求「数据行的路径等于构建期声明的路径」才敢用组件名，于是管理员在
      // 「菜单管理」里改一次目录地址，路由名就退化成 `menu:17` —— 按名字跳转、按名字
      // 找移动首页 / 底栏都会失效，而且不报错。URL 属于运行期配置，名字不能跟着它变。
      //
      // 唯一保留的退路是「同一组件被多条菜单复用」：那时组件名会撞，只有 id 能区分。
      name: (componentUses.get(component) ?? 0) > 1 ? `menu:${row.id}` : declared?.componentName || `menu:${row.id}`,
      pageComponent: component,
      // `component` 页面自带 Vue 组件；元数据 / 画布页交给 PageHost 渲染 payload。
      mode: page.kind,
      meta: {
        titleKey: row.name,
        icon: row.icon,
        // 与侧栏、视图管理同一判据：`hidden` 是 `visible` 的派生，不是第二套开关。
        hidden: !isMenuVisible(row),
        noCache: row.keepAlive === false,
        pageComponent: component,
        // 选壳由页面自己的 `defineOptions({ layout: '…' })`（旧写法 `v-meta` 的 `layout` /
        // `mobileScreen: true`）决定，
        // 数据库行里没有这个字段：它描述页面渲染成什么样，不是菜单怎么显示。
        // 构建期声明与运行期页面两处都认，构建期优先（运行期页面对象可能是低代码壳，不带声明）。
        ...(layout ? { layout } : {}),
        // 旧字段继续透传：页签 / 第三方包可能仍在读它。新代码只认 `layout`。
        ...(declared?.mobileScreen === true || page.mobileScreen === true
          ? { mobileScreen: true }
          : {}),
        // 底栏开关同理：它是页面自己的形状，来源是源码的 `defineOptions({ mobileFooter: true })`。
        // **未声明时不写**（`undefined` 与 `false` 在 `MobileLayout` 里都是隐藏），
        // 写成 `mobileFooter: undefined` 只会让路由 meta 多一个无意义键。
        ...(declared?.mobileFooter === undefined && page.mobileFooter === undefined
          ? {}
          : { mobileFooter: declared?.mobileFooter ?? page.mobileFooter }),
        ...(row.runtimeResource ? { runtimeResource: row.runtimeResource } : {})
      }
    })
  }

  const routes = [...routesByPath.values()]
  const home = routes.find((route) => route.name === 'ApplicationHome')
  return {
    routes,
    home: home
      ? {
          path: home.path,
          title: String(home.meta?.titleKey ?? ''),
          icon: String(home.meta?.icon ?? 'home-filled')
        }
      : null,
    warnings,
    blockedPaths: [...blockedPaths]
  }
}
