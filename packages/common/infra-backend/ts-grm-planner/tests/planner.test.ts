import { describe, expect, test } from 'bun:test'
import {
  DestructivePlanError,
  flywayVersion,
  isManaged,
  nextVersionAfter,
  plan,
  renderFlywayFile,
  slugify,
  summarize,
} from '../backend/planner.ts'
import { PostgresDdlGenerator } from '../backend/ddl/postgres.ts'
import type { Introspector } from '../backend/introspector.ts'
import type { Schema, Table } from '../backend/schema/model.ts'

/**
 * 规划器用例 —— 全部不需要数据库。
 *
 * 判据是「算出什么」，不是「连得上什么」：`plan()` 只依赖两个注入点
 * （`introspector` / `targetSchema`），真库那条路另有集成用例，走 `TS_PG_URL` 才跑。
 */

function table(name: string, columns: ReadonlyArray<[string, string]>, extra: Partial<Table> = {}): Table {
  return {
    name,
    columns: columns.map(([column, type], index) => ({
      name: column,
      type,
      nullable: true,
      length: undefined,
      default: undefined,
      autoIncrement: false,
      ordinal: index + 1,
      comment: undefined,
    })),
    constraints: [],
    indexes: [],
    indexesManaged: false,
    ...extra,
  }
}

/** 固定现状的 introspector：不连库，直接吐给定 schema。 */
function fixed(schema: Schema): Introspector {
  return {
    dialect: 'postgres',
    async introspect() {
      return schema
    },
  }
}

const ddl = new PostgresDdlGenerator()

describe('isManaged：受管范围判据', () => {
  test('全名精确命中，前缀另走一个字段', () => {
    const scope = { tables: ['system_users'], prefixes: ['iot_scada_'] }
    expect(isManaged('system_users', scope)).toBe(true)
    expect(isManaged('iot_scada_asset', scope)).toBe(true)
    expect(isManaged('iot_scada_page_release', scope)).toBe(true)
  })

  test('范围外的表不命中（这正是历史迁移链管的那些）', () => {
    const scope = { tables: ['system_users'], prefixes: ['iot_scada_'] }
    expect(isManaged('iot_device_data', scope)).toBe(false)
    expect(isManaged('flyway_schema_history', scope)).toBe(false)
    expect(isManaged('iot_aggregate_telemetry', scope)).toBe(false)
  })

  test('省略范围 = 全部受管（退化成上游语义，仅适合空库）', () => {
    expect(isManaged('anything', undefined)).toBe(true)
  })

  test('前缀不误伤同前缀的兄弟表', () => {
    const scope = { tables: [], prefixes: ['iot_scada_'] }
    // `iot_scadax` 不该被 `iot_scada_` 命中 —— 前缀以 `_` 结尾，边界是明确的
    expect(isManaged('iot_scadax_state', scope)).toBe(false)
  })

  /**
   * 回归：**全名不是前缀**。
   *
   * 上一版把全名也走 `startsWith`，理由是「运行期动态表会成批出现，逐个列名会漏」。
   * 本仓有一批互为前缀的模型表，于是「管 `iot_device`」静默变成「管 `iot_device*`」——
   * 实测在真库上产出 8 条 `drop table`（`iot_device_data` / `iot_device_command` / …），
   * 而这些表归历史迁移链管、模型里压根没声明。
   *
   * 这条用例钉的是「全名只按全名匹配」。放宽它会先红。
   */
  test('全名列表不做前缀匹配（iot_device 不覆盖 iot_device_data）', () => {
    const scope = { tables: ['iot_device', 'system_users'] }
    expect(isManaged('iot_device', scope)).toBe(true)
    for (const sibling of [
      'iot_device_data',
      'iot_device_command',
      'iot_device_event',
      'iot_device_protocol',
      'iot_device_thing_model',
    ]) {
      expect(isManaged(sibling, scope)).toBe(false)
    }
  })
})

describe('plan：范围外的表不参与 diff', () => {
  test('库里 90 余张历史表不会被判成 drop', async () => {
    // 现状：模型声明的 1 张 + 3 张历史迁移链管的表
    const actual: Schema = {
      tables: [
        table('system_users', [['id', 'bigint']]),
        table('iot_device_data', [['id', 'bigint']]),
        table('iot_aggregate_telemetry', [['sampled_at', 'timestamptz']]),
        table('flyway_schema_history', [['installed_rank', 'integer']]),
      ],
    }
    // 目标：模型只有 1 张
    const target: Schema = { tables: [table('system_users', [['id', 'bigint']])] }

    const result = await plan({
      introspector: fixed(actual),
      targetSchema: async () => target,
      ddl,
      managed: { tables: ['system_users'] },
    })

    // 上游在这里会产出 3 条 drop table；本包必须一条都没有
    expect(result.statements).toEqual([])
    expect(result.diff.destructive).toEqual([])
    expect([...result.ignored].sort()).toEqual([
      'flyway_schema_history',
      'iot_aggregate_telemetry',
      'iot_device_data',
    ])
  })

  test('范围外的表即便模型里也没有，也不产生 SQL', async () => {
    const actual: Schema = { tables: [table('iot_device_data', [['id', 'bigint']])] }
    const result = await plan({
      introspector: fixed(actual),
      targetSchema: async () => ({ tables: [] }),
      ddl,
      managed: { tables: ['system_users'] },
    })
    expect(result.statements).toEqual([])
    expect(result.ignored).toEqual(['iot_device_data'])
  })
})

describe('plan：增量（范围之内）', () => {
  test('缺列 → 生成 add column', async () => {
    const actual: Schema = { tables: [table('system_users', [['id', 'bigint']])] }
    const target: Schema = {
      tables: [table('system_users', [['id', 'bigint'], ['nickname', 'text']])],
    }
    const result = await plan({
      introspector: fixed(actual),
      targetSchema: async () => target,
      ddl,
      managed: { tables: ['system_users'] },
    })
    expect(result.statements).toHaveLength(1)
    expect(result.statements[0]).toContain('add column')
    expect(result.statements[0]).toContain('"nickname"')
    expect(result.diff.destructive).toEqual([])
  })

  test('完全一致 → 无语句', async () => {
    const one: Schema = { tables: [table('system_users', [['id', 'bigint']])] }
    const result = await plan({
      introspector: fixed(one),
      targetSchema: async () => one,
      ddl,
      managed: { tables: ['system_users'] },
    })
    expect(result.statements).toEqual([])
  })
})

describe('plan：破坏性变更默认拒绝', () => {
  const actual: Schema = { tables: [table('system_users', [['id', 'bigint'], ['legacy', 'text']])] }
  const target: Schema = { tables: [table('system_users', [['id', 'bigint']])] }

  test('范围之内删列 → 抛 DestructivePlanError，不产出 SQL', async () => {
    await expect(
      plan({
        introspector: fixed(actual),
        targetSchema: async () => target,
        ddl,
        managed: { tables: ['system_users'] },
      }),
    ).rejects.toBeInstanceOf(DestructivePlanError)
  })

  test("显式 destructive: 'allow' 才放行", async () => {
    const result = await plan({
      introspector: fixed(actual),
      targetSchema: async () => target,
      ddl,
      managed: { tables: ['system_users'] },
      destructive: 'allow',
    })
    expect(result.statements[0]).toContain('drop column')
  })
})

describe("plan：destructive: 'omit' 只交付安全的那部分", () => {
  // 本仓的实际状态：安全增量（ new_user_message.read_status 那种）与
  // 待裁决的模型缺口（iot_connection.settings 那种）同时在。布尔开关在这里两个取值都错。
  const actual: Schema = {
    tables: [
      table('system_users', [['id', 'bigint'], ['legacy', 'text']]),
      table('system_notice', [['id', 'bigint']]),
    ],
  }
  const target: Schema = {
    tables: [
      table('system_users', [['id', 'bigint']]),
      table('system_notice', [['id', 'bigint'], ['publish_status', 'text']]),
    ],
  }

  test('安全的 add column 照常产出，破坏性的 drop column 被摘掉', async () => {
    const result = await plan({
      introspector: fixed(actual),
      targetSchema: async () => target,
      ddl,
      managed: { tables: ['system_users', 'system_notice'] },
      destructive: 'omit',
    })
    expect(result.statements).toHaveLength(1)
    expect(result.statements[0]).toContain('publish_status')
    expect(result.statements.some((s) => s.includes('drop column'))).toBe(false)
    // 摘掉 ≠ 消失：withheld 必须带着它，否则「模型缺了一个列」会变成没人知道的悬案
    expect(result.withheld).toHaveLength(1)
    expect(result.withheld[0]).toMatchObject({
      kind: 'DROP_COLUMN',
      table: 'system_users',
      column: 'legacy',
    })
  })

  test('摘完之后 diff.destructive 为空（不会在别处又被当成破坏性）', async () => {
    const result = await plan({
      introspector: fixed(actual),
      targetSchema: async () => target,
      ddl,
      managed: { tables: ['system_users', 'system_notice'] },
      destructive: 'omit',
    })
    expect(result.diff.destructive).toEqual([])
  })

  test('只剩破坏性变更时产出空语句（调用方据此不写文件）', async () => {
    const result = await plan({
      introspector: fixed({ tables: [table('system_users', [['id', 'bigint'], ['legacy', 'text']])] }),
      targetSchema: async () => ({ tables: [table('system_users', [['id', 'bigint']])] }),
      ddl,
      managed: { tables: ['system_users'] },
      destructive: 'omit',
    })
    expect(result.statements).toEqual([])
    expect(result.withheld).toHaveLength(1)
  })
})

describe('summarize：给 CLI 的一句话', () => {
  /**
   * `ignored` 只承载「读回来了、按 scope 被裁掉」的表。
   * `PostgresIntrospector` 把范围下推到 SQL，正常运行时它是空的 ——
   * 此时**不能**说「跳过 0 张」，那会让人以为 148 张历史表都被检查过。
   */
  test('无差异且未被裁过时不提「跳过」', async () => {
    const result = await plan({
      introspector: fixed({ tables: [table('system_users', [['id', 'bigint']])] }),
      targetSchema: async () => ({ tables: [table('system_users', [['id', 'bigint']])] }),
      ddl,
      managed: { tables: ['system_users'] },
    })
    const text = summarize(result)
    expect(text).toBe('受管范围内无差异')
    expect(text).not.toContain('跳过 0')
  })

  test('真裁过表时才报数（读回来了但不在受管范围）', async () => {
    const result = await plan({
      introspector: fixed({ tables: [table('a', [['id', 'bigint']])] }),
      targetSchema: async () => ({ tables: [] }),
      ddl,
      managed: { tables: ['system_users'] },
    })
    expect(summarize(result)).toContain('跳过 1 张读回后被裁的表')
  })
})

describe('Flyway 产出', () => {
  test('版本号是 YYYYMMDD.HHMMSS', () => {
    expect(flywayVersion(new Date(Date.UTC(2026, 11, 7, 10, 0, 0)))).toBe('20261207.100000')
    expect(flywayVersion(new Date(Date.UTC(2026, 0, 5, 3, 4, 5)))).toBe('20260105.030405')
  })

  test('带序号时追加三位，避免同秒冲突', () => {
    expect(flywayVersion(new Date(Date.UTC(2026, 11, 7, 10, 0, 0)), 2)).toBe('20261207.100000.002')
  })

  test('描述折成 Flyway 认的 slug', () => {
    expect(slugify('runtime plugin')).toBe('runtime_plugin')
    expect(slugify('  添加 运行期 插件  ')).toBe('添加_运行期_插件')
    expect(slugify('')).toBe('migration')
    expect(slugify('--')).toBe('migration')
  })

  test('文件名与正文：语句以分号结尾、带来源注释', async () => {
    const result = await plan({
      introspector: fixed({ tables: [table('system_users', [['id', 'bigint']])] }),
      targetSchema: async () => ({
        tables: [table('system_users', [['id', 'bigint'], ['nickname', 'text']])],
      }),
      ddl,
      managed: { tables: ['system_users'] },
    })
    const file = renderFlywayFile(result, {
      version: '20261207.100000',
      description: 'add nickname',
      generatedAt: new Date(Date.UTC(2026, 11, 7, 10, 0, 0)),
    })
    expect(file.filename).toBe('V20261207.100000__add_nickname.sql')
    expect(file.sql).toContain('ts-grm-planner')
    expect(file.sql.trimEnd().endsWith(';')).toBe(true)
    expect(file.sql).not.toContain(';;')
  })

  test('空结果不产出文件', async () => {
    const same: Schema = { tables: [table('system_users', [['id', 'bigint']])] }
    const result = await plan({
      introspector: fixed(same),
      targetSchema: async () => same,
      ddl,
      managed: { tables: ['system_users'] },
    })
    expect(() => renderFlywayFile(result, { version: '20261207.100000', description: 'noop' })).toThrow()
  })
})

describe('nextVersionAfter：时钟回拨也要排在既有文件之后', () => {
  test('目录不存在时就是给定时间', () => {
    const at = new Date(Date.UTC(2026, 11, 7, 10, 0, 0))
    expect(nextVersionAfter('/nonexistent-dir-for-planner-test', at).getTime()).toBe(at.getTime())
  })
})
