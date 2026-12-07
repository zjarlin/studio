/**
 * ts-grm 数据库半边的公共契约。
 *
 * 层次拆成三段，因为三者生命周期不同：
 *
 * - `DbDriver`     —— 一个方言（postgres / sqljs），插件注册进来，可被覆盖；
 * - `DbConnection` —— 一个驱动的一次「连接资源」（连接池或内存库）。归 `ctx.effect` 的 disposer 管；
 * - `SqlClient`    —— ts-grm 的查询客户端。**过滤器在构造时被快照**，所以模型集合一变就要重建，
 *                     但重建不碰连接池。
 *
 * ## 为什么写入不在这份契约里
 *
 * `@ts-grm/sql@0.0.14` 的 `SqlClient.save()` 实现是
 *
 * ```js
 * async save() { throw new Error("UnsupportedOperation") }
 * ```
 *
 * 已在真实 PostgreSQL 上实测（`wt_grm_probe`，`save` 抛 `UnsupportedOperation`）。
 * 所以本包的写入不是「对 ORM 写接口的转发」，而是
 * {@link WriteExecutor} —— 一个显式的、参数化的写入端口。它的形状见
 * `write.ts`，那里逐条写明「为什么不是 save、为什么不是 TypeORM 的 QueryBuilder」。
 */
import type { EntityManager, SqlClient as CoreSqlClient, spi } from '@ts-grm/core'
import type { FilterManager } from '@ts-grm/sql'
import type { NamingOverrides } from './naming.ts'
import type { RawSqlClient } from './sql-client-extension.ts'

/** `grm-db` 的 SqlClient 公开契约，包含原生 SQL 扩展。 */
export type SqlClient = CoreSqlClient & RawSqlClient

/**
 * 一次参数化查询的结果。
 *
 * `rowCount` 而不是「行数」：`DELETE` / `UPDATE` 不带 `RETURNING` 时 `rows` 是空数组，
 * 只有受影响行数能回答「命中没有」。名字与 `pg` 的 `QueryResult.rowCount` 对齐，
 * 两种方言因此不需要在调用点翻译字段名。
 */
export interface DbQueryResult<R extends object = Record<string, unknown>> {
  readonly rows: R[]
  readonly rowCount: number
  /**
   * 结果集的列名，**按查询里的列序**（重名列各占一位）。
   *
   * 为什么需要它：`rows[0]` 的键序在「零行」时不存在 —— `select id,name from t where
   * 1=0` 回来是 `{ rows: [], rowCount: 0 }`，调用方拿不到任何列名。要画一张空结果的
   * 表头（SQL 工作台、导出模板、诊断页都这么用）就只能再猜一次。
   *
   * 为什么是**数组**不是 `row[0]` 的 `Object.keys()`：PostgreSQL 允许
   * `select 1 as a, 2 as a`，`pg` 的 `fields` 会有两位 `a`，而对象行只留最后一个。
   * 按数组给，调用方自己决定重名怎么办（工作台的取值路径是**按列序拍平**，见
   * `system-dbx` 的 `rows.ts`）。
   *
   * 可选：自定义驱动的实现不填也能工作（那时只是空结果没有表头）。
   */
  readonly columns?: readonly string[]
}

/**
 * 事务会话：参数化 SQL。
 *
 * 只有「建表之前」的调用方（连接契约测试、将来可能的 DDL 编排）用它。业务写侧
 * 要的是 {@link OrmSession} —— 那个多一个绑定在同一事务上的 `SqlClient`。
 */
export interface DbSession {
  /**
   * 参数化 SQL。**占位符风格由驱动决定**：
   * PostgreSQL 用 `$1`，sql.js 用 `?`（`sql.js` 的 `prepare/bind` 只认位置参数）。
   *
   * 用 {@link placeholderOf} 而不是各处手写，避免「换个方言全是语法错」。
   */
  query<R extends object = Record<string, unknown>>(
    text: string,
    params?: readonly unknown[],
  ): Promise<DbQueryResult<R>>
}

/** 业务写侧的事务会话：参数化 SQL + 一个绑定在该会话上的 ts-grm 客户端。 */
export interface OrmSession extends DbSession {
  /** 绑在同一事务上的 ts-grm 客户端，能看到本事务未提交的写。 */
  readonly sql: SqlClient
}

/** 一个可插拔的数据库方言。新增方言 = 注册一个新 Driver，不改 db 服务本体。 */
export interface DbDriver {
  readonly name: string
  /** 建立连接资源（可惰性建池；函数本身同步返回）。 */
  connect(options: DbConnectOptions): DbConnection
}

/** 连接资源：能从它派生出任意多代 SqlClient，直到 close()。 */
export interface DbConnection {
  /** 驱动名（注册表键，不是方言名）。诊断与「同名驱动叠加」都靠它。 */
  readonly driver: string
  /**
   * 本连接的**标识符策略**：命名策略 + 引号策略。
   *
   * 读侧与写侧必须用同一份：`newSqlClient()` 的 `strategy` 选项决定 `SELECT` 里出现
   * 什么表名 / 列名，写侧若自己另算一遍，两张表会在保留字上分叉。实测过这种分叉
   * （读走驱动、写走手写判定表，108 个词里 40 个不一致）：
   *
   * ```
   * 写侧判定表认为 update 不需要引号 → update system_post set update = $1
   * 驱动认为 update 需要引号      → "update"
   * ```
   *
   * 所以这里暴露驱动自己的 `quoteIdentifier`，不复制判定表。
   */
  readonly strategy: DbStrategy
  /**
   * 本方言的参数占位符风格。
   *
   * 业务代码**不读它**——读它等于每个调用点都写方言分支。它由 {@link WriteExecutor}
   * 与迁移执行器各读一次，用来拼 `$1` / `?`。放在连接上而不是驱动上：
   * 同一个进程里 pg 与 sql.js 可能同时存在（服务端形态 + 浏览器形态同仓编译）。
   */
  readonly placeholder: PlaceholderStyle
  /**
   * 方言名（`'postgres'` / `'sqlite'`）。
   *
   * ## 为什么读侧需要它，而写侧不需要
   *
   * 写侧只需要「占位符 + 标识符引号」，两样都已经在 {@link placeholder} 与
   * {@link strategy} 上，**不必知道方言叫什么**。读侧的 `jsonb` / `json_each`
   * 这类函数名没有可移植写法：`['a','b']` 的「有序等值」在 PostgreSQL 上是
   * `col::jsonb = $1::jsonb`（jsonb 自带归一：`1.0` = `1`、键序无关），在 SQLite 上
   * 只能自己编「规范签名」（`json_each` + 长度前缀 + `char(31)` 连接，见
   * `filter.ts` 的 `jsonArrayPredicate`）。所以这一位是给
   * {@link FieldFilter} 的 `jsonArray` / `longset` 判据用的，业务代码仍然不读它。
   *
   * 取值由驱动自己给（`driver/postgres.ts` / `driver/sqljs.ts`），不是从驱动名推：
   * 自定义驱动只要声明自己的方言，过滤渲染就跟着走。
   */
  readonly dialect: DbDialect
  /** 用给定模型集合 / 过滤器快照造一个客户端。 */
  sql(ctx: DbOpenContext): SqlClient
  /** 池上直接跑一条参数化 SQL（非事务）。 */
  query<R extends object = Record<string, unknown>>(
    text: string,
    params?: readonly unknown[],
  ): Promise<DbQueryResult<R>>
  /**
   * 开一个事务：BEGIN / COMMIT / ROLLBACK 与归还连接都由驱动负责。
   *
   * 两个重载而不是「必传 ctx」：建表之前的调用方（连接契约测试、将来可能的
   * DDL 编排）没有 `EntityManager` / `FilterManager`，它们只要 `query`；
   * 业务写侧才需要 `session.sql`。少一个重载就得让前一种调用方伪造一份
   * `DbOpenContext`，而那会绕开过滤器快照。
   */
  transaction<T>(fn: (session: DbSession) => Promise<T>): Promise<T>
  transaction<T>(fn: (session: OrmSession) => Promise<T>, ctx: DbOpenContext): Promise<T>
  /**
   * sql.js 方言的**内存库句柄**（`{ exec, prepare, export, close }`）。
   *
   * 迁移跑在它上面、业务读写也跑在它上面，必须是**同一份**库：各建一份的实测
   * 症状是「迁移成功但业务表 no such table」，而两边各自都自洽。PostgreSQL 上
   * 不提供这个成员 —— pg 那边没有「一份内存库」的概念。
   */
  sqlJsDatabase?(): unknown
  /**
   * 把当前连接中的可变状态刷入外部存储（sql.js 的原子写回）。
   *
   * PostgreSQL 不需要该能力；调用方不应依赖方言分支，存在即可在写入后统一调用。
   */
  persist?(): Promise<void>
  /**
   * 同一份连接资源上的**另一个标识符策略视图**。
   *
   * ## 为什么需要它
   *
   * 表名 / 列名覆盖（`SystemConfig.key → config_key`）是在 `connect()` 时固化到
   * 连接上的（`strategy` 与 `sql()` 都按它生成 SQL）。而宿主实际有两条建连接的路径：
   *
   * - `driver.connect({ …naming })`：参数齐全，覆盖生效；
   * - `Db.useConnection(宿主已开的连接)`：那条连接是**调用方**建的，覆盖不在它身上。
   *
   * 少了这个入口，第二条路径上生成的 SQL 会退回默认规则 —— 实测症状是
   * `/infra/config/page` 直接 500：`no such column: tb_1_.key`（真表列名是
   * `config_key`）。堆栈落在 SQL 生成里，看起来像 ORM 或实体声明的问题，
   * 而实体声明是对的、迁移建的表也是对的，只有那一条连接不知道例外。
   *
   * ## 语义
   *
   * 返回值与 `this` **共享同一份资源**（同一个池 / 同一份内存库），只是换一份
   * 命名策略；它的 `close()` 是空操作 —— 资源归最初开连接的那一方，视图不负责回收。
   * 不实现这个成员的驱动（第三方）在需要覆盖时会得到一条明确的装配错误，
   * 而不是静默退回默认命名。
   */
  withNaming?(overrides: NamingOverrides): DbConnection
  /**
   * 启动门禁：真正验证一次「能连上」。
   *
   * 驱动的 `connect()` 是同步的（`Db.connection()` / `db.client()` 不能变 async），
   * 所以建池必须惰性。惰性的代价是「配置错、认证错」要到第一条业务查询才炸；
   * `Db.ready()` 在装配期调这一句，把失败挪回启动路径。sql.js 没有远端可连，
   * 不实现就是「无需验证」。
   */
  ping?(): Promise<void>
  /**
   * 跨进程互斥执行：拿到锁跑完 `block` 并返回它的结果，**拿不到立刻返回 `null`**。
   *
   * ## 为什么这是连接的能力，而不是某个功能包的私有实现
   *
   * 「同一时刻只有一个实例做这件事」在 Kotlin 侧是 `DatabaseLock` 一个端口，
   * 它有**两份**实现：PostgreSQL 走 `pg_try_advisory_lock`（跨进程），单文件 SQLite
   * 走进程内 `ConcurrentHashMap`。TS 侧原先只有后者，而把前者的缺席记成
   * 「影响仅限多实例：后提交者赢」低估了它 —— IoT 采集 tick 与保留期清理
   * 都靠这把锁选主，两个实例同时跑就是**重复轮询、重复落库**，不是「谁赢」。
   *
   * ## 为什么不能靠 `transaction()` 里的语句凑出来
   *
   * advisory lock 绑在**会话**上。`transaction()` 里另发一句
   * `pg_try_advisory_lock()` 会锁在一个池化连接上：事务结束（COMMIT/ROLLBACK）时
   * 会话级锁不释放，那条连接被归还池里，锁就挂在一个「谁也说不清下次谁用」的
   * 连接上 —— 症状是「第一次跑成功，之后每次都拿不到锁」。所以实现必须能要到
   * **一条专属会话**并在 `finally` 里归还。
   *
   * PG 实现取会话级（`pg_try_advisory_lock` / `pg_advisory_unlock`）而不是事务级：
   * `block` 里要跑多久、要不要自己开事务由调用方决定（Kotlin 的
   * `AssemblyRuntime` 是一个 while 循环跑到底，根本没有「一个事务」的边界）。
   *
   * ## sql.js 为什么也实现它
   *
   * 单文件嵌入式库只有一个写者，进程内 Set 就够 —— 但**要在这里给**，不能让
   * 每个功能包各写一份 `InProcessXxxLock`。那样一来「换部署形态要改哪」变成
   * 「找全所有 XxxLock」，而漏掉一处的症状是某个后台任务在多实例下静默重复执行。
   *
   * `block` 的返回值原样透出（Kotlin `DatabaseLock.tryExecute` 也是 `T?`）：
   * 「拿到锁之后还要跑一次同步并返回受影响行数」是主要用法
   * （`MenuCatalogService.synchronize`），只给 `boolean` 会逼调用方在闭包里
   * 再挂一个外部变量 —— 而那正是「忘了在没拿到锁时读它」的来源。
   *
   * 不实现这个成员的第三方驱动在调用时会得到一条明确的装配错误，而不是静默
   * 「当作拿到锁了」。
   */
  tryLock?<T>(key: string, block: () => Promise<T>): Promise<T | null>
  /**
   * 长期占住一把同名锁，直到 `hold.release()` 或连接关闭。
   *
   * ## 为什么非得有它（`tryLock` 不够）
   *
   * `tryLock` 的语义是「跑完 block 就放」——它适合「一轮清理」「一次同步」。
   * 而**实例身份**（主键发号器的槽位）要在整个进程生命周期里占着：占一会儿就放，
   * 下一个实例立刻能抢到同一号，于是两个进程又撞号。
   *
   * 用 `tryLock` 包住整个进程生命周期是另一条路，但那样调用方要写
   * `await tryLock(key, () => new Promise(() => {}))` —— 一个永不 resolve 的 promise
   * 会拖住 `tryLock` 的 `finally`，也就永远不解锁，且进程正常退出时没有释放点。
   *
   * ## 语义
   *
   * - 拿到：返回一个 `release()` 幂等的句柄；
   * - 拿不到：返回 `null`（**不等待**，与 `tryLock` 一致）；
   * - 连接 `close()` 时自动释放（进程崩溃时由数据库自己回收会话）。
   *
   * PostgreSQL 实现要拿**一条专属会话**并一直持有它：会话级 advisory lock 绑在
   * 那条连接上，跟着会话生死。sql.js 是进程内集合，没有什么可「持有」的，
   * 返回一个从集合里摘掉键的句柄即可。
   */
  holdLock?(key: string): Promise<LockHold | null>
  /** 关闭连接；sql.js 配置了文件位置时，关闭前先完成最后一次持久化。 */
  close(): Promise<void>
}

/**
 * `holdLock()` 拿到的句柄。
 *
 * `release()` 必须幂等（关停路径可能被调多次）；`alive()` 让宿主能发现
 * 「数据库端把这条会话掐了」——那时锁已经没了，再继续用同一个号就会撞，
 * 必须回到「重新申请槽位」的路径，而不是等到某次插入才以 500 现形。
 */
export interface LockHold {
  release(): Promise<void>
  alive(): Promise<boolean>
}

/** 构造 SqlClient 需要的共享状态。 */
export interface DbOpenContext {
  readonly entityManager: EntityManager
  readonly filterManager: FilterManager
}

/** 连接参数。driver 决定实际字段，这里只保留通用项。 */
export interface DbConnectOptions {
  /** 连接串（postgres://user:pass@host:port/db）。给了就优先用它。 */
  readonly url?: string
  readonly host?: string
  readonly port?: number
  readonly database?: string
  readonly user?: string
  readonly password?: string
  readonly max?: number
  readonly connectionTimeoutMillis?: number
  readonly statementTimeoutMillis?: number
  /**
   * sql.js 用：**已建好的内存库句柄**，连接直接用它而不是新建一份。
   *
   * 契约测试与浏览器形态把宿主手里的 `Database` 交进来（句柄归调用方，
   * 驱动不 `close()` 它）；服务端交付则让驱动自己按 `sqlJs` + `location` /
   * `databaseBytes` 建库。`close()` 的归属只看「谁建的」这一条。
   *
   * 类型是 `unknown` 而不是 import `sql.js` 的类型：本包刻意不依赖 `sql.js`
   * （wasm 定位方式随宿主而异，见 `driver/sqljs.ts` 的 `SqlJsDatabase` 注释）。
   *
   * 名字不能叫 `database`：那个字段已经是「库名」（postgres 用），
   * 一个字段两种含义会让「传了句柄却仍在拼库名」这类缺陷静默通过。
   */
  readonly sqlJsDatabase?: unknown
  /**
   * sql.js 用：**建库工厂**（宿主的 `initSqlJs()` 结果）。
   *
   * 与 `sqlJsDatabase` 二选一：给了句柄就不再建库。驱动自己建库时必须有它；
   * 本包不 import `sql.js`，否则 wasm 的定位方式（Vite 的 `?url` / CDN / 内联）
   * 就被写死成某一种，另一个宿主拿到 404。
   */
  readonly sqlJs?: SqlJsModule
  /**
   * sql.js 用：起始字节（单机 SQLite 交付的「读文件」结果）。
   *
   * 单独一个字段而不是复用 `database`：后者是 pg 的库名。给字节时由驱动
   * `new sqlJs.Database(bytes)` 建一份**自有**句柄，`close()` 会释放它。
   */
  readonly databaseBytes?: Uint8Array
  /**
   * sql.js 用：内存库落盘的位置。
   *
   * 与 `persistWriter` 成对出现才生效；驱动在每次写语句之后与 `close()` 时
   * 原子写回。浏览器形态不传（那里存 IndexedDB，不经过文件系统）。
   */
  readonly location?: string
  /** sql.js 落盘端口；只在给了 `location` 时需要。 */
  readonly persistWriter?: SqliteFileWriter
  /**
   * sql.js 读回起始字节的端口；给了 `location` 就需要。
   *
   * 文件不存在时返回 `undefined`（= 首次启动、空库起），驱动据此区分
   * 「没有文件」与「读失败」——后者当成空库会让下一次落盘覆盖原有数据。
   */
  readonly fileReader?: SqliteFileReader
  /**
   * 表名 / 列名覆盖（见 `naming.ts` 的 `namingWithOverrides`）。
   *
   * 挂在连接参数上而不是 `DbDriver.connect()` 的第二个参数：驱动签名只有一位，
   * 加参数就要改两份实现（pg / sql.js）与所有自定义驱动。覆盖是**本仓的建模例外**，
   * 与「用哪个方言」同属一次连接的配置，放这里最省改动面。
   *
   * 不给时用默认的 `lowerSnakeCaseNaming`（同一个对象，不是等价副本）。
   */
  readonly naming?: NamingOverrides
}

/**
 * 标识符策略：命名 + 引号。
 *
 * 不从 `spi` 直接取 `DatabaseStrategy` 是为了在**本包内**给它一个可以写注释的名字：
 * 它是读侧与写侧的**共同**输入，两处各引用一次 `spi.DatabaseStrategy` 会让
 * 「它们必须是同一个对象」这件事实看起来像巧合。
 */
export type DbStrategy = spi.DatabaseStrategy

/** 某个方言的参数占位符（从 1 开始；`?` 风格恒返回 `?`）。 */
export type PlaceholderStyle = 'numbered' | 'positional'

/**
 * 方言名。
 *
 * 只有**读取渲染**需要区分它（`jsonb` 的等值 vs SQLite 的规范签名），见
 * {@link DbConnection.dialect}。取值集合故意只有两个：本仓的交付目标就这两种
 * （`AGENTS.md` 的「PostgreSQL 与 SQLite 都是有效交付目标」），第三种方言应当
 * 先想清楚 `json` 列怎么表达，而不是悄悄回落到其中一个分支。
 */
export type DbDialect = 'postgres' | 'sqlite'

/** 生成第 `index`（从 1 开始）个占位符。 */
export function placeholderOf(style: PlaceholderStyle, index: number): string {
  return style === 'numbered' ? `$${index}` : '?'
}

/** sql.js 的 `Database` 最小面；本包不 import `sql.js` 的类型。 */
export interface SqlJsDatabase {
  exec(sql: string): unknown
  prepare(sql: string): SqlJsStatement
  export(): Uint8Array
  close(): void
  /**
   * 上一条语句改动的行数。
   *
   * **不能省**：`prepare/step` 对 `insert` / `update` / `delete` 不产出任何行，
   * 拿 `rows.length` 当 `rowCount` 会恒得 0 —— 实测症状是「PG 上 `rowCount: 1`、
   * sql.js 上 `rowCount: 0`」，而业务侧用它判断「命中没有」，于是同一个写端点
   * 只在浏览器形态看起来「什么都没改」。
   */
  getRowsModified?(): number
}

/** sql.js 的 `Statement` 最小面。 */
export interface SqlJsStatement {
  bind(params: readonly unknown[]): boolean
  step(): boolean
  get(): unknown[]
  /** sql.js 的列名；不在最小面里时由驱动做一次能力探测。 */
  getColumnNames?(): string[]
  free(): boolean
}

/** 建库工厂：宿主把自己的 `initSqlJs()` 结果传进来。 */
export interface SqlJsModule {
  Database: new (data?: Uint8Array | null) => SqlJsDatabase
}

/** sql.js 内存库写回文件的端口。 */
export interface SqliteFileWriter {
  /** 原子写入：失败不得破坏已存在的目标文件。 */
  write(location: string, bytes: Uint8Array): Promise<void>
}

/** sql.js 从文件读回起始字节的端口；文件不存在返回 `undefined`。 */
export interface SqliteFileReader {
  read(location: string): Promise<Uint8Array | undefined>
}

/** 一次写入的 SQL + 参数，由 {@link WriteExecutor} 交给驱动执行。 */
export interface WriteStatement {
  readonly sql: string
  readonly params?: readonly unknown[]
}
