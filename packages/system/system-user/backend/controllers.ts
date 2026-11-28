/**
 * 本包贡献的 Controller 清单（`@Single(ApiController)` 的登记入口）。
 *
 * 宿主对这个子路径做**副作用 import** 即可，见 `backend-ts/scripts/bundle-controllers.ts`。
 * 四个 Controller 的服务依赖全部是 `@Single()` + `@inject(GRM_DB)`；
 * `MenuController` 另外要 `MENU_CATALOG_LOCK`（宿主绑定成 `DatabaseMenuCatalogLock`）。
 */
export {
  DeptController,
  MenuController,
  PermissionController,
  RoleController,
  UserController,
  UserPreferenceController,
} from './controller/system-user-controllers.ts'
import {
  DeptController,
  MenuController,
  PermissionController,
  RoleController,
  UserController,
  UserPreferenceController,
} from './controller/system-user-controllers.ts'

/**
 * 本包贡献的 Controller 的**运行时数组**。
 *
 * 导出它而不是只写副作用 import，是为了让宿主的用例能真的把所有类都求值一遍
 * （`typeof X === 'function'`）。顺序不影响装载。
 */
export const CONTROLLERS = [
  DeptController,
  MenuController,
  PermissionController,
  RoleController,
  UserController,
  UserPreferenceController,
]
