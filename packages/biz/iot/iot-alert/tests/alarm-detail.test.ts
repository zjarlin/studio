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
            to_state: 'FIRING',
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
          lifecycle_state: 'FIRING',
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
    expect(detail.lifecycleState).toBe('FIRING')
    expect(detail.events[0]?.id).toBe('91')
    expect(detail.deliveries[0]?.id).toBe('77')
  })
})
