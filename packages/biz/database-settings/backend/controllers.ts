/**
 * 本包贡献的 Controller 清单（`@Single(ApiController)` 的登记入口）。
 *
 * 宿主对这个子路径做**副作用 import** 即可，见 `backend-ts/scripts/bundle-controllers.ts`。
 *
 * `ConnectionSettingsService` 是 `@Single()` + `@inject(GRM_DB)`，容器里永远有它；
 * 它内部那条可选端口（`DATABASE_DEPLOYMENT`）才决定本形态有没有这三条端点 ——
 * 没绑时 Controller 交出 `routeApp: undefined`，`routeAppsOf` 跳过。
 */
export { DatabaseSettingsController } from './controller/database-settings-controller.ts'
import { DatabaseSettingsController } from './controller/database-settings-controller.ts'
export { ConnectionSettingsService } from './service/connection-settings-service.ts'
export { DATABASE_DEPLOYMENT, readOverride, type DatabaseDeployment } from './deployment.ts'
export type {
  ConnectionSettingsDb,
  DatabaseConnectionAccount,
  DatabaseConnectionApi,
} from './model/connection-model.ts'

/**
 * 本包贡献的 Controller 的**运行时数组**。
 *
 * 注意「类在数组里」与「路由已挂上」是两件事：`routeApp` 由 `DATABASE_DEPLOYMENT`
 * 是否绑定决定，别用数组长度判断路由数量。
 */
export const CONTROLLERS = [DatabaseSettingsController]
