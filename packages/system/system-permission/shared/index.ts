/**
 * 权限契约（`HOST_PERMISSION` / `HostPermissionPort`）在 `@zjarlin/ui-kit/shared/permission`
 * —— 最低使用方是 `@ui-kit/host`（`checkPermi` / `checkRole` / `allows` / `usePermission`）
 * 与 `@ui-kit/components/high-level/auth`，60+ 处页面从那里取，所以契约必须跟着它们走
 * （`common` 不得反向依赖 `system`）。
 *
 * 判定**规则**（`createPermissionChecks`、通配符、快照形状）不在这里：它被本包
 * （绑定 `HOST_PERMISSION`）与 `@zjarlin/system-auth`（用会话构造判定）同时使用，
 * 放在任一方都会让两者成环，所以唯一实现在零依赖的
 * `@zjarlin/ui-foundation/value/permission`，这里按原名转导，既存 import 逐字不变。
 */
export { HOST_PERMISSION, type HostPermissionPort } from '@zjarlin/ui-kit/shared/permission'

export {
  createPermissionChecks,
  type PermissionCheck,
  type PermissionChecks,
  type PermissionSnapshot
} from '@zjarlin/ui-foundation/value/permission'
