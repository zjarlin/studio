/**
 * 随心记手写 SQL 的方言适配。
 *
 * 为什么这个包不用 ts-grm 的模型端口：本包的核心读写是**加密列 + 租约 + 递归关系**，
 * 三者都落在「一条显式 SQL」上（`SELECT … FOR UPDATE`、`UPDATE … WHERE lease_until<=?`、
 * 自连接取一层邻域），用模型端口只能表达成「查回来再在内存里过滤」，而租约与并发
 * 的正确性依赖库侧的条件更新。
 *
 * 与 `iot-rule` / `iot-alert` 同口径但**不跨包 import**：功能包门禁禁止跨切片直连
 * 后端内部文件，各包持有一份薄的方言适配器是本仓既有做法。
 */
import type { Db, Dialect, DbSession } from '@zjarlin/tgm-ext/backend'

/**
 * 一包参数 + 一个能按顺序追加占位符的累加器。
 *
 * ## 为什么 SQLite 也用编号占位符（`?1`）而不是裸 `?`
 *
 * 裸 `?` 在 SQLite 里是**按出现次数**编号的：同一个 `?` 出现两次就是两个参数位，
 * 而同一个占位符字符串被拼进两个位置（`LOWER(n.title) LIKE LOWER(?) OR LOWER(n.content) LIKE LOWER(?)`
 * 共用一个 slot）只绑定一次，两端对不上 —— 实测报 `SQLITE_MISMATCH: datatype mismatch`。
 *
 * 更隐蔽的是**拼接顺序**：`visibilityClause(space, list)` 里 id 列表先 `add`、space 后
 * `add`，但 SQL 文本里 space 先出现。裸 `?` 按位置取值，于是 id 被当成 space ——
 * 症状是「所有批量可见性查询都返回空」，而单条查询全绿。
 *
 * `?N` 由驱动按键号取值（sql.js 的 `bind` 按 index 绑定，实测支持跳号与重复），
 * 因此「同一个值在多处复用」与「拼接顺序与文本顺序不一致」都不再是风险；
 * PG 的 `$N` 本来就是同一语义，两种方言从此同形。
 */
export class MemoryBindings {
  private readonly values: unknown[] = []

  constructor(private readonly style: ReturnType<Db['connection']>['placeholder']) {}

  add(value: unknown): string {
    this.values.push(value)
    return this.style === 'numbered' ? `$${this.values.length}` : `?${this.values.length}`
  }

  /** 一组值展开成 `(?1,?2,…)`；空数组返回 `(NULL)`（调用方应自行短路）。 */
  list(values: readonly unknown[]): string {
    if (values.length === 0) return 'NULL'
    return `(${values.map((value) => this.add(value)).join(', ')})`
  }

  get bindings(): readonly unknown[] {
    return [...this.values]
  }
}

/** 方言相关的表达式拼装。只在 `backend/` 内使用。 */
export class MemorySql {
  constructor(private readonly db: Pick<Db, 'connection'>) {}

  get dialect(): Dialect {
    return this.db.connection().dialect
  }

  get isSqlite(): boolean {
    return this.dialect === 'sqlite'
  }

  bindings(): MemoryBindings {
    return new MemoryBindings(this.db.connection().placeholder)
  }

  /**
   * 语句出口。**现在是恒等函数**，保留它只为调用点不必逐条改。
   *
   * 原来这里把裸 `?` 按出现顺序翻成 `$N`，但那条路径有两个已实测的缺陷：
   *
   * 1. 同一个 `add()` 的占位符字符串被拼进两个位置时（`title LIKE ? OR content LIKE ?`
   *    共用一个 slot），SQL 里出现两个 `?`、bindings 只有一个值 —— SQLite 报
   *    `datatype mismatch`，PG 则是参数位错位；
   * 2. 拼接顺序与文本顺序不一致时（`visibilityClause` 先 `add` id 列表、后 `add` space，
   *    文本里 space 在前），裸 `?` 按位置取值会把 id 当 space 用，批量查询静默返回空。
   *
   * 现在 `MemoryBindings.add` 在两种方言下都直接产出编号占位符（`$N` / `?N`），
   * 值按编号绑定，复用一个值、调换拼接顺序都不再影响语义。任何还带裸 `?` 的语句
   * 都说明有人绕过了 `bindings`，应当在那里修，而不是在这里猜。
   */
  sql(statement: string): string {
    return statement
  }

  /**
   * JSON 列读成文本。PG 的 `jsonb` 直接比较/读回对象，SQLite 是 TEXT。
   *
   * 未交付的方言显式拒绝：`Dialect` 是上游 `Dialect`（含 mysql / oracle），
   * 「不是 sqlite 就按 PG 拼」会把 `CAST(... AS TEXT)` 发到 MySQL 上（合法但语义不同）。
   */
  jsonText(column: string): string {
    switch (this.dialect) {
      case 'postgres':
        return `CAST(${column} AS TEXT)`
      case 'sqlite':
        return column
      default:
        throw new Error(`随心记：方言 ${JSON.stringify(this.dialect)} 没有 JSON 列读取实现`)
    }
  }

  /** 大小写不敏感的关键词匹配。两种方言都支持 `LIKE`，PG 侧另给 `ILIKE` 语义。 */
  like(column: string, placeholder: string): string {
    switch (this.dialect) {
      case 'sqlite':
        return `LOWER(${column}) LIKE LOWER(${placeholder}) ESCAPE '\\'`
      case 'postgres':
        return `${column} ILIKE ${placeholder} ESCAPE '\\'`
      default:
        throw new Error(`随心记：方言 ${JSON.stringify(this.dialect)} 没有大小写不敏感的匹配实现`)
    }
  }

  /**
   * 行锁子句。
   *
   * SQLite 只有一个写者、且事务是 `BEGIN IMMEDIATE`，拿不到行锁也不需要 —— 返回空串，
   * 依赖事务串行化。PG 侧按需 `FOR UPDATE` / `FOR SHARE`。
   *
   * `skipLocked` 只给「领取任务」用：多个 worker 并发时不该互相等待。
   */
  lock(mode: 'update' | 'share' | 'update-skip', rows = ''): string {
    switch (this.dialect) {
      case 'sqlite':
        return ''
      case 'postgres': {
        const suffix = rows === '' ? '' : ` OF ${rows}`
        if (mode === 'share') return `FOR SHARE${suffix}`
        if (mode === 'update-skip') return `FOR UPDATE${suffix} SKIP LOCKED`
        return `FOR UPDATE${suffix}`
      }
      default:
        throw new Error(`随心记：方言 ${JSON.stringify(this.dialect)} 没有行锁子句`)
    }
  }

  /** 布尔列的写入值：SQLite 只认 0/1，`sql.js` 对 `true` 直接抛。 */
  bool(value: boolean): boolean | number {
    switch (this.dialect) {
      case 'sqlite':
        return value ? 1 : 0
      case 'postgres':
        return value
      default:
        throw new Error(`随心记：方言 ${JSON.stringify(this.dialect)} 没有布尔写入值`)
    }
  }
}

export function memorySql(db: Pick<Db, 'connection'>): MemorySql {
  return new MemorySql(db)
}

/**
 * 事务会话的类型面。
 *
 * 只暴露 `sql.rawSql`：任意 SQL 只有这一条通道。用例里的假会话实现这一个方法即可。
 */
export type MemorySession = {
  sql: {
    rawSql(text: string, params?: readonly unknown[]): Promise<readonly (readonly unknown[])[]>
  }
}

/** 一条查询的连接面：既能非事务查询，也能开事务。 */
export type MemoryDb = Pick<Db, 'connection' | 'client' | 'transaction'>
