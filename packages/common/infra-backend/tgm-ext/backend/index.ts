import { Context, Service } from '@deepseek-ai/cordis'
import { dsl, dto, EntityManager, type AnyModel } from '@ts-grm/core'
import { FilterManager } from '@ts-grm/sql'
import { createGlobalFilterManager, type GlobalFilterManager } from 'ts-grm-patches'
import { classifyDatabaseError, classifyDbWriteFailureOf } from './errors.ts'
import { namedResultOf } from './sql-client-extension.ts'
import { z } from 'zod'
import type {
  DbConnectOptions,
  DbConnection,
  Dialect,
  DbDriver,
  DbOpenContext,
  OrmSession,
  SqliteFileReader,
  SqliteFileWriter,
} from './contract.ts'
import type { SqlClient } from './contract.ts'
import { defaultDrivers } from './driver/defaults.ts'
import { createWriteExecutor, type WriteExecutor } from './write.ts'
import { createReadPort, readPortOfSession, type ReadPort } from './read.ts'
import { descriptorOfModelNamed, viewOfDescriptor, type ModelDescriptor } from './model.ts'
import { createQueryPort, createQueryPortOnClient, type QueryPort } from './query.ts'
import { createDeletePort, type DeletePort } from './delete.ts'
import { createInsertPort, type InsertPort } from './insert.ts'
import { createUpsertPort, type UpsertPort } from './upsert.ts'
import { createUpdatePort, type UpdatePort } from './update.ts'
import { createSelectPort, type SelectPort } from './select.ts'
import { createPagePort, type PagePort } from './page.ts'
import { useModelDescriptors, ownedDescriptorCount } from './model.ts'
import { rawSqlOpenContext } from './raw-sql-context.ts'
import type { View } from '@ts-grm/core'
import type { LockHold } from './contract.ts'

export type {
  DbConnectOptions,
  DbConnection,
  Dialect,
  DbDriver,
  DbOpenContext,
  DbSession,
  LockHold,
  OrmSession,
  PlaceholderStyle,
  WriteStatement,
} from './contract.ts'
export type { SqlClient } from './contract.ts'
export { SQL_CLIENT, type SqlClientHandle } from './sql-client-token.ts'
export { sqlClient } from './sql-client-facade.ts'
export { placeholderOf } from './contract.ts'
export {
  DatabaseAuthError,
  DatabaseConflictError,
  DatabaseReferenceError,
  DatabaseUnavailableError,
  classifyDatabaseError,
  classifyDbWriteFailureOf,
  isDbRejectionOf,
  isTriggerGuardCode,
} from './errors.ts'
export type { DbWriteFailure } from './errors.ts'
export { createWriteExecutor } from './write.ts'
export { bindSqlPlaceholders, rewriteSqlPlaceholders } from './sql-placeholders.ts'
export { SqlDialect, sqlDialectOf, type SqlBinder, type SqlDialectSource } from './sql-dialect.ts'
export {
  installRawSql,
  namedResultOf,
  rawSqlMetaOf,
  recordRawSqlMeta,
  type GrmSqlClient,
  type RawSqlClient,
  type RawSqlExecutor,
  type RawSqlHooks,
  type RawSqlMeta,
} from './sql-client-extension.ts'
/*
 * `save` 一族：把「一次写」做成与上游 `SqlClient.save` 同形的一个入口。
 *
 * 它原先住在 `@zjarlin/ts-grm-ext`（一个只依赖本包的垫片，2026-12-06 整包并入本包）：
 * 那个包的全部代码只用到本包的 `Db` / `DbStrategy` / `placeholderOf`，而它的
 * `planOfModel()` 与 `write.ts` 的 `createWriteExecutor()` 是同一套元数据反查。
 * 分居两个包时「按模型写」有两条实现（`saveModel` 与 `writes()`），谁改谁不知道。
 *
 * 上游 `@ts-grm/sql` 的 `save()` 落地后，`save/one.ts` 会退化成转交；
 * `saveModel` / `saveNamed` 两条按模型/按名字的入口继续存在（上游只有 Input DTO 入口）。
 */
export {
  save,
  saveOnSession,
  saveModel,
  saveModelOnSession,
  saveNamed,
  saveNamedOnSession,
} from './save/index.ts'
export type {
  SaveConnectionPort,
  SaveDbPort,
  SaveManyResult,
  SaveNamed,
  SaveNamedPort,
  SaveNamedSessionPort,
  SaveOneResult,
  UpstreamSaveSignature,
} from './save/index.ts'
export { saveOne, saveOneWithPlan, planOf, planOfModel } from './save/index.ts'
export type {
  EntityPlan,
  WriteFieldPlan,
  RootSaveMode,
  SaveExecutor,
  SaveManyWithViewResult,
  SaveOptions,
  SaveResult,
  SaveWithViewResult,
} from './save/index.ts'
export type { WriteExecutor, WriteResult, InsertOptions, WriteWhere } from './write.ts'
export { createReadPort, readPortOfSession } from './read.ts'
export type { ReadPort } from './read.ts'
export { createQueryPort, createQueryPortOnClient, notNullFlagOf } from './query.ts'
export { createDeletePort } from './delete.ts'
export type { DeleteDeps, DeletePort } from './delete.ts'
export { createInsertPort } from './insert.ts'
export type { InsertDeps, InsertPort } from './insert.ts'
export { createUpsertPort } from './upsert.ts'
export type { UpsertDeps, UpsertPort } from './upsert.ts'
export { createUpdatePort } from './update.ts'
export type { UpdateDeps, UpdatePort } from './update.ts'
export { createSelectPort } from './select.ts'
export type { SelectCriteria, SelectDeps, SelectOptions, SelectOrder, SelectPort } from './select.ts'
export { createPagePort } from './page.ts'
export type { PageDeps, PageOrder, PagePort, PageQuery, PageResult } from './page.ts'
export { renderTableFilters, escapeLikeValue } from './table-filter.ts'
export type { RelatedRelation, RenderedWhere, TableFilter, TableFilterDeps } from './table-filter.ts'
export { projectionOfDescriptor, doubleQuoted } from './projection.ts'
/**
 * 排序的方言归一（`NULL` 排哪一端）。四个先生成 `ORDER BY` 的出口共用这一份判据，
 * 理由与实测见 `backend/order.ts`。
 */
export { nullsPlacementOf, renderOrderClause } from './order.ts'
export type { OrderDirection } from './order.ts'
/**
 * 上游 `NULLS FIRST/LAST` 渲染缺陷的归一化包装（`executorCreator` 的实现）。
 *
 * 为什么导出来：宿主要在**自己的**组合根上，给 `db.reads()` / `db.queries()` 之外的
 * 客户端（例如 `ts-grm-migrate` 直接建的）也包一层时要用到它；驱动内部那两处
 * 是默认装上，不是唯一入口。判据与实测见 `backend/order-executor.ts`。
 */
export { repairNullsKeyword, repairNullsKeywordOf, repairUpdateSetKeyword } from './order-executor.ts'
export { databaseNowOf } from './clock.ts'
export {
  InstanceSlotClaimer,
  INSTANCE_SLOT_CLAIMER,
  LegacyIdGenerator,
  SLOT_BITS,
  SLOT_COUNT,
  SLOT_LOCK_KEY_PREFIX,
  UNASSIGNED_SLOT,
  claimInstanceSlot,
  legacyIdGenerator,
  type SlotLease,
  type SlotLockPort,
} from './legacy-ids.ts'
export type {
  QueryComputedBuilder,
  QueryOptions,
  QueryOrder,
  QueryPage,
  QueryPageOptions,
  QueryPort,
  QueryPredicateBuilder,
  QueryRangeOptions,
} from './query.ts'
export type {
  DbQueryResult,
  SqliteFileReader,
  SqliteFileWriter,
} from './contract.ts'
export { textOf, textColumnOf } from './text.ts'
export {
  integerWidthOf,
  isRegistrableColumn,
  normalizeSqliteType,
  storageTypeOf,
  tableColumnsOf,
  tableNamesOf,
  tableSchemaOf,
  tableSchemasOf,
} from './introspect.ts'
export type { SchemaConnection, TableColumn, TableSchema } from './introspect.ts'

export { LIKE_ESCAPE_CHARACTER, LIKE_SEMANTICS, containsPattern, escapeLikePredicates } from './like.ts'
/**
 * 业务包拼 `QueryOptions.where` 谓词时**只能**从这里取 `dsl`，不能自己
 * `import { dsl } from '@ts-grm/core'`：本仓在 `node_modules` 与
 * `backend-ts/node_modules/.bun` 下各装了一份 `@ts-grm/core@0.0.13`，两份的
 * `AbstractPred` 类身份不同。用另一份的 `dsl.and()` / `dsl.or()` 组合
 * `table.xxx.eq()` 造出的谓词时，`CompoundPred.of()` 认不出那些节点，静默返回
 * `undefined`，`q.where(undefined)` 于是**整段 WHERE 消失** —— 归档节点重新
 * 出现在列表里、租户隔离失效，且不报任何错。这里导出的这一份与
 * `renderFilters()` / `createQuery()` 用的是同一份，组合结果能被查询端口接受。
 */
export { dsl }
export { renderFilter, renderFilters } from './filter.ts'
export type { FieldFilter, RenderedPredicate } from './filter.ts'
export { databaseStrategyOf, lowerSnakeCaseNaming, namingWithOverrides, snakeCase } from './naming.ts'
export {
  descriptorOfModelNamed,
  dmlModelOfDescriptor,
  modelOfDescriptor,
  modelsOfDescriptors,
  upsertModelOfDescriptor,
  namingMismatchesOfDescriptors,
  namingOverridesOfDescriptors,
  registerDescriptors,
  useModelDescriptors,
  ownedDescriptorCount,
  splitModelsOfDescriptors,
  viewOfDescriptor,
  type DescriptorColumn,
  type DescriptorColumnType,
  type ModelDescriptor,
  type SplitModelsResult,
} from './model.ts'
export {
  buildModelsFromSpecs,
  describeSpecAsCode,
  descriptorsOfSpecs,
  ModelSpecError,
  resetModelSpecCacheForTests,
  SpecChangedError,
  validateModelSpecs,
} from './model-loader.ts'
export type {
  AssociationSpec,
  ColumnSpec,
  ModelSpec,
  ScalarSpec,
} from './model-loader.ts'
export type { NamingOverrides } from './naming.ts'
export type { TextProjection } from './text.ts'

/** 全局过滤器注册函数。模型集合重建后会重新执行一遍。 */
export type FilterSetup = (filters: GlobalFilterManager) => void

/**
 * 插件配置的**校验器**，同时是 `DbConfig` 的来源。
 *
 * 为什么是 zod 而不是手写字面量默认值：Cordis 的 `Plugin.Base.Config` 声明为
 * `StandardSchemaV1<any, T>`，装配处 `ctx.plugin(Db, config)` 会拿它校验。
 * 之前写成 `satisfies Partial<DbConfig> as unknown as DbConfig` 时，
 * `bun x tsc` 报的是
 *
 * ```
 * error TS2345: Property '"~standard"' is missing in type 'DbConfig'
 *             but required in type 'StandardSchemaV1<any, any>'
 * ```
 *
 * 也就是「不给 schema 也能跑」，但 `ctx.plugin(Db, …)` 这一行**编译不过** ——
 * 症状是包内一切正常、接进宿主就红。zod 的 `ZodObject` 自带 `~standard`，
 * 一处声明同时给出「校验」与「类型」。
 *
 * `options` 用 `.prefault({})` 而不是 `.default({})`：后者不跑子字段的 default，
 * 结果是 `options.host === undefined`，驱动拿半张配置去连库。
 */
export const Config = z.object({
  /** 默认驱动名。功能包不传 driver 时用它。 */
  driver: z.string().default('postgres'),
  /** 连接参数；也可在 `connection()` 时覆盖。 */
  options: z
    .object({
      url: z.string().optional(),
      host: z.string().default('127.0.0.1'),
      port: z.number().int().positive().default(5432),
      database: z.string().default('postgres'),
      user: z.string().default('postgres'),
      password: z.string().default(''),
      max: z.number().int().positive().default(5),
      connectionTimeoutMillis: z.number().int().positive().default(5_000),
      statementTimeoutMillis: z.number().int().positive().default(10_000),
      /**
       * 调用方**已经开好**的内存库句柄。
       *
       * 名字是历史包袱（原先只收 sql.js 的 `Database`）。现在交给
       * `better-sqlite3`：只校验「有 `prepare` / `exec`」两个成员，不做
       * `instanceof`（不同宿主可能持同一份库的多层包装）。
       */
      sqlJsDatabase: z
        .custom<unknown>((value) =>
          typeof (value as { prepare?: unknown } | null)?.prepare === 'function'
          && typeof (value as { exec?: unknown } | null)?.exec === 'function',
        )
        .optional(),
      /**
       * 表名 / 列名覆盖。见 `naming.ts` 的 `namingWithOverrides`。
       *
       * 全可选：本仓只有 `system_users`（复数）与 `system_config.config_key`
       * （`key` 是保留字）两条推不出来的例外，绝大多数模型一个字都不用写。
       */
      naming: z
        .object({
          tables: z.record(z.string(), z.string()).optional(),
          columns: z.record(z.string(), z.record(z.string(), z.string())).optional(),
        })
        .optional(),
      /** 内存库起始字节（单机 SQLite 交付的「读文件」结果）。 */
      databaseBytes: z.custom<Uint8Array>().optional(),
      /** SQLite 库文件位置。`better-sqlite3` 直接打开它；不给是 `:memory:`。 */
      location: z.string().optional(),
    })
    .prefault({}),
})

/**
 * 装配层**传进来**的形状（校验前）。子字段有默认值，所以调用方可以只写
 * `{ driver: 'better-sqlite3' }` 或 `{ options: { database: 'x' } }`。
 *
 * 为什么 `ctx.plugin(Db, …)` 收的是它而不是 {@link DbConfig}：Cordis 的
 * `GetPluginConfig` 从**构造函数的参数类型**推导，`static Config` 只用于运行期校验。
 * 参数写成校验后的全量类型时，装配处必须把 `max` / `statementTimeoutMillis`
 * 这些默认值逐个写全，否则报 TS2740「missing the following properties」——
 * 症状是「schema 明明给了 default，调用方还是嫌参数不全」。
 */
export type DbConfigInput = z.input<typeof Config>

export type DbConfig = z.output<typeof Config>

/**
 * 已注册驱动的一条记录。
 *
 * `owner` 用来判断是谁注册的，卸载时只摘掉自己那一项。
 * **同一个名字允许多个注册者同时存在**（内置驱动也是一种「注册者」，owner 为 undefined），
 * 所以必须用栈而不是「单个值 + previous 快照」：
 * 快照式回退会让后注册者的 disposer 把已卸载的前一个驱动**复活**，
 * 而之后再没人能回收它。
 */
interface DriverEntry {
  readonly driver: DbDriver
  readonly owner: symbol | undefined
}

/**
 * `EntityManager.combine` 的类型要求**恰好两个** part，但语义上单个模型完全合法。
 * 传两次即可：内部用 Set 去重，不会产生重复实体。
 */
function combineModels(models: readonly AnyModel[]): EntityManager {
  const [first, ...rest] = models
  if (!first) throw new Error('tgm-ext: 没有任何已注册模型')
  let em = EntityManager.combine(first, first)
  for (const model of rest) em = EntityManager.combine(em, model)
  return em
}

/**
 * ts-grm 数据库服务：驱动注册表、模型注册表、连接资源、SqlClient 缓存、写入端口。
 *
 * 三条实测约束决定了这个形状：
 *
 * 1. **过滤器在 `newSqlClient()` 时被快照** → 模型集合一变必须重建客户端；
 *    但**不能重建连接池**，否则泄漏连接。所以「连接资源」与「客户端」分开缓存。
 * 2. **池不归 fiber 管**。Service 字段在插件卸载后依然存活，必须自己挂 disposer。
 * 3. **模型必须运行时累积**。功能包在自己的 apply 里注册模型、卸载即摘除；
 *    所以不用 `EntityManager.of(目录)`（那是启动期静态扫描，且要求传目录字符串——
 *    在本仓的 Bun + 包内相对路径下会抛 `path must be a string`），改用 `combine()`。
 */
export class Db extends Service {
  static provide = 'grmDb'
  static Config = Config

  private drivers = new Map<string, DriverEntry[]>()
  private models = new Map<string, AnyModel[]>()
  private connections = new Map<string, DbConnection>()
  /**
   * 由**外部**开好、交给本服务借用的连接名（{@link useConnection}）。
   *
   * 借来的连接不归 `Db` 关闭：卸载或换驱动时只丢引用，`close()` 由开它的人负责。
   * 反过来的症状是「启动门禁跑完就把业务池关了」——`prepareBusinessConnection()`
   * 临时装一个 `Db`、`finally` 里 `dispose()`，之后 `createApp()` 还要用同一条连接，
   * 于是第一条业务查询报 `Cannot use a pool after calling end on the pool`，
   * 而堆栈落在 pg 里，看着像连接池配置问题。所有权因此必须显式记账，
   * 不能靠「谁调了 close 谁有理」。
   */
  private borrowed = new Set<string>()
  private clients = new Map<string, SqlClient>()
  private setups: FilterSetup[] = []
  private filters: GlobalFilterManager | undefined
  /** 模型或过滤器变化 → 客户端缓存失效。 */
  private stale = true
  /** 每次重建自增，便于排查「当前是第几代客户端」。 */
  generation = 0
  /**
   * 装配层是否已经调用过 `ready()`。
   *
   * 用它而不是 `filters` 当「热插拔是否开启」的门槛：最后一个模型卸载会把 `filters`
   * 置空，拿 `filters` 当门槛等于「拆得掉、装不回来」。
   */
  private initialized = false

  /**
   * 显式字段而不是 `constructor(public config: DbConfig)`：参数属性不是可擦除语法，
   * 前端 tsconfig 的 `erasableSyntaxOnly` 会因 `import type` 拽进来的这份后端源码
   * 而整片报错（TS1294）。显式声明两个世界都认。
   */
  readonly config: DbConfig

  constructor(ctx: Context, config: DbConfigInput) {
    super(ctx, 'grmDb')
    // 在这里跑一次 schema：`ctx.plugin(Db, …)` 用 `static Config` 校验过一次，
    // 但 `new Db(ctx, config)` 这条路径（用例、装配层的直接构造）不经过 Cordis。
    // 两处都要拿到补齐默认值的对象，否则 `config.options.max` 会是 undefined。
    this.config = Config.parse(config)

    // 驱动都来自「加载即注册」的默认表（见 `driver/defaults.ts`）：`better-sqlite3`
    // 在 import 它的子路径时登记，`postgres` 由装配层显式 `useDriver(postgresDriver)`。
    //
    // 这条不是风格取舍，是浏览器能不能打包的分界线：`driver/postgres.ts` 静态
    // `import { Pool } from 'pg'`，而 `pg` 在模块求值期就 `require('util/types')` /
    // `require('tls')` / `require('dns')`。只要本文件 import 它一次，
    // 浏览器产物就整片失败。实测（`okm252`，`bun build --target=browser`）：
    //
    // ```
    // error: Browser build cannot require() Node.js builtin: "util/types"
    //     at pg/lib/utils.js:6:28
    // error: Browser build cannot require() Node.js builtin: "dns"
    //     at pg/lib/connection-parameters.js:3:21
    // error: Browser build cannot require() Node.js builtin: "tls"
    //     at pg/lib/stream.js:27:25
    // ```
    //
    // 服务端装配在 `backend-ts/src/app/assembly.ts` 里注册它；浏览器形态根本
    // 不需要 pg，于是那一侧一行代码都不用改。postgres 驱动的子路径导出是
    // `@zjarlin/tgm-ext/postgres`（见 package.json 的 `exports`）。
    // 已加载的按需驱动（`better-sqlite3`）：模块求值时注册，这里拷进实例。
    for (const driver of defaultDrivers()) {
      this.drivers.set(driver.name, [{ driver, owner: undefined }])
    }

    ctx.effect(() => () => {
      for (const [name, connection] of this.connections) {
        // 借来的连接归开它的人（见 `borrowed`）：这里关掉会让宿主手里的同一条连接
        // 变成「已 end 的池」，症状出现在下一次无关的查询里。
        if (this.borrowed.has(name)) continue
        void connection.close()
      }
      this.connections.clear()
      this.borrowed.clear()
      this.clients.clear()
    })
  }

  /**
   * 注册方言。返回卸载函数，交给 `ctx.effect`。
   *
   * 同名可叠加：后注册的生效，卸载时**只摘自己**，自动回落到下一层。
   * 卸载顺序与注册顺序无关 —— 这正是快照式回退做不到的。
   */
  useDriver(driver: DbDriver): () => void {
    const name = driver.name
    const entry: DriverEntry = { driver, owner: Symbol(name) }
    const before = this.activeDriver(name)
    const stack = this.drivers.get(name)
    if (stack) stack.push(entry)
    else this.drivers.set(name, [entry])
    // 生效实现**变了**才作废旧池：缓存键是驱动名，不是驱动实例，不作废的话
    // 已经拿过 connection 的调用方会一直打旧驱动。同一个实例重复注册不算变化
    // （插件重装 / 幂等装配很常见），不能顺手把人正在用的池关掉。
    if (before?.driver !== driver) this.invalidate(name)

    return () => {
      const current = this.drivers.get(name)
      if (!current) return
      const index = current.indexOf(entry)
      // 已经摘过了（重复调用 disposer）：幂等返回，不动别人的项。
      if (index < 0) return
      const wasActive = this.activeDriver(name) === entry
      current.splice(index, 1)
      if (current.length === 0) this.drivers.delete(name)
      // 回落后如果还是同一个实例（同名同实现叠了两层），池依旧有效，不要关。
      if (wasActive && this.activeDriver(name)?.driver !== entry.driver) this.invalidate(name)
    }
  }

  /**
   * 作废某驱动名下缓存的「连接资源 + SqlClient」。
   *
   * 池不归 fiber 管，所以这里必须显式 close；不 await —— 关闭只影响后续新建，
   * 进行中的查询由驱动自己把连接归还后再销毁。
   */
  private invalidate(name: string): void {
    const connection = this.connections.get(name)
    // 借来的连接不在这里关（理由见 `borrowed`），只丢引用。
    if (connection && !this.borrowed.has(name)) void connection.close()
    this.connections.delete(name)
    this.borrowed.delete(name)
    this.clients.delete(name)
    this.stale = true
  }

  /** 某个名字当前生效的驱动（栈顶）。 */
  private activeDriver(name: string): DriverEntry | undefined {
    const stack = this.drivers.get(name)
    return stack?.[stack.length - 1]
  }

  /**
   * 以 `owner` 为单位注册模型。同 owner 再注册是**替换**（重装插件不会翻倍）；
   * owner 卸载则整组摘除。返回卸载函数。
   */
  registerModels(owner: string, models: readonly AnyModel[]): () => void {
    this.models.set(owner, [...models])
    this.stale = true
    this.kick()
    return () => {
      if (!this.models.delete(owner)) return
      // 最后一个模型被摘走：模型集合为空是「无快照可建」，必须同步作废，
      // 不能留给微任务里的 `refreshFilters()`（那里 `combineModels([])` 会抛）。
      if (this.modelCount === 0) this.invalidateAll()
      else {
        this.stale = true
        this.kick()
      }
    }
  }

  /**
   * 以 `owner` 为单位登记**描述符**（不建模型）。同 owner 再登记是替换，卸载整组摘除。
   *
   * ## 为什么不走 `registerModels()`
   *
   * `registerModels()` 收的是 `AnyModel`，而模型只能由 `modelOfDescriptor()` 建 ——
   * 那条路对运行期才知道表名/列名的低代码表**不成立**：
   *
   * 1. `@ts-grm/core` 的 `ALL_MODEL_MAP` 是模块级 Map，`model(name, …)` 重名时抛
   *    `Duplicate models with same name: "RuntimeTable:orders"`（实测 `dist/index.mjs:1151`），
   *    而低代码编辑器每改一次列就要换一次列集合；
   * 2. `model()` 只收**一个**静态 `idKey`，复合主键表进不去（见 `model.ts` 文件头）。
   *
   * 所以运行期表只登记描述符：读走 {@link pages}，写走 {@link inserts} /
   * {@link updates} / {@link deletes} —— 那几条端口一个模型都不需要。
   *
   * ## 与静态实体的登记表分开
   *
   * `registerDescriptors()`（静态那份）没有卸载语义，`splitModelsOfDescriptors()`
   * 的「跳过」分支靠它一直在。这份按 owner 的登记表只服务运行期表，
   * {@link descriptorOfModelNamed} 先查这份再查静态那份 —— 同一个名字两边都有时，
   * 后登记的运行期那份生效。
   */
  useDescriptors(owner: string, descriptors: readonly ModelDescriptor[]): () => void {
    return useModelDescriptors(owner, descriptors)
  }

  /** 注册全局过滤器（软删除、租户隔离…）。返回卸载函数。 */
  useFilter(setup: FilterSetup): () => void {
    if (!this.setups.includes(setup)) this.setups.push(setup)
    this.stale = true
    this.kick()
    return () => {
      this.setups = this.setups.filter((it) => it !== setup)
      this.stale = true
      this.kick()
    }
  }

  /** 已注册模型数量（健康检查 / 诊断用）。 */
  get modelCount(): number {
    return [...this.models.values()].reduce((sum, list) => sum + list.length, 0)
  }

  /** 当前所有已注册模型。 */
  listModels(): AnyModel[] {
    return [...this.models.values()].flat()
  }

  /**
   * 按模型名取模型。
   *
   * 功能包用它把「我要读写哪张表」变成一次**显式**查找，而不是持有模型实例：
   * 模型是装配层注册的（`registerGrmModels`），功能包不该 import 具体模型 ——
   * 那会让包依赖 `@zjarlin/entity-model` 的声明顺序，也让「注册漏了一张表」变成
   * 一个 import 期就炸的循环依赖，而不是一条可读的启动错误。
   *
   * 找不到**抛错**而不是返回 `undefined`：调用点拿到 `undefined` 的后续症状是
   * `TypeError: Cannot read properties of undefined`，堆栈落在生成 SQL 的地方，
   * 看起来像 ORM 缺陷。这里点名模型名与「是不是忘了 registerModels」。
   *
   * 名字取 `spi.Entity.of(model).name` 同一个口径（即 `model(name, …)` 的第一个参数），
   * 也就是 `grmModelOf(schema)` 给出的名字 —— 与本仓实体声明的 `name` 一致。
   */
  modelNamed(name: string): AnyModel {
    for (const list of this.models.values()) {
      for (const model of list) {
        if ((model as unknown as { name?: string }).name === name) return model
      }
    }
    throw new Error(
      `tgm-ext: 没有名为 "${name}" 的模型。`
      + `已注册 ${this.modelCount} 个：${this.listModels()
        .map((item) => (item as unknown as { name?: string }).name)
        .join(', ')}`
      + ' —— 检查装配层的 registerGrmModels() 是否漏了这张表。',
    )
  }

  /**
   * 当前默认连接的方言（`'postgres'` / `'sqlite'`）。
   *
   * 为什么需要这一位：功能包里「同一份登记在两个方言上必须给出同一份结果」的判据
   * 是从**连接**推的（`PagePort` 的 `contains` 要选 `ilike` 还是 `like`），而
   * `RuntimeCrud` 这类只持有收窄后能力面的消费者需要一个可观察的入口确认
   * 「这个连接支持哪两个方言」—— 它不该为此把整个 `DbConnection` 收进签名
   * （那等于把 `query()` 又放了进来）。
   *
   * 惰性建池：`connection()` 只构造连接资源，不发语句（pg 的 `Pool` 与 sql.js 的
   * 内存库句柄都是构造期就有的东西），所以这一位不会在装配阶段连库。
   */
  dialect(driver?: string): Dialect {
    return this.connection(driver).dialect
  }

  /** 取（惰性创建）某驱动的连接资源。参数只在首次创建时生效。 */
  connection(driver?: string, options?: Partial<DbConnectOptions>): DbConnection {
    const name = driver ?? this.config.driver
    const existing = this.connections.get(name)
    if (existing) return existing
    const entry = this.activeDriver(name)
    if (!entry) throw new Error(`tgm-ext: 未注册的驱动 "${name}"`)
    const merged = { ...this.config.options, ...options } as DbConnectOptions
    const connection = entry.driver.connect(merged)
    this.connections.set(name, connection)
    return connection
  }

  /**
   * 接管一条**已经开好**的连接。
   *
   * 宿主必须在迁移之前就有一条连接（迁移引擎要用它证明「升级后的库连得上」，
   * 而那时还没有模型），但 `Db` 又是唯一该持有连接的地方。所以由宿主开连接、
   * 交给这里缓存：之后 `client()` / `writes()` / `dialect()` 都用这一条，
   * 不会再建第二个池或第二份内存库。
   *
   * 同名只能接管一次：重复接管要么是装配写了两遍（应当报错），要么是宿主在
   * 悄悄换库（那会让已经拿过客户端的调用方指向旧连接）。
   *
   * ## 连接所有权是**借**，不是「交给」
   *
   * 接管之后 `Db` 只借不占：本服务的 fiber 卸载、驱动换掉、模型全摘，都**不会**
   * `close()` 这条连接。理由是调用方的实际形状 —— 生产启动的次序是
   * `migrate → connect → prepare → listen`，`prepare`（管理员口令门禁）临时装一个
   * `Db` 并在 `finally` 里 `dispose()`，接着 `listen` 阶段 `createApp()` 要用**同一条**
   * 连接。若借来的连接在 `dispose()` 里被关掉，第一条业务查询会报
   * `Cannot use a pool after calling end on the pool`，堆栈落在 pg 内部，
   * 看起来像连接池参数问题（实测于把 `prepare` 改成接管之后）。
   *
   * 所以 `close()` 永远由开连接的那一方负责；`Db` 只保证自己不再用。
   */
  useConnection(connection: DbConnection): void {
    const name = connection.driver
    const existing = this.connections.get(name)
    if (existing !== undefined) {
      if (existing === connection) return
      throw new Error(
        `tgm-ext: 驱动 "${name}" 已经有一条连接，不能再用另一条顶替。`
        + '装配处只该调用一次 useConnection()；换库请重新装整个应用。',
      )
    }
    // 命名覆盖（`SystemConfig.key → config_key`）是**本服务**的建模事实，不是连接的：
    // 宿主建那条连接时手上还没有模型描述符，所以覆盖一定不在它身上。借进来时补一层
    // 视图（共享同一个池 / 同一份内存库，只换标识符策略），否则生成的 SQL 会退回
    // 默认规则 —— 实测症状是 `/infra/config/page` 直接 500：
    // `no such column: tb_1_.key`，而真表列名是 `config_key`。
    this.connections.set(name, this.withNamingOf(connection))
    this.borrowed.add(name)
    this.stale = true
  }

  /**
   * 给一条连接套上本服务配置的命名覆盖。
   *
   * `config.options.naming` 缺席 = 全是默认规则（绝大多数宿主），此时**原样返回**
   * 同一个对象：多造一层视图没有收益，反而会让「两处必须是同一个连接」这条判据失效。
   *
   * 驱动没实现 `withNaming` 时抛装配错误而不是静默退回默认命名 —— 后者会让例外列
   * 在查询里凭空变成另一个名字，而错误发生在第一条业务查询上，堆栈落在 SQL 生成里。
   */
  private withNamingOf(connection: DbConnection): DbConnection {
    const naming = this.config.options.naming
    if (naming === undefined) return connection
    if (connection.withNaming === undefined) {
      throw new Error(
        `tgm-ext: 驱动 "${connection.driver}" 不支持 withNaming()，无法施加表名 / 列名覆盖。`
        + '请让该驱动实现这个成员（共享同一份连接资源，只换标识符策略），'
        + '或者在装配处自己按同一份覆盖建连接。',
      )
    }
    return connection.withNaming(naming)
  }

  /**
   * 拿某驱动的 SqlClient。模型 / 过滤器变了会自动重建（不重建连接池）。
   *
   * 必须先 `await ready()`：`createGlobalFilterManager` 是异步的，过滤器快照只能在那一刻建立。
   */
  client(driver?: string): SqlClient {
    const name = driver ?? this.config.driver
    // `rawSql` 不依赖模型：驱动源码仓库、迁移探针等零模型场景只读裸 SQL。
    // ORM 入口（`entities()` / `pages()` 等）仍由 `openContext()` 把关。
    // **惰性建池**：apply 阶段不连库（那时可能还没装完、也没迁移），
    // 第一次真要客户端时才创建连接资源。
    if (!this.connections.has(name)) this.connection(name)
    if (this.stale || !this.clients.has(name)) this.rebuild()
    const client = this.clients.get(name)
    if (!client) throw new Error(`tgm-ext: 驱动 "${name}" 没有可用客户端（驱动未注册或已卸载）`)
    return client
  }

  /**
   * 写入端口。
   *
   * 与 `client()` 分开取，理由见 `write.ts` 的文件头：
   * 「读走 ORM」与「写走参数化 SQL」是本轮的**定稿口径**，不是过渡形态。
   * 上游 `SqlClient.save()` 在 `@ts-grm/sql@0.0.14` 里是
   * `async save() { throw new Error("UnsupportedOperation") }`，真库实测过；
   * 这一层落成后调用方签名不变，等上游补上实现再把这层缩成一次转交即可。
   */
  writes(driver?: string): WriteExecutor {
    return createWriteExecutor(this, driver)
  }

  /**
   * 按模型名声明一个**视图**，属性名按本仓的口径投影。
   *
   * ## 为什么功能包需要这个入口
   *
   * 功能包的后端刻意**不** import `@zjarlin/entity-model`（表声明属于装配层）。
   * 但声明视图需要两样只有描述符才知道的东西：
   *
   * 1. **哪些属性存在** —— 拼错的属性名必须在声明期报错，而不是发出一条
   *    `no such column` 的 SQL（那时堆栈在驱动里）；
   * 2. **哪些是编号列** —— 描述符里 `bigint` 的列一律投影成 `cast(… as text)`。
   *    本仓的 `bigint` 都是 19 位雪花编号，裸投影在两种方言上都会舍入（见 `text.ts`）。
   *
   * 两样都从描述符推，所以功能包写 `db.view('Area', ['id', 'name'])` 就够了，
   * 不必知道 `id` 是 `integer` 还是 `bigint`，也不必复制一份列类型表。
   *
   * 模型没注册（`registerModels` 漏了这张表）时抛错并列出已注册的名字 ——
   * 拿 `undefined` 去建视图的症状是 `STATE_ERROR: There is no entity`，
   * 堆栈里没有一行指向注册清单。
   */
  view(modelName: string, properties: readonly string[]): View<AnyModel, Record<string, unknown>> {
    const model = this.modelNamed(modelName)
    const descriptor = descriptorOfModelNamed(modelName)
    if (descriptor === undefined) {
      // 只可能发生在「模型不是经 `modelOfDescriptor` 建出来的」这一种情况
      // （用例手工 `new Db(...)` 后直接 `registerModels(自定义模型)`）。
      // 那时没有列类型可推，硬造一份就等于猜编号列 —— 让它显式失败。
      throw new Error(
        `tgm-ext: 模型 "${modelName}" 没有对应的描述符，无法按属性名声明视图。`
        + '请用 modelOfDescriptor()/splitModelsOfDescriptors()/buildModelsFromSpecs() 建模型（它们会登记描述符）。',
      )
    }
    return viewOfDescriptor(descriptor, model, properties)
  }

  /**
   * 读侧：按模型声明一个**视图**，之后所有读都用它。
   *
   * 为什么把 `dto.view` 包一层而不是让业务包自己调：视图决定「哪些列会被 SELECT」，
   * 而 ts-grm 的 `dto.view(model, c => [...])` 只是**声明**，真正发 SQL 的是
   * `findMany(view, …)`。两者必须成对使用 —— 把 `findMany` 收进服务后，
   * 业务侧拿到的读入口是 `db.reads(model, view)`，写不出「拿模型直接 find」那种
   * 会选错列的调用。
   */
  reads<View extends ReturnType<typeof dto.view>>(view: View, driver?: string): ReadPort<View> {
    return createReadPort(this, driver, view)
  }

  /**
   * 谓词读端口：`createQuery(model, fn)` + `where(predicate)`。
   *
   * ## 与 {@link reads} 的分工
   *
   * `reads()` 走 `findMany(view, { criteria })`，条件只能是 `Criteria` 那组固定
   * 操作符（等值 / `$in` / `$icontains`…）。而本仓旧协议的条件层产出的是**谓词**
   * （{@link renderFilters} 的产物：`%=and=`、显式 `EXACT` 的 `ilike`、将来还有
   * 租户列与 `json_each` 这类拼出来的表达式），`Criteria` 表达不了。
   *
   * 所以凡是「条件来自请求」的读都走这条；`reads()` 留给「条件在代码里写死」的
   * 那一类（按主键取一行、按状态筛一批）。
   *
   * `modelName` 用模型名而不是模型对象：功能包不持有模型（模型是装配层注册的），
   * 它们只知道自己要读哪张表的哪个名字 —— 与 `view()` 同一条理由。
   */
  queries<Row>(
    modelName: string,
    properties: readonly string[],
    driver?: string,
  ): QueryPort<Row> {
    // 校验一次「模型已注册」：`createQueryPort` 内部每次 `client()` 会再取一遍，
    // 但那时模型名拼错报的是「没有对应的描述符」，离真正的原因（注册漏了）远一层。
    this.modelNamed(modelName)
    const port = createQueryPort<Row>(
      {
        client: () => this.client(driver),
        modelNamed: (name) => this.modelNamed(name),
        dialect: () => this.connection(driver ?? this.config.driver).dialect,
      },
      modelName,
      properties,
    )
    return port
  }

  /**
   * 事务内的读端口：`session.sql` 钉在同一条连接上，能看到未提交的写。
   *
   * 为什么独立成一个入口而不是给 `reads()` 加可选参数：`reads()` 的 `driver` 参数
   * 与「哪个会话」是两件事，混在一位上会让「传了会话却仍在池上读」静默通过 ——
   * 而那个症状是「事务里写完立刻读，读到的是旧值」。
   */
  readsIn<View>(session: OrmSession, view: View): ReadPort<View> {
    return readPortOfSession(session, view)
  }

  /**
   * 事务内的**谓词**读端口：与 {@link queries} 同一套判据 / 投影 / 分页，语句落在
   * `session` 上。
   *
   * 为什么单独一个入口而不是给 `queries()` 加可选会话位：与 {@link readsIn} 同一条
   * 理由 —— 「传了会话却仍在池上读」是静默通过，症状是「事务里写完立刻读，读到旧值」。
   *
   * `model` 由调用方从 `db.modelNamed(name)` 取：会话版本拿不到池上的模型缓存，
   * 硬在这里查一次只会让两个入口对「模型叫什么」有两种判据。
   */
  queriesIn<Row>(
    session: OrmSession,
    modelName: string,
    properties: readonly string[],
  ): QueryPort<Row> {
    const port = createQueryPortOnClient<Row>(
      {
        client: () => session.sql,
        modelNamed: (name) => this.modelNamed(name),
        // 事务内的方言取**连接**的（会话本身不携带方言位）：同一个会话一定是
        // 同一个连接开的，两者不会分叉。
        dialect: () => this.connection().dialect,
      },
      modelName,
      properties,
    )
    return port
  }

  /**
   * 按**描述符**删除的端口：给建不出模型的复合主键表用。
   *
   * 为什么不是 `writes().delete()`：那条走 ts-grm 的模型元数据，而复合主键表
   * 根本没有模型（见 `model.ts` 文件头）。这条端口只读描述符，所以 129 张表全覆盖。
   * 形状与理由见 `delete.ts` 文件头。
   */
  deletes(modelName: string, driver?: string): DeletePort {
    // **不**调 `modelNamed()`：复合主键表没有模型，而它们正是这条端口的主要用户
    // （见 `delete.ts` 文件头）。模型名拼错时 `createDeletePort` 会报「没有对应的
    // 描述符」，那才是真正的原因。
    const name = driver ?? this.config.driver
    return createDeletePort(
      {
        run: async (statement) => namedResultOf(await this.client(name).rawSql(statement.sql, statement.params ?? [])),
        strategy: () => this.connection(name).strategy,
        placeholder: () => this.connection(name).placeholder,
        client: () => this.client(name),
      },
      modelName,
    )
  }

  /** 事务内同一个删除端口（语句落在 `session` 上）。 */
  deletesIn(session: OrmSession, modelName: string): DeletePort {
    // 同 `deletes()`：不要求模型存在。
    // 命名策略与占位符风格都取**连接**的，与池上的 `deletes()` 同源 ——
    // 写死 `'numbered'` 只在「占位符恒为升序」这个巧合下成立，理由见
    // `./save/one.ts` 的 `executorOfSession()`。
    const strategy = this.connection().strategy
    const placeholder = this.connection().placeholder
    return createDeletePort(
      {
        run: async (statement) => namedResultOf(await session.sql.rawSql(statement.sql, statement.params ?? [])),
        strategy: () => strategy,
        placeholder: () => placeholder,
        client: () => session.sql,
      },
      modelName,
    )
  }

  /**
   * 按**描述符**插入的端口：给建不出模型的复合主键表用。
   *
   * 与 {@link deletes} 对称 —— 同样的五张边表需要在事务里插行（一次
   * `PUT /system/tenant/update` 里的 `roles:[{id:2}]` 就要写 `system_user_role`），
   * 而它们没有模型。形状与理由见 `insert.ts` 文件头。
   */
  inserts(modelName: string, driver?: string): InsertPort {
    // 同 `deletes()`：不调 `modelNamed()`，复合主键表没有模型。
    const name = driver ?? this.config.driver
    return createInsertPort(
      {
        run: async (statement) => namedResultOf(await this.client(name).rawSql(statement.sql, statement.params ?? [])),
        strategy: () => this.connection(name).strategy,
        placeholder: () => this.connection(name).placeholder,
        client: () => this.client(name),
      },
      modelName,
    )
  }

  /**
   * 按**描述符**条件更新的端口。
   *
   * 为什么不是 `writes().update()`：那条的条件恒为主键，而「读到的还是公开种子」
   * 这类乐观锁要 `where username = … and password in (…)`。形状与四条显式拒绝见
   * `update.ts` 文件头。
   *
   * 与 {@link deletes} / {@link inserts} / {@link selects} 一样**不要求模型存在**：
   * 复合主键表也要能按条件改（那正是它们建不出模型的地方）。
   */
  updates(modelName: string, driver?: string): UpdatePort {
    const name = driver ?? this.config.driver
    return createUpdatePort(
      {
        run: async (statement) => namedResultOf(await this.client(name).rawSql(statement.sql, statement.params ?? [])),
        strategy: () => this.connection(name).strategy,
        placeholder: () => this.connection(name).placeholder,
        client: () => this.client(name),
      },
      modelName,
    )
  }

  /**
   * 事务内同一个条件更新端口（语句落在 `session` 上）。
   *
   * 乐观锁必须在事务里用这一条：门禁的「事务内再读一次 → 按条件写」两步要在
   * 同一条连接上，否则读到的行与写下去的行可能来自两份快照。
   */
  updatesIn(session: OrmSession, modelName: string): UpdatePort {
    const strategy = this.connection().strategy
    const placeholder = this.connection().placeholder
    return createUpdatePort(
      {
        run: async (statement) => namedResultOf(await session.sql.rawSql(statement.sql, statement.params ?? [])),
        strategy: () => strategy,
        placeholder: () => placeholder,
        client: () => session.sql,
      },
      modelName,
    )
  }

  /**
   * 按**描述符**的插入-或-覆盖端口（`insert … on conflict … do update`）。
   *
   * 为什么不是 `writes().insert()`：那条冲突就报错，而设置中心的偏好保存语义是
   * 「有就覆盖」；也不是 `saveModelOnSession()` —— 它要模型，而复合主键表没有。
   * 形状与「冲突列必须显式给」的理由见 `upsert.ts` 文件头。
   */
  upserts(modelName: string, driver?: string): UpsertPort {
    // 同 `deletes()` / `inserts()`：不调 `modelNamed()`，复合主键表没有模型。
    const name = driver ?? this.config.driver
    return createUpsertPort(
      {
        run: async (statement) => namedResultOf(await this.client(name).rawSql(statement.sql, statement.params ?? [])),
        strategy: () => this.connection(name).strategy,
        placeholder: () => this.connection(name).placeholder,
        client: () => this.client(name),
      },
      modelName,
    )
  }

  /** 事务内同一个 upsert 端口（语句落在 `session` 上）。 */
  upsertsIn(session: OrmSession, modelName: string): UpsertPort {
    const strategy = this.connection().strategy
    const placeholder = this.connection().placeholder
    return createUpsertPort(
      {
        run: async (statement) => namedResultOf(await session.sql.rawSql(statement.sql, statement.params ?? [])),
        strategy: () => strategy,
        placeholder: () => placeholder,
        client: () => session.sql,
      },
      modelName,
    )
  }

  /** 事务内同一个插入端口（语句落在 `session` 上）。 */
  insertsIn(session: OrmSession, modelName: string): InsertPort {
    const strategy = this.connection().strategy
    const placeholder = this.connection().placeholder
    return createInsertPort(
      {
        run: async (statement) => namedResultOf(await session.sql.rawSql(statement.sql, statement.params ?? [])),
        strategy: () => strategy,
        placeholder: () => placeholder,
        client: () => session.sql,
      },
      modelName,
    )
  }

  /**
   * 按**描述符**读的端口：给建不出模型的复合主键表用。
   *
   * 与 {@link deletes} / {@link inserts} 第三条腿 —— 边表的读（「现在挂着谁」）同样
   * 不能没有。形状与理由见 `select.ts` 文件头。
   */
  selects<Row = Record<string, unknown>>(
    modelName: string,
    properties: readonly string[],
    driver?: string,
  ): SelectPort<Row> {
    const name = driver ?? this.config.driver
    return createSelectPort<Row>(
      {
        run: async (statement) => namedResultOf(await this.client(name).rawSql(statement.sql, statement.params ?? [])),
        strategy: () => this.connection(name).strategy,
        placeholder: () => this.connection(name).placeholder,
      },
      modelName,
      properties,
    )
  }

  /** 事务内同一个按描述符读的端口（语句落在 `session` 上）。 */
  selectsIn<Row = Record<string, unknown>>(
    session: OrmSession,
    modelName: string,
    properties: readonly string[],
  ): SelectPort<Row> {
    const strategy = this.connection().strategy
    const placeholder = this.connection().placeholder
    return createSelectPort<Row>(
      {
        run: async (statement) => namedResultOf(await session.sql.rawSql(statement.sql, statement.params ?? [])),
        strategy: () => strategy,
        placeholder: () => placeholder,
      },
      modelName,
      properties,
    )
  }

  /**
   * 按**描述符**分页读的端口（计数 + 投影 + 条件 + 排序 + 限量 / 偏移）。
   *
   * 为什么不是 {@link queries}：那条在 `client().createQuery(model, …)` 上工作，
   * 模型只能由 `modelOfDescriptor()` 建 —— 运行期表建不出模型（见
   * {@link useDescriptors}）。{@link selects} 也不够：它只有「等值 AND」与「单列 IN」，
   * 不分页、不给总数、不排序。
   *
   * 形状与理由见 `page.ts` 文件头（含 `total` 为什么是十进制字符串、
   * 排序列为什么必须带表名限定）。
   */
  pages<Row = Record<string, unknown>>(modelName: string, driver?: string): PagePort<Row> {
    // 同 `selects()` / `inserts()`：**不**调 `modelNamed()`，运行期表没有模型。
    const name = driver ?? this.config.driver
    return createPagePort<Row>(
      {
        run: async (statement) => namedResultOf(await this.client(name).rawSql(statement.sql, statement.params ?? [])),
        strategy: () => this.connection(name).strategy,
        placeholder: () => this.connection(name).placeholder,
        dialect: () => this.connection(name).dialect,
      },
      modelName,
    )
  }

  /** 事务内同一个分页读端口（两条语句都落在 `session` 上）。 */
  pagesIn<Row = Record<string, unknown>>(session: OrmSession, modelName: string): PagePort<Row> {
    // 命名策略 / 占位符风格 / 方言都取**连接**的，理由与 `deletesIn()` 相同：
    // 会话本身不携带这三样，同一个会话一定是同一个连接开的。
    const strategy = this.connection().strategy
    const placeholder = this.connection().placeholder
    const dialect = this.connection().dialect
    return createPagePort<Row>(
      {
        run: async (statement) => namedResultOf(await session.sql.rawSql(statement.sql, statement.params ?? [])),
        strategy: () => strategy,
        placeholder: () => placeholder,
        dialect: () => dialect,
      },
      modelName,
    )
  }

  /**
   * 事务：回调拿到 `{ query, sql }`，两者钉在同一会话上。
   *
   * 为什么不直接用 `sql.execute()`：`@ts-grm/sql` 的事务用 `AsyncLocalStorage` 把会话
   * 藏在内部，业务拿不到原始会话（写 `RETURNING id` 需要它）。
   * 所以事务由驱动开、客户端从会话派生，语义一致但句柄可见。
   *
   * **错误翻译在事务边界内做**：仓库方法大多直接写 `transaction(...)` 而不额外套
   * `run(...)`，若这里不翻译，唯一约束冲突与违反外键会原样冒到错误处理层变成 500。
   * `classifyDatabaseError` 对已翻译过的错误原样返回，嵌套 `run()` 不会二次包装。
   */
  async transaction<T>(fn: (session: OrmSession) => Promise<T>, driver?: string): Promise<T> {
    const name = driver ?? this.config.driver
    const connection = this.connection(name)
    if (this.stale) this.rebuild()
    const open = this.modelCount === 0 ? rawSqlOpenContext() : this.openContext()
    try {
      return await connection.transaction(fn, open)
    } catch (error) {
      throw classifyDatabaseError(error)
    }
  }

  /** 执行一段操作，并把驱动错误码翻译成领域错误。 */
  async run<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation()
    } catch (error) {
      throw classifyDatabaseError(error)
    }
  }

  /** 池上跑一条参数化 SQL（非事务）。 */
  query<R extends object = Record<string, unknown>>(
    text: string,
    params?: readonly unknown[],
    driver?: string,
  ): Promise<{ rows: R[]; rowCount: number }> {
    // 兼容旧调用：执行通道只有 `rawSql`。新代码直接调 `client().rawSql` / `sqlClient.rawSql`。
    return this.client(driver).rawSql(text, params ?? []).then((rows) => namedResultOf<R>(rows))
  }

  /** 当前模型集合对应的实体管理器。 */
  entities(): EntityManager {
    return combineModels(this.listModels())
  }

  /** 诊断：当前模型数与客户端代数。 */
  inspect(): {
    models: number
    runtimeDescriptors: number
    generation: number
    drivers: string[]
  } {
    return {
      models: this.modelCount,
      runtimeDescriptors: ownedDescriptorCount(),
      generation: this.generation,
      drivers: [...this.drivers.keys()],
    }
  }

  /**
   * 零模型时给出**根因级**报错。
   *
   * `openContext()` 只在真要重建时才被调到，而 `client()` / `transaction()` 在
   * 「零模型 + stale 假」时会直接落到「没有可用客户端」——那是症状不是原因。
   */
  private requireModels(): void {
    if (this.modelCount === 0) {
      throw new Error('tgm-ext: 没有任何已注册模型，无法构造客户端（功能包是否都被卸载了？）')
    }
  }

  /** 当前的模型 + 过滤器快照，供驱动构造客户端 / 事务客户端。 */
  openContext(): DbOpenContext {
    this.requireModels()
    if (!this.filters) {
      throw new Error('tgm-ext: 过滤器尚未初始化，装配层必须先 await db.ready()')
    }
    return { entityManager: this.entities(), filterManager: this.filters }
  }

  /**
   * 热插拔用：`ready()` 之后再注册模型/过滤器，自动重建一次快照。
   *
   * 为什么用微任务而不是同步：`createGlobalFilterManager` 是 **async**，没法在同步的
   * `registerModels()` 里等。所以在已初始化之后排一个微任务重建；
   * 重建期间旧客户端仍然可用（只是看不到新模型），下一次 `client()` 就拿新的了。
   *
   * 门槛是 `initialized` 而不是 `filters`：最后一个模型卸载会把快照置空，
   * 若还拿 `filters` 当门槛，此后再注册模型就永远不重建 —— 热插拔只能单向。
   */
  private kick(): void {
    if (!this.initialized || this.modelCount === 0) return
    queueMicrotask(() => {
      void this.refreshFilters().catch((error) => {
        console.error('[tgm-ext] 自动重建过滤器快照失败：', error)
      })
    })
  }

  /**
   * 模型一个不剩：作废快照、丢弃全部客户端、代数前进。
   *
   * 不能借道 `rebuild()` —— 那条路径要 `combineModels(...)`，零模型时必然抛错，
   * 而这个 throw 发生在微任务里，只会被 `console.error` 吞掉。
   *
   * **连接池不关**：池按驱动缓存、与模型集合无关，模型回来时直接复用。
   * `setups` 也保留 —— 那是装配层声明的过滤器意图，模型回货要按同一份意图重建。
   */
  private invalidateAll(): void {
    this.filters = undefined
    this.clients.clear()
    this.stale = false
    this.generation += 1
  }

  private rebuild(): void {
    // 兜底：`client()` / `transaction()` 里 stale 为真、但模型已被摘光。
    // 零模型仍要能给裸 SQL 建客户端（`rawSqlOpenContext()` 就是为这件事留的最小面）。
    if (this.modelCount === 0) {
      this.invalidateAll()
      const open = rawSqlOpenContext()
      for (const name of this.drivers.keys()) {
        const connection = this.connections.get(name)
        if (connection) this.clients.set(name, connection.sql(open))
      }
      this.generation += 1
      return
    }
    const open = this.openContext()
    for (const name of this.drivers.keys()) {
      const connection = this.connections.get(name)
      if (connection) this.clients.set(name, connection.sql(open))
    }
    this.generation += 1
    this.stale = false
  }

  /** 装配层在 listen 之前 await 一次：建过滤器快照、建客户端。 */
  async ready(setups: FilterSetup[] = []): Promise<void> {
    for (const setup of setups) if (!this.setups.includes(setup)) this.setups.push(setup)
    // 从这里起进入热插拔期：模型集合的每次增删都自动重建快照。
    this.initialized = true
    await this.refreshFilters()
  }

  /**
   * 启动门禁：真正验证一次「能连上」。
   *
   * `connect()` 是同步的（`db.client()` / `dialect()` 不能变 async），池只能惰性建；
   * 不在启动路径探测一次，配置/认证错误就要等第一条业务查询才炸。sql.js 没有远端
   * 可连，`ping` 缺席即空操作。
   */
  async probe(driver?: string): Promise<void> {
    await this.connection(driver).ping?.()
  }

  /**
   * 跨进程互斥执行：拿到锁跑完 `block` 返回它的结果，拿不到立刻返回 `null`。
   *
   * 这一位是 `DbConnection.tryLock` 的**薄转发**，存在的理由是「功能包不该知道
   * 方言」：调用方只写 `db.tryLock('iot.assembly.runtime', () => tick())`，
   * PostgreSQL 上是会话级 advisory lock（跨进程），sql.js 上是进程内键集合。
   * 两个方言的语义一致（都不等待、都在 `finally` 里释放），差别只在作用范围 ——
   * 而作用范围正是部署形态决定的，不是业务判据。
   *
   * ## 为什么不是「注入一个锁服务」
   *
   * 原先 `MenuCatalogLock` 是一个单独的 DI token，宿主绑 `InProcessMenuCatalogLock`
   * 就完事。那条路的问题是**锁的实现与数据库脱钩**：换成 PostgreSQL 多实例部署时，
   * 宿主仍然绑着进程内锁，而「宿主忘了换」这种漏配在单实例开发环境里完全看不出来
   * （行为与之前一模一样），只在多实例生产上表现为「同一个任务跑了两遍」。
   *
   * 放进 `Db` 之后，「锁的实现」跟着「连接是哪种方言」走，而方言本来就是装配层的
   * 一个决定 —— 少一个可以忘掉的东西。
   *
   * ## 驱动不实现 `tryLock` 时为什么**抛错**
   *
   * 静默放行（当作拿到锁）会让「一轮采集」在多实例下静默重复执行，而重复落库
   * 是不可逆的（历史表里多一批重复样本）。抛错会让漏配在启动后的第一次调用就现形。
   */
  async tryLock<T>(key: string, block: () => Promise<T>, driver?: string): Promise<T | null> {
    const connection = this.connection(driver ?? this.config.driver)
    const lock = connection.tryLock
    if (lock === undefined) {
      throw new Error(
        `tgm-ext: 驱动 "${connection.driver}" 没有实现 tryLock，无法提供跨进程互斥。`
        + '请改用实现了该成员的驱动（postgres / better-sqlite3 都已实现）。',
      )
    }
    // `lock` 是从驱动对象上摘下来的泛型方法，`call` 会丢掉类型参数（TS 无法把
    // `T` 从 `block` 推到 `call` 的返回值上），所以这里显式收窄一次。
    // 不做类型断言就没有返回值可用 —— 而「拿到了锁却拿不到 block 的结果」正是
    // 这条端口存在的理由。
    const run = lock as (key: string, block: () => Promise<T>) => Promise<T | null>
    return await run.call(connection, key, block)
  }

  /**
   * 长期占住一把锁，直到 `hold.release()` 或连接关闭。
   *
   * 存在的理由只有一条：**实例身份**（主键发号器的槽位）要在整个进程生命周期里占着。
   * `tryLock` 是「跑完就放」，占一会儿就放会让下一个实例立刻抢到同一号，两个进程又撞号。
   *
   * 与 `tryLock` 的分工写清楚：能用一个 block 表达完的事用 `tryLock`（采集 tick、
   * 保留期清理、菜单同步）；「我活着这段期间别让别人用这个号」用这里。
   *
   * 驱动不实现时同样**抛错**而不是静默返回 `null`：静默返回会让宿主以为「没抢到」，
   * 于是它退回 `UNASSIGNED_SLOT` —— 而那个值在多实例下就是撞号。装配缺失必须响亮。
   */
  async holdLock(key: string, driver?: string): Promise<LockHold | null> {
    const connection = this.connection(driver ?? this.config.driver)
    const hold = connection.holdLock
    if (hold === undefined) {
      throw new Error(
        `tgm-ext: 驱动 "${connection.driver}" 没有实现 holdLock，无法长期占住跨进程锁。`
        + '请改用实现了该成员的驱动（postgres / better-sqlite3 都已实现）。',
      )
    }
    return await hold.call(connection, key)
  }

  /** 重新生成过滤器快照并重建客户端（模型集合变化后调用）。 */
  async refreshFilters(): Promise<void> {
    // 最后一个模型已卸载：没有可建的快照，走「作废」而不是「重建」。
    if (this.modelCount === 0) {
      this.invalidateAll()
      return
    }
    const filters = await createGlobalFilterManager(this.entities())
    // 建快照期间模型可能又被摘光（插件卸载与微任务交错），再确认一次。
    if (this.modelCount === 0) {
      this.invalidateAll()
      return
    }
    for (const setup of this.setups) setup(filters)
    this.filters = filters
    this.stale = true
    // 连接资源可能还没建（惰性），此时只标脏，第一次 client() 时再建。
    if (this.connections.size > 0) this.rebuild()
    else this.stale = true
  }
}

/**
 * Cordis 服务名是 `grmDb`，**不是 `db`**。
 *
 * 这个名字是迁移期的产物：当时 `platform-db` 占着 `db`（`static provide = "db"`），
 * 而两个 `Db` 是不同的类（`platform-db` 的 `DbConnection` 与这里的 `Db`）。
 * `declare module` 是**全局**合并，一个进程里只能有一个 `Context.db`，同名会撞：
 *
 * ```
 * error TS2717: Subsequent property declarations must have the same type.
 *   Property 'db' must be of type 'Db', but here has type 'Db'.
 * ```
 *
 * 2026-12-06 起 `platform-db` 已经不存在（连接原语并入 `flyway-ts`、
 * 词表并入 `./vocabulary.ts`），所以「撞名」这个理由本身已经消失。
 * 但名字**不**改回 `db`：
 *
 * 1. `db` 太泛，`ctx.db` 读不出「这是 ts-grm 的 `Db` 服务还是某个业务包的库端口」；
 * 2. 改名的机械成本落在所有 `Pick<Db, …>` 收窄点上（`system-post` 的
 *    `PostDbConnection` 一类），收益是零；
 * 3. `GRM_DB` token 与 `provide = 'grmDb'` 已经成对出现在功能包与测试里。
 *
 * 下面这段 `declare module` 因此留着，它现在是**唯一**的 `Context.db` 名字来源
 * —— 没有第二份来争它了。
 */
declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context {
    grmDb: Db
  }
}

/**
 * `Db` 服务在 DI 容器里的 token。
 *
 * 用 `Symbol.for` 而不是 `Symbol()`：同一个进程里「谁先加载」不影响身份，
 * 而 `Symbol()` 在两次动态 import 之间会得到两个不同的值 —— 症状是
 * 「宿主绑定了、功能包却解析不到」。
 *
 * 本 token 是**业务读写**的库访问端口。第二个裸客户端入口是 `SQL_CLIENT`
 * （见 `./di`）：它只服务确实需要 ts-grm `SqlClient` 的调用点，不替代
 * `reads` / `queries` / `writes` / `transaction` 的投影与事务语义。
 * 迁移期那个 `DB_CONNECTION`（TypeORM 连接）已于 2026-12-05 删除。
 */
export const GRM_DB: unique symbol = Symbol.for('zjarlin.grm.db')

export const name = 'zjarlin/tgm-ext'
export const provide = 'grmDb'

export function apply(ctx: Context, config: DbConfigInput): void {
  ctx.plugin(Db, config)
}


export default { name, provide, Config, apply }
