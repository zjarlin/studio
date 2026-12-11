/**
 * 本包贡献的 Controller 清单（`@Single(ApiController)` 的登记入口）。
 *
 * 宿主对这个子路径做**副作用 import** 即可，见 `backend-ts/scripts/bundle-controllers.ts`。
 * 四个 Controller 的服务依赖全部是 `@Single()` + `@inject(GRM_DB)`；
 * `MenuController` 另外要 `MENU_CATALOG_LOCK`（`DatabaseMenuCatalogLock` 以
 * `@Single(MENU_CATALOG_LOCK)` + `@inject(GRM_DB)` 登记）。
 */
// 注册服务不是 Controller，但它登记的 `@Single(RegistrationProvider)` 必须在
// `AuthController` 构造之前求值 —— 后者在构造期 `getServiceOptional(RegistrationProvider)`
// 现取。宿主的生成物只 import 本文件（`./controllers`），所以这条 import 是
// 「注册端口真的被登记」的唯一入口；放进 `CONTROLLERS` 数组则会让 `getAll(ApiController)`
// 把它当成路由宿主。
import './service/user-registration.ts'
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
