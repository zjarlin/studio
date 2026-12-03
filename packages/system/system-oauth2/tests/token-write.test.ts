/**
 * `/system/oauth2-token` 的**写侧**（删除）判据：两条端点、五条语义。
 *
 * `remove` / `removeList` 的返回值**恒 `true`**，所以这份用例的重点不是返回值
 * （它永远是 `true`，断言它等于 `true` 只证明「函数没抛」），而是**库里少了哪几行**。
 * 每一条断言都先读回 `access_token` 集合，再比 —— 对着返回值比是测不到东西的。
 *
 * 期望值全部来自 `:48099` 的实测（表格写在 `backend/service/token-read.ts` 的
 * `remove` / `removeList` 注释里）。这里只把它们的**结果**钉成用例。
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { TokenReadService } from '../backend/service/token-read.ts'
import { accessTokensOf, insertToken, openTokenSqlite, type TokenDatabase } from './support/database.ts'

let fixture: TokenDatabase
let read: TokenReadService

beforeEach(async () => {
  fixture = await openTokenSqlite()
  read = TokenReadService.of(fixture.db)
})

afterEach(async () => {
  await fixture.dispose()
})

describe('remove：恒回 true，判据是主键 + 租户', () => {
  /**
   * 本租户命中 → 真的删掉 1 行。
   *
   * 这条是下面四条「什么都没删」的对照组：没有它，那四条在「删除功能整体失效」
   * 时也会全绿。
   */
  test('本租户命中 → 删掉那一行', async () => {
    await insertToken(fixture.db, { id: 1, accessToken: 'mine', tenantId: 2002, expiresInMinutes: 60 })
    await insertToken(fixture.db, { id: 2, accessToken: 'kept', tenantId: 2002, expiresInMinutes: 60 })

    const result = await read.remove('mine', 2002)
    expect(result).toBe(true)
    expect(await accessTokensOf(fixture.db)).toEqual(['kept'])
  })

  /**
   * 不存在的 token → 回 `true`，**不抛 404**。
   *
   * 实测（JVM）：`DELETE /system/oauth2-token/delete?accessToken=nope` 回
   * `{"code":0,"data":true}`。这与通用 CRUD 的 `delete` 相反（那边 0 行 → 404），
   * 是本控制器六条判据里的一条。
   *
   * 「不抛」是这条断言的全部内容：把 `remove` 写成「先查后删、查不到 404」也能
   * 通过「删掉正确行」那几条，只在这条上红。
   */
  test('不存在的 token → 回 true，不抛 404', async () => {
    await insertToken(fixture.db, { id: 1, accessToken: 'exists', tenantId: 2002, expiresInMinutes: 60 })

    const result = await read.remove('nope', 2002)
    expect(result).toBe(true)
    expect(await accessTokensOf(fixture.db)).toEqual(['exists'])
  })

  /**
   * 别的租户的 token → 回 `true`，一行没删。
   *
   * 「恒回 true」与「租户参与判据」必须**同时**成立：只验前者会让「按 id 删了
   * 别的租户的行」也通过。
   */
  test('别的租户的 token → 回 true，一行没删', async () => {
    await insertToken(fixture.db, { id: 1, accessToken: 'other', tenantId: 1000, expiresInMinutes: 60 })

    const result = await read.remove('other', 2002)
    expect(result).toBe(true)
    expect(await accessTokensOf(fixture.db)).toEqual(['other'])
  })

  /**
   * `tenant_id IS NULL` 的 token → 回 `true`，一行没删。
   *
   * 这一条把「租户判据」与「无租户也算自己的」区分开：后者会把一张跨租户的
   * 失效令牌删掉。`tenant_id = 2002` 对 `NULL` 恒不成立（SQL 三值逻辑），
   * 所以一行不命中 —— 判据本身由 SQL 保证，这里钉住的是「没有被改写成
   * `tenant_id = 2002 or tenant_id is null`」。
   */
  test('tenant_id 为 NULL 的 token → 回 true，一行没删', async () => {
    await insertToken(fixture.db, { id: 1, accessToken: 'nulltenant', tenantId: null, expiresInMinutes: 60 })

    const result = await read.remove('nulltenant', 2002)
    expect(result).toBe(true)
    expect(await accessTokensOf(fixture.db)).toEqual(['nulltenant'])
  })

  /**
   * 过期的 token **能**删掉。
   *
   * 实测（JVM）：`expires_time` 已过 2 小时的令牌，`delete` 删得掉。
   *
   * 也就是说「`page` 里看不到」与「删不掉」无关 —— 强退这个动作要能收拾已经
   * 过期的会话，而它恰恰是 `page` 唯一看不到的那一类。把 `page` 的两条条件
   * 顺手复制到 `remove` 上，这条就会红。
   */
  test('过期的 token 能删掉（过期不影响删除判据）', async () => {
    await insertToken(fixture.db, { id: 1, accessToken: 'expired', tenantId: 2002, expiresInMinutes: -120 })

    // 先证明它在 `page` 里确实看不见 —— 否则这条用例可能在验一个不相干的事。
    const page = await read.page(1, 10, 2002)
    expect(page.list.map((row) => row.accessToken)).not.toContain('expired')

    const result = await read.remove('expired', 2002)
    expect(result).toBe(true)
    expect(await accessTokensOf(fixture.db)).toEqual([])
  })

  /**
   * `tenantId === null`（没有租户上下文）→ **不叠**租户条件，任意租户的行都能删。
   *
   * 实测（JVM，不带 `tenant-id` 头）：能删掉任意租户的令牌。这里不复制「默认租户」
   * 那段（那由适配器给），只表达「没有租户上下文 = 不叠这一条」。
   *
   * 这一条同时是 `match` 构造的守卫：把 `{ tenantId: null }` 塞进 `match` 会渲染成
   * `tenant_id = NULL`，SQL 三值逻辑让那一支恒假 —— 症状是「不带头反而删不掉」。
   */
  test('tenantId 为 null → 不叠租户条件，任意租户都能删', async () => {
    await insertToken(fixture.db, { id: 1, accessToken: 'any', tenantId: 1000, expiresInMinutes: 60 })

    const result = await read.remove('any', null)
    expect(result).toBe(true)
    expect(await accessTokensOf(fixture.db)).toEqual([])
  })
})

describe('removeList：按原文批删，逗号不切分，整批一条语句', () => {
  /**
   * 重复 query 参数（`?a&b`）→ 两个令牌都删掉。
   *
   * 实测（JVM）：`?accessTokens=a&accessTokens=b` 回 `true` 且两行都没了。
   */
  test('一批命中 → 全删掉', async () => {
    await insertToken(fixture.db, { id: 1, accessToken: 'a', tenantId: 2002, expiresInMinutes: 60 })
    await insertToken(fixture.db, { id: 2, accessToken: 'b', tenantId: 2002, expiresInMinutes: 60 })
    await insertToken(fixture.db, { id: 3, accessToken: 'c', tenantId: 2002, expiresInMinutes: 60 })

    const result = await read.removeList(['a', 'b'], 2002)
    expect(result).toBe(true)
    expect(await accessTokensOf(fixture.db)).toEqual(['c'])
  })

  /**
   * 逗号**不**切分：`'a,b'` 被当成一个令牌，一行都删不掉。
   *
   * 实测（JVM）：`?accessTokens=a,b` 回 `200 true`，但库里 `a` 与 `b` 都还在。
   *
   * 这条用例的作用是钉住「不在服务层再切一次」：Controller 交下来的就是原文列表，
   * 服务层若「顺手」按逗号切一道，这条会静默变绿（删多了，而返回值仍是 `true`）——
   * 所以断言必须比**库**，不是比返回值。
   */
  test('逗号不切分：`a,b` 当一个令牌，一行都不删', async () => {
    await insertToken(fixture.db, { id: 1, accessToken: 'a', tenantId: 2002, expiresInMinutes: 60 })
    await insertToken(fixture.db, { id: 2, accessToken: 'b', tenantId: 2002, expiresInMinutes: 60 })

    const result = await read.removeList(['a,b'], 2002)
    expect(result).toBe(true)
    expect(await accessTokensOf(fixture.db)).toEqual(['a', 'b'])
  })

  /**
   * 空数组 → 回 `true`，**不发语句**。
   *
   * 这一条守的是 `whereIn` 的空集合语义：`in ()` 是语法错，而 `whereIn` 已经把
   * 空数组处理成「什么都不删，不发语句」。这里再钉一次是因为调用链上有两层
   * （服务层的提前 return 与端口的空集合短路），删掉任何一层都还能通过别的用例。
   */
  test('空数组 → 回 true，不动库', async () => {
    await insertToken(fixture.db, { id: 1, accessToken: 'keep', tenantId: 2002, expiresInMinutes: 60 })

    const result = await read.removeList([], 2002)
    expect(result).toBe(true)
    expect(await accessTokensOf(fixture.db)).toEqual(['keep'])
  })

  /**
   * 整批**只发一条** `delete … where access_token in (?, ?, …)` 语句。
   *
   * ## 为什么这条是「事务性」的正确验法
   *
   * 这条端点的原子性要求是「要么全删、要么一行不动」（否则前端收到 `true`、
   * 刷新后却看见剩下几个）。上一版实现用 `db.transaction()` 表达它，但那是
   * **错的**：`db.transaction()` 开头就调 `requireModels()`，而本包只用描述符、
   * 一个模型都没有 —— 于是每条删除都 500（见 `token-read.ts` 的 `remove` 注释）。
   *
   * 正确的保证来自 SQL 本身：**一条** `delete` 语句在 PG 与 SQLite 上都是原子的。
   * 所以这里要验的正是「只有一条语句」——语句数为 1 时原子性由数据库给；为 N 时
   * 就必须有事务，而事务在这个包里用不了。
   *
   * ## 怎么数语句
   *
   * 在**连接**上挂钩子（`deletes()` 每次都从 `connection()` 取 `query`），而不是
   * 给 `Db` 套一层假实现 —— 后者验的是壳，钩子验的是真的发出去的那条 SQL。
   */
  test('整批只发一条语句（原子性由 SQL 给，不需要事务）', async () => {
    await insertToken(fixture.db, { id: 1, accessToken: 'a', tenantId: 2002, expiresInMinutes: 60 })
    await insertToken(fixture.db, { id: 2, accessToken: 'b', tenantId: 2002, expiresInMinutes: 60 })
    await insertToken(fixture.db, { id: 3, accessToken: 'c', tenantId: 2002, expiresInMinutes: 60 })

    const connection = fixture.db.connection()
    const original = connection.query.bind(connection)
    const statements: string[] = []
    ;(connection as { query: unknown }).query = (text: string, params?: readonly unknown[]) => {
      statements.push(text)
      return original(text, params)
    }
    try {
      await read.removeList(['a', 'b'], 2002)
    } finally {
      ;(connection as { query: unknown }).query = original
    }

    expect(statements).toHaveLength(1)
    // 一条语句就是一条 `in (…)`；`b` 与 `a` 都在同一个 `in` 里。
    expect(statements[0]).toMatch(/delete from .*system_oauth2_access_token.* in \(/i)
    expect(await accessTokensOf(fixture.db)).toEqual(['c'])
  })

  /**
   * 一批里混了别的租户的令牌：本租户的删掉、别人的留着，返回值仍是 `true`。
   *
   * 实测（JVM）：`?accessTokens=<本租户>&accessTokens=<别的租户>` 回 `true`，
   * 只删掉本租户那一个。
   *
   * 这条与上一条合起来才是「事务 + 判据」的完整形状：事务管「要么全删要么全不动」，
   * 判据管「哪些算命中」—— 后者不因为前者而放宽。
   */
  test('一批里混了别的租户：只删本租户的', async () => {
    await insertToken(fixture.db, { id: 1, accessToken: 'mine', tenantId: 2002, expiresInMinutes: 60 })
    await insertToken(fixture.db, { id: 2, accessToken: 'other', tenantId: 1000, expiresInMinutes: 60 })

    const result = await read.removeList(['mine', 'other'], 2002)
    expect(result).toBe(true)
    expect(await accessTokensOf(fixture.db)).toEqual(['other'])
  })

  /**
   * `tenantId === null` → 不叠租户条件，一批里跨租户的都能删。
   *
   * 与 `remove` 的同名用例对称：`match` 省略的那一支（不是传 `{tenantId: null}`）。
   */
  test('tenantId 为 null → 批删不叠租户条件', async () => {
    await insertToken(fixture.db, { id: 1, accessToken: 't2002', tenantId: 2002, expiresInMinutes: 60 })
    await insertToken(fixture.db, { id: 2, accessToken: 't1000', tenantId: 1000, expiresInMinutes: 60 })

    const result = await read.removeList(['t2002', 't1000'], null)
    expect(result).toBe(true)
    expect(await accessTokensOf(fixture.db)).toEqual([])
  })
})
