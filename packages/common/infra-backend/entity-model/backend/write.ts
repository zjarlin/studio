/**
 * 写入侧的方言归一。
 *
 * 三条纪律，都与读侧对称：
 *
 * 1. **编号一律以十进制字符串写入**。已实测：按字符串绑定到 `bigint` 列在两种方言上
 *    都精确落库；而传 JS `number` 在 sql.js 上**先舍入再绑定**
 *    （`2080523674778288146` → `2080523674778288000`）。调用方从 protocol 拿到的
 *    本来就是字符串，只要不在中间 `Number()` 一下就不会踩到。{@link bindId}
 *    把这个约定收成一种写法。
 * 2. **`boolean` 传真布尔**，不要传 `0`/`1`：sql.js 侧会把布尔落成 `0`/`1`、
 *    PostgreSQL 侧是原生 `boolean`；反过来（传 0/1）在 PostgreSQL 上是
 *    `column is boolean but expression is integer`。
 * 3. **`timestamp` 传 `yyyy-MM-dd HH:mm:ss` 文本**。两种方言上都能被接受（sql.js 存
 *    TEXT、PostgreSQL 隐式转换），且不会经过 `Date` 的时区解释。
 *    不要传 `new Date()`：`pg` 会按 UTC 序列化它，`+08:00` 的机器上落库会差 8 小时。
 *
 * ## 这里为什么只剩 `bindId`
 *
 * 迁移前本文件还有 `changeSetOf` / `affectedOf` / `inTransaction` / `repoOf` /
 * `conflictedColumns` —— 五个都是 TypeORM 的 `Repository` / `EntityManager` 形状的
 * 包装（「空 SET 会生成语法错」「`affected` 可能是 null」「事务里要传
 * `session.manager()`」）。换成 ts-grm 之后这些语义由端口的形状本身承担：
 *
 * | 旧包装 | 现在 |
 * | --- | --- |
 * | `changeSetOf(patch)` | `db.updates()…update(…)` 按属性名收，缺的属性不动 |
 * | `affectedOf(result)` | `WriteResult.affected.$total`（恒为数字） |
 * | `inTransaction(manager, fn)` | `db.writes().inTransaction(session)` / `db.transaction()` |
 * | `repoOf(manager, target)` | `db.queries(模型名, 属性名)` / `db.queriesIn(session, …)` |
 * | `conflictedColumns(error)` | `classifyDatabaseError()`（`tgm-ext/backend/errors.ts`） |
 *
 * 五个都**没有调用方**（`grep` 回空），所以随 TypeORM 一起删掉 —— 留着只会让人以为
 * 还有两条写路径可选。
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
