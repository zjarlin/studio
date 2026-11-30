// 「装完菜单路由后，当前地址还需不需要重新解析一次」的纯规则。
//
// 为什么单独成文：这条判断原来隐含在 `refreshNavigation()` 里的一句
// `await router.replace(current.fullPath)` 中 —— 它**无条件**执行，于是同址时
// vue-router 判成 `duplicated`（一次什么都不做的空导航），而这次空导航会**取消**
// 当时正在进行的那次导航（`isSameRouteLocation` 判定在 `beforeEach` 之前，
// 新的 push/replace 一进来就把 pendingLocation 覆盖掉）。
//
// 线上症状（2026-11-28 实测，本地与生产都复现）：
//   1. 登录表单 `await login()` 成功后 `router.replace('/')` 发起回跳；
//   2. 同一时刻 `sessionRevision` 变化触发 `refreshNavigation()`，
//      `loadProfile()` 命中缓存立刻返回，装完路由后 `replace(current.fullPath)`
//      —— 而 current 仍是 `/login`（回跳那次导航还没落地）；
//   3. 回跳被 cancel（`type=8`），`replace('/login')` 自己又因同址被判 duplicated（`type=16`）；
//   4. 结果：**登录成功，页面停在登录页不动**，控制台没有任何报错。
//
// 判据：把当前地址重新解析一遍，若命中的路由记录（逐条同一性）与已生效的完全一致，
// 这次 replace 就只是空转 —— 除了制造竞态不会有任何效果，应当跳过。
// 反过来，菜单重装（`removeRoute` + `addRoute`）之后解析结果必然是新记录，
// 那时**必须**重新解析，否则页面还挂在旧记录上（`meta.titleKey`、`keepAlive` 都是旧的）。

/**
 * 当前地址的解析是否已经过期。
 *
 * @param {{ matched?: readonly unknown[] } | null | undefined} current
 *   已生效的路由位置（`router.currentRoute.value`）
 * @param {{ matched?: readonly unknown[] } | null | undefined} resolved
 *   同一地址此刻重新解析的结果（`router.resolve(current.fullPath)`）
 * @returns {boolean} true = 需要一次 replace 让 vue-router 重新解析
 */
export function needsRouteRefresh(current, resolved) {
  // 没有「当前地址」= 首帧还没落地，交给调用方的 `await router.isReady()`；这里按需要处理。
  if (!current || !resolved) return true
  const before = current.matched ?? []
  const after = resolved.matched ?? []
  if (before.length !== after.length) return true
  // 逐条比**记录本身**而不是路径：同路径重装后是新的记录对象，
  // 只比 path 会把「重装」误判成「没变」，页面于是保留旧的 meta 与组件。
  return after.some((record, index) => record !== before[index])
}
