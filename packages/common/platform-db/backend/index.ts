/**
 * `@zjarlin/platform-db` 的后端入口：**连接原语**，不是 ORM，也不是 Cordis 服务。
 *
 * ## 这一层现在是什么
 *
 * 三样东西：驱动契约（`DbConnection` / `DbDriver` / `DbConnectOptions`）、
 * 两个方言的实现（pg / sql.js），以及文件落盘的注入端口。业务读写**不经过这里**。
 *
 * ## 为什么去掉了 `Db` 服务、`DB_CONNECTION` 与实体注册表
 *
 * 2026-12-05 之前本包是一个 Cordis 服务（`provide = 'db'`），手里有驱动同名栈、
 * 连接池和按 owner 分组的实体注册表。迁移到 ts-grm 之后这些都没有消费者了：
 *
 * ```
 * $ grep -rn "setEntities\|addEntities\|removeEntities\|entityNames\|DB_CONNECTION" \
 *     --include='*.ts' studio/packages backend-ts/src | grep -v platform-db/
 * （零命中，只剩注释里的历史说明）
 * $ grep -rn "ctx.db\b\|\.plugin(Db," --include='*.ts' studio/packages backend-ts/src \
 *     | grep -v platform-db/
 * （零命中）
 * ```
 *
 * 宿主 `backend-ts/src/app/assembly.ts` 里那句话说得最清楚：它 `ctx.provide('db', …)`
 * 顶的是一个**空壳**，真正的库访问端口是 `GRM_DB`（`@zjarlin/grm-db` 的 `Db`）。
 * 留着一个没人 `inject` 的服务只会让人以为「有一条 TypeORM 连接在用着」。
 *
 * 删掉之后本包只剩一个职责：**建表之前**那些阶段（Flyway 迁移、启动门禁、
 * 浏览器形态的内存库句柄）要一条能跑参数化 SQL 的连接，而那时还没有模型。
 *
 * 只转出**类型 + 两个驱动值**：契约里没有运行时逻辑，`export type` 保证 Bun 打包
 * 浏览器产物时不会因为它产生一次运行时 import。
 */

export type {
  DbConnectOptions,
  DbConnection,
  DbDriver,
  DbQueryResult,
  DbSession,
  SqliteFileReader,
  SqliteFileWriter,
  SqlJsDatabase,
  SqlJsModule,
  SqlJsStatement,
} from './contract.ts'

export { BUILTIN_DRIVERS, builtinDriver, postgresDriver, sqljsDriver } from './drivers/index.ts'
