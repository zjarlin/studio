/**
 * **数据库**的当前时刻。
 *
 * ## 为什么这不是「顺手取个时间」
 *
 * 本仓的判据里有一整族是「与库里那一列比大小」：令牌没过期、会话没超时、
 * 任务没逾期。它们全都是 `列 vs 现在`，而**那个「现在」必须与列同源**。
 *
 * 三种取法给出三个不同的答案，而且只有一种是对的：
 *
 * | 取法 | `timestamp without time zone` 列上的含义 | 症状 |
 * | --- | --- | --- |
 * | `new Date()` 再拼文本 | 本进程所在时区的墙上时间 | 换台机器错 8 小时（无报错） |
 * | `new Date().toISOString()` | UTC 墙上时间 | 只在「列是用本地时间写的」时对，而那是另一种部署 |
 * | **`cast(now() as text)`** | 数据库会话时区的墙上时间 | 与写这一列的会话同源 |
 *
 * 判据不是「哪个更标准」，而是**这一列当年是谁写的**。`system_oauth2_access_token.
 * expires_time` 是 `timestamp without time zone`，写入方是本进程的
 * `tgm-ext` 连接 —— 而 `tgm-ext` 已经把 Postgres 的会话时区钉成 `UTC`
 * （`driver/postgres.ts` 的 `SESSION_TIME_ZONE_OPTION`）。所以取**会话**的
 * `now()` 才是同一口径：列与本函数用的是同一个时区设定。
 *
 * ## 为什么 `sqlite` 上是 `datetime('now')` 而不是 `CURRENT_TIMESTAMP`
 *
 * 两者在 SQLite 上等价（都是 UTC、都没有小数秒），但 `datetime('now')` 明确写出
 * 了「这是 UTC」这件事 —— `CURRENT_TIMESTAMP` 的时区在文档里是「惯例上 UTC」，
 * 而这一列在 PostgreSQL 那边是「会话时区」。两个方言必须给出**同一种含义**，
 * 否则「同一份代码在两种部署上判据不同」。
 *
 * ## 形状：`YYYY-MM-DD HH:MM:SS`（无偏移、无小数秒）
 *
 * 与列上的 `timestamp` 文本同形，可以直接当比较值交给 `TableFilter` 的
 * `gte` / `lte`。**不带小数秒**是有意的：`expires_time` 可能带微秒，
 * 而「现在」截到秒之后，`expires_time > now` 这条判据在边界那一秒内的行为
 * 与 JVM 一致（JVM 那边 `LocalDateTime.now()` 也截到秒）。
 */

import type { DbConnection, Dialect } from './contract.ts'

/**
 * 取数据库会话的当前时刻，`YYYY-MM-DD HH:MM:SS` 形状的文本。
 *
 * ## 为什么返回**文本**而不是 `Date`
 *
 * 调用方拿它去比的那一列是 `timestamp without time zone`，而它在 SQL 里、
 * 在响应里都是**文本**。中间转一次 `Date` 会把「哪个时区的墙上时间」这个信息
 * 丢掉，再转回来就要靠猜 —— 而猜错的表现是「差 8 小时」，没有报错。
 *
 * ## 两个方言的语句
 *
 * | 方言 | 语句 |
 * | --- | --- |
 * | `postgres` | `select to_char(now(), 'YYYY-MM-DD HH24:MI:SS') as now_text` |
 * | `sqlite` | `select strftime('%Y-%m-%d %H:%M:%S', 'now') as now_text` |
 *
 * PostgreSQL 上**不用** `cast(now() as text)`：那个会带上小数秒
 * （`2026-12-03 01:50:10.8677`），而本函数承诺「截到秒」。两者都能比大小，
 * 但「同一个函数在不同时刻返回不同长度的文本」会让对拍脚本的逐字节比较抖动。
 *
 * SQLite 上不用 `datetime('now')` 而用 `strftime(…)`：两者的输出确实相同，
 * 但 `strftime` 把格式串写在调用点上，读的人不必去查 `datetime()` 的默认格式。
 */
function nowSqlOf(dialect: Dialect): string {
  switch (dialect) {
    case 'postgres':
      return "select to_char(now(), 'YYYY-MM-DD HH24:MI:SS') as now_text"
    case 'sqlite':
      return "select strftime('%Y-%m-%d %H:%M:%S', 'now') as now_text"
    default:
      throw new Error(`tgm-ext: 方言 ${JSON.stringify(dialect)} 没有数据库时钟实现`)
  }
}

export async function databaseNowOf(
  connection: Pick<DbConnection, 'dialect' | 'query'>,
): Promise<string> {
  // 未交付的方言显式拒绝：`Dialect` 是上游 `Dialect`（含 mysql / oracle），
  // 「不是 sqlite 就当 postgres」会把 PG 的函数名发到 MySQL 上。
  const sql = nowSqlOf(connection.dialect)
  const result = await connection.query<{ now_text: unknown }>(sql)
  const value = result.rows[0]?.now_text
  if (value === undefined || value === null) {
    /**
     * 静默回 `''` 会让比较变成「列 > 空串」—— 在 PostgreSQL 上那是
     * `timestamp > text` 的类型错（500），在 SQLite 上是「所有行都命中」。
     * 两种都不该由一次时钟查询的失败引起，所以这里抛。
     */
    throw new Error(
      'tgm-ext: 取不到数据库的当前时刻（查询返回空结果）。'
      + '这条查询只依赖方言内建的时钟函数，回空说明连接到了别的库或语句被改过。',
    )
  }
  return String(value)
}
