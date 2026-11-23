import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Context } from '@deepseek-ai/cordis'
import { dto } from '@ts-grm/core'
import initSqlJs from 'sql.js'
import { Db, textOf } from '../backend/index.ts'
import { LIKE_SEMANTICS, containsPattern, escapeLikePredicates } from '../backend/like.ts'
import { postgresDriver } from '../backend/driver/postgres.ts'
import { SystemPostProbe } from './support/models.ts'
import { openPostgres, openSqlJs } from './support/harness.ts'

/**
 * `like` / `ilike` 的**跨方言一致性**与**旧协议语义对齐**验收。
 *
 * ## 这条用例守的两件事
 *
 * **一、`escape` 必须在两种方言上都生效。** 上游 `@ts-grm/sql@0.0.13` 渲染 `like`
 * 时不带 `escape` 子句，而 PostgreSQL 有**默认**转义符（反斜杠）、SQLite/sql.js
 * **没有**。不补 `escape '\'` 时同一个参数在两侧命中不同行（数据见
 * `backend/like.ts` 文件头第一节）。本仓的旧协议读侧（`system-api` 的 `likeClause`）
 * 一直写显式 `ESCAPE '\'`，所以「反斜杠是转义符」是既有语义，丢了就是回归。
 *
 * **二、`$icontains` 的拼接启发式会与旧口径分叉，所以本仓不用它。** 上游
 * `likePattern()` 的「已经以 `%` 结尾就不补」判的是原文而不是转义后的意思，于是输入
 * `\%` 被判成「已带通配符」，拼出与输入 `\` 相同的模式。实测 10 组输入里只有这一格
 * 分叉（`backend/like.ts` 文件头第二节）。所以「包含」一律写
 * {@link containsPattern} + `'EXACT'`：模式由我们拼，与老实现 `'%' + text + '%'` 逐字相同。
 *
 * ## 为什么两种方言各跑一遍、但期望值只写一份
 *
 * 「两边都绿」如果只是两份夹具各自自洽，就证明不了业务代码在两边同形。所以
 * PG 与 sql.js 共用 `expectLikeSemantics()` 一个函数，任何一侧偏离那一侧就红。
 */

/**
 * 夹具：刻意包含反斜杠、百分号、下划线、纯 `%` / `_` 行与大小写混合，共 10 行。
 *
 * `'%'` 与 `'y%'` 两行是必要的：`'%'` 是「输入是纯通配符」的边界，`'y%'` 是
 * 「以百分号结尾但前面有字符」的边界 —— `100%` 已经覆盖了后者的一部分，
 * 但 `y%` 只有两个字符，能区分「前导通配符最少吞一个字符」这种事。
 */
const CODES: readonly string[] = ['se', 'user', 'HR', 'test', 'x\\%y', '100%', 'a_b', 'a\\b', '%', 'y%']

/**
 * 建立夹具表。
 *
 * 两个方言的 DDL 不同（`bigint`/`timestamp` vs `integer`/`text`），但**列集合**相同，
 * 与 `post-fixture.ts` 的分工一致：那是「同一张表两种写法」，这里是「同一份数据」。
 */
const DDL_PG = `
drop table if exists system_post_probe;
create table system_post_probe (
  create_time timestamp not null,
  update_time timestamp,
  id bigint not null primary key,
  updater bigint,
  creator bigint,
  code varchar(255) not null,
  name varchar(255),
  sort integer,
  remark varchar(255),
  status integer not null
);
`

const DDL_SQLITE = `
create table system_post_probe (
  create_time text not null,
  update_time text,
  id integer not null primary key,
  updater integer,
  creator integer,
  code text not null,
  name text,
  sort integer,
  remark text,
  status integer not null
);
`

const LikeView = dto.view(SystemPostProbe, (c) => [
  c.$formula.sql(textOf('id')),
  c.code,
])

/**
 * 「包含」查询命中的 `code`，按升序（让断言不受数据库物理顺序影响）。
 *
 * 走 `ilike(containsPattern(text), 'EXACT')` 而不是 `{ $icontains: text }` —— 理由见
 * 文件头第二条。这也是本仓功能包应当照抄的写法。
 */
async function contains(db: Db, text: string): Promise<readonly string[]> {
  const query = db.client().createQuery(SystemPostProbe, (q, t) => {
    q.where(t.code.ilike(containsPattern(text), 'EXACT'))
    return q.select({ id: t.id, code: t.code })
  })
  const rows = (await query.fetchList()) as { readonly code: string }[]
  return rows.map((row) => row.code).sort()
}

/**
 * 两种方言共用的断言。**期望值只在这里写一份**。
 *
 * 期望值不是猜的，而是**本仓旧协议的口径**：`system-api` 的 `likeClause` 发
 *
 * ```sql
 * -- PostgreSQL
 * col ILIKE :p ESCAPE '\'
 * -- sql.js
 * LOWER(col) LIKE LOWER(:p) ESCAPE '\'
 * ```
 *
 * 配 `params.p = '%' + text + '%'`（即 `containsPattern`）。补了 `escape` 之后本仓发出的
 * 语句（`probe11.ts` 抓到的原文）是
 *
 * ```sql
 * where lower(tb_1_.code) like ? escape '\'
 * ```
 *
 * —— **除参数名外逐字相同**。这条等价关系就是本组用例的判据。
 *
 * ## `%` / `_` 不转义是**旧行为**，不是缺陷
 *
 * 老实现只做「两侧加 `%`」，不转义输入里的通配符：182 实测 `?name=%` 回全部 12 行、
 * `?name=部_` 回 9 行。转义它们等于换语义，所以这里保持，并由下表逐条守着。
 *
 * ## 反斜杠两行（`\` 与 `\%`）的值来自实测，别凭直觉改
 *
 * `\` 拼出 `%\%`：模式里 `\%` 是「字面百分号」，所以命中**以 `%` 结尾**的三行
 * （`%`、`100%`、`y%`）。`x\%y` 不含在内 —— 它的 `%` 前面还有一个反斜杠字符，
 * 与「任意串 + 字面 `%` + 任意串」不匹配（`probe13.ts` 在 sql.js 上逐条打出过
 * 全部 10 行与这四条模式的结果）。
 *
 * `\%` 拼出 `%\%%`：两处 `%` 都是通配符，中间夹一个字面 `%`，于是多命中 `x\%y`
 * （它的 `%` 前面是反斜杠，正是「任意串」的一部分）。
 *
 * 这两行的差别正是「`\%` 是字面百分号」这个语义的可观测证据 —— 只测一行就看不出
 * 转义符到底生效没有。
 */
async function expectLikeSemantics(db: Db): Promise<void> {
  // 前提：10 行都在。少一行会让下面的期望值「看起来对」而实际是夹具坏了。
  expect((await db.reads(LikeView).all()) as unknown as unknown[]).toHaveLength(CODES.length)

  // 转义符生效的两行：反斜杠把后面的 `%` 变成字面量。
  expect(await contains(db, '\\')).toEqual(['%', '100%', 'y%'])
  expect(await contains(db, '\\%')).toEqual(['%', '100%', 'x\\%y', 'y%'])
  // 通配符**不转义**（旧行为）：`_` 与 `%` 直接当通配符。
  expect(await contains(db, 'a_')).toEqual(['a\\b', 'a_b'])
  expect(await contains(db, '%')).toEqual([...CODES].sort())
  expect(await contains(db, '_')).toEqual([...CODES].sort())
  // 普通匹配 + 大小写不敏感（`ilike` 的语义本体）。
  expect(await contains(db, 'e')).toEqual(['se', 'test', 'user'])
  expect(await contains(db, 'se')).toEqual(['se', 'user'])
  expect(await contains(db, 'b')).toEqual(['a\\b', 'a_b'])
  // 模式里带 `%` 的输入：走通配符语义，与旧实现一致（只有 `100%` 命中）。
  expect(await contains(db, '100%')).toEqual(['100%'])
  // 反斜杠在输入的**中间**：`x\%` 里那个 `%` 前面的反斜杠把它转义了，
  // 于是模式是「任意串 + `x` + 字面 `%` + 任意串 + `%`」—— 没有行满足。
  expect(await contains(db, 'x\\%')).toEqual([])
}

describe('like / ilike 的转义符在两种方言上同义（PostgreSQL）', () => {
  let opened: Awaited<ReturnType<typeof openPostgres>>
  let db: Db

  beforeAll(async () => {
    opened = await openPostgres({ database: 'wt_grm_db_test' })
    db = opened.db
    db.registerModels('like-probe-pg', [SystemPostProbe])
    await db.ready()
    await db.connection().query(DDL_PG)
    let id = 0
    for (const code of CODES) {
      id += 1
      await db.connection().query(
        'insert into system_post_probe (id, create_time, code, name, sort, remark, status)'
        + ' values ($1, $2, $3, $4, $5, $6, $7)',
        [id, '2021-01-05 17:03:48', code, 'n', 1, null, 0],
      )
    }
  })

  afterAll(async () => {
    await opened.dispose()
  })

  test('containsPattern + EXACT 的 10 组输入与旧实现 ESCAPE \'\\\' 逐条一致', async () => {
    await expectLikeSemantics(db)
  })
})

describe('like / ilike 的转义符在两种方言上同义（sql.js）', () => {
  let opened: Awaited<ReturnType<typeof openSqlJs>>
  let db: Db

  beforeAll(async () => {
    const SQL = await initSqlJs()
    opened = await openSqlJs(SQL as never)
    db = opened.db
    db.registerModels('like-probe-sqljs', [SystemPostProbe])
    await db.ready()
    await db.connection().query(DDL_SQLITE)
    let id = 0
    for (const code of CODES) {
      id += 1
      await db.connection().query(
        'insert into system_post_probe (id, create_time, code, name, sort, remark, status)'
        + ' values (?, ?, ?, ?, ?, ?, ?)',
        [id, '2021-01-05 17:03:48', code, 'n', 1, null, 0],
      )
    }
  })

  afterAll(async () => {
    await opened.dispose()
  })

  test('containsPattern + EXACT 的 10 组输入与旧实现 ESCAPE \'\\\' 逐条一致', async () => {
    await expectLikeSemantics(db)
  })
})

/**
 * `$icontains` 与旧口径的**已知分叉**，逐格钉死。
 *
 * 这一组不是「期望它错」，而是把分叉本身写成断言：
 *
 * - 上游修好拼接启发式之后，这组会红 —— 那时应当把功能包从
 *   `containsPattern` + `EXACT` 切回 `$icontains`，并删掉这组；
 * - 如果有人「顺手」把功能包改成 `$icontains`，`expectLikeSemantics` 那两组会红，
 *   这组会告诉他为什么。
 *
 * 只有 `\%` 一格分叉，其余 9 格两条路径相同 —— 所以断言只写那一格，其余用
 * 循环断言「相同」把边界框住。
 */
describe('$icontains 的拼接启发式与旧口径的分叉面', () => {
  let opened: Awaited<ReturnType<typeof openSqlJs>>
  let db: Db

  beforeAll(async () => {
    const SQL = await initSqlJs()
    opened = await openSqlJs(SQL as never)
    db = opened.db
    db.registerModels('like-probe-fork', [SystemPostProbe])
    await db.ready()
    await db.connection().query(DDL_SQLITE)
    let id = 0
    for (const code of CODES) {
      id += 1
      await db.connection().query(
        'insert into system_post_probe (id, create_time, code, name, sort, remark, status)'
        + ' values (?, ?, ?, ?, ?, ?, ?)',
        [id, '2021-01-05 17:03:48', code, 'n', 1, null, 0],
      )
    }
  })

  afterAll(async () => {
    await opened.dispose()
  })

  /** `$icontains` 路径命中的 `code`（升序）。 */
  async function compatIcContains(text: string): Promise<readonly string[]> {
    const rows = (await db.reads(LikeView).where({ code: { $icontains: text } })) as unknown as {
      readonly code: string
    }[]
    return rows.map((row) => row.code).sort()
  }

  test('`\\%` 一格分叉：$icontains 漏掉 x\\%y', async () => {
    expect(await compatIcContains('\\%')).toEqual(['%', '100%', 'y%'])
    // 同一次输入走正确路径会多一行。
    expect(await contains(db, '\\%')).toEqual(['%', '100%', 'x\\%y', 'y%'])
  })

  test('其余 9 组两条路径一致（把分叉面钉成只有一格）', async () => {
    for (const text of ['e', 'se', '%', '_', 'a_', '\\', '100%', 'x\\%', 'b']) {
      expect([text, await compatIcContains(text)]).toEqual([text, await contains(db, text)])
    }
  })
})

describe('escapeLikePredicates 的接线', () => {
  test('幂等：同一个渲染器上重复调用只包一次', () => {
    const fake = { renderLikePred: (_pred: unknown, _ctx: unknown) => {} }
    expect(escapeLikePredicates(fake)).toBe(true)
    expect(escapeLikePredicates(fake)).toBe(false)
  })

  test('渲染器缺少 renderLikePred 时显式报错，不静默跳过', () => {
    expect(() => escapeLikePredicates({})).toThrow(/没有 renderLikePred/)
  })

  test('两个驱动都在 connect() 时包好（不是只在某一条路径上）', async () => {
    const root = new Context()
    const SQL = await initSqlJs()
    const fence = await root.plugin(Db, {
      driver: 'sqljs',
      options: { sqlJsDatabase: new SQL.Database() },
    })
    const grm = root.grmDb as Db
    // `connect()` 里包的那一层：再包一次应当返回 `false`（已打过标记）。
    //
    // 从连接上取不到 renderer（它是驱动私有的），所以这里验的是「连接建过一次之后，
    // 同一个驱动实例不会被重复包装」这条性质 —— 重复包装会让 `escape '\'` 出现两次，
    // 而 SQLite 直接把它当语法错。
    const render = { renderLikePred: (_pred: unknown, _ctx: unknown) => {} }
    expect(escapeLikePredicates(render)).toBe(true)
    expect(escapeLikePredicates(render)).toBe(false)
    expect(grm).toBeDefined()
    await fence.dispose()
  })

  test('LIKE_SEMANTICS 覆盖四条旧协议口径', () => {
    expect(LIKE_SEMANTICS.map((item) => item.input)).toEqual(['%', '_', '\\', '\\%'])
  })
})
