import type { Dialect } from './contract.ts'

/**
 * 方言名 → 驱动名。
 *
 * 驱动表住在 `tgm-ext`，所以「哪个方言用哪个驱动」也只属于本包。宿主不再保存
 * 这份映射（原先在 `backend-ts/src/app/grm-connection.ts`，与本包的驱动注册表
 * 分居两处，新增方言时必须同时改两边）。
 *
 * ## 为什么是 `switch` 而不是三元
 *
 * 三元的 else 是**兜底**：将来多一个合法方言时会静默落到另一个驱动 ——
 * 症状是「配了 A 方言却连到一个 B 连接，表都在、数据全空」，比启动失败难查得多。
 * `switch` + 显式 `default` 让「新增方言但没接线」变成装配期可读错误。
 *
 * 本文件**零 import 运行期模块**（只取类型），因此浏览器图可以安全引用：
 * 它不拖 `pg` / `sql.js` / `node:*`。
 */
export function grmDriverOf(dialect: Dialect | string): 'postgres' | 'better-sqlite3' {
  switch (dialect) {
    case 'postgres':
      return 'postgres'
    case 'sqlite':
      // Node / Bun 的 SQLite 走 better-sqlite3。Bun 1.4.5 上不再 panic，
      // `bun build --compile` 也能把 addon 编进单机二进制。浏览器形态不走这条
      // 映射，继续用内置 `sqljs`（原生模块进不了浏览器图）。
      return 'better-sqlite3'
    default:
      throw new Error(
        `装配失败：不支持数据库方言 ${JSON.stringify(dialect)}。`
        + '本发行版只交付 postgres / sqlite（Node 上是 better-sqlite3，浏览器上是 sql.js）；'
        + 'oracle / sqlserver / mysql 的驱动没有被编译进单机产物'
        + '（见 backend-ts/scripts/build-standalone.ts），'
        + '要支持它们必须先在发行版里加驱动，而不是改一个配置值。',
      )
  }
}
