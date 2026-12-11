# flyway-ts 维护与使用指南

## 适用场景与职责

`@zjarlin/flyway-ts` 是 studio 的通用迁移引擎和数据库启动装配包。适用于所有需要 Flyway 兼容版本迁移、PostgreSQL/sql.js 双后端以及“迁移先于监听”顺序的 TypeScript 宿主。

它不拥有应用迁移文件、环境变量、配置中心、HTTP 服务器或业务初始化。调用方必须显式提供 `MigrationBundle` 和 `MigrationRuntimeOptions`。

## 真实入口

- 源码根：`backend/index.ts`
- 迁移算法：`backend/flyway.ts`
- PostgreSQL：`backend/postgres.ts`
- SQLite/sql.js：`backend/sqlite.ts`
- 中性运行时：`backend/runtime.ts`
- 启动门禁：`backend/startup.ts`
- 命令行派发：`backend/cli.ts`
- 公共模型：`backend/types.ts`
- 测试：`tests/database/*.test.ts`

包内消费使用包名与公开子路径，例如：

```ts
import { checksumFlyway, parseMigrationFilename } from '@zjarlin/flyway-ts/backend/flyway'
import { createMigrationRuntime } from '@zjarlin/flyway-ts/backend/runtime'
import { startProductionResources } from '@zjarlin/flyway-ts/backend/startup'
```

不要在宿主源码中复制这些算法，也不要跨包引用 `backend-ts/src/**` 或包内深层相对路径；`Env` → 中性参数的适配在
`@zjarlin/config-center/backend/connection`，驱动与开连接在 `@zjarlin/tgm-ext`。

## 公共 API

- `createMigrationRuntime(options, bundle)`：创建可重复调用的迁移通道。
- `startProductionResources(migration, open, listen, prepare?)`：迁移 → 连接 → prepare → listen 的通用门禁。
- `startAfterMigrations(plan)` / `runMigrationsBeforeListen(migrate, listen)`：同一门禁的另两种形状（`plan` 对象式、两步式）。
- `migratePostgres(...)` / `migrateSqlite(...)`：方言执行器。
- `analyzeMigrations(...)`、`validateMigrationBundle(...)`、`checksumFlyway(...)`：分析与校验纯函数。
- `runMigrationCli(args, runtime, options?)`：`migrate` / `status` 命令解析、派发与 JSON 输出；宿主只装配 `MigrationRuntime`。

连接**不是**本包开的：`startProductionResources` 的第一个动作之后就把控制权交给调用方的
`open()` 回调，本包既不 import 宿主驱动表，也不持有业务连接。

完整示例见 [README.md](README.md)。

## 配置与运行依赖

`MigrationRuntimeOptions` 用 `database: 'postgres' | 'sqlite'` 区分迁移方言。PostgreSQL 可提供 `url` 或拆分字段；SQLite 迁移必须提供 `location`。迁移策略集中在 `migration`：`schema`、`table`、`outOfOrder`、`ignoreMissing`、`installedBy`。

迁移方言与驱动名的映射只有一份，在 `backend/runtime.ts`：`sqlite` 走 sql.js，`postgres` 走 `pg`。业务连接不归本包开 —— 见下。

本包没有运行期 `dependencies`。`pg` 和 `sql.js` 是 peer/dev 依赖，由消费宿主提供。

**业务连接不归本包**：2026-12-06 删掉了 `openDatabaseConnection()` /
`startDatabaseResources()`，因为它们是「第二套驱动表」。现在驱动表只有一份，在
`@zjarlin/tgm-ext` 的 `./postgres` 与 `./sqljs` 两个出口，方言 → 驱动名只有
`./drivers` 的 `grmDriverOf()` 一处；Node 形态的开连接在 `./node-connection`，由
`@zjarlin/config-center/backend/connection` 用 `Env` 摊平后调用。
本包只提供 `startProductionResources()` 这类**接收 `open` 回调**的门禁编排。

迁移侧的方言映射仍在本包内（`backend/runtime.ts`：`sqlite` → sql.js、`postgres` →
`pg.Client`），那是**建表之前**自己的连接，与业务驱动表不共用也不应该共用：`Db` 是
「模型注册表 + ts-grm 客户端」的服务，而迁移发生在任何模型存在之前。两边共享的只是
方言与占位符的**判据**（`@zjarlin/tgm-ext/shared` 的 `DB_DIALECTS` /
`toDialectPlaceholders`），不是实现。

## 生命周期与错误

每次 `migrate()` / `status()` 都独立打开迁移连接并关闭。PostgreSQL 在事务内执行脚本与历史写入；SQLite 在成功事务后原子写回文件。启动门禁只在迁移成功后打开业务连接，业务连接的关闭责任属于监听装配方。

所有迁移异常应保留为 `FlywayError` 或原始数据库异常，并通过启动层向调用方冒泡。禁止静默忽略 migration、checksum、missing/future 或回滚失败。

## 验证

```bash
cd studio/packages/common/infra-backend/flyway-ts
bun x tsc --noEmit -p tsconfig.json
bun test tests
```

本机（okm252，Bun 1.4.2）实测：`tsc` 退出码 0、零输出；`bun test tests`
**51 pass / 0 fail / 190 expect()**（4 文件，35.00ms）。

`migratePostgres` 的真库用例需要显式给 `TS_PG_URL`（本机 `pg-tst-252` 是
`postgresql://tst:tst@127.0.0.1:55432/tst`）；不给时走 mock 连接，只验次序与 SQL 形状。

行为验收需覆盖 PostgreSQL 与 SQLite 的真实迁移及失败回滚；纯 mock 测试不能替代数据库集成验证。
