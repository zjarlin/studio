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

/**
 * 装配失败的原因（空串 = 没有失败）。
 *
 * 兜底路由据此区分「页面不存在」和「菜单没取到」：后端重启窗口里一个 502
 * （`get-permission-info` / `profile/get` 任一失败）会让菜单为空，
 * 此时把兜底路由当成真 404 是错的 —— 用户看到的那个 404 其实是部署事故。
 */
const assemblyError = shallowRef('')

/**
 * 在途「装配 + 自动重试」的计数（0 = 没有重试窗口在跑）。
 *
 * 首次装配失败后还有几次重试机会（部署重启这类 502 一两次就好），
 * 这期间继续显示加载态，不能先闪一下错误态再去纠正 —— 用户看到的就是「页面报错」。
 * 用计数而不是布尔：刷新导航可能被并发触发（布局挂载 + 菜单变更事件），
 * 先成功的那次不能把仍在重试的那次一起结束，否则错误态/加载态会互相打断。
 */
const retryDepth = shallowRef(0)

export const menuAssemblyError = assemblyError

export const beginMenuRetries = (): void => {
  retryDepth.value += 1
}

/** 重试窗口结束。`failed` 为 true 表示确实没救回来，兜底路由才显示错误态。 */
export const endMenuRetries = (failed: boolean): void => {
  retryDepth.value = Math.max(0, retryDepth.value - 1)
  if (!failed && retryDepth.value === 0) assemblyError.value = ''
}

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
  assemblyError.value = ''
  retryDepth.value = 0
}

export const beginMenuAssembly = (): void => {
  assemblyDepth.value += 1
  // 新一轮装配开始：上一次的失败原因不能继续挂在页面上。
  assemblyError.value = ''
}

/** 装配收尾：菜单路由已注册、当前地址已重新解析，兜底路由从这一刻起可以如实显示 404。 */
export const finishMenuAssembly = (): void => {
  assemblyDepth.value = Math.max(0, assemblyDepth.value - 1)
}

/** 装配彻底失败（自动重试也没救回来）：兜底路由显示错误态 + 重试，而不是 404。 */
export const failMenuAssembly = (message: string): void => {
  assemblyError.value = message || ''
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
  () => retryDepth.value > 0 || assemblyDepth.value > 0 || accessiblePaths.value === null
)

// 登录页、壳入口、个人中心和 404 兜底不依赖菜单授权。
// `/m` 与 `/m/login` 只保留旧地址兼容（历史书签 / 二维码）；新的移动端目录地址由运行期
// 菜单配置决定（`MobileHome` 那一页装在哪就是哪），不在这里枚举。
const ALWAYS_ALLOWED = new Set(['/login', '/m/login', '/m', '/', '/user/profile'])

export const isPathAccessible = (path: string): boolean => {
  if (ALWAYS_ALLOWED.has(path) || path === '/:pathMatch(.*)*') return true
  // 菜单没取到时无从判断授权：放行（路由还没注册，最终落到兜底页的错误态），
  // 不能按空菜单把用户重定向走 —— 那样会把「加载失败」伪装成一次正常的跳转。
  if (assemblyError.value) return true
  return accessiblePaths.value === null || accessiblePaths.value.has(path)
}

export const isRetiredPath = (path: string): boolean =>
  !menuAccessPending.value && !assemblyError.value && !isPathAccessible(path)
