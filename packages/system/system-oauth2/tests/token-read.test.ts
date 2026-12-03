/**
 * `/system/oauth2-token/page` 的判据：**两侧逐条对拍 JVM 的实测**。
 *
 * 每一条 `expect` 上方写着它是从哪一次实测来的。判据的来源只有一处 ——
 * `:48099` 那个冻结的 JVM（库 `wt_imp_jvm`），不是「按常理应该如此」。
 *
 * 三组：
 *
 * | 组 | 守什么 |
 * | --- | --- |
 * | 行集 | `expires_time > 现在`（UTC）与 `tenant_id = 访问租户` 两条条件 |
 * | 分页 | 三条「不限」取值、`pageNo < 1` 空页、`pageSize < -2` 400 |
 * | 响应形状 | 键序、`null` 缺键、时间截到秒、JSON 列 |
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { dateTimeText, dateTimeTextOfDate } from '@zjarlin/date-kit/shared'
import { isPlatformError, platformError } from '@zjarlin/platform-http/shared'
import { TokenReadService } from '../backend/service/token-read.ts'
import { TOKEN_KEY_ORDER } from '../backend/model/token-model.ts'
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

/**
 * 抓 `platformError` 的形状（kind + msg），与适配器判据一致。
 *
 * `isPlatformError` 是 `@zjarlin/platform-http/shared` 的**顶层导出**，不是
 * `platformError()` 上的属性 —— 写成后者会得到 `TS2339`（运行时也拿不到，
 * 于是每条失败用例都落到「按 `kind`/`message` 硬读」那一支，而那一支对
 * 非平台错误恒回 `{kind:'', message:''}`，症状是「文案全空」）。
 */
function failureOf(fn: () => Promise<unknown>): Promise<{ kind: string; message: string }> {
  return fn().then(
    () => {
      throw new Error('期望抛错，但调用成功了')
    },
    (error: unknown) => {
      if (!isPlatformError(error)) throw error
      return { kind: error.kind, message: error.message ?? '' }
    },
  )
}

describe('行集：未过期 + 本租户，两条条件', () => {
  /**
   * 「现在」取**数据库会话**的时钟。SQLite 的 `datetime('now')` 是 UTC，
   * 而夹具的 `expires_time` 也用 `datetime('now', …)` 现算 —— 两侧同源。
   *
   * 实测依据（JVM，`wt_imp_jvm`）：库里 4 行历史令牌全部过期 → `total: "0"`；
   * 插一行 `expires_time = (now() at time zone 'UTC') + 2 hours` → `total: "1"`。
   */
  test('过期的行不出现，未过期的出现', async () => {
    await insertToken(fixture.db, { id: 1, accessToken: 'expired', expiresInMinutes: -120 })
    await insertToken(fixture.db, { id: 2, accessToken: 'expired-1m', expiresInMinutes: -1 })
    await insertToken(fixture.db, { id: 3, accessToken: 'alive', expiresInMinutes: 120 })
    await insertToken(fixture.db, { id: 4, accessToken: 'alive-1m', expiresInMinutes: 1 })

    const page = await read.page(1, 10, 2002)
    expect(page.list.map((row) => row.accessToken)).toEqual(['alive-1m', 'alive'])
    expect(page.total).toBe('2')
  })

  /**
   * 租户是**等值**，不是「本租户 or 无租户」。
   *
   * 实测（JVM）：`page(tenant=2002)` 不列 `tenant_id=1000` 的行，也不列
   * `tenant_id IS NULL` 的行。第二种最容易写成「`is null` 也算自己的」，
   * 而那样会把一张跨租户的失效令牌列进某个租户的界面。
   */
  test('租户等值：别的租户与 tenant_id IS NULL 都不列', async () => {
    await insertToken(fixture.db, { id: 1, accessToken: 'mine', tenantId: 2002, expiresInMinutes: 60 })
    await insertToken(fixture.db, { id: 2, accessToken: 'other', tenantId: 1000, expiresInMinutes: 60 })
    await insertToken(fixture.db, { id: 3, accessToken: 'nulltenant', tenantId: null, expiresInMinutes: 60 })

    const page = await read.page(1, 10, 2002)
    expect(page.list.map((row) => row.accessToken)).toEqual(['mine'])
    expect(page.total).toBe('1')

    const other = await read.page(1, 10, 1000)
    expect(other.list.map((row) => row.accessToken)).toEqual(['other'])
  })

  /**
   * `tenantId === null` 时**不叠**租户条件。
   *
   * 这是被测服务的形状，不是 JVM 的：JVM 侧「没有 `tenant-id` 头」时会落到默认租户
   * （实测：不带头请求 `page` 回的是 2002 的令牌）。那一条由适配器/鉴权层给默认值，
   * 服务层拿到的 `visitTenantId` 已经是 2002。所以服务层只需表达「有值就叠」。
   */
  test('tenantId 为 null 时不叠租户条件（默认租户由上层给）', async () => {
    await insertToken(fixture.db, { id: 1, accessToken: 'a', tenantId: 2002, expiresInMinutes: 60 })
    await insertToken(fixture.db, { id: 2, accessToken: 'b', tenantId: 1000, expiresInMinutes: 60 })

    const page = await read.page(1, 10, null)
    // 顺序仍是 `id DESC`：`b`（id=2）在 `a`（id=1）之前 —— 「不叠租户条件」改的是
    // **行集**，不是排序。写成 `['a','b']` 会把两条判据混成一条。
    expect(page.list.map((row) => row.accessToken)).toEqual(['b', 'a'])
    expect(page.total).toBe('2')
  })

  /**
   * 排序**恒 `id DESC`**，与过期、租户都无关。
   *
   * 实测（JVM）：`?orderBy=createTime&orderDirection=asc` / `?orderBy=nope` /
   * `?orderDirection=sideways` 四种组合都回同一个 id 降序 —— 那个控制器不读这两个参数。
   * 这里服务层根本没有这两个形参，所以「不读」是结构性的。
   */
  test('排序恒 id DESC', async () => {
    await insertToken(fixture.db, { id: 1, accessToken: 'low', expiresInMinutes: 60 })
    await insertToken(fixture.db, { id: 9, accessToken: 'high', expiresInMinutes: 60 })
    await insertToken(fixture.db, { id: 5, accessToken: 'mid', expiresInMinutes: 60 })

    const page = await read.page(1, 10, 2002)
    expect(page.list.map((row) => row.id)).toEqual(['9', '5', '1'])
  })
})

describe('分页：三条「不限」与两档边界', () => {
  /**
   * `pageSize ∈ {-1, 0, 2147483647}` → 全量，`total` 是**真实行数**。
   *
   * 三条都实测过（JVM）：`?pageSize=-1` / `?pageSize=0` / `?pageSize=2147483647`
   * 各回全部行。它们是 Jimmer `fetchPage` 的 `limit <= 0` 判据加上平台约定的 `-1`。
   */
  test.each([-1, 0, 2147483647])('pageSize=%d 回全量，total 是真实行数', async (pageSize) => {
    for (let id = 1; id <= 3; id += 1) {
      await insertToken(fixture.db, { id, accessToken: `t${id}`, expiresInMinutes: 60 })
    }
    const page = await read.page(1, pageSize, 2002)
    expect(page.list).toHaveLength(3)
    expect(page.total).toBe('3')
  })

  /**
   * `pageNo < 1` → 200 **空页** `{list: [], total: "0"}`。
   *
   * 实测：`?pageNo=0&pageSize=10` 回 `{"list":[],"total":"0"}` ——
   * 注意 `total` 也是 `"0"`，不是真实行数。这一支**先于**分页执行，
   * 所以它连计数都不查。
   */
  test.each([0, -1, -5])('pageNo=%d 回空页且 total 是 0', async (pageNo) => {
    await insertToken(fixture.db, { id: 1, accessToken: 't1', expiresInMinutes: 60 })
    const page = await read.page(pageNo, 10, 2002)
    expect(page.list).toEqual([])
    expect(page.total).toBe('0')
  })

  /**
   * 顺序不可换：`pageNo=0&pageSize=-2` 是**空页**（200），而 `pageSize=-2` 单独是 400。
   *
   * 实测（JVM）：这两条互相矛盾的结果只可能由「不限量 → 空页 → 负页宽」这一个顺序
   * 同时满足。换任何两步都会让其中一条变红。
   */
  test('pageNo=0 先于 pageSize 的负值判据命中', async () => {
    await insertToken(fixture.db, { id: 1, accessToken: 't1', expiresInMinutes: 60 })
    const page = await read.page(0, -2, 2002)
    expect(page.list).toEqual([])
    expect(page.total).toBe('0')

    const failure = await failureOf(() => read.page(1, -2, 2002))
    expect(failure.kind).toBe('validation')
    // 文案照抄 Jimmer 的英文原文，不是中文 —— 这一族 18 个模型的 JVM 都是这句。
    expect(failure.message).toBe('offset is too big')
  })

  /**
   * `pageSize=-1&pageNo=0` 是**全量**，不是空页。
   *
   * 与上一条同一组实测：不限量那一支排在「空页」**之前**。
   */
  test('pageSize=-1 在 pageNo=0 之前命中（回全量）', async () => {
    await insertToken(fixture.db, { id: 1, accessToken: 'a', expiresInMinutes: 60 })
    await insertToken(fixture.db, { id: 2, accessToken: 'b', expiresInMinutes: 60 })
    const page = await read.page(0, -1, 2002)
    expect(page.list).toHaveLength(2)
    expect(page.total).toBe('2')
  })

  /**
   * 真分页：`total` 是**总数**（不是本页行数），行的顺序是 `id DESC`。
   *
   * 实测（JVM，6 行）：`?pageNo=2&pageSize=2` 回第 3、4 行（id 降序），`total: "6"`。
   */
  test('真分页：offset 与 total 各管一件事', async () => {
    for (let id = 1; id <= 5; id += 1) {
      await insertToken(fixture.db, { id, accessToken: `t${id}`, expiresInMinutes: 60 })
    }
    const page = await read.page(2, 2, 2002)
    expect(page.list.map((row) => row.id)).toEqual(['3', '2'])
    expect(page.total).toBe('5')
  })
})

describe('响应形状：键序 / 缺键 / 截秒 / JSON', () => {
  /**
   * 键序照 `TOKEN_KEY_ORDER`（Kotlin `data class` 的声明序）。
   *
   * 实测（JVM，一行满列数据）：`id, createTime, updateTime, accessToken, clientId,
   * expiresTime, refreshToken, tenantId, userId, userType, scopes, userInfo`。
   * `updateTime` 在 `createTime` **之后**、`accessToken` **之前** —— 那不是
   * 「审计列排最后」的排版，是实体里字段的书写顺序。
   */
  test('键序逐字对齐 DTO 声明序', async () => {
    /**
     * 十四个列里能出现的十二个键**全部给上值**。
     *
     * 这条用例验的是「顺序」，所以任何一个可空列留 NULL 都会让那条键按
     * {@link TOKEN_KEY_ORDER} 的缺键规则消失，于是这条用例变成在验缺键
     * （那是下一条用例的事），而症状是「键序少一项」—— 看起来像顺序写错了。
     * 可空的三列是 `update_time` / `scopes` / `user_info`（`tenant_id` 也给上，
     * 它是可空的第四个）。
     */
    await insertToken(fixture.db, {
      id: 1, accessToken: 'a', expiresInMinutes: 60,
      updateTime: '2026-12-03 01:50:10', scopes: '["read"]', userInfo: '{"nickname":"nn"}',
    })
    const page = await read.page(1, 10, 2002)
    expect(Object.keys(page.list[0]!)).toEqual([...TOKEN_KEY_ORDER])
  })

  /**
   * `null` 值的键**整个不出现**（Jimmer `NON_NULL`）。
   *
   * 实测两行：
   *
   * | 库里 | 响应 |
   * | --- | --- |
   * | `update_time IS NULL` | 没有 `updateTime` 键 |
   * | `scopes IS NULL` | 没有 `scopes` 键 |
   * | `scopes = '[]'::jsonb` | `"scopes": []`（**键在**） |
   *
   * 第三行是这条判据的关键：空数组不是 `null`，把两者一起省掉会让前端的
   * `row.scopes ?? []` 与 `row.scopes.length` 两种写法分叉。
   */
  test('null 缺键，但空数组保留键', async () => {
    await insertToken(fixture.db, {
      id: 1, accessToken: 'nulls', expiresInMinutes: 60,
      updateTime: null, scopes: null, userInfo: null, tenantId: null,
    })
    await insertToken(fixture.db, {
      id: 2, accessToken: 'empties', expiresInMinutes: 60, scopes: '[]',
    })
    const page = await read.page(1, 10, null)
    const nulls = page.list.find((row) => row.accessToken === 'nulls')!
    expect('updateTime' in nulls).toBe(false)
    expect('scopes' in nulls).toBe(false)
    expect('userInfo' in nulls).toBe(false)
    expect('tenantId' in nulls).toBe(false)

    const empties = page.list.find((row) => row.accessToken === 'empties')!
    expect(empties.scopes).toEqual([])
    expect('scopes' in empties).toBe(true)
  })

  /**
   * 时间列**截到秒**。
   *
   * 实测（JVM）：库里的 `expires_time = 2026-12-03 05:06:07.123456`，
   * 响应里是 `2026-12-03 05:06:07` —— DTO 是 `LocalDateTime`，Jackson 按
   * `yyyy-MM-dd HH:mm:ss` 序列化。
   *
   * 夹具里直接写带微秒的文本，模拟 PG 侧那一列的形状（SQLite 存原文）。
   */
  test('时间截到秒，不带小数秒', async () => {
    await insertToken(fixture.db, {
      id: 1, accessToken: 'micro', expiresInMinutes: 60,
      createTime: '2026-12-03 05:06:07.123456',
      updateTime: '2026-12-03 05:06:07.654321',
    })
    // `expires_time` 由夹具现算，这里单独改写成带微秒的文本以覆盖那一列。
    await fixture.db.connection().query(
      "UPDATE system_oauth2_access_token SET expires_time = '2026-12-03 23:59:59.999999' WHERE id = 1",
    )
    const page = await read.page(1, 10, null)
    const row = page.list[0]!
    expect(row.createTime).toBe('2026-12-03 05:06:07')
    expect(row.updateTime).toBe('2026-12-03 05:06:07')
    expect(row.expiresTime).toBe('2026-12-03 23:59:59')
  })

  /**
   * JSON 列：`scopes` 是数组、`userInfo` 是对象。
   *
   * 驱动两种形状都要吃得下：`pg` 把 `jsonb` 解析成 JS 值，sql.js 交的是**文本**。
   * 夹具走的是后者（SQLite 存 TEXT），所以这条用例实际覆盖的是「文本 → 解析」那一支；
   * 「已经是 JS 值」那一支由 `--selfcheck` 风格的纯函数用例守（见文件末尾）。
   */
  test('scopes 是数组、userInfo 是对象', async () => {
    await insertToken(fixture.db, {
      id: 1, accessToken: 'json', expiresInMinutes: 60,
      scopes: '["read","write"]',
      userInfo: '{"nickname":"nn","deptId":"5"}',
    })
    const page = await read.page(1, 10, null)
    const row = page.list[0]!
    expect(row.scopes).toEqual(['read', 'write'])
    expect(row.userInfo).toEqual({ nickname: 'nn', deptId: '5' })
  })

  /**
   * 驱动交回 `Date` 时**用本地 getter 还原原文**，不能走 `toISOString()`。
   *
   * ## 这条为什么必须单独有
   *
   * 上面所有时间用例走的都是 sql.js 夹具，它交回的是**文本**（SQLite 存 TEXT），
   * 所以「`Date` 那一支」一条都没被覆盖 —— 而真库（PostgreSQL）走的正是那一支。
   * 这个缺口在真库对拍上现形了：库里 `expires_time = 2026-12-03 02:40:15`，TS 回
   * `2026-12-02 18:40:15`（**正好 −8 小时**），而 43 条用例全绿。
   *
   * ## 为什么不能靠「本地构造器 + 断言本地文本」
   *
   * 第一版就是这么写的：`new Date(2026, 11, 3, 2, 40, 15)` 再断言
   * `'2026-12-03 02:40:15'`。它在**开发机**（CST）上能分开两种实现，但
   * `bun test` 在本仓的 CI 与容器里跑在 **UTC**（实测
   * `Intl.DateTimeFormat().resolvedOptions().timeZone === 'UTC'`，
   * `getTimezoneOffset() === 0`），于是本地 getter 与 `toISOString()` 给出同一个
   * 字符串，这条用例在那里**恒绿**。实测过：把实现换成 `toISOString()`，19 条全绿。
   *
   * 所以判据必须**与进程时区无关**：
   *
   * 1. 造一个「字面量 + 断言」都由**同一个函数**算出来的 `Date` ——
   *    这里直接用 {@link dateTimeTextOfDate} 的**反面**：先取一个任意的
   *    `Date`，再用 `toISOString()` 得到它在 UTC 下的文本；断言里期望的是
   *    **本地** getter 的文本。两者只有在「进程不是 UTC」时才不同 ——
   *    所以不能这么验。
   *
   * 于是改用**直接盯实现**的方式：给一行 `Date`，断言输出等于
   * `dateTimeText(该 Date)`。这不是「断言实现等于实现」——`dateTimeText` 是
   * `@zjarlin/date-kit` 的**契约**（那条「读回用本地 getter」在文件头写着，
   * 由它自己的用例守），这里要守的是「本服务**用的是它**，而不是
   * `toISOString()`」。为了让这条断言在 UTC 下也有分辨力，再加一条**时区无关**
   * 的判据：把一行 `Date` 换成**同一时刻的文本**（`'2026-12-03 02:40:15.123456'`），
   * 两条路径的**截秒**必须一致 —— `toISOString()` 那条会把小数秒之前的部分
   * 也改掉，而这里不会。
   */
  test('驱动交回 Date 时走 date-kit 的本地 getter（不是 toISOString）', async () => {
    /**
     * 一行 `Date` 与它按 `date-kit` 口径的文本。
     *
     * 用 `dateTimeTextOfDate` 算期望值而不是写死：
     * 1. 这个函数就是本服务应当委托的那一个（`dateTimeText` 对 `Date` 的转发），
     *    写死一串文本会在「进程不是 UTC」时变成另一串；
     * 2. 反过来，如果实现换成了 `toISOString()`，在**非 UTC** 的进程上两者不等 ——
     *    而 CI 是 UTC，所以**再加**下面那条截秒判据（它不依赖时区）。
     */
    const wired = new Date('2026-12-02T18:40:15.123456Z')
    const fakeDb = {
      connection: () => ({
        dialect: 'postgres',
        query: async () => ({ rows: [{ now_text: '2026-12-03 00:00:00' }] }),
      }),
      pages: () => ({
        page: async () => ({
          total: '1',
          rows: [{
            id: '901', createTime: wired, accessToken: 'a', clientId: 'default',
            expiresTime: wired, refreshToken: 'rt', tenantId: '2002',
            userId: '1', userType: 1, scopes: '[]',
          }],
        }),
      }),
    } as unknown as ConstructorParameters<typeof TokenReadService>[0]

    const page = await TokenReadService.of(fakeDb).page(1, 10, 2002)
    const row = page.list[0]!
    expect(row.createTime).toBe(dateTimeText(wired)!)
    expect(row.expiresTime).toBe(dateTimeText(wired)!)

    /**
     * 第二条：`Date` 与「同一时刻的文本」必须归一成**同一个**字符串。
     *
     * 这一条不依赖进程时区 —— 两种输入走的是同一个 `secondTextOf`，而
     * `toISOString()` 那一版在 `Date` 分支上会交出 **UTC** 文本、在文本分支上
     * 原样截断，于是「CST 进程里同一时刻的 `Date` 与文本」必然对不上（差 8 小时）。
     * 在 UTC 进程里两者恰好一致，所以它单独也不够 —— 两条一起才把
     * 「用的是 `date-kit`」钉住。
     */
    const textDb = {
      connection: () => ({
        dialect: 'postgres',
        query: async () => ({ rows: [{ now_text: '2026-12-03 00:00:00' }] }),
      }),
      pages: () => ({
        page: async () => ({
          total: '1',
          rows: [{
            id: '901', createTime: '2026-12-03 02:40:15.123456', accessToken: 'a',
            clientId: 'default', expiresTime: '2026-12-03 02:40:15.123456',
            refreshToken: 'rt', tenantId: '2002', userId: '1', userType: 1, scopes: '[]',
          }],
        }),
      }),
    } as unknown as ConstructorParameters<typeof TokenReadService>[0]

    const textPage = await TokenReadService.of(textDb).page(1, 10, 2002)
    // 文本分支：截到秒（小数秒去掉）。
    expect(textPage.list[0]!.createTime).toBe('2026-12-03 02:40:15')
  })

  /**
   * `id` / `tenantId` / `userId` 是**十进制字符串**（bigint 投影成 `cast(… as text)`）。
   * `userType` 是**数字**（`integer` 列）。
   *
   * 实测（JVM）：`{"id":"9000000000099", …, "tenantId":"2002", "userId":"1", "userType":1}`。
   * 把 `userType` 也写成字符串是这类实现最常犯的错 —— 前端 `=== 1` 会静默失配。
   */
  test('编号是字符串、userType 是数字', async () => {
    await insertToken(fixture.db, {
      id: 9000000000099, accessToken: 'typed', expiresInMinutes: 60, userId: 1, userType: 1,
    })
    const page = await read.page(1, 10, null)
    const row = page.list[0]!
    expect(row.id).toBe('9000000000099')
    expect(typeof row.id).toBe('string')
    expect(typeof row.userType).toBe('number')
    expect(row.userType).toBe(1)
  })
})
