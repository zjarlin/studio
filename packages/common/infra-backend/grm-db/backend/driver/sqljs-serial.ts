import { AsyncLocalStorage } from 'node:async_hooks'
import { SqliteDriver } from '@ts-grm/sql'
import type { TransactionOptions } from '@ts-grm/core'
import type { SqlJsDatabase } from '../contract.ts'

/**
 * sql.js 单库执行的串行闸门。
 *
 * `sql.js` 只有一份内存库、一个事务状态。池上的 `query()`、ts-grm 的
 * `findMany()` / `createQuery()` 与驱动自己的 `transaction()` 都落在同一份库上，
 * 只包住其中一条入口仍会让其他入口插进未提交事务：并发 `BEGIN` 直接报
 * `cannot start a transaction within a transaction`，池上写还会被卷入别人的事务，
 * 在对方回滚时一起消失。
 *
 * 因此闸门必须按**库句柄**分，并覆盖每一条能执行 SQL 的入口。`withNaming()`
 * 造出的连接视图共享同一份库，也必须共享同一条队列。
 */
interface SqlJsQueue {
  tail: Promise<void>
}

const sqlJsQueues = new WeakMap<SqlJsDatabase, SqlJsQueue>()

/**
 * 当前异步上下文已经持有的库。
 *
 * 事务回调里再调 `db.query()` / `session.sql.findMany()` 是常见写法。这些嵌套
 * 调用已经到了库的临界区里，若再次排队会等自己已经占住的名额，形成永久死锁。
 * 用 `AsyncLocalStorage` 而不是实例字段，是因为并发任务可能各自持有不同的库，
 * 字段会互相覆盖。
 */
const sqlJsOwnership = new AsyncLocalStorage<SqlJsDatabase>()

function queueOf(database: SqlJsDatabase): SqlJsQueue {
  let queue = sqlJsQueues.get(database)
  if (queue === undefined) {
    queue = { tail: Promise.resolve() }
    sqlJsQueues.set(database, queue)
  }
  return queue
}

/**
 * 在指定库的独占区间内执行一段操作。
 *
 * 临界区覆盖整个异步回调，而不是只包一句 `BEGIN`。调用方在语句之间 `await`
 * 时事件循环会切走，否则另一个请求仍能插进同一个事务。已经在当前库里执行的
 * 嵌套调用直接放行，由 {@link sqlJsOwnership} 识别。
 */
export async function runSqlJsExclusive<T>(
  database: SqlJsDatabase,
  operation: () => Promise<T>,
): Promise<T> {
  if (sqlJsOwnership.getStore() === database) {
    return await operation()
  }
  const queue = queueOf(database)
  let release: () => void = () => undefined
  const turn = new Promise<void>((resolve) => {
    release = resolve
  })
  const previous = queue.tail
  queue.tail = previous.then(() => turn)
  await previous
  try {
    return await sqlJsOwnership.run(database, operation)
  } finally {
    release()
  }
}

/**
 * 使用串行化事务管理器的 SQLite 驱动。
 *
 * ts-grm 的 `findMany()` 与 `createQuery().fetchList()` 不经过 `DbConnection.query()`，
 * 而是直接调用驱动的 `transactionManager.executeReadonly()`；事务接口也会自己发
 * `BEGIN`。只在连接对象外面加队列会漏掉这些路径，所以队列装在上游真正执行 SQL
 * 的边界上。事务上下文内部的嵌套查询会被上游事务管理器直接复用，不会重复入队。
 */
class SerializedSqliteDriver extends SqliteDriver {
  constructor(
    private readonly sqlJsDatabase: SqlJsDatabase,
    compatDatabase: unknown,
  ) {
    super(compatDatabase as never)
  }

  protected override createTransactionManager() {
    const base = super.createTransactionManager()
    const database = this.sqlJsDatabase
    return {
      execute: async <R>(options: TransactionOptions, fn: () => Promise<R>): Promise<R> =>
        await runSqlJsExclusive(database, async () => await base.execute(options, fn)),
      executeReadonly: async <R>(fn: () => Promise<R>): Promise<R> =>
        await runSqlJsExclusive(database, async () => await base.executeReadonly(fn)),
      get defaultExecutor() {
        return base.defaultExecutor
      },
    }
  }
}

/** 为一份 sql.js 内存库创建共享队列的驱动实例。 */
export function createSerializedSqliteDriver(
  database: SqlJsDatabase,
  compatDatabase: unknown,
): SqliteDriver {
  return new SerializedSqliteDriver(database, compatDatabase)
}
