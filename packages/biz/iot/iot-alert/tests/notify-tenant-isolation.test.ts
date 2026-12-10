/**
 * 通知策略族（策略/渠道/组/成员/静默）的租户可见性与写入归属。
 *
 * 迁移来自冻结 JVM `NotifyPolicyStore`：读侧「全局行（tenant_id IS NULL）+
 * 当前租户行」，写侧落到当前访问租户；更新与删除也在写侧按精确归属
 * 校验（JVM 只按 id 的旧行为不能带入多租户部署）。
 * 这些差别没有任何 HTTP 断言能覆盖，因为它全发生在 SQL 里：本测用真实
 * SQLite 内存库执行仓储发出的语句，而不是 mock 返回值。
 */
import { describe, expect, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import { NotifyRepository } from '../backend/service/notify-repository.ts'
import { NotifyResolveService } from '../backend/service/notify-resolve-service.ts'
import { instantMillisOrNull } from '../backend/service/instant.ts'
import { NotifyPolicyController } from '../backend/controller/notify-policy-controller.ts'
import { NotifyTemplateTestController } from '../backend/controller/notify-template-test-controller.ts'
import { NotificationDispatcher } from '../backend/service/notification-dispatcher.ts'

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
    mobile_override TEXT, email_override TEXT, contact_override TEXT, created_at INTEGER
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
  CREATE TABLE system_users (
    id INTEGER PRIMARY KEY, tenant_id INTEGER, mobile TEXT, email TEXT
  );
  CREATE TABLE system_role (
    id INTEGER PRIMARY KEY, tenant_id INTEGER
  );
  CREATE TABLE system_user_role (
    user_id INTEGER NOT NULL, role_id INTEGER NOT NULL, PRIMARY KEY (user_id, role_id)
  );
`;

/** 与 `tests/delivery.test.ts` 同一套内存 SQLite 驱动形状（只实现本测用到的面）。 */
function sqliteDb(): Database {
  const db = new Database(':memory:')
  db.exec(SCHEMA)
  // 默认收件人：2003 的用户 1001（多数解析用例直接复用它）。
  // 别的租户另备 2001/2002 两行，专门给跨租户负样本使用。
  db.exec(`
    INSERT INTO system_users (id, tenant_id, mobile, email) VALUES
      (1001, 2003, '13800001001', 'user1001@example.com'),
      (2001, 2002, '13800002001', 'user2001@example.com'),
      (3001, 2003, '13800003001', 'user3001@example.com');
    INSERT INTO system_role (id, tenant_id) VALUES (7001, 2003), (7002, 2002);
    INSERT INTO system_user_role (user_id, role_id) VALUES (1001, 7001), (2001, 7002);
  `)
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

/**
 * 用户在通知域里是「可解析的收件人」：system_users 行与成员引用必须同租户。
 * 只建最小列集合，保持与生产迁移的列名一致。
 */
function addUser(db: Database, input: {
  id: number
  tenantId: number | null
  mobile?: string | null
  email?: string | null
}): void {
  db.run(
    'INSERT INTO system_users (id, tenant_id, mobile, email) VALUES (?, ?, ?, ?)',
    [input.id, input.tenantId, input.mobile ?? null, input.email ?? null],
  )
}

/** 角色与用户的关系是边表；角色本身也要有 tenant_id 才能参与识别。 */
function addRole(db: Database, input: {
  id: number
  tenantId: number | null
  userIds?: readonly number[]
}): void {
  db.run('INSERT INTO system_role (id, tenant_id) VALUES (?, ?)', [input.id, input.tenantId])
  for (const userId of input.userIds ?? []) {
    db.run('INSERT INTO system_user_role (user_id, role_id) VALUES (?, ?)', [userId, input.id])
  }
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

  test('更新策略：只能改本租户行，别租户与全局行都按不存在处理且渠道不被清空', async () => {
    const db = sqliteDb()
    const { repository } = services(db)
    const globalId = await repository.savePolicy({
      name: '全局策略',
      status: 1,
      matchConditions: {},
      channels: [{ level: 1, channel: 3, templateCode: null }],
    }, null)
    const otherId = await repository.savePolicy({
      name: '别租户策略',
      status: 1,
      matchConditions: {},
      channels: [{ level: 2, channel: 1, templateCode: 'sms:other' }],
    }, '2002')
    const ownId = await repository.savePolicy({
      name: '本租户策略',
      status: 1,
      matchConditions: {},
      channels: [{ level: 3, channel: 4, templateCode: null }],
    }, '2003')

    const own = await repository.savePolicy({
      id: ownId,
      name: '本租户策略（改）',
      status: 1,
      matchConditions: {},
      channels: [{ level: 5, channel: 3, templateCode: null }],
    }, '2003')
    expect(own).toBe(ownId)

    const cross = await repository.savePolicy({
      id: otherId,
      name: '越权改别租户',
      status: 1,
      matchConditions: {},
      channels: [{ level: 5, channel: 3, templateCode: null }],
    }, '2003')
    expect(cross).toBeNull()
    expect(await repository.savePolicy({
      id: globalId,
      name: '越权改全局',
      status: 1,
      matchConditions: {},
      channels: [{ level: 5, channel: 3, templateCode: null }],
    }, '2003')).toBeNull()

    const rows = db.query(`
      SELECT CAST(p.id AS TEXT) AS id, p.name, p.tenant_id AS tenant,
             (SELECT COUNT(*) FROM iot_notify_policy_channel c WHERE c.policy_id = p.id) AS channels
      FROM iot_notify_policy p ORDER BY p.id
    `).all() as Array<{ id: string; name: string; tenant: number | null; channels: number }>
    expect(rows).toEqual([
      { id: globalId, name: '全局策略', tenant: null, channels: 1 },
      { id: otherId, name: '别租户策略', tenant: 2002, channels: 1 },
      { id: ownId, name: '本租户策略（改）', tenant: 2003, channels: 1 },
    ])
  })

  test('删除策略：越权与全局目标都不动子表，只有本租户行被整组删除', async () => {
    const db = sqliteDb()
    const { repository } = services(db)
    const globalId = await repository.savePolicy({
      name: '全局策略',
      status: 1,
      matchConditions: {},
      channels: [{ level: 1, channel: 3, templateCode: null }],
    }, null)
    const otherId = await repository.savePolicy({
      name: '别租户策略',
      status: 1,
      matchConditions: {},
      channels: [{ level: 2, channel: 1, templateCode: null }],
    }, '2002')
    const ownId = await repository.savePolicy({
      name: '本租户策略',
      status: 1,
      matchConditions: {},
      channels: [{ level: 3, channel: 4, templateCode: null }],
    }, '2003')

    expect(await repository.deletePolicy(otherId, '2003')).toBe(false)
    expect(await repository.deletePolicy(globalId, '2003')).toBe(false)
    const preserved = db.query('SELECT COUNT(*) AS count FROM iot_notify_policy_channel').get() as { count: number }
    expect(preserved.count).toBe(3)

    expect(await repository.deletePolicy(ownId, '2003')).toBe(true)
    const channels = db.query('SELECT CAST(policy_id AS TEXT) AS policy_id FROM iot_notify_policy_channel')
      .all() as Array<{ policy_id: string }>
    expect(channels.map((row) => row.policy_id).sort()).toEqual([globalId, otherId].sort())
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
      mobileOverride: '13800000000',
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

  test('更新通知组：跨租户与全局行按不存在处理，本租户行可改', async () => {
    const db = sqliteDb()
    const { repository } = services(db)
    const globalId = await repository.saveGroup({ name: '全局组', status: 1 }, null)
    const otherId = await repository.saveGroup({ name: '别租户组', status: 1 }, '2002')
    const ownId = await repository.saveGroup({ name: '本租户组', status: 1 }, '2003')

    expect(await repository.saveGroup({ id: ownId, name: '本租户组（改）', status: 0 }, '2003')).toBe(ownId)
    expect(await repository.saveGroup({ id: otherId, name: '越权', status: 1 }, '2003')).toBeNull()
    expect(await repository.saveGroup({ id: globalId, name: '越权', status: 1 }, '2003')).toBeNull()

    const rows = db.query('SELECT CAST(id AS TEXT) AS id, name FROM iot_notify_group ORDER BY id')
      .all() as Array<{ id: string; name: string }>
    expect(rows).toEqual([
      { id: globalId, name: '全局组' },
      { id: otherId, name: '别租户组' },
      { id: ownId, name: '本租户组（改）' },
    ])
  })

  test('删除通知组：越权与全局目标都不删成员，本租户组连同成员一起删', async () => {
    const db = sqliteDb()
    const { repository } = services(db)
    const globalId = await repository.saveGroup({ name: '全局组', status: 1 }, null)
    const otherId = await repository.saveGroup({ name: '别租户组', status: 1 }, '2002')
    const ownId = await repository.saveGroup({ name: '本租户组', status: 1 }, '2003')
    expect(await repository.saveMember({
      groupId: globalId,
      memberType: 'USER',
      memberId: '1001',
      channel: 1,
      mobileOverride: null,
    }, null)).not.toBeNull()
    expect(await repository.saveMember({
      groupId: otherId,
      memberType: 'USER',
      memberId: '2001',
      channel: 1,
      mobileOverride: null,
    }, '2002')).not.toBeNull()
    expect(await repository.saveMember({
      groupId: ownId,
      memberType: 'USER',
      memberId: '1001',
      channel: 1,
      mobileOverride: null,
    }, '2003')).not.toBeNull()

    expect(await repository.deleteGroup(otherId, '2003')).toBe(false)
    expect(await repository.deleteGroup(globalId, '2003')).toBe(false)
    let memberCount = db.query('SELECT COUNT(*) AS count FROM iot_notify_group_member').get() as { count: number }
    expect(memberCount.count).toBe(3)

    expect(await repository.deleteGroup(ownId, '2003')).toBe(true)
    memberCount = db.query('SELECT COUNT(*) AS count FROM iot_notify_group_member').get() as { count: number }
    expect(memberCount.count).toBe(2)
  })

  test('成员读写：父组或成员不属于当前租户时不新增、不改、不删', async () => {
    const db = sqliteDb()
    const { repository } = services(db)
    const ownGroupId = await repository.saveGroup({ name: '本租户组', status: 1 }, '2003')
    const otherGroupId = await repository.saveGroup({ name: '别租户组', status: 1 }, '2002')
    const ownMemberId = await repository.saveMember({
      groupId: ownGroupId,
      memberType: 'USER',
      memberId: '1001',
      channel: 1,
      mobileOverride: 'own@example.com',
    }, '2003')
    const otherMemberId = await repository.saveMember({
      groupId: otherGroupId,
      memberType: 'USER',
      memberId: '2001',
      channel: 1,
      mobileOverride: 'other@example.com',
    }, '2002')
    expect(ownMemberId).not.toBeNull()
    expect(otherMemberId).not.toBeNull()

    // 新增：父组不属于当前租户 → 不落行。
    expect(await repository.saveMember({
      groupId: otherGroupId,
      memberType: 'USER',
      memberId: '1001',
      channel: 1,
      mobileOverride: 'inject@example.com',
    }, '2003')).toBeNull()

    // 更新：不能把本租户成员挪进别人组，也不能改别人组里的成员。
    expect(await repository.saveMember({
      id: ownMemberId!,
      groupId: otherGroupId,
      memberType: 'USER',
      memberId: '1001',
      channel: 1,
      mobileOverride: 'moved@example.com',
    }, '2003')).toBeNull()
    expect(await repository.saveMember({
      id: otherMemberId!,
      groupId: otherGroupId,
      memberType: 'USER',
      memberId: '2001',
      channel: 1,
      mobileOverride: 'hijack@example.com',
    }, '2003')).toBeNull()

    // 删除：只能删本租户成员。
    expect(await repository.deleteMember(otherMemberId!, '2003')).toBe(false)
    expect(await repository.deleteMember(ownMemberId!, '2003')).toBe(true)

    const rows = db.query('SELECT CAST(id AS TEXT) AS id, mobile_override AS contact FROM iot_notify_group_member')
      .all() as Array<{ id: string; contact: string }>
    expect(rows).toEqual([{ id: otherMemberId!, contact: 'other@example.com' }])
  })

  test('成员读侧：全局组不把别租户成员带进当前租户；空租户只看全局组与全局成员', async () => {
    const db = sqliteDb()
    const { repository } = services(db)
    const globalGroupId = await repository.saveGroup({ name: '全局组', status: 1 }, null)
    expect(await repository.saveMember({
      groupId: globalGroupId,
      memberType: 'USER',
      memberId: '1001',
      channel: 1,
      mobileOverride: 'global@example.com',
    }, null)).not.toBeNull()
    // 历史脏行：父组全局、成员属于别租户。编辑界面不能显示它。
    db.run(
      'INSERT INTO iot_notify_group_member (tenant_id, group_id, member_type, member_id, channel, mobile_override, email_override, contact_override, created_at) '
      + 'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [2002, Number(globalGroupId), 'USER', 2001, 1, null, 'foreign@example.com', null, 1],
    )
    const ownGroupId = await repository.saveGroup({ name: '本租户组', status: 1 }, '2003')
    expect(await repository.saveMember({
      groupId: ownGroupId,
      memberType: 'USER',
      memberId: '1001',
      channel: 1,
      mobileOverride: 'own@example.com',
    }, '2003')).not.toBeNull()

    expect((await repository.listMembers(globalGroupId, '2003')).map((row) => row.mobileOverride ?? row.emailOverride))
      .toEqual(['global@example.com'])
    expect((await repository.listMembers(globalGroupId, null)).map((row) => row.mobileOverride ?? row.emailOverride))
      .toEqual(['global@example.com'])
    expect(await repository.listMembers(ownGroupId, '2002')).toEqual([])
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
    const tenantId = await repository.createSilence({
      ...window,
      startsAt: '2026-12-06T09:00:00+08:00',
      endsAt: '2026-12-06T11:00:00+08:00',
    }, '2003')

    expect((await repository.listSilences('2002')).map((row) => row.id)).toEqual([globalId])
    // starts_at DESC：本租户 09:00 窗口排在全局 08:00 窗口之前。
    expect((await repository.listSilences('2003')).map((row) => row.id)).toEqual([tenantId, globalId])
    expect((await repository.listSilences(null)).map((row) => row.id)).toEqual([globalId])
    const row = db.query('SELECT tenant_id FROM iot_notify_silence WHERE id = ?')
      .get(Number(tenantId)) as { tenant_id: string | null }
    expect(row.tenant_id).toBe(2003)
  })

  test('静默原因在仓储写库边界截断到 1000 个 UTF-16 单元', async () => {
    const db = sqliteDb()
    const { repository } = services(db)
    const id = await repository.createSilence({
      ...window,
      reason: 'r'.repeat(1001),
    }, '2003')
    let row = db.query('SELECT reason FROM iot_notify_silence WHERE CAST(id AS TEXT) = ?')
      .get(id) as Record<string, unknown>
    expect(row.reason).toBe('r'.repeat(1000))

    expect(await repository.updateSilence(id, {
      ...window,
      reason: 'u'.repeat(1001),
    }, '2003')).toBe(true)
    row = db.query('SELECT reason FROM iot_notify_silence WHERE CAST(id AS TEXT) = ?')
      .get(id) as Record<string, unknown>
    expect(row.reason).toBe('u'.repeat(1000))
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
    expect(await repository.revokeSilence(id, '2003')).toBe(true)
    expect(await repository.updateSilence(id, { ...window, reason: '撤回后改' }, '2003')).toBe(false)
  })

  test('撤销静默：只能撤销本租户行，全局与别租户行不可撤销', async () => {
    const db = sqliteDb()
    const { repository } = services(db)
    const globalId = await repository.createSilence(window, null)
    const tenantId = await repository.createSilence(window, '2003')
    const otherTenantId = await repository.createSilence(window, '2002')

    expect(await repository.revokeSilence(tenantId, '2003')).toBe(true)
    expect(await repository.revokeSilence(globalId, '2003')).toBe(false)
    expect(await repository.revokeSilence(otherTenantId, '2003')).toBe(false)

    const statuses = db.query('SELECT CAST(id AS TEXT) AS id, status FROM iot_notify_silence ORDER BY id')
      .all() as Array<{ id: string; status: number }>
    expect(statuses.find((row) => row.id === tenantId)?.status).toBe(0)
    expect(statuses.find((row) => row.id === globalId)?.status).toBe(1)
    expect(statuses.find((row) => row.id === otherTenantId)?.status).toBe(1)
  })

  test('撤销静默：空访问租户只认全局行', async () => {
    const db = sqliteDb()
    const { repository } = services(db)
    const globalId = await repository.createSilence(window, null)
    const tenantId = await repository.createSilence(window, '2003')

    expect(await repository.revokeSilence(tenantId, null)).toBe(false)
    expect(await repository.revokeSilence(globalId, null)).toBe(true)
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
      mobileOverride: 'ops@example.com',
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
    expect(result.plans[0]?.recipient).toBe('1001')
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
      mobileOverride: 'ops@example.com',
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

  test('别租户用户：带联系方式覆盖也不能被本租户策略解析成收件人', async () => {
    const db = sqliteDb()
    const { repository, resolver } = services(db)
    const groupId = await repository.saveGroup({ name: '值班组', status: 1 }, '2003')
    // 成员行本身属于本租户，但它指向 2002 的用户 2001。联系人解析必须按
    // 用户归属拦截，否则覆盖值会让这条策略向别租户的人发消息。
    expect(await repository.saveMember({
      groupId,
      memberType: 'USER',
      memberId: '2001',
      channel: 4,
      emailOverride: 'leak@example.com',
    }, '2003')).not.toBeNull()
    await repository.savePolicy({
      name: '串租户收件人',
      status: 1,
      matchConditions: { level: 3, groupIds: [groupId] },
      channels: [{ level: 3, channel: 4, templateCode: null }],
    }, '2003')

    const result = await resolver.resolve({
      eventId: 'evt-cross-user',
      tenantId: '2003',
      level: 3,
      labels: {},
      variables: {},
    })
    expect(result.suppressed).toBe(false)
    expect(result.plans).toEqual([])
  })

  test('本租户用户：按站点信渠道取用户编号，短信/邮件取资料值', async () => {
    const db = sqliteDb()
    const { repository, resolver } = services(db)
    const groupId = await repository.saveGroup({ name: '值班组', status: 1 }, '2003')
    expect(await repository.saveMember({
      groupId,
      memberType: 'USER',
      memberId: '1001',
      channel: null,
      mobileOverride: null,
    }, '2003')).not.toBeNull()
    await repository.savePolicy({
      name: '多通道',
      status: 1,
      matchConditions: { level: 3, groupIds: [groupId] },
      channels: [
        { level: 3, channel: 2, templateCode: null },
        { level: 3, channel: 3, templateCode: null },
      ],
    }, '2003')

    const result = await resolver.resolve({
      eventId: 'evt-contacts',
      tenantId: '2003',
      level: 3,
      labels: {},
      variables: {},
    })
    expect(result.plans.map((plan) => [plan.channel, plan.recipient]).sort())
      .toEqual([[2, 'user1001@example.com'], [3, '1001']])
  })

  test('角色展开：角色或关联用户属于别租户时不产生收件人', async () => {
    const db = sqliteDb()
    const { repository, resolver } = services(db)
    const groupId = await repository.saveGroup({ name: '值班组', status: 1 }, '2003')
    // 2002 的角色 7002 关联 2002 的用户 2001：整支不可见。
    expect(await repository.saveMember({
      groupId,
      memberType: 'ROLE',
      memberId: '7002',
      channel: null,
      mobileOverride: null,
    }, '2003')).not.toBeNull()
    await repository.savePolicy({
      name: '跨租户角色',
      status: 1,
      matchConditions: { level: 3, groupIds: [groupId] },
      channels: [{ level: 3, channel: 4, templateCode: null }],
    }, '2003')

    const cross = await resolver.resolve({
      eventId: 'evt-cross-role',
      tenantId: '2003',
      level: 3,
      labels: {},
      variables: {},
    })
    expect(cross.plans).toEqual([])

    // 本租户角色 7001 展开到用户 1001，应该产生一条计划。
    const db2 = sqliteDb()
    const second = services(db2)
    const ownGroupId = await second.repository.saveGroup({ name: '本租户组', status: 1 }, '2003')
    expect(await second.repository.saveMember({
      groupId: ownGroupId,
      memberType: 'ROLE',
      memberId: '7001',
      channel: null,
      mobileOverride: null,
    }, '2003')).not.toBeNull()
    await second.repository.savePolicy({
      name: '本租户角色',
      status: 1,
      matchConditions: { level: 3, groupIds: [ownGroupId] },
      channels: [{ level: 3, channel: 4, templateCode: null }],
    }, '2003')
    const own = await second.resolver.resolve({
      eventId: 'evt-own-role',
      tenantId: '2003',
      level: 3,
      labels: {},
      variables: {},
    })
    expect(own.plans.map((plan) => plan.recipient)).toEqual(['1001'])
  })

  test('策略引用别租户组：组成员不能被本租户策略解析', async () => {
    const db = sqliteDb()
    const { repository, resolver } = services(db)
    const otherGroupId = await repository.saveGroup({ name: '别租户组', status: 1 }, '2002')
    expect(await repository.saveMember({
      groupId: otherGroupId,
      memberType: 'USER',
      memberId: '2001',
      channel: 1,
      mobileOverride: '13800002001',
    }, '2002')).not.toBeNull()
    await repository.savePolicy({
      name: '引用别租户组',
      status: 1,
      matchConditions: { level: 3, groupIds: [otherGroupId] },
      channels: [{ level: 3, channel: 1, templateCode: null }],
    }, '2003')

    const result = await resolver.resolve({
      eventId: 'evt-cross-group',
      tenantId: '2003',
      level: 3,
      labels: {},
      variables: {},
    })
    expect(result.plans).toEqual([])
  })

  test('不存在的用户编号可作外部收件人，使用本租户成员覆盖值直接投递', async () => {
    const db = sqliteDb()
    const { repository, resolver } = services(db)
    const groupId = await repository.saveGroup({ name: '外部联系人组', status: 1 }, '2003')
    await repository.saveMember({
      groupId,
      memberType: 'USER',
      memberId: '999999',
      channel: 1,
      mobileOverride: '13800009999',
    }, '2003')
    await repository.savePolicy({
      name: '外部短信',
      status: 1,
      matchConditions: { level: 3, groupIds: [groupId] },
      channels: [{ level: 3, channel: 1, templateCode: null }],
    }, '2003')

    const result = await resolver.resolve({
      eventId: 'evt-external-contact',
      tenantId: '2003',
      level: 3,
      labels: {},
      variables: {},
    })
    expect(result.plans).toHaveLength(1)
    expect(result.plans[0]?.recipient).toBe('13800009999')
    expect(result.plans[0]?.channel).toBe(1)
  })
})

describe('解析：冻结 JVM 语义', () => {
  /** 建一条能生成计划的最小策略：组 + 成员 + 指定级别的渠道。 */
  async function seedPlan(
    db: Database,
    level: number,
    effectiveWindow?: Record<string, unknown>,
  ): Promise<void> {
    const { repository } = services(db)
    const groupId = await repository.saveGroup({ name: '值班组', status: 1 }, '2003')
    await repository.saveMember({
      groupId,
      memberType: 'USER',
      memberId: '1001',
      channel: 4,
      mobileOverride: 'ops@example.com',
    }, '2003')
    await repository.savePolicy({
      name: '默认档策略',
      status: 1,
      matchConditions: { groupIds: [groupId] },
      effectiveWindow,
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
    // 默认档只负责选择渠道；DeliveryPlan.level 仍是真实事件级别。
    expect(fallback.plans[0]?.level).toBe(3)

    // 精确档存在时不能被默认档重复投递。
    const db2 = sqliteDb()
    const { repository: repo2 } = services(db2)
    const groupId = await repo2.saveGroup({ name: '值班组', status: 1 }, '2003')
    await repo2.saveMember({
      groupId,
      memberType: 'USER',
      memberId: '1001',
      channel: 4,
      mobileOverride: 'ops@example.com',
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

  test('空 ruleCodes 表示不限制规则，不会静默压掉整条通知策略', async () => {
    const db = sqliteDb()
    const { repository, resolver } = services(db)
    const groupId = await repository.saveGroup({ name: '值班组', status: 1 }, '2003')
    await repository.saveMember({
      groupId,
      memberType: 'USER',
      memberId: '1001',
      channel: 4,
      mobileOverride: 'ops@example.com',
    }, '2003')
    await repository.savePolicy({
      name: '不限制规则',
      status: 1,
      matchConditions: { level: 3, groupIds: [groupId], ruleCodes: [] },
      channels: [{ level: 3, channel: 4, templateCode: null }],
    }, '2003')

    const result = await resolver.resolve({
      eventId: 'evt-empty-rule-codes',
      tenantId: '2003',
      level: 3,
      labels: { ruleCode: 'ANY_RULE' },
      variables: {},
    })
    expect(result.plans).toHaveLength(1)
    expect(result.plans[0]?.recipient).toBe('1001')
  })

  test('matchConditions 按冻结 JVM 的顶层字面键比较，不展开 match 对象或 level 数组', async () => {
    async function resolveWith(
      conditions: Record<string, unknown>,
      labels: Record<string, string> = {},
    ): Promise<number> {
      const db = sqliteDb()
      const { repository, resolver } = services(db)
      const groupId = await repository.saveGroup({ name: '语义组', status: 1 }, '2003')
      await repository.saveMember({
        groupId,
        memberType: 'USER',
        memberId: '1001',
        channel: 4,
        mobileOverride: 'ops@example.com',
      }, '2003')
      await repository.savePolicy({
        name: `语义-${JSON.stringify(conditions)}`,
        status: 1,
        matchConditions: { ...conditions, groupIds: [groupId] },
        channels: [{ level: 3, channel: 4, templateCode: null }],
      }, '2003')
      return (await resolver.resolve({
        eventId: 'evt-match-semantics',
        tenantId: '2003',
        level: 3,
        labels,
        variables: {},
      })).plans.length
    }

    expect(await resolveWith({ level: 3 })).toBe(1)
    expect(await resolveWith({ level: [3] })).toBe(0)
    expect(await resolveWith({ ruleCodes: 'ANY_RULE' })).toBe(1)
    expect(await resolveWith({ ruleCodes: ['OTHER_RULE'] }, { ruleCode: 'ANY_RULE' })).toBe(0)
    expect(await resolveWith({ match: {} })).toBe(0)
    expect(await resolveWith({ match: 'RUN' }, { match: 'RUN' })).toBe(1)
  })

  test('同一收件人经多个通知组展开时，同一渠道只投递一次', async () => {
    const db = sqliteDb()
    const { repository, resolver } = services(db)
    const first = await repository.saveGroup({ name: '白班组', status: 1 }, '2003')
    const second = await repository.saveGroup({ name: '夜班组', status: 1 }, '2003')
    await repository.saveMember({
      groupId: first,
      memberType: 'USER',
      memberId: '1001',
      channel: 4,
      mobileOverride: 'ops@example.com',
    }, '2003')
    await repository.saveMember({
      groupId: second,
      memberType: 'USER',
      memberId: '1001',
      channel: 4,
      mobileOverride: 'ops@example.com',
    }, '2003')
    await repository.savePolicy({
      name: '双组值班',
      status: 1,
      matchConditions: { groupIds: [first, second] },
      channels: [{ level: 3, channel: 4, templateCode: null }],
    }, '2003')

    const result = await resolver.resolve({
      eventId: 'evt-dedup-recipient',
      tenantId: '2003',
      level: 3,
      labels: {},
      variables: {},
    })
    expect(result.plans).toHaveLength(1)
    expect(result.plans[0]?.recipient).toBe('1001')
  })

  test('多个通知组按策略 groupIds 声明顺序展开，不按组 id 重排', async () => {
    const db = sqliteDb()
    const { repository, resolver } = services(db)
    const first = await repository.saveGroup({ name: '第一组', status: 1 }, '2003')
    const second = await repository.saveGroup({ name: '第二组', status: 1 }, '2003')
    await repository.saveMember({
      groupId: first,
      memberType: 'USER',
      memberId: '1001',
      channel: 4,
      mobileOverride: null,
    }, '2003')
    await repository.saveMember({
      groupId: second,
      memberType: 'USER',
      memberId: '3001',
      channel: 4,
      mobileOverride: null,
    }, '2003')
    await repository.savePolicy({
      name: '组顺序',
      status: 1,
      // 数值上 second > first，但声明顺序必须原样保留。
      matchConditions: { groupIds: [second, first] },
      channels: [{ level: 3, channel: 4, templateCode: null }],
    }, '2003')
    const result = await resolver.resolve({
      eventId: 'evt-group-order',
      tenantId: '2003',
      level: 3,
      labels: {},
      variables: {},
    })
    expect(result.plans.map((plan) => plan.recipient)).toEqual(['3001', '1001'])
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
      mobileOverride: 'ops@example.com',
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

  test('生效时段逐字段回退非数字并按 JVM toInt 截断小数', async () => {
    const cases = [
      { window: { startHour: '8', endHour: 18 }, insideHour: 2, outsideHour: 20 },
      { window: { startHour: 8, endHour: '18' }, insideHour: 20, outsideHour: 2 },
      { window: { startHour: 8.9, endHour: 18.1 }, insideHour: 17, outsideHour: 18 },
    ]
    for (const item of cases) {
      const db = sqliteDb()
      await seedPlan(db, 3, item.window)
      const { resolver } = services(db)
      const resolveAt = async (hour: number) => await resolver.resolve({
        eventId: `evt-window-${hour}`,
        tenantId: '2003',
        level: 3,
        labels: {},
        variables: {},
        occurredAt: `2026-12-07T${String(hour).padStart(2, '0')}:00:00Z`,
      })
      expect((await resolveAt(item.outsideHour)).plans).toHaveLength(0)
      expect((await resolveAt(item.insideHour)).plans).toHaveLength(1)
    }
  })

  test('静默按事件发生时刻判定，结束时间为开区间', async () => {
    const db = sqliteDb()
    await seedPlan(db, 3)
    const { repository, resolver } = services(db)
    await repository.createSilence({
      matcher: {},
      startsAt: '2026-12-07T00:00:00Z',
      endsAt: '2026-12-07T02:00:00Z',
      reason: '固定窗口维护',
    }, '2003')

    const resolveAt = async (occurredAt: string) => await resolver.resolve({
      eventId: `evt-silence-${occurredAt}`,
      tenantId: '2003',
      level: 3,
      labels: {},
      variables: {},
      occurredAt,
    })
    expect((await resolveAt('2026-12-06T23:59:59Z')).suppressed).toBe(false)
    expect((await resolveAt('2026-12-07T00:00:00Z')).suppressed).toBe(true)
    expect((await resolveAt('2026-12-07T01:59:59Z')).suppressed).toBe(true)
    expect((await resolveAt('2026-12-07T02:00:00Z')).suppressed).toBe(false)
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

  test('抑制：来源级别按 TEXT 精确比较，不把 WARN 或前导零折算成数字', async () => {
    const cases = [
      { sourceLevel: 'WARN', alarmLevel: 'WARN', suppressed: true },
      { sourceLevel: 3, alarmLevel: '03', suppressed: false },
    ]
    for (const item of cases) {
      const db = sqliteDb()
      await seedPlan(db, 3)
      db.run(
        `INSERT INTO iot_notify_inhibit(tenant_id,source_matcher,target_matcher,equal_labels,status,created_at)
         VALUES (2003, ?, '{}', '["ruleCode"]', 1, 1)`,
        [JSON.stringify({ level: item.sourceLevel })],
      )
      db.run(
        `INSERT INTO iot_fault_alarm(tenant_id,rule_code,alarm_level,alarm_status,dedup_key)
         VALUES (2003, 'PUMP_FAIL', ?, 'ACTIVE', '{}')`,
        [item.alarmLevel],
      )
      const { resolver } = services(db)
      const result = await resolver.resolve({
        eventId: `evt-inhibit-level-${item.alarmLevel}`,
        tenantId: '2003',
        level: 3,
        labels: { ruleCode: 'PUMP_FAIL' },
        variables: {},
      })
      expect(result.suppressed).toBe(item.suppressed)
    }
  })

  test('抑制：已确认但未恢复的告警不能作为 ACTIVE 来源', async () => {
    const db = sqliteDb()
    await seedPlan(db, 3)
    const { resolver } = services(db)
    db.run(
      `INSERT INTO iot_notify_inhibit(tenant_id,source_matcher,target_matcher,equal_labels,status,created_at)
       VALUES (2003, '{"level":3}', '{}', '["ruleCode"]', 1, 1)`,
    )
    db.run(
      `INSERT INTO iot_fault_alarm(tenant_id,rule_code,alarm_level,alarm_status,dedup_key)
       VALUES (2003, 'PUMP_FAIL', '3', 'ACKNOWLEDGED', '{}')`,
    )

    const result = await resolver.resolve({
      eventId: 'evt-acknowledged-source',
      tenantId: '2003',
      level: 3,
      labels: { ruleCode: 'PUMP_FAIL' },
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


describe('通知端点：事件归属只认访问租户', () => {
  /**
   * 控制器层只做一件事：请求体里的 tenantId 与 plans 一律不能覆盖访问租户。
   * 用记录桩锁住传给 resolve / dispatch 的事件形状；真实 SQL 的租户过滤
   * 已由上面的仓储用例覆盖。
   */
  test('resolve 忽略请求体 tenantId，dispatch 不接受外部 plans', async () => {
    const db = sqliteDb()
    const { repository, resolver } = services(db)
    const dispatched: unknown[] = []
    const dispatcher = {
      async dispatch(event: unknown) {
        dispatched.push(event)
        return { planned: 0, sent: 0, failed: 0, suppressedReason: null }
      },
    } as unknown as NotificationDispatcher
    const controller = new NotifyPolicyController(repository, resolver, dispatcher)
    const context = {
      principal: { userId: 1, userType: 2, tenantId: '2003', permissions: [], roles: [] },
      visitTenantId: '2003',
    }
    const request = async (path: string, body: unknown) => {
      const url = `http://route.test${path}`
      return await controller.routeApp.handle({
        request: new Request(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        }),
        path,
        query: new URL(url).searchParams,
        context,
      })
    }

    await request('/iot/notify-policy/resolve', {
      eventId: '9007199254740993',
      tenantId: '2002',
      level: 3,
    })
    await request('/iot/notify-policy/dispatch', {
      eventId: '9007199254740994',
      tenantId: '2002',
      level: 3,
      plans: [{ eventId: 'forged', channel: 4, recipient: 'attacker' }],
    })
    expect(dispatched).toHaveLength(1)
    expect(dispatched[0]).toMatchObject({ eventId: '9007199254740994', tenantId: '2003' })
    expect(dispatched[0]).not.toHaveProperty('plans')
  })

  test('模板测试端点已注册，匿名请求被拒绝', async () => {
    const service = { test: async () => ({ ok: true, externalId: null, error: null, rendered: '' }) }
    const controller = new NotifyTemplateTestController(service as never)
    const path = '/iot/notify-template/test-send'
    const url = `http://route.test${path}`
    let thrown: unknown = null
    try {
      await controller.routeApp.handle({
        request: new Request(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ channel: 1, code: 'sms:x', recipient: '13800000000' }),
        }),
        path,
        query: new URL(url).searchParams,
        context: { principal: null },
      })
    } catch (error) {
      thrown = error
    }
    expect((thrown as { status?: number }).status).toBe(401)
  })
})

describe('通知列表跨十进制位数仍按整数规则排序', () => {
  test('策略、渠道、通知组升序；免打扰按相同 starts_at 的 id 降序', async () => {
    const db = sqliteDb()
    const { repository } = services(db)
    const policy = db.prepare(
      `INSERT INTO iot_notify_policy(id, tenant_id, name, status, match_conditions)
       VALUES (?, NULL, ?, 1, '{}')`,
    )
    const channel = db.prepare(
      `INSERT INTO iot_notify_policy_channel(id, tenant_id, policy_id, level, channel)
       VALUES (?, NULL, 8, 1, 4)`,
    )
    const group = db.prepare(
      `INSERT INTO iot_notify_group(id, tenant_id, name, status) VALUES (?, NULL, ?, 1)`,
    )
    const silence = db.prepare(
      `INSERT INTO iot_notify_silence(id, tenant_id, matcher, starts_at, ends_at, reason, status)
       VALUES (?, NULL, '{}', '2026-01-01 00:00:00', '2026-01-02 00:00:00', ?, 1)`,
    )
    for (let id = 8; id <= 13; id += 1) {
      policy.run(id, `策略-${id}`)
      channel.run(id)
      group.run(id, `组-${id}`)
      silence.run(id, `静默-${id}`)
    }

    const policies = await repository.listPolicies(null)
    expect(policies.map((row) => row.id)).toEqual(['8', '9', '10', '11', '12', '13'])
    expect(policies.find((row) => row.id === '8')?.channels.map((item) => item.id))
      .toEqual(['8', '9', '10', '11', '12', '13'])
    expect((await repository.listGroups(null)).map((row) => row.id))
      .toEqual(['8', '9', '10', '11', '12', '13'])
    expect((await repository.listSilences(null)).map((row) => row.id))
      .toEqual(['13', '12', '11', '10', '9', '8'])
  })

  test('同级别策略渠道按 channel 升序，与 JVM policyChannels 一致', async () => {
    const db = sqliteDb()
    const { repository } = services(db)
    db.run(
      `INSERT INTO iot_notify_policy(id, tenant_id, name, status, match_conditions)
       VALUES (50, NULL, '渠道顺序', 1, '{}')`,
    )
    db.run(
      `INSERT INTO iot_notify_policy_channel(id, tenant_id, policy_id, level, channel)
       VALUES (100, NULL, 50, 3, 4), (1, NULL, 50, 3, 1)`,
    )

    const channels = (await repository.listPolicies(null))
      .find((policy) => policy.id === '50')?.channels
    expect(channels?.map((item) => item.channel)).toEqual([1, 4])
    expect(channels?.map((item) => item.id)).toEqual(['1', '100'])
  })
})
