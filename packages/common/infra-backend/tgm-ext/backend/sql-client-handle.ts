import type { SqlClient } from './contract.ts'
import type { SqlClientHandle } from './sql-client-token.ts'

/**
 * 把「每次成员访问现取一代客户端」做成一个稳定身份的句柄。
 *
 * 两个入口共用这一份实现（[`./sql-client-bean.ts`](sql-client-bean.ts) 的可注入 bean 与
 * [`./sql-client-facade.ts`](sql-client-facade.ts) 的免注入 `sqlClient`）：
 * 「内省成员不转发、业务成员逐次解析」这条判据只有一处真源，复制第二份迟早漂移 ——
 * 而漂移的症状是 `await sqlClient` 提前建客户端，然后在没有模型时抛出
 * 「没有任何已注册模型」，与调用点看起来毫无关系。
 *
 * ## 为什么是 Proxy 而不是快照
 *
 * `Db.client()` 的结果会随模型集合与过滤器快照换代。若把构造那一刻的客户端存下来，
 * 业务方持有的就是上一代对象：新注册的模型在它眼里不存在，症状要到那条查询才显形。
 *
 * ## 为什么 `current()` 返回裸客户端
 *
 * 跨多次调用需要落在同一个快照上时（一次事务、一组要共享过滤器快照的查询）显式取一次：
 * `const sql = sqlClient.current()`。它返回**裸** `SqlClient`，不再套一层代理，
 * 否则调用方拿到的「快照」仍在逐次解析，等于没有固定。
 *
 * ## `host` 参数是给 bean 用的
 *
 * 传进来的对象会成为代理的 target，因此 `bean instanceof SqlClientBean` 仍然成立
 * （Inversify 与调用点都可能这么做）。门面没有现成实例可传，省略即可。
 */
export function createSqlClientHandle(resolve: () => SqlClient, host?: object): SqlClientHandle {
  const current = (): SqlClient => resolve()
  const target = host ?? {}
  // 与类方法同形：不可枚举，不会被 `Object.keys` / 展开语法当成业务成员。
  Object.defineProperty(target, 'current', { value: current, configurable: true, writable: true })
  return new Proxy(target as SqlClientHandle, {
    get(target, property) {
      if (property === 'current') return current
      // 内省成员必须在任何客户端解析之前挡掉：句柄可能先于模型注册被求值/被读，
      // 那一刻 `db.client()` 会抛「没有任何已注册模型」。
      // `then` 决定对象会不会被当作 Promise（`await sqlClient` 会先读它）；
      // `toJSON` / `inspect` / `toString` / `valueOf` 则会在日志、错误上报与调试器里被读。
      // 它们都不是 SQL 成员，不能因为一次日志输出就提前解析客户端。
      if (META_PROPERTIES.has(property) || typeof property === 'symbol') {
        return Reflect.get(target, property, target)
      }
      const client = resolve()
      const value = Reflect.get(client, property, client)
      return typeof value === 'function' ? value.bind(client) : value
    },
  })
}

/**
 * 代理不应转发给数据库客户端的元信息成员。
 *
 * 只列「内省明确会读、且客户端没有同名业务含义」的名字：`then` 决定对象会不会被
 * 当成 Promise，`toJSON` / `inspect` / `constructor` / `toString` / `valueOf` 决定日志、
 * 报错与调试输出。其余字符串成员仍按 `SqlClient` 的成员解析，不在这里白名单化。
 */
const META_PROPERTIES: ReadonlySet<PropertyKey> = new Set<PropertyKey>([
  'then',
  'toJSON',
  'constructor',
  'inspect',
  'toString',
  'valueOf',
])
