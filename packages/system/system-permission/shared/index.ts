/**
 * 权限契约（`HOST_PERMISSION` / `HostPermissionPort` / `createPermissionChecks`）的
 * **唯一实现**在 `@zjarlin/ui-kit/shared/permission`：最低使用方是 `@ui-kit/host`
 * （`checkPermi` / `checkRole` / `allows` / `usePermission`）与
 * `@ui-kit/components/high-level/auth`，60+ 处页面从那里取。留在本包会让
 * `common/ui-kit → system/system-permission` 成为上行边（违反「common 不得反向依赖
 * system」`studio/packages/README.md`），并与另外四条上行边构成 9 包环
 * （plugin-market ↔ ui-kit ↔ system-dict ↔ system-permission ↔ system-user ↔
 * runtime-crud ↔ online-openapi ↔ layout ↔ system-post）。
 *
 * 这里只做具名转导：既存 `@zjarlin/system-permission/shared` 的 30+ 处 import
 * 逐字不变，绑定实现（`cordis-plugin`）也仍然在本包。
 */
export {
  HOST_PERMISSION,
  createPermissionChecks,
  type HostPermissionPort,
  type PermissionCheck,
  type PermissionSnapshot
} from '@zjarlin/ui-kit/shared/permission'
