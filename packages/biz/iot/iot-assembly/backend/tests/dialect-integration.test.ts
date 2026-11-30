import { describe, expect, test } from 'bun:test'
import type { Db } from '@zjarlin/grm-db/backend'
import { postgresDriver } from '@zjarlin/grm-db/postgres'
import { pruneAggregates } from '../runtime/retention.ts'
import { AssemblyViewService } from '../service/assembly-view-service.ts'
import { ComponentCatalogService } from '../service/component-catalog-service.ts'
import { TelemetryQueryService } from '../service/telemetry-query-service.ts'
import { dialectOf } from '../sql.ts'
import {
  iotDialectPgUrl,
  openDialectPostgres,
  openDialectSqlite,
  type DialectDatabase,
} from './support/dialect.ts'

/**
 * 同一组用例跑在两种方言上。
 *
 * 断言的是**结果**而不是 SQL 文本：文本断言在 SQLite 上全绿、到 PG 上仍是
 * `syntax error at or near "?"`，而那正是这套用例要挡住的失效方式。
 * PG 套件由 `TS_IOT_DIALECT_PG_URL` 单独门控（必须用专用库，夹具会建/删表）。
 */
const pgUrl = iotDialectPgUrl()
const suites = [
  { name: 'sql.js', open: openDialectSqlite, skip: false },
  {
    name: 'PostgreSQL',
    open: () => openDialectPostgres(pgUrl!, postgresDriver),
    skip: pgUrl === undefined,
  },
] as const

const NOW = Date.UTC(2026, 10, 28, 12)
const DAY = 24 * 60 * 60 * 1000

interface Harness {
  readonly fixture: DialectDatabase
  readonly name: string
}

/** 每个用例开一份新库：种子数据不同，复用会互相污染。 */
async function withHarness(open: () => Promise<DialectDatabase>, name: string, run: (h: Harness) => Promise<void>) {
  const fixture = await open()
  try {
    await run({ fixture, name })
  } finally {
    await fixture.dispose()
  }
}

/** 装配视图的租户校验所用的最小数据：一台设备 + 一个图节点。 */
async function seedNode(h: Harness): Promise<void> {
  const { fixture } = h
  const d = dialectOf(fixture.db)
  await fixture.exec(
    `INSERT INTO iot_node(id, kind, source_type, source_id, tenant_id, archived) VALUES (?,?,?,?,?,?)`,
    [d.id('10'), 'DEVICE', 'iot_device', d.id('100'), 7, d.bool(false)],
  )
  await fixture.exec(`INSERT INTO iot_device(id, tenant_id, deleted) VALUES (?,?,0)`, [d.id('100'), 7])
}

/** 两个组件：一个当前租户、一个别租户；关键词只命中前者。 */
async function seedCatalog(h: Harness): Promise<void> {
  await seedNode(h)
  const { fixture } = h
  const d = dialectOf(fixture.db)
  const protocol = JSON.stringify({ driverId: 'plc4x:s7', protocolCode: 'modbus', properties: [] })
  for (const row of [
    ['200', 'modbus-temp', '温度采集', 7, false],
    ['201', 'modbus-level', '液位采集', 8, false],
    ['202', 's7-flow', '旧流量组件', 7, true],
    // 标题里带字面 `%` / `_`：用来验证关键词转义（否则它们会被当通配符）。
    ['203', 's7-rate', '100%_流量', 7, false],
  ] as const) {
    await fixture.exec(
      `INSERT INTO iot_node(id, kind, source_type, source_id, tenant_id, archived) VALUES (?,?,?,?,?,?)`,
      [d.id(row[0]), 'COMPONENT_DEFINITION', null, null, row[3], d.bool(row[4])],
    )
    await fixture.exec(
      `INSERT INTO iot_component_catalog(id, component_key, title, protocol_configuration) `
      + `VALUES (?,?,?,${d.jsonParam()})`,
      [d.id(row[0]), row[1], row[2], protocol],
    )
  }
}

/** 两条同点位遥测 + 一条异点位，覆盖时间窗与 propertyId 过滤。 */
async function seedTelemetry(h: Harness): Promise<void> {
  await seedNode(h)
  const { fixture } = h
  const d = dialectOf(fixture.db)
  const value = d.jsonParam()
  const rows = [
    [NOW - 10 * 60_000, 'p1', '1.5'],
    [NOW - 5 * 60_000, 'p1', '2.5'],
    [NOW - 4 * 60_000, 'p2', '9.5'],
  ] as const
  for (const [at, key, raw] of rows) {
    await fixture.exec(
      `INSERT INTO iot_aggregate_telemetry(sampled_at, property_id, device_node_id, `
      + `configuration_revision, identifier, value, raw_value, quality, source_time, error, tenant_id) `
      + `VALUES (?,?,?,?,?,${value},${value},?,?,?,?)`,
      [
        d.timeValue(at), d.id(key === 'p2' ? '2' : '1'), d.id('10'), '5', key,
        raw, raw, 'OK', d.timeValue(at), null, 7,
      ],
    )
  }
}

/**
 * 不依赖任何数据库的适配器用例：PG 套件默认跳过时，`$n` 改写也要有覆盖，
 * 否则「改坏了 PG 分支」在本地永远是绿的。
 */
describe('SQL 方言适配器（无数据库）', () => {
  const fake = (dialect: 'postgres' | 'sqlite', placeholder: 'numbered' | 'positional') =>
    dialectOf({ connection: () => ({ dialect, placeholder }) as unknown as Db['connection'] })

  test('PG 按出现顺序生成 $n，且不改写单引号里的问号', () => {
    const d = fake('postgres', 'numbered')
    expect(d.sql(`SELECT 'when? ' AS literal, ? AS a, ? AS b`))
      .toBe(`SELECT 'when? ' AS literal, $1 AS a, $2 AS b`)
    expect(d.jsonParam()).toBe('?::jsonb')
    expect(d.digestExpr('?')).toBe('md5(?::jsonb::text)')
    expect(d.completedAtExpr()).toBe('now()')
    expect(d.completedAtParams(123)).toEqual([])
  })

  test('SQLite 保留 ? 占位符，bool/时间/完成时间走参数', () => {
    const d = fake('sqlite', 'positional')
    expect(d.sql(`SELECT 'when? ' AS literal, ? AS a, ? AS b`))
      .toBe(`SELECT 'when? ' AS literal, ? AS a, ? AS b`)
    expect(d.bool(true)).toBe(1)
    expect(d.timeValue(NOW)).toBe(NOW)
    expect(d.jsonParam()).toBe('?')
    expect(d.digestExpr('?')).toBe('?')
    expect(d.completedAtExpr()).toBe('?')
    expect(d.completedAtParams(123)).toEqual([123])
  })

  test('idEquals：PG 用原生 bigint 参数走索引，SQLite 保留 CAST；非十进制走恒假', () => {
    const pg = fake('postgres', 'numbered')
    const sqlite = fake('sqlite', 'positional')
    const bPg = pg.bindings()
    const bSqlite = sqlite.bindings()
    expect(pg.idEquals('t.device_node_id', '10', bPg)).toBe('t.device_node_id = $1::bigint')
    expect(sqlite.idEquals('t.device_node_id', '10', bSqlite)).toBe('CAST(t.device_node_id AS TEXT) = ?')
    expect(bPg.bindings).toEqual(['10'])
    expect(bSqlite.bindings).toEqual(['10'])
    // 非十进制值不产生占位符：PG 的 ::bigint 会抛 invalid input syntax。
    const bPg2 = pg.bindings()
    expect(pg.idEquals('t.id', 'abc', bPg2)).toBe('1 = 0')
    expect(bPg2.bindings).toEqual([])

    // sql() 模板风格（worker / 操作记录）共用同一口径。
    expect(pg.sql(`WHERE ${pg.idEqualsParam('id')}`)).toBe('WHERE id = $1::bigint')
    expect(sqlite.sql(`WHERE ${sqlite.idEqualsParam('id')}`)).toBe('WHERE CAST(id AS TEXT) = ?')
  })
})

for (const suite of suites) {
  const describeSuite = suite.skip ? describe.skip : describe

  describeSuite(`装配域双方言集成：${suite.name}`, () => {
    test('占位符改写跳过字符串字面量，bool/时间/雪花号都走同一适配器', async () => {
      await withHarness(suite.open, suite.name, async ({ fixture }) => {
        const d = dialectOf(fixture.db)
        const statement = d.sql(`SELECT 'a?b' AS literal, ? AS arg`)
        if (d.isSqlite) {
          expect(statement).toBe(`SELECT 'a?b' AS literal, ? AS arg`)
        } else {
          expect(statement).toBe(`SELECT 'a?b' AS literal, $1 AS arg`)
        }
        expect(d.bool(true)).toBe(d.isSqlite ? 1 : true)
        expect(typeof d.timeValue(NOW)).toBe(d.isSqlite ? 'number' : 'string')
        expect(d.id('9223372036854775807')).toBe('9223372036854775807')

        const b = d.bindings()
        expect([b.add('a'), b.add('b')]).toEqual(d.isSqlite ? ['?', '?'] : ['$1', '$2'])
        expect(b.bindings).toEqual(['a', 'b'])
      })
    })

    test('ownerNodeId：租户与归档判定在两种方言上一致', async () => {
      await withHarness(suite.open, suite.name, async ({ fixture }) => {
        await seedNode({ fixture, name: suite.name })
        const views = new AssemblyViewService(fixture.db)
        expect(await views.ownerNodeId('device', '100', 7)).toBe('10')
        await expect(views.ownerNodeId('device', '100', 8)).rejects.toThrow('设备或产品不属于当前租户')
        await expect(views.ownerNodeId('device', '999', 7)).rejects.toThrow('设备或产品不属于当前租户')
      })
    })

    test('组件关键词查询：LOWER/LIKE、CAST、archived 与租户隔离都成立', async () => {
      await withHarness(suite.open, suite.name, async ({ fixture }) => {
        await seedCatalog({ fixture, name: suite.name })
        const catalog = new ComponentCatalogService(fixture.db)
        expect((await catalog.list('temp', 7)).map((row) => row.key)).toEqual(['modbus-temp'])
        expect((await catalog.list(null, 7)).map((row) => row.key)).toEqual(['s7-rate', 'modbus-temp'])
        expect(await catalog.list('temp', 8)).toEqual([])
        // `%` 与 `_` 是字面量：不转义的话 '100%_' 会命中全部四行。
        expect((await catalog.list('100%_', 7)).map((row) => row.key)).toEqual(['s7-rate'])
        expect((await catalog.list('%', 7)).map((row) => row.key)).toEqual(['s7-rate'])
        expect((await catalog.list('_', 7)).map((row) => row.key)).toEqual(['s7-rate'])
      })
    })

    test('遥测历史：时间窗、propertyId、LIMIT 在两种方言上给出同一批观测', async () => {
      await withHarness(suite.open, suite.name, async ({ fixture }) => {
        await seedTelemetry({ fixture, name: suite.name })
        const views = new AssemblyViewService(fixture.db)
        const telemetry = new TelemetryQueryService(fixture.db, views)
        const rows = await telemetry.history('device', '100', 7, {
          from: new Date(NOW - 60 * 60_000).toISOString(),
          to: new Date(NOW).toISOString(),
          propertyId: '1',
          limit: 10,
        })
        expect(rows.map((row) => row.sample.key)).toEqual(['p1', 'p1'])
        // Kotlin 契约是 `ORDER BY sampled_at DESC`：最新样本在前。
        expect(rows.map((row) => row.sample.value)).toEqual([2.5, 1.5])
        expect(rows[0]?.sampledAt).toBe(new Date(NOW - 5 * 60_000).toISOString())
      })
    })

    test('保留期清理：同一截止时间在两种方言上删同一批 outbox', async () => {
      await withHarness(suite.open, suite.name, async ({ fixture }) => {
        const d = dialectOf(fixture.db)
        for (const daysAgo of [1, 200]) {
          await fixture.exec(
            `INSERT INTO iot_alarm_event_outbox(tenant_id, event_type, payload, created_at) `
            + `VALUES (?,?,${d.jsonParam()},?)`,
            [7, 'ALARM', '{"level":"high"}', d.timeValue(NOW - daysAgo * DAY)],
          )
        }
        expect(await pruneAggregates(fixture.db, 180, NOW)).toBe(1)
        const rows = await fixture.db.query<{ readonly n: unknown }>(
          d.sql(`SELECT COUNT(*) AS n FROM iot_alarm_event_outbox`),
        )
        expect(Number(rows.rows[0]?.n)).toBe(1)
      })
    })
  })
}
