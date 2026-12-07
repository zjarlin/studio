import { inject, Single } from '@zjarlin/cordis-ext/backend'
import type { SqlClient } from './contract.ts'
import { GRM_DB, type Db } from './index.ts'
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
    return new Proxy(this, {
      get(target, property) {
        if (property === 'current') return target.current.bind(target)
        // 内省成员必须在任何客户端解析之前挡掉：bean 可能先于模型注册被实例化，
        // 那一刻 `db.client()` 会抛「没有任何已注册模型」。
        // `then` 决定对象会不会被 Inversify 当成 Promise；`toJSON` / `inspect` /
        // `toString` / `valueOf` 则会在日志、错误上报与调试器里被读。
        // 它们都不是 SQL 成员，不能因为一次日志输出就提前解析客户端。
        if (META_PROPERTIES.has(property)) return Reflect.get(target, property, target)
        // `Symbol.toStringTag` 等符号内省同样不触发建客户端：调试器、日志库
        // 与 `instanceof` 都会问这些属性。
        if (typeof property === 'symbol') return Reflect.get(target, property, target)
        const client = target.db.client()
        const value = Reflect.get(client, property, client)
        return typeof value === 'function' ? value.bind(client) : value
      },
    })
  }

  /**
   * 当前这一代客户端。
   *
   * 跨多次调用需要落在同一个快照上时显式取一次：`const sql = bean.current()`。
   * 逐成员代理适合「每次调用都接受最新一代」的普通业务。
   */
  current(): SqlClient {
    return this.db.client()
  }
}

/**
 * 代理不应转发给数据库客户端的元信息成员。
 *
 * 只列「内省明确会读、且客户端没有同名业务含义」的名字：`then` 决定对象会不会被
 * 当成 Promise，`toJSON` / `inspect` / `constructor` / `toString` / `valueOf` 决定日志、
 * 报错与调试输出。其余字符串成员仍按 `SqlClient` 的成员解析，不在这里白名单化。
 */
const META_PROPERTIES = new Set<PropertyKey>([
  'then',
  'toJSON',
  'constructor',
  'inspect',
  'toString',
  'valueOf',
])

export { SQL_CLIENT } from './sql-client-token.ts'
