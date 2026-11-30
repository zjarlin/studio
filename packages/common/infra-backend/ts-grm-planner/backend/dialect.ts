/**
 * 方言注册表 —— 「本包支持哪些方言」的唯一出处。
 *
 * 上游 `ts-grm-migrate` 覆盖五种方言（PG / MySQL / SQLite / SQL Server / Oracle），
 * 每种都带着自己的 introspector + DDL 生成器 + 执行器 + 类型归一化，约 2100 行。
 * 本包只实现 **PostgreSQL 一种**。
 *
 * ## 为什么 SQLite 被删掉了（它曾经在这里）
 *
 * 上游那套 SQLite 实现（`introspector/sqlite.ts` 351 行 + `ddl/sqlite.ts` 169 行）
 * 在本仓从来没有调用方，而且它的两条主路径都是走不通的：
 *
 * 1. **catalog 读取没接上**：SQLite 没有 `information_schema`，读结构要走
 *    `sqlite_master` + `pragma`，而宿主没有任何把 sql.js 实例交给规划器的路径 ——
 *    `plan-migrations.ts` 在 `DB_DIALECT !== 'postgres'` 时直接拒绝。
 * 2. **重建表路径直接抛错**：SQLite 无法原地 drop column / 改类型 / 改约束，
 *    上游那支 `_rebuildTable()` 的实现就是 `throw diagnostic('ddl_sqlite_3')` ——
 *    也就是说「比出差异」之后没有任何一条 SQL 能表达它。
 *
 * 两件都成立时，留着它不是「为将来准备」，而是**给调用方一个能编译、能运行、
 * 但一定失败的选项**。删掉之后，「非 postgres 就拒绝」变成唯一可能的行为，
 * 而不是「实现里有、只是没人用」。
 *
 * SQLite 侧要同步 schema 时**直接写迁移 SQL**（`backend-ts/migrations/host/sqlite/`），
 * 那边由迁移引擎回放，与本包无关。
 *
 * ## 为什么还留着一张表
 *
 * `dialect.ts` 是「没实现的方言必须在装配前被拒掉」这条约束的落点。删掉它，
 * 加第二种方言时就会变成散落在各处的 `switch` 分支，而漏掉一支的症状是
 * 运行到一半才炸。
 */

/** 本包认识的方言标识 */
export type DialectName = 'postgres'

export interface DialectInfo {
  readonly name: DialectName
  /** ts-grm 上游对应的驱动类名（诊断文案里指认「谁提供这个实现」） */
  readonly tsGrmDrivers: ReadonlyArray<string>
  /** 本包是否**端到端可用**（结构读取 + DDL 生成都具备） */
  readonly implemented: boolean
}

export const DIALECTS: ReadonlyArray<DialectInfo> = [
  { name: 'postgres', tsGrmDrivers: ['PostgresDriver'], implemented: true },
]

export const DIALECT_NAMES: ReadonlyArray<DialectName> = DIALECTS.map((d) => d.name)

export const IMPLEMENTED_DIALECT_NAMES: ReadonlyArray<DialectName> = DIALECTS.filter(
  (d) => d.implemented,
).map((d) => d.name)

/**
 * 取某个方言的支持信息。
 * 类型上入参已受限，但配置文件可能是无类型的 JS，所以这里仍做运行时兜底。
 */
export function dialectInfo(name: string): DialectInfo {
  const found = DIALECTS.find((d) => d.name === name)
  if (found == null) {
    throw new Error(
      `不支持的方言 "${name}"：本包只实现 ${DIALECT_NAMES.join(' / ')}。`
        + 'SQLite / MySQL 的 schema 同步请直接写迁移 SQL（见 dialect.ts 文件头）。',
    )
  }
  return found
}
