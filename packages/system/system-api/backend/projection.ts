/**
 * 三个读侧（部门 / 角色 / 菜单）共用的「投影 + 条件 + 排序 + 分页」读法。
 *
 * 为什么单独一个文件：这三个模块的读侧形状不同（列集合、排序、租户列都不同），
 * 但**读法的每一步**完全相同。上一版每个模块各写一份 `rows()` + `count()` +
 * 手拼 `WHERE` 字符串，于是「`COUNT(*)` 与列表用了不同 WHERE」这类缺陷在三个
 * 文件里各有一份机会出现，而它只在 `total` 与 `list.length` 对不上时才暴露。
 *
 * 这里只提供**构造 qb 的手法**，不提供任何业务判据：条件怎么拼、排序是什么、
 * 读哪几张表，全部由调用方给。所以它不会变成「SQL 目录的镜像」。
 */

import { repoOf } from '@zjarlin/entity-model/backend'
import type { EntityManager, ObjectLiteral, SelectQueryBuilder } from 'typeorm'
import type { ConditionClause } from './legacy-conditions.ts'

/**
 * 一列「怎么选、叫什么」。
 *
 * `select` 写**实体属性名**（`d.leafFlag`），`as` 是协议里的输出键（原始列名）。
 * 两件事都不能省：
 *
 * - 用属性名而不是列名：TypeORM 的 `replacePropertyNames` 会把它翻成真实列名
 *   （两种方言都翻，见 `entity-model/column.ts`），于是实体属性改名时这里跟着报错；
 *   写 `leaf_flag` 只会在真库上静默返回 `undefined`。
 * - 保留原始列名做输出键：各模块下面的 `*View` 映射函数按列名键（`row.leaf_flag`）
 *   取值，那是协议形状的唯一事实源（哪个键省略、哪个键写 null、键序如何）。
 *   换成 TypeORM 默认的 `别名_属性名`（`d_leafFlag`）等于重写一遍协议。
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
export const EMPTY_CLAUSE: ConditionClause = { clause: '', params: {}, isEmpty: true }

/**
 * 有条件的把 {@link ConditionClause} 挂到 qb 上。
 *
 * 两条实测到的坑都由这里吸收，所以每个调用点都不必自己判：
 *
 * 1. `andWhere("")` 生成 `WHERE x AND  ORDER BY …`（两种方言都是
 *    `syntax error`）—— 空条件必须整段跳过；
 * 2. `andWhere` 作为**第一个**条件时生成 `WHERE  AND x`，同样非法 ——
 *    所以没有任何条件时要用 `where`。
 */
export function andCondition(
  qb: SelectQueryBuilder<ObjectLiteral>,
  built: ConditionClause,
): SelectQueryBuilder<ObjectLiteral> {
  if (built.isEmpty) {
    return qb
  }
  return qb.expressionMap.wheres.length === 0
    ? qb.where(built.clause, built.params)
    : qb.andWhere(built.clause, built.params)
}

/** 依次挂上排序；空数组时原样返回。 */
export function applyOrder(
  qb: SelectQueryBuilder<ObjectLiteral>,
  order: readonly Ordering[],
): SelectQueryBuilder<ObjectLiteral> {
  let next = qb
  for (const item of order) {
    next = next.addOrderBy(item.column, item.direction)
  }
  return next
}

/** 一条读查询的全部输入。 */
export interface ReadOptions {
  readonly manager: EntityManager
  /** 实体元数据名（`@zjarlin/entity-model` 的 `SystemDept` 等）。 */
  readonly entity: string
  /** SQL 别名（`d` / `r` / `m` / `u`）。 */
  readonly alias: string
  readonly columns: readonly ProjectionColumn[]
  readonly where: (qb: SelectQueryBuilder<ObjectLiteral>) => SelectQueryBuilder<ObjectLiteral>
  readonly order?: readonly Ordering[]
  /** `limit` 与 `offset` 都按调用方给的值原样下发。 */
  readonly page?: { readonly limit: number; readonly offset?: number }
}

/**
 * 一条带投影的读，回 `getRawMany()` 的扁平对象（键就是 `columns[].as`）。
 *
 * **`select([])` 起手**：TypeORM 会丢弃实体默认投影，于是 `addSelect` 出来的键
 * 就是显式别名。不加 `select([])` 时 `addSelect` 只是**追加**在默认投影之后，
 * 键名会变成 `d_id` 这种前缀形状 —— 那条路径能跑，但所有 `*View` 映射都取不到值。
 */
export function readRows<Row extends object>(options: ReadOptions): Promise<Row[]> {
  const projected = project(options)
  const filtered = options.where(projected)
  const ordered = applyOrder(filtered, options.order ?? [])
  const bounded = options.page === undefined
    ? ordered
    : options.page.offset === undefined
      ? ordered.limit(options.page.limit)
      : ordered.limit(options.page.limit).offset(options.page.offset)
  return bounded.getRawMany<Row>()
}

/**
 * 同一条 WHERE 的 `COUNT(*)`。
 *
 * 不开投影（`getCount()` 自己生成 `COUNT(1)`）：省掉 `CAST` 与列名翻译，
 * 也就不会出现「数出来的行数与列表用的条件不同」。
 *
 * 已实测（typeorm 0.3.31）：`getCount()` **不受** `limit` / `offset` 影响，
 * 所以调用方先 `limit` 再 `getCount` 是安全的，不需要 clone。
 */
export function countRows(options: Omit<ReadOptions, 'columns' | 'order' | 'page'>): Promise<number> {
  return options
    .where(repoOf(options.manager, options.entity).createQueryBuilder(options.alias))
    .getCount()
}

function project(options: ReadOptions): SelectQueryBuilder<ObjectLiteral> {
  const qb = repoOf(options.manager, options.entity)
    .createQueryBuilder(options.alias)
    .select([])
  for (const column of options.columns) {
    qb.addSelect(column.select, column.as)
  }
  return qb
}
