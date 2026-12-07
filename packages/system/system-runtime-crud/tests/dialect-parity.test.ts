import { afterEach, describe, expect, test } from 'bun:test'
import { isPlatformError, principal, type HttpContext } from '@zjarlin/platform-http-contract/shared'

import { RuntimeCrud } from '../backend/index.ts'
import {
  DATETIME_RESOURCE,
  DECIMAL_RESOURCE,
  EXAMPLE_RESOURCE,
  GENERATED_RESOURCE,
  GUARDED_RESOURCE,
  REGISTRY_RESOURCE,
  UNBOUND_RESOURCE,
  openRuntimePostgres,
  openRuntimeSqlite,
  registerResource,
  type RuntimeDatabase,
} from './support/database.ts'

/**
 * **双方言对拍**：同一批输入在 sql.js 与 PostgreSQL 上必须给出同一份结果。
 *
 * 为什么不把 `database-runtime.test.ts` 直接跑两遍：那个文件里有若干
 * **方言专属**的断言（`numeric` 在 sql.js 上只有 double 精度、`COUNT(*)` 一边给
 * 字符串一边给 number、`bigint` 必须 CAST 才不丢精度），跑在 PostgreSQL 上会以
 * 「更精确」的形式失败 —— 那不是缺陷。这里只放**必须一致**的那部分语义。
 *
 * 门控方式与 `system-foundation` 的对拍相同：只有显式给了 `TS_PG_URL` 才跑
 * PostgreSQL 一侧。本机起库（`okm252` 上已在跑）：
 *
 * ```
 * TS_PG_URL=postgresql://tst:tst@127.0.0.1:55432/tst bun test tests
 * ```
 *
 * 这条对拍要防的正是「同一句在两种方言上语义不同」：`LIKE` 的大小写与 `ESCAPE`、
 * `bigint` 的精度、`timestamp` 的时区折叠、布尔列的 0/1 与 true/false、
 * `numeric` 的文本形状、约束冲突的错误码。每一条都在
 * `backend/database-runtime.ts` 文件头的实测表里，也都在下面的断言里。
 */

const pgUrl = process.env.TS_PG_URL

const opened: RuntimeDatabase[] = []

afterEach(async () => {
  while (opened.length > 0) {
    await opened.pop()?.close()
  }
})

function signedIn(permissions: readonly string[], tenantId = '7'): HttpContext {
  return {
    principal: principal({ userId: 1, userType: 1, tenantId, permissions, roles: [] }),
    visitTenantId: tenantId,
  }
}

/** 夹具的六行：两个租户、大小写与通配符、闭区间两端、`__in` 的两个命中项、一个超出 int53 的序列号。 */
const ROWS = [
  ['r1', 7, 'Pump Station', '1.50', '10', true],
  ['r2', 7, 'pump house', '9.50', '100', false],
  ['r3', 7, '50%_off', '5.00', '1000', true],
  ['r4', 7, '大整数', '1.00', '9223372036854775807', null],
  ['r5', 9, '别的租户', '2.00', '20', true],
] as const

async function prepare(fixture: RuntimeDatabase): Promise<RuntimeCrud> {
  for (const resource of [
    REGISTRY_RESOURCE,
    EXAMPLE_RESOURCE,
    UNBOUND_RESOURCE,
    DECIMAL_RESOURCE,
    DATETIME_RESOURCE,
    GENERATED_RESOURCE,
    GUARDED_RESOURCE,
  ] as const) {
    await registerResource(fixture, resource)
  }
  // 夹具一律写 `?`：`RuntimeDatabase.query()` 自己按方言翻成 `$n`（迁移前这里靠
  // `db.dialect` 分支手拼两套占位符，换成 ts-grm 之后那层翻译在夹具里只该有一份）。
  for (const [id, tenant, name, amount, serial, flag] of ROWS) {
    await fixture.query(
      `INSERT INTO example_record (id, tenant_id, name, amount, serial, flag)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [id, tenant, name, amount, serial, flag],
    )
  }
  return new RuntimeCrud(fixture.db)
}

/** 两个方言都要跑的那批断言。`fixture` 已装好同一份夹具。 */
async function expectSameAcrossDialects(fixture: RuntimeDatabase, runtime: RuntimeCrud): Promise<void> {
  const reader = signedIn(['GET:/example-record'])
  const idOf = (page: unknown): string[] =>
    (page as { readonly list: readonly { readonly id: string }[] }).list.map((row) => row.id)

  // 租户限定 + 精确计数：`total` 是十进制字符串，且只数访问租户 7 的行。
  const page = await runtime.page('ExampleRecord', reader, {}) as { readonly total: string }
  expect(page.total).toBe('4')
  expect(idOf(page)).toEqual(['r1', 'r2', 'r3', 'r4'])

  // `LIKE` 在 PostgreSQL 上区分大小写、在 SQLite 上不区分（ASCII）。这条要求两边都
  // 按「不区分」给出 r1/r2 —— PostgreSQL 侧必须走 `ILIKE`，否则只会命中 r2。
  expect(idOf(await runtime.page('ExampleRecord', reader, { name__like: 'PUMP' })).sort())
    .toEqual(['r1', 'r2'])

  // `%` / `_` 转义：不转义时 `%` 会命中全表、`_` 会匹配任意单字符。
  expect(idOf(await runtime.page('ExampleRecord', reader, { name__like: '50%_off' })))
    .toEqual(['r3'])

  // 反斜杠是 LIKE 的转义符，两个方言都要显式 `ESCAPE '\'` 才会一致。
  // 夹具里没有含反斜杠的行，所以它在两边都必须回 0 行，而不是「回全量」。
  expect(await runtime.page('ExampleRecord', reader, { name__like: '\\' }))
    .toEqual({ list: [], total: '0' })

  // 闭区间两端都含。
  expect(idOf(await runtime.page('ExampleRecord', reader, { amount__gte: '5.00', amount__lte: '9.50' })).sort())
    .toEqual(['r2', 'r3'])

  // `__in` 的每个值都按列类型规范化后再比（`serial` 是 bigint，按文本比会漏掉 r1）。
  expect(idOf(await runtime.page('ExampleRecord', reader, { serial__in: '10, 1000' })).sort())
    .toEqual(['r1', 'r3'])

  const all = await runtime.page('ExampleRecord', reader, {}) as {
    readonly list: readonly { readonly id: string; readonly serial: string; readonly flag: unknown }[]
  }
  // bigint 保精度：两方言都必须回 `...807`，出现 `...000` 就是中途过了一遍 double。
  expect(all.list.find((row) => row.id === 'r4')?.serial).toBe('9223372036854775807')
  // 布尔列：sql.js 上是 0/1、PostgreSQL 上是 true/false，出口必须统一成布尔。
  expect(all.list.map((row) => [row.id, row.flag]))
    .toEqual([['r1', true], ['r2', false], ['r3', true], ['r4', null]])

  // 写入：字符串主键由服务端生成、租户由服务端注入、只读列随整表单提交时被忽略、
  // JSON 列原样存取（PostgreSQL 上落 text，sql.js 上也是 text）。
  const created = await runtime.create(
    'ExampleRecord',
    signedIn(['POST:/example-record', 'GET:/example-record']),
    {
      id: '客户端伪造主键',
      name: '新增记录',
      amount: '1.25',
      serial: '42',
      readonlyValue: '客户端伪造只读值',
      nestedOwner: { nestedCode: 'n-1' },
    },
  )
  expect(created).toEqual({
    id: expect.stringMatching(/^[0-9a-f-]{36}$/) as unknown as string,
    name: '新增记录',
    amount: '1.25',
    serial: '42',
    flag: null,
    happenAt: null,
    readonlyValue: null,
    nestedOwner: { nestedCode: 'n-1' },
  })
  const createdId = String((created as { readonly id: string }).id)

  // 更新只改提交的列；未提交的列保持原值（`save()` 的整行覆盖语义会把它们写成 NULL）。
  const updated = await runtime.update(
    'ExampleRecord',
    signedIn(['PUT:/example-record', 'GET:/example-record']),
    { id: createdId, amount: '2.5000' },
  ) as Record<string, unknown>
  expect(updated.name).toBe('新增记录')
  expect(updated.amount).toBe('2.5')
  expect(updated.readonlyValue).toBeNull()

  // 别的租户改不动这一行：条件是主键 + 访问租户，不命中就是 404。
  const crossTenant = await runtime
    .update('ExampleRecord', signedIn(['PUT:/example-record'], '9'), { id: createdId, amount: '9' })
    .catch((error: unknown) => error)
  expect(isPlatformError(crossTenant) && crossTenant.kind).toBe('notFound')

  // 删除同样带租户限定：删得掉自己的，第二次就是 404。
  expect(await runtime.delete('ExampleRecord', signedIn(['DELETE:/example-record']), createdId)).toBe(true)
  const gone = await runtime
    .delete('ExampleRecord', signedIn(['DELETE:/example-record']), createdId)
    .catch((error: unknown) => error)
  expect(isPlatformError(gone) && gone.kind).toBe('notFound')

  // 唯一约束冲突：PostgreSQL `23505`、SQLite `UNIQUE constraint failed`，两边都必须
  // 归成 409 而不是 400（前端对冲突要提示「已存在」并允许原地改）。
  await fixture.query('CREATE UNIQUE INDEX example_record_name_unique ON example_record (name)')
  const conflict = await runtime.create(
    'ExampleRecord',
    signedIn(['POST:/example-record']),
    { name: 'Pump Station', amount: '1', serial: '1' },
  ).catch((error: unknown) => error)
  expect(isPlatformError(conflict) && conflict.kind).toBe('conflict')

  // 时间列三种形状：`date` 不带 ` 00:00:00`、`time` 不带日期、`datetime` 到**小数秒**。
  // 三列在两种方言上都经同一个投影取回：描述符给它们挂 `readAs: 'text'`，
  // 投影拼 `cast(列 as text)` —— PostgreSQL 于是不把它先解析成只有毫秒精度的
  // `Date`（库里 `.683802` 会变成 `.683`），sql.js 本来就是文本，两边一致。
  // `datetime` 一列没有小数秒时补 `.0`，是 Java `Timestamp.toString()` 的形状（实测）。
  expect(await runtime.create(
    'DatetimeRecord',
    signedIn(['POST:/datetime', 'GET:/datetime']),
    { id: 1, happenAt: '2026-11-22 10:11:12', startDate: '2026-01-02', startTime: '03:04:05' },
  )).toEqual({
    id: '1',
    happenAt: '2026-11-22 10:11:12.0',
    startDate: '2026-01-02',
    startTime: '03:04:05',
  })

  /**
   * JSON 列的**四种标量形状**：对象 / 字符串 / 数字 / null。
   *
   * 缺陷（实测 `wt_fresh_probe` 的 `iot_scada_asset.content`，`jsonb` 列）：
   * 库里存的是 JSON **字符串标量** `"hello"`，而 `pg` 的 `jsonb` 解析器先
   * `JSON.parse` 一遍 —— 到 JS 手里是裸 `hello`（不是 `"hello"`）。读侧再拿它去
   * `parseJsonText()` 就抛 `JSON 数据格式非法`，整页 500。
   *
   * ```
   * POST /runtime-crud/iot_scada_asset/page?code=zz_json_str
   *   → 500 服务器内部错误
   * JVM 同一格 → content: "hello"
   * ```
   *
   * 对象 / 数字 / `null` 三种恰好都能活下来（`JSON.parse('<JSON 文本>')` 对它们成立），
   * 所以缺陷只在字符串标量这一格现形 —— 而那一格在 `jsonb` 里完全合法。
   *
   * 修法与 datetime 同一档：描述符给 JSON 列也挂 `readAs: 'text'`，投影拼
   * `cast(列 as text)`，拿到库自己渲染的 JSON 文本（`"hello"` 带引号），
   * 再由 `normalizeRowValue()` 的 `json` 分支统一 `parseJsonText()`。
   */
  const jsonReader = signedIn(['GET:/example-record'])
  for (const [value, expected] of [
    [{ nestedCode: 'n-1' }, { nestedCode: 'n-1' }],
    ['hello', 'hello'],
    [42, 42],
    [null, null],
  ] as const) {
    const row = await runtime.create(
      'ExampleRecord',
      signedIn(['POST:/example-record', 'GET:/example-record']),
      { name: `JSON 标量 ${JSON.stringify(value)}`, amount: '1', serial: '1', nestedOwner: value },
    ) as { readonly id: string; readonly nestedOwner: unknown }
    expect(row.nestedOwner).toEqual(expected)
    // 回读走另一条路（`page` 而不是 `create` 的 `returning`）：两条出口各有各的
    // 投影拼接点，只断写入的返回值会漏掉「列表里 500」这一半。
    const listed = await runtime.page('ExampleRecord', jsonReader, { id: row.id }) as {
      readonly list: readonly { readonly nestedOwner: unknown }[]
    }
    expect(listed.list[0]?.nestedOwner).toEqual(expected)
  }

  // 主键由数据库生成：PostgreSQL 走 `.returning()`、sql.js 走 `last_insert_rowid()`。
  // 两条分支都要回同一份「精确十进制文本」，且必须是 **1 和 2**（sql.js 的 rowid 是
  // 全局自增，一旦实现里混用了别处的 rowid，这里会直接给出别的数字）。
  const first = await runtime.create('GeneratedRecord', signedIn(['POST:/generated', 'GET:/generated']), { label: '一' })
  const second = await runtime.create('GeneratedRecord', signedIn(['POST:/generated', 'GET:/generated']), { label: '二' })
  expect([first, second]).toEqual([
    { id: '1', label: '一' },
    { id: '2', label: '二' },
  ])

  // `numeric` 的文本形状：sql.js 上只有 double 精度（方言限制），所以这里只对拍
  // **能精确表示**的值，两边都必须是 `1.234568`，不能一边给科学计数法。
  expect(await runtime.create(
    'DecimalRecord',
    signedIn(['POST:/decimal', 'GET:/decimal']),
    { id: 7, amount: '1.234568' },
  )).toEqual({ id: '7', amount: '1.234568' })

  /**
   * **库里的守卫拒绝了一次写**：两个方言必须给同一档、同一句。
   *
   * 这是本仓最容易被写错的一条判据，因为它在三种实现上给出三个答案：
   *
   * | 实现 | 拒绝方式 | 抛出的码 | 修前的答案 |
   * | --- | --- | --- | --- |
   * | PostgreSQL | `plpgsql RAISE EXCEPTION` | `P0001` | **500 服务器内部错误** |
   * | SQLite | `RAISE(ABORT, …)` | `SQLITE_CONSTRAINT_TRIGGER` | **409 数据约束冲突** |
   * | JVM（契约源） | 同一个 `SQLException` | `P0001` | 400 数据库拒绝该操作 |
   *
   * 三个答案说的是同一件事 —— `iot_rule_version` 发布之后不许再改。而作业里
   * 「三个答案里没有一个是对的答案」这件事本身才是缺陷：同一份登记在两种方言上
   * 给不同提示，前端就永远写不出一句准的话。
   *
   * 判据取 JVM 那一档（400）：不是 409（`conflict` 的意思是「换个值就能过」，
   * 而这里没有可换的值 —— 用户要换的是**操作**：去发布一个新版本），
   * 也不是 500（服务端没坏，库里把原因写得清清楚楚）。
   */
  const guarded = signedIn(['POST:/guarded', 'GET:/guarded', 'PUT:/guarded', 'DELETE:/guarded'])
  await runtime.create('GuardedRecord', guarded, { id: 1, label: '发布后不许改' })
  const guardOnUpdate = await runtime
    .update('GuardedRecord', guarded, { id: 1, label: '改一下' })
    .catch((error: unknown) => error)
  expect(isPlatformError(guardOnUpdate) && guardOnUpdate.kind).toBe('validation')
  expect((guardOnUpdate as Error).message).toBe('数据库拒绝该操作')
  const guardOnDelete = await runtime
    .delete('GuardedRecord', guarded, '1')
    .catch((error: unknown) => error)
  expect(isPlatformError(guardOnDelete) && guardOnDelete.kind).toBe('validation')
  expect((guardOnDelete as Error).message).toBe('数据库拒绝该操作')
  // 守卫拒绝之后那一行必须**原样还在**（SQLite 上 `RAISE(ABORT)` 会回滚这一条语句、
  // 保留事务；PG 上异常会中止整个事务 —— 两条路径都不许把行改掉）。
  expect(await runtime.page('GuardedRecord', signedIn(['GET:/guarded']), {}))
    .toEqual({ list: [{ id: '1', label: '发布后不许改' }], total: '1' })
}

const pgSuite = pgUrl === undefined ? describe.skip : describe

describe('sql.js', () => {
  test('同一批断言在 sql.js 上成立', async () => {
    const fixture = await openRuntimeSqlite()
    opened.push(fixture)
    await expectSameAcrossDialects(fixture, await prepare(fixture))
  })
})

pgSuite('postgres', () => {
  test('同一批断言在 PostgreSQL 上给出同一份结果', async () => {
    const fixture = await openRuntimePostgres(pgUrl as string)
    opened.push(fixture)
    await expectSameAcrossDialects(fixture, await prepare(fixture))
  })
})
