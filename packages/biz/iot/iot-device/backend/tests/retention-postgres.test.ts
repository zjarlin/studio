import { Client } from 'pg'
import { describe, expect, test } from 'bun:test'
import { recordRawSqlMeta } from '@zjarlin/tgm-ext/backend'
import { pruneAggregates, type RetentionDb } from '../runtime/retention.ts'

const url = process.env.TS_RETENTION_PG_URL
const PG = url === undefined ? describe.skip : describe
const DAY = 24 * 60 * 60 * 1000
const NOW = Date.UTC(2026, 11, 11, 12)

PG('事件与聚合保留期（真实 PostgreSQL）', () => {
  test('只删已派发旧事件并同步清理账本，未派发事件和边界行保留', async () => {
    const client = new Client({ connectionString: url })
    await client.connect()
    const query = async <R extends object>(text: string, params: readonly unknown[] = []) => {
      const result = await client.query(text, params as never[])
      return { rows: result.rows as R[], rowCount: result.rowCount ?? 0 }
    }
    const rawSql = async (text: string, params: readonly unknown[] = []) => {
      const result = await client.query(text, params as never[])
      const columns = result.fields.map((field) => field.name)
      const rows = result.rows.map((row) =>
        columns.map((column) => (row as Record<string, unknown>)[column]))
      recordRawSqlMeta(rows, { columns, rowCount: result.rowCount ?? 0 })
      return rows
    }
    const db: RetentionDb = {
      dialect: () => 'postgres',
      query,
      client: () => ({ rawSql }) as never,
    }
    try {
      await client.query('DROP SCHEMA IF EXISTS iot_retention_case CASCADE')
      await client.query('CREATE SCHEMA iot_retention_case')
      await client.query('SET search_path TO iot_retention_case')
      await client.query(`CREATE TABLE iot_aggregate_telemetry (
        id BIGINT GENERATED ALWAYS AS IDENTITY,
        sampled_at TIMESTAMPTZ NOT NULL,
        identifier TEXT NOT NULL
      ) PARTITION BY RANGE (sampled_at)`)
      await client.query(`CREATE TABLE iot_aggregate_telemetry_202605
        PARTITION OF iot_aggregate_telemetry FOR VALUES FROM ('2026-05-01') TO ('2026-06-01')`)
      await client.query(`CREATE TABLE iot_aggregate_telemetry_202606
        PARTITION OF iot_aggregate_telemetry FOR VALUES FROM ('2026-06-01') TO ('2026-07-01')`)
      await client.query(`CREATE TABLE iot_alarm_event_outbox (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        event_type TEXT NOT NULL,
        payload JSONB NOT NULL,
        created_at TIMESTAMPTZ NOT NULL
      )`)
      await client.query(`CREATE TABLE iot_observed_event (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        received_at TIMESTAMPTZ NOT NULL,
        rule_dispatched_at TIMESTAMPTZ
      )`)
      await client.query(`CREATE TABLE iot_rule_event_consume (
        observed_event_id BIGINT NOT NULL,
        rule_version_id BIGINT NOT NULL,
        state TEXT NOT NULL,
        consumed_at TIMESTAMPTZ,
        updated_at TIMESTAMPTZ NOT NULL,
        PRIMARY KEY (observed_event_id, rule_version_id)
      )`)

      const at = (daysAgo: number): string => new Date(NOW - daysAgo * DAY).toISOString()
      await client.query(
        'INSERT INTO iot_aggregate_telemetry(sampled_at, identifier) VALUES ($1, $2), ($3, $4)',
        [at(200), 'old', at(179), 'kept'],
      )
      await client.query(
        `INSERT INTO iot_alarm_event_outbox(event_type, payload, created_at)
         VALUES ('ALARM', '{}'::jsonb, $1), ('ALARM', '{}'::jsonb, $2)`,
        [at(200), at(179)],
      )
      const oldDispatched = (await client.query<{ id: string }>(
        `INSERT INTO iot_observed_event(received_at, rule_dispatched_at)
         VALUES ($1, $1) RETURNING id::text AS id`,
        [at(200)],
      )).rows[0]!.id
      const oldPending = (await client.query<{ id: string }>(
        `INSERT INTO iot_observed_event(received_at, rule_dispatched_at)
         VALUES ($1, NULL) RETURNING id::text AS id`,
        [at(200)],
      )).rows[0]!.id
      await client.query(
        `INSERT INTO iot_observed_event(received_at, rule_dispatched_at)
         VALUES ($1, $1)`,
        [at(179)],
      )
      await client.query(
        `INSERT INTO iot_rule_event_consume(
           observed_event_id, rule_version_id, state, consumed_at, updated_at
         ) VALUES ($1, 1, 'COMPLETED', $2, $2), ($1, 2, 'COMPLETED', $2, $2)`,
        [oldDispatched, at(200)],
      )
      await client.query(
        `INSERT INTO iot_rule_event_consume(
           observed_event_id, rule_version_id, state, consumed_at, updated_at
         ) VALUES (999999, 1, 'COMPLETED', $1, $1)`,
        [at(200)],
      )

      expect(await pruneAggregates(db, 180, NOW)).toBe(3)
      const counts = (await client.query<{
        readonly history: string
        readonly outbox: string
        readonly events: string
        readonly consume: string
        readonly pending: string
      }>(
        `SELECT
           (SELECT COUNT(*) FROM iot_aggregate_telemetry)::text AS history,
           (SELECT COUNT(*) FROM iot_alarm_event_outbox)::text AS outbox,
           (SELECT COUNT(*) FROM iot_observed_event)::text AS events,
           (SELECT COUNT(*) FROM iot_rule_event_consume)::text AS consume,
           (SELECT COUNT(*) FROM iot_observed_event WHERE id = $1::bigint)::text AS pending`,
        [oldPending],
      )).rows[0]!
      expect(counts).toEqual({ history: '1', outbox: '1', events: '2', consume: '0', pending: '1' })
      expect(await pruneAggregates(db, 180, NOW)).toBe(0)
    } finally {
      await client.query('DROP SCHEMA IF EXISTS iot_retention_case CASCADE').catch(() => undefined)
      await client.end()
    }
  }, 30_000)
})
