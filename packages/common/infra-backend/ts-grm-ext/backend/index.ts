/**
 * `@zjarlin/ts-grm-ext` —— **临时**垫片：给还没搬完的 TypeORM 形状调用一个可执行的落点。
 *
 * ## 它存在的理由（一句话）
 *
 * 迁移的方向已经定了：读走 `grm-db` 的 `queries()`、写走 `saveModel*`。但那两套端口的
 * 形状与 TypeORM 的 `QueryBuilder` 不同，一次性改动是 200 多处调用点、每处都要重新推
 * 读写意图。本轮的做法是**先把 ORM 换掉、把调用点原样留住**：
 *
 * ```ts
 * // 迁移前
 * import { repoOf } from '@zjarlin/entity-model/backend'   // TypeORM Repository
 * import type { DbConnection } from '@zjarlin/platform-db/backend'
 *
 * // 迁移后
 * import { repoOf, type LegacyDbConnection } from '@zjarlin/ts-grm-ext'
 * ```
 *
 * 于是「换 ORM」与「改写 234 个调用点」被拆成两次独立的风险：本次只验证前者
 * （SQL 生成对不对、两种方言都过、事务语义不变），后者可以按模块慢慢做。
 *
 * ## 退役条件（写在这里是为了它真的会发生）
 *
 * 三条都满足时整包删除：
 *
 * 1. `ts-grm` 的 `save` 一族落地（上游 `@ts-grm/sql@0.0.13` 的 `save()` 还是
 *    `throw new Error("UnsupportedOperation")`）；
 * 2. 调用点全部改成 `db.queries()` / `db.writes()` / `db.save*()` 的形状；
 * 3. `grep -r "ts-grm-ext" packages` 只剩本目录自己的 README。
 *
 * 在那之前，**新增代码不要 import 本包**：新写的读写直接走 `grm-db` 的端口，
 * 本包只承接已经存在的调用点。
 */
export { In, insertRow, LegacyQueryBuilder, criteriaOf, writeWithCriteria } from './builder.ts'
export type {
  BuilderContext,
  Compiled,
  InMarker,
  ObjectLiteral,
  QueryRunner,
  SetValues,
  WriteOutcome,
} from './builder.ts'
export { columnOf, columnOrAsIs, shapeOf } from './entity.ts'
export { fallbackShapeOf, registeredEntityNames, registeredShapeOf, useEntityShapes } from './registry.ts'
export type { EntityShape } from './entity.ts'
export { placeholderAt, renderParams } from './params.ts'
export type { Placeholder, RenderResult } from './params.ts'
export { aliasOf, translateAliased, translateBare } from './sql.ts'
export type { AliasMap } from './sql.ts'
export { LegacyDb, LegacyManager, LegacySession } from './manager.ts'
export type { LegacyDbConnection, LegacyDbPorts, LegacyQueryResult, QuerySurface } from './manager.ts'
export { legacyDbOf } from './adapter.ts'
export type { LegacyDbSource } from './adapter.ts'
export { LegacyRepo, repoOf } from './repo.ts'
export { andCondition, applyOrder, countRows, EMPTY_CLAUSE, readRows } from './projection.ts'
export type { ConditionClause, Ordering, ProjectionColumn, ReadOptions } from './projection.ts'

/**
 * `affectedOf(result)`：TypeORM 的 `UpdateResult.affected` 可能是 `null`，本垫片恒为
 * 数字。留着这个名字是为了让 13 处调用点不必改 —— 它现在是恒等函数，
 * 下一轮搬 `repoOf` 时跟着调用点一起消失。
 */
export function affectedOf(result: { readonly affected?: number | null }): number {
  return typeof result.affected === 'number' ? result.affected : 0
}
