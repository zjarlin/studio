# @zjarlin/system-database

可复用的数据库迁移与启动能力。包内提供 Flyway 兼容的迁移分析、PostgreSQL/sql.js 执行器、`@zjarlin/platform-db` 业务连接装配，以及“迁移成功后才监听”的启动门禁。

## 职责边界

本包负责：

- 解析 `V<version>__<description>.sql` 与 `R__<description>.sql`；
- 校验迁移版本、checksum、missing/future/out-of-order 状态；
- 在 `flyway_schema_history` 中执行与记录 PostgreSQL 或 SQLite 迁移；
- 打开 `@zjarlin/platform-db` 提供的业务连接；
- 把迁移、业务连接、准备步骤与 HTTP 监听按固定顺序串行。

本包不负责：

- 从目录发现迁移文件或定义应用的迁移 bundle；
- 读取应用环境变量；
- 持有应用配置对象；
- 创建 HTTP 服务器；
- 关闭由监听装配方接管的业务连接。

迁移集合由宿主显式构建为 `MigrationBundle`。单一文件、目录扫描、打包器 `import.meta.glob`、数据库内置迁移等加载策略都应留在各自宿主中。

## 公共入口

| 入口 | 内容 |
| --- | --- |
| `@zjarlin/system-database` | 全部公共 API |
| `@zjarlin/system-database/backend` | 全部后端公共 API |
| `/backend/flyway` | 文件名解析、版本比较、checksum、迁移分析与历史表 SQL |
| `/backend/postgres` | `migratePostgres` 与最小 `pg` 连接契约 |
| `/backend/sqlite` | `migrateSqlite`、sql.js 适配、导出与原子持久化 |
| `/backend/runtime` | `createMigrationRuntime`、`openDatabaseConnection` 与配置类型 |
| `/backend/startup` | 迁移/启动门禁 |
| `/backend/types` | 稳定迁移模型与结果类型 |
| `/backend/errors` | `FlywayError` |
| `/backend/sql` | `?` 占位符到当前方言的转换 |

原迁移测试使用的公共符号均从对应细粒度入口和根入口导出。

## 最小用法

```ts
import {
  createMigrationRuntime,
  openDatabaseConnection,
  startProductionResources,
} from '@zjarlin/system-database'
import type { MigrationBundle } from '@zjarlin/system-database/backend/types'

const bundle: MigrationBundle = await defineApplicationMigrations()

const options = {
  database: 'postgres' as const,
  host: 'database.internal',
  port: 5432,
  databaseName: 'application',
  username: 'application',
  password: readSecret(),
  migration: {
    schema: 'application',
    outOfOrder: false,
    ignoreMissing: false,
  },
}

const migration = createMigrationRuntime(options, bundle)
const { connection, server } = await startProductionResources(
  migration,
  () => openDatabaseConnection(options),
  async (db) => startApplicationServer(db),
)
```

SQLite 迁移要求 `location` 指向可持久化的文件。迁移先写入临时文件并原子替换目标；业务连接随后由 `openDatabaseConnection` 打开。若省略 `location`，业务连接可以创建纯内存数据库，但迁移运行时不会接受这种配置。

服务端资源可改用一体化门禁：

```ts
const resources = await startDatabaseResources({
  migration: options,
  bundle,
  prepare: async (db) => bootstrapBusinessState(db),
  listen: async (db) => startApplicationServer(db),
})
```

## 生命周期与错误

1. `createMigrationRuntime(options, bundle)` 只创建运行时，不立即连接数据库。
2. `runtime.migrate()` 或 `runtime.status()` 每次使用独立迁移连接。
3. PostgreSQL 使用单会话事务；SQLite 使用 `BEGIN IMMEDIATE`，成功导出后才原子替换文件。
4. `startProductionResources` 在迁移成功后才调用 `openDatabaseConnection`。
5. `prepare` 在业务连接建立后、监听前执行。
6. 监听装配方获得业务连接并负责在服务器生命周期结束时关闭它。

迁移、checksum、missing/future、乱序和 SQL 执行错误统一保留为 `FlywayError`，原始错误通过消息进入结构化上下文。启动层不吞异常。

## 依赖

- `@zjarlin/platform-db`：运行时 workspace 依赖，提供 `postgres` 与 `sqljs` 驱动。
- `pg`：PostgreSQL 迁移与平台 PostgreSQL 驱动使用的运行时 peer。
- `sql.js`：SQLite 迁移与平台 sql.js 驱动使用的运行时 peer。

`pg` 与 `sql.js` 同时列在 `peerDependencies` 和 `devDependencies`，便于宿主明确提供运行时依赖并在包自身执行类型检查。

## 验证

本包测试需要 Bun 与容器内的 PostgreSQL / sql.js（本机没装 bun，`backend-ts/node_modules` 也未安装），在 182 的工作区执行：

```bash
docker exec ts-bun-dev sh -c 'cd /w/studio/packages/system/system-database && bun x tsc --noEmit -p tsconfig.json'
docker exec ts-bun-dev sh -c 'cd /w/studio/packages/system/system-database && bun test tests'
```

真实数据库验收由消费宿主执行：PostgreSQL 至少验证空历史迁移、重复 migrate 为 0 条、checksum 冲突失败与回滚；SQLite 至少验证文件创建、迁移持久化、重复 migrate 为 0 条与失败回滚。纯函数测试不能替代这些数据库行为。
