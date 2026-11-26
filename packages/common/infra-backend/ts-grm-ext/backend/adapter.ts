/**
 * `grm-db` 的 `Db` → 垫片的 {@link LegacyDbConnection}。
 *
 * ## 为什么是适配器而不是「让 Service 直接依赖 `Db`」
 *
 * 功能包要的是**三个方法**（`manager()` / `query()` / `transaction()`）加一个方言名。
 * 直接把 `Db` 递进去的后果是功能包的签名上出现了 `registerModels()` / `useDriver()` /
 * `connection()` 这些「装配才干的事」，于是「某天有人在业务里顺手换一次驱动」从
 * 不可能变成可能。收窄成 `Pick<LegacyDbConnection, …>`（迁移前是
 * `Pick<DbConnection, 'manager' | 'dialect'>`）把这件事表达成类型。
 *
 * ## 连接从哪来
 *
 * `db.connection()` 是 `grm-db` 取（惰性创建）连接资源的唯一入口，它已经合并了
 * 宿主的连接参数、借来的那条连接、以及命名覆盖。这里不再自己建池 —— 建第二个池
 * 的症状是「两条连接看到不同的数据」，而那在一个有事务的系统里等于数据损坏。
 */
import type { Db } from '@zjarlin/grm-db/backend'
import { LegacyDb, type LegacyDbConnection, type QuerySurface } from './manager.ts'

/**
 * `Db` 上垫片真正用到的两项。
 *
 * `Pick` 而不是整个 `Db`：传给 {@link legacyDbOf} 的多半是宿主的服务实例，
 * 这里写明「我只碰这两项」比在文档里写一句更有约束力。
 */
export type LegacyDbSource = Pick<Db, 'connection' | 'transaction'>

/** 把 `grm-db` 的服务包成功能包看到的连接形状。 */
export function legacyDbOf(db: LegacyDbSource): LegacyDbConnection {
  return new LegacyDb({
    connection: (): QuerySurface => {
      const connection = db.connection()
      return {
        dialect: connection.dialect,
        placeholder: connection.placeholder,
        query: (text, params) => connection.query(text, params),
      }
    },
    transaction: async (fn) => await db.transaction(async (session) => await fn(session)),
  })
}
