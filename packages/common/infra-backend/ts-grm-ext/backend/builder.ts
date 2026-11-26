/**
 * `createQueryBuilder()` 的落点 —— 垫片的**主体**。
 *
 * ## 它不做什么
 *
 * 它不建参数化查询的**语义**（那是 `grm-db` 的 `selects()` / `writes()` 在做），
 * 也不做关系映射、不做级联、不做实体生命周期钩子。它只做一件事：把「按属性名写的
 * QueryBuilder 链」翻译成「一条参数化 SQL + 参数数组」，然后交给连接执行。
 *
 * ## 为什么这条路线是对的
 *
 * 待迁移的代码有 **68 处 `createQueryBuilder`**、**179 处 `addSelect`**，而其中
 * 真正用到「ORM 语义」的地方是零：每一处最终都是「拼一条 SQL」。把它们改写成
 * `db.queries()` / `db.selects()` 的形状需要重排 200 多个调用点（每个调用点的读写
 * 意图都要重新推），而垫片只需要 1 份实现 + 0 个调用点改动。代价是一层薄翻译，
 * 收益是「换 ORM 不动业务」。
 *
 * ## 翻译必须发生在 `compile()`，不能发生在 `addSelect()` / `where()`
 *
 * 调用链的形状是「先选列，后 join」：
 *
 * ```ts
 * .createQueryBuilder('r')
 * .select([])
 * .addSelect('b.readAddress', 'read_address')   // ← 此时 b 还没 join
 * .innerJoin('IotInteractionBinding', 'b', 'b.id = r.fromNodeId')
 * ```
 *
 * 如果 `addSelect()` 当场翻译，那时别名表里没有 `b`，`b.readAddress` 会原样落进
 * SQL —— 而真列名是 `read_address`，错误只在真连库时暴露（`no such column`）。
 * 所以每一段片段都**先原样存下来**，`compile()` 时按最终别名表统一翻译。
 *
 * ## 一个类，而不是「读构造器 + 写构造器」
 *
 * TypeORM 的 `createQueryBuilder()` 返回的是 `SelectQueryBuilder`，而 `.update()` /
 * `.delete()` 恰好是它上面「切换形状」的两个方法 —— 调用点因此写成一串。本垫片
 * 复刻这个形状：**同一个对象**既能读也能写，读状态与写状态各占一组字段，不会同时
 * 用到（`update()` 之后的链上没有 `getRawMany()`）。
 *
 * ## 与 `grm-db` 的关系
 *
 * 一切落库动作都经过连接自己的 `query()`（`grm-db` 的 `DbConnection` 端口），所以
 * 连接池、方言占位符、错误分类、事务归还**都还是那一套**。垫片加的是语法糖，
 * 不是第二条连接路径。
 */
import type { DbDialect } from '@zjarlin/grm-db/backend'
import { columnOrAsIs, shapeOf, type EntityShape } from './entity.ts'
import { renderParams, type Placeholder } from './params.ts'
import { translateAliased, translateBare, type AliasMap } from './sql.ts'

/** 一条待执行的语句。`text` 里已经是位置占位符。 */
export interface Compiled {
  readonly text: string
  readonly params: readonly unknown[]
}

/** 执行入口：垫片只要求「能跑一条参数化 SQL」。 */
export interface QueryRunner {
  query<R extends object = Record<string, unknown>>(
    text: string,
    params?: readonly unknown[],
  ): Promise<{ rows: R[]; rowCount: number }>
}

/** 构造器需要的上下文：执行器 + 方言 + 参数风格。 */
export interface BuilderContext {
  readonly runner: QueryRunner
  readonly dialect: DbDialect
  readonly style: Placeholder
}

/** `set()` / `insert()` 的取值。只接受对象，不接受函数 —— 本仓没有那类调用点。 */
export type SetValues = Readonly<Record<string, unknown>>

/** 一次写操作的结果。`affected` 恒为数字（对齐 TypeORM 可能给 `null` 的那个坑）。 */
export interface WriteOutcome {
  readonly affected: number
}

/** 一段还没翻译的条件 / 表达式，连同它自带的命名参数。 */
interface Fragment {
  readonly text: string
  readonly values: Readonly<Record<string, unknown>> | undefined
}

/** 一段 join。`values` 是关联条件里的命名参数（`cn.archived = :notArchived`）。 */
interface JoinFragment extends Fragment {
  readonly kind: 'INNER JOIN' | 'LEFT JOIN'
  readonly entityName: string
  readonly alias: string
}

/** 一段投影。`alias` 是 `AS` 后面的输出键。 */
interface SelectFragment {
  readonly expr: string
  readonly alias: string | undefined
}

/**
 * `createQueryBuilder()` 的返回。
 *
 * 形态按 TypeORM 的 `SelectQueryBuilder` 收窄到本仓实际用到的那些方法。少实现一个
 * 方法不是「少一点功能」，而是调用点直接拿不到 —— 那正是想要的：垫片应当像一段
 * 被淘汰的代码一样，**用得越少越好**。
 */
export class LegacyQueryBuilder<Entity extends object = Record<string, unknown>> {
  private readonly selects: SelectFragment[] = []
  private readonly joins: JoinFragment[] = []
  private readonly wheres: Fragment[] = []
  private readonly groups: Fragment[] = []
  private readonly orders: { readonly expr: string; readonly direction: 'ASC' | 'DESC' }[] = []
  private limitValue: number | undefined
  private offsetValue: number | undefined

  /** 写侧状态。`kind === undefined` 时本对象是读构造器。 */
  private kind: 'update' | 'delete' | undefined
  private readonly sets: Record<string, unknown> = {}

  constructor(
    private readonly ctx: BuilderContext,
    private readonly entityName: string,
    private readonly rootAlias: string | undefined = undefined,
  ) {
    // `Entity` 只出现在类型位：调用点写 `repoOf(manager, 'IotNode')` 时给的是
    // **元数据名**而不是实体类，所以这里没有可用的运行期类型信息。留着泛型参数是
    // 为了让 `SelectQueryBuilder<ObjectLiteral>` 这种写法（14 处）不必改 —— 那些
    // 类型参数在旧代码里也只是「任意对象」的占位。
    void (undefined as unknown as Entity)
  }

  // ------------------------------------------------------------------ 读

  /**
   * `select([])` 表示「不投影根实体列」（TypeORM 里空数组就是这个意思）。
   * 传字符串时是表达式 + 可选输出别名。
   */
  select(selection: string | readonly string[], alias?: string): this {
    if (typeof selection === 'string') {
      if (selection.trim().length === 0) return this
      this.selects.push({ expr: selection, alias })
      return this
    }
    for (const item of selection) {
      if (item.trim().length === 0) continue
      this.selects.push({ expr: item, alias: undefined })
    }
    return this
  }

  addSelect(selection: string, alias?: string): this {
    return this.select(selection, alias)
  }

  innerJoin(
    entityName: string,
    alias: string,
    condition: string,
    values?: Readonly<Record<string, unknown>>,
  ): this {
    this.joins.push({ kind: 'INNER JOIN', entityName, alias, text: condition, values })
    return this
  }

  leftJoin(
    entityName: string,
    alias: string,
    condition: string,
    values?: Readonly<Record<string, unknown>>,
  ): this {
    this.joins.push({ kind: 'LEFT JOIN', entityName, alias, text: condition, values })
    return this
  }

  where(condition: string, values?: Readonly<Record<string, unknown>>): this {
    this.wheres.push({ text: condition, values })
    return this
  }

  /**
   * 与 `where` 同形：本垫片把全部条件按 AND 串起来，首个条件不加 `WHERE` 前缀也成立。
   *
   * 这一点比看起来重要：`asset-read` 的 `andCondition()` 会在「还没有条件」时把
   * `andWhere` 换成 `where`（TypeORM 需要），而 `binding-write` 里有一处直接以
   * `andWhere` 起手。两种写法在这里都生成同一条语句。
   */
  andWhere(condition: string, values?: Readonly<Record<string, unknown>>): this {
    return this.where(condition, values)
  }

  groupBy(expression: string): this {
    this.groups.push({ text: expression, values: undefined })
    return this
  }

  addGroupBy(expression: string): this {
    return this.groupBy(expression)
  }

  orderBy(expression: string, direction: 'ASC' | 'DESC' = 'ASC'): this {
    this.orders.push({ expr: expression, direction })
    return this
  }

  addOrderBy(expression: string, direction: 'ASC' | 'DESC' = 'ASC'): this {
    return this.orderBy(expression, direction)
  }

  limit(value: number): this {
    this.limitValue = value
    return this
  }

  offset(value: number): this {
    this.offsetValue = value
    return this
  }

  /** 有没有挂过条件。`projection.ts` 的 `andCondition()` 用它决定 `where` / `andWhere`。 */
  hasConditions(): boolean {
    return this.wheres.length > 0
  }

  /** 一行原始结果（本仓的读几乎都是「取一行断言存在」）。 */
  async getRawOne<Row extends object = Record<string, unknown>>(): Promise<Row | undefined> {
    const rows = await this.getRawMany<Row>()
    return rows[0]
  }

  async getRawMany<Row extends object = Record<string, unknown>>(): Promise<Row[]> {
    const sql = this.compile({ paged: true, ordered: true, kind: 'read' })
    const result = await this.ctx.runner.query<Row>(sql.text, sql.params)
    return result.rows
  }

  /**
   * `SELECT COUNT(*)`。**不带投影、order、limit、offset** —— 计数就是计数。
   *
   * 本仓的调用点都是「过滤条件 + 计数」（两类绑定分页的 total、遥测历史总数、
   * `asset-read` 的两处 `countRows`），条件都在拿 total 之前就挂好了。
   * TypeORM 的 `getCount()` 也不受 `limit` / `offset` 影响，所以「先 limit 再 count」
   * 在旧代码里是安全的；这里保持同样语义，调用点不必改顺序。
   */
  async getCount(): Promise<number> {
    const sql = this.compile({ paged: false, ordered: false, kind: 'count' })
    const result = await this.ctx.runner.query<Record<string, unknown>>(sql.text, sql.params)
    return Number(result.rows[0]?.c ?? 0)
  }

  // ------------------------------------------------------------------ 写

  update(): this {
    this.kind = 'update'
    return this
  }

  delete(): this {
    this.kind = 'delete'
    return this
  }

  set(values: SetValues): this {
    for (const [key, value] of Object.entries(values)) this.sets[key] = value
    return this
  }

  async execute(): Promise<WriteOutcome> {
    if (this.kind === undefined) {
      throw new Error('ts-grm-ext: 读构造器上调了 execute()，先 update() 或 delete()')
    }
    const shape = shapeOf(this.entityName)
    const values: Record<string, unknown> = {}
    for (const item of this.wheres) collect(values, item.values)
    const where = this.wheres.length === 0
      ? ''
      : ` WHERE ${this.wheres.map((item) => translateBare(item.text, [shape])).join(' AND ')}`
    const table = quote(shape.tableName)

    if (this.kind === 'delete') {
      const sql = renderParams(`DELETE FROM ${table}${where}`, values, this.ctx.style)
      const result = await this.ctx.runner.query(sql.text, sql.params)
      return { affected: result.rowCount }
    }

    const assignments = Object.entries(this.sets)
      // `undefined` 在 TypeORM 的 `update()` 里是「这一列不动」，不是「写 NULL」。
      // 调用方用 `{...values}` 拼 patch 时会留下 `undefined` 键，而显式 `null`
      // 仍然是「写 NULL」—— 这条区分必须在垫片里做，否则「没提交的字段被清空」
      // 会静默发生（`productValues()` 只在有值时写键，但 `patch` 里混了
      // `updateTime` 这类显式列）。
      .filter(([, value]) => value !== undefined)
      .map(([prop, value]) => ({ column: columnOfKey(shape, prop), value }))
    if (assignments.length === 0) {
      // TypeORM 在这里生成 `SET ` 让库报语法错；这里给一条能读的错误。
      throw new Error(`ts-grm-ext: ${shape.name} 的 update() 没有任何 set() 字段`)
    }
    // `set()` 的值与 `where()` 的值共用一份参数表：键名加前缀分开，免得上游恰好
    // 用了 `__zgrmSet1` 这种键名而被覆盖。
    const params: Record<string, unknown> = { ...values }
    const setSql = assignments.map((assignment, index) => {
      const key = `__zgrmSet${index + 1}`
      params[key] = assignment.value
      return `${quote(assignment.column)} = :${key}`
    }).join(', ')
    const sql = renderParams(`UPDATE ${table} SET ${setSql}${where}`, params, this.ctx.style)
    const result = await this.ctx.runner.query(sql.text, sql.params)
    return { affected: result.rowCount }
  }

  // ------------------------------------------------------------------ 编译

  /**
   * 拼出最终语句。
   *
   * 段的顺序刻意与 TypeORM 一致（`SELECT … FROM … JOIN … WHERE … GROUP BY …
   * ORDER BY … LIMIT … OFFSET`），因为调用点写 `where` 的时候默认自己拼的是
   * `WHERE` 段。
   */
  private compile(options: {
    readonly paged: boolean
    readonly ordered: boolean
    readonly kind: 'read' | 'count'
  }): Compiled {
    const aliases: AliasMap = new Map()
    const rootShape = shapeOf(this.entityName)
    if (this.rootAlias !== undefined) aliases.set(this.rootAlias, rootShape)
    for (const join of this.joins) aliases.set(join.alias, shapeOf(join.entityName))

    const values: Record<string, unknown> = {}
    const selectText = options.kind === 'count'
      ? 'COUNT(*) AS c'
      : this.selects.length === 0
        ? '1'
        : this.selects
          .map((item) => {
            const expr = translateAliased(item.expr, aliases)
            return item.alias === undefined ? expr : `${expr} AS ${item.alias}`
          })
          .join(', ')

    const parts: string[] = [
      `SELECT ${selectText}`,
      this.rootAlias === undefined
        ? `FROM ${quote(rootShape.tableName)}`
        : `FROM ${quote(rootShape.tableName)} ${this.rootAlias}`,
    ]
    for (const join of this.joins) {
      collect(values, join.values)
      const shape = shapeOf(join.entityName)
      parts.push(
        `${join.kind} ${quote(shape.tableName)} ${join.alias} ON ${translateAliased(join.text, aliases)}`,
      )
    }
    if (this.wheres.length > 0) {
      for (const item of this.wheres) collect(values, item.values)
      parts.push(`WHERE ${this.wheres.map((item) => translateAliased(item.text, aliases)).join(' AND ')}`)
    }
    if (this.groups.length > 0) {
      parts.push(`GROUP BY ${this.groups.map((item) => translateAliased(item.text, aliases)).join(', ')}`)
    }
    if (options.ordered && this.orders.length > 0) {
      parts.push(`ORDER BY ${this.orders
        .map((item) => `${translateAliased(item.expr, aliases)} ${item.direction}`)
        .join(', ')}`)
    }
    if (options.paged && this.limitValue !== undefined) parts.push(`LIMIT ${intLiteral(this.limitValue)}`)
    if (options.paged && this.offsetValue !== undefined) parts.push(`OFFSET ${intLiteral(this.offsetValue)}`)
    return renderParams(parts.join(' '), values, this.ctx.style)
  }
}

/** `repoOf(manager, X).insert(values)` 的落点。 */
export async function insertRow(
  ctx: BuilderContext,
  entityName: string,
  values: Readonly<Record<string, unknown>>,
): Promise<WriteOutcome> {
  const shape = shapeOf(entityName)
  const entries = Object.entries(values).filter(([, value]) => value !== undefined)
  if (entries.length === 0) throw new Error(`ts-grm-ext: ${shape.name} 的 insert() 没有任何列`)
  const columns = entries.map(([prop]) => quote(columnOfKey(shape, prop)))
  const params: Record<string, unknown> = {}
  const placeholders = entries.map(([, value], index) => {
    const key = `__zgrmIns${index + 1}`
    params[key] = value
    return `:${key}`
  })
  const sql = renderParams(
    `INSERT INTO ${quote(shape.tableName)} (${columns.join(', ')}) VALUES (${placeholders.join(', ')})`,
    params,
    ctx.style,
  )
  const result = await ctx.runner.query(sql.text, sql.params)
  return { affected: result.rowCount }
}

/** `repoOf(...).update(criteria, patch)` / `.delete(criteria)` 的便捷入口。 */
export async function writeWithCriteria(
  ctx: BuilderContext,
  entityName: string,
  kind: 'update' | 'delete',
  criteria: Readonly<Record<string, unknown>>,
  patch?: Readonly<Record<string, unknown>>,
): Promise<WriteOutcome> {
  const fragment = criteriaOf(entityName, criteria)
  const builder = new LegacyQueryBuilder(ctx, entityName)
  if (kind === 'update') builder.update().set(patch ?? {})
  else builder.delete()
  return await builder.where(fragment.text, fragment.values).execute()
}

/**
 * 条件对象 → `WHERE` 片段。
 *
 * 只支持**等值**与 {@link In} 两种：本仓这两处的条件全是 `{ id: … }` /
 * `{ deviceId: In([...]) }` 形状。把 `MoreThan` / `Like` 也实现出来等于重写一个
 * 查询构造器，而垫片的定位正好相反。
 */
export function criteriaOf(
  entityName: string,
  criteria: Readonly<Record<string, unknown>>,
): Fragment {
  const shape = shapeOf(entityName)
  const text: string[] = []
  const values: Record<string, unknown> = {}
  let ordinal = 0
  for (const [prop, value] of Object.entries(criteria)) {
    if (value === undefined) continue
    const column = quote(columnOfKey(shape, prop))
    if (isIn(value)) {
      const list = value.values
      if (list.length === 0) {
        throw new Error(`ts-grm-ext: ${shape.name}.${prop} 的 In() 是空数组，删/改 0 行不该走这条路径`)
      }
      const keys = list.map((item) => {
        ordinal += 1
        const key = `__zgrmWhere${ordinal}`
        values[key] = item
        return `:${key}`
      })
      text.push(`${column} IN (${keys.join(', ')})`)
      continue
    }
    ordinal += 1
    const key = `__zgrmWhere${ordinal}`
    values[key] = value
    text.push(`${column} = :${key}`)
  }
  if (text.length === 0) {
    throw new Error(`ts-grm-ext: ${shape.name} 的 update()/delete() 条件为空（TypeORM 同样拒绝）`)
  }
  return { text: text.join(' AND '), values }
}

/**
 * TypeORM 的 `ObjectLiteral`（`Record<string, any>`）的替身。
 *
 * 只在类型位用到：`SelectQueryBuilder<ObjectLiteral>` 这类写法保留是为了少改调用点。
 * 用 `Record<string, unknown>` 而不是 `any` —— 调用点从没往这个位置上写过值。
 */
export type ObjectLiteral = Record<string, unknown>

/** `In([...])` 的标记对象。 */
export interface InMarker {
  readonly __tsGrmIn: true
  readonly values: readonly unknown[]
}

/**
 * `repoOf(...).delete({ id: In(ids) })` —— TypeORM 的 `In()` 在本仓唯一的用法。
 *
 * 用标记对象而不是「数组即 IN」：`{ id: [...] }` 在 TypeORM 里是错的（会生成
 * `id = ?` 绑一个数组），静默地把数组绑进去只会在驱动层报一个难读的错。
 */
export function In(values: readonly unknown[]): InMarker {
  return { __tsGrmIn: true, values: [...values] }
}

function isIn(value: unknown): value is InMarker {
  return typeof value === 'object'
    && value !== null
    && (value as { __tsGrmIn?: unknown }).__tsGrmIn === true
}

/** 把 `values` 并进参数表。同名的后者覆盖前者（与 TypeORM 的 setParameters 一致）。 */
function collect(target: Record<string, unknown>, values: Readonly<Record<string, unknown>> | undefined): void {
  if (values === undefined) return
  for (const [key, value] of Object.entries(values)) target[key] = value
}

/**
 * `set()` / `insert()` 的键：待迁移代码在这里混着写**属性名**（`updateTime`）与
 * **列名**（`owner_id`）。判据与 `sql.ts` 的 `columnOrAsIs` 一致 ——
 * 带下划线的当列名，其余按属性名翻。
 */
function columnOfKey(shape: EntityShape, prop: string): string {
  return columnOrAsIs(shape, prop)
}

/**
 * 表名 / 列名一律加双引号。
 *
 * 本仓有 `status`、`type`、`value`、`update` 这类列名，而它们在两种方言上都可能撞
 * 保留字。`grm-db` 的写端口用的是驱动自带的 `keywordStrategy.quoteIdentifier()`
 * （只给保留字加引号）；垫片**一律**加，因为这里拿不到驱动的策略 —— 而「全加」
 * 在 PG 与 sql.js 上都合法（SQLite 也认双引号标识符）。差别只在可读性，不在正确性。
 */
function quote(identifier: string): string {
  return `"${identifier.replaceAll('"', '""')}"`
}

function intLiteral(value: number): string {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`ts-grm-ext: LIMIT / OFFSET 只接受非负整数，收到 ${value}`)
  }
  return String(value)
}
