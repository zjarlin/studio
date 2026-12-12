/**
 * 数据库连接设置的**后端半边**出口。
 *
 * `exports['./backend/connection']` 指向本文件；宿主入口、CLI、worker 与用例都按这一个
 * 路径取「部署事实」与三条端点的实现，不逐个引用内部文件。
 */
export {
  ConnectionSettingsService,
  readOverride,
} from './connection-settings-service.ts'
export {
  DATABASE_DEPLOYMENT,
  type DatabaseDeployment,
} from './deployment.ts'
export type {
  ConnectionSettingsDb,
  DatabaseConnectionAccount,
  DatabaseConnectionApi,
} from './connection-model.ts'
export { describeConnection, parseConnection } from './connection-policy.ts'
export {
  businessConnectOptions,
  createDatabaseDeployment,
  createDatabaseMigrationRuntime,
  grmDriverOf,
  openBusinessDatabaseConnection,
  resolveDatabaseConfiguration,
  type DatabaseRuntimeOptions,
  type DatabaseStartupFacts,
} from './deployment-runtime.ts'
export { databaseConnectionHttpPlugin } from './route.ts'
export { DatabaseConnectionController } from './database-connection-controller.ts'
export { CONTROLLERS } from './controllers.ts'
