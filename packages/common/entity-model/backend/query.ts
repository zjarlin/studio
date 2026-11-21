import type { ObjectLiteral, SelectQueryBuilder } from "typeorm"

/**
 * 「不限量」的分页尺寸，逐字对齐 Jimmer `fetchPage` 的判据。
 *
 * `0` 与 `Int.MAX_VALUE` 都是「不下发 LIMIT」：Jimmer 的 `limit <= 0` 就跳过 LIMIT，
 * 而前端 `el-pagination` 在 `total` 很大时会送 `2147483647`。三个值都必须当
 * 「全量」处理 —— 把 `0` 当 `LIMIT 0` 会让分页第一页空白，是最容易漏测的一支。
 */
const UNLIMITED_PAGE_SIZES: ReadonlySet<number> = new Set([-1, 0, 2147483647])

export function isUnlimitedPageSize(pageSize: number): boolean {
  return UNLIMITED_PAGE_SIZES.has(pageSize)
}

/**
 * 给 QueryBuilder 挂 `LIMIT/OFFSET`（`pageSize` 为「不限量」时两个都不挂）。
 *
 * 偏移用**字符串**绑定：`(pageNo-1)*pageSize` 在 int32 边界上乘积可达 2^62，
 * 用 JS `number` 绑定会被 PostgreSQL 收到一个四舍五入过的偏移（读出一页错位的行，
 * 不报错）。TypeORM 的参数化能把字符串原样交给驱动。
 */
export function applyPage<Entity extends ObjectLiteral>(
  qb: SelectQueryBuilder<Entity>,
  pageNo: number,
  pageSize: number,
): SelectQueryBuilder<Entity> {
  if (isUnlimitedPageSize(pageSize)) {
    return qb
  }
  const offset = (pageNo - 1) * pageSize
  return qb.limit(pageSize).offset(Number.isSafeInteger(offset) ? offset : 0)
}

/**
 * `IN (:...ids)` 的空数组守卫。
 *
 * **已实测**：`where("x IN (:...ids)", { ids: [] })` 在 sql.js 上生成
 * `IN ()` 且不报错（回空集），在 PostgreSQL 上**抛 `syntax error at or near ")"`**。
 * 也就是说「空集 = 无匹配」这个语义只在一种方言上成立。
 *
 * 调用方要么在进入前判空（语义是「不需要这条条件」），要么用这个函数拿到
 * 一个永远为假的谓词（语义是「必须有匹配但一个都没有」）。这里提供后者：
 * 给一个在两种方言上都合法的恒假条件。
 */
export const NO_MATCH: string = "1 = 0"

/**
 * 条件片段拼装器。
 *
 * 存在的理由是**参数名的生命周期**：动态条件里每来一个值就要起一个新名字，
 * 而漏掉一次（两个条件都叫 `:p`）不会报错 —— PostgreSQL 会拿最后一个值去比
 * 两个列，于是条件悄悄变成「两列都等于第二值」。这里把所有条件与参数收在一处，
 * 名字自动递增，调用方拿不到「只加条件不加参数」那个手。
 */
export class ConditionBuilder {
  private readonly clauses: string[] = []
  private readonly parameters: Record<string, unknown> = {}
  private next = 0

  /** 追加一条 `column = value`；`value` 为 `undefined` 时整条跳过。 */
  equals(column: string, value: unknown): this {
    if (value === undefined) {
      return this
    }
    const name = this.fresh()
    this.clauses.push(`${column} = :${name}`)
    this.parameters[name] = value
    return this
  }

  /** 追加一条 `column IS NULL`（**不**绑定参数：`= NULL` 恒假）。 */
  isNull(column: string): this {
    this.clauses.push(`${column} IS NULL`)
    return this
  }

  /** 追加原始片段 + 它用到的参数；`parameters` 的键不能与自动生成的 `p0..pN` 撞名。 */
  raw(clause: string, parameters: Readonly<Record<string, unknown>> = {}): this {
    this.clauses.push(clause)
    for (const [key, value] of Object.entries(parameters)) {
      if (key in this.parameters) {
        throw new Error(`entity-model: 条件参数名重复 "${key}"，两个条件会共用同一个值`)
      }
      this.parameters[key] = value
    }
    return this
  }

  /** 追加一条 `column IN (...)`；空集合按 {@link NO_MATCH} 处理（两种方言都合法）。 */
  in(column: string, values: readonly unknown[]): this {
    if (values.length === 0) {
      this.clauses.push(NO_MATCH)
      return this
    }
    const name = this.fresh()
    this.clauses.push(`${column} IN (:...${name})`)
    this.parameters[name] = [...values]
    return this
  }

  get isEmpty(): boolean {
    return this.clauses.length === 0
  }

  /** `clause` 为空串时调用方不该调 `where("")`（TypeORM 会生成 `WHERE  AND ...`）。 */
  get clause(): string {
    return this.clauses.join(" AND ")
  }

  get params(): Readonly<Record<string, unknown>> {
    return this.parameters
  }

  /** 把条件挂到 QueryBuilder 上；空条件时原样返回（不生成 `WHERE`）。 */
  apply<Entity extends ObjectLiteral>(qb: SelectQueryBuilder<Entity>): SelectQueryBuilder<Entity> {
    if (this.isEmpty) {
      return qb
    }
    return qb.where(this.clause, { ...this.parameters })
  }

  private fresh(): string {
    const name = `p${this.next}`
    this.next += 1
    return name
  }
}

/**
 * 一条 `IN` 查询的批量取回：**空集合直接回空数组**，不发 SQL。
 *
 * 抽出来是因为空集合的两种语义在这里可以一次性定死：本函数回答的是
 * 「给定这批 id，哪些行存在」—— 没有 id 就没有行，不需要打扰数据库。
 */
export async function rowsIn<Entity extends ObjectLiteral>(
  qb: SelectQueryBuilder<Entity>,
  column: string,
  values: readonly unknown[],
): Promise<Record<string, unknown>[]> {
  if (values.length === 0) {
    return []
  }
  const built = new ConditionBuilder().in(column, values)
  return built.apply(qb).getRawMany<Record<string, unknown>>()
}
