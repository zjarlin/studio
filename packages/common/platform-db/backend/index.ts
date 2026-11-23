import { Context, Service } from "@deepseek-ai/cordis"
import type { EntityManager, ObjectLiteral, Repository } from "typeorm"
import { z } from "zod"

import { BUILTIN_DRIVERS, builtinDriver } from "./drivers/index.ts"
import type {
  SqliteFileWriter,
  DbConnectOptions,
  DbConnection,
  DbDriver,
  DbEntityLike,
  DbQueryResult,
  DbSession,
} from "./contract.ts"

/**
 * 驱动契约的公开面。
 *
 * 业务插件只从 `@zjarlin/platform-db/backend` 取 `DbConnection` / `DbSession` 做参数
 * 与事务回调的类型标注，不该再知道契约文件落在哪一层。之前这两个名字只在
 * `backend/contract.ts` 里 export，宿主按 `import type { DbConnection } from
 * "@zjarlin/platform-db/backend"` 写就得到 TS2614 —— 名字在包里、入口却不转出，
 * 是最容易在「包自身 tsc 通过、消费方编译失败」时才暴露的一类缺口。
 *
 * 只转出**类型**：契约里没有任何运行时值，写 `export type` 才能保证 Bun 在打包
 * 浏览器产物时不会因为它产生一次运行时 import。
 */
export type {
  SqliteFileWriter,
  DbConnectOptions,
  DbConnection,
  DbEntityLike,
  DbDriver,
  DbQueryResult,
  DbSession,
} from "./contract.ts"

/**
 * 「已打开的连接」在 DI 容器里的 token。
 *
 * Kotlin 侧业务服务写 `private val sqlClient: KSqlClient`，由 Koin 自动装配；
 * TypeScript 侧没有类型反射（功能包的 tsconfig 不开 `emitDecoratorMetadata`，
 * Bun 又按进程级 tsconfig 决定，包级设置无效），所以必须有一个**运行时 token**。
 *
 * 用 `Symbol.for`（跨 chunk 同一个）：同一个进程里「谁先加载」不影响身份，
 * 而 `Symbol()` 在两次动态 import 之间会得到两个不同的值 —— 症状是
 * 「宿主绑定了、功能包却解析不到」。
 *
 * 形状是 {@link DbConnection} 而不是 `Db`：业务服务只需要一个连接，
 * 给它整个驱动注册表就多了一个「顺手连第二个库」的入口。
 */
export const DB_CONNECTION: unique symbol = Symbol.for('zjarlin.db.connection')

/**
 * 连接参数。
 *
 * 刻意**不**把 `url` 与 `host/port/...` 做成二选一的联合类型：宿主往往既有完整
 * 连接串（PaaS 注入）又有拆开的字段（本地 compose），让驱动自己决定用哪个比让
 * 调用方分叉简单。`z.coerce.number()` 是必须的 —— Standard Schema 不做隐式转换，
 * 环境变量读进来是字符串。
 */
const ConnectOptions = z.object({
  url: z.string().optional(),
  host: z.string().default("localhost"),
  port: z.coerce.number().int().positive().default(5432),
  database: z.string().default(""),
  user: z.string().default(""),
  password: z.string().default(""),
  /** sqljs 专用：导出到文件的路径；不给就是纯内存库，进程退出即消失。 */
  location: z.string().optional(),
  logging: z.boolean().default(false),
  connectTimeoutMillis: z.coerce.number().int().positive().default(10_000),
})

export const Config = z.object({
  /** `ready()` 预热哪个驱动名；其余驱动名由 `connection(name)` 惰性打开。 */
  driver: z.string().default("sqljs"),
  /**
   * 嵌套对象要默认值必须用 `.prefault({})`：`.default({})` 不会跑子字段的 default，
   * 结果是 `connect.host === undefined`，驱动拿到半张配置去连库。
   */
  connect: ConnectOptions.prefault({}),
  /** 单个驱动连续注册多个实现时，只让最后一个生效（同名栈）。 */
  maxDriversPerName: z.number().int().positive().default(8),
})

export type DbConfig = z.output<typeof Config>

interface DriverEntry {
  readonly driver: DbDriver
  /** 退订凭证：卸载时**只摘自己这一项**，不能按名字整体删。 */
  readonly token: symbol
}

/**
 * 数据库能力（Cordis 服务）。
 *
 * 三条纪律，都是踩过的坑：
 *
 * 1. **`apply()` 不连库**。连接是 `ready()` 的事，`ready()` 必须在 `listen()` 之前。
 *    在 `apply` 里连库会让「插件加载顺序」决定「连不上时谁先崩」，而且测试无法只装配不连接。
 * 2. **驱动注册表是同名栈，不是「单值 + previous 快照」**。快照式回退会让后注册者的
 *    disposer 把已卸载的前一个**复活**，且再没人回收（静默泄漏，`inspect()` 也看不出来）。
 * 3. **实体按 owner 替换，不累加**。同一插件重载后旧实体还在表里，会出现两份同名元数据，
 *    TypeORM 报重复；替换语义让「重载 = 回到最新声明」。
 */
export class Db extends Service {
  static provide = "db"
  static Config = Config

  readonly config: DbConfig
  private readonly drivers = new Map<string, DriverEntry[]>()
  private readonly connections = new Map<string, DbConnection>()
  private readonly models = new Map<string, readonly DbEntityLike[]>()
  private readyPromise: Promise<void> | undefined
  /**
   * sql.js 落盘端口；只有「配了 `location` 的 Node 形态」才需要。
   *
   * 为什么不放进 `Config`：`Config` 是 zod schema，职责是把**环境变量**这种字符串
   * 来源校验成结构化配置 —— 函数不来自环境，也不该被 schema 序列化规则约束。
   * 更要紧的是浏览器：`typeorm-connection.ts` 整个进浏览器产物，它必须能在
   * **没有**写入实现的情况下装配（浏览器不给 `location`）。做成注入点后，
   * 「谁提供文件系统」由装配处显式回答，而不是模块顶层一句
   * `import { writeFile } from "node:fs/promises"` 把 Vite 逼成 externalized。
   */
  private sqliteFileWriter: SqliteFileWriter | undefined

  constructor(ctx: Context, config: DbConfig) {
    super(ctx, "db")
    this.config = config
    // 连接池不归 fiber 管（Service 字段在卸载后仍存活），必须自己挂 disposer，
    // 否则重装插件会泄漏一条没人持有、也没人关闭的连接池。
    ctx.effect(() => () => {
      const open = [...this.connections.values()]
      this.connections.clear()
      this.drivers.clear()
      this.models.clear()
      this.readyPromise = undefined
      for (const connection of open) void connection.close().catch(() => {})
    })
  }

  /**
   * 注册一个驱动实现，返回退订函数。
   *
   * 同名可叠多份，**最后注册的生效**；退订只摘自己那一项（幂等）。
   * 摘掉生效实现后如果还有同名条目，连接会失效重建 —— 「生效实现变了」必须
   * 重连，否则旧连接还用着被替换掉的工厂建的池。
   */
  useDriver(driver: DbDriver): () => void {
    if (driver.name.length === 0) throw new Error("db: 驱动名不能为空")
    const stack = this.drivers.get(driver.name) ?? []
    if (stack.length >= this.config.maxDriversPerName) {
      throw new Error(
        `db: 驱动 "${driver.name}" 的注册数超过上限 ${this.config.maxDriversPerName}，` +
          `请检查是否有插件忘了把退订函数交给 ctx.effect`,
      )
    }
    const entry: DriverEntry = { driver, token: Symbol(driver.name) }
    stack.push(entry)
    this.drivers.set(driver.name, stack)
    this.invalidate(driver.name)

    let released = false
    return () => {
      if (released) return
      released = true
      const current = this.drivers.get(driver.name)
      if (current === undefined) return
      const index = current.findIndex((item) => item.token === entry.token)
      if (index < 0) return
      const wasEffective = index === current.length - 1
      current.splice(index, 1)
      if (current.length === 0) this.drivers.delete(driver.name)
      // 只有「生效实现变了」才需要重连；摘掉一个被压住的旧实现不影响当前连接。
      if (wasEffective) this.invalidate(driver.name)
    }
  }

  /**
   * 生效的驱动实现：同名栈顶，没有注册就用内置。
   *
   * 内置兜底而不是报错，是为了「宿主什么都不配也能起一个内存库」——
   * 这是 sqljs 的主要用途（嵌入式交付、测试、演示）。
   */
  driver(name: string = this.config.driver): DbDriver {
    const stack = this.drivers.get(name)
    const effective = stack === undefined ? undefined : stack[stack.length - 1]
    const resolved = effective?.driver ?? builtinDriver(name)
    if (resolved === undefined) {
      throw new Error(`db: 未注册驱动 "${name}"（内置只有 ${BUILTIN_DRIVERS.map((item) => item.name).join(" / ")}）`)
    }
    return resolved
  }

  /** 已注册的驱动名（诊断用）。 */
  driverNames(): string[] {
    return [...new Set([...BUILTIN_DRIVERS.map((item) => item.name), ...this.drivers.keys()])].sort()
  }

  /**
   * 取（必要时打开）指定驱动名的连接。
   *
   * 惰性打开而不是全量预热：一个宿主可能同时要 postgres（业务）与 sqljs（本地缓存），
   * 但 `ready()` 只该为「主驱动」付连接代价。
   */
  async connection(name: string = this.config.driver): Promise<DbConnection> {
    const existing = this.connections.get(name)
    if (existing !== undefined) return existing
    const driver = this.driver(name)
    const connection = await driver.connect(this.connectOptionsFor())
    this.connections.set(name, connection)
    await this.applyEntities(connection)
    return connection
  }

  /** 已打开的连接名（诊断用）。 */
  openConnections(): string[] {
    return [...this.connections.keys()].sort()
  }

  /**
   * 主驱动的连接是否已建立。**装配顺序的自证**：`listen()` 之前必须先 `ready()`。
   *
   * 名字不能叫 `ready`：类里同时有 `ready()` 方法时，方法定义会覆盖同名 getter，
   * 读 `db.ready` 得到的是函数而不是布尔值 —— 这种「两个都写了、只有一个生效」的
   * 缺陷不会报错，只会让装配断言永远为真。
   */
  get isReady(): boolean {
    return this.connections.has(this.config.driver)
  }

  /**
   * 首连 + 应用已注册实体。
   *
   * 幂等：并发调用共享同一个 Promise；失败后清空，允许重试（网络抖动不该锁死进程）。
   */
  async ready(): Promise<void> {
    if (this.readyPromise === undefined) {
      this.readyPromise = this.connection(this.config.driver)
        .then(() => undefined)
        .catch((error: unknown) => {
          this.readyPromise = undefined
          throw error
        })
    }
    return this.readyPromise
  }

  /** 主驱动连接上的参数化查询。 */
  async query<R extends object = Record<string, unknown>>(
    text: string,
    params: readonly unknown[] = [],
  ): Promise<DbQueryResult<R>> {
    const connection = await this.connection()
    return connection.query<R>(text, params)
  }

  /** 主驱动连接上的一次事务；`fn` 抛错即回滚并冒泡原始错误。 */
  async transaction<T>(fn: (session: DbSession) => Promise<T>): Promise<T> {
    const connection = await this.connection()
    return connection.transaction(fn)
  }

  /**
   * 主驱动连接上的 `EntityManager`。
   *
   * 这是**业务读写的默认入口**：`ctx.db.manager().getRepository(SystemDept).find(...)`。
   * 注意它不在任何事务里（每次调用可能借到不同连接），要原子就包 `transaction()`，
   * 在回调里用 `session.manager()`。
   */
  async manager(): Promise<EntityManager> {
    const connection = await this.connection()
    return connection.manager()
  }

  /**
   * 主驱动连接上按实体名取 `Repository`。
   *
   * 实体必须先 `registerEntities()` 才有元数据；否则报 `No metadata for "X"`。
   * 与 `manager()` 一样不在事务里。
   */
  async repository<Entity extends ObjectLiteral>(name: string): Promise<Repository<Entity>> {
    const connection = await this.connection()
    return connection.repository<Entity>(name)
  }

  /**
   * 以 owner 为单位登记实体，**替换**该 owner 的上一份声明。
   *
   * 允许在 `ready()` 之前调用：声明会被记住，首连时一并应用。
   *
   * **这是按 owner 分组的入口**，与 `connection.setEntities()` 不同：后者是
   * 单连接的「整体替换」，直接调它会把别的 owner 的实体一起冲掉。宿主在 `createApp()`
   * 里要登记实体时用这个（不经过 Cordis 的插件生命周期），别去 `db.setEntities()`：
   * `Db` 上没有那个方法，而 `db.connection()` 之后调 `setEntities` 会静默丢掉
   * 其他插件已登记的实体。
   *
   * 进程内没有 Cordis 上下文（`createApp` 直接持 `DbConnection`）时的等价做法见
   * 宿主 `backend-ts/src/index.ts`：那里只有一个 owner，所以直接
   * `connection.setEntities()` 是全量，没有「冲掉别人」的风险 —— 一旦有第二个
   * owner，就必须改成走这里。
   */
  async registerEntities(owner: string, entities: readonly DbEntityLike[]): Promise<void> {
    if (owner.length === 0) throw new Error("db: 实体 owner 不能为空")
    this.models.set(owner, [...entities])
    // 只对已经打开的连接即时生效；未打开的等到 connection() 里应用。
    for (const connection of this.connections.values()) {
      await this.applyEntities(connection)
    }
  }

  /** 注销某个 owner 的实体声明（插件卸载路径）。 */
  async unregisterEntities(owner: string): Promise<void> {
    if (!this.models.delete(owner)) return
    for (const connection of this.connections.values()) {
      await this.applyEntities(connection)
    }
  }

  /** 每个 owner 登记了几个实体（诊断用）。 */
  entities(): Record<string, number> {
    return Object.fromEntries([...this.models].map(([owner, list]) => [owner, list.length]))
  }

  /** 诊断快照：驱动栈深度、已打开连接、实体归属与连接里真实注册的元数据名。 */
  inspect(): {
    driver: string
    stacks: Record<string, number>
    connections: Record<string, string[]>
    entities: Record<string, number>
  } {
    return {
      driver: this.config.driver,
      stacks: Object.fromEntries([...this.drivers].map(([name, stack]) => [name, stack.length])),
      connections: Object.fromEntries(
        [...this.connections].map(([name, connection]) => [name, connection.entityNames()]),
      ),
      entities: this.entities(),
    }
  }

  /**
   * 注入 sql.js 落盘端口。
   *
   * 必须在 `ready()` 之前调用：连接建好后再注入，那条连接就没有写入能力。
   * 只有 Node / Bun 形态需要它；浏览器形态不传 `location`，也不需要本方法。
   */
  useSqliteFileWriter(writer: SqliteFileWriter): void {
    this.sqliteFileWriter = writer
  }

  /**
   * 组装连接参数。
   *
   * 目前驱动不需要按方言改写参数，所以只是把配置摊平 —— 留着这个方法是给
   * 「同一份配置 = 不同方言的连接参数」留一个唯一改写点（例如 sqljs 忽略 host/port）。
   */
  private connectOptionsFor(): DbConnectOptions {
    const options = this.config.connect
    // 只有 sqljs + 有文件位置时才有落盘这回事；其它方言给了 writer 也不该被传下去。
    if (options.location !== undefined && this.sqliteFileWriter !== undefined) {
      return { ...options, persistWriter: this.sqliteFileWriter }
    }
    return { ...options }
  }

  /**
   * 合并所有 owner 的实体，按元数据名去重。
   *
   * 去重是必要的：两个 owner 声明同一张表（例如一个功能自己登记、另一个功能复用其
   * `EntitySchema`）会让 TypeORM 抛「重复元数据」，而这不是配置错误，是复用。
   * 后登记的覆盖先登记的，与「按 owner 替换」的语义一致。
   *
   * 没有名字的实体**原样保留交给 ORM 报错**：静默丢掉会让「实体没生效」变成
   * 「查询报 No metadata」的二次故障，定位时看不出是谁没写名字。
   */
  private mergedEntities(): DbEntityLike[] {
    const named = new Map<string, DbEntityLike>()
    const anonymous: DbEntityLike[] = []
    for (const list of this.models.values()) {
      for (const entity of list) {
        const entityName = entity.options?.name ?? entity.name
        if (entityName === undefined) {
          anonymous.push(entity)
          continue
        }
        named.set(entityName, entity)
      }
    }
    return [...named.values(), ...anonymous]
  }

  private async applyEntities(connection: DbConnection): Promise<void> {
    await connection.setEntities(this.mergedEntities())
  }

  /**
   * 让某个驱动名的连接失效。
   *
   * 不 await 关闭：`useDriver` 的退订函数必须是同步的（要能直接交给 `ctx.effect`），
   * 关闭走后台，失败也不该让卸载流程抛错。旧连接上的在途查询会随 close 失败，
   * 这是可接受的 —— 前提是调用方在换实现时已经不再依赖旧连接。
   */
  private invalidate(name: string): void {
    const connection = this.connections.get(name)
    if (connection === undefined) return
    this.connections.delete(name)
    if (name === this.config.driver) this.readyPromise = undefined
    void connection.close().catch(() => {})
  }
}

declare module "@deepseek-ai/cordis" {
  interface Context {
    db: Db
  }
}

export const name = "zjarlin/db"
export const provide = "db"

/**
 * 插件入口。
 *
 * 只建服务 + 挂内置驱动，**不连库、不注册实体**：连接是 `ready()` 的事，
 * 实体是各业务插件自己的事。在 `apply` 里做这两件事会让装配顺序决定一切。
 */
export function apply(ctx: Context, config: DbConfig): void {
  ctx.plugin(Db, config)
}

export default { name, provide, Config, apply }
