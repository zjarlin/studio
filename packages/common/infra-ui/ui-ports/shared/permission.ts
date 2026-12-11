import type { Token } from '@zjarlin/cordis-ext/resolver'

/**
 * 宿主权限端口。
 *
 * 判定函数本身是同步的：它在渲染 / 计算属性里被调用时会读到宿主会话的响应式状态
 * （会话是 `shallowRef`），所以权限刷新后模板会重新求值。
 *
 * ## 为什么契约在 `ui-ports/shared`
 *
 * 最低使用方是 `@zjarlin/ui-ports/host`（`checkPermi` / `checkRole` / `allows` /
 * `usePermission`），而 `@zjarlin/ui-compose/auth` 与 60 个页面都从 `@zjarlin/ui-ports/host`
 * 取。契约留在 `system-permission/shared` 会让
 * `common → system/system-permission` 成为上行边（违反「common 不得反向依赖
 * system」），并曾参与同一个多包环（字典那一支已整块搬到 `@zjarlin/system-dict-ui`）。
 * `@zjarlin/system-permission/shared` 仍按原名 re-export。
 *
 * 判定**规则**（通配符、`demo()` 短路）不在这里，也不在 `system-permission`：
 * 它被 `system-permission`（绑端口）与 `system-auth`（用会话构造判定）同时使用，
 * 放在任一方都会让两者成环，所以下沉到零依赖的
 * `@zjarlin/ui-foundation/value/permission`，本文件只转导。
 */
export const HOST_PERMISSION: Token<HostPermissionPort> = Symbol.for('host:permission')

export {
  createPermissionChecks,
  type PermissionCheck,
  type PermissionChecks,
  type PermissionSnapshot
} from '@zjarlin/ui-foundation/value/permission'

import type { PermissionCheck } from '@zjarlin/ui-foundation/value/permission'

export interface HostPermissionPort {
  checkPermi: PermissionCheck
  checkRole: PermissionCheck
}
