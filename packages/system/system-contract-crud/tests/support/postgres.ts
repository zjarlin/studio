/**
 * 用例夹具：一条**真 PostgreSQL** 连接 + 全部迁移 + `grm-db`。
 *
 * ## 为什么这里不用 sql.js
 *
 * 本包要复刻的是 18 个**已有模块**在 JVM（真 PostgreSQL）上的响应字节。三处判据
 * 在两种方言上不同，而它们恰好都在本包的输出里：
 *
 * | 判据 | PostgreSQL | sql.js |
 * | --- | --- | --- |
 * | `timestamp` 列 | 驱动交 `Date` | 交 TEXT |
 * | `jsonb` 列 | 驱动交**已解析的对象** | 交原文 |
 * | `boolean` 列 | 交 `true`/`false` | 交 `0`/`1` |
 *
 * 三条都被读侧与写侧各用了一次（写侧还要把 `jsonb` **序列化**回字符串才能入库）。
 * 用 sql.js 跑绿只证明「另一条分支也对」—— 而本包的目标是与 JVM 逐字节对齐，
 * 那条分支正好不在 JVM 上跑。
 *
 * sql.js 仍有一份用例（`contract-sqlite.test.ts`）：它守的是「另一条交付路径的
 * 写删事务也能回滚」，不是「与 JVM 对齐」。
 *
 * ## 连哪个库
 *
 * `pg-tst-252` 容器（`127.0.0.1:55432`，`tst/tst`，superuser + CREATEDB）。
 * 每次重建：迁移链里有 422 条 `ALTER` 与数据订正，在旧库上重跑测的是增量兼容，
 * 不是「全链可执行」。库名带 `contract_crud` 前缀，与别的用例库并存不互相踢。
 */
import { Context, type Fiber } from '@deepseek-ai/cordis'
import { Client } from 'pg'
import { DictData, LowcodeRuntimeContract, grmModelOf } from '@zjarlin/entity-model/backend'
import {
  Db,
  modelOfDescriptor,
  namingOverridesOfDescriptors,
  type NamingOverrides,
} from '@zjarlin/grm-db/backend'
import { postgresDriver } from '@zjarlin/grm-db/postgres'
import { migratePostgres } from '@zjarlin/system-database/backend'
import type { MigrationBundle } from '@zjarlin/system-database/backend/types'

const PG_ADMIN = 'postgres'
const PG_HOST = '127.0.0.1'
const PG_PORT = 55432
const PG_USER = 'tst'
const PG_PASSWORD = 'tst'

/**
 * 本包用例独占的库名。
 *
 * ## 为什么带进程号
 *
 * 每次 `openContractPostgres()` 都会 `drop database … with (force)`（迁移链要在
 * 空库上从头跑，见下面的说明）。当**两个进程**同时跑本包的用例（并行子任务、
 * 或者一边 `bun test` 一边 `bun test tests/contract-read.test.ts`）时，后到的那个
 * 的 `drop` 会把先到那个**正在用的连接**掐断 —— 症状是
 * `terminating connection due to administrator command`，而报错位置在迁移
 * 执行里，看上去像「迁移坏了」。
 *
 * 带上 `process.pid` 之后每个进程各用一库，互不干扰；`dispose()` 仍会各自删掉。
 * 需要固定库名（跨进程复用同一份已建好的库）时用 `WT_CONTRACT_DATABASE` 覆盖。
 */
export const CONTRACT_DATABASE =
  process.env.WT_CONTRACT_DATABASE ?? `wt_contract_crud_test_${process.pid}`

function clientOf(database: string): Client {
  return new Client({
    host: PG_HOST,
    port: PG_PORT,
    database,
    user: PG_USER,
    password: PG_PASSWORD,
    connectionTimeoutMillis: 5_000,
  })
}

/** 一条已装配的连接 + 回收函数。 */
export interface ContractDatabase {
  readonly db: Db
  readonly database: string
  dispose(): Promise<void>
}

/**
 * 建空库 → 跑全部 PG 迁移 → 装 `grm-db`。
 *
 * 顺序与 `backend-ts/tests/database/support/real-schema.ts` 逐字相同（那是宿主侧
 * 同一件事的既有实现），差别只有库名与「不传 naming」：本包的描述符由
 * `loadContractCrudCatalog()` 自己登记，命名策略要按**生产装配**那一套推。
 */
export async function openContractPostgres(
  bundle: MigrationBundle,
  options: { readonly database?: string; readonly naming?: NamingOverrides } = {},
): Promise<ContractDatabase> {
  const database = options.database ?? CONTRACT_DATABASE
  await recreate(database, bundle)
  const root = new Context()
  const fiber: Fiber = await root.plugin(Db, {
    driver: 'postgres',
    options: {
      host: PG_HOST,
      port: PG_PORT,
      database,
      user: PG_USER,
      password: PG_PASSWORD,
      max: 2,
      connectionTimeoutMillis: 5_000,
      statementTimeoutMillis: 20_000,
      // 命名策略必须**同时**覆盖静态实体与运行期契约描述符：前者给
      // `LowcodeRuntimeContract` / `DictData` 的列名例外（`SystemConfig` 那类），
      // 后者给 18 张契约表里所有「不按蛇形」的列。`namingOverridesOfDescriptors()`
      // 只报「与默认蛇形不一致」的那些，所以两份合并不冲突。
      naming: options.naming ?? STATIC_NAMING,
    },
  })
  const db = root.grmDb as unknown as Db
  // postgres 驱动不在根入口（静态 import `pg` 会让浏览器产物整片失败）。
  db.useDriver(postgresDriver)
  // ## 为什么夹具要建这两个模型（而不是只登记描述符）
  //
  // 本包的两条**外部读**都走 `db.queries()` —— 它工作在 `client().createQuery(model, …)`
  // 上，而那条端口只认**已注册的模型**（`modelNamed()`），不认描述符：
  //
  // | 读 | 表 | 端口 |
  // | --- | --- | --- |
  // | 契约本身（`grmContractSource`） | `lowcode_runtime_contract` | `queries()` |
  // | `_dictText` 翻译（`dictionaryOf`） | `system_dict_data` | `queries()` |
  //
  // 生产里这两张表由 `registerGrmModels()` 一并注册（它们都在 `SYSTEM_ENTITIES`），
  // 所以夹具也必须建同样的两个模型，否则第一条 `loadContractCrudCatalog()` 就报
  // `grm-db: 没有名为 "LowcodeRuntimeContract" 的模型。已注册 0 个`。
  // 建模型**先于** `ready()`：`ready()` 会拿当时的模型集合建一次过滤器快照。
  db.registerModels(CONTRACT_TEST_MODELS_OWNER, STATIC_MODELS)
  await db.ready()
  return {
    db,
    database,
    dispose: async () => {
      await fiber.dispose()
      await drop(database)
    },
  }
}

/**
 * 夹具注册的静态实体（契约表 + 字典表）。
 *
 * 与生产 `registerGrmModels()` 用**同一份声明**（`@zjarlin/entity-model` 的
 * `grmModelOf()`），不在夹具里手写列名 —— 手写会与声明漂移，而漂移的症状是
 * 「夹具绿、真应用 42703」。
 */
const STATIC_MODELS = [LowcodeRuntimeContract, DictData].map((entity) => modelOfDescriptor(grmModelOf(entity)))

/** 夹具的模型 owner（同一 owner 再注册是整组替换，用例之间不会翻倍）。 */
const CONTRACT_TEST_MODELS_OWNER = 'system-contract-crud-tests'

/** 两份静态实体推出来的命名覆盖（列名例外只有 `SystemConfig.key` 那一类，不在这里）。 */
const STATIC_NAMING: NamingOverrides = namingOverridesOfDescriptors(
  [LowcodeRuntimeContract, DictData].map((entity) => grmModelOf(entity)),
)

/** 只建库 + 跑迁移，**不装** `grm-db`（给「只查表结构」的用例用）。 */
export async function migrateContractDatabase(
  bundle: MigrationBundle,
  database = CONTRACT_DATABASE,
): Promise<void> {
  await recreate(database, bundle)
}

async function recreate(database: string, bundle: MigrationBundle): Promise<void> {
  const admin = clientOf(PG_ADMIN)
  await admin.connect()
  try {
    // `with (force)`：上一个用例失败时池可能没关干净，不带它会得到
    // `database "…" is being accessed by other users`。
    await admin.query(`drop database if exists ${database} with (force)`)
    await admin.query(`create database ${database}`)
  } finally {
    await admin.end()
  }
  const migration = clientOf(database)
  await migration.connect()
  try {
    await migratePostgres(migration, bundle, {})
  } finally {
    await migration.end()
  }
}

async function drop(database: string): Promise<void> {
  const admin = clientOf(PG_ADMIN)
  await admin.connect()
  try {
    await admin.query(`drop database if exists ${database} with (force)`)
  } finally {
    await admin.end()
  }
}

/** 底座装配能不能跑：`bundle` 由调用点从 `generated/migrations.bundle.ts` 取。 */
export const POSTGRES_CONNECTION = {
  host: PG_HOST,
  port: PG_PORT,
  user: PG_USER,
  password: PG_PASSWORD,
} as const
