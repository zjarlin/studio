import type { DbDriver } from '../contract.ts'

/**
 * **按需注册**的内置驱动表。
 *
 * ## 为什么需要它
 *
 * `Db` 的构造函数是同步的，但 `better-sqlite3` 不能静态 import 进根入口
 * （原生 addon，会打穿浏览器产物，与 `pg` 同一条约束）。于是「注册」只能由
 * **驱动模块自己的加载**触发：
 *
 * ```ts
 * import { betterSqliteDriver } from '@zjarlin/tgm-ext/better-sqlite3'
 * // ↑ 模块求值时就调了 registerDefaultDriver(betterSqliteDriver)
 * ```
 *
 * `Db` 构造时把这张表整份拷进自己的 `drivers`，于是「先 import 驱动、再
 * `plugin(Db)`」这条路径不需要调用方再写一句 `useDriver()`。
 *
 * ## 浏览器安全
 *
 * 本文件只持有 `Map<string, DbDriver>`，**零运行时 import**。根入口引它不会把
 * 任何原生模块带进来；只有真的 import 了 `better-sqlite3` 子路径的进程才会往里
 * 塞东西。
 */
const defaults = new Map<string, DbDriver>()

/** 驱动模块加载时调用；同名后写覆盖（与 `useDriver` 的叠加语义不同，这里只留一份）。 */
export function registerDefaultDriver(driver: DbDriver): void {
  defaults.set(driver.name, driver)
}

/** `Db` 构造时调用：把已加载的默认驱动拷进实例。 */
export function defaultDrivers(): ReadonlyArray<DbDriver> {
  return [...defaults.values()]
}
