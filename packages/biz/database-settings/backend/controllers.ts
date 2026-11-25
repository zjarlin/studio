/**
 * 本包贡献的 Controller 清单（`@Single(ApiController)` 的登记入口）。
 *
 * 宿主对这个子路径做**副作用 import** 即可，见 `backend-ts/scripts/bundle-controllers.ts`。
 *
 * 这个 Controller 的依赖由宿主 `bindInstance(DATABASE_SETTINGS_DEPENDENCIES, …)`
 * 提供，**不绑就不贡献路由**（见 `controller/database-settings-controller.ts`）。
 */
export { DatabaseSettingsController } from './controller/database-settings-controller.ts'
import { DatabaseSettingsController } from './controller/database-settings-controller.ts'
export { DATABASE_SETTINGS_DEPENDENCIES, type DatabaseConnectionDependencies } from './dependencies.ts'

/**
 * 本包贡献的 Controller 的**运行时数组**。
 *
 * 注意 `DatabaseSettingsController` 会被导入，但它的 `routeApp` 依赖宿主绑定
 * `DATABASE_SETTINGS_DEPENDENCIES` —— 没绑时是 `undefined`，`routeAppsOf` 跳过。
 * 所以「类在数组里」与「路由已挂上」是两件事，别用数组长度判断路由数量。
 */
export const CONTROLLERS = [DatabaseSettingsController]
