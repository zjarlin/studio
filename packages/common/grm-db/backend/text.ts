import { dsl, type Expression } from '@ts-grm/core'
import { z } from 'zod'

/**
 * 编号列的**精确文本**投影。
 *
 * ## 为什么必须 cast 到 text
 *
 * 本仓的编号是雪花值（19 位，越过 `Number.MAX_SAFE_INTEGER`）。两种方言都在
 * 值离开数据库时就已经丢精度了，而且各有各的原因：
 *
 * | 方言 | 丢在哪 | `select id` 读到 |
 * | --- | --- | --- |
 * | PostgreSQL | `pg` 把 `int8` 交给驱动时是**字符串**，但 `prop.i64()` 的视图类型是 `number`，ts-grm 的 `DataRowReader` 看到 `ExplicitDataType.INTEGER` 会 `parseInt` | `2080523674778288000` |
 * | sql.js | `sql.js` 自己把整数 parse 成 JS `number`（double），**在交给 ts-grm 之前**就已经舍入 | `2080523674778288000` |
 *
 * `prop.i64().asString()` 只在 PostgreSQL 上有效（它把 `ExplicitDataType` 改成
 * `STRING`，于是不走 `parseInt`）；sql.js 上值到 ts-grm 手里时已经是错的 number，
 * `asString()` 再 `toString()` 只会把错误固化。两边实测过，见 `tests/precision.test.ts`。
 *
 * 所以在 SQL 侧 `cast(<列> as text)`，两种方言给出同一份精确原文 ——
 * 这与 `entity-model/column.ts` 里 `CAST(... AS TEXT)` 的既有纪律是同一个原因：
 * 一旦值经过 JS `number`，任何后置转换都补不回来。
 *
 * ## 用法
 *
 * 写进视图，不要试图读裸列：
 *
 * ```ts
 * const PostRow = dto.view(SystemPost, (c) => [
 *   c.$formula.sql(textOf('id')),      // 键名就是 'id'，类型是 string
 *   c.code,
 * ])
 * ```
 *
 * `alias` 缺省等于属性名，所以 `textOf('id')` 产出的键就是 `id` —— 调用方与
 * 「读裸列」的写法在形状上没有区别，只是值变成了精确字符串。
 */
export function textOf(property: string, alias: string = property): TextProjection {
  return {
    alias,
    valueType: z.string(),
    fn: (table) => dsl.native.str`cast(${table[property]} as text)`,
  }
}

/**
 * `$formula.sql(...)` 收的形状。
 *
 * 不导出 `SqlFormulaFn` 那种具名类型：它的入参带模型泛型，在这里写成结构化类型
 * 反而让 `dto.view` 的推导更直白（调用点只需要 `(table) => Expression`）。
 */
export interface TextProjection {
  readonly alias: string
  /** 值类型：zod 的 `ZodString` 自带 `~standard`，满足 ts-grm 的 `valueType` 约束。 */
  readonly valueType: z.ZodString
  /**
   * 表达式构造。`table` 是 ts-grm 给的实体表引用，按属性名取列。
   *
   * 类型写成 `any` 而不是 `unknown`：`dsl.native.str` 的插值位是
   * `NativeValueType`（= `Expression | 标量`），`table[property]` 的静态类型是
   * 反向映射出来的列表达式，两者在结构化类型下对不上（实测 TS2345）。
   * 这里的 `any` 只包住**插值表达式**这一处，产出的 `TextProjection` 对外仍然是
   * `(table) => unknown`，调用点拿不到 `any`。
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  readonly fn: (table: Record<string, any>) => Expression<string>
}

/**
 * 同一份 cast，但用于**排序 / 条件**里的列引用。
 *
 * `cast(x as text)` 与 `cast(y as text)` 的字典序与数值序在等长编号上一致
 * （雪花值定长 19 位），所以「按 id 排序」用文本 cast 结果等价；
 * 但**不要**用它在范围条件上（`id > '9'` 与 `id > 9` 不同）。
 */
export function textColumnOf(property: string): string {
  return `cast(${property} as text)`
}
