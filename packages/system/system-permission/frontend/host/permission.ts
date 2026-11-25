/**
 * `@zjarlin/system-permission/gates` 的入口：把权限端口模块整体转导到
 * `@ui-kit/host/permission`。
 *
 * 端口模块必须跟着契约一起在 `ui-kit`：最低使用方是 `@ui-kit/components/high-level/auth` 与
 * `@ui-kit/host` 的 60+ 处导入，留在本包会让
 * `common/ui-kit → system/system-permission` 成为上行边（违反「common 不得反向依赖
 * system」`studio/packages/README.md`），并与另外四条上行边构成 9 包环
 * （见 `packages/common/ui-kit/shared/dict.ts` 的边明细与实测方法）。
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
} from '@zjarlin/ui-kit/host/permission'
