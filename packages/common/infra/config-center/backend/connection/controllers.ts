/**
 * 本包贡献的数据库连接 Controller 清单。
 *
 * `exports['./controllers']` 指向这个文件（而不是包根再汇合一次）：`bundle-controllers.ts`
 * 按 `exports['./controllers']` 发现贡献者，配置中心的环境键值 CRUD 由 system-foundation
 * 提供、不在这里另注册一份。
 *
 * `ConnectionSettingsService` 是 `@Single()` + `@inject(GRM_DB)`，容器里永远有它；
 * 它内部那条可选端口（`DATABASE_DEPLOYMENT`）才决定本形态有没有这三条端点 ——
 * 没绑时 Controller 交出 `routeApp: undefined`，`routeAppsOf` 跳过。
 */
import { DatabaseConnectionController } from './database-connection-controller.ts'
import { ConfigCatalogController } from '../infra-config/catalog-controller.ts'

export { ConnectionSettingsService } from './connection-settings-service.ts'
export { DATABASE_DEPLOYMENT, readOverride, type DatabaseDeployment } from './deployment.ts'

/**
 * 本包贡献的 Controller 的**运行时数组**。
 *
 * 注意「类在数组里」与「路由已挂上」是两件事：`routeApp` 由 `DATABASE_DEPLOYMENT`
 * 是否绑定决定，别用数组长度判断路由数量。
 */
export const CONTROLLERS = [DatabaseConnectionController, ConfigCatalogController]
