# system-database 维护与使用指南

## 适用场景与职责

`@zjarlin/system-database` 是 studio 的通用迁移引擎和数据库启动装配包。适用于所有需要 Flyway 兼容版本迁移、PostgreSQL/sql.js 双后端以及“迁移先于监听”顺序的 TypeScript 宿主。

它不拥有应用迁移文件、环境变量、配置中心、HTTP 服务器或业务初始化。调用方必须显式提供 `MigrationBundle` 和 `MigrationRuntimeOptions`。

## 真实入口

- 源码根：`backend/index.ts`
- 迁移算法：`backend/flyway.ts`
- PostgreSQL：`backend/postgres.ts`
- SQLite/sql.js：`backend/sqlite.ts`
- 中性运行时：`backend/runtime.ts`
- 启动门禁：`backend/startup.ts`
- 公共模型：`backend/types.ts`
- 测试：`tests/database/*.test.ts`

包内消费使用包名与公开子路径，例如：

```ts
import { checksumFlyway, parseMigrationFilename } from '@zjarlin/system-database/backend/flyway'
import { createMigrationRuntime, openDatabaseConnection } from '@zjarlin/system-database/backend/runtime'
import { startDatabaseResources } from '@zjarlin/system-database/backend/startup'
```

不要在宿主源码中复制这些算法，也不要跨包引用 `backend-ts/src/database` 或包内深层相对路径。

## 公共 API

- `createMigrationRuntime(options, bundle)`：创建可重复调用的迁移通道。
- `openDatabaseConnection(options)`：用 `@zjarlin/platform-db/drivers` 打开业务连接。
- `startProductionResources(...)`：迁移、连接、prepare、listen 的通用门禁。
- `startDatabaseResources(options)`：基于 platform-db 的一体化启动门禁。
- `migratePostgres(...)` / `migrateSqlite(...)`：方言执行器。
- `analyzeMigrations(...)`、`validateMigrationBundle(...)`、`checksumFlyway(...)`：分析与校验纯函数。

完整示例见 [README.md](README.md)。

## 配置与运行依赖

`MigrationRuntimeOptions` 用 `database: 'postgres' | 'sqlite'` 区分迁移方言。PostgreSQL 可提供 `url` 或拆分字段；SQLite 迁移必须提供 `location`。迁移策略集中在 `migration`：`schema`、`table`、`outOfOrder`、`ignoreMissing`、`installedBy`。

平台驱动名称与迁移方言不同：迁移方言 `sqlite` 映射到 `@zjarlin/platform-db/drivers` 的 `sqljsDriver`。需要自定义驱动时传入 `driver`。

运行时依赖 `@zjarlin/platform-db`。`pg` 和 `sql.js` 是 peer/dev 依赖，由消费宿主提供并与 platform-db 保持一致。

## 生命周期与错误

每次 `migrate()` / `status()` 都独立打开迁移连接并关闭。PostgreSQL 在事务内执行脚本与历史写入；SQLite 在成功事务后原子写回文件。启动门禁只在迁移成功后打开业务连接，业务连接的关闭责任属于监听装配方。

所有迁移异常应保留为 `FlywayError` 或原始数据库异常，并通过启动层向调用方冒泡。禁止静默忽略 migration、checksum、missing/future 或回滚失败。

## 验证

本包测试需要 Bun 与容器内的 PostgreSQL / sql.js（本机没装 bun），在 182 执行：

```bash
docker exec ts-bun-dev sh -c 'cd /w/studio/packages/system/system-database && bun x tsc --noEmit -p tsconfig.json'
docker exec ts-bun-dev sh -c 'cd /w/studio/packages/system/system-database && bun test tests'
```

行为验收需覆盖 PostgreSQL 与 SQLite 的真实迁移及失败回滚；纯 mock 测试不能替代数据库集成验证。
