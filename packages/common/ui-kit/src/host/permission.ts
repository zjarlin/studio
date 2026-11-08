/**
 * 宿主权限端口。
 *
 * 页面包不得 import 应用壳的 `@/utils/permission` 或 `vue-router` 的权限守卫；
 * 宿主在启动时注入自己的 `checkPermi` / `checkRole`。
 */
type PermissionCheck = (values: string[]) => boolean

let checkPermission: PermissionCheck = () => true
let checkRoleFn: PermissionCheck = () => true

export function configureHostPermission(options: {
  checkPermi: PermissionCheck
  checkRole: PermissionCheck
}): void {
  checkPermission = options.checkPermi
  checkRoleFn = options.checkRole
}

export const checkPermi = (values: string[]): boolean => checkPermission(values)

export const checkRole = (values: string[]): boolean => checkRoleFn(values)
