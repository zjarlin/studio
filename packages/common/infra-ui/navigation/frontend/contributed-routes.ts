import type { RouteRecordRaw } from 'vue-router'

/**
 * 业务包在宿主路由表里贡献的固定路由（登录、个人中心这类不属于菜单的页面）。
 *
 * 为什么是「模块级登记表」而不是 `HOST_ROUTER` 端口：宿主路由实例在模块求值期
 * 就 `createRouter()` 了，那时 DI 容器还没建。功能包的 `./di` 被真实注册模块
 * 静态 import，先于路由模块求值；登记表因此能在 `baseRoutes` 组装前就绪。
 *
 * 只接受 `RouteRecordRaw`，权限裁剪与未命中回退仍由宿主守卫统一处理；
 * 贡献方不能借此绕开 `/login`、`/` 这些宿主保留路径。
 */
const routes = new Map<string, RouteRecordRaw>()

const reserved = new Set(['/', '/m'])

export function contributeHostRoutes(...records: readonly RouteRecordRaw[]): void {
  for (const record of records) {
    if (reserved.has(record.path)) {
      throw new Error(`宿主保留路由不能被功能包覆盖：${record.path}`)
    }
    routes.set(record.path, record)
  }
}

/** 当前登记的路由；宿主在组装 `baseRoutes` 时铺在兜底路由之前。 */
export function hostContributedRoutes(): RouteRecordRaw[] {
  return [...routes.values()]
}
