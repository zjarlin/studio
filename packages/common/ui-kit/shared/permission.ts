import type { Token } from '@zjarlin/cordis-ext/resolver'

/**
 * 宿主权限端口。
 *
 * 判定函数本身是同步的：它在渲染 / 计算属性里被调用时会读到宿主会话的响应式状态
 * （会话是 `shallowRef`），所以权限刷新后模板会重新求值。
 *
 * ## 为什么契约在 `ui-kit/shared`
 *
 * 最低使用方是 `@ui-kit/host`（`checkPermi` / `checkRole` / `allows` /
 * `usePermission`），而 `@ui-kit/components/high-level/Auth` 与 60 个页面都从 `@ui-kit/host`
 * 取。契约留在 `system-permission/shared` 会让
 * `common/ui-kit → system/system-permission` 成为上行边（违反「common 不得反向依赖
 * system」），并参与 9 包环（见 `shared/dict.ts` 的边明细）。
 * `@zjarlin/system-permission/shared` 仍按原名 re-export。
 */
export const HOST_PERMISSION: Token<HostPermissionPort> = Symbol.for('host:permission')

export type PermissionCheck = (values: string[]) => boolean

export interface HostPermissionPort {
  checkPermi: PermissionCheck
  checkRole: PermissionCheck
}

export interface PermissionSnapshot {
  readonly permissions?: readonly string[]
  readonly roles?: readonly string[]
}

/**
 * 仅消费权限快照；同一策略可用于真实会话或无令牌的图元沙箱。
 *
 * `*:*:*` 与 `super_admin` 是通配：会话里出现它们时所有检查都放行。
 * `demo()` 为真时整体放行（演示数据没有真实令牌与角色）。
 */
export function createPermissionChecks(read: () => PermissionSnapshot, demo: () => boolean) {
  function matches(granted: readonly string[] | undefined, required: string[], wildcard: string) {
    return (
      Array.isArray(granted) &&
      (granted.includes(wildcard) || required.some((value) => granted.includes(value)))
    )
  }
  return {
    checkPermi: (values: string[]) => demo() || matches(read().permissions, values, '*:*:*'),
    checkRole: (values: string[]) => demo() || matches(read().roles, values, 'super_admin')
  }
}
