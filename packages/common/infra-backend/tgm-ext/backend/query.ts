import { dsl, ExpressionOrder, type AnyModel, type Predicate } from '@ts-grm/core'
import type { Dialect, SqlClient } from './contract.ts'
import { descriptorOfModelNamed, type ModelDescriptor } from './model.ts'
import { renderFilters, type FieldFilter, type RenderContext } from './filter.ts'
import { nullsPlacementOf } from './order.ts'
import { textOf } from './text.ts'
import type { ReadOrder } from './read.ts'

/**
 * **带谓词的**读端口。
 *
 * ## 为什么 `reads()` 不够用
 *
 * `Db.reads(view)` 走 `SqlClient.findMany(view, { criteria })`：条件是 `Criteria`
 * ——等值、`$in`、`$icontains` 那一组**固定的操作符对象**。而本仓旧协议的条件层
 * 需要的是「一个谓词」（`renderFilters()` 的产物）：`%=and=`、显式 `EXACT` 的
 * `ilike`、将来还有租户列与 `json_each` 这类拼出来的表达式。`Criteria` 表达不了。
 *
 * 所以这条端口走 `SqlClient.createQuery(model, fn)`，在 `fn` 里直接 `where(predicate)`。
 *
 * ## 三条实测出来的边界（别照直觉改）
 *
 * **一、`createQuery().select()` 只认 map 投影，不认 `dto.view()`。**
 * 把一个 `db.view(...)` 的产物交给 `select()` 会抛
 *
 * ```
 * TypeError: projection.selections[key].accept is not a function
 *   (In 'projection.selections[key].accept(this)', …)
 * ```
 *
 * 两种方言、`fetchList` / `fetchPage` / `fetchRange` / `fetchCount` 四条路径全中
 * （`probe20.ts`）。所以本文件按属性名现拼一份 map 投影，与 `viewOfDescriptor()`
 * 同一口径：`bigint` 列走 `cast(… as text)`，其余直投影。
 *
 * **二、`fetchPage()` 在 map 投影上是坏的**（同一条 `accept` 报错），而
 * `select(单列)` 形状上能跑但只有一个属性。所以分页不能用 `fetchPage`：
 * 本文件用 `fetchCount()` + `fetchRange({limit, offset})` 两段，顺带拿回
 * 「`offset >= total` 就是空页」的旧协议语义。
 *
 * **三、`fetchPage(pageNo)` 会把越界页号钳回去。** 实测 `pageNo=99, pageSize=2`、
 * 5 行数据时它回 `pageNo: 3` 并给出最后一页两行（`probe22.ts`），而旧协议
 * 回的是 `{list: [], total: <真实总数>}`。这也是「不用 `fetchPage`」的第二个理由。
 *
 * ## `fetchCount()` 的两个坑
 *
 * - 它要求投影**只有一个键**：`select({id, code})` 上抛同一条 `Illegal col index`；
 * - 返回值是**对象**（`{ id: 3 }`），不是数字 —— 键名取决于投影的第一个键。
 *   本文件自己发 `select({ n: dsl.count() })` 并取 `n`，不依赖调用方的投影。
 */

/** 渲染上下文里的表：按属性名取列。 */
type TableLike = Record<string, unknown>

/** 一条排序：属性名 + 方向（与 `ReadOrder` 同一份形状，见 `read.ts`）。 */
export type QueryOrder = ReadOrder

/** 附加谓词的构造器。收 `table` 而不是列名，列名由命名策略给。 */
export type QueryPredicateBuilder = (table: TableLike) => Predicate | undefined

/**
 * 一个**计算列**投影：键名进响应，值由 `table` 上的列算出来。
 *
 * 收 `table` 而不是列名，与 `QueryPredicateBuilder` 同一条理由：列名由命名策略给，
 * 功能包写不出字面量列名也就不会与策略分叉。返回值是 ts-grm 的表达式（由本包的
 * 助手函数造，调用方不 import `@ts-grm/core`）。
 */
export type QueryComputedBuilder = (table: TableLike) => unknown

export interface QueryOptions {
  /** 结构化判据（`renderFilters` 的入参）；空数组 = 不挂 WHERE。 */
  readonly filters?: readonly FieldFilter[]
  /**
   * 计算列。键名会出现在投影里，**不能**与 `properties` 重名（重名是构造期错误，
   * 不是「后者覆盖前者」：一行里出现两份同名列时，读到哪一份取决于方言）。
   *
   * 存在的理由只有一条：有的列**想读的只有一个布尔**，而列本身可能是几 MB 的
   * 文本（`iot_scada_asset_change.content_snapshot`）。把整列读出来再在 JS 里判空，
   * 会让「一页 100 条历史」变成一次几十 MB 的内存峰值。
   */
  readonly computed?: Readonly<Record<string, QueryComputedBuilder>>
  /** 附加谓词（租户列、`json_each` 之类的显式表达式）。与 `filters` 取 AND。 */
  readonly where?: QueryPredicateBuilder
  /** 排序。写**模型属性名**。不给 = 数据库返回顺序（两种方言不同，协议要稳定顺序时必须给）。 */
  readonly orders?: readonly QueryOrder[]
}

export interface QueryRangeOptions extends QueryOptions {
  readonly limit: number
  readonly offset?: number
}

export interface QueryPageOptions extends QueryOptions {
  readonly pageNo?: number
  readonly pageSize: number
}

/** 一页结果。字段名沿用 ts-grm 的 `Page<T>`，但 `totalPageCount` 按本仓口径算。 */
export interface QueryPage<Row> {
  readonly rows: readonly Row[]
  readonly totalRowCount: number
}

/**
 * 取 ts-grm 客户端的两种来源：池上的 `db.client()`、或事务会话的 `session.sql`。
 *
 * `dialect()` 是**函数**而不是值：连接资源是惰性创建的，构造端口时还没有连接
 * （见 `Db.client()` 的「惰性建池」注释），取值会拿到 `undefined`。函数形态让
 * 「第一次真要拼 `json` 判据」时再问一次。
 */
export interface ClientSource {
  client(): SqlClient
  modelNamed(name: string): AnyModel
  dialect(): Dialect
}

/** 与 `Pick<Db, 'client' | 'modelNamed'>` 同形，收窄成结构类型便于会话版本传自己的实现。 */
type ClientDeps = ClientSource

export interface QueryPort<Row> {
  list(options?: QueryOptions): Promise<Row[]>
  count(options?: QueryOptions): Promise<number>
  range(options: QueryRangeOptions): Promise<Row[]>
  page(options: QueryPageOptions): Promise<QueryPage<Row>>
}

/** `Int.MAX_VALUE`：Jimmer 的「不限量」。与 `read.ts` 同一组取值。 */
const NO_LIMIT = 2147483647

/** `-1` / `0` / `2147483647` 都表示「不要 LIMIT」。 */
const UNLIMITED_PAGE_SIZES: ReadonlySet<number> = new Set([-1, 0, NO_LIMIT])

/**
 * 造一个谓词读端口。
 *
 * `modelName` 用**模型名**（`db.modelNamed()` 的口径），`properties` 是模型属性名
 * （驼峰）。列名由命名策略给，编号列由描述符判断是否需要 `cast(… as text)` ——
 * 于是功能包不必知道哪一列是 `bigint`，也不必复制一份命名规则。
 *
 * `db` 取的是 `Pick<Db, 'client' | 'modelNamed'>` 那一小撮而不是整个 `Db`：
 * 少了 `writes()` / `transaction()` 就没人会在这个端口里「顺手」开个事务。
 */
/**
 * 池上版本：`dialect()` 由**连接**给（惰性建池，所以是函数）。
 *
 * 参数写成结构类型 `ClientSource` 而不是 `Pick<Db, …>`：`queries()` 传进来的是
 * 「已绑定 driver 的适配对象」，那不是一个 `Pick<Db>` —— `Db.client(driver)` 有位
 * 可选驱动名，适配对象把它预先填掉了。收结构类型让两个入口（池上 / 会话内）
 * 用同一份参数名，`tsc` 也不必为这件事造一个类型。
 */
export function createQueryPort<Row>(
  deps: ClientSource,
  modelName: string,
  properties: readonly string[],
): QueryPort<Row> {
  return createQueryPortOnClient<Row>(deps, modelName, properties)
}

/**
 * 与 {@link createQueryPort} 同一条实现，但客户端由调用方给。
 *
 * 存在的理由只有一条：**事务内的版本**（`Db.queriesIn()`）必须把 `SqlClient` 换成
 * `session.sql`。给 `createQueryPort` 加个可选会话位会让「传了会话却仍在池上读」
 * 静默通过 —— 那个症状是「事务里写完立刻读，读到的是旧值」，而它在用例里只表现为
 * 一个对不上的数字。
 *
 * SQL 构造只有一份：两个入口的差别仅在 `client()` 取谁。
 */
export function createQueryPortOnClient<Row>(
  deps: ClientDeps,
  modelName: string,
  properties: readonly string[],
): QueryPort<Row> {
  const descriptor = requireDescriptor(modelName)
  const unknown = properties.filter((property) => descriptor.columns[property] === undefined)
  if (unknown.length > 0) {
    throw new Error(
      `tgm-ext: 模型 ${modelName} 没有属性 ${unknown.join(', ')}，无法声明投影。`
      + '属性名写的是模型属性（驼峰），拼错的症状是 SQL 里出现不存在的列。',
    )
  }
  const textProperties = new Set(
    properties.filter((property) => {
      const column = descriptor.columns[property]
      // `readAs: 'text'` 与 `bigint` 都是「这一列必须按文本取」，理由不同：
      // 前者是驱动会把 `timestamptz` 解析成只有毫秒精度的 `Date`（库里有微秒），
      // 后者是 19 位编队过 JS `number` 就已经舍入。两处都必须在 SQL 侧解决。
      return column?.type === 'bigint' || column?.readAs === 'text'
    }),
  )
  /** 投影键集合：`computed` 的重名守卫要用（见 `build()` 里那条 throw）。 */
  const declaredProperties = new Set(properties)
  /**
   * `jsonArray` / `longset` 判据要的方言。
   *
   * 每次构造查询时**现取**一遍（函数调用），不走闭包快照：驱动可以被 `useDriver()`
   * 换掉，快照会让「换成 sql.js 之后 `jsonb` 语法仍在发」这类缺陷静默通过。
   */
  const dialectContext = (): RenderContext => ({ dialect: deps.dialect() })

  /** 一次查询的公共部分：模型 + 投影 + 条件 + 排序。 */
  const build = (model: AnyModel, options: QueryOptions) => (
    deps.client().createQuery(model as never, (q, t) => {
      const table = t as unknown as TableLike
      const predicate = renderFilters(table, options.filters ?? [], dialectContext())
      const extra = options.where?.(table)
      if (predicate !== undefined && extra !== undefined) {
        q.where(dsl.and(predicate, extra))
      } else {
        q.where(predicate ?? extra)
      }
      for (const order of options.orders ?? []) {
        // `NULL` 的位置显式给（判据见 `order.ts`）：`'UNSPECIFIED'` 会让两种
        // 方言各用各的默认 —— PG 把 NULL 当最大、SQLite 当最小。
        q.orderBy(new ExpressionOrder(
          table[order.property] as never,
          order.direction === 'desc',
          nullsPlacementOf(order.direction),
        ))
      }
      // `q.select()` 的 map 重载要求每个值是 `SelectionLike`（带 `__type()`），
      // 而这里拿到的是运行期拼出来的 `Record<string, unknown>` —— 上游的类型
      // 收不住「键集合在运行期才知道」这件事。擦一次，返回值仍由本端口的
      // `Row` 泛型对外承诺（调用方的行形状来自功能包的 `XxxView` 接口）。
      const select = q.select as unknown as (value: Record<string, unknown>) => ReturnType<typeof q.select>
      const projection = projectionOf(table, properties, textProperties)
      for (const [key, builder] of Object.entries(options.computed ?? {})) {
        // 重名是**构造期错误**而不是「后者覆盖前者」：一行里出现两份同名列时，
        // 读到哪一份取决于方言（PG 取第一个、SQLite 取最后一个），症状是同一个
        // 属性在两种方言上回不同的值 —— 那类缺陷只在一边的用例里露头。
        if (declaredProperties.has(key)) {
          throw new Error(
            `tgm-ext: 计算列 "${key}" 与投影里的同名属性冲突（模型 ${modelName}）。`
            + '计算列要起一个投影里没有的键名，否则两种方言会读到不同的那一份。',
          )
        }
        projection[key] = builder(table)
      }
      return select(projection)
    })
  )

  /** 一次计数：投影只留一个 `dsl.count()` 键（理由见文件头「`fetchCount()` 的两个坑」）。 */
  const buildCount = (model: AnyModel, options: QueryOptions) => (
    deps.client().createQuery(model as never, (q, t) => {
      const table = t as unknown as TableLike
      const predicate = renderFilters(table, options.filters ?? [], dialectContext())
      const extra = options.where?.(table)
      if (predicate !== undefined && extra !== undefined) {
        q.where(dsl.and(predicate, extra))
      } else {
        q.where(predicate ?? extra)
      }
      return q.select({ n: dsl.count() })
    })
  )

  const rowsOf = (raw: unknown): Row[] => raw as Row[]

  return {
    async list(options = {}) {
      const model = deps.modelNamed(modelName)
      return rowsOf(await build(model, options).fetchList())
    },

    async count(options = {}) {
      const model = deps.modelNamed(modelName)
      const rows = (await buildCount(model, options).fetchList()) as { readonly n?: unknown }[]
      return Number(rows[0]?.n ?? 0)
    },

    async range(options) {
      const model = deps.modelNamed(modelName)
      const query = build(model, options)
      // `limit` / `offset` 只能挂在 `AtomRootQuery` 上（`fetchList` 的 `FetchOptions`
      // 里没有它们，实测 `q.limit(2)` 抛 `qq.limit is not a function` —— 那个方法在
      // `select()` **之后**的原子查询上，不在 `MutableRootQuery` 上）。
      return rowsOf(await query.limit(options.limit).offset(options.offset ?? 0).fetchList())
    },

    async page(options) {
      // 「不限量」：协议语义是「不要 LIMIT」，不是「一页 0 行」。折算成一次全量读，
      // 与旧实现（Jimmer `limit <= 0` 跳过 LIMIT）逐字对齐。
      if (UNLIMITED_PAGE_SIZES.has(options.pageSize)) {
        const rows = await this.list(options)
        return { rows, totalRowCount: rows.length }
      }
      const totalRowCount = await this.count(options)
      const pageNo = options.pageNo ?? 1
      const offset = (pageNo - 1) * options.pageSize
      // 越界回空页而不是空数组 + 总数：调用方要的是「这一页没有行」，
      // 而 `totalRowCount` 仍然真实 —— 前端靠它算总页数。
      if (!Number.isSafeInteger(offset) || offset >= totalRowCount) {
        return { rows: [], totalRowCount }
      }
      const rows = await this.range({
        ...options,
        limit: options.pageSize,
        offset,
      })
      return { rows, totalRowCount }
    },
  }
}

/**
 * 按属性名拼一份 map 投影，`bigint` 走 `cast(… as text)`。
 *
 * 与 `viewOfDescriptor()` 是同一个口径、两份实现：那一份服务 `dto.view(...)`
 * （`findMany` 用），这一份服务 `createQuery().select()` —— 两者不能互换
 * （见文件头第一条）。**改口径时两处一起改**，否则「同一个属性在两条读路径上
 * 一个精确一个舍入」这种缺陷会只在其中一条上出现。
 */
function projectionOf(
  table: TableLike,
  properties: readonly string[],
  textProperties: ReadonlySet<string>,
): Record<string, unknown> {
  const projection: Record<string, unknown> = {}
  for (const property of properties) {
    projection[property] = textProperties.has(property)
      // `dsl.native.str` 的插值位是 `NativeValueType`（表达式或标量），而这里的
      // `table[property]` 是运行期取出来的一列 —— 类型层面只能是 `unknown`。
      // 擦这一处，不是绕过检查：属性名已经在 `createQueryPort()` 入口对描述符校验过。
      ? dsl.native.str`cast(${table[property] as never} as text)`
      : table[property]
  }
  return projection
}

/** 描述符查不到就点名——`cast(… as text)` 的判断依赖它，不能静默按「都不是编号」处理。 */
function requireDescriptor(modelName: string): ModelDescriptor {
  const descriptor = descriptorOfModelNamed(modelName)
  if (descriptor === undefined) {
    throw new Error(
      `tgm-ext: 模型 "${modelName}" 没有对应的描述符，无法按属性名声明投影。`
      + '请用 modelOfDescriptor()/splitModelsOfDescriptors()/buildModelsFromSpecs() 建模型（它们会登记描述符）。',
    )
  }
  return descriptor
}

/**
 * 「这一列有没有值」的**计算列**投影（`CASE WHEN <列> IS NULL THEN 0 ELSE 1 END`）。
 *
 * 为什么需要它：`iot_scada_asset_change.content_snapshot` 是几百 KB 的资产原文，
 * 而历史列表只需要一个「能不能从这一版恢复」的布尔。先 `select` 原文再在 JS 里判空，
 * 会让「一页 100 条」变成一次几十 MB 的内存峰值 —— 而那个代价换不到任何信息。
 *
 * 写成 `CASE WHEN … THEN 0 ELSE 1` 而不是方言函数（`ISNULL` / `COALESCE` + 比较），
 * 是因为 `CASE WHEN` 是两种方言**共有**的最小公共子集，且两种方言都回整数 0/1，
 * 调用方 `Number(value) === 1` 就能归一（`pg` 回 `number`、sql.js 也回 `number`）。
 *
 * 用法：
 *
 * ```ts
 * .list({
 *   filters: [...],
 *   computed: { restorable: notNullFlagOf('contentSnapshot') },
 * })
 * ```
 */
export function notNullFlagOf(property: string): QueryComputedBuilder {
  return (table) => dsl.native.num`case when ${table[property] as never} is null then 0 else 1 end`
}

/** 供功能包引用：`textOf()` 的投影在这里已经自动应用，别在业务里再 cast 一次。 */
export { textOf }
