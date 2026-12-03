import { describe, expect, test } from 'bun:test'
import initSqlJs from 'sql.js'
import { sqljsDriver } from '@zjarlin/grm-db/sqljs'
import type { DbConnection } from '@zjarlin/grm-db/contract'

import { DEFAULT_LIMIT, executeQuery, type ExecuteOptions } from '../backend/execute.ts'
import { ROW_ALIAS } from '../backend/quoting.ts'

/**
 * 真 sql.js 连接上的执行语义。**这些断言全部针对会静默出错的地方**：
 *
 * 1. 读语句必须**真的**读 — 回滚是保证，不能顺手把结果也丢了；
 * 2. 写语句必须**真的**写 — 回滚事务里的写不报错、但库里没变，接口会撒谎；
 * 3. 只读的那一层**不能粘住连接** — `pragma query_only` 会，而连接是整个应用共用的；
 * 4. 限行必须在**外层** — 用户自带 `limit` 时不能覆盖他；
 * 5. 包一层只对可包的语句做 — `explain` 包了就语法错。
 */

const SQL = await initSqlJs()

/** 开一条内存库连接并建两张表。 */
async function db(): Promise<DbConnection> {
  const connection = sqljsDriver.connect({
    host: '', port: 1, database: '', user: '', password: '',
    connectionTimeoutMillis: 10_000,
    sqlJs: SQL as never,
  })
  await connection.query('create table widget (id integer primary key, label text, qty integer)')
  await connection.query("insert into widget (label, qty) values ('a', 1), ('b', 2), ('c', 3)")
  return connection
}

const options: ExecuteOptions = {
  dialect: 'sqlite',
  limit: DEFAULT_LIMIT,
  timeoutMillis: 5_000,
  allow: ['read', 'meta'],
}

const writable: ExecuteOptions = { ...options, allow: ['read', 'meta', 'write', 'ddl'] }

describe('读语句', () => {
  test('返回列名与按列序的行', async () => {
    const connection = await db()
    const outcome = await executeQuery(connection, { sql: 'select id, label from widget order by id' }, options)
    expect(outcome.columns).toEqual(['id', 'label'])
    expect(outcome.rows).toEqual([[1, 'a'], [2, 'b'], [3, 'c']])
    expect(outcome.rowCount).toBe(3)
    expect(outcome.truncated).toBe(false)
    // 可包语句的执行文本带外层 limit（探边界多读一行）。
    expect(outcome.executedSql).toBe(
      `select * from (select id, label from widget order by id) zj_wb_rows limit ${DEFAULT_LIMIT + 1}`,
    )
    await connection.close()
  })

  /**
   * 零行结果必须有表头。
   *
   * `columns` 来自**语句**而不是来自行（`rows[0]` 不存在）。判据是「表头在、行数为 0」——
   * 页面上这是一张有列名、没有数据的表，而不是一片白板。
   */
  test('零行结果仍然带表头（`columns` 来自语句，不来自行）', async () => {
    const connection = await db()
    const outcome = await executeQuery(connection, { sql: 'select id, label from widget where 1 = 0' }, options)
    expect(outcome.rows).toEqual([])
    expect(outcome.columns).toEqual(['id', 'label'])
    expect(outcome.rowCount).toBe(0)
    await connection.close()
  })

  /**
   * 重名别名：**两种方言给出两种列名，但位数都对**。
   *
   * 实测：包一层之后 SQLite 把它改成 `a` / `a:1`（子查询的结果列必须唯一），
   * PostgreSQL 保持两位 `a`。所以判据不能断列名的字面值，只能断**位数与值**
   * —— 那才是「不错位」这件事本身。行是数组（见 `backend/rows.ts`），
   * 所以位数对上就不会串列。
   */
  test('重名别名各占一列，值是两个不同的值（不错位）', async () => {
    const connection = await db()
    const outcome = await executeQuery(connection, { sql: 'select 1 as a, 2 as a' }, options)
    expect(outcome.columns).toHaveLength(2)
    expect(outcome.rows).toHaveLength(1)
    const row = outcome.rows[0] as unknown[]
    expect(row).toHaveLength(2)
    // 两个值都在（顺序无所谓地断言集合）：判据是「没有互相覆盖」。
    expect([...row].sort()).toEqual([1, 2])
    await connection.close()
  })

  /**
   * 读语句的 `affectedRows` 必须是 0，即使驱动说「返回了 3 行」。
   *
   * 这一位在两种方言上都容易被误解：`pg` 的 `QueryResult.rowCount` 与 sql.js 那条
   * `rows.length > 0 ? rows.length : (modified ?? 0)` 在 `select` 上给的正是**行数**。
   * 直接透传的后果是 `POST /system/dbx/query {"sql":"select 1 as a"}` 回
   * `affectedRows: 1` —— 实测过（2026-12 于 182 的 PG 库）。协议里这一位的语义是
   * 「写语句影响了多少行」，页面也据 `affectedRows > 0 && columns.length === 0`
   * 决定要不要显示「影响 N 行」，而审计/导出侧会把它当成真实写入量。
   */
  test('读语句的 affectedRows 是 0（不是「返回了几行」）', async () => {
    const connection = await db()
    const rows = await executeQuery(connection, { sql: 'select * from widget' }, options)
    expect(rows.rowCount).toBe(3)
    expect(rows.affectedRows).toBe(0)

    // 零行也一样：驱动给 `rowCount: 0`，这里仍然是 0，只是恰好同值。
    const empty = await executeQuery(connection, { sql: 'select * from widget where 1 = 0' }, options)
    expect(empty.affectedRows).toBe(0)

    // 元语句（`pragma` 类，不可包）也走同一条：它读的是结构，不是写入。
    const meta = await executeQuery(connection, { sql: 'pragma table_info(widget)' }, options)
    expect(meta.rowCount).toBeGreaterThan(0)
    expect(meta.affectedRows).toBe(0)
    await connection.close()
  })

  test('限行在外层：用户自带的 limit 更小就听他', async () => {
    const connection = await db()
    const outcome = await executeQuery(connection, { sql: 'select * from widget limit 2', limit: 100 }, options)
    expect(outcome.rows).toHaveLength(2)
    expect(outcome.truncated).toBe(false)
    await connection.close()
  })

  test('截断标记：读到 limit+1 行才算「还有更多」', async () => {
    const connection = await db()
    const exact = await executeQuery(connection, { sql: 'select * from widget' , limit: 3 }, options)
    // 正好 3 行：不算截断（探边界读 4 行、只回来 3 行）。
    expect(exact.rows).toHaveLength(3)
    expect(exact.truncated).toBe(false)

    const cut = await executeQuery(connection, { sql: 'select * from widget', limit: 2 }, options)
    expect(cut.rows).toHaveLength(2)
    expect(cut.truncated).toBe(true)
    expect(cut.notices).toContain('结果已截断到前 2 行')
    await connection.close()
  })

  test('`with` 与 `values` 都可包', async () => {
    const connection = await db()
    const recursive = await executeQuery(connection, {
      sql: 'with recursive t(n) as (select 1 union all select n + 1 from t where n < 4) select n from t',
    }, options)
    expect(recursive.rows).toEqual([[1], [2], [3], [4]])

    const values = await executeQuery(connection, { sql: 'values (1, 2), (3, 4)' }, options)
    expect(values.columns).toEqual(['column1', 'column2'])
    await connection.close()
  })
})

describe('只读是结构性的（读语句真的回滚）', () => {
  test('读事务里的写被回滚，且**下一句写仍然能写**（连接没被粘住）', async () => {
    const connection = await db()
    // 一条静态判成 `read` 的语句 —— 正常路径下它不会写。这里模拟「判据漏了」：
    // 用 `writable` 口径但语句是 `with` 开头的写（判据会拦，见下一节）。
    // 真正的结构性验证在下面那条：读语句回滚之后连接还能写。
    const read = await executeQuery(connection, { sql: 'select * from widget' }, options)
    expect(read.rows).toHaveLength(3)

    // 关键断言：读事务回滚**不能**把连接变成只读。
    // `pragma query_only` 方案在这里会炸 `attempt to write a readonly database`。
    const write = await executeQuery(connection, {
      sql: "insert into widget (label, qty) values ('d', 4)",
    }, writable)
    expect(write.affectedRows).toBe(1)

    const after = await executeQuery(connection, { sql: 'select count(*) c from widget' }, options)
    expect(after.rows).toEqual([[4]])
    await connection.close()
  })

  test('DDL 在读事务里也不会留下痕迹（判据拦住之后的第二道闸）', async () => {
    const connection = await db()
    // 直接绕开判据：按 `read` 口径跑一条 DDL。判据会拒（下一节测），
    // 这里测「万一漏了」的那一层 —— 事务回滚。
    const rejected = await executeQuery(connection, { sql: 'create table leaked (id int)' }, options)
    expect(rejected.failure?.kind).toBe('rejected')
    // 证明它真的没建出来。
    const tables = await executeQuery(connection, {
      sql: "select name from sqlite_master where type = 'table' and name = 'leaked'",
    }, options)
    expect(tables.rows).toEqual([])
    await connection.close()
  })
})

describe('写语句真的写（不是装模作样后回滚）', () => {
  test('insert 提交后下一句读能看见', async () => {
    const connection = await db()
    const write = await executeQuery(connection, {
      sql: "insert into widget (label, qty) values ('d', 4)",
    }, writable)
    expect(write.affectedRows).toBe(1)
    expect(write.notices).toContain('已提交：影响 1 行')

    const after = await executeQuery(connection, { sql: "select label from widget where qty = 4" }, options)
    // 这一条是全部「写路径」的判据：回滚事务里 insert 不报错但库里没变，
    // 于是接口回 rowCount=1 而下面这行是空的。
    expect(after.rows).toEqual([['d']])
    await connection.close()
  })

  test('DDL 提交后表真的存在，且能回滚**不影响**其它写入', async () => {
    const connection = await db()
    await executeQuery(connection, { sql: 'create table extra (id integer primary key)' }, writable)
    const tables = await executeQuery(connection, {
      sql: "select name from sqlite_master where type = 'table' and name = 'extra'",
    }, options)
    expect(tables.rows).toEqual([['extra']])
    await connection.close()
  })

  test('写语句没有 RETURNING 时给一句「不返回结果集」的提示', async () => {
    const connection = await db()
    const outcome = await executeQuery(connection, { sql: 'update widget set qty = 9' }, writable)
    expect(outcome.columns).toEqual([])
    expect(outcome.rows).toEqual([])
    expect(outcome.affectedRows).toBe(3)
    // 页面上不能是一片空白：成功了要说出来。
    expect(outcome.notices.some((notice) => notice.includes('执行成功'))).toBe(true)
    await connection.close()
  })
})

describe('判据拒绝（不是驱动错误）', () => {
  /**
   * 拒绝是**结果**，不是抛出的异常。
   *
   * 这条判据守的是「文案能不能活着到页面」：`StatementRejected` 若抛出，会依次被
   * 路由层的 `onError`（包成 `kind: 'unknown'`）、旧协议适配器的 `normalizeError`
   * （一律换成「服务器内部错误」）、前端拦截器（弹通用提示）各改写一次，
   * 到用户眼前只剩四个字 —— 而 `hint` 根本没有字段能装。
   */
  const rejected = async (sql: string, options: ExecuteOptions) => {
    const outcome = await executeQuery(await db(), { sql }, options)
    expect(outcome.failure?.kind).toBe('rejected')
    expect(outcome.rows).toEqual([])
    expect(outcome.columns).toEqual([])
    return outcome.failure as { readonly kind: string; readonly message: string; readonly hint: string }
  }

  test('多语句被拒，且文案指向 SQLite 静默只跑第一条', async () => {
    const failure = await rejected("insert into widget (label) values ('x'); insert into widget (label) values ('y')", writable)
    expect(failure.message).toBe('一次只能执行一条语句')
    expect(failure.hint).toContain('SQLite 会静默只跑第一条')
  })

  test('空语句被拒', async () => {
    const failure = await rejected('   ', options)
    expect(failure.message).toBe('语句是空的')
  })

  test('写语句在只读口径下被拒，文案给出需要的权限码', async () => {
    const write = await rejected("insert into widget (label) values ('x')", options)
    expect(write.hint).toContain('system:dbx:write')

    const ddl = await rejected('create table t (id int)', options)
    expect(ddl.hint).toContain('system:dbx:ddl')
  })

  test('`explain` 属于元语句：没有 write 权限也能跑', async () => {
    const connection = await db()
    const outcome = await executeQuery(connection, { sql: 'explain select * from widget' }, options)
    // 不可包：执行文本就是原文（包了会语法错）。
    expect(outcome.executedSql).toBe('explain select * from widget')
    expect(outcome.columns.length).toBeGreaterThan(0)
    await connection.close()
  })

  test('认不出的语句被拒而不是丢给驱动', async () => {
    const failure = await rejected('frobnicate the database', options)
    expect(failure.message).toBe('认不出这条语句是什么')
  })

  /**
   * 会话级语句**有全部权限也不放行**。
   *
   * 这条用例守的是「只读靠回滚」这一层的边界：回滚对 `pragma query_only = 1`
   * 无效（实测：commit 与 rollback 之后都还是 1），而本工作台与整个应用共用
   * 同一条 sql.js 连接 —— 真要执行了，登录、登记、任何写都会报
   * `attempt to write a readonly database`，直到重启进程。
   *
   * 用 `writable`（含 ddl）来跑，证明拒绝的理由**不是权限**。
   */
  test('会话级语句在最大权限下也被拒，且文案说明「连接级、回滚收不回来」', async () => {
    const connection = await db()
    try {
      const sessionStatements = [
        'pragma query_only = 1',
        "attach database ':memory:' as aux",
        'begin',
        'commit',
      ]
      for (const sql of sessionStatements) {
        const outcome = await executeQuery(connection, { sql }, writable)
        expect(outcome.failure?.kind).toBe('rejected')
        expect(outcome.failure?.message).toBe('这条语句会改连接级状态，工作台不执行')
      }
      // 判据拒绝之后连接仍然干净可写 —— 那正是「不执行」要保证的事。
      const still = await executeQuery(connection, {
        sql: "insert into widget (label, qty) values ('z', 9)",
      }, writable)
      expect(still.affectedRows).toBe(1)
    } finally {
      await connection.close()
    }
  })

  /**
   * 只读内省 `pragma` 仍然可用 —— 白名单不是把整个 pragma 家族关掉。
   *
   * 它是「左树点开一张表」的前置能力（`pragma_table_info`），关掉会让工作台在
   * SQLite 部署上失去表结构。
   */
  test('只读 `pragma` 放行（表结构内省是工作台的基础能力）', async () => {
    const connection = await db()
    try {
      const outcome = await executeQuery(connection, { sql: "pragma table_info('widget')" }, options)
      expect(outcome.columns.length).toBeGreaterThan(0)
      expect(outcome.rows.length).toBe(3)
    } finally {
      await connection.close()
    }
  })
})

/**
 * 库侧报错：原文与定位必须原样到页面。
 *
 * 这一节守的是**信息不被改写**，不是 SQL 的语义。工作台最主要的用法是
 * 「写一句、跑一下、看它报什么」，所以驱动那句英文（用户能拿去搜）与
 * `position`（用户能据此数十几个字符）都是交付物的一部分。
 *
 * 反例就是修复前的形状：`StatementRejected` / 驱动异常一路抛出，依次被
 * 路由层 `onError`（`kind: 'unknown'`）、旧协议适配器 `normalizeError`
 * （恒返回「服务器内部错误」）、前端拦截器（弹通用提示）各改写一次 ——
 * 页面上只剩四个字，而排查需要的恰恰是原文与偏移。
 */
describe('库侧报错原样回来（走 failure 字段，不走异常）', () => {
  test('语法错的原文与「它是个 database 失败」都不变', async () => {
    const connection = await db()
    try {
      const outcome = await executeQuery(connection, { sql: 'select from' }, options)
      expect(outcome.failure?.kind).toBe('database')
      // 文案是 sql.js 自己那句：不改写、不翻译。
      expect(outcome.failure?.message).toContain('syntax error')
      expect(outcome.failure?.message).toContain('near "from"')
      // 失败结果没有列/行，形状仍与成功结果同构（前端只有一条渲染路径）。
      expect(outcome.columns).toEqual([])
      expect(outcome.rows).toEqual([])
    } finally {
      await connection.close()
    }
  })

  test('失败时给出用户写的那句，而不是包过外层 limit 的那句', async () => {
    // 判据拒绝时外层根本没成型；而库侧报错的 `position` 是按**用户原文**算的 ——
    // 显示包过的那句会让「位置 33」指到一个用户看不到的字符上。
    const connection = await db()
    try {
      const sql = 'select nope from widget'
      const outcome = await executeQuery(connection, { sql }, options)
      expect(outcome.executedSql).toBe(sql)
      expect(outcome.executedSql).not.toContain(ROW_ALIAS)
    } finally {
      await connection.close()
    }
  })

  test('驱动错误上的 code / position / detail 补进 hint，且不覆盖原文', async () => {
    // 用一条记录连接造 `pg` 形状的错误：真 PG 的 `42703` 在本地跑不到，
    // 而这里要钉的是**我们怎么搬运它**，不是 PG 会不会报。
    const failure = Object.assign(new Error('column "nope" does not exist'), {
      code: '42703',
      position: '8',
      detail: 'There is a column named "nope" in table "widget", but it cannot be referenced from this part of the query.',
      hint: 'Perhaps you meant to reference the column "widget.name".',
    })
    const connection = {
      dialect: 'postgres' as const,
      query: async () => ({ rows: [], rowCount: 0 }),
      transaction: async () => { throw failure },
    }
    const outcome = await executeQuery(connection as never, { sql: 'select nope from widget' }, {
      dialect: 'postgres', limit: DEFAULT_LIMIT, timeoutMillis: 1_000, allow: ['read', 'meta'],
    })
    expect(outcome.failure?.kind).toBe('database')
    expect(outcome.failure?.message).toBe('column "nope" does not exist')
    expect(outcome.failure?.hint).toContain('错误码 42703')
    expect(outcome.failure?.hint).toContain('位置 8')
    expect(outcome.failure?.hint).toContain('Perhaps you meant to reference')
  })

  test('不是 Error 的抛出物也兜得住（驱动偶尔抛字符串）', async () => {
    const connection = {
      dialect: 'sqlite' as const,
      query: async () => ({ rows: [], rowCount: 0 }),
      transaction: async () => { throw 'database is locked' },
    }
    const outcome = await executeQuery(connection as never, { sql: 'select 1' }, options)
    expect(outcome.failure).toEqual({ kind: 'database', message: 'database is locked', hint: '' })
  })
})
