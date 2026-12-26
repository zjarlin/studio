/**
 * `@zjarlin/system-permission/gates` 的入口：把权限端口模块整体转导到
 * `@zjarlin/ui-ports/host/permission`。
 *
 * 端口模块必须跟着契约一起在 `@zjarlin/ui-ports`：最低使用方是 `@zjarlin/ui-compose/auth` 与
 * 60+ 个页面从 `@zjarlin/ui-ports/host` 取判定。留在本包会让
 * `common → system/system-permission` 成为上行边（违反「common 不得反向依赖
 * system」`studio/packages/README.md`）。
 *
 * 本文件只保留「同名入口」这一件事：既存 `@zjarlin/system-permission/gates` 的导入
 * 逐字不变，绑定实现（`cordis-plugin`）也仍然从本包注入 `HOST_PERMISSION`。
 */
export {
  checkPermi,
  checkRole,
  allows,
  usePermission,
  useRole,
  type HostPermissionPort,
  type PermissionGate,
  type PermissionHooks,
  type PermissionValues
} from '@zjarlin/ui-ports/host/permission'
