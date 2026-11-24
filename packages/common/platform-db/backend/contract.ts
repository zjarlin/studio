/**
 * 连接契约。
 *
 * 只有一层：`query` / `transaction` / `persist` / `close`。**没有实体层**。
 *
 * ## 为什么这里不再有 `manager()` / `repository()` / `setEntities()`
 *
 * 本包曾用 TypeORM 并提供实体层（`EntitySchema` + `Repository`）。2026-12-05 起
 * 业务读写全部走 `@zjarlin/grm-db`（ts-grm），本包的实体注册表与仓库入口**零消费者**：
 *
 * ```
 * $ grep -rn 'setEntities\|addEntities\|removeEntities\|entityNames' --include='*.ts' \
 *     studio/packages backend-ts/src | grep -v platform-db/
 * （只剩注释里「迁移前这里是 …」的历史说明）
 * $ grep -rn '\.manager()\|\.repository(' --include='*.ts' studio/packages backend-ts/src \
 *     | grep -v platform-db/
 * （同上，只剩 entity-model 的注释）
 * ```
 *
 * 留下它们的实际后果是「同一个库里两套写路径」：TypeORM 的 `Repository` 与
 * `grm-db` 的 `inserts/updates` 各拼一份 SQL，方言差异（bigint 的 CAST、`ilike` 的
 * 转义、`returning` 的支持面）就在两处各自演化。所以整层删掉，本包只保留
 * **没有实体概念**的原语：迁移引擎（`system-database`）与启动门禁要的正是这些。
 *
 * 业务默认路径因此变成：`@zjarlin/grm-db` 的端口。本包只服务「建表之前」的阶段。
 */

/**
 * 一次查询的返回。**两个字段都有语义**，不要只看其中一个。
 */
export interface DbQueryResult<R = Record<string, unknown>> {
  /** 命中的行（`RETURNING` / `SELECT` 有，纯写操作是空数组）。 */
  readonly rows: R[]
  /**
   * 驱动报告的受影响行数（pg 的 `rowCount`、sql.js 的 `getRowsModified()`）。
   *
   * `DELETE` / `UPDATE` 不带 `RETURNING` 时它是**唯一**能判断「命中没有」的字段 ——
   * 用 `rows.length` 会恒得 0，症状是「删除永远报 404」。
   */
  readonly affected: number
}

/** 驱动在事务里看到的东西：`query` 与池上那次调用**同一会话**。 */
export interface DbSession {
  query<R extends object = Record<string, unknown>>(
    text: string,
    params?: readonly unknown[],
  ): Promise<DbQueryResult<R>>
}

/**
 * 一条已打开的连接。
 *
 * `dialect` 只用于诊断与 SQL 分支（`?` → `$n` 的转换在调用方按它决定），
 * 业务包不该读它做逻辑分支 —— 那条判断属于 `grm-db` 的端口。
 */
export interface DbConnection {
  readonly driver: string
  readonly dialect: string
  query<R extends object = Record<string, unknown>>(
    text: string,
    params?: readonly unknown[],
  ): Promise<DbQueryResult<R>>
  /** 开一个事务；`fn` 抛错即回滚并冒泡原始错误。 */
  transaction<T>(fn: (session: DbSession) => Promise<T>): Promise<T>
  /**
   * sql.js 方言的**内存库句柄**（`{ exec, prepare, export, close }`）。
   *
   * 浏览器形态里同一个页面只有一份内存库：迁移跑在它上面，`grm-db` 也要复用它。
   * 各建一份的实测症状是「迁移成功但业务表 no such table」，而两边各自都自洽。
   * PostgreSQL 上不提供这个成员 —— pg 那边没有「一份内存库」的概念。
   */
  sqlJsDatabase?(): unknown
  /**
   * 把当前连接中的可变状态刷入外部存储。
   *
   * PostgreSQL 不需要该能力；sql.js 用它把内存数据库原子导出到文件。
   * 调用方不应依赖方言分支，存在即可在写入后统一调用。
   */
  persist?(): Promise<void>
  /** 关闭连接；sql.js 配置了文件位置时，关闭前先完成最后一次持久化。 */
  close(): Promise<void>
}

/**
 * sql.js 内存库写回文件的端口。
 *
 * ## 为什么是端口而不是直接 `import { writeFile } from "node:fs/promises"`
 *
 * 本包的 `backend/` 会整个进浏览器产物（`backend-ts/src/browser-runtime.ts` 建
 * sql.js 连接）。把实现做成注入端口后，浏览器图里不再出现 `node:fs/promises`；
 * 而「谁提供文件系统」变成装配处显式回答的问题，而不是模块顶层的一句 import。
 *
 * 实测口径（okm252，Vite 8 / rolldown）：注入前 `vite build` 对连接文件报
 * `node:fs/promises`、`node:path` 两条 externalized（打包能过、调用点变 `undefined`）；
 * 改为端口后该文件 0 条。
 */
export interface SqliteFileWriter {
  /** 原子写入：失败不得破坏已存在的目标文件。 */
  write(location: string, bytes: Uint8Array): Promise<void>
}

/**
 * 从文件读回内存库字节的端口（Node / Bun 形态的 `location` 语义）。
 *
 * 与 {@link SqliteFileWriter} 分开声明：只写不读的调用方（纯内存库 + 定期落盘）
 * 不该被迫实现读。文件不存在时返回 `undefined`（= 空库起），不是抛错 ——
 * 「首次启动还没有库文件」是正常路径。
 */
export interface SqliteFileReader {
  read(location: string): Promise<Uint8Array | undefined>
}

/**
 * sql.js 的 `Database` 最小面。
 *
 * 只声明本包真正会调的成员；不 import `sql.js` 的类型，因为 wasm 从哪来由宿主决定
 * （Vite 的 `?url`、CDN、内联 base64），包一旦 import 就把这件事写死成某一种。
 */
export interface SqlJsDatabase {
  exec(sql: string): unknown
  prepare(sql: string): SqlJsStatement
  export(): Uint8Array
  close?(): void
  /**
   * 上一条语句改动的行数。
   *
   * **不能省**：`prepare/step` 对 `insert` / `update` / `delete` 不产出任何行，
   * 拿 `rows.length` 当 `affected` 会恒得 0（实测 `sql.js` 1.16 有这个成员）。
   */
  getRowsModified?(): number
}

export interface SqlJsStatement {
  bind(params: readonly unknown[]): boolean
  step(): boolean
  get(): unknown[]
  /** `sql.js` 的标准成员：按列名取一行。缺失时退回 `get()` + `getColumnNames()`。 */
  getAsObject?(): Record<string, unknown>
  getColumnNames?(): string[]
  free(): boolean
}

/** 建库工厂：宿主把自己的 `initSqlJs()` 结果传进来。 */
export interface SqlJsModule {
  Database: new (data?: Uint8Array | null) => SqlJsDatabase
}

export interface DbConnectOptions {
  /**
   * 完整连接串；与拆开的 host/port 同时存在时由驱动决定用哪个。
   *
   * 显式带 `| undefined`：宿主可能开 `exactOptionalPropertyTypes`，那种模式下
   * `{ url: maybeUndefined }` 不能赋给 `url?: string`。
   */
  readonly url?: string | undefined
  readonly host: string
  readonly port: number
  /**
   * 库名（postgres）。sql.js 方言接受**已有字节**（浏览器侧没有文件系统，
   * 内存库只能靠「先把字节准备好、再交给驱动」来恢复）。
   */
  readonly database: string | Uint8Array
  readonly user: string
  readonly password: string
  /**
   * sql.js 专用：内存库导出到文件时用；`undefined` = 纯内存、进程退出即消失。
   *
   * 与 `database` 传字节互斥：给 `location` 时驱动读文件，字节被忽略。
   */
  readonly location?: string | undefined
  /**
   * 给 `location` 落盘时用的写入端口；只有 Node / Bun 形态需要。
   *
   * 不提供而给了 `location` 是装配缺陷（会抛错说明该给哪个实现），
   * 因为「静默不落盘」会让数据看起来写进去了、重启就消失。
   */
  readonly persistWriter?: SqliteFileWriter | undefined
  /** 给 `location` 读回起始字节的端口；与 `persistWriter` 成对注入。 */
  readonly fileReader?: SqliteFileReader | undefined
  /**
   * sql.js 专用：建库工厂。没有现成句柄时（空库 / 从字节 / 从文件恢复）用它建。
   *
   * 不给也不给句柄是装配缺陷：本包**不** import `sql.js`，否则 wasm 的位置就被写死。
   */
  readonly sqlJs?: SqlJsModule | undefined
  /**
   * sql.js 专用：**已建好的内存库句柄**，连接直接用它而不是新建一份。
   *
   * ## 为什么需要它
   *
   * 「前后端不分离」的浏览器形态里，同一个页面只有一份内存库：迁移、业务读写、
   * 导出都必须落在它上面。各建一份的后果是「迁移成功但业务表 no such table」，
   * 而两边各自都自洽。实测共用后双向可见：
   *
   * ```
   * 给连接建库、再从共享句柄侧插一行，连接读得到
   * ```
   *
   * 与 `database` 传字节互斥：给句柄时字节被忽略（句柄本来就带着数据）。
   */
  readonly sqlJsDatabase?: unknown
  readonly logging: boolean
  /** 连接建立失败就抛错的时限（毫秒）。 */
  readonly connectTimeoutMillis: number
}

export interface DbDriver {
  readonly name: string
  /** 方言标识（`postgres` / `sqlite`），仅诊断与占位符转换用。 */
  readonly dialect: string
  connect(options: DbConnectOptions): Promise<DbConnection>
}
