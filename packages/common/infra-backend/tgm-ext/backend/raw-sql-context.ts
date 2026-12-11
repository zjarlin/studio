import { EntityManager } from '@ts-grm/core'
import { FilterManager } from '@ts-grm/sql'
import type { DbOpenContext } from './contract.ts'

let cached: DbOpenContext | undefined

/**
 * 没有模型快照时仍能装 `rawSql` 的最小上下文。
 *
 * SQL 工作台与连通性探活不读实体。`newSqlClient` 只把这份上下文存起来，
 * `rawSql` 走驱动执行器，不碰模型表。缓存一份：每次事务都 `combine()` 没有收益。
 */
export function rawSqlOpenContext(): DbOpenContext {
  if (cached === undefined) {
    cached = {
      entityManager: (EntityManager.combine as (...parts: readonly unknown[]) => DbOpenContext['entityManager'])(),
      filterManager: new FilterManager() as DbOpenContext['filterManager'],
    }
  }
  return cached
}
