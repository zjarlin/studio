import { Context, Service } from '@deepseek-ai/cordis'
import { EntityManager, type AnyModel, type SqlClient } from '@ts-grm/core'
import { FilterManager } from '@ts-grm/sql'
import { createGlobalFilterManager, type GlobalFilterManager } from 'ts-grm-patches'
import { classifyDatabaseError } from './errors.ts'
import { z } from 'zod'
import type { DbConnectOptions, DbConnection, DbDriver, DbOpenContext, DbSession } from './contract.ts'
import { postgresDriver } from './driver/postgres.ts'
import { sqljsDriver } from './driver/sqljs.ts'
import { createWriteExecutor, type WriteExecutor } from './write.ts'

export type { DbConnectOptions, DbConnection, DbDriver, DbOpenContext, DbSession, WriteStatement } from './contract.ts'
export type { SqlClient } from '@ts-grm/core'
export { placeholderOf } from './contract.ts'
export { createWriteExecutor } from './write.ts'
export type { WriteExecutor, WriteResult } from './write.ts'
export { useSqlJsDatabase } from './driver/sqljs.ts'
export type { SqlJsDatabase, SqlJsStatement } from './driver/sqljs.ts'
export { sqljsDriver } from './driver/sqljs.ts'
export { postgresDriver } from './driver/postgres.ts'
export { auditFields } from './embeds.ts'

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
      /** sql.js 用：已有库字节。不走环境变量，所以这里只给类型不给校验默认值。 */
      databaseBytes: z.custom<Uint8Array>((value) => value instanceof Uint8Array).optional(),
    })
    .prefault({}),
})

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
  if (!first) throw new Error('grm-db: 没有任何已注册模型')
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
  static provide = 'db'
  static Config = Config

  private drivers = new Map<string, DriverEntry[]>()
  private models = new Map<string, AnyModel[]>()
  private connections = new Map<string, DbConnection>()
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

  constructor(ctx: Context, config: DbConfig) {
    super(ctx, 'db')
    this.config = config

    // 内置方言先就位；外部插件可以用同名 useDriver() 覆盖（压在上层，卸载后回落到内置）。
    // sqljs 也内置：浏览器形态与服务端形态共用同一份服务代码，只是选不同驱动，
    // 这让「前后端不分离」不需要第二个 Db 实现。
    this.drivers.set('postgres', [{ driver: postgresDriver, owner: undefined }])
    this.drivers.set('sqljs', [{ driver: sqljsDriver, owner: undefined }])

    ctx.effect(() => () => {
      for (const connection of this.connections.values()) void connection.close()
      this.connections.clear()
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
    if (connection) void connection.close()
    this.connections.delete(name)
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

  /** 取（惰性创建）某驱动的连接资源。参数只在首次创建时生效。 */
  connection(driver?: string, options?: Partial<DbConnectOptions>): DbConnection {
    const name = driver ?? this.config.driver
    const existing = this.connections.get(name)
    if (existing) return existing
    const entry = this.activeDriver(name)
    if (!entry) throw new Error(`grm-db: 未注册的驱动 "${name}"`)
    const merged = { ...this.config.options, ...options } as DbConnectOptions
    const connection = entry.driver.connect(merged)
    this.connections.set(name, connection)
    return connection
  }

  /**
   * 拿某驱动的 SqlClient。模型 / 过滤器变了会自动重建（不重建连接池）。
   *
   * 必须先 `await ready()`：`createGlobalFilterManager` 是异步的，过滤器快照只能在那一刻建立。
   */
  client(driver?: string): SqlClient {
    const name = driver ?? this.config.driver
    this.requireModels()
    // **惰性建池**：apply 阶段不连库（那时可能还没装完、也没迁移），
    // 第一次真要客户端时才创建连接资源。
    if (!this.connections.has(name)) this.connection(name)
    if (this.stale) this.rebuild()
    const client = this.clients.get(name)
    if (!client) throw new Error(`grm-db: 驱动 "${name}" 没有可用客户端（驱动未注册或已卸载）`)
    return client
  }

  /**
   * 写入端口。
   *
   * 与 `client()` 分开取，理由见 `write.ts` 的文件头：
   * 「读走 ORM」与「写走参数化 SQL」是本轮的**定稿口径**，不是过渡形态。
   */
  writes(driver?: string): WriteExecutor {
    return createWriteExecutor(this, driver)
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
  async transaction<T>(fn: (session: DbSession) => Promise<T>, driver?: string): Promise<T> {
    const name = driver ?? this.config.driver
    this.requireModels()
    const connection = this.connection(name)
    if (this.stale) this.rebuild()
    try {
      return await connection.transaction(fn, this.openContext())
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
    return this.connection(driver ?? this.config.driver).query<R>(text, params)
  }

  /** 当前模型集合对应的实体管理器。 */
  entities(): EntityManager {
    return combineModels(this.listModels())
  }

  /** 诊断：当前模型数与客户端代数。 */
  inspect(): { models: number; generation: number; drivers: string[] } {
    return { models: this.modelCount, generation: this.generation, drivers: [...this.drivers.keys()] }
  }

  /**
   * 零模型时给出**根因级**报错。
   *
   * `openContext()` 只在真要重建时才被调到，而 `client()` / `transaction()` 在
   * 「零模型 + stale 假」时会直接落到「没有可用客户端」——那是症状不是原因。
   */
  private requireModels(): void {
    if (this.modelCount === 0) {
      throw new Error('grm-db: 没有任何已注册模型，无法构造客户端（功能包是否都被卸载了？）')
    }
  }

  /** 当前的模型 + 过滤器快照，供驱动构造客户端 / 事务客户端。 */
  openContext(): DbOpenContext {
    this.requireModels()
    if (!this.filters) {
      throw new Error('grm-db: 过滤器尚未初始化，装配层必须先 await db.ready()')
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
        console.error('[grm-db] 自动重建过滤器快照失败：', error)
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
    if (this.modelCount === 0) {
      this.invalidateAll()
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

declare module '@deepseek-ai/cordis' {
  interface Context {
    db: Db
  }
}

export const name = 'zjarlin/grm-db'
export const provide = 'db'

export function apply(ctx: Context, config: DbConfig): void {
  ctx.plugin(Db, config)
}

export default { name, provide, Config, apply }
