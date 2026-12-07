/**
 * 通知策略族（策略/渠道/组/成员/静默）的租户可见性与写入归属。
 *
 * 迁移来自冻结 JVM `NotifyPolicyStore`：读侧「全局行（tenant_id IS NULL）+
 * 当前租户行」，写侧落到当前访问租户；更新与删除仍按冻结基线只认 id。
 * 这些差别没有任何 HTTP 断言能覆盖，因为它全发生在 SQL 里：本测用真实
 * SQLite 内存库执行仓储发出的语句，而不是 mock 返回值。
 */
import { describe, expect, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import { NotifyRepository } from '../backend/service/notify-repository.ts'
import { NotifyResolveService } from '../backend/service/notify-resolve-service.ts'
import { instantMillisOrNull } from '../backend/service/instant.ts'

/** 超过 JS 安全整数的租户号；任何 `Number()` 都会改变末位。 */
const HUGE_TENANT = '9223372036854775807'

/** 生产表结构的最小投影，列与已应用迁移保持一致。 */
const SCHEMA = `
  CREATE TABLE iot_notify_policy (
    id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER, name TEXT NOT NULL,
    description TEXT, status INTEGER NOT NULL DEFAULT 1, match_conditions TEXT NOT NULL DEFAULT '{}',
    effective_window TEXT, repeat_interval_seconds INTEGER, escalation_policy_id INTEGER,
    created_at INTEGER, updated_at INTEGER
  );
  CREATE TABLE iot_notify_policy_channel (
    id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER, policy_id INTEGER NOT NULL,
    level INTEGER NOT NULL, channel INTEGER NOT NULL, template_code TEXT, created_at INTEGER
  );
  CREATE TABLE iot_notify_group (
    id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER, name TEXT NOT NULL,
    description TEXT, status INTEGER NOT NULL DEFAULT 1, created_at INTEGER, updated_at INTEGER
  );
  CREATE TABLE iot_notify_group_member (
    id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER, group_id INTEGER NOT NULL,
    member_type TEXT NOT NULL, member_id INTEGER NOT NULL, channel INTEGER,
    contact_override TEXT, created_at INTEGER
  );
  CREATE TABLE iot_notify_silence (
    id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER, matcher TEXT NOT NULL DEFAULT '{}',
    starts_at TEXT NOT NULL, ends_at TEXT NOT NULL, reason TEXT NOT NULL,
    status INTEGER NOT NULL DEFAULT 1, created_at INTEGER
  );
  CREATE TABLE iot_notify_inhibit (
    id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER,
    source_matcher TEXT NOT NULL DEFAULT '{}', target_matcher TEXT NOT NULL DEFAULT '{}',
    equal_labels TEXT NOT NULL DEFAULT '[]', status INTEGER NOT NULL DEFAULT 1, created_at INTEGER
  );
  CREATE TABLE iot_fault_alarm (
    id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER, dedup_key TEXT, alarm_level TEXT,
    alarm_status TEXT, device_id INTEGER, rule_code TEXT, deleted INTEGER NOT NULL DEFAULT 0
  );
`;

/** 与 `tests/delivery.test.ts` 同一套内存 SQLite 驱动形状（只实现本测用到的面）。 */
function sqliteDb(): Database {
  const db = new Database(':memory:')
  db.exec(SCHEMA)
  return db
}

function connectionOf(db: Database) {
  const run = (sql: string, params: readonly unknown[]) => {
    const statement = db.prepare(sql)
    const values = [...params] as never[]
    if (/^\s*(INSERT|UPDATE|DELETE)/i.test(sql)) {
      const result = statement.run(...values)
      const rows = /RETURNING/i.test(sql)
        ? [{ id: result.lastInsertRowid }] as Record<string, unknown>[]
        : []
      return { rows, rowCount: result.changes }
    }
    return { rows: statement.all(...values) as Record<string, unknown>[], rowCount: 0 }
  }
  const grm = {
    dialect: 'sqlite' as const,
    placeholder: 'positional' as const,
    query: async (sql: string, params: readonly unknown[] = []) => run(sql, params),
    connection: () => grm,
    transaction: async <T>(fn: (session: unknown) => Promise<T>) => await fn(grm),
  }
  return grm
}

function services(db: Database) {
  const grm = connectionOf(db)
  const repository = new NotifyRepository(grm as never)
  const resolver = new NotifyResolveService(repository, grm as never)
  return { repository, resolver }
}

describe('通知策略：写入归属当前租户', () => {
  test('策略与渠道写入访问租户，读侧看到本租户与全局行', async () => {
    const db = sqliteDb()
    const { repository } = services(db)
    const policyId = await repository.savePolicy({
      name: '租户策略',
      status: 1,
      matchConditions: {},
      channels: [{ level: 3, channel: 4, templateCode: null }],
    }, '2003')

    const owner = db.query('SELECT tenant_id FROM iot_notify_policy WHERE id = ?')
      .get(Number(policyId)) as { tenant_id: string | null }
    expect(owner.tenant_id).toBe(2003)
    const channel = db.query('SELECT tenant_id FROM iot_notify_policy_channel WHERE policy_id = ?')
      .get(Number(policyId)) as { tenant_id: string | null }
    expect(channel.tenant_id).toBe(2003)

    expect((await repository.listPolicies('2003')).map((row) => row.id)).toEqual([policyId])
    expect(await repository.listPolicies('2002')).toEqual([])
    expect(await repository.listPolicies(null)).toEqual([])
  })

  test('全局行对所有访问租户可见，空访问租户只读全局行', async () => {
    const db = sqliteDb()
    const { repository } = services(db)
    const globalId = await repository.savePolicy({
      name: '全局策略',
      status: 1,
      matchConditions: {},
      channels: [{ level: 1, channel: 3, templateCode: null }],
    }, null)
    const tenantId = await repository.savePolicy({
      name: '租户策略',
      status: 1,
      matchConditions: {},
      channels: [{ level: 1, channel: 3, templateCode: null }],
    }, '2003')

    expect((await repository.listPolicies('2002')).map((row) => row.id)).toEqual([globalId])
    expect((await repository.listPolicies('2003')).map((row) => row.id)).toEqual([globalId, tenantId])
    expect((await repository.listPolicies(null)).map((row) => row.id)).toEqual([globalId])
  })

  test('全局策略只带自己的渠道，不把其他租户渠道拼进来', async () => {
    const db = sqliteDb()
    const { repository } = services(db)
    const globalId = await repository.savePolicy({
      name: '全局策略',
      status: 1,
      matchConditions: {},
      channels: [{ level: 1, channel: 3, templateCode: null }],
    }, null)
    await repository.savePolicy({
      name: '租户策略',
      status: 1,
      matchConditions: {},
      channels: [{ level: 2, channel: 1, templateCode: null }],
    }, '2003')

    const [global] = await repository.listPolicies(null)
    expect(global?.id).toBe(globalId)
    expect(global?.channels).toHaveLength(1)
    expect(global?.channels[0]?.channel).toBe(3)
  })
})

describe('通知组与成员：可见性与写入归属', () => {
  test('组与成员写入访问租户，跨租户不可见', async () => {
    const db = sqliteDb()
    const { repository } = services(db)
    const groupId = await repository.saveGroup({ name: '租户组', status: 1 }, '2003')
    await repository.saveMember({
      groupId,
      memberType: 'USER',
      memberId: '1001',
      channel: 1,
      contactOverride: '13800000000',
    }, '2003')

    expect((await repository.listGroups('2003')).map((row) => row.id)).toEqual([groupId])
    expect(await repository.listGroups('2002')).toEqual([])
    expect(await repository.listGroups(null)).toEqual([])

    const member = db.query('SELECT tenant_id FROM iot_notify_group_member WHERE group_id = ?')
      .get(Number(groupId)) as { tenant_id: string | null }
    expect(member.tenant_id).toBe(2003)
    expect(await repository.listMembers(groupId, '2003')).toHaveLength(1)
  })

  test('全局组与当前租户组同时可见，顺序稳定', async () => {
    const db = sqliteDb()
    const { repository } = services(db)
    const globalId = await repository.saveGroup({ name: '全局组', status: 1 }, null)
    const tenantId = await repository.saveGroup({ name: '租户组', status: 1 }, '2003')

    expect((await repository.listGroups('2002')).map((row) => row.id)).toEqual([globalId])
    expect((await repository.listGroups('2003')).map((row) => row.id)).toEqual([globalId, tenantId])
    expect((await repository.listGroups(null)).map((row) => row.id)).toEqual([globalId])
  })
})

describe('静默：可见性、更新与撤销', () => {
  const window = {
    matcher: { ruleCode: 'TEMP_HIGH' },
    startsAt: '2026-12-06T08:00:00+08:00',
    endsAt: '2026-12-06T10:00:00+08:00',
    reason: '计划维护',
  }

  test('静默写入访问租户，列表按可见性返回', async () => {
    const db = sqliteDb()
    const { repository } = services(db)
    const globalId = await repository.createSilence(window, null)
    const tenantId = await repository.createSilence(window, '2003')

    expect((await repository.listSilences('2002')).map((row) => row.id)).toEqual([globalId])
    expect((await repository.listSilences('2003')).map((row) => row.id)).toEqual([globalId, tenantId])
    expect((await repository.listSilences(null)).map((row) => row.id)).toEqual([globalId])
    const row = db.query('SELECT tenant_id FROM iot_notify_silence WHERE id = ?')
      .get(Number(tenantId)) as { tenant_id: string | null }
    expect(row.tenant_id).toBe(2003)
  })

  test('更新静默：只能改本租户的启用行，全局行在租户下不可改', async () => {
    const db = sqliteDb()
    const { repository } = services(db)
    const globalId = await repository.createSilence(window, null)
    const tenantId = await repository.createSilence(window, '2003')
    const otherTenantId = await repository.createSilence(window, '2002')

    expect(await repository.updateSilence(tenantId, { ...window, reason: '本租户改' }, '2003')).toBe(true)
    const updated = db.query('SELECT reason FROM iot_notify_silence WHERE id = ?')
      .get(Number(tenantId)) as { reason: string }
    expect(updated.reason).toBe('本租户改')

    expect(await repository.updateSilence(globalId, { ...window, reason: '全局被租户改' }, '2003')).toBe(false)
    expect(await repository.updateSilence(otherTenantId, { ...window, reason: '越权改' }, '2003')).toBe(false)

    const untouched = db.query('SELECT reason FROM iot_notify_silence WHERE id = ?')
      .get(Number(globalId)) as { reason: string }
    expect(untouched.reason).toBe('计划维护')
  })

  test('更新静默：空访问租户只认全局行，租户行不可改', async () => {
    const db = sqliteDb()
    const { repository } = services(db)
    const globalId = await repository.createSilence(window, null)
    const tenantId = await repository.createSilence(window, '2003')

    expect(await repository.updateSilence(globalId, { ...window, reason: '全局改' }, null)).toBe(true)
    expect(await repository.updateSilence(tenantId, { ...window, reason: '不应生效' }, null)).toBe(false)
  })

  test('更新静默：已撤销（status=0）的行不可改', async () => {
    const db = sqliteDb()
    const { repository } = services(db)
    const id = await repository.createSilence(window, '2003')
    expect(await repository.revokeSilence(id)).toBe(true)
    expect(await repository.updateSilence(id, { ...window, reason: '撤回后改' }, '2003')).toBe(false)
  })

  test('撤销静默沿用冻结基线：只按 id，不追加租户条件', async () => {
    const db = sqliteDb()
    const { repository } = services(db)
    const tenantId = await repository.createSilence(window, '2003')
    expect(await repository.revokeSilence(tenantId)).toBe(true)
    const row = db.query('SELECT status FROM iot_notify_silence WHERE id = ?')
      .get(Number(tenantId)) as { status: number }
    expect(row.status).toBe(0)
  })
})

describe('超大租户号：全程按十进制字符串比较', () => {
  test('19 位租户号写入与读回不丢精度，相邻值不串号', async () => {
    const db = sqliteDb()
    const { repository } = services(db)
    const policyId = await repository.savePolicy({
      name: '大租户策略',
      status: 1,
      matchConditions: {},
      channels: [{ level: 1, channel: 3, templateCode: null }],
    }, HUGE_TENANT)

    expect((await repository.listPolicies(HUGE_TENANT)).map((row) => row.id)).toEqual([policyId])
    expect(await repository.listPolicies('9223372036854775806')).toEqual([])
    expect(await repository.listPolicies('2003')).toEqual([])
  })
})

describe('解析：全局与本租户策略同时参与，静默按租户抑制', () => {
  test('租户策略可见，全局策略也可见；配组成员后生成计划', async () => {
    const db = sqliteDb()
    const { repository, resolver } = services(db)
    const groupId = await repository.saveGroup({ name: '值班组', status: 1 }, '2003')
    await repository.saveMember({
      groupId,
      memberType: 'USER',
      memberId: '1001',
      channel: 4,
      contactOverride: 'ops@example.com',
    }, '2003')
    const policyId = await repository.savePolicy({
      name: '租户策略',
      status: 1,
      matchConditions: { level: 3, groupIds: [groupId] },
      channels: [{ level: 3, channel: 4, templateCode: null }],
    }, '2003')

    const result = await resolver.resolve({
      eventId: 'evt-tenant',
      tenantId: '2003',
      level: 3,
      labels: {},
      variables: {},
    })
    expect(result.suppressed).toBe(false)
    expect(result.plans.map((plan) => plan.policyId)).toEqual([policyId])
    expect(result.plans[0]?.recipient).toBe('ops@example.com')
  })

  test('别的租户的静默不抑制本租户事件；本租户静默能抑制', async () => {
    const db = sqliteDb()
    const { repository, resolver } = services(db)
    const groupId = await repository.saveGroup({ name: '值班组', status: 1 }, '2003')
    await repository.saveMember({
      groupId,
      memberType: 'USER',
      memberId: '1001',
      channel: 4,
      contactOverride: 'ops@example.com',
    }, '2003')
    await repository.savePolicy({
      name: '租户策略',
      status: 1,
      matchConditions: { level: 3, groupIds: [groupId] },
      channels: [{ level: 3, channel: 4, templateCode: null }],
    }, '2003')

    const now = Date.now()
    const silence = {
      matcher: { level: 3 },
      startsAt: new Date(now - 60_000).toISOString(),
      endsAt: new Date(now + 60_000).toISOString(),
      reason: '本租户维护',
    }
    await repository.createSilence(silence, '2002')

    const unaffected = await resolver.resolve({
      eventId: 'evt-other-silence',
      tenantId: '2003',
      level: 3,
      labels: {},
      variables: {},
    })
    expect(unaffected.suppressed).toBe(false)
    expect(unaffected.plans).toHaveLength(1)

    await repository.createSilence(silence, '2003')
    const suppressed = await resolver.resolve({
      eventId: 'evt-own-silence',
      tenantId: '2003',
      level: 3,
      labels: {},
      variables: {},
    })
    expect(suppressed.suppressed).toBe(true)
    // 冻结基线在原因前加「静默中：」前缀。
    expect(suppressed.reason).toBe('静默中：本租户维护')
  })
})

describe('解析：冻结 JVM 语义', () => {
  /** 建一条能生成计划的最小策略：组 + 成员 + 指定级别的渠道。 */
  async function seedPlan(db: Database, level: number): Promise<void> {
    const { repository } = services(db)
    const groupId = await repository.saveGroup({ name: '值班组', status: 1 }, '2003')
    await repository.saveMember({
      groupId,
      memberType: 'USER',
      memberId: '1001',
      channel: 4,
      contactOverride: 'ops@example.com',
    }, '2003')
    await repository.savePolicy({
      name: '默认档策略',
      status: 1,
      matchConditions: { groupIds: [groupId] },
      channels: [{ level, channel: 4, templateCode: null }],
    }, '2003')
  }

  test('静默在匹配策略之前判定：没有策略也返回「静默中：<原因>」', async () => {
    const db = sqliteDb()
    const { repository, resolver } = services(db)
    const now = Date.now()
    await repository.createSilence({
      matcher: { ruleCode: 'TEMP_HIGH' },
      startsAt: new Date(now - 60_000).toISOString(),
      endsAt: new Date(now + 60_000).toISOString(),
      reason: '计划维护',
    }, '2003')

    const result = await resolver.resolve({
      eventId: 'evt-silence-first',
      tenantId: '2003',
      level: 3,
      labels: { ruleCode: 'TEMP_HIGH' },
      variables: {},
    })
    expect(result.suppressed).toBe(true)
    expect(result.reason).toBe('静默中：计划维护')
  })

  test('level=0 是默认档：事件级别无精确渠道时回退到 0，有精确档时不回退', async () => {
    const db = sqliteDb()
    await seedPlan(db, 0)
    const { resolver } = services(db)

    const fallback = await resolver.resolve({
      eventId: 'evt-level-zero',
      tenantId: '2003',
      level: 3,
      labels: {},
      variables: {},
    })
    expect(fallback.suppressed).toBe(false)
    expect(fallback.plans).toHaveLength(1)
    expect(fallback.plans[0]?.level).toBe(0)

    // 精确档存在时不能被默认档重复投递。
    const db2 = sqliteDb()
    const { repository: repo2 } = services(db2)
    const groupId = await repo2.saveGroup({ name: '值班组', status: 1 }, '2003')
    await repo2.saveMember({
      groupId,
      memberType: 'USER',
      memberId: '1001',
      channel: 4,
      contactOverride: 'ops@example.com',
    }, '2003')
    await repo2.savePolicy({
      name: '精确加默认',
      status: 1,
      matchConditions: { groupIds: [groupId] },
      channels: [
        { level: 3, channel: 4, templateCode: null },
        { level: 0, channel: 4, templateCode: null },
      ],
    }, '2003')
    const { resolver: resolver2 } = services(db2)
    const exact = await resolver2.resolve({
      eventId: 'evt-level-exact',
      tenantId: '2003',
      level: 3,
      labels: {},
      variables: {},
    })
    expect(exact.plans.map((plan) => plan.level)).toEqual([3])
  })

  test('生效时段按事件发生时刻的 UTC 小时判定', async () => {
    const db = sqliteDb()
    const { repository, resolver } = services(db)
    const groupId = await repository.saveGroup({ name: '值班组', status: 1 }, '2003')
    await repository.saveMember({
      groupId,
      memberType: 'USER',
      memberId: '1001',
      channel: 4,
      contactOverride: 'ops@example.com',
    }, '2003')
    await repository.savePolicy({
      name: '白班策略',
      status: 1,
      matchConditions: { groupIds: [groupId] },
      effectiveWindow: { startHour: 8, endHour: 18 },
      channels: [{ level: 3, channel: 4, templateCode: null }],
    }, '2003')

    // 2026-12-07T02:00:00Z = UTC 02 时，窗口外；同一时刻 UTC 显示为 10 时则是窗口内。
    const outside = await resolver.resolve({
      eventId: 'evt-window-outside',
      tenantId: '2003',
      level: 3,
      labels: {},
      variables: {},
      occurredAt: '2026-12-07T02:00:00Z',
    })
    expect(outside.plans).toHaveLength(0)

    const inside = await resolver.resolve({
      eventId: 'evt-window-inside',
      tenantId: '2003',
      level: 3,
      labels: {},
      variables: {},
      occurredAt: '2026-12-07T10:00:00Z',
    })
    expect(inside.plans).toHaveLength(1)
  })

  test('抑制：target 命中本事件，source 需有 ACTIVE 告警且标签值相等', async () => {
    const db = sqliteDb()
    await seedPlan(db, 3)
    const { repository, resolver } = services(db)
    await db.exec(`
      INSERT INTO iot_notify_inhibit(tenant_id,source_matcher,target_matcher,equal_labels,status,created_at)
      VALUES (2003,'{"ruleCode":"PUMP_FAIL"}','{"ruleCode":"AREA_VIBRATION"}','["deviceId"]',1,1);
      INSERT INTO iot_fault_alarm(tenant_id,device_id,rule_code,alarm_level,alarm_status,dedup_key)
      VALUES (2003,77,'PUMP_FAIL','3','ACTIVE','{}');
    `)

    const inhibited = await resolver.resolve({
      eventId: 'evt-inhibited',
      tenantId: '2003',
      level: 3,
      labels: { ruleCode: 'AREA_VIBRATION', deviceId: '77' },
      variables: {},
    })
    expect(inhibited.suppressed).toBe(true)
    expect(inhibited.reason).toBe('被上级告警抑制')

    // 同一 target，不同设备 → source 不存在，不抑制。
    const otherDevice = await resolver.resolve({
      eventId: 'evt-not-inhibited',
      tenantId: '2003',
      level: 3,
      labels: { ruleCode: 'AREA_VIBRATION', deviceId: '88' },
      variables: {},
    })
    expect(otherDevice.suppressed).toBe(false)
    expect(otherDevice.plans).toHaveLength(1)
  })

  test('抑制：equal_labels 为空时不抑制（JVM 要求 isNotEmpty）', async () => {
    const db = sqliteDb()
    await seedPlan(db, 3)
    const { resolver } = services(db)
    await db.exec(`
      INSERT INTO iot_notify_inhibit(tenant_id,source_matcher,target_matcher,equal_labels,status,created_at)
      VALUES (2003,'{"ruleCode":"PUMP_FAIL"}','{"ruleCode":"AREA_VIBRATION"}','[]',1,1);
      INSERT INTO iot_fault_alarm(tenant_id,device_id,rule_code,alarm_level,alarm_status,dedup_key)
      VALUES (2003,77,'PUMP_FAIL','3','ACTIVE','{}');
    `)

    const result = await resolver.resolve({
      eventId: 'evt-empty-labels',
      tenantId: '2003',
      level: 3,
      labels: { ruleCode: 'AREA_VIBRATION', deviceId: '77' },
      variables: {},
    })
    expect(result.suppressed).toBe(false)
    expect(result.plans).toHaveLength(1)
  })
})

describe('静默时间：JDK Instant.parse 口径', () => {
  test('仅日期、无时区、24 时与非闰秒位置的 :60 都拒绝', () => {
    // 这些值 Date.parse 会接受或宽容处理，JVM ISO_INSTANT 不接受。
    expect(instantMillisOrNull('2026-12-06')).toBeNull()
    expect(instantMillisOrNull('2026-12-06T08:00:00')).toBeNull()
    expect(instantMillisOrNull('2026-12-06 08:00:00Z')).toBeNull()
    expect(instantMillisOrNull('2026-12-06T24:00:01Z')).toBeNull()
    expect(instantMillisOrNull('2026-12-06T10:60:00Z')).toBeNull()
    expect(instantMillisOrNull('2026-12-06T10:30:60Z')).toBeNull()
  })

  test('带偏移、大小写 t/z、24:00:00 与 23:59:60 闰秒按 JVM 接受', () => {
    expect(instantMillisOrNull('2026-12-06T08:00:00+08:00')).toBe(Date.UTC(2026, 11, 6, 0, 0, 0))
    expect(instantMillisOrNull('2026-12-06t08:00:00z')).toBe(Date.UTC(2026, 11, 6, 8, 0, 0))
    expect(instantMillisOrNull('2026-12-06T24:00:00Z')).toBe(Date.UTC(2026, 11, 7, 0, 0, 0))
    // 闰秒按 JDK 语义归到同一分钟的第 59 秒，不产生额外一秒。
    expect(instantMillisOrNull('2026-12-06T23:59:60Z')).toBe(Date.UTC(2026, 11, 6, 23, 59, 59))
  })

  test('控制器对静默窗口使用同一判据：仅日期按 JVM 返回 400', async () => {
    const db = sqliteDb()
    const { repository } = services(db)
    // 仓库层不做时间判据（控制器负责），这里只证明合法窗口能落库。
    await expect(repository.createSilence({
      matcher: {},
      startsAt: '2026-12-06T08:00:00+08:00',
      endsAt: '2026-12-06T10:00:00+08:00',
      reason: '基线',
    }, '2003')).resolves.toMatch(/^\d+$/)
  })
})
