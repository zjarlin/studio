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
 * `@ts-grm/sql@0.0.13` 的 `SqlClient.save()` 实现是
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
import type { EntityManager, SqlClient, spi } from '@ts-grm/core'
import type { FilterManager } from '@ts-grm/sql'
import type { NamingOverrides } from './naming.ts'

/** 事务会话：参数化 SQL + 一个绑定在该会话上的 ts-grm 客户端。 */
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
  ): Promise<{ rows: R[]; rowCount: number }>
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
  ): Promise<{ rows: R[]; rowCount: number }>
  /** 开一个事务：BEGIN / COMMIT / ROLLBACK 与归还连接都由驱动负责。 */
  transaction<T>(fn: (session: DbSession) => Promise<T>, ctx: DbOpenContext): Promise<T>
  close(): Promise<void>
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
   * sql.js 用：**已建好的内存库句柄**，连接直接用它而不是按字节新建一份。
   *
   * ## 为什么需要它（本轮实测的缺陷）
   *
   * 与 `platform-db` 的 `DbConnectOptions.sharedDatabase` 是同一条实测结论，
   * 名字不同只是因为它是另一个包的契约：
   * 「前后端不分离」的浏览器形态里同一个页面只有**一份**内存库，
   * 迁移（走 `platform-db` / TypeORM）、业务读写（走这里）、导出都必须落在它上面。
   * 各建一份的后果是「迁移成功但业务表 no such table」，而两边各自都自洽。
   *
   * 类型是 `unknown` 而不是 import `sql.js` 的类型：本包刻意不依赖 `sql.js`
   * （wasm 定位方式随宿主而异，见 `driver/sqljs.ts` 的 `SqlJsDatabase` 注释）。
   *
   * 名字不能叫 `database`：那个字段已经是「库名」（postgres 用），
   * 一个字段两种含义会让「传了句柄却仍在拼库名」这类缺陷静默通过。
   *
   * 曾经还有一个 `databaseBytes`（按字节恢复），本轮删掉：`sql.js` 的
   * `Database` 构造器只存在于宿主手里的那一份 wasm 模块上（Vite 的 `?url`、CDN、
   * 内联各不相同），本包拿不到它 —— 于是那个字段**永远没有被读过**，
   * 而「看起来能按字节恢复」比没有这个字段更糟。要按字节恢复，宿主自己
   * `new SQL.Database(bytes)` 之后把句柄传进来。
   */
  readonly sqlJsDatabase?: unknown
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

/** 一次写入的 SQL + 参数，由 {@link WriteExecutor} 交给驱动执行。 */
export interface WriteStatement {
  readonly sql: string
  readonly params?: readonly unknown[]
}
