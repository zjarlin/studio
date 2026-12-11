# @zjarlin/flyway-ts

可复用的数据库迁移与启动能力。包内提供 Flyway 兼容的迁移分析、PostgreSQL/sql.js 执行器，以及“迁移成功后才监听”的启动门禁。

## 职责边界

本包负责：

- 解析 `V<version>__<description>.sql` 与 `R__<description>.sql`；
- 校验迁移版本、checksum、missing/future/out-of-order 状态；
- 在 `flyway_schema_history` 中执行与记录 PostgreSQL 或 SQLite 迁移；
- 按调用方给的 `open` 步骤打开业务连接（连接实现由宿主提供）；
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
| `@zjarlin/flyway-ts` | 全部公共 API |
| `@zjarlin/flyway-ts/backend` | 全部后端公共 API |
| `/backend/flyway` | 文件名解析、版本比较、checksum、迁移分析与历史表 SQL |
| `/backend/postgres` | `migratePostgres` 与最小 `pg` 连接契约 |
| `/backend/sqlite` | `migrateSqlite`、sql.js 适配、导出与原子持久化 |
| `/backend/runtime` | `createMigrationRuntime` 与连接/迁移配置类型 |
| `/backend/startup` | 迁移/启动门禁 |
| `/backend/cli` | `migrate` / `status` 命令解析、派发与 JSON 输出 |
| `/backend/types` | 稳定迁移模型与结果类型 |
| `/backend/errors` | `FlywayError` |
| `/backend/sql` | `?` 占位符到当前方言的转换 |

原迁移测试使用的公共符号均从对应细粒度入口和根入口导出。

## 最小用法

```ts
import { createMigrationRuntime, startProductionResources } from '@zjarlin/flyway-ts'
import type { MigrationBundle } from '@zjarlin/flyway-ts/backend/types'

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
// 业务连接由宿主自己开（驱动表在 `@zjarlin/tgm-ext`）；本包只在迁移成功后
// 调用这个 `open` 回调，不 import 任何驱动。
const { connection, server } = await startProductionResources(
  migration,
  () => openBusinessConnection(),
  async (db) => startApplicationServer(db),
)
```

SQLite 迁移要求 `location` 指向可持久化的文件。迁移先写入临时文件并原子替换目标；业务连接随后由宿主的 `open` 回调打开。迁移运行时不接受没有 `location` 的 SQLite 配置 —— 那会让迁移落进一个进程结束即消失的内存库。

连接先于迁移、需要拿同一个对象做 prepare 的场景可用对象式门禁：

```ts
const { migration: result, server } = await startAfterMigrations({
  connect: () => openBusinessConnection(),
  // `migrate` 收的是 `connect()` 交出来的那个连接；本包不开自己的迁移连接。
  migrate: (db) => runMigrations(db),
  prepare: (db) => bootstrapBusinessState(db),
  listen: (db) => startApplicationServer(db),
})
```

`startProductionResources` 与 `startAfterMigrations` 的区别只有一处：前者**先用独立连接
跑迁移、再开业务连接**，后者先拿到连接再迁移。生产推荐前者 —— 业务池不该碰到半升级的库。

### 命令行入口

`@zjarlin/flyway-ts/backend/cli` 只负责 `migrate` / `status` 的参数校验、运行时派发与
JSON 输出。迁移集、连接参数和环境变量仍由宿主装配成 `MigrationRuntime` 后传入：

```ts
import { runMigrationCli } from '@zjarlin/flyway-ts/backend/cli'

await runMigrationCli(process.argv.slice(2), runtime, {
  usage: '用法：bun src/processes/cli.ts <migrate|status>',
})
```

这样宿主进程入口只剩装配代码，命令语义不会在多个宿主里各写一份。

## 生命周期与错误

1. `createMigrationRuntime(options, bundle)` 只创建运行时，不立即连接数据库。
2. `runtime.migrate()` 或 `runtime.status()` 每次使用独立迁移连接。
3. PostgreSQL 使用单会话事务；SQLite 使用 `BEGIN IMMEDIATE`，成功导出后才原子替换文件。
4. `startProductionResources` 在迁移成功后才调用宿主给的 `open` 回调。
5. `prepare` 在业务连接建立后、监听前执行。
6. 监听装配方获得业务连接并负责在服务器生命周期结束时关闭它。

迁移、checksum、missing/future、乱序和 SQL 执行错误统一保留为 `FlywayError`，原始错误通过消息进入结构化上下文。启动层不吞异常。

## 依赖

- `pg`：PostgreSQL 迁移执行的运行时 peer。
- `sql.js`：SQLite 迁移执行的运行时 peer。

本包**没有**运行期 `dependencies`：建表之前的迁移用自己的连接原语（`pg.Client` /
sql.js 文件），业务读写归 `@zjarlin/tgm-ext`。原先这里还提供
`openDatabaseConnection()` / `startDatabaseResources()` 两个「用平台驱动开业务连接」的
入口，2026-12-06 随 `platform-db` 一起删除 —— 驱动表只留 `tgm-ext` 的 `./postgres` 与
`./sqljs` 一份，宿主在启动门禁里自己 `openBusinessConnection()`，而不是让迁移包替它开
一条平行连接。

`pg` 与 `sql.js` 同时列在 `peerDependencies` 和 `devDependencies`，便于宿主明确提供运行时依赖并在包自身执行类型检查。

## 验证

```bash
cd studio/packages/common/infra-backend/flyway-ts
bun x tsc --noEmit -p tsconfig.json
bun test tests
```

本机（okm252，Bun 1.4.2）实测：`tsc` 退出码 0、零输出；`bun test tests`
**51 pass / 0 fail / 190 expect()**（4 文件）。`migratePostgres` 的真库用例需要显式给
`TS_PG_URL`（`postgresql://tst:tst@127.0.0.1:55432/tst`），不给时走 mock 连接。

真实数据库验收由消费宿主执行：PostgreSQL 至少验证空历史迁移、重复 migrate 为 0 条、checksum 冲突失败与回滚；SQLite 至少验证文件创建、迁移持久化、重复 migrate 为 0 条与失败回滚。纯函数测试不能替代这些数据库行为。
