/**
 * 纯 TS worker 的写侧：采集样本落库 + 操作记录领单/回写。
 *
 * 与 Kotlin `TelemetryStore` 对齐的口径：
 * - 写入前复核装配的 `revision + enabled`，改版后旧任务采到的值不再落库；
 * - latest 每条都写（实时画面不因历史压缩滞后），history 当前实现不压缩，
 *   宁可多写也不丢点；`historyPrecision` 留待后续接入压缩缓冲；
 * - 采集状态按「有没有读到东西」分 RUNNING / DEGRADED / ERROR；
 * - 操作记录用 `PENDING → RUNNING → SUCCEEDED|FAILED`，进程重启时把遗留的
 *   RUNNING 放回 PENDING。
 *
 * 跨方言：PG 用 `?::jsonb` + ISO 时间，SQLite 用裸 `?` + 毫秒整数。
 */
import type { LegacyDbConnection } from '@zjarlin/ts-grm-ext'
import type { AssemblyView, PropertySample } from '../../shared/index.ts'

export interface ActiveAssembly {
  readonly nodeId: string
  readonly deviceId: string
  readonly tenantId: number | null
  readonly revision: string
}

export interface CollectionCheckpoint {
  readonly connectionId: string
  readonly nextPollAt: number
  readonly failures: number
}

export interface ClaimedOperation {
  readonly id: string
  readonly nodeId: string
  readonly deviceId: string
  readonly tenantId: number | null
  readonly kind: string
  readonly key: string
  readonly revision: string
  readonly input: unknown
}

export interface OperationDb extends Pick<LegacyDbConnection, 'dialect' | 'query' | 'transaction'> {}

export class RuntimeTelemetryStore {
  constructor(private readonly db: OperationDb) {}

  /** 启动时把上次崩溃遗留的在途指令重新放回队列。单 worker 语义。 */
  async requeueRunning(): Promise<number> {
    const result = await this.db.query(this.sql('UPDATE iot_operation SET state = ? WHERE state = ?'),
      ['PENDING', 'RUNNING'])
    return result.affected
  }

  /** `TelemetryStore.active()`：只看设备装配，且 enabled + 未归档。 */
  async active(): Promise<readonly ActiveAssembly[]> {
    const rows = await this.db.query<Record<string, unknown>>(this.sql(
      `SELECT CAST(n.id AS TEXT) AS node_id, CAST(n.source_id AS TEXT) AS device_id, `
      + `CAST(n.tenant_id AS TEXT) AS tenant_id, CAST(s.revision AS TEXT) AS revision `
      + `FROM iot_node n JOIN iot_assembly_state s ON s.owner_id = n.id `
      + `WHERE n.kind = ? AND n.archived = ? AND s.enabled = ? ORDER BY n.id`,
    ), ['DEVICE', this.bool(false), this.bool(true)])
    return rows.rows.map((row) => ({
      nodeId: text(row.node_id),
      deviceId: text(row.device_id),
      tenantId: numberOrNull(row.tenant_id),
      revision: text(row.revision) || '0',
    }))
  }

  /** `TelemetryStore.checkpoints()`：只认当前 revision，改版后从头开始。 */
  async checkpoints(nodeId: string, revision: string): Promise<ReadonlyMap<string, CollectionCheckpoint>> {
    const rows = await this.db.query<Record<string, unknown>>(this.sql(
      `SELECT CAST(connection_id AS TEXT) AS connection_id, next_poll_at, failures `
      + `FROM iot_connection_collection_state `
      + `WHERE CAST(device_node_id AS TEXT) = ? AND CAST(configuration_revision AS TEXT) = ?`,
    ), [nodeId, revision])
    return new Map(rows.rows.map((row) => [text(row.connection_id), {
      connectionId: text(row.connection_id),
      nextPollAt: epochMillis(row.next_poll_at) ?? Date.now(),
      failures: Number(row.failures ?? 0),
    }]))
  }

  /**
   * `TelemetryStore.append()`：revision 守卫 + history/latest/状态三张表同事务。
   * 返回 false 表示装配已改版或停用，调用方应结束这条采集任务。
   */
  async append(
    view: AssemblyView,
    connectionId: string,
    samples: readonly PropertySample[],
    nextPollAt: number,
    failures: number,
    connectionError?: string,
  ): Promise<boolean> {
    return await this.db.transaction(async (session) => {
      const current = await session.query<Record<string, unknown>>(this.sql(
        `SELECT 1 FROM iot_assembly_state s JOIN iot_node n ON n.id = s.owner_id `
        + `WHERE CAST(s.owner_id AS TEXT) = ? AND CAST(s.revision AS TEXT) = ? `
        + `AND s.enabled = ? AND n.archived = ?`,
      ), [view.nodeId, view.revision, this.bool(true), this.bool(false)])
      if (current.rows.length === 0) return false

      const now = this.timeValue(Date.now())
      if (samples.length > 0 && !this.isSqlite) {
        await session.query(this.sql('SELECT iot_ensure_aggregate_partition(?)'), [this.timeValue(Date.now())])
      }
      for (const sample of samples) {
        await session.query(this.sql(
          `INSERT INTO iot_aggregate_telemetry(sampled_at,property_id,device_node_id,configuration_revision,`
          + `identifier,value,raw_value,quality,source_time,error,tenant_id) `
          + `VALUES (?,?,?,?,?,${this.jsonParam()},${this.jsonParam()},?,?,?,(SELECT tenant_id FROM iot_node WHERE id = ?))`,
        ), [
          now, this.id(sample.propertyId), this.id(view.nodeId), view.revision, sample.key,
          JSON.stringify(sample.value ?? null), JSON.stringify(sample.rawValue ?? null),
          sample.quality,
          sample.sourceTimeMillis === undefined ? null : this.timeValue(sample.sourceTimeMillis),
          clip(sample.error),
          this.id(view.nodeId),
        ])
        await session.query(this.sql(
          `INSERT INTO iot_aggregate_latest(property_id,device_node_id,sampled_at,identifier,value,raw_value,`
          + `quality,source_time,error) VALUES (?,?,?,?,${this.jsonParam()},${this.jsonParam()},?,?,?) `
          + `ON CONFLICT(property_id) DO UPDATE SET sampled_at = EXCLUDED.sampled_at, `
          + `identifier = EXCLUDED.identifier, value = EXCLUDED.value, raw_value = EXCLUDED.raw_value, `
          + `quality = EXCLUDED.quality, source_time = EXCLUDED.source_time, error = EXCLUDED.error `
          + `WHERE iot_aggregate_latest.sampled_at <= EXCLUDED.sampled_at`,
        ), [
          this.id(sample.propertyId), this.id(view.nodeId), now, sample.key,
          JSON.stringify(sample.value ?? null), JSON.stringify(sample.rawValue ?? null),
          sample.quality,
          sample.sourceTimeMillis === undefined ? null : this.timeValue(sample.sourceTimeMillis),
          clip(sample.error),
        ])
      }

      const healthy = samples.filter((sample) => sample.quality === 'OK').length
      const firstBad = samples.find((sample) => sample.quality !== 'OK')
      const error = connectionError ?? (firstBad === undefined ? undefined : firstBad.error ?? firstBad.quality)
      const state = connectionError !== undefined || samples.length === 0
        ? 'ERROR'
        : healthy === samples.length ? 'RUNNING' : healthy > 0 ? 'DEGRADED' : 'ERROR'
      await session.query(this.sql(
        `INSERT INTO iot_connection_collection_state(device_node_id,connection_id,configuration_revision,`
        + `last_attempt_at,last_success_at,next_poll_at,failures,state,error) `
        + `VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(device_node_id,connection_id) DO UPDATE SET `
        + `configuration_revision = EXCLUDED.configuration_revision, `
        + `last_attempt_at = EXCLUDED.last_attempt_at, `
        + `last_success_at = COALESCE(EXCLUDED.last_success_at, iot_connection_collection_state.last_success_at), `
        + `next_poll_at = EXCLUDED.next_poll_at, failures = EXCLUDED.failures, `
        + `state = EXCLUDED.state, error = EXCLUDED.error`,
      ), [
        this.id(view.nodeId), this.id(connectionId), view.revision, now,
        healthy > 0 ? now : null, this.timeValue(nextPollAt), failures, state, clip(error),
      ])
      return true
    })
  }

  /** 查 PENDING 并乐观置 RUNNING，避免同一条指令被两个循环重复下发。 */
  async claimOperations(limit: number): Promise<readonly ClaimedOperation[]> {
    return await this.db.transaction(async (session) => {
      const rows = await session.query<Record<string, unknown>>(this.sql(
        `SELECT CAST(o.id AS TEXT) AS id, CAST(o.device_node_id AS TEXT) AS node_id, `
        + `CAST(n.source_id AS TEXT) AS device_id, CAST(n.tenant_id AS TEXT) AS tenant_id, `
        + `o.kind, o.interaction_key, CAST(o.configuration_revision AS TEXT) AS revision, `
        + `CAST(o.input AS TEXT) AS input `
        + `FROM iot_operation o JOIN iot_node n ON n.id = o.device_node_id `
        + `WHERE o.state = ? ORDER BY o.created_at ASC LIMIT ?`,
      ), ['PENDING', limit])
      const claimed: ClaimedOperation[] = []
      for (const row of rows.rows) {
        const updated = await session.query(this.sql(
          `UPDATE iot_operation SET state = ? WHERE CAST(id AS TEXT) = ? AND state = ?`,
        ), ['RUNNING', text(row.id), 'PENDING'])
        if (updated.affected === 0) continue
        claimed.push({
          id: text(row.id),
          nodeId: text(row.node_id),
          deviceId: text(row.device_id),
          tenantId: numberOrNull(row.tenant_id),
          kind: text(row.kind),
          key: text(row.interaction_key),
          revision: text(row.revision),
          input: jsonValue(row.input),
        })
      }
      return claimed
    })
  }

  /** 写指令终态；RUNNING 与 PENDING 都接受，兼容重启后的重放。 */
  async completeOperation(id: string, state: string, result: unknown): Promise<void> {
    // PG 的 now() 必须是 SQL 字面量：当字符串参数传进去会失败在 timestamptz 转换上。
    const completedAt = this.isSqlite ? '?' : 'now()'
    const params: unknown[] = [state, JSON.stringify(result ?? null)]
    if (this.isSqlite) params.push(Date.now())
    params.push(this.id(id), 'RUNNING', 'PENDING')
    await this.db.query(this.sql(
      `UPDATE iot_operation SET state = ?, result = ${this.jsonParam()}, completed_at = ${completedAt} `
      + `WHERE CAST(id AS TEXT) = ? AND state IN (?, ?)`,
    ), params)
  }

  get isSqlite(): boolean {
    return this.db.dialect === 'sqlite'
  }

  private jsonParam(): string {
    return this.isSqlite ? '?' : '?::jsonb'
  }

  private timeValue(millis: number): string | number {
    return this.isSqlite ? millis : new Date(millis).toISOString()
  }

  private bool(value: boolean): boolean | number {
    return this.isSqlite ? (value ? 1 : 0) : value
  }

  /**
   * 雪花号始终以十进制字符串绑定：sql.js 里转 Number 会先丢精度，
   * 由 INTEGER 列的 affinity 把文本转成 64 位整数才是无损路径。
   */
  private id(value: string): string {
    return value
  }

  /** platform-db 的 QueryRunner 在 PG 下不替换 `?`，这里显式转成 `$n`。 */
  private sql(statement: string): string {
    if (!this.isSqlite) {
      let index = 0
      return statement.replace(/\?/g, () => `$${++index}`)
    }
    return statement
  }
}

function text(value: unknown): string {
  return value === null || value === undefined ? '' : String(value)
}

function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

function epochMillis(value: unknown): number | null {
  if (value === null || value === undefined) return null
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.getTime()
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  const raw = String(value)
  if (/^\d+$/.test(raw)) return Number(raw)
  const parsed = Date.parse(raw)
  return Number.isNaN(parsed) ? null : parsed
}

function jsonValue(value: unknown): unknown {
  if (typeof value !== 'string') return value ?? null
  const trimmed = value.trim()
  if (trimmed === '') return null
  try {
    return JSON.parse(trimmed)
  } catch {
    return trimmed
  }
}

function clip(value: string | undefined): string | null {
  if (value === undefined || value === null) return null
  return value.slice(0, 1000)
}
