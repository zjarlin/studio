import { spi, type AnyModel, type SqlClient } from '@ts-grm/core'
import type { Db } from './index.ts'
import { placeholderOf, type DbConnection, type DbSession, type PlaceholderStyle, type WriteStatement } from './contract.ts'
import { lowerSnakeCaseNaming } from './naming.ts'

/**
 * 写入端口。
 *
 * ## 为什么不是 `SqlClient.save()`
 *
 * `@ts-grm/sql@0.0.13` 的 `save()` 实现是
 *
 * ```js
 * async save(_input, _data, _options) { throw new Error("UnsupportedOperation") }
 * ```
 *
 * 已在真实 PostgreSQL 上实测（`wt_grm_probe`：`sql.save(...)` 抛 `UnsupportedOperation`）。
 * 上游只承诺了 `save` 的类型签名，实现留给后续版本。本仓不能等它：
 * 迁移的目标是「后端全部走 ts-grm」，而写端点占一半。
 *
 * ## 为什么也不是「自己造一个半成品 ORM」
 *
 * 这一层**不猜**表名、不猜列名、不猜主键：三样都从 ts-grm 的模型元数据反查
 * （`Entity.toTableName(strategy)` / `namingStrategy.columnName(prop)` / `entity.idProp`），
 * 所以模型改了名字，写入跟着改，不需要第二处同步。实测过这套反查：
 * `SystemPost` → `system_post`，`createTime` → `create_time`。
 *
 * 它也不做关联（`m2o` / `m2m`）：本仓的关联表（`system_user_role` 这类）是按列读写的
 * 普通表，模型里没有 relation 声明。等上游 `save()` 落地后，这一层会缩成
 * 「把 {@link WriteStatement} 交给 `session.sql.save()`」，调用方一行不用改。
 *
 * ## 边界
 *
 * 只做三件事：拼 SQL、绑参数、读回落（`RETURNING` / `changes()`）。
 * **不做**业务校验、不做审计列、不做租户过滤 —— 那是 Service 的活，
 * 放进来会让「哪条规则在哪个环境生效」变成猜。
 */

/** 一次写入的结果。`rows` 只在语句带 `RETURNING` 时非空。 */
export interface WriteResult<R extends object = Record<string, unknown>> {
  readonly rows: R[]
  readonly rowCount: number
}

/** 写入端口。与读侧的 `SqlClient` 并列，不互相替代。 */
export interface WriteExecutor {
  /**
   * 插入一行。`values` 的键是**模型属性名**（驼峰），不是列名。
   *
   * 未出现在 `values` 里的列一律不写（让库侧默认值生效）；要写 `null` 就显式传 `null`。
   */
  insert<R extends object = Record<string, unknown>>(
    model: AnyModel,
    values: Readonly<Record<string, unknown>>,
    options?: InsertOptions,
  ): Promise<WriteResult<R>>
  /**
   * 按主键更新。`values` 同上；主键不从 `values` 里取，避免「改 id」这种静默越界。
   */
  update(
    model: AnyModel,
    id: unknown,
    values: Readonly<Record<string, unknown>>,
  ): Promise<WriteResult>
  /** 按主键删除。 */
  delete(model: AnyModel, id: unknown): Promise<WriteResult>
  /** 自定义条件删除（批量删除、按关联清表）。条件写**列名**，调用方负责参数化。 */
  deleteWhere(model: AnyModel, where: WriteWhere): Promise<WriteResult>
  /** 一条裸语句。只给出「必须走方言差异」的少数场合（`changes()` 之类）。 */
  raw<R extends object = Record<string, unknown>>(
    sql: string,
    params?: readonly unknown[],
  ): Promise<WriteResult<R>>

  /**
   * 在一个事务里跑 `fn`；`fn` 抛错则整批回滚。
   *
   * 为什么必须在这里而不是让调用方拿 `Db.transaction()`：一次 `create` 往往要写
   * 主行 + 若干关联表。逐条自动提交会让「主行成功、关联表失败」留下半条数据，
   * 而这种残留不会报错、只会让后续读到一个不完整的对象。把入口收在这里，
   * 「哪些写是原子的」在调用点上就能看出来。
   */
  atomic<T>(fn: (session: DbSession) => Promise<T>): Promise<T>

  /**
   * 事务内的同一个端口（语句走 `session`，SQL 构造一行不变）。
   *
   * `session.sql` 是绑在同一事务上的 ts-grm 客户端，所以写完之后可以直接用它读回
   * 未提交的行 —— 不需要「插一条再查一次池」那种会读到旧快照的写法。
   */
  inTransaction(session: DbSession): WriteExecutor
}

export interface InsertOptions {
  /**
   * 要读回的列（**模型属性名**）。
   *
   * 缺省不读回：PostgreSQL 的 `INSERT ... RETURNING` 支持任意列，
   * 但 sql.js 的 `RETURNING` 由 SQLite 支持而 `sql.js` 的 `exec/prepare` 走两条路径，
   * 少了这一位就没法让调用方自己决定「要不要多一次往返」。
   */
  readonly returning?: readonly string[]
}

/**
 * 条件片段。
 *
 * `sql` 里写**原始列名**（`system_user_role.user_id = $1`），不由这一层翻译：
 * 批量删除这类条件经常跨两张表（`exists (select 1 from ...)`），
 * 用属性名表达不了。参数化责任在调用方 —— 这也是它只出现在
 * `deleteWhere` / `raw` 两个显式入口的原因。
 */
export interface WriteWhere {
  readonly sql: string
  readonly params?: readonly unknown[]
}

/** 从 `Db` 造一个写入端口。 */
export function createWriteExecutor(db: Db, driver?: string): WriteExecutor {
  const connectionOf = (): DbConnection => db.connection(driver)
  /** 池上执行：每条语句可能落到不同连接，这是 `query()` 的语义。 */
  const poolRun: RunFunction = async (statement) =>
    await connectionOf().query(statement.sql, statement.params)
  /** 本方言的占位符风格；同名驱动只有一个池，风格与具体连接无关。 */
  const styleOf = (): PlaceholderStyle => connectionOf().placeholder

  return {
    ...columnPort(poolRun, styleOf),
    /** 在事务里跑；`fn` 抛错则整批回滚。 */
    atomic: async <T>(fn: (session: DbSession) => Promise<T>): Promise<T> =>
      await db.transaction(fn, driver),
    /**
     * 事务内的同一个端口。
     *
     * 为什么不是「换个连接的同一个端口」：`DbConnection` 是池，池上每条语句
     * 都可能落到不同连接。要「这几条语句在同一个事务里」，只能换掉**执行器**，
     * SQL 构造一行都不变 —— 这正是 {@link columnPort} 存在的理由：`run` 是可换的，
     * 语句生成只有一份。复制一份 SQL 拼接会让「池上的 SQL」与「事务里的 SQL」
     * 在两次修改后悄悄分叉，而症状是「单独跑对、一进事务就错列」。
     */
    inTransaction: (session: DbSession): WriteExecutor => {
      const run = sessionRunOf(session)
      return {
        ...columnPort(run, styleOf),
        // 已经在事务里：不再开一个新事务（PG 上是 savepoint，sql.js 上
        // `begin` 套 `begin` 直接语法错）。直接把当前会话交给回调。
        atomic: async <T>(fn: (session: DbSession) => Promise<T>): Promise<T> => await fn(session),
        inTransaction: (inner: DbSession): WriteExecutor => sessionPort(inner, styleOf),
      }
    },
  }
}

/** 会话上的执行器：落在**同一条**已签出的连接上。 */
function sessionRunOf(session: DbSession): RunFunction {
  return async (statement) => await session.query(statement.sql, statement.params)
}

/** 事务端口：`atomic` 退化为「不换边界」，`inTransaction` 允许继续换会话（savepoint 场景）。 */
function sessionPort(session: DbSession, styleOf: () => PlaceholderStyle): WriteExecutor {
  return {
    ...columnPort(sessionRunOf(session), styleOf),
    atomic: async <T>(fn: (inner: DbSession) => Promise<T>): Promise<T> => await fn(session),
    inTransaction: (inner: DbSession): WriteExecutor => sessionPort(inner, styleOf),
  }
}

/** 一次写入的执行器：把语句送到某个具体媒介（池 / 会话）。 */
type RunFunction = <R extends object>(statement: WriteStatement) => Promise<WriteResult<R>>

/**
 * 用给定执行器与占位符风格造一个**列级**端口（五个语句方法）。
 *
 * 单条 SQL 的构造只在**这里**发生一次：池版本与事务版本都用它，所以两边的
 * INSERT / UPDATE / DELETE 语句逐字相同。
 */
function columnPort(
  run: RunFunction,
  styleOf: () => PlaceholderStyle,
): Omit<WriteExecutor, 'atomic' | 'inTransaction'> {
  return {
    async insert(model, values, options) {
      const entity = metadataOf(model)
      const entries = entity.entriesOf(values)
      if (entries.length === 0) {
        throw new Error(`grm-db: 插入 ${entity.table} 时没有任何列（values 为空）`)
      }
      return await run(insertStatementOf(entity, entries, options, styleOf()))
    },

    async update(model, id, values) {
      const entity = metadataOf(model)
      const entries = entity.entriesOf(values)
      // 空 SET 会生成 `UPDATE t SET WHERE ...`（语法错）。这里显式返回 0 行，
      // 语义是「没有要写的东西」，比抛错更接近调用方的意图（例如只改了关联表）。
      if (entries.length === 0) return { rows: [], rowCount: 0 }
      return await run(updateStatementOf(entity, entries, id, styleOf()))
    },

    async delete(model, id) {
      const entity = metadataOf(model)
      const placeholder = placeholderOf(styleOf(), 1)
      return await run({
        sql: `delete from ${entity.quotedTable} where ${entity.quote(entity.idColumn)} = ${placeholder}`,
        params: [id],
      })
    },

    async deleteWhere(model, where) {
      const entity = metadataOf(model)
      return await run({ sql: `delete from ${entity.quotedTable} where ${where.sql}`, params: where.params ?? [] })
    },

    async raw(sql, params) {
      return await run({ sql, params: params ?? [] })
    },
  }
}

/** INSERT 语句：列集合、占位符、可选 `RETURNING` 都从元数据推出来。 */
function insertStatementOf(
  entity: EntityMetadata,
  entries: readonly WriteColumn[],
  options: InsertOptions | undefined,
  style: PlaceholderStyle,
): WriteStatement {
  const columns = entries.map((entry) => entity.quote(entry.column)).join(', ')
  const placeholders = entries.map((_, index) => placeholderOf(style, index + 1)).join(', ')
  const returning = (options?.returning ?? []).map((name) => entity.quote(entity.columnOf(name)))
  const sql = [
    `insert into ${entity.quotedTable} (${columns})`,
    `values (${placeholders})`,
    ...(returning.length === 0 ? [] : [`returning ${returning.join(', ')}`]),
  ].join(' ')
  return { sql, params: entries.map((entry) => entry.value) }
}

/** UPDATE 语句：主键不从 `values` 里取，避免「顺手改 id」这种静默越界。 */
function updateStatementOf(
  entity: EntityMetadata,
  entries: readonly WriteColumn[],
  id: unknown,
  style: PlaceholderStyle,
): WriteStatement {
  const set = entries
    .map((entry, index) => `${entity.quote(entry.column)} = ${placeholderOf(style, index + 1)}`)
    .join(', ')
  const sql = `update ${entity.quotedTable} set ${set} where ${entity.quote(entity.idColumn)} = ${placeholderOf(style, entries.length + 1)}`
  return { sql, params: [...entries.map((entry) => entry.value), id] }
}

/** 一列的落库形状：目标列名 + 待绑定值。 */
interface WriteColumn {
  readonly column: string
  readonly value: unknown
}

/** 模型元数据里写入需要的那几位。 */
interface EntityMetadata {
  readonly table: string
  readonly quotedTable: string
  readonly idColumn: string
  /** 属性名 → 列名；未知属性直接抛，避免「写了一个拼错的键却静默丢弃」。 */
  columnOf(name: string): string
  /** 把 `{属性名: 值}` 翻成 `[{column, value}]`，顺序固定（插入 / SET 子句要稳定）。 */
  entriesOf(values: Readonly<Record<string, unknown>>): WriteColumn[]
  quote(column: string): string
}

/**
 * 从 ts-grm 模型读出表名 / 列名 / 主键。
 *
 * 三个 API 都是**上游非类型化但运行时稳定**的：`spi.Entity.of(model)` 与
 * `Entity.toTableName(strategy)` 在 ts-grm 的迁移工具里也是同一个用法
 * （见 `ts-grm-migrate` 的 `src/vendor/ts-grm.ts`），所以这里不是「摸私有字段」，
 * 而是上游自己在用的那条路径。
 *
 * `quote` 用 ts-grm 驱动的 `quoteIdentifier`：它会按方言决定要不要加引号
 * （PostgreSQL 的保留字要加，sql.js 一般不加）。手写引号在 sql.js 上会变成
 * `"constant"` 字面量，静默返回错值。
 */
function metadataOf(model: AnyModel): EntityMetadata {
  const entity = spi.Entity.of(model) as unknown as {
    readonly name: string
    readonly idProp: spi.EntityProp
    readonly declaredPropMap: ReadonlyMap<string, spi.EntityProp>
    toTableName(strategy: { namingStrategy: unknown; keywordStrategy: unknown }): string
  }
  const strategy = {
    namingStrategy: lowerSnakeCaseNaming,
    keywordStrategy: quoteStrategy,
  }
  const table = entity.toTableName(strategy as never)
  const quotedTable = quoteStrategy.quoteIdentifier(table)
  const columns = new Map<string, string>()
  for (const [name, prop] of entity.declaredPropMap) {
    columns.set(name, lowerSnakeCaseNaming.columnName(prop as never))
  }
  const idColumn = columns.get(entity.idProp.name)
  if (idColumn === undefined) {
    throw new Error(`grm-db: 模型 ${entity.name} 的主键 "${entity.idProp.name}" 不在列集合里`)
  }
  return {
    table,
    quotedTable,
    idColumn,
    columnOf(name) {
      const column = columns.get(name)
      if (column === undefined) {
        throw new Error(`grm-db: 模型 ${entity.name} 没有属性 "${name}"`)
      }
      return column
    },
    entriesOf(values) {
      const entries: { column: string; value: unknown }[] = []
      for (const [name, value] of Object.entries(values)) {
        entries.push({ column: this.columnOf(name), value })
      }
      return entries
    },
    quote: (column) => quoteStrategy.quoteIdentifier(column),
  }
}

/**
 * 引号策略。
 *
 * 只加「必须加」的那一批：PostgreSQL 的保留字与小写化会改变语义的标识符。
 * 本仓的列名全是小写 snake_case，不加引号在两边都成立；但 `user` / `order` / `desc`
 * 这类列在 PostgreSQL 上不加引号会直接语法错，所以判定表是必须的。
 *
 * 与 ts-grm 的 `PostgresNodeRender` 同一套判据：关键字加引号、其余原样。
 * sql.js 那边 `quoteIdentifier` 不加引号也合法，所以这里只需要一份。
 */
const RESERVED = new Set([
  'all', 'analyse', 'analyze', 'and', 'any', 'array', 'as', 'asc', 'asymmetric', 'authorization',
  'between', 'binary', 'both', 'case', 'cast', 'check', 'collate', 'column', 'constraint', 'create',
  'cross', 'current_date', 'current_role', 'current_time', 'current_timestamp', 'current_user',
  'default', 'deferrable', 'desc', 'distinct', 'do', 'else', 'end', 'except', 'false', 'for',
  'foreign', 'freeze', 'from', 'full', 'grant', 'group', 'having', 'ilike', 'in', 'initially',
  'inner', 'insert', 'intersect', 'into', 'is', 'isnull', 'join', 'leading', 'left', 'like',
  'limit', 'localtime', 'localtimestamp', 'natural', 'not', 'notnull', 'null', 'offset', 'on',
  'only', 'or', 'order', 'outer', 'overlaps', 'placing', 'primary', 'references', 'returning',
  'right', 'select', 'session_user', 'similar', 'some', 'symmetric', 'table', 'then', 'to',
  'trailing', 'true', 'union', 'unique', 'user', 'using', 'verbose', 'when', 'where', 'window', 'with',
])

const quoteStrategy = {
  quoteIdentifier(value: string): string {
    return RESERVED.has(value.toLowerCase()) ? `"${value}"` : value
  },
}
