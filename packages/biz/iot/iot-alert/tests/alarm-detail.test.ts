/**
 * `/iot/alarm-lifecycle/detail` 的 PG 方言回归。
 *
 * 曾经的 500：生命周期事件查询直接用了 `idEqualsParam()`，产出 `?::bigint`
 * 却没经过 `d.sql()` 改写，PG 驱动收到带 `?` 的 SQL 直接报错。SQLite 单测
 * 用 `?` 占位符所以一直绿，必须在这里显式按 numbered 方言断言。
 */
import { describe, expect, test } from 'bun:test'
import { AlarmRepository } from '../backend/service/alarm-repository.ts'

const ALARM_ID = '2122953578135658496'

type Call = { readonly sql: string; readonly params: readonly unknown[] }

function fakePostgresDb(): { store: AlarmRepository; calls: Call[] } {
  const calls: Call[] = []
  const db = {
    connection: () => ({ dialect: 'postgres' as const, placeholder: 'numbered' as const }),
    query: async (sql: string, params: readonly unknown[] = []) => {
      calls.push({ sql, params })
      if (sql.includes('FROM iot_alarm_lifecycle_event')) {
        return {
          rows: [{
            id: '91',
            event_type: 'STATE_CHANGE',
            from_state: null,
            to_state: 'ACTIVE',
            actor_id: null,
            note: null,
            occurred_at: new Date('2026-11-30T05:00:00.000Z'),
          }],
          rowCount: 1,
        }
      }
      if (sql.includes('FROM iot_notify_delivery')) {
        return {
          rows: [{
            id: '77',
            event_id: ALARM_ID,
            channel: 4,
            recipient: '1001',
            state: 'SENT',
            attempts: 1,
            sent_at: new Date('2026-11-30T05:01:00.000Z'),
            error: null,
            created_at: new Date('2026-11-30T05:00:01.000Z'),
          }],
          rowCount: 1,
        }
      }
      return {
        rows: [{
          id: ALARM_ID,
          alarm_status: 'ACTIVE',
          firing_since: new Date('2026-11-30T05:00:00.000Z'),
          clear_since: null,
          ack_by: null,
          ack_at: null,
          last_notified_at: null,
          recover_time: null,
        }],
        rowCount: 1,
      }
    },
    transaction: async <T>(fn: (session: never) => Promise<T>): Promise<T> => await fn(db as never),
  }
  return { store: new AlarmRepository(db as never), calls }
}

describe('告警生命周期 detail：PG 方言', () => {
  test('三条查询都生成 $n 占位符，不再把裸 ? 交给 PG', async () => {
    const { store, calls } = fakePostgresDb()
    const detail = await store.detail(ALARM_ID)

    expect(calls).toHaveLength(3)
    for (const call of calls) {
      expect(call.sql).not.toContain('?')
    }

    const alarmSql = calls[0]!.sql
    expect(alarmSql).toContain('id = $1::bigint')
    expect(calls[0]!.params).toEqual([ALARM_ID])

    const eventSql = calls[1]!.sql
    expect(eventSql).toContain('alarm_id = $1::bigint')
    expect(eventSql).toContain('CAST(id AS TEXT) AS id')
    expect(calls[1]!.params).toEqual([ALARM_ID])

    const deliverySql = calls[2]!.sql
    expect(deliverySql).toContain('CAST(id AS TEXT) AS id')
    expect(calls[2]!.params).toEqual([ALARM_ID])

    expect(detail.alarmId).toBe(ALARM_ID)
    expect(detail.alarmStatus).toBe('ACTIVE')
    expect(detail.events[0]?.id).toBe('91')
    expect(detail.deliveries[0]?.id).toBe('77')
  })
})

describe('告警生命周期三态流转', () => {
  function fakeLifecycleDb(currentState: string | null): { store: AlarmRepository; calls: Call[] } {
    const calls: Call[] = []
    const db = {
      connection: () => ({
        dialect: 'postgres' as const,
        placeholder: 'numbered' as const,
        transaction: async <T>(fn: (session: never) => Promise<T>): Promise<T> => await fn(db as never),
      }),
      query: async (sql: string, params: readonly unknown[] = []) => {
        calls.push({ sql, params })
        if (sql.includes('FROM iot_fault_alarm')) {
          return { rows: [{ alarm_status: currentState }], rowCount: 1 }
        }
        return { rows: [], rowCount: 1 }
      },
    }
    return { store: new AlarmRepository(db as never), calls }
  }

  test('recover 记录 from_state，唯一状态列 alarm_status 写 RECOVERED', async () => {
    const { store, calls } = fakeLifecycleDb('ACTIVE')
    expect(await store.recover(ALARM_ID, '1001')).toBe(true)

    const update = calls.find((call) => call.sql.includes('UPDATE iot_fault_alarm'))!
    expect(update.sql).toContain('alarm_status=$1')
    expect(update.sql).toContain('recover_time=')
    expect(update.params).toEqual(['RECOVERED', ALARM_ID])

    const event = calls.find((call) => call.sql.includes('INSERT INTO iot_alarm_lifecycle_event'))!
    expect(event.sql).toContain('from_state')
    expect(event.params).toEqual([ALARM_ID, 'MANUAL_RECOVER', 'ACTIVE', 'RECOVERED', '1001', null])
  })

  test('acknowledge 写 ACKNOWLEDGED 且带上 ack_by/ack_at', async () => {
    const { store, calls } = fakeLifecycleDb('ACTIVE')
    expect(await store.acknowledge(ALARM_ID, '1001')).toBe(true)

    const update = calls.find((call) => call.sql.includes('UPDATE iot_fault_alarm'))!
    expect(update.sql).toContain('alarm_status=$1')
    expect(update.sql).toContain('ack_at=')
    expect(update.params).toEqual(['ACKNOWLEDGED', '1001', ALARM_ID])

    const event = calls.find((call) => call.sql.includes('INSERT INTO iot_alarm_lifecycle_event'))!
    expect(event.params).toEqual([ALARM_ID, 'ACK', 'ACTIVE', 'ACKNOWLEDGED', '1001', null])
  })

  test('已是 RECOVERED 时重复恢复不再产生事件', async () => {
    const { store, calls } = fakeLifecycleDb('RECOVERED')
    expect(await store.recover(ALARM_ID, '1001')).toBe(false)
    expect(calls.some((call) => call.sql.includes('UPDATE iot_fault_alarm'))).toBe(false)
    expect(calls.some((call) => call.sql.includes('INSERT INTO iot_alarm_lifecycle_event'))).toBe(false)
  })
})

describe('告警记录分页', () => {
  test('列表行透出 alarm_status 供「告警状态」列展示', async () => {
    const calls: Call[] = []
    const db = {
      connection: () => ({ dialect: 'postgres' as const, placeholder: 'numbered' as const }),
      query: async (sql: string, params: readonly unknown[] = []) => {
        calls.push({ sql, params })
        if (sql.includes('SELECT COUNT(*) AS n')) return { rows: [{ n: 1 }], rowCount: 1 }
        if (sql.includes('JOIN base_node_relation')) return { rows: [], rowCount: 0 }
        return {
          rows: [{
            id: ALARM_ID,
            device_id: null,
            processor_id: null,
            rule_name: 'temp_high',
            alarm_level: '3',
            alarm_status: 'ACKNOWLEDGED',
            alarm_content: '1号泵温度过高',
            alarm_time: new Date('2026-12-02T05:00:00.000Z'),
            process_status: 'PENDING',
            process_description: null,
            process_time: null,
          }],
          rowCount: 1,
        }
      },
    }
    const store = new AlarmRepository(db as never)
    const page = await store.page({ pageNo: 1, pageSize: 10 })
    expect(page.list).toHaveLength(1)
    expect(page.list[0]?.alarmStatus).toBe('ACKNOWLEDGED')
    const listQuery = calls.find((call) => call.sql.includes('ORDER BY a.alarm_time'))!
    expect(listQuery.sql).toContain('a.alarm_status')
  })
})
