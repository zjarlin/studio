/**
 * 运行期**表结构内省**：一张表到底有哪些列、每一列是什么类型、有没有库侧默认值。
 *
 * ## 为什么必须问库，而不能从契约推
 *
 * 契约的 `properties` 里混着三种东西：
 *
 * 1. **真列**（`name` → `name`、`receiveTypes` → `receive_types jsonb`）；
 * 2. **关联**（`device` / `processor` / `account` / `thingModel` / `protocol`）——
 *    库里**没有**这一列，值要从另一张表取；
 * 3. **计算值**（`storedFile.url` = `/infra/file/content/<id>`）。
 *
 * 三者里只有第一类能进 SQL 的投影与 `INSERT` 的列集合。而契约里能区分它们的信息
 * **不存在**：`type: object` 的 `updater` 是 `bigint` 列，`type: object` 的 `device`
 * 不是列 —— 按 `type` 判会把前者漏掉（`updater` 就不写了）、或者把后者拼进 SQL
 * （`column "device" does not exist`）。
 *
 * 所以判据只能是「这个名字在表里有没有」。这跟本仓其它 129 张静态表的做法不同：
 * 那些表有手写的列声明，这 17 张没有（它们的存在意义就是「不写代码」）。
 *
 * ## 为什么还要 `dataType` 与 `default`
 *
 * | 用途 | 需要的位 |
 * | --- | --- |
 * | 读侧按类型序列化（`bigint` → 字符串、`timestamp` → `yyyy-MM-dd HH:mm:ss`） | `dataType` |
 * | 描述符的列类型映射（`jsonb` 落 `varchar`、`timestamp` 落 `varchar`） | `dataType` |
 * | 写侧「必填但有默认值 ⇒ 不校验」（Kotlin `hasDefaultValue`） | `default` |
 * | 写侧「没提交也要出现在响应里」（`modifiedEntity` 的默认值属性） | `default` |
 *
 * 后两条是**契约里根本没有**的信息：`LowcodeSchemaProperty` 的 19 个字段里没有
 * `default`。它只存在于实体声明，而这几张表没有实体声明 —— 于是唯一来源就是
 * `information_schema.columns.column_default`。
 *
 * ## 两个方言各一条语句，方言判定只在这里
 *
 * | 方言 | 语句 |
 * | --- | --- |
 * | `postgres` | `select column_name, data_type, is_nullable, column_default from information_schema.columns where table_schema = current_schema() and table_name = $1` |
 * | `sqlite` | `pragma table_info("t")` |
 *
 * 这是本包**唯一**一处按方言分支的地方，而且它只回答「有哪些列、什么类型」——
 * 不拼条件、不选函数、不碰引号（那些全在 `grm-db` 里）。理由：内省语句本身没有
 * 可移植写法（`pragma` 不是 SQL 标准的一部分，PG 也没有 `pragma`），而它又与业务
 * 语义无关；下沉到 `grm-db` 会让那个包多一个「表结构」概念，那是 129 张静态表
 * 根本用不到的东西。
 *
 * 语句本身仍走 {@link DbConnection.query}（参数化），表名由 `tableNameOf()` 给
 * （纯函数 + 契约常量，不是用户输入），并且再包一层连接的 `quoteIdentifier` ——
 * `pragma` 那条没法参数化，这是唯一一处拼表名。
 */

import type { DbConnection } from '@zjarlin/grm-db/contract'

/** 一列的库侧事实。 */
export interface TableColumn {
  /** 列名（蛇形）。 */
  readonly name: string
  /** 方言的原始类型名（`bigint` / `text` / `timestamp without time zone` / `jsonb` …）。 */
  readonly dataType: string
  readonly nullable: boolean
  /**
   * 库侧默认值原文（`0` / `'[]'::jsonb` / `CURRENT_TIMESTAMP` / `nextval('…')`）。
   *
   * `null` = 没有默认值。**原文**保留：怎么解释它（能不能变成写入值）是写侧的事，
   * 内省层只回答「库上写着什么」。
   */
  readonly default: string | null
}

/**
 * 内省一个连接上的一张表。
 *
 * 表不存在时返回**空表**而不是抛错：`information_schema` 与 `pragma` 对不存在的表
 * 都只是「查不到行」。调用方（`contract-catalog.ts`）据此跳过并留一条日志 ——
 * 一条契约指向一张没建出来的表是部署事故，但不该让其余十六个模型的端点一起消失。
 */
export async function tableColumnsOf(
  connection: Pick<DbConnection, 'dialect' | 'query' | 'strategy'>,
  table: string,
): Promise<readonly TableColumn[]> {
  if (connection.dialect === 'sqlite') {
    const quoted = connection.strategy.keywordStrategy.quoteIdentifier(table)
    // `pragma table_info` 的列：`cid | name | type | notnull | dflt_value | pk`。
    // `notnull` 是 **0/1**（不是布尔），`dflt_value` 是原文（`'[]'`、`0`、`NULL`）。
    const result = await connection.query<{
      name: unknown
      type: unknown
      notnull: unknown
      dflt_value: unknown
    }>(`pragma table_info(${quoted})`)
    return result.rows.map((row) => ({
      name: String(row.name),
      dataType: normalizeSqliteType(String(row.type ?? '')),
      nullable: Number(row.notnull) === 0,
      default: row.dflt_value === null || row.dflt_value === undefined
        ? null
        : String(row.dflt_value),
    }))
  }
  const result = await connection.query<{
    column_name: unknown
    data_type: unknown
    is_nullable: unknown
    column_default: unknown
  }>(
    'select column_name, data_type, is_nullable, column_default'
    + ' from information_schema.columns'
    + ' where table_schema = current_schema() and table_name = $1'
    + ' order by ordinal_position',
    [table],
  )
  return result.rows.map((row) => ({
    name: String(row.column_name),
    dataType: String(row.data_type),
    nullable: String(row.is_nullable).toUpperCase() === 'YES',
    default: row.column_default === null || row.column_default === undefined
      ? null
      : String(row.column_default),
  }))
}

/**
 * SQLite 的声明类型 → 与 PostgreSQL 同一套 `data_type` 词表。
 *
 * 两个方言的类型名不同（SQLite 只有亲和性），而**下游只认一套词**：读侧按
 * `bigint` / `timestamp` / `jsonb` 决定怎么序列化。不收归一化，同一份契约在
 * 单机 SQLite 与生产 PG 上就会给出两种响应形状 —— 那正是本仓反复钉过的分叉。
 *
 * 归一只做「长得像什么就归到什么」：
 * `INTEGER` 分不出 `integer` 与 `bigint`，按列名判（主键与 `*Id` 一类是 `bigint`）
 * 太脆弱，所以**一律 `bigint`**：读侧把它序列化成十进制字符串，而契约里 `int32`
 * 的属性会再经 `Number()` 折回数字（见 `contract-rows.ts` 的按契约类型收口）。
 */
function normalizeSqliteType(declared: string): string {
  const text = declared.trim().toLowerCase()
  if (text.length === 0) return 'text'
  if (text.includes('json')) return 'jsonb'
  if (text.includes('bool')) return 'boolean'
  if (text.includes('timestamp') || text.includes('datetime')) return 'timestamp without time zone'
  if (text === 'date') return 'date'
  if (text.includes('int')) return 'bigint'
  if (text.includes('real') || text.includes('floa') || text.includes('doub')) return 'double precision'
  if (text.includes('dec') || text.includes('num')) return 'numeric'
  return 'text'
}
