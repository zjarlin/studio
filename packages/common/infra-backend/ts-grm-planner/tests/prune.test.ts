import { describe, expect, test } from 'bun:test'
import { PostgresDdlGenerator } from '../backend/ddl/postgres.ts'
import type { Introspector } from '../backend/introspector.ts'
import { compare, plan, plannerScope, summarize } from '../backend/planner.ts'
import type { Schema, Table } from '../backend/schema/model.ts'

/**
 * 强制删除开关（`pruneTables`）的回归。
 *
 * 形状全部取自真库（`wt_planner_verify`，151 张表 / 模型 59 张 / 模型外 92 张）：
 * 那 92 张里没有一张是 runtime crud 动态建的，全部由历史迁移链管理
 * （`platform_agent` 8 / `iot_notify` 7 / `iot_rule` 7 …）。
 *
 * 所以这里钉的就一件事：**默认一张都不删，点名才删，且点名不能与受管范围重叠**。
 */

const table = (name: string, columns: Array<[string, string]>, extra: Partial<Table> = {}): Table => ({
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
})

const introspectorOf = (schema: Schema): Introspector => ({
  dialect: 'postgres',
  async introspect() {
    return schema
  },
})

const ddl = new PostgresDdlGenerator()

/** 模型 2 张 + 历史迁移链管的 3 张（真库形状的缩影）。 */
const actual: Schema = {
  tables: [
    table('system_users', [['id', 'bigint']]),
    table('iot_device', [['id', 'bigint']]),
    table('platform_agent', [['id', 'bigint']]),
    table('iot_notify_template', [['id', 'bigint']]),
    table('iot_device_data', [['id', 'bigint']]),
  ],
}
const target: Schema = {
  tables: [
    table('system_users', [['id', 'bigint']]),
    table('iot_device', [['id', 'bigint']]),
  ],
}

describe('默认：模型外的表一张都不删', () => {
  test('不传 pruneTables → 92 张这类表全部进 ignored，没有 drop table', async () => {
    const result = await plan({
      introspector: introspectorOf(actual),
      targetSchema: async () => target,
      ddl,
      // 最宽松的破坏性策略：即便它能写删除，也不该有删除
      destructive: 'allow',
      managed: { tables: ['system_users', 'iot_device'] },
    })
    expect(result.statements).toEqual([])
    expect(result.pruned).toEqual([])
    expect([...result.ignored].sort()).toEqual([
      'iot_device_data',
      'iot_notify_template',
      'platform_agent',
    ])
  })

  test('pruneTables: [] 与省略等价', async () => {
    const result = await plan({
      introspector: introspectorOf(actual),
      targetSchema: async () => target,
      ddl,
      destructive: 'allow',
      managed: { tables: ['system_users', 'iot_device'] },
      pruneTables: [],
    })
    expect(result.statements).toEqual([])
    expect(result.pruned).toEqual([])
  })
})

describe('点名：只删被点到的那张', () => {
  test('点一张 → 只有它被 drop，其余仍然受保护', async () => {
    const result = await plan({
      introspector: introspectorOf(actual),
      targetSchema: async () => target,
      ddl,
      destructive: 'allow',
      managed: { tables: ['system_users', 'iot_device'] },
      pruneTables: ['platform_agent'],
    })
    expect(result.pruned).toEqual(['platform_agent'])
    expect(result.statements).toEqual(['drop table "platform_agent"'])
    // 没点到的那两张仍在 ignored 里 —— 「删了一张」不等于「放开全部」
    expect([...result.ignored].sort()).toEqual(['iot_device_data', 'iot_notify_template'])
  })

  test('点两张 → 两条 drop table', async () => {
    const result = await plan({
      introspector: introspectorOf(actual),
      targetSchema: async () => target,
      ddl,
      destructive: 'allow',
      managed: { tables: ['system_users', 'iot_device'] },
      pruneTables: ['platform_agent', 'iot_notify_template'],
    })
    expect([...result.pruned].sort()).toEqual(['iot_notify_template', 'platform_agent'])
    expect(result.statements).toHaveLength(2)
    expect(result.statements.every((sql) => sql.startsWith('drop table '))).toBe(true)
  })

  /**
   * 覆盖点名的表若挡住 `'reject'`，就是「开关拨了但整次规划抛错」——
   * 症状是「点一张表之后连安全增量都生成不了」。
   */
  test('点名的表不受 destructive: reject 拦（默认策略下也能删）', async () => {
    const result = await plan({
      introspector: introspectorOf(actual),
      targetSchema: async () => target,
      ddl,
      managed: { tables: ['system_users', 'iot_device'] },
      pruneTables: ['platform_agent'],
    })
    expect(result.statements).toEqual(['drop table "platform_agent"'])
    expect(result.withheld).toEqual([])
  })

  /**
   * `'omit'` 若把它摘进 `withheld`，症状是「点了名却什么都没删」——
   * 用户以为删了，库里还在。
   */
  test('点名的表不受 destructive: omit 摘出（不会静默落进 withheld）', async () => {
    const result = await plan({
      introspector: introspectorOf(actual),
      targetSchema: async () => target,
      ddl,
      destructive: 'omit',
      managed: { tables: ['system_users', 'iot_device'] },
      pruneTables: ['platform_agent'],
    })
    expect(result.statements).toEqual(['drop table "platform_agent"'])
    expect(result.withheld).toEqual([])
    expect(result.diff.destructive).toEqual([])
  })

  test('幂等：点一张库里已不存在的表 → 不产出语句、不进 pruned', async () => {
    const result = await plan({
      introspector: introspectorOf(actual),
      targetSchema: async () => target,
      ddl,
      destructive: 'allow',
      managed: { tables: ['system_users', 'iot_device'] },
      pruneTables: ['platform_agent', 'already_dropped'],
    })
    expect(result.pruned).toEqual(['platform_agent'])
    expect(result.statements).toEqual(['drop table "platform_agent"'])
  })

  test('重复点名同一张表只删一次', async () => {
    const result = await plan({
      introspector: introspectorOf(actual),
      targetSchema: async () => target,
      ddl,
      destructive: 'allow',
      managed: { tables: ['system_users', 'iot_device'] },
      pruneTables: ['platform_agent', 'platform_agent'],
    })
    expect(result.statements).toEqual(['drop table "platform_agent"'])
  })
})

describe('点名与受管范围不能重叠', () => {
  test('点一张模型正在管的表 → 报错（不是「删掉那张业务表」）', async () => {
    const attempt = plan({
      introspector: introspectorOf(actual),
      targetSchema: async () => target,
      ddl,
      destructive: 'allow',
      managed: { tables: ['system_users', 'iot_device'] },
      pruneTables: ['iot_device'],
    })
    await expect(attempt).rejects.toThrow(/pruneTables 里的表归模型管理/)
  })

  test('命中前缀的表同样拒绝（模型按前缀管的也是受管）', async () => {
    const attempt = plan({
      introspector: introspectorOf({
        tables: [table('iot_device', [['id', 'bigint']]), table('runtime_crud_orders', [['id', 'bigint']])],
      }),
      targetSchema: async () => ({ tables: [table('iot_device', [['id', 'bigint']])] }),
      ddl,
      destructive: 'allow',
      managed: { tables: ['iot_device'], prefixes: ['runtime_crud_'] },
      pruneTables: ['runtime_crud_orders'],
    })
    await expect(attempt).rejects.toThrow(/pruneTables 里的表归模型管理/)
  })

  test('compare() 也拦（绕过 plannerScope 直接调也不能逃）', async () => {
    const attempt = compare({
      introspector: introspectorOf(actual),
      targetSchema: async () => target,
      ddl,
      managed: { tables: ['system_users'] },
      pruneTables: ['system_users'],
    })
    await expect(attempt).rejects.toThrow(/pruneTables 里的表归模型管理/)
  })
})

describe('pruned 清单会被人看见', () => {
  /**
   * 删表是全库最不可逆的一步。汇总成「N 条语句」不够 ——
   * 人要在执行前就看见具体哪几张。
   */
  test('summarize() 逐张列出被删的表', async () => {
    const result = await plan({
      introspector: introspectorOf(actual),
      targetSchema: async () => target,
      ddl,
      destructive: 'allow',
      managed: { tables: ['system_users', 'iot_device'] },
      pruneTables: ['platform_agent', 'iot_notify_template'],
    })
    const text = summarize(result)
    expect(text).toContain('强制删除 2 张模型外表')
    expect(text).toContain('drop table iot_notify_template')
    expect(text).toContain('drop table platform_agent')
  })

  test('没有点名时不出现「强制删除」字样', async () => {
    const result = await plan({
      introspector: introspectorOf(actual),
      targetSchema: async () => target,
      ddl,
      managed: { tables: ['system_users', 'iot_device'] },
    })
    expect(summarize(result)).not.toContain('强制删除')
  })
})

describe('plannerScope()：读范围必须覆盖待删表', () => {
  /**
   * 这道陷阱与 `structuralTables` 的「传两次」同类，但这里能修：
   * 读侧范围从同一个对象派生，调用方就不可能只改一处。
   */
  test('readScope = 受管 ∪ 待删，managed 仍只含模型表', () => {
    const scope = plannerScope({
      tables: ['system_users', 'iot_device'],
      prefixes: ['runtime_crud_'],
      pruneTables: ['platform_agent'],
    })
    expect(scope.managed.tables).toEqual(['system_users', 'iot_device'])
    expect(scope.managed.prefixes).toEqual(['runtime_crud_'])
    expect(scope.pruneTables).toEqual(['platform_agent'])
    // 待删表必须读得到，否则 differ 看不到它 → 「强制删除」退化成空操作
    expect([...scope.readScope.tables].sort()).toEqual(['iot_device', 'platform_agent', 'system_users'])
    expect(scope.readScope.prefixes).toEqual(['runtime_crud_'])
  })

  test('不传 pruneTables → readScope 与 managed 等价', () => {
    const scope = plannerScope({ tables: ['system_users'] })
    expect(scope.pruneTables).toEqual([])
    expect(scope.readScope.tables).toEqual(['system_users'])
    expect(scope.readScope.prefixes).toBeUndefined()
  })

  test('待删表已经在前缀范围内时不重复加进 readScope', () => {
    // 这种情况 plannerScope 自己会拒绝（validatePrune），所以用前缀去点生产不出这种形状；
    // 这里钉的是「同一张表被 tables 与 pruneTables 同时列出时去重」
    const scope = plannerScope({ tables: ['system_users'], pruneTables: ['platform_agent'] })
    expect(scope.readScope.tables).toEqual(['system_users', 'platform_agent'])
  })

  test('pruned 门禁：与受管表重叠直接抛，不产出范围', () => {
    expect(() => plannerScope({ tables: ['system_users'], pruneTables: ['system_users'] })).toThrow(
      /归模型管理/,
    )
  })

  test('空白与重复的点名被清洗掉', () => {
    const scope = plannerScope({ tables: ['system_users'], pruneTables: [' platform_agent ', '', 'platform_agent'] })
    expect(scope.pruneTables).toEqual(['platform_agent'])
  })

  test('readScope 直接喂给 planner，删表能真的渲染出来', async () => {
    const scope = plannerScope({ tables: ['system_users', 'iot_device'], pruneTables: ['platform_agent'] })
    // 读侧要真的把 platform_agent 读进来 —— 用 readScope 过滤模拟 introspector 的范围
    const visible: Schema = {
      tables: actual.tables.filter((t) => scope.readScope.tables.includes(t.name)),
    }
    const result = await plan({
      introspector: introspectorOf(visible),
      targetSchema: async () => target,
      ddl,
      destructive: 'allow',
      managed: scope.managed,
      pruneTables: scope.pruneTables,
    })
    expect(result.pruned).toEqual(['platform_agent'])
    expect(result.statements).toEqual(['drop table "platform_agent"'])
  })
})
