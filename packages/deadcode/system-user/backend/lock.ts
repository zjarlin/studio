/**
 * 菜单目录同步的互斥执行。
 *
 * Kotlin 侧用 `DatabaseLock`：PostgreSQL 走会话级 advisory lock（跨进程），
 * 单文件 SQLite 走进程内 `ConcurrentHashMap`。这里保留**同一套语义**，
 * 因为「拿不到就立刻返回 null、由调用方翻成 400」是用户可见的行为
 * （`菜单目录正在同步，请重试`），不是实现细节。
 *
 * ## 2026-11-28：锁的实现改由 `Db` 提供
 *
 * 原先这把锁是一个**独立**的 DI token（宿主绑 `InProcessMenuCatalogLock`），
 * 那意味着「换部署形态要换锁」只能靠人记住：多实例生产上忘了换，行为与单实例
 * 开发环境**一模一样**，只在并发下表现成「同一个目录被同步了两遍」。
 *
 * 现在 {@link DatabaseMenuCatalogLock} 把 `tryLock` 转发给 `Db`：PostgreSQL 上是
 * 真 advisory lock（跨进程），sql.js 上是进程内键集合 ——「用哪种锁」跟着
 * 「连的是哪种方言」走，而方言本来就是装配层的一个决定。
 *
 * 这个包**不再导出** `InProcessMenuCatalogLock`：留着等于给下一个改这块的人两条都
 * 「看起来能跑」的路。要替换锁的用例直接实现 {@link MenuCatalogLock}（一个方法）即可，
 * 不必再借一个实现类。
 */

import { inject, Single, type Token } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db } from '@zjarlin/tgm-ext/backend'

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
 * 为什么仍然保留一个 token，而不是让 `MenuCatalogService` 直接调 `db.tryLock`：
 * 用例要能绑一把「永远占用」的锁来验证 400 分支（`tests/di.test.ts`），
 * 而真库上制造一次并发同步既慢又不稳。token 让「替换」保持一行，同时**实现**
 * 只有一个（{@link DatabaseMenuCatalogLock}）—— 它靠 `@Single(MENU_CATALOG_LOCK)`
 * + `@inject(GRM_DB)` 自己登记，宿主不再 `new` 它。
 *
 * 用 `Symbol.for` 而不是 `Symbol()`：`Symbol()` 在两次动态 import 之间会得到两个
 * 不同的值 —— 症状是「宿主绑定了、服务却解析不到」，与 `GRM_DB` 同一理由。
 */
export const MENU_CATALOG_LOCK: Token<MenuCatalogLock> = Symbol.for('zjarlin.menu-catalog.lock')

/** 本包需要的 `Db` 能力面：只有锁一位。 */
export type MenuCatalogLockDbPort = Pick<Db, 'tryLock'>

/**
 * 真锁：转发给连接自己的 `tryLock`（见 `tgm-ext/contract.ts` 的 `DbConnection.tryLock`）。
 *
 * 收窄成 `Pick<Db, 'tryLock'>` 而不是整个 `Db`：这个类只做一件事，
 * 收全量会让「它会不会偷偷读表」变成一个要读实现才能回答的问题。
 */
@Single(MENU_CATALOG_LOCK)
export class DatabaseMenuCatalogLock implements MenuCatalogLock {
  constructor(@inject(GRM_DB) private readonly db: MenuCatalogLockDbPort) {}

  async tryExecute<T>(key: string, block: () => Promise<T>): Promise<T | null> {
    return await this.db.tryLock(key, block)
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
  // 入参是 `string`（调用方可能来自请求上下文），所以只有精确等于 postgres 才加锁：
  // mysql / oracle 的行锁语法不同，静默当成 PG 会把 `FOR UPDATE SKIP LOCKED` 发过去。
  return dialect === 'postgres'
}
