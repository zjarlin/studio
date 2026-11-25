import type { ServiceToken } from '@zjarlin/cordis-ext/backend'
import type { DatabaseConnectionDependencies } from './controller/database-settings-controller.ts'

/**
 * 数据库连接设置三条端点的依赖包（`settings` + `ownerTenant` + `accounts`）。
 *
 * 由宿主在**服务端入口**绑定；不绑就意味着「这个形态不提供该功能」
 * （浏览器形态与契约夹具都不给，因为 `ConnectionSettingsService` 要 `node:fs`）。
 *
 * `Symbol.for` 而不是 `Symbol()`：同一进程多次 import 必须是同一个值，
 * 否则症状是「宿主绑了、Controller 却解析不到」。
 */
export const DATABASE_SETTINGS_DEPENDENCIES: ServiceToken<DatabaseConnectionDependencies> =
  Symbol.for('zjarlin.database-settings.dependencies') as ServiceToken<DatabaseConnectionDependencies>

export type { DatabaseConnectionDependencies }
