/** 路由位置里本规则关心的那一项：命中的路由记录列表。 */
interface RouteMatchLike {
  matched?: readonly unknown[]
}

/**
 * 当前地址的解析是否已经过期（过期的唯一正确处置是 `router.replace(current.fullPath)`）。
 *
 * 未过期还去 replace，同址导航会被 vue-router 判成 duplicated，
 * 并取消当时正在进行的那次导航（登录回跳就死在这里）。
 */
export function needsRouteRefresh(
  current: RouteMatchLike | null | undefined,
  resolved: RouteMatchLike | null | undefined
): boolean
