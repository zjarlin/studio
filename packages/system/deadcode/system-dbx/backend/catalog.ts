import { namedResultOf } from '@zjarlin/tgm-ext/backend'
/**
 * 左树要的两份数据：**有哪些表**、**一张表有哪些列**。
 *
 * ## 为什么不用 `tgm-ext` 的 `tableNamesOf` / `tableSchemaOf`
 *
 * 那两条是给**登记**用的，判据比工作台需要的多得多：
 *
 * | 它回答的 | 工作台要不要 |
 * | --- | --- |
 * | 主键是不是库生成的（`generatedKey`） | 不要（不做行级编辑） |
 * | 每一列是不是 `GENERATED ALWAYS`（`generatedAlways`） | 不要 |
 * | 主键同时是外键时指向哪张表（`referencedTable`） | 不要 |
 * | 整数位宽（`integerWidth`，给发号器用） | 不要 |
 *
 * 而它的代价是**每张表一次查询**：实测 152 张表 / 1651 列，PG 上 3.9 秒
 * （`tableSchemaOf` 逐表跑），而两条聚合查询合计 200 毫秒。左树在每次打开页面时
 * 都要重取一次，3.9 秒的等待与 200 毫秒是两种产品。
 *
 * 所以这里各写一条**聚合**查询，并且方言分支只在这里出现一次
 * （`listTables` / `listColumns` 各三行）。`./quoting.ts` **不**放这些 SQL：
 * 那个文件的判据是「跟着事务语义变的东西」，而内省 SQL 跟着系统表变 ——
 * 两者的修改理由不同，合在一起会让「加一个方言要改哪几个文件」变成猜。
 *
 * ## 表名是**数据**，不是标识符
 *
 * 列查询必须按表名过滤，而表名来自用户库（可以是任意字符串）。因此：
 *
 * - PostgreSQL 用 `$1` 参数（`information_schema` 的 `table_name` 是 `text` 列）；
 * - SQLite 用**表值函数** `pragma_table_info(?)` —— 实测参数绑定成立
 *   （`select * from pragma_table_info(?)`），而 `pragma table_info(:name)` 那条
 *   老写法拼不出参数（它要的是字面量）。
 *
 * 不用 `strategy.keywordStrategy.quoteIdentifier()` 拼：实测它只给**关键字**加引号，
 * 既不转义内嵌的 `"`，也不给非 ASCII 标识符加引号 —— 拿它拼用户输入就是注入。
 */

import type { DbConnection, Dialect } from '@zjarlin/tgm-ext/contract'

/** 左树里的一行。 */
export interface TableEntry {
  readonly table: string
  readonly columnCount: number
  /** 只在**单列主键**时给出；复合主键是 `null`（见 `shared/index.ts` 的注释）。 */
  readonly primaryKey: string | null
}

/** 一列的库侧事实。 */
export interface ColumnEntry {
  readonly name: string
  readonly dataType: string
  readonly nullable: boolean
  readonly default: string | null
  readonly primaryKey: boolean
  readonly generated: boolean
}

/** 内省只需要连接的这三位（与 `tgm-ext` 的 `SchemaConnection` 同形，但不 import 它的语义）。 */
export interface CatalogConnection {
  readonly dialect: DbConnection['dialect']
  rawSql(text: string, params?: readonly unknown[]): Promise<readonly (readonly unknown[])[]>
}

/**
 * PostgreSQL：一张表的「列数 + 单列主键」。
 *
 * ## 为什么 `primary_key` 用 `max(column_name)`
 *
 * 复合主键的「哪一列是主键」这个问题没有答案，而工作台只需要「按主键排序」这一个
 * 用途 —— 复合主键在那里同样没有答案。于是判据是：**先按约束聚一次，只留
 * `count(*) = 1` 的约束**，再 `max()` 把唯一那列取出来；复合主键被 `having`
 * 过滤掉，`left join` 之后自然是 `null`。
 *
 * 用 `max()` 而不是 `min()` 只因为「聚合里必须选一个」；两者在 `count(*) = 1`
 * 的分组上等价。
 *
 * ## `materialized` 是有意的
 *
 * PG 12+ 的 CTE 默认可能被内联，而这里两个 CTE 都被**两次**引用（`count` 与
 * `join`），内联会让 `information_schema` 那几条视图被算两遍。`materialized`
 * 把它钉成一次。实测（152 张表 / 1651 列）：冷 52ms、热 18ms。
 */
const POSTGRES_TABLES_SQL = `with pk as materialized (
  select tc.table_name as table_name, max(kcu.column_name) as column_name
    from information_schema.table_constraints tc
    join information_schema.key_column_usage kcu
      on kcu.constraint_name = tc.constraint_name
     and kcu.constraint_schema = tc.constraint_schema
   where tc.constraint_type = 'PRIMARY KEY' and tc.table_schema = current_schema()
   group by tc.constraint_schema, tc.constraint_name, tc.table_name
  having count(*) = 1
), wide as materialized (
  select table_name, count(*) as column_count
    from information_schema.columns
   where table_schema = current_schema()
   group by table_name
)
select t.table_name as table_name,
       coalesce(w.column_count, 0) as column_count,
       pk.column_name as primary_key
  from information_schema.tables t
  left join wide w on w.table_name = t.table_name
  left join pk on pk.table_name = t.table_name
 where t.table_schema = current_schema() and t.table_type = 'BASE TABLE'
 order by t.table_name`

/**
 * SQLite：同一份事实，表名取自 `sqlite_master`。
 *
 * ## 为什么不用 `pragma_table_list`
 *
 * 它多两列（`ncol` / `strict`）看起来更省事，但实测（sql.js 1.17）**它不过滤内部表**：
 * `where schema = 'main'` 之后仍然列出 `sqlite_schema` 与 `sqlite_sequence`。
 * 于是「哪些是用户表」这个判据还是得再加一条 `not like 'sqlite\_%'` —— 那就回到
 * 了 `sqlite_master`，而多一条路径只会多一处可能不一致。
 *
 * `sqlite_master` 与 `tgm-ext` 的 `tableNamesOf()` **逐字同一条查询**：这个判据
 * 「什么算用户表」本来就只有一份答案，不因为消费方不同而变。
 *
 * ## 列数为什么走 `pragma_table_info`
 *
 * `sqlite_master` 没有列数，而 `ncol` 是解析缓存的一部分。`pragma_table_info(name)`
 * 是权威值，每张表一次的代价在实测里是 4 张表 1ms。
 */
const SQLITE_TABLES_SQL = `select m.name as table_name,
       (select count(*) from pragma_table_info(m.name)) as column_count,
       (select case when count(*) = 1 then max(name) else null end
          from pragma_table_info(m.name) where pk > 0) as primary_key
  from sqlite_master m
 where m.type = 'table' and m.name not like 'sqlite\\_%' escape '\\'
 order by m.name`

/**
 * PostgreSQL 的列：`information_schema.columns` + 一条 `is_primary` 子查询。
 *
 * `is_identity` / `nextval(` 是「值由库生成」的两个来源（与 `tgm-ext` 的
 * `TableColumn.generated` 同一判据：identity 与 serial 语义相同）。
 */
const POSTGRES_COLUMNS_SQL = `select c.column_name as column_name,
       c.data_type as data_type,
       c.is_nullable as is_nullable,
       c.column_default as column_default,
       (c.is_identity = 'YES' or coalesce(c.column_default, '') ~ '^nextval\\(') as generated,
       exists (
         select 1 from information_schema.table_constraints tc
         join information_schema.key_column_usage kcu
           on kcu.constraint_name = tc.constraint_name
          and kcu.constraint_schema = tc.constraint_schema
         where tc.constraint_type = 'PRIMARY KEY'
           and tc.table_schema = c.table_schema
           and tc.table_name = c.table_name
           and kcu.column_name = c.column_name
       ) as is_primary
  from information_schema.columns c
 where c.table_schema = current_schema() and c.table_name = $1
 order by c.ordinal_position`

/**
 * SQLite 的列：表值函数 + 参数绑定。
 *
 * `notnull` 与 `pk` 都是 **0/1**（不是布尔）。主键列**恒非空** —— 这一条是
 * `tgm-ext` 内省里唯一「不照抄库上写的」的地方，判据相同：`INTEGER PRIMARY KEY`
 * 是 rowid 别名，`pragma` 对它报 `notnull = 0`，但那一列永远读不出 NULL。
 * 照抄会让同一张表在两种方言上给出两种「可空」。
 */
const SQLITE_COLUMNS_SQL = `select name as column_name,
       type as data_type,
       -- 主键列恒非空（rowid 别名给了 NULL 会被替换成新号，永远读不出 NULL）。
       -- not_null 是「非空」的正向标记，所以主键写 1。
       case when pk > 0 then 1 else "notnull" end as not_null,
       dflt_value as column_default,
       -- rowid 别名（单列 INTEGER PRIMARY KEY）的值由库补，判据与 tgm-ext 的同名逻辑一致。
       case when pk > 0 and upper(trim(type)) = 'INTEGER' then 1 else 0 end as generated,
       pk > 0 as is_primary
  from pragma_table_info(?)
 order by cid`

/** 当前连接上的用户表。 */
export async function listTables(connection: CatalogConnection): Promise<readonly TableEntry[]> {
  const sql = catalogSqlOf(connection.dialect, SQLITE_TABLES_SQL, POSTGRES_TABLES_SQL, '表目录')
  const result = namedResultOf<{
    table_name: unknown
    column_count: unknown
    primary_key: unknown
  }>(await connection.rawSql(sql))
  return result.rows.map((row) => ({
    table: String(row.table_name),
    // `count(*)` 在 PG 上返回 bigint → `pg` 给字符串；SQLite 给数字。统一成 number。
    columnCount: Number(row.column_count),
    primaryKey: row.primary_key === null || row.primary_key === undefined
      ? null
      : String(row.primary_key),
  }))
}

/**
 * 一张表的列。表不存在时返回**空数组**（不抛）。
 *
 * 空数组而不是错误，判据与 `tgm-ext` 的同名函数一致：`information_schema` 与
 * `pragma` 对不存在的表都只是「查不到行」。而左树会先列一遍表，点到刚被别的会话
 * 删掉的表是常态 —— 那时页面该显示「这张表不存在了」，不该弹一个 500。
 */
export async function listColumns(
  connection: CatalogConnection,
  table: string,
): Promise<readonly ColumnEntry[]> {
  if (table.length === 0) return []
  const sql = catalogSqlOf(connection.dialect, SQLITE_COLUMNS_SQL, POSTGRES_COLUMNS_SQL, '列目录')
  // 参数风格由驱动决定（`$1` / `?`），但**位置**一致：两条语句都只有一个占位符。
  const result = namedResultOf<{
    column_name: unknown
    data_type: unknown
    is_nullable?: unknown
    not_null?: unknown
    column_default: unknown
    generated: unknown
    is_primary: unknown
  }>(await connection.rawSql(sql, [table]))
  return result.rows.map((row) => ({
    name: String(row.column_name),
    dataType: String(row.data_type ?? ''),
    // 两种方言给的是**两种形状**：PG 给 `'YES'/'NO'`，SQLite 给 `not_null` 的 0/1。
    // 归一成「是不是可空」放在下面，判据一处（{@link nullableOf}）。
    nullable: nullableOf(connection.dialect, row),
    default: row.column_default === null || row.column_default === undefined
      ? null
      : String(row.column_default),
    primaryKey: truthy(row.is_primary),
    generated: truthy(row.generated),
  }))
}

/**
 * 两种方言的「可空」判据。
 *
 * PG 的 `information_schema.columns.is_nullable` 是 `'YES'` / `'NO'`；
 * SQLite 的 `pragma_table_info.not_null` 是 0/1（`nullable = !not_null`）。
 *
 * 为什么单列一个函数：把这个字段当布尔用（`if (row.is_nullable)`）会让 `'NO'`
 * 为真 —— 于是**每一列都可空**，而页面上那只是个不起眼的提示。
 *
 * 未交付的方言显式拒绝：`Dialect` 是上游 `Dialect`（含 mysql / oracle），
 * 它们的内省语句与列形状都不一样，不能按 PG 猜。
 */
function nullableOf(dialect: Dialect, row: Record<string, unknown>): boolean {
  switch (dialect) {
    case 'sqlite':
      return Number(row.not_null) === 0
    case 'postgres':
      return pgNullableOf(row.is_nullable)
    default:
      throw new Error(`SQL 工作台：方言 ${JSON.stringify(dialect)} 没有列内省实现`)
  }
}

/** PG 的 `is_nullable` 读值：`'YES'` / `'NO'`（驱动给字符串，不排除布尔）。 */
function pgNullableOf(value: unknown): boolean {
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return value !== 0
  return String(value).toUpperCase() === 'YES'
}

/** 目录 SQL 只有两种：SQLite 的 `pragma` 与 PG 的 `information_schema`。 */
function catalogSqlOf(
  dialect: Dialect,
  sqliteSql: string,
  postgresSql: string,
  what: string,
): string {
  switch (dialect) {
    case 'sqlite':
      return sqliteSql
    case 'postgres':
      return postgresSql
    default:
      throw new Error(`SQL 工作台：方言 ${JSON.stringify(dialect)} 没有${what}实现`)
  }
}

/** PG 的 `exists(...)` 给 `true`/`'true'`/`'t'`，sql.js 给 0/1 —— 三种都认。 */
function truthy(value: unknown): boolean {
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return value !== 0
  const text = String(value).toLowerCase()
  return text === 'true' || text === 't' || text === '1'
}
