import type { EntityManager, EntityTarget, ObjectLiteral, Repository } from "typeorm"

/**
 * 写入侧的方言归一。
 *
 * 三条与读侧对称的纪律：
 *
 * 1. **编号一律以十进制字符串写入**。已实测：`repo.insert({ id: "2080523674778288146" })`
 *    在两种方言上都精确落库；而传 JS `number` 在 sql.js 上**先舍入再绑定**
 *    （`2080523674778288000`）。调用方从 protocol 拿到的本来就是字符串，
 *    只要不在中间 `Number()` 一下就不会踩到。{@link bindId} 把这个约定收成一种写法。
 * 2. **`boolean` 传真布尔**，不要传 `0`/`1`：sql.js 侧 TypeORM 会转成 `0`/`1` 落库，
 *    PostgreSQL 侧原生 boolean；反过来（传 0/1）在 PostgreSQL 上是 `column is boolean
 *    but expression is integer`。
 * 3. **`timestamp` 传 `yyyy-MM-dd HH:mm:ss` 文本**。两种方言上都能被接受（sql.js 存
 *    TEXT、PostgreSQL 隐式转换），且不会经过 `Date` 的时区解释。
 *    不要传 `new Date()`：`pg` 会按 UTC 序列化它，`+08:00` 的机器上落库会差 8 小时。
 */

/**
 * 把协议里的编号绑定成数据库参数。
 *
 * `undefined` 与 `null` 都回 `null`（写 SQL NULL）。字符串原样、number 走
 * `Number.isSafeInteger` 断言 —— 越界的 number 一定已经在某个 `Number()` 上丢过精度，
 * 让它在这里抛比让它静默写错行好。
 */
export function bindId(value: string | number | null | undefined): string | null {
  if (value === null || value === undefined) {
    return null
  }
  if (typeof value === "string") {
    return value
  }
  if (!Number.isSafeInteger(value)) {
    throw new Error("entity-model: 编号超出安全整数范围，写入前不能经过 Number()")
  }
  return String(value)
}

/**
 * 「部分更新」的列值集：只包含**调用方显式提交**的键。
 *
 * 不用 `repo.save()` 做局部更新：`save()` 是「整行覆盖」语义（缺的列会写 NULL），
 * 而这里的 PATCH 语义是「没提交的列不动」。`repo.update(criteria, partial)` 生成的
 * 是 `UPDATE ... SET <只有这些列>`，正是要的形状。
 *
 * 空对象返回 `null`：`repo.update(id, {})` 在 TypeORM 0.3.31 上生成
 * `UPDATE t SET  WHERE ...`（语法错），**不是**「什么都不做」。这个守卫必须在这里，
 * 因为它看起来完全像一次无害的空更新。
 */
export function changeSetOf<Entity extends ObjectLiteral>(
  patch: Readonly<Partial<Record<keyof Entity & string, unknown>>>,
): Partial<Entity> | null {
  const entries = Object.entries(patch).filter(([, value]) => value !== undefined)
  if (entries.length === 0) {
    return null
  }
  return Object.fromEntries(entries) as Partial<Entity>
}

/**
 * `affected` 读取：TypeORM 的 `UpdateResult` / `DeleteResult` 上它可能是 `null`
 * （驱动没回 rowCount 时），归一成 `0` 免得调用方写 `?? 0` 到每个分支。
 */
export function affectedOf(result: { readonly affected?: number | null }): number {
  return typeof result.affected === "number" ? result.affected : 0
}

/**
 * 在**同一会话**里连做多次写；`fn` 抛错整批回滚。
 *
 * 与 `connection.transaction()` 的区别：那个从 `DbConnection` 起事务（要一个
 * `DbSession`），这个从已经拿到的 `EntityManager` 起 —— 调用方在事务里时传
 * `session.manager()`，在事务外时传 `db.manager()`，两种场景同一份业务代码。
 *
 * 注意 `EntityManager.transaction()` 在已有的 `queryRunner` 上是**嵌套复用**
 * （TypeORM 用 savepoint），不是另开连接 —— 所以「事务里再调一次」是安全的。
 */
export async function inTransaction<T>(
  manager: EntityManager,
  fn: (manager: EntityManager) => Promise<T>,
): Promise<T> {
  return manager.transaction(fn)
}

/** 取仓库；`EntityTarget` 可以是类、`EntitySchema` 或元数据名。 */
export function repoOf<Entity extends ObjectLiteral>(
  manager: EntityManager,
  target: EntityTarget<Entity>,
): Repository<Entity> {
  return manager.getRepository(target)
}

/**
 * 唯一键冲突的可读判定。
 *
 * 为什么不直接用 `platform-db/shared` 的 `classifyDbWriteFailure()`：那个函数
 * 只回答「是冲突还是被拒」，而调用方常常要**区分是哪个键**冲突（`code` 还是 `name`）。
 * 这里给出被撞的列名（能从错误文案里抽出来时），`null` 表示「冲突了但看不出是哪个键」。
 *
 * 两种方言的文案形状（实测）：
 * - PostgreSQL：`duplicate key value violates unique constraint "uk_system_role_code"`
 *   —— 约束名里带列名，`DETAIL` 里有 `Key (code)=(x) already exists.`；
 * - sql.js：`UNIQUE constraint failed: system_role.code` —— 直接给「表.列」。
 */
export function conflictedColumns(error: unknown): readonly string[] {
  const message = (error as { message?: unknown } | null)?.message
  if (typeof message !== "string") {
    return []
  }
  const sqlite = /UNIQUE constraint failed:\s*(.+)$/m.exec(message)
  if (sqlite !== null) {
    return (sqlite[1] ?? "")
      .split(",")
      .map((part) => part.trim().split(".").pop() ?? "")
      .filter((part) => part.length > 0)
  }
  const postgres = /Key \(([^)]+)\)=\(/.exec(message)
  if (postgres !== null) {
    return (postgres[1] ?? "")
      .split(",")
      .map((part) => part.trim())
      .filter((part) => part.length > 0)
  }
  return []
}
