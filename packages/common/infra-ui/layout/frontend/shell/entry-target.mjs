// 「进站先落到哪一页」的纯函数：壳的选法（`meta.layout`）与它是两件事。
//
// 入口门 `/` 不自己渲染内容，它等菜单装配完再改写地址。改写目标有两类候选：
//   - 授权菜单里的首页（`ApplicationHome`，桌面是驾驶舱 / 组态首页）；
//   - 移动首页 `/m/home`（`defineOptions({ layout: 'mobile' })` 的单列页 + 底部导航）。
//
// 以前这里只有第一类，于是手机上打开 `localhost:5173` 会进到「后台外框收成抽屉」的
// 桌面首页 —— 壳按 `meta.layout` 选得没错，但那一页本来就是给宽屏排的。设备形态
// （视口断点）不该决定「这一页长什么样」，却应该决定「进站先看哪一页」：两者都在
// 入口门这一处发生，判据写在这里，测试可以逐条钉住，不必开浏览器。

export const MOBILE_HOME_PATH = '/m/home'

/**
 * 入口门的目标地址。
 *
 * @param {object} input
 * @param {boolean} input.isMobile 当前视口是否窄屏（`viewport.ts` 的同一个断点）
 * @param {string | null | undefined} input.homePath 授权菜单里的首页路径（`homePage.path`）
 * @param {boolean} input.canOpenMobileHome 授权里有没有移动首页（`isPathAccessible('/m/home')`）
 * @param {string} [input.mobileHomePath] 移动首页路径，默认 `/m/home`
 * @returns {string} 永远是一个可 `replace` 的应用内路径
 */
export function entryTargetOf({
  isMobile,
  homePath,
  canOpenMobileHome,
  mobileHomePath = MOBILE_HOME_PATH
}) {
  // 窄屏优先移动首页：它是为单列排的，而桌面首页在窄屏只是「抽屉 + 一屏驾驶舱」。
  // 没有移动首页（未装 mobile-ui / 该角色没授权）就退回授权菜单的首页 —— 不能因为
  // 「你在手机上」就把人送进一个 404。
  if (isMobile && canOpenMobileHome) return mobileHomePath
  const home = String(homePath ?? '')
  // 空串与 `/` 都不是可落点：`/` 是入口门自己，`replace('/')` 会变成原地不动的循环。
  if (home !== '' && home !== '/') return home
  // 没有 ApplicationHome 菜单（该角色无首页）：退到个人中心，与 API 不可用时的兜底一致。
  return '/user/profile'
}
