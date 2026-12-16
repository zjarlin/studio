/**
 * S4 后置单测：投递状态机（dispatch/retry）与断线补发（outbox replay）。
 *
 * 复用 `support/fake-db.ts` 的内存 SQL 执行器，把真实 SQL 跑在 SQLite 内存库上，
 * 因此测的是「SQL 是否正确推进状态」而不是 mock 返回值。
 */
import { describe, expect, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import { AlarmRepository } from '../backend/service/alarm-repository.ts'
import { DeliveryRepository } from '../backend/service/delivery-repository.ts'
import { DefaultNotifyChannelSender } from '../backend/service/notify-channel-sender.ts'
import { NotificationDispatcher, MAX_ATTEMPTS } from '../backend/service/notification-dispatcher.ts'
import { AlarmEventOutbox } from '../backend/service/alarm-event-outbox.ts'
import type { DeliveryPlan } from '../backend/service/delivery-repository.ts'
import { fakeSqlClient } from './support/fake-db.ts'

/** 超过 JS 安全整数的租户号；经过 `Number()` 会丢掉末位。 */
const LARGE_TENANT = '9223372036854775807'
const LARGE_USER = '9223372036854775807'

function memoryDb(): Database {
  const db = new Database(':memory:')
  db.exec(`
    CREATE TABLE iot_notify_delivery (
      id INTEGER PRIMARY KEY, tenant_id INTEGER, event_id TEXT, policy_id INTEGER,
      channel INTEGER, recipient TEXT, message TEXT, repeat_interval_seconds INTEGER,
      state TEXT DEFAULT 'PENDING', attempts INTEGER DEFAULT 0,
      sent_at INTEGER, error TEXT, external_id TEXT, created_at INTEGER
    );
    CREATE TABLE iot_fault_alarm (
      id INTEGER PRIMARY KEY, last_notified_at INTEGER, tenant_id INTEGER,
      alarm_status TEXT DEFAULT 'ACTIVE', rule_code TEXT, device_id INTEGER,
      alarm_level TEXT, alarm_content TEXT, metric_name TEXT, metric_value TEXT,
      deleted INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE iot_device (id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE iot_rule_definition (
      id INTEGER PRIMARY KEY, rule_code TEXT, name TEXT, tenant_id INTEGER,
      deleted INTEGER NOT NULL DEFAULT 0, update_time INTEGER
    );
    INSERT INTO iot_fault_alarm (id) VALUES (1), (2);
    CREATE TABLE system_notify_template (code TEXT, content TEXT, status INTEGER NOT NULL DEFAULT 1);
    INSERT INTO system_notify_template(code, content, status) VALUES ('alarm_notify', '{{content}}', 1);
    CREATE TABLE system_user_message (
      id TEXT PRIMARY KEY, create_time INTEGER, update_time INTEGER, creator INTEGER,
      updater INTEGER, tenant_id INTEGER, user_id INTEGER, type TEXT, source_id INTEGER,
      urgent_status TEXT, title TEXT, content TEXT, params TEXT, read_status INTEGER, read_time INTEGER
    );
  `)
  return db
}

function plan(overrides: Partial<DeliveryPlan> = {}): DeliveryPlan {
  return {
    eventId: 'evt-1',
    policyId: '1',
    level: 3,
    channel: 4,
    recipient: '1001',
    message: '温度过高',
    repeatIntervalSeconds: null,
    ...overrides,
  }
}

function services(db: Database) {
  const execute = async (sql: string, params: unknown[] = []) => {
    const stmt = db.prepare(sql)
    const values = params as never[]
    if (/^\s*(INSERT|UPDATE|DELETE)/i.test(sql)) {
      const result = stmt.run(...values)
      const rows = /RETURNING/i.test(sql)
        ? [{ id: result.lastInsertRowid }] as Record<string, unknown>[]
        : []
      return { rows, rowCount: result.changes }
    }
    return { rows: stmt.all(...values) as Record<string, unknown>[], rowCount: 0 }
  }
  const client = fakeSqlClient(execute, 'positional')
  const grm = {
    dialect: 'sqlite',
    placeholder: 'positional',
    query: execute,
    client: () => client,
    connection: () => ({ dialect: 'sqlite' as const, placeholder: 'positional' as const }),
    transaction: async <T>(fn: (session: { sql: typeof client }) => Promise<T>) => await fn({ sql: client }),
  }
  const store = new DeliveryRepository(grm as never)
  const alarms = new AlarmRepository(grm as never)
  const sender = new DefaultNotifyChannelSender(grm as never)
  // Dispatcher 的 resolve 服务不影响本测：只测 dispatchPlans / retryPending 两条不经过 resolve 的路径。
  const dispatcher = new NotificationDispatcher({} as never, store, sender, alarms)
  return { store, sender, dispatcher, alarms }
}

describe('S4 断线补发（outbox）', () => {
  function outboxDb(): Database {
    const db = memoryDb()
    db.exec(`
      CREATE TABLE iot_alarm_event_outbox (
        id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER, event_type TEXT,
        payload TEXT, created_at INTEGER
      );
    `)
    return db
  }

  function outboxServices(db: Database) {
    const execute = async (sql: string, params: unknown[] = []) => {
      const stmt = db.prepare(sql)
      const values = params as never[]
      if (/^\s*(INSERT|UPDATE|DELETE)/i.test(sql)) {
        const result = stmt.run(...values)
        return {
          rows: /RETURNING/i.test(sql) ? [{ id: result.lastInsertRowid }] as Record<string, unknown>[] : [],
          rowCount: result.changes,
        }
      }
      return { rows: stmt.all(...values) as Record<string, unknown>[], rowCount: 0 }
    }
    const client = fakeSqlClient(execute, 'positional')
    const grm = {
      dialect: 'sqlite',
      placeholder: 'positional',
      query: execute,
      client: () => client,
      connection: () => ({ dialect: 'sqlite' as const, placeholder: 'positional' as const }),
    }
    return new AlarmEventOutbox(grm as never)
  }

  test('按 lastEventId 递增补发，只回放游标之后的事件', async () => {
    const db = outboxDb()
    const outbox = outboxServices(db)
    for (let i = 1; i <= 3; i += 1) {
      await outbox.append({
        type: i === 1 ? 'iot.fault-alarm.created' : 'iot.fault-alarm.updated',
        payload: { alarmId: `a${i}` },
        ...(i === 2 ? { tenantId: '7' } : {}),
      })
    }
    const all = await outbox.replay(null, null)
    expect(all).toHaveLength(3)
    expect(all.map((item) => item.id)).toEqual(['1', '2', '3'])
    // 回放帧必须带 outbox id 作 eventId，且与 item.id 一致。
    // 前端靠这个数字游标跨刷新去重；缺失会导致刷新后重弹全部历史告警。
    for (const item of all) {
      expect(item.event.payload.eventId).toBe(item.id)
      expect(String(item.event.payload.eventId)).toMatch(/^\d+$/)
    }

    const afterFirst = await outbox.replay('1', null)
    expect(afterFirst).toHaveLength(2)
    expect(afterFirst[0]?.event.payload.alarmId).toBe('a2')

    const tenantOnly = await outbox.replay('0', '7')
    expect(tenantOnly).toHaveLength(1)
    expect(tenantOnly[0]?.event.payload.alarmId).toBe('a2')
    expect(tenantOnly[0]?.event.tenantId).toBe('7')
  })

  test('19 位租户：append 与 replay 都直接绑定字符串，回放事件原样保留租户', async () => {
    const calls: Array<{ sql: string; params: unknown[] }> = []
    const execute = async (sql: string, params: unknown[] = []) => {
      calls.push({ sql, params })
      if (/^\s*INSERT/i.test(sql)) return { rows: [{ id: 1 }], rowCount: 1 }
      return {
        rows: [{
          id: '1',
          tenant_id: LARGE_TENANT,
          event_type: 'iot.fault-alarm.created',
          payload: JSON.stringify({ alarmId: 'large' }),
          created_at: 0,
        }],
        rowCount: 1,
      }
    }
    const client = fakeSqlClient(execute, 'positional')
    const grm = {
      dialect: 'sqlite',
      placeholder: 'positional',
      query: execute,
      client: () => client,
      connection: () => ({ dialect: 'sqlite' as const, placeholder: 'positional' as const }),
    }
    const outbox = new AlarmEventOutbox(grm as never)

    await outbox.append({ type: 'iot.fault-alarm.created', payload: { alarmId: 'large' }, tenantId: LARGE_TENANT })
    expect(calls[0]?.params[0]).toBe(LARGE_TENANT)
    expect(typeof calls[0]?.params[0]).toBe('string')

    const replayed = await outbox.replay('0', LARGE_TENANT, 50)
    expect(calls[1]?.sql).toContain('tenant_id = ?')
    expect(calls[1]?.params).toEqual(['0', LARGE_TENANT, 50])
    expect(typeof calls[1]?.params[1]).toBe('string')
    expect(replayed[0]?.event.tenantId).toBe(LARGE_TENANT)
    expect(replayed[0]?.event.payload.eventId).toBe('1')
  })

  test('19 位租户：真实 SQLite 往返后回放租户仍是原文', async () => {
    const db = outboxDb()
    const outbox = outboxServices(db)
    await outbox.append({
      type: 'iot.fault-alarm.created',
      payload: { alarmId: 'large' },
      tenantId: LARGE_TENANT,
    })

    const replayed = await outbox.replay('0', LARGE_TENANT)
    expect(replayed).toHaveLength(1)
    expect(replayed[0]?.event.tenantId).toBe(LARGE_TENANT)
  })

  test('非法 lastEventId 从头回放，limit 生效', async () => {
    const db = outboxDb()
    const outbox = outboxServices(db)
    for (let i = 0; i < 5; i += 1) await outbox.append({ type: 'iot.fault-alarm.created', payload: { n: i } })
    expect(await outbox.replay('not-a-number', null)).toHaveLength(5)
    expect(await outbox.replay(null, null, 2)).toHaveLength(2)
  })

  test('SQLite 补发跨一位数后按整数顺序推进，不把 10 排到 9 前面', async () => {
    const db = outboxDb()
    const outbox = outboxServices(db)
    const insert = db.prepare(
      'INSERT INTO iot_alarm_event_outbox(id, event_type, payload, created_at) VALUES (?, ?, ?, ?)',
    )
    for (let id = 8; id <= 13; id += 1) {
      insert.run(id, 'iot.fault-alarm.created', JSON.stringify({ alarmId: `a${id}` }), id)
    }

    const all = await outbox.replay(null, null)
    expect(all.map((item) => item.id)).toEqual(['8', '9', '10', '11', '12', '13'])
    const afterNine = await outbox.replay('9', null)
    expect(afterNine.map((item) => item.id)).toEqual(['10', '11', '12', '13'])
  })
})

describe('S4 投递状态机', () => {
  test('repeat candidates 从 ACTIVE 告警重建模板变量', async () => {
    const db = memoryDb()
    db.run("INSERT INTO iot_device(id, name) VALUES (77, '1号泵')")
    db.run(
      "INSERT INTO iot_rule_definition(id,rule_code,name,tenant_id,deleted,update_time) VALUES (9,'PUMP_HIGH','泵高温',2002,0,1)",
    )
    db.run(
      `UPDATE iot_fault_alarm SET tenant_id=2002, last_notified_at=1000, alarm_status='ACTIVE',
       rule_code='PUMP_HIGH', device_id=77, alarm_level='3', alarm_content='泵温度过高',
       metric_name='temperature', metric_value='88.5' WHERE id=1`,
    )
    const { alarms } = services(db)

    expect(await alarms.repeatTenants()).toEqual(['2002'])
    expect(await alarms.repeatNotificationEvents('2002')).toEqual([{
      eventId: '1',
      tenantId: '2002',
      level: 3,
      labels: { ruleCode: 'PUMP_HIGH', deviceId: '77' },
      variables: {
        alarmContent: '泵温度过高',
        deviceName: '1号泵',
        ruleCode: 'PUMP_HIGH',
        ruleName: '泵高温',
        deviceId: '77',
        metricName: 'temperature',
        metricValue: '88.5',
      },
    }])
    db.run(
      `UPDATE iot_fault_alarm SET tenant_id=2002, last_notified_at=1000, alarm_status=NULL,
       rule_code='PUMP_HIGH', device_id=77, alarm_level='3', alarm_content='泵温度过高'
       WHERE id=2`,
    )
    expect((await alarms.repeatNotificationEvents('2002', 100, '1')).map((item) => item.eventId))
      .toEqual(['2'])
    db.run('DELETE FROM iot_fault_alarm WHERE id = 1')
    // 迁移前未回填 alarm_status 的告警仍按 ACTIVE 参与重复提醒。
    expect(await alarms.repeatTenants()).toEqual(['2002'])
    expect((await alarms.repeatNotificationEvents('2002')).map((item) => item.eventId))
      .toEqual(['2'])
  })

  test('dueForRepeat 只允许 ACTIVE 告警在间隔后重复提醒', async () => {
    const db = memoryDb()
    db.run('UPDATE iot_fault_alarm SET tenant_id = 2002, last_notified_at = 1000 WHERE id = 1')
    const alarms = new AlarmRepository({
      dialect: 'sqlite',
      placeholder: 'positional',
      query: async (sql: string, params: unknown[]) => {
        const rows = db.query(sql).all(...(params as never[])) as Record<string, unknown>[]
        return { rows, rowCount: rows.length }
      },
      connection: () => ({ dialect: 'sqlite' as const, placeholder: 'positional' as const }),
    } as never)

    expect(await alarms.dueForRepeat('missing', 60, '2002', 120_000)).toBe(true)
    expect(await alarms.dueForRepeat('1', 60, '2002', 60_000)).toBe(false)
    expect(await alarms.dueForRepeat('1', 60, '2002', 61_000)).toBe(true)

    db.run("UPDATE iot_fault_alarm SET alarm_status = 'ACKNOWLEDGED' WHERE id = 1")
    expect(await alarms.dueForRepeat('1', 60, '2002', 120_000)).toBe(false)
  })

  test('dispatch 在重复提醒间隔内跳过发送', async () => {
    let inserted = 0
    let sends = 0
    const store = {
      insertDelivery: async () => {
        inserted += 1
        return '1'
      },
    }
    const sender = {
      send: async () => {
        sends += 1
        return { ok: true, externalId: 'sent', error: null }
      },
    }
    const alarms = {
      dueForRepeat: async () => false,
      markNotified: async () => true,
    }
    const resolver = {
      resolve: async () => ({
        plans: [{ ...plan(), repeatIntervalSeconds: 60 }],
        suppressed: false,
        reason: null,
      }),
    }
    const dispatcher = new NotificationDispatcher(
      resolver as never,
      store as never,
      sender as never,
      alarms as never,
    )

    expect(await dispatcher.dispatch({
      eventId: 'evt-repeat-window',
      tenantId: '2002',
      level: 3,
      labels: {},
      variables: {},
    })).toEqual({ planned: 1, sent: 0, failed: 0, suppressedReason: null })
    expect(inserted).toBe(0)
    expect(sends).toBe(0)
  })

  test('dispatchDueRepeats 只派发到期的重复计划', async () => {
    const inserted: DeliveryPlan[] = []
    const checkerCalls: Array<readonly [string, number]> = []
    const store = {
      insertDelivery: async (item: DeliveryPlan) => {
        inserted.push(item)
        return String(inserted.length)
      },
      markDeliverySent: async () => true,
    }
    const sender = {
      send: async () => ({ ok: true, externalId: 'repeat-sent', error: null }),
    }
    const alarms = {
      repeatNotificationEvents: async () => [{
        eventId: '1',
        tenantId: '2002',
        level: 3,
        labels: {},
        variables: {},
      }],
      dueForRepeat: async (alarmId: string, interval: number) => {
        checkerCalls.push([alarmId, interval] as const)
        return interval === 60
      },
      markNotified: async () => true,
    }
    const resolver = {
      resolve: async () => ({
        plans: [
          plan({ repeatIntervalSeconds: 30 }),
          plan({ repeatIntervalSeconds: 60, channel: 1 }),
          plan({ repeatIntervalSeconds: null }),
        ],
        suppressed: false,
        reason: null,
      }),
    }
    const dispatcher = new NotificationDispatcher(
      resolver as never,
      store as never,
      sender as never,
      alarms as never,
    )

    expect(await dispatcher.dispatchDueRepeats('2002')).toEqual({
      scanned: 1,
      planned: 1,
      sent: 1,
      failed: 0,
    })
    expect(checkerCalls).toEqual([['1', 30], ['1', 60]])
    expect(inserted.map((item) => item.repeatIntervalSeconds)).toEqual([60])
  })

  test('dispatchDueRepeats 单条候选失败不阻断后续告警', async () => {
    const errors: Array<readonly [string, string]> = []
    const inserted: DeliveryPlan[] = []
    const store = {
      insertDelivery: async (item: DeliveryPlan) => {
        inserted.push(item)
        return String(inserted.length)
      },
      markDeliverySent: async () => true,
    }
    const sender = {
      send: async () => ({ ok: true, externalId: 'repeat-sent', error: null }),
    }
    const alarms = {
      repeatNotificationEvents: async () => [
        { eventId: 'bad', tenantId: '2002', level: 3, labels: {}, variables: {} },
        { eventId: 'good', tenantId: '2002', level: 3, labels: {}, variables: {} },
      ],
      dueForRepeat: async () => true,
      markNotified: async () => true,
    }
    const resolver = {
      resolve: async (event: { readonly eventId: string }) => {
        if (event.eventId === 'bad') throw new Error('解析失败')
        return { plans: [plan({ repeatIntervalSeconds: 60 })], suppressed: false, reason: null }
      },
    }
    const dispatcher = new NotificationDispatcher(
      resolver as never,
      store as never,
      sender as never,
      alarms as never,
    )

    expect(await dispatcher.dispatchDueRepeats(
      '2002',
      100,
      (error, eventId) => errors.push([eventId, error instanceof Error ? error.message : String(error)]),
    )).toEqual({ scanned: 2, planned: 1, sent: 1, failed: 1 })
    expect(errors).toEqual([['bad', '解析失败']])
    expect(inserted).toHaveLength(1)
  })

  test('dispatchDueRepeats 用 keyset 游标跨轮遍历候选并回到起点', async () => {
    const calls: Array<string | null> = []
    let round = 0
    const alarms = {
      repeatNotificationEvents: async (_tenantId: string | null, _limit: number, after: string | null) => {
        calls.push(after)
        round += 1
        if (round === 1) return [{ eventId: '1', tenantId: '2002', level: 3, labels: {}, variables: {} }]
        if (round === 2) return [{ eventId: '2', tenantId: '2002', level: 3, labels: {}, variables: {} }]
        return []
      },
      dueForRepeat: async () => false,
      markNotified: async () => true,
    }
    const dispatcher = new NotificationDispatcher(
      { resolve: async () => ({ plans: [], suppressed: false, reason: null }) } as never,
      {} as never,
      {} as never,
      alarms as never,
    )

    expect((await dispatcher.dispatchDueRepeats('2002', 1)).scanned).toBe(1)
    expect((await dispatcher.dispatchDueRepeats('2002', 1)).scanned).toBe(1)
    expect((await dispatcher.dispatchDueRepeats('2002', 1)).scanned).toBe(0)
    expect(calls).toEqual([null, '1', '2'])
  })

  test('重复提醒 keyset 游标保留 19 位告警编号精度', async () => {
    const db = memoryDb()
    db.run("INSERT INTO iot_device(id, name) VALUES (77, '1号泵')")
    db.run(
      `INSERT INTO iot_fault_alarm(
         id, tenant_id, last_notified_at, alarm_status, rule_code, device_id,
         alarm_level, alarm_content, deleted
       ) VALUES (?, 2002, 1000, 'ACTIVE', 'PUMP_HIGH', 77, '3', '泵温度过高', 0)`,
      ['9223372036854775807'],
    )
    const { alarms } = services(db)

    expect((await alarms.repeatNotificationEvents(
      '2002',
      1,
      '9223372036854775806',
    )).map((event) => event.eventId)).toEqual(['9223372036854775807'])
    expect(await alarms.repeatNotificationEvents('2002', 1, '9223372036854775807'))
      .toEqual([])
  })

  test('markNotified 只回写精确租户的告警', async () => {
    const db = memoryDb()
    db.run('UPDATE iot_fault_alarm SET tenant_id = 2002 WHERE id = 1')
    db.run('UPDATE iot_fault_alarm SET tenant_id = 2003 WHERE id = 2')
    const execute = async (sql: string, params: readonly unknown[] = []) => {
      const result = db.prepare(sql).run(...(params as never[]))
      return { rows: [], rowCount: result.changes }
    }
    const alarms = new AlarmRepository({
      dialect: 'sqlite',
      placeholder: 'positional',
      query: execute,
      client: () => fakeSqlClient(execute, 'positional'),
      connection: () => ({ dialect: 'sqlite' as const, placeholder: 'positional' as const }),
    } as never)

    expect(await alarms.markNotified('1', '2003')).toBe(false)
    let first = db.query('SELECT last_notified_at FROM iot_fault_alarm WHERE id = 1')
      .get() as Record<string, unknown>
    expect(first.last_notified_at).toBeNull()

    expect(await alarms.markNotified('1', '2002')).toBe(true)
    first = db.query('SELECT last_notified_at FROM iot_fault_alarm WHERE id = 1')
      .get() as Record<string, unknown>
    expect(first.last_notified_at).not.toBeNull()
  })

  test('回执主键无效时不发送消息', async () => {
    let sends = 0
    const store = {
      insertDelivery: async () => '',
    }
    const sender = {
      send: async () => {
        sends += 1
        return { ok: true, externalId: 'should-not-send', error: null }
      },
    }
    const alarms = { markNotified: async () => undefined }
    const resolver = {
      resolve: async () => ({
        plans: [plan()],
        suppressed: false,
        reason: null,
      }),
    }
    const dispatcher = new NotificationDispatcher(
      resolver as never,
      store as never,
      sender as never,
      alarms as never,
    )

    expect(await dispatcher.dispatchPlans([plan()], null)).toEqual({
      planned: 1,
      sent: 0,
      failed: 0,
      suppressedReason: null,
    })
    expect(await dispatcher.dispatch({
      eventId: 'evt-no-receipt',
      tenantId: null,
      level: 3,
      labels: {},
      variables: {},
    })).toEqual({
      planned: 1,
      sent: 0,
      failed: 0,
      suppressedReason: null,
    })
    expect(sends).toBe(0)
  })

  test('回执写库按 JVM 截断收件人、正文与失败原因', async () => {
    const db = memoryDb()
    const { store } = services(db)
    const id = await store.insertDelivery(plan({
      recipient: 'r'.repeat(1001),
      message: 'm'.repeat(2001),
    }), null)

    let row = db.query('SELECT recipient, message FROM iot_notify_delivery WHERE CAST(id AS TEXT) = ?')
      .get(id) as Record<string, unknown>
    expect(row.recipient).toBe('r'.repeat(1000))
    expect(row.message).toBe('m'.repeat(2000))

    await store.markDeliveryFailed(id, 'e'.repeat(1001))
    row = db.query('SELECT error FROM iot_notify_delivery WHERE CAST(id AS TEXT) = ?')
      .get(id) as Record<string, unknown>
    expect(row.error).toBe('e'.repeat(1000))

    const retryId = await store.insertDelivery(plan({ eventId: 'retry' }), null)
    await store.markDeliveryRetrying(retryId, 'x'.repeat(1001))
    row = db.query('SELECT error FROM iot_notify_delivery WHERE CAST(id AS TEXT) = ?')
      .get(retryId) as Record<string, unknown>
    expect(row.error).toBe('x'.repeat(1000))
  })

  test('dispatch：WS 渠道成功 → SENT + external_id', async () => {
    const db = memoryDb()
    const { store, dispatcher } = services(db)
    const summary = await dispatcher.dispatchPlans([plan({ channel: 4 })], null)
    expect(summary.planned).toBe(1)
    expect(summary.sent).toBe(1)
    expect(summary.failed).toBe(0)
    const row = db.query('SELECT state, attempts, external_id FROM iot_notify_delivery').get() as Record<string, unknown>
    expect(row.state).toBe('SENT')
    expect(row.attempts).toBe(1)
    expect(String(row.external_id)).toBe('ws:evt-1')
  })

  test('dispatch：成功后回写告警 last_notified_at，失败不回写', async () => {
    const db = memoryDb()
    const { dispatcher } = services(db)
    // 告警 id 必须是十进制，否则 idEquals 生成恒假谓词。
    await dispatcher.dispatchPlans([
      plan({ eventId: '1', channel: 4 }),
      plan({ eventId: '2', channel: 2 }),
    ], null)
    const rows = db.query('SELECT id, last_notified_at FROM iot_fault_alarm ORDER BY id').all() as Record<string, unknown>[]
    expect(rows[0]?.last_notified_at).not.toBeNull()
    expect(rows[1]?.last_notified_at).toBeNull()
  })

  test('dispatch：短信/邮件未装配 → FAILED 且 error 非空', async () => {
    const db = memoryDb()
    const { dispatcher } = services(db)
    const summary = await dispatcher.dispatchPlans([
      plan({ channel: 1, eventId: 'sms' }),
      plan({ channel: 2, eventId: 'mail' }),
    ], null)
    expect(summary.failed).toBe(2)
    const rows = db.query('SELECT state, error FROM iot_notify_delivery ORDER BY id').all() as Record<string, unknown>[]
    expect(rows).toHaveLength(2)
    expect(rows.every((row) => row.state === 'FAILED' && String(row.error).length > 0)).toBe(true)
  })

  test('dispatch：站内信真落库 system_user_message', async () => {
    const db = memoryDb()
    const { dispatcher } = services(db)
    await dispatcher.dispatchPlans([plan({ channel: 3, recipient: '88' })], '1')
    const row = db.query('SELECT state FROM iot_notify_delivery').get() as Record<string, unknown>
    expect(row.state).toBe('SENT')
    const messages = db.query('SELECT id, user_id, type, source_id, creator, updater, content FROM system_user_message')
      .all() as Record<string, unknown>[]
    expect(messages).toHaveLength(1)
    // PG 的 id 是 bigint：`${Date.now()}-${random}` 会直接报 invalid input syntax。
    expect(String(messages[0]?.id)).toMatch(/^\d+$/)
    expect(messages[0]?.user_id).toBe(88)
    expect(messages[0]?.type).toBe('alarm_notify')
    expect(String(messages[0]?.source_id)).toBe('1')
    expect(messages[0]?.creator).toBeNull()
    expect(messages[0]?.updater).toBeNull()
    expect(String(messages[0]?.content)).toContain('温度过高')
  })

  test('dispatch：站内信 19 位用户编号按十进制原文落库，不经过 Number', async () => {
    const db = memoryDb()
    const { dispatcher } = services(db)
    const summary = await dispatcher.dispatchPlans([
      plan({ channel: 3, recipient: LARGE_USER }),
    ], '1')
    expect(summary.sent).toBe(1)
    const message = db.query('SELECT CAST(user_id AS TEXT) AS user_id FROM system_user_message')
      .get() as Record<string, unknown>
    expect(message.user_id).toBe(LARGE_USER)
  })

  test('dispatch：站内信外壳按 code 读取，JVM publisher 不再额外过滤 status', async () => {
    const db = memoryDb()
    db.run("DELETE FROM system_notify_template WHERE code = 'alarm_notify'")
    db.run(
      `INSERT INTO system_notify_template(code, content, status)
       VALUES ('alarm_notify', '停用外壳{{content}}', 0)`,
    )
    const { dispatcher } = services(db)
    await dispatcher.dispatchPlans([plan({ channel: 3, recipient: '88' })], '1')
    const message = db.query('SELECT content FROM system_user_message').get() as Record<string, unknown>
    expect(message.content).toBe('停用外壳温度过高')
  })

  test('dispatch：alarm_notify 缺失时站内信明确失败，不回退伪造成功', async () => {
    const db = memoryDb()
    db.run("DELETE FROM system_notify_template WHERE code = 'alarm_notify'")
    const { dispatcher } = services(db)
    const summary = await dispatcher.dispatchPlans([plan({ channel: 3, recipient: '88' })], '1')
    expect(summary.sent).toBe(0)
    expect(summary.failed).toBe(1)
    const row = db.query('SELECT state, error FROM iot_notify_delivery').get() as Record<string, unknown>
    expect(row.state).toBe('FAILED')
    expect(String(row.error)).toContain('消息模板不存在')
    expect(db.query('SELECT COUNT(*) AS n FROM system_user_message').get()).toEqual({ n: 0 })
  })

  test('retry：回执租户原文直接传给发送器，19 位不经过 Number', async () => {
    const sends: Array<{ plan: DeliveryPlan; tenantId: string | null }> = []
    const execute = async (sql: string) => {
      if (/FROM iot_notify_delivery/i.test(sql)) {
        return {
          rows: [{
            id: '41',
            tenant_id: LARGE_TENANT,
            event_id: 'evt-large',
            policy_id: '7',
            channel: 3,
            recipient: '88',
            message: '温度过高',
            repeat_interval_seconds: null,
            attempts: 1,
          }],
          rowCount: 1,
        }
      }
      return { rows: [], rowCount: 1 }
    }
    const client = fakeSqlClient(execute, 'positional')
    const grm = {
      dialect: 'sqlite',
      placeholder: 'positional',
      query: execute,
      client: () => client,
      connection: () => ({ dialect: 'sqlite' as const, placeholder: 'positional' as const }),
    }
    const sender = {
      send: async (plan: DeliveryPlan, tenantId: string | null) => {
        sends.push({ plan, tenantId })
        return { ok: true, externalId: 'retry-ok', error: null }
      },
    }
    const store = new DeliveryRepository(grm as never)
    const dispatcher = new NotificationDispatcher(
      {} as never,
      store,
      sender,
      new AlarmRepository(grm as never),
    )

    await dispatcher.retryPending(LARGE_TENANT, 10)
    expect(sends).toHaveLength(1)
    expect(sends[0]?.tenantId).toBe(LARGE_TENANT)
    expect(typeof sends[0]?.tenantId).toBe('string')
  })

  test('retry：失败保持 PENDING 且 attempts 递增，达到 5 次标 FAILED 放弃', async () => {
    const db = memoryDb()
    const { store, dispatcher } = services(db)
    const id = await store.insertDelivery(plan({ channel: 4 }), null)
    // 让 sender 失败：渠道 99 未知
    db.run(`UPDATE iot_notify_delivery SET channel=99 WHERE CAST(id AS TEXT) = ?`, [id])
    const first = await dispatcher.retryPending(null, 10)
    expect(first.retried).toBe(1)
    let row = db.query('SELECT state, attempts, error FROM iot_notify_delivery').get() as Record<string, unknown>
    expect(row.state).toBe('PENDING')
    expect(row.attempts).toBe(1)
    expect(String(row.error)).toContain('未知渠道')

    // attempts 从 1 起：再失败 4 次到 5，第 6 次取到 attempts>=5 才 abandon。
    for (let i = 1; i <= MAX_ATTEMPTS; i += 1) await dispatcher.retryPending(null, 10)
    row = db.query('SELECT state, attempts, error FROM iot_notify_delivery').get() as Record<string, unknown>
    expect(row.state).toBe('FAILED')
    expect(String(row.error)).toContain('重试超过 5 次，已放弃')
  })

  test('retry：PENDING 重试成功 → SENT', async () => {
    const db = memoryDb()
    const { store, dispatcher } = services(db)
    const id = await store.insertDelivery(plan({ channel: 4 }), null)
    db.run(`UPDATE iot_notify_delivery SET channel=99 WHERE CAST(id AS TEXT) = ?`, [id])
    await dispatcher.retryPending(null, 10)
    db.run(`UPDATE iot_notify_delivery SET channel=4 WHERE CAST(id AS TEXT) = ?`, [id])
    const success = await dispatcher.retryPending(null, 10)
    expect(success.retried).toBe(1)
    const row = db.query('SELECT state, sent_at FROM iot_notify_delivery').get() as Record<string, unknown>
    expect(row.state).toBe('SENT')
    expect(row.sent_at).not.toBeNull()
  })

  test('retry：只处理访问租户的回执，别租户与全局 PENDING 原样保留', async () => {
    const db = memoryDb()
    const { store, dispatcher } = services(db)
    const ownId = await store.insertDelivery(plan({ eventId: 'own', channel: 4 }), '2003')
    const otherId = await store.insertDelivery(plan({ eventId: 'other', channel: 4 }), '2002')
    const globalId = await store.insertDelivery(plan({ eventId: 'global', channel: 4 }), null)

    await dispatcher.retryPending('2003', 10)

    const rows = db.query('SELECT CAST(id AS TEXT) AS id, state FROM iot_notify_delivery ORDER BY id')
      .all() as Array<{ id: string; state: string }>
    expect(rows.find((row) => row.id === ownId)?.state).toBe('SENT')
    expect(rows.find((row) => row.id === otherId)?.state).toBe('PENDING')
    expect(rows.find((row) => row.id === globalId)?.state).toBe('PENDING')
  })

  test('retry：空访问租户只处理全局回执，租户回执不被重试', async () => {
    const db = memoryDb()
    const { store, dispatcher } = services(db)
    const ownId = await store.insertDelivery(plan({ eventId: 'tenant', channel: 4 }), '2003')
    const otherId = await store.insertDelivery(plan({ eventId: 'other', channel: 4 }), '2002')
    const globalId = await store.insertDelivery(plan({ eventId: 'global', channel: 4 }), null)

    await dispatcher.retryPending(null, 10)

    const rows = db.query('SELECT CAST(id AS TEXT) AS id, state FROM iot_notify_delivery ORDER BY id')
      .all() as Array<{ id: string; state: string }>
    expect(rows.find((row) => row.id === ownId)?.state).toBe('PENDING')
    expect(rows.find((row) => row.id === otherId)?.state).toBe('PENDING')
    expect(rows.find((row) => row.id === globalId)?.state).toBe('SENT')
  })

  test('pendingPlans：SQLite 跨一位数后仍按整数编号取待投递回执', async () => {
    const db = memoryDb()
    const { store } = services(db)
    const insert = db.prepare(
      `INSERT INTO iot_notify_delivery(
         id, tenant_id, event_id, policy_id, channel, recipient, message, state, attempts, created_at
       ) VALUES (?, NULL, ?, 1, 4, '1001', 'm', 'PENDING', 0, ?)`,
    )
    for (let id = 8; id <= 13; id += 1) insert.run(id, `event-${id}`, id)

    const pending = await store.pendingPlans(null, 20)
    expect(pending.map((item) => item.id)).toEqual(['8', '9', '10', '11', '12', '13'])
  })
})
