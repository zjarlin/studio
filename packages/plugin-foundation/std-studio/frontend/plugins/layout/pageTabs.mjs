// 多页签的页面身份：只认路由路径（动态段已展开），不认 query。
//
// 组态工作台把画面/大屏、工具、编辑态全部放在 query 里，且每次切换都用 push：
// 若按 fullPath 建页签，点一下「大屏」会连着刷出好几个同名页签（画面工作台 ×3）。
// 页签代表「打开了哪个页面」，页面内部状态变化只更新该页签的落点。
export function tabKeyOf(path) {
  return String(path ?? '')
}

/** 同身份页签只更新落点与标题；不存在时追加。返回新数组，交回 ref 触发渲染。 */
export function upsertTab(tabs, tab) {
  const index = tabs.findIndex((item) => item.key === tab.key)
  if (index < 0) return [...tabs, tab]
  const next = tabs.slice()
  next[index] = { ...next[index], ...tab }
  return next
}

/** 首页固定页签：始终排第一，且换首页时清掉旧首页页签。 */
export function withPinnedHome(tabs, home, previous) {
  const retired = new Set([tabKeyOf(previous?.path), tabKeyOf(home?.path)])
  const rest = tabs.filter((tab) => !retired.has(tab.key))
  if (!home?.path) return rest
  return [
    {
      key: tabKeyOf(home.path),
      path: home.path,
      title: home.title,
      icon: home.icon ?? 'home-filled'
    },
    ...rest
  ]
}

/** 批量关闭：pinned 页签永不关闭，其余按命令裁剪。 */
export function applyTabCommand(tabs, command, key, pinnedKey = '') {
  const index = tabs.findIndex((tab) => tab.key === key)
  if (index < 0) return tabs
  return tabs.filter((tab, position) => {
    if (tab.key === pinnedKey) return true
    if (command === 'closeOther') return tab.key === key
    if (command === 'closeLeft') return position >= index
    if (command === 'closeRight') return position <= index
    return command !== 'closeAll'
  })
}

/** 关闭单个页签；同时给出关掉后应该落到哪个页签（供路由跳转）。 */
export function closeTab(tabs, key) {
  const index = tabs.findIndex((tab) => tab.key === key)
  if (index < 0) return { tabs, next: undefined }
  const next = tabs.filter((tab) => tab.key !== key)
  return { tabs: next, next: next[Math.max(index - 1, 0)] }
}

// ---------------------------------------------------------------------------
// KeepAlive 缓存身份
//
// 缓存 key 一度用 route.fullPath：组态工作台把工具、画面、编辑态全放在 query 里，
// 每切一次工具就换一个 fullPath ⇒ KeepAlive 里多出一个同名新实例，旧实例既不销毁
// 也不失活，各自持有一份 tool/selectedView 状态；路由一变它们全部 onActivated，
// 各自把「自己那份 tool」replace 回 URL，互相打乒乓球（点一下大屏遍历三个页面）。
//
// 正确语义：缓存身份 = 页面身份（route.path），页面内部状态变化复用同一个实例。
// 少数页面确实以 query 作为「另一条记录」的身份（例如 `?id=` 详情），
// 由页面自己用 defineOptions({ cacheQueryKeys: ['id'] }) 或路由 meta.cacheQuery 声明
// 参与身份的键；默认不声明 = query 完全不参与身份。
export function cacheQueryKeysOf(routeMeta, component) {
  const fromMeta = routeMeta?.cacheQuery
  if (Array.isArray(fromMeta)) return fromMeta.map(String)
  const options = component?.cacheQueryKeys ?? component?.type?.cacheQueryKeys
  return Array.isArray(options) ? options.map(String) : []
}

/** 缓存 key 的页面身份部分；keys 为空时等价于 route.path。 */
export function cacheKeyOf(path, query, keys = []) {
  const identity = String(path ?? '')
  if (!keys.length) return identity
  const parts = keys.map((key) => {
    const value = query?.[key]
    const text = value === undefined || value === null ? '' : String(value)
    return `${key}=${encodeURIComponent(text)}`
  })
  return `${identity}?${parts.join('&')}`
}

/**
 * 这一页要不要进 `<KeepAlive>`。
 *
 * 两条判据，各自服务一类页面（**不要合成一条**）：
 *
 * 1. `noCachePaths` —— **菜单页**。由菜单装配算出（`collectNoCachePaths()`），值来自后端下发的
 *    `keepAlive` 列，也就是管理员在后台「缓存状态」里改的那个。
 * 2. 组件选项 `keepAlive: false` —— **不进菜单的独立页面**（它们没有菜单行，掉不进上面那个集合），
 *    同时也覆盖「源码声明了不缓存、但库里那行还没重同步」的窗口。
 *
 * 组合规则是 **`false` 优先**（任一来源说 `false` 就不缓存），不是「后台覆盖源码」：
 * 这个字段的 `false` 是安全性质（页面持有轮询、画布句柄、未提交草稿），猜错方向的代价不对称 ——
 * 漏缓存只是重新取一次数，错缓存会留下一个一直在跑的实例。所以后台把 `缓存` 打开**不会**
 * 推翻源码的 `keepAlive: false`；反过来后台选「不缓存」一定生效。
 *
 * @param {string} path 当前路由路径（取末段 matched 记录的 path）
 * @param {unknown} component 当前路由挂载的组件（可能是 `defineAsyncComponent` 包装器）
 * @param {{ has: (path: string) => boolean }} noCachePaths 菜单装配算出的脏路径集合
 */
export function isCacheablePage(path, component, noCachePaths) {
  const target = String(path ?? '')
  const pageOption = component?.keepAlive ?? component?.type?.keepAlive
  if (pageOption === false) return false
  return !(noCachePaths?.has?.(target) ?? false)
}
