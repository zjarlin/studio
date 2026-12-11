import { placeholderOf, type Dialect, type DbStrategy, type PlaceholderStyle } from './contract.ts'
import { renderOrderClause } from './order.ts'
import { projectionOfDescriptor, requireDescriptor } from './projection.ts'
import { renderTableFilters, type RelatedTable, type TableFilter } from './table-filter.ts'

/**
 * 按**描述符**分页读的端口（计数 + 投影 + 条件 + 排序 + 限量 / 偏移）。
 *
 * ## 为什么 `selects()` 不够用
 *
 * `SelectPort`（`select.ts`）只支持「等值 AND」与「单列 IN」两种条件，且
 * **不做偏移、不返回总数**。那正合边表读的用途，但运行期 CRUD 的列表端点要的是
 * 一整套：任意条件组合 + 排序 + `limit`/`offset` + 精确 `total`。
 *
 * 而它**不能**走 `queries()`：那条端口在 `client().createQuery(model, …)` 上工作，
 * 模型只能由 `modelOfDescriptor()` 建，而动态表在运行期才有表名列名 —— `model()`
 * 只收一个静态 `idKey`，`registerModels()` 也只收静态清单（见 `model.ts` 文件头）。
 *
 * 所以这条端口和 `selects()` / `inserts()` / `updates()` / `deletes()` 同一族：
 * **只读描述符**，一个模型都不建，于是「表名与列名在运行期才知道」这件事不构成阻塞。
 *
 * ## `total` 为什么是**十进制字符串**
 *
 * `count(*)` 在 PostgreSQL 上是 `bigint`（`pg` 交回字符串），在 sql.js 上是
 * JS `number`。大表计数越过 2^53 之后 `number` 就不再精确，而 `total` 是协议里的
 * 字段 —— 前端靠它算总页数，错了会得到「翻到第 N 页是空的」。
 * 所以 SQL 侧就 `cast(count(*) as text)`，两种方言交回同一份精确原文
 * （实测 `oktab252` / `wt_grm_db_test` + sql.js 1.17 都是 `{"total":"3"}`；见
 * `tests/page.test.ts` 的用例）。
 *
 * ## 与 `queries().page()` 的语义差别：越界**不回空页短路**
 *
 * `QueryPort.page()` 在 `offset >= totalRowCount` 时直接回 `{rows: [], total}` 而
 * **不发**那一趟查询（那是它从 Jimmer 继承来的旧协议语义）。本端口不做这个短路：
 * 它照发两条语句，是不是空页由库说了算。理由是运行期 CRUD 的调用方要的是
 * 「这两条语句在**同一个事务**里看到同一份数据」，多一次「先数再判」的分支会在
 * 计数之后、读之前的时间里让结果与 `total` 分叉（这正是本仓反复钉过的那类缺陷，
 * 见 `read.ts` 里 `count()` 的注释）。
 */

/**
 * 一次分页读的执行面。与 `SelectDeps` 同形 —— **单条语句**，两条各发一次。
 *
 * ## 为什么不是「一次发两条语句」
 *
 * 换成 `runAll()` 的唯一好处是「计数与列表用同一条连接」，而那个好处要用一个
 * **事务**才成立（`READ COMMITTED` 下同一事务的两条语句仍各取一次快照，换了连接
 * 反而连「同一个库」都不再是免费的前提）。所以一致性靠调用方
 * `db.transaction(session => db.pagesIn(session, …))` 表达，端口不替它决定。
 *
 * 与迁移前的 TypeORM 实现逐字对齐：那里也是 `db.transaction()` 里两条语句。
 */
export interface PageDeps {
  run(statement: {
    readonly sql: string
    readonly params?: readonly unknown[]
  }): Promise<{ readonly rows: readonly Record<string, unknown>[] }>
  strategy(): DbStrategy
  placeholder(): PlaceholderStyle
  dialect(): Dialect
}

/** 一条排序：属性名 + 方向。与 `SelectOrder` / `ReadOrder` 同一份形状。 */
export interface PageOrder {
  readonly property: string
  readonly direction: 'asc' | 'desc'
}

/** 一页的结果。`total` 恒为十进制字符串（理由见文件头）。 */
export interface PageResult<Row> {
  readonly rows: readonly Row[]
  readonly total: string
}

/** 分页读的入参。 */
export interface PageQuery {
  /** 投影：**模型属性名**（驼峰）。列名由描述符给，`bigint` 自动 `cast(… as text)`。 */
  readonly properties: readonly string[]
  /** 条件，恒为 AND。空数组 = 不挂 `where`。 */
  readonly filters?: readonly TableFilter[]
  /** 排序。不给 = 数据库返回顺序（两种方言不同，协议要稳定顺序时必须给）。 */
  readonly orders?: readonly PageOrder[]
  readonly limit: number
  readonly offset?: number
}

/**
 * 分页读端口。
 *
 * 语句形状（两种方言逐字相同，只有占位符风格不同）：
 *
 * ```sql
 * select cast(count(*) as text) as "total" from <表> where <条件>
 * select <投影> from <表> where <条件> order by <表>.<列> <方向> limit <n> offset <m>
 * ```
 */
export interface PagePort<Row> {
  page(query: PageQuery): Promise<PageResult<Row>>
}

/**
 * 造一个分页读端口。`modelName` 用 `db.modelNamed()` 的口径（模型名，不是表名）。
 *
 * 描述符在**构造期**就校验（与 `createSelectPort` 同一处置）：模型名拼错时报的是
 * 「没有对应的描述符」，而不是等第一次 `page()` 才在驱动栈里冒出来。
 */
export function createPagePort<Row>(deps: PageDeps, modelName: string): PagePort<Row> {
  const descriptor = requireDescriptor(modelName)
  const quoteOf = (name: string): string => deps.strategy().keywordStrategy.quoteIdentifier(name)
  /** 本表表名（已加引号）。与 `relationOf()` 里的同一份引号策略。 */
  const table = quoteOf(descriptor.tableName)

  const columnOf = (property: string): string => {
    const column = descriptor.columns[property]
    if (column === undefined) {
      throw new Error(
        `tgm-ext: 模型 ${modelName} 没有属性 "${property}"，无法构造读取条件。`
        + '属性名写的是模型属性（驼峰），不是列名 —— 拼错的症状是 SQL 里出现不存在的列。',
      )
    }
    return quoteOf(column.name)
  }

  /**
   * 关联表模型名 → 表名 + 列名解析器（`related` 条件用）。
   *
   * 表名走与本表**同一份** `strategy().keywordStrategy.quoteIdentifier`：
   * 两处各引一次会把「哪些词要加引号」变成两份判定表，而实测过那种分叉
   * （见 `contract.ts` 的 `strategy` 注释）。
   *
   * 关联表也**可以是本表自己**（自关联）。这里不特判 —— 描述符按名字查，
   * 同名时 `requireDescriptor()` 回的仍是同一份，于是子查询与本表用同一个表名，
   * 别名（`zr`）把它们分开。
   */
  const relationOf = (modelName: string): RelatedTable => {
    const related = requireDescriptor(modelName)
    return {
      table: quoteOf(related.tableName),
      columnOf(property: string): string {
        const column = related.columns[property]
        if (column === undefined) {
          throw new Error(
            `tgm-ext: 关联模型 ${modelName} 没有属性 "${property}"，无法构造关联条件。`
            + '属性名写的是模型属性（驼峰），不是列名。',
          )
        }
        return quoteOf(column.name)
      },
    }
  }

  return {
    async page(query) {
      assertPageQuery(modelName, query)
      const projection = projectionOfDescriptor(descriptor, query.properties, quoteOf)
      const where = renderTableFilters(query.filters ?? [], {
        columnOf,
        placeholder: () => deps.placeholder(),
        dialect: () => deps.dialect(),
        relationOf,
      })
      const clause = where === undefined ? '' : ` where ${where.sql}`
      const params = where?.params ?? []

      /**
       * 排序列**必须带表名限定**，理由与 `select.ts` 逐字相同（那里有完整实测）：
       * 投影给每一列都起了与属性名同名的别名，而两种方言的 `ORDER BY` 都会**优先
       * 解析输出别名** —— 于是 `order by "revision"` 排的是 `cast(… as text)` 之后的
       * **文本**，`99` 会排在 `105` 前面。
       *
       * 给表加限定之后 `"revision"` 只可能解析成列，别名不参与。
       * 表名用 `quoteOf()` 的输出（与 `from` 子里那一份逐字相同，否则限定名会对不上）。
       */
      //
      // `nulls last/first` 由 {@link renderOrderClause} 统一给（判据见 `order.ts`：
      // PG 把 NULL 当最大、SQLite 当最小 —— 不写显式子句时**同一个 `?orderBy=`
      // 请求在服务端与单机包上返回不同的第一页）。列引用已带表名限定，子句只加
      // 方向与 NULL 位置。
      const orders = (query.orders ?? []).map(
        (order) => renderOrderClause(`${table}.${columnOf(order.property)}`, order.direction),
      )
      const orderBy = orders.length === 0 ? '' : ` order by ${orders.join(', ')}`
      /**
       * `limit` / `offset` 内联而不是绑参。
       *
       * `LIMIT $1` 在 PostgreSQL 上要求参数可推成 `bigint`，而 `pg` 默认不给参数带
       * OID —— 于是得到一个 `unknown` 参数并报类型错（与 `select.ts` 同一条实测）。
       * 两个值都已经在 {@link assertPageQuery} 里校验成正安全整数，内联没有注入面。
       */
      const offset = query.offset === undefined ? '' : ` offset ${query.offset}`

      const counted = await deps.run({
        sql: `select cast(count(*) as text) as "total" from ${table}${clause}`,
        params,
      })
      const listed = await deps.run({
        sql: `select ${projection} from ${table}${clause}${orderBy} limit ${query.limit}${offset}`,
        params,
      })
      return {
        rows: listed.rows as unknown as Row[],
        total: totalTextOf(modelName, counted.rows[0]?.total),
      }
    },
  }
}

/**
 * 分页参数的显式拒绝。三条都在发语句之前。
 *
 * `limit` 与 `offset` 分开校验而不是合成一条「范围」（`select.ts` 用 `limit <= 0`
 * 判错，但**偏移 0 是合法的**）：合并之后要么放走 `limit: 0`，要么禁掉 `offset: 0`。
 */
function assertPageQuery(modelName: string, query: PageQuery): void {
  if (!Number.isSafeInteger(query.limit) || query.limit <= 0) {
    throw new Error(
      `tgm-ext: 分页读 ${modelName} 的 limit 必须是正安全整数，收到 ${String(query.limit)}。`
      + '要「不限量」请显式给一个上限，不要用 0 / -1 —— 内联进 SQL 之后它们会变成'
      + '「取 0 行」或语法错，而不是「不限量」。',
    )
  }
  if (query.offset !== undefined && (!Number.isSafeInteger(query.offset) || query.offset < 0)) {
    throw new Error(
      `tgm-ext: 分页读 ${modelName} 的 offset 必须是非负安全整数，收到 ${String(query.offset)}。`,
    )
  }
}

/**
 * `cast(count(*) as text)` → 校验过的十进制字符串。
 *
 * **不做 `Number()` 转换**：`total` 越过 2^53 时 `number` 会舍入，而那正是这里
 * 加 cast 的原因。只在「负号 / 非数字 / 缺失」三种情况下抛错 —— 三种都意味着
 * **这条语句不是计数语句**（例如驱动把列名弄错了），静默回 `'0'` 会让前端以为
 * 「这个资源没有数据」。
 */
function totalTextOf(modelName: string, value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value)
  if (!/^\d+$/.test(text)) {
    throw new Error(
      `tgm-ext: 分页读 ${modelName} 的计数语句没有返回十进制整数（收到 ${JSON.stringify(value)}）。`
      + '这条语句的形状是 `select cast(count(*) as text) as "total"`，'
      + '偏移量或者参数绑定错位时会得到别的列。',
    )
  }
  return text
}
