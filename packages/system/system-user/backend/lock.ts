/**
 * 菜单目录同步的互斥执行。
 *
 * Kotlin 侧用 `DatabaseLock`：PostgreSQL 走会话级 advisory lock（跨进程），
 * 单文件 SQLite 走进程内 `ConcurrentHashMap`。这里保留**同一套语义**，
 * 因为「拿不到就立刻返回 null、由调用方翻成 400」是用户可见的行为
 * （`菜单目录正在同步，请重试`），不是实现细节。
 */

import type { Token } from '@zjarlin/cordis-ext/backend'

/**
 * 互斥执行；已被占用时返回 `null`。
 *
 * 接口与 Kotlin `DatabaseLock.tryExecute` 同形：**不等待**。等待会把一次并发
 * 同步变成长事务排队，而同步本身要整表读写，排队只会放大锁等待。
 */
export interface MenuCatalogLock {
  tryExecute<T>(key: string, block: () => Promise<T>): Promise<T | null>
}

/**
 * `MenuCatalogLock` 在 DI 容器里的 token。
 *
 * 为什么它必须是**一个** token 而不是「在服务里 `new InProcessMenuCatalogLock()`」：
 * 这把锁的全部作用就是让两次并发同步互相看见。服务是 `@Single()`（同进程只有一个
 * 实例），所以两种写法在单实例部署下结果一样；但锁的**实现**是部署形态决定的
 * （单进程 / 将来多实例要换成跨进程锁），把它做成可绑定的一项，换实现时只动宿主
 * 装配处一行，`MenuCatalogService` 里不出现任何实现类的名字。
 *
 * 用 `Symbol.for` 而不是 `Symbol()`：`Symbol()` 在两次动态 import 之间会得到两个
 * 不同的值 —— 症状是「宿主绑定了、服务却解析不到」，与 `GRM_DB` 同一理由。
 */
export const MENU_CATALOG_LOCK: Token<MenuCatalogLock> = Symbol.for('zjarlin.menu-catalog.lock')

/** SQLite / 单实例部署用的进程内锁，行为与 Kotlin `InProcessDatabaseLock` 一致。 */
export class InProcessMenuCatalogLock implements MenuCatalogLock {
  private readonly held = new Set<string>()

  async tryExecute<T>(key: string, block: () => Promise<T>): Promise<T | null> {
    if (this.held.has(key)) {
      return null
    }
    this.held.add(key)
    try {
      return await block()
    } finally {
      this.held.delete(key)
    }
  }
}

/**
 * 只在事务会话里能用的「行锁」判据。
 *
 * Kotlin 用 JDBC 的 `metaData.supportsSelectForUpdate()` 决定 `SELECT … FOR UPDATE`。
 * 方言是这台进程已经知道的静态事实，不必每次同步再问一遍数据库；这里按方言给出同一结论，
 * 并把它抽成函数是为了让调用方读到的意图是「这把锁用不用行锁」而不是一个字符串比较。
 */
export function supportsRowLock(dialect: string): boolean {
  // sql.js 是单文件嵌入式库，没有并发行写者；PostgreSQL 需要行锁挡住并发的手工编辑。
  return dialect === 'postgres'
}
