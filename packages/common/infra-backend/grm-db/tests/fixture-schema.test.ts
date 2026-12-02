import { describe, expect, test } from 'bun:test'

import {
  FIXTURE_SCHEMA_PREFIX,
  assertFixtureSchema,
  fixtureSchemaName,
  withFixtureSearchPath,
  type FixtureSchemaConnection,
} from '../backend/fixture-schema.ts'

/**
 * 隔离判据的用例。**不连库** —— 纯函数 + 一个记录式假连接。
 *
 * 这个文件存在的理由是 2026-12-03 那两次事故：同一条判据如果要靠「连上真库跑一遍」
 * 才能验，那么它在 CI 缺 `TS_PG_URL` 的环境里就一次都不会被验到 —— 而那正是
 * 「换台机器部署就错」这一类缺陷的老家。`sessionTimeZoneOf()` 的用例也是这个形状。
 */

const BASE = 'postgresql://user:secret@127.0.0.1:5432/app'

describe('withFixtureSearchPath', () => {
  test('连接串没有 options 时补上 -csearch_path=<schema>', () => {
    expect(withFixtureSearchPath(BASE, 'rt_fixture_1_2')).toBe(
      `${BASE}?options=-csearch_path%3Drt_fixture_1_2`,
    )
  })

  test('**不**带 public —— 这是两次事故的第二条判据', () => {
    // 第一版写的是 `-csearch_path=<schema>,public`，理由是「同名时第一项先命中」。
    // 对 SELECT / CREATE 成立，对 `DROP TABLE IF EXISTS` **不成立**：
    // 未限定的表名会逐个 schema 搜过去，第一个不存在就继续往后找。
    const out = withFixtureSearchPath(BASE, 'rt_fixture_1_2')
    expect(decodeURIComponent(out)).not.toContain('public')
  })

  test('已有的 -c 参数保留，新的一条并列追加', () => {
    // 整段替换会让「钉了 schema 就换了时区」——那个症状（差 8 小时）离根因很远。
    const url = `${BASE}?options=-ctimezone%3DUTC`
    const out = decodeURIComponent(withFixtureSearchPath(url, 'rt_fixture_1_2'))
    expect(out).toContain('-ctimezone=UTC')
    expect(out).toContain('-csearch_path=rt_fixture_1_2')
  })

  test('空格只出现在 `-c ` 分隔两个参数的位置，且编码成 %20 不是 +', () => {
    // `options` 在 PostgreSQL 侧按 shell 规则分词，`+` 不是空格 ——
    // `sessionTimeZoneOf()` 踩过一次，这里必须钉住。
    const url = `${BASE}?options=-ctimezone%3DUTC`
    const out = withFixtureSearchPath(url, 'rt_fixture_1_2')
    const options = new URL(out).searchParams.get('options') ?? ''
    expect(options).not.toContain('+')
    expect(options).toBe('-ctimezone=UTC -csearch_path=rt_fixture_1_2')
  })

  test('连接串解析不了时原样返回，让 pg 报它自己的错', () => {
    expect(withFixtureSearchPath('not a url', 'rt_fixture_1_2')).toBe('not a url')
  })
})

describe('fixtureSchemaName', () => {
  test('带 pid 与序号：同一个进程里的多次打开不会撞名', () => {
    expect(fixtureSchemaName(1, 42)).toBe(`${FIXTURE_SCHEMA_PREFIX}_42_1`)
    expect(fixtureSchemaName(2, 42)).toBe(`${FIXTURE_SCHEMA_PREFIX}_42_2`)
    expect(fixtureSchemaName(1, 43)).not.toBe(fixtureSchemaName(1, 42))
  })
})

/** 记录式假连接：只回一行的 `current_schema()` / `search_path`。 */
function fakeConnection(currentSchema: string | null, searchPath: string): FixtureSchemaConnection {
  return {
    async query<R extends object>() {
      return { rows: [{ current_schema: currentSchema, search_path: searchPath }] as R[] }
    },
  }
}

describe('assertFixtureSchema', () => {
  test('两条都对 ⇒ 放行', async () => {
    await expect(
      assertFixtureSchema(fakeConnection('rt_fixture_1_2', 'rt_fixture_1_2'), 'rt_fixture_1_2'),
    ).resolves.toBeUndefined()
  })

  test('current_schema() 不是它 ⇒ 抛（挡「设置没生效 / schema 还没建出来」）', async () => {
    // 实测：`--search_path=rt_probe_a` 在 schema 还没建出来时给 `current_schema() = null`,
    // 设置生效了但建表会落到 public。
    await expect(
      assertFixtureSchema(fakeConnection(null, 'rt_fixture_1_2'), 'rt_fixture_1_2'),
    ).rejects.toThrow(/隔离 schema 没生效/)
    await expect(
      assertFixtureSchema(fakeConnection('public', 'rt_fixture_1_2'), 'rt_fixture_1_2'),
    ).rejects.toThrow(/隔离 schema 没生效/)
  })

  test('search_path 里有 public ⇒ 抛（挡「DROP 往后找到生产表」）', async () => {
    // 这一条是第二次事故的判据：那次 `current_schema()` **正确返回**了夹具 schema,
    // 于是只验第一条的守卫全部通过，`DROP TABLE IF EXISTS runtime_resource`
    // 仍然顺着 search_path 删掉了 public 里那份。
    await expect(
      assertFixtureSchema(fakeConnection('rt_fixture_1_2', 'rt_fixture_1_2, public'), 'rt_fixture_1_2'),
    ).rejects.toThrow(/search_path 里有 public/)
  })

  test('public 在引号里也算（PG 会回 `"public"` 这种写法）', async () => {
    await expect(
      assertFixtureSchema(fakeConnection('rt_fixture_1_2', 'rt_fixture_1_2, "public"'), 'rt_fixture_1_2'),
    ).rejects.toThrow(/search_path 里有 public/)
  })

  test('别的 schema 在列表里无害 —— 只要不在的是 public', async () => {
    // 反过来写「第一项必须是 schema」会挡住「调用方本来就有 search_path」的合法场景,
    // 而那种场景下安全性一点不差。这里钉住「不多管闲事」这一面。
    await expect(
      assertFixtureSchema(
        fakeConnection('rt_fixture_1_2', 'rt_fixture_1_2, reporting, archive'),
        'rt_fixture_1_2',
      ),
    ).resolves.toBeUndefined()
  })

  test('报错文案要点出「拒绝继续」——它必须在 DROP 之前中止', async () => {
    // 文案不是风格：这条错被看到时，人需要立刻判断「有没有已经删了东西」。
    // 所以两条都明确写「拒绝继续」，而不是「建议检查」。
    await expect(
      assertFixtureSchema(fakeConnection('public', 'public'), 'rt_fixture_1_2'),
    ).rejects.toThrow(/拒绝继续/)
  })
})
