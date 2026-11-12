import { computed, shallowRef } from 'vue'
import { collectAccessiblePaths, collectNoCachePaths, type MenuRecord } from './catalog.mjs'

// 后端菜单决定可访问路由；null 表示尚未加载或不做裁剪。
const accessiblePaths = shallowRef<Set<string> | null>(null)
const noCachePaths = shallowRef<Set<string>>(new Set())

/**
 * 在途装配的计数（0 = 没有装配在跑）。
 *
 * 用计数而不是布尔：刷新导航可能被并发触发（布局挂载 + 菜单变更事件），
 * 先返回的那次不能把仍在进行的那次一起「收尾」，否则兜底路由会提前按真实 404 处理。
 * 首次装配之前的状态由 `accessiblePaths === null` 覆盖，不靠这个计数表达。
 */
const assemblyDepth = shallowRef(0)

export const getNoCachePaths = (): Set<string> => noCachePaths.value

export const applyMenuAccess = (
  menus: readonly MenuRecord[],
  availablePaths: Iterable<string>
): void => {
  const paths = collectAccessiblePaths(menus, availablePaths)
  accessiblePaths.value = paths
  noCachePaths.value = collectNoCachePaths(menus, availablePaths)
}

export const resetMenuAccess = (): void => {
  accessiblePaths.value = null
  noCachePaths.value = new Set()
  assemblyDepth.value = 0
}

export const beginMenuAssembly = (): void => {
  assemblyDepth.value += 1
}

/** 装配收尾：菜单路由已注册、当前地址已重新解析，兜底路由从这一刻起可以如实显示 404。 */
export const finishMenuAssembly = (): void => {
  assemblyDepth.value = Math.max(0, assemblyDepth.value - 1)
}

/**
 * 菜单是否还没装配完。
 *
 * 菜单路由是运行期 `installMenuRoutes()` 注入的：直接打开深层地址（`#/iot/device`、
 * 刷新、从聊天/邮件点进来的链接）时首帧必然先命中 `/:pathMatch(.*)*` 兜底路由，
 * 此时「没有匹配路由」只说明路由还没注册，不代表页面不存在。
 * 兜底页据此区分两种情况：装配中显示加载态，装配完成后才允许显示 404；
 * 否则冷启动会先把「页面未找到」摆在用户面前 2.5～9 秒（菜单接口是串行的：
 * profile → 权限 → 元数据同步 → 权限重取 → 字典），之后才跳回真实页面。
 */
export const menuAccessPending = computed(
  () => assemblyDepth.value > 0 || accessiblePaths.value === null
)

// 登录页、壳入口、个人中心和 404 兜底不依赖菜单授权。
const ALWAYS_ALLOWED = new Set(['/login', '/', '/user/profile'])

export const isPathAccessible = (path: string): boolean => {
  if (ALWAYS_ALLOWED.has(path) || path === '/:pathMatch(.*)*') return true
  return accessiblePaths.value === null || accessiblePaths.value.has(path)
}
