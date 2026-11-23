import { dsl, type Predicate } from '@ts-grm/core'
import { containsPattern } from './like.ts'

/**
 * **与方言无关的过滤判据**，以及它到 ts-grm 谓词的渲染。
 *
 * ## 为什么需要这一层，而不是让功能包自己拼条件
 *
 * 本仓的旧协议读侧有一份 924 行的条件判据（`system-api` 的 `legacy-conditions.ts`）：
 * 整型怎么强转、`"null"` 字面量算不算提交、日期怎么钳位、重复键取哪一个 ——
 * 逐条都是 182 实测出来的 Jackson / Ktor 行为。那部分**与数据库无关**，
 * 迁 ORM 时一行都不该动。
 *
 * 真正要换的只是最后一步：以前它拼出 `{ clause: 'p.code ILIKE :query_code', params: {...} }`
 * 交给 TypeORM 的命名参数，现在要拼出 ts-grm 的谓词。所以判据与渲染分开：
 *
 * ```
 * 请求  →（system-api 的强转判据）→ FieldFilter[]  →（本文件）→ ts-grm 谓词 → SQL
 * ```
 *
 * 第一段是纯 JS（不需要数据库，可以在浏览器里跑），第二段由本包负责 —— 于是
 * 「同一个 `?status=abc` 在三个端点给出三种结局」这类缺陷仍然只有一处判据。
 *
 * ## 为什么渲染要收 `table` 而不是列名字符串
 *
 * 列名（`code` / `create_time`）是本仓的**命名策略**算出来的，而 ts-grm 从模型属性
 * （`code` / `createTime`）推。让功能包写列名就等于在业务代码里复制一份命名规则，
 * 而两份会在「某张表加了例外」时悄悄分叉（`SystemConfig.key → config_key` 就是
 * 一条真实例外）。收 `table` 之后，渲染走的是 `table[property]`，列名由策略给。
 *
 * ## 支持的判据
 *
 * 只收旧协议里**确实出现过**的两种：
 *
 * | 判据 | 旧协议来源 | 渲染 |
 * | --- | --- | --- |
 * | `equals` | `queryFields` 的 `text` / `int` / `long` / `boolean` / `datetime`，`buildCondition` 的全部非字符串标量 | `=` |
 * | `contains` | `queryFields` 的 `like`（`ilike(value, ANYWHERE)`）、`buildCondition` 的字符串标量 | 大小写不敏感的 `%v%` |
 *
 * `longset` / `jsonArray` 那两种（角色的 `dataScopeDeptIds`、租户的 `websites` /
 * `menuIds`）需要按方言拼 `jsonb_array_elements` / `json_each` 之类的 SQL 函数，
 * 不在这一层：它们继续走显式参数化入口，等有对应的 ORM 表达再接。**不在这里
 * 假装支持然后静默失败** —— 那会让「角色按数据范围查」变成 0 行。
 */

/** 一条过滤判据：属性名 + 判据 + 已强转的值。 */
export type FieldFilter =
  | {
    /** 等值。`value` 已由调用方的强转判据归一（整型走字符串以保精度）。 */
    readonly kind: 'equals'
    /** 模型属性名（驼峰），不是列名。 */
    readonly property: string
    readonly value: unknown
  }
  | {
    /** 大小写不敏感的「包含」。`value` 是**原文**，`%` 由渲染层补。 */
    readonly kind: 'contains'
    readonly property: string
    readonly value: string
  }

/**
 * 一个 ts-grm 谓词。
 *
 * 类型就是上游 `Predicate`：它已经在 `@ts-grm/core` 的包根导出，**不是**内部形状。
 * 写成 `unknown` 反而会让调用方在 `where(...)` 处多一次断言。
 */
export type RenderedPredicate = Predicate

/**
 * 渲染上下文里本层用到的**一小撮**表达：按属性名取列。
 *
 * 与 `like.ts` 的 `RenderContextLike` 同一种手法：结构化收窄，不 import 上游的表类型。
 */
interface TableLike {
  readonly [property: string]: unknown
}

/** 一列必须有的两个方法（`contains` 用 `ilike`、`equals` 用 `eq`）。 */
interface FilterableColumn {
  eq(value: unknown): unknown
  ilike(value: string, mode: 'EXACT'): unknown
}

/**
 * 把一条判据渲染成谓词。
 *
 * `equals` 的 `value` 原样交给 `eq`：整型已经由调用方归一成**字符串**（19 位编号
 * 走 `Number` 会丢精度），`pg` 与 sql.js 都接受字符串与整型列比较；布尔列接受
 * `true`/`false`；时间列接受 `yyyy-MM-dd HH:mm:ss` 文本（`timestamp` 隐式转换，
 * sql.js 是 TEXT 精确比较 —— 两边口径相同，因为调用方的 `coerceDateTime` 已经
 * 补零到定宽）。
 */
export function renderFilter(table: TableLike, filter: FieldFilter): unknown {
  const column = table[filter.property] as FilterableColumn | undefined
  if (column === undefined) {
    throw new Error(
      `grm-db: 模型没有属性 "${filter.property}"，无法渲染过滤条件。`
      + '属性名写的是模型属性（驼峰），不是列名 —— 拼错的症状是 SQL 里出现不存在的列。',
    )
  }
  if (filter.kind === 'equals') {
    return column.eq(filter.value)
  }
  /**
   * `contains` 用 `EXACT` + {@link containsPattern}，**不用**默认的 `CONTAINS`。
   *
   * 上游 `likePattern()` 的「已经以 `%` 结尾就不补」判的是原文而不是转义后的意思，
   * 于是输入 `\%`（字面百分号）会拼出与输入 `\` 相同的模式 —— 与旧实现
   * `'%' + text + '%'` 分叉。实测 10 组输入里只有这一格分叉，而它恰好是
   * 「反斜杠转义」的核心用法（`like.ts` 文件头第二节有完整对拍表）。
   */
  return column.ilike(containsPattern(filter.value), 'EXACT')
}

/**
 * 把一批判据渲染成**一个**谓词（AND 连接）；空数组回 `undefined`（不挂 WHERE）。
 *
 * 为什么回 `undefined` 而不是 `dsl.and()`：`where(undefined)` 被上游忽略，
 * 而 `and()` 在没有子句时的行为没有文档 —— 返回 `undefined` 让「没有条件」在
 * 类型上就是「没有谓词」，调用方不必赌一个空表达式的语义。
 */
export function renderFilters(
  table: TableLike,
  filters: readonly FieldFilter[],
): RenderedPredicate | undefined {
  if (filters.length === 0) {
    return undefined
  }
  // `renderFilter` 的返回是上游的表达式节点；`dsl.and` 收 `Nullish<Predicate>`。
  // 这里逐个断言而不是把 `renderFilter` 的返回类型写成 `Predicate`：`eq` / `ilike`
  // 在上游分别是 `CmpPred` 与 `Predicate | undefined`，两者的公共超类是
  // `AbstractPred`，不是 `Predicate` 的别名（`Predicate = Expression<boolean>`）。
  const predicates = filters.map((filter) => renderFilter(table, filter) as Predicate)
  return dsl.and(...predicates)
}
