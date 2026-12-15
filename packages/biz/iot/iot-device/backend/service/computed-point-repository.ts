/**
 * 计算点位的存储访问：两张表（定义 / 状态）+ 一张已有表（最新值）的只读。
 *
 * 为什么是裸 SQL 而不是 ts-grm 的实体端口：这两张表是运行期高频读写的小宽表，
 * 语句只有寥寥几条，而 `iot_aggregate_latest` 的读取要按 `identifier` 批量取；
 * 走实体描述符要多写一份列声明与生成物登记，换不来任何表达力。先例是 iot-alert 的
 * `iot_alarm_event_outbox`：同样是「平台实体层没覆盖、但读写必须可靠」的表。
 *
 * 方言差异只有三处，且都有既有范本（`runtime/telemetry-store.ts`）：
 * `?` → `$n`、布尔参数在 SQLite 上是 0/1、时间列在 SQLite 上是毫秒整数。
 */
import { namedResultOf } from '@zjarlin/tgm-ext/backend'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db } from '@zjarlin/tgm-ext/backend'
import type {
  ComputedExpression,
  ComputedInputValue,
  ComputedPointDefinition,
  ComputedPointKind,
  ComputedPointRow,
  ComputedPointState,
} from '../../shared/computed-point.ts'

/** 本仓储要的连接面：方言分支 + 原始 SQL + 事务。 */
export interface ComputedDb extends Pick<Db, 'dialect' | 'client' | 'transaction'> {}

/** 单条详情的返回：定义 + 更新时间（列表行需要它，而定义本身不需要）。 */
export interface ComputedPointDetailRow {
  readonly definition: ComputedPointDefinition
  readonly updatedAtMillis: number | null
}

/** 列表查询参数。 */
export interface ComputedPointQuery {
  readonly nodeId: string
  readonly keyword?: string | null
  readonly pageNo?: number
  readonly pageSize?: number
}

@Single()
export class ComputedPointRepository {
  private readonly db: ComputedDb

  // 形参按 `ComputedDb` 收窄而不是直接写 `Db`：DI 容器给的仍然是同一个 `Db` bean
  // （结构上更宽的 `Db` 可赋给本接口），但用例里可以用 `OperationDb & ComputedDb`
  // 的内存垫片构造，不必伪造 `Db` 的 60 多个成员。
  constructor(@inject(GRM_DB) connection: ComputedDb) {
    this.db = connection
  }

  /** 某台设备的全部定义（`enabledOnly` 给采集侧用）。 */
  async definitions(nodeId: string, enabledOnly = false): Promise<readonly ComputedPointDefinition[]> {
    const rows = namedResultOf<Record<string, unknown>>(await this.run(
      `SELECT p.id, CAST(n.source_id AS TEXT) AS device_id, p.point_key, p.title, p.kind, `
      + `p.expression, p.inputs, p.unit, p.precision, p.window_seconds, p.rate_window_seconds, `
      + `p.stale_millis, p.history_precision, p.enabled, p.revision `
      + `FROM iot_computed_point p LEFT JOIN iot_node n ON n.id = p.device_node_id `
      + `WHERE CAST(p.device_node_id AS TEXT) = ?${enabledOnly ? ' AND p.enabled = ?' : ''} `
      + `ORDER BY p.point_key`,
      enabledOnly ? [nodeId, this.bool(true)] : [nodeId],
    ))
    return rows.rows.map((row) => definitionOf(row, nodeId))
  }

  /** 列表页：`total` 与行用同一组条件（否则分页器会数出比列表多的行）。 */
  async page(query: ComputedPointQuery): Promise<{ readonly list: readonly ComputedPointRow[]; readonly total: number }> {
    const pageNo = Math.max(1, query.pageNo ?? 1)
    const pageSize = Math.min(200, Math.max(1, query.pageSize ?? 20))
    const keyword = query.keyword?.trim() ?? ''
    const filters = ['CAST(p.device_node_id AS TEXT) = ?']
    const params: unknown[] = [query.nodeId]
    if (keyword !== '') {
      filters.push('(p.point_key LIKE ? OR p.title LIKE ?)')
      params.push(`%${keyword}%`, `%${keyword}%`)
    }
    const where = filters.join(' AND ')
    const total = namedResultOf<Record<string, unknown>>(await this.run(
      `SELECT COUNT(*) AS total FROM iot_computed_point p WHERE ${where}`,
      params,
    ))
    const rows = namedResultOf<Record<string, unknown>>(await this.run(
      `SELECT p.id, CAST(n.source_id AS TEXT) AS device_id, p.point_key, p.title, p.kind, `
      + `p.inputs, p.unit, p.precision, p.window_seconds, p.rate_window_seconds, p.stale_millis, `
      + `p.history_precision, p.enabled, p.revision, p.updated_at `
      + `FROM iot_computed_point p LEFT JOIN iot_node n ON n.id = p.device_node_id `
      + `WHERE ${where} ORDER BY p.point_key LIMIT ? OFFSET ?`,
      [...params, pageSize, (pageNo - 1) * pageSize],
    ))
    return {
      list: rows.rows.map((row) => rowOf(row)),
      total: Number(total.rows[0]?.total ?? 0),
    }
  }

  /** 单个定义（含表达式与更新时间），归属校验用 `nodeId` 一并带进 WHERE。 */
  async detail(nodeId: string, pointId: string): Promise<ComputedPointDetailRow | null> {
    const rows = namedResultOf<Record<string, unknown>>(await this.run(
      `SELECT p.id, CAST(n.source_id AS TEXT) AS device_id, p.point_key, p.title, p.kind, `
      + `p.expression, p.inputs, p.unit, p.precision, p.window_seconds, p.rate_window_seconds, `
      + `p.stale_millis, p.history_precision, p.enabled, p.revision, p.updated_at `
      + `FROM iot_computed_point p LEFT JOIN iot_node n ON n.id = p.device_node_id `
      + `WHERE CAST(p.device_node_id AS TEXT) = ? AND CAST(p.id AS TEXT) = ?`,
      [nodeId, pointId],
    ))
    const row = rows.rows[0]
    return row === undefined
      ? null
      : { definition: definitionOf(row, nodeId), updatedAtMillis: epochMillis(row.updated_at) }
  }

  /** 新建：返回数据库生成的主键（与迁移里的 `GENERATED ALWAYS AS IDENTITY` 配对）。 */
  async insert(definition: ComputedPointDefinition, tenantId: string | null): Promise<string> {
    const rows = namedResultOf<Record<string, unknown>>(await this.run(
      `INSERT INTO iot_computed_point(tenant_id, device_node_id, point_key, title, kind, expression, `
      + `inputs, unit, precision, window_seconds, rate_window_seconds, stale_millis, `
      + `history_precision, enabled, revision) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`,
      [
        tenantId, this.id(definition.nodeId), definition.key, definition.title, definition.kind,
        JSON.stringify(definition.expression), JSON.stringify(definition.inputs),
        definition.unit, definition.precision, definition.windowSeconds,
        definition.rateWindowSeconds, definition.staleMillis, definition.historyPrecision,
        this.bool(definition.enabled), definition.revision,
      ],
    ))
    return text(rows.rows[0]?.id)
  }

  /** 覆盖保存：`revision` 自增，`updated_at` 由 SQL 生成（两种方言各一个表达式）。 */
  async update(definition: ComputedPointDefinition, nodeId: string): Promise<void> {
    // `updated_at` 在 SQLite 上要绑一个毫秒值，占位符位置在第 14 个；PG 用 `now()`。
    const params: unknown[] = [
      definition.key, definition.title, definition.kind, JSON.stringify(definition.expression),
      JSON.stringify(definition.inputs), definition.unit, definition.precision,
      definition.windowSeconds, definition.rateWindowSeconds, definition.staleMillis,
      definition.historyPrecision, this.bool(definition.enabled), definition.revision,
    ]
    if (this.isSqlite) params.push(Date.now())
    params.push(definition.id, nodeId)
    namedResultOf(await this.run(
      `UPDATE iot_computed_point SET point_key = ?, title = ?, kind = ?, expression = ?, inputs = ?, `
      + `unit = ?, precision = ?, window_seconds = ?, rate_window_seconds = ?, stale_millis = ?, `
      + `history_precision = ?, enabled = ?, revision = ?, updated_at = ${this.nowText()} `
      + `WHERE CAST(id AS TEXT) = ? AND CAST(device_node_id AS TEXT) = ?`,
      params,
    ))
  }

  /**
   * 删除定义与它的运行状态。
   *
   * 历史样本**不删**：那是设备的历史事实（当天的累计流量就是那个数），而最新值行
   * 必须删——留着会让这台设备的点位列表多出一个已经没有定义的行。刻意不走事务：
   * 两条语句各自幂等，半途失败留下的「有状态无定义」由下一次保存/采集自然覆盖。
   */
  async remove(nodeId: string, pointId: string): Promise<boolean> {
    const deleted = namedResultOf(await this.run(
      'DELETE FROM iot_computed_point WHERE CAST(id AS TEXT) = ? AND CAST(device_node_id AS TEXT) = ?',
      [pointId, nodeId],
    ))
    if (deleted.rowCount === 0) return false
    namedResultOf(await this.run('DELETE FROM iot_computed_state WHERE CAST(point_id AS TEXT) = ?', [pointId]))
    namedResultOf(await this.run('DELETE FROM iot_aggregate_latest WHERE CAST(property_id AS TEXT) = ?', [pointId]))
    return true
  }

  /** 按 id 批量取状态。空入参直接返回空表，不拼一条 `IN ()` 的空语句。 */
  async statesOf(pointIds: readonly string[]): Promise<ReadonlyMap<string, ComputedPointState>> {
    if (pointIds.length === 0) return new Map()
    const rows = namedResultOf<Record<string, unknown>>(await this.run(
      `SELECT point_id, accumulator, last_source_millis, window_start_millis, window_baseline, `
      + `window_emitted_millis FROM iot_computed_state WHERE CAST(point_id AS TEXT) IN (${placeholders(pointIds.length)})`,
      pointIds,
    ))
    const states = new Map<string, ComputedPointState>()
    for (const row of rows.rows) {
      const state = stateOf(row)
      states.set(state.pointId, state)
    }
    return states
  }

  /**
   * 按点位键批量取最新值。
   *
   * 键来自「计算点的输入集合」，与普通测点共用同一张表——这正是计算点能被实时、
   * 历史、告警三条链路直接消费的原因：它写进去的就是一张普通的最新值行。
   */
  async latestOf(nodeId: string, keys: readonly string[]): Promise<ReadonlyMap<string, ComputedInputValue>> {
    if (keys.length === 0) return new Map()
    const latest = new Map<string, ComputedInputValue>()
    for (const chunk of chunksOf(keys, 100)) {
      const rows = namedResultOf<Record<string, unknown>>(await this.run(
        `SELECT identifier, value, quality, source_time, sampled_at FROM iot_aggregate_latest `
        + `WHERE CAST(device_node_id AS TEXT) = ? AND identifier IN (${placeholders(chunk.length)})`,
        [nodeId, ...chunk],
      ))
      for (const row of rows.rows) {
        latest.set(text(row.identifier), {
          value: numberOf(row.value),
          quality: text(row.quality) || 'WAITING',
          sourceTimeMillis: epochMillis(row.source_time),
          // Modbus 这类协议不给源时间，`source_time` 恒空；入库时刻是唯一的「新不新」依据。
          sampledAtMillis: epochMillis(row.sampled_at),
        })
      }
    }
    return latest
  }

  /** 设备节点对应的租户（十进制文本），写新定义时带进 `tenant_id`。 */
  async tenantOfNode(nodeId: string): Promise<string | null> {
    const rows = namedResultOf<Record<string, unknown>>(await this.run(
      'SELECT CAST(tenant_id AS TEXT) AS tenant_id FROM iot_node WHERE CAST(id AS TEXT) = ?',
      [nodeId],
    ))
    const value = rows.rows[0]?.tenant_id
    return value === null || value === undefined ? null : text(value)
  }

  /** 同一设备上已存在的计算点键（保存时查重用）。 */
  async keysOf(nodeId: string, excludePointId: string | null): Promise<ReadonlySet<string>> {
    const rows = namedResultOf<Record<string, unknown>>(await this.run(
      'SELECT point_key FROM iot_computed_point WHERE CAST(device_node_id AS TEXT) = ?'
      + (excludePointId === null ? '' : ' AND CAST(id AS TEXT) <> ?'),
      excludePointId === null ? [nodeId] : [nodeId, excludePointId],
    ))
    return new Set(rows.rows.map((row) => text(row.point_key)))
  }

  private async run(statement: string, params: readonly unknown[] = []) {
    return this.db.client().rawSql(this.sql(statement), params)
  }

  private get isSqlite(): boolean {
    return this.db.dialect() === 'sqlite'
  }

  private bool(value: boolean): boolean | number {
    return this.isSqlite ? (value ? 1 : 0) : value
  }

  private id(value: string): string {
    return value
  }

  private nowText(): string {
    return this.isSqlite ? '?' : 'now()'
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

/** `update()` 的 `updated_at` 在 SQLite 上是绑参，参数位置必须与占位符对齐。 */

function placeholders(count: number): string {
  return Array.from({ length: count }, () => '?').join(',')
}

function* chunksOf<T>(items: readonly T[], size: number): Generator<readonly T[]> {
  for (let offset = 0; offset < items.length; offset += size) yield items.slice(offset, offset + size)
}

function text(value: unknown): string {
  return value === null || value === undefined ? '' : String(value)
}

function textOrNull(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value)
}

function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined) return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

/** 最新值列在 PG 上是 `jsonb`、SQLite 上是 JSON 文本，两种都要能读回一个数。 */
function numberOf(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (value === null || value === undefined) return null
  try {
    const parsed: unknown = JSON.parse(String(value))
    return typeof parsed === 'number' && Number.isFinite(parsed) ? parsed : null
  } catch {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : null
  }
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

function parseExpression(value: unknown): ComputedExpression {
  if (typeof value === 'object' && value !== null) return value as ComputedExpression
  try {
    return JSON.parse(String(value)) as ComputedExpression
  } catch {
    // 坏 JSON 不该让整张列表 500：退化成 `NULL` 常量，计算点会稳定输出空值。
    return { op: 'NULL' }
  }
}

function parseKeys(value: unknown): readonly string[] {
  if (Array.isArray(value)) return value.map((item) => String(item))
  try {
    const parsed: unknown = JSON.parse(String(value))
    return Array.isArray(parsed) ? parsed.map((item) => String(item)) : []
  } catch {
    return []
  }
}

function parseBaseline(value: unknown): Record<string, number> | null {
  if (value === null || value === undefined || value === '') return null
  try {
    const parsed: unknown = typeof value === 'object' ? value : JSON.parse(String(value))
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null
    const baseline: Record<string, number> = {}
    for (const [key, item] of Object.entries(parsed as Record<string, unknown>)) {
      const numeric = Number(item)
      if (Number.isFinite(numeric)) baseline[key] = numeric
    }
    return baseline
  } catch {
    return null
  }
}

function enabledOf(value: unknown): boolean {
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return value !== 0
  return String(value) === '1' || String(value).toLowerCase() === 'true'
}

function definitionOf(row: Record<string, unknown>, nodeId: string): ComputedPointDefinition {
  return {
    id: text(row.id),
    nodeId,
    deviceId: textOrNull(row.device_id),
    key: text(row.point_key),
    title: text(row.title),
    kind: (text(row.kind) || 'INSTANT') as ComputedPointKind,
    expression: parseExpression(row.expression),
    inputs: parseKeys(row.inputs),
    unit: textOrNull(row.unit),
    precision: numberOrNull(row.precision),
    windowSeconds: numberOrNull(row.window_seconds),
    rateWindowSeconds: numberOrNull(row.rate_window_seconds),
    staleMillis: numberOrNull(row.stale_millis),
    historyPrecision: numberOrNull(row.history_precision),
    enabled: enabledOf(row.enabled),
    revision: text(row.revision) || '0',
  }
}

function rowOf(row: Record<string, unknown>): ComputedPointRow {
  return {
    id: text(row.id),
    deviceId: textOrNull(row.device_id),
    key: text(row.point_key),
    title: text(row.title),
    kind: (text(row.kind) || 'INSTANT') as ComputedPointKind,
    unit: textOrNull(row.unit),
    precision: numberOrNull(row.precision),
    windowSeconds: numberOrNull(row.window_seconds),
    rateWindowSeconds: numberOrNull(row.rate_window_seconds),
    staleMillis: numberOrNull(row.stale_millis),
    historyPrecision: numberOrNull(row.history_precision),
    enabled: enabledOf(row.enabled),
    revision: text(row.revision) || '0',
    inputs: parseKeys(row.inputs),
    updatedAtMillis: epochMillis(row.updated_at),
  }
}

function stateOf(row: Record<string, unknown>): ComputedPointState {
  return {
    pointId: text(row.point_id),
    accumulator: numberOrNull(row.accumulator),
    lastSourceMillis: numberOrNull(row.last_source_millis),
    windowStartMillis: numberOrNull(row.window_start_millis),
    windowBaseline: parseBaseline(row.window_baseline),
    windowEmittedMillis: numberOrNull(row.window_emitted_millis),
  }
}
