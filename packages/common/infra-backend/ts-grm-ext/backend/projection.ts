/**
 * 「投影 + 条件 + 排序 + 分页」读法 —— `system-api/backend/projection.ts` 的搬迁版。
 *
 * ## 为什么搬到这里，而不是留在 `system-api`
 *
 * `system-api` 是「旧 REST 协议的共用层」（入参强转、出参序列化、契约校验）。它
 * 已经把 TypeORM 依赖清干净了，最后一个调用点（部门/角色/菜单读侧）迁到
 * `grm-db` 的 `queries()` 时这份 `projection.ts` 就删了。而 iot-device 的读侧
 * （`AssetReadService`）到现在还是「`createQueryBuilder()` + 显式列清单」的形状，
 * 它需要的就是这四个函数。
 *
 * 放回 `system-api` 的代价是整个包重新依赖 `typeorm` 与 `repoOf`（那正是当初清理的
 * 目标）；放在垫片里代价只有「这层是临时的」——而它本来就是临时的。等 iot-device
 * 的读侧改成 `db.queries()`，这份文件与调用点一起消失。
 *
 * ## 只提供**构造手法**，不含任何业务判据
 *
 * 条件怎么拼、排什么序、读哪几张表，全部由调用方给。所以它不会变成「SQL 目录的镜像」。
 */
import { repoOf } from './repo.ts'
import type { LegacyQueryBuilder } from './builder.ts'
import type { LegacyManager } from './manager.ts'

/**
 * 一列「怎么选、叫什么」。
 *
 * `select` 写**实体属性名**（`d.leafFlag`），`as` 是协议里的输出键（原始列名）。
 * 两件事都不能省：
 *
 * - 用属性名而不是列名：垫片会把它翻成真实列名，于是实体属性改名时这里跟着报错；
 *   写 `leaf_flag` 只会在真库上静默返回 `undefined`。
 * - 保留原始列名做输出键：各模块的 `*View` 映射函数按列名键（`row.leaf_flag`）
 *   取值，那是协议形状的唯一事实源。
 */
export interface ProjectionColumn {
  readonly select: string
  readonly as: string
}

/** 一条排序项：别名限定的属性名 + 方向。 */
export interface Ordering {
  readonly column: string
  readonly direction: 'ASC' | 'DESC'
}

/** 一款空的 AND 条件（「没有条件」），让调用点不必写 `if (x.isEmpty)` 分支。 */
export interface ConditionClause {
  readonly clause: string
  readonly params: Readonly<Record<string, unknown>>
  readonly isEmpty: boolean
}

/** 没有条件的 {@link ConditionClause}。 */
export const EMPTY_CLAUSE: ConditionClause = { clause: '', params: {}, isEmpty: true }

/**
 * 有条件的把 {@link ConditionClause} 挂到构造器上。
 *
 * 两条实测到的坑都由这里吸收，所以每个调用点都不必自己判：
 *
 * 1. 空条件必须整段跳过 —— `andWhere("")` 会生成 `WHERE x AND  ORDER BY …`；
 * 2. `andWhere` 作为**第一个**条件时，TypeORM 会自动降级成 `where`；垫片把两者的
 *    语义统一成「按 AND 串起来」，所以这里只需判空。
 */
export function andCondition(
  qb: LegacyQueryBuilder,
  built: ConditionClause,
): LegacyQueryBuilder {
  if (built.isEmpty) return qb
  return qb.hasConditions() ? qb.andWhere(built.clause, built.params) : qb.where(built.clause, built.params)
}

/** 依次挂上排序；空数组时原样返回。 */
export function applyOrder(
  qb: LegacyQueryBuilder,
  order: readonly Ordering[],
): LegacyQueryBuilder {
  let next = qb
  for (const item of order) next = next.addOrderBy(item.column, item.direction)
  return next
}

/** 一条读查询的全部输入。 */
export interface ReadOptions {
  readonly manager: LegacyManager
  /** 实体元数据名（`IotProduct` 等）。 */
  readonly entity: string
  /** SQL 别名（`p` / `d` / `c`）。 */
  readonly alias: string
  readonly columns: readonly ProjectionColumn[]
  readonly where: (qb: LegacyQueryBuilder) => LegacyQueryBuilder
  readonly order?: readonly Ordering[]
  /** `limit` 与 `offset` 都按调用方给的值原样下发。 */
  readonly page?: { readonly limit: number; readonly offset?: number }
}

/**
 * 一条带投影的读，回 `getRawMany()` 的扁平对象（键就是 `columns[].as`）。
 *
 * **`select([])` 起手**：丢掉根实体的默认投影，`addSelect` 出来的键就是显式别名。
 * 不加 `select([])` 时 `addSelect` 只是追加在默认投影之后，键名会变成 `p_id` 这种
 * 前缀形状 —— 那条路径能跑，但所有 `*View` 映射都取不到值。
 */
export async function readRows<Row extends object>(options: ReadOptions): Promise<Row[]> {
  let qb = project(options)
  qb = options.where(qb)
  qb = applyOrder(qb, options.order ?? [])
  if (options.page !== undefined) {
    qb = qb.limit(options.page.limit)
    if (options.page.offset !== undefined) qb = qb.offset(options.page.offset)
  }
  return await qb.getRawMany<Row>()
}

/**
 * 同一条 WHERE 的 `COUNT(*)`。
 *
 * 不开投影（`getCount()` 自己生成 `COUNT(*)`）：省掉 `CAST` 与列名翻译，也就不会
 * 出现「数出来的行数与列表用的条件不同」。`getCount()` 不受 `limit` / `offset`
 * 影响（与 TypeORM 同语义），所以「先 limit 再 count」是安全的，调用点不必改顺序。
 */
export async function countRows(
  options: Omit<ReadOptions, 'columns' | 'order' | 'page'>,
): Promise<number> {
  const qb = options.where(repoOf(options.manager, options.entity).createQueryBuilder(options.alias))
  return await qb.getCount()
}

function project(options: ReadOptions): LegacyQueryBuilder {
  const qb = repoOf(options.manager, options.entity).createQueryBuilder(options.alias).select([])
  for (const column of options.columns) qb.addSelect(column.select, column.as)
  return qb
}
