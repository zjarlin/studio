import { inject, Single } from '@zjarlin/cordis-ext/backend'
import type { SqlClient } from './contract.ts'
import { GRM_DB, type Db } from './index.ts'
import { createSqlClientHandle } from './sql-client-handle.ts'
import { SQL_CLIENT } from './sql-client-token.ts'

/**
 * 裸 ts-grm 客户端 bean。
 *
 * ## 为什么不是一个把 `db.client()` 结果存下来的单例
 *
 * `Db` 的客户端会随模型集合与过滤器快照换代：热插拔一个功能包之后，
 * `db.client()` 返回的是**新一代**对象。若 bean 在构造时缓存旧客户端，业务方
 * 注入到的就是上一代快照 —— 新注册的模型在它眼里不存在，症状要到那条查询
 * 才显形。所以这里返回代理，每次读成员都重新解析 `db.client()`。
 *
 * ## 为什么只暴露 `SqlClient`
 *
 * 日常读写仍然注入 `GRM_DB`：`reads` / `queries` / `writes` / `transaction`
 * 携带视图投影、`bigint -> text` 与写入事务语义，`SqlClient` 绕开那些端口。
 * 本 bean 服务的是确实需要 ts-grm 原生客户端的场景。
 */
@Single(SQL_CLIENT)
export class SqlClientBean {
  constructor(@inject(GRM_DB) private readonly db: Db) {
    // 代理本身与 `sqlClient` 门面共用一份实现（`./sql-client-handle.ts`）：
    // 逐成员解析、内省成员不转发、`current()` 返回裸客户端。
    return createSqlClientHandle(() => this.db.client(), this) as unknown as SqlClientBean
  }

  /**
   * 当前这一代客户端。
   *
   * 跨多次调用需要落在同一个快照上时显式取一次：`const sql = bean.current()`。
   * 逐成员代理适合「每次调用都接受最新一代」的普通业务。
   *
   * 只有类型声明作用：`constructor` 返回的代理已经在运行时提供了这个成员。
   */
  declare current: () => SqlClient
}

export { SQL_CLIENT } from './sql-client-token.ts'
