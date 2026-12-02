/**
 * 告警记录与生命周期的持久化：`AlarmRecordQueries` / `AlarmLifecycleQueries` /
 * `AlarmLifecycleService` 的 TS 对应。
 *
 * 关键口径（javap 抽取）：
 * - 分页只返回嵌套 `device { deviceKey, name, address, categories[] }` 与 `processor`；
 *   展平到 `deviceCode / deviceName / categoryIds / ...` 由 `shared/api.ts:370-380` 做。
 * - `detail` 聚合 `iot_alarm_lifecycle_event` 轨迹与 `iot_notify_delivery` 回执。
 *   `event_id` 是 TEXT，按 `CAST(alarm.id AS TEXT)` 关联。
 * - `acknowledge` / `recover` 写 `iot_fault_alarm` 状态并记 `iot_alarm_lifecycle_event`，
 *   事件类型取 JVM 常量 `STATE_CHANGE` / `ACK` / `MANUAL_RECOVER`。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db } from '@zjarlin/grm-db/backend'
import type {
  AlarmLifecycleDetail,
  DeliveryReceiptView,
  FaultAlarmPageQuery,
  FaultAlarmRecord,
  LifecycleEventView,
} from '../../shared/index.ts'
import { emitAlarmEvent } from '../socket-event-bus.ts'
import { alertSql, type AlertSql } from '../sql.ts'

type AlarmDbConnection = Pick<Db, 'connection' | 'query' | 'transaction'>
type Row = Record<string, unknown>

/** 与 `shared/api.ts:357-367` 的期望一致：后端交嵌套 device，前端再展平。 */
type AlarmListRow = Omit<FaultAlarmRecord, 'categoryIds' | 'categoryNames'> & {
  device?: {
    id: string
    deviceKey?: string
    name?: string
    address?: string
    categories?: Array<{ id: string; name?: string }>
  } | null
}

@Single()
export class AlarmRepository {
  private readonly dialect: AlertSql

  constructor(@inject(GRM_DB) private readonly db: AlarmDbConnection) {
    this.dialect = alertSql(db)
  }

  async page(query: FaultAlarmPageQuery): Promise<{ list: AlarmListRow[]; total: number }> {
    const d = this.dialect
    const b = d.bindings()
    const conditions: string[] = ['a.deleted = 0']
    if (query.deviceCode !== undefined && query.deviceCode !== '') {
      conditions.push(`d.device_key LIKE ${b.add(`%${escapeLike(query.deviceCode)}%`)} ESCAPE '\\'`)
    }
    if (query.deviceName !== undefined && query.deviceName !== '') {
      conditions.push(`d.name LIKE ${b.add(`%${escapeLike(query.deviceName)}%`)} ESCAPE '\\'`)
    }
    if (query.ruleName !== undefined && query.ruleName !== '') {
      conditions.push(`a.rule_name LIKE ${b.add(`%${escapeLike(query.ruleName)}%`)} ESCAPE '\\'`)
    }
    if (query.alarmLevel !== undefined && query.alarmLevel !== '') {
      conditions.push(`a.alarm_level = ${b.add(query.alarmLevel)}`)
    }
    if (query.processStatus !== undefined) {
      conditions.push(`a.process_status = ${b.add(query.processStatus)}`)
    }
    const where = conditions.join(' AND ')
    const pageSize = Math.min(Math.max(query.pageSize, 1), 100)
    const offset = (Math.max(query.pageNo, 1) - 1) * pageSize

    const { rows } = await this.db.query<Row>(
      `SELECT ${d.idColumn('a.id')}, ${d.idColumn('a.device_id', 'device_id')}, `
      + `${d.idColumn('a.processor_id', 'processor_id')}, a.rule_name, a.alarm_level, `
      + `a.alarm_status, `
      + `a.alarm_content, a.alarm_time, a.process_status, a.process_description, a.process_time, `
      + `${d.idColumn('d.id', 'dev_id')}, d.device_key, d.name AS dev_name, d.address, `
      + `u.username, u.nickname, u.realname, u.mobile `
      + `FROM iot_fault_alarm a `
      + `LEFT JOIN iot_device d ON d.id = a.device_id `
      + `LEFT JOIN system_users u ON u.id = a.processor_id `
      + `WHERE ${where} `
      + `ORDER BY a.alarm_time DESC `
      + `LIMIT ${b.add(pageSize)} OFFSET ${b.add(offset)}`,
      b.bindings,
    )
    const count = await this.db.query<{ readonly n: unknown }>(
      `SELECT COUNT(*) AS n FROM iot_fault_alarm a `
      + `LEFT JOIN iot_device d ON d.id = a.device_id `
      + `WHERE ${conditions.join(' AND ')}`,
      b.bindings.slice(0, -2),
    )
    const ids = rows.map((row) => String(row.id))
    const categories = await this.categoriesOf(ids)

    const list = rows.map((row): AlarmListRow => {
      const deviceId = nullableText(row.device_id)
      const processorId = nullableText(row.processor_id)
      // exactOptionalPropertyTypes：可选键有值才出现，不显式赋 undefined。
      const device = deviceId === null ? null : {
        id: deviceId,
        ...(nullableText(row.device_key) === null ? {} : { deviceKey: String(row.device_key) }),
        ...(nullableText(row.dev_name) === null ? {} : { name: String(row.dev_name) }),
        ...(nullableText(row.address) === null ? {} : { address: String(row.address) }),
        categories: categories.get(deviceId) ?? [],
      }
      const processor = processorId === null ? undefined : {
        id: processorId,
        ...(nullableText(row.username) === null ? {} : { username: String(row.username) }),
        ...(nullableText(row.nickname) === null ? {} : { nickname: String(row.nickname) }),
        ...(nullableText(row.realname) === null ? {} : { realname: String(row.realname) }),
        ...(nullableText(row.mobile) === null ? {} : { mobile: String(row.mobile) }),
      }
      const processStatusText = nullableText(row.process_status)
      const alarmTime = this.dialect.timeText(row.alarm_time)
      const processTime = this.dialect.timeText(row.process_time)
      return {
        id: String(row.id),
        ...(device === null ? {} : { device }),
        ...(processor === undefined ? {} : { processor }),
        ...(nullableText(row.rule_name) === null ? {} : { ruleName: String(row.rule_name) }),
        ...(nullableText(row.alarm_level) === null ? {} : { alarmLevel: String(row.alarm_level) }),
        ...(nullableText(row.alarm_status) === null ? {} : { alarmStatus: String(row.alarm_status) }),
        ...(nullableText(row.alarm_content) === null ? {} : { alarmContent: String(row.alarm_content) }),
        ...(alarmTime === null ? {} : { alarmTime }),
        ...(processStatusText === null ? {} : {
          processStatus: processStatusText as NonNullable<FaultAlarmRecord['processStatus']>,
        }),
        ...(nullableText(row.process_description) === null ? {} : {
          processDescription: String(row.process_description),
        }),
        ...(processTime === null ? {} : { processTime }),
      }
    })
    return { list, total: Number(count.rows[0]?.n ?? 0) }
  }

  /** 分类来自设备-分类关联，不是 iot_fault_alarm 的列。 */
  private async categoriesOf(alarmIds: readonly string[]): Promise<Map<string, Array<{ id: string; name?: string }>>> {
    const result = new Map<string, Array<{ id: string; name?: string }>>()
    if (alarmIds.length === 0) return result
    const d = this.dialect
    const b = d.bindings()
    const { rows } = await this.db.query<Row>(
      `SELECT ${d.idColumn('a.device_id', 'device_id')}, ${d.idColumn('c.id', 'category_id')}, c.name `
      + `FROM iot_fault_alarm a `
      + `JOIN base_node_relation r ON r.from_node_id = a.device_id AND r.relation = 'CATEGORY' `
      + `JOIN iot_device_category c ON c.id = r.to_node_id `
      + `WHERE a.id IN (${b.many(alarmIds)})`,
      b.bindings,
    )
    for (const row of rows) {
      const deviceId = String(row.device_id)
      const list = result.get(deviceId) ?? []
      const name = nullableText(row.name)
      list.push({ id: String(row.category_id), ...(name === null ? {} : { name }) })
      result.set(deviceId, list)
    }
    return result
  }

  async process(id: string, description: string, operatorId: string): Promise<boolean> {
    const d = this.dialect
    const changed = await this.db.connection().transaction(async (session) => {
      const b = d.bindings()
      const updated = await session.query(
        `UPDATE iot_fault_alarm SET process_status='PROCESSED', process_description=${b.add(description)}, `
        + `process_time=${d.nowExpr()}, updater=${b.add(operatorId)}, `
        + `update_time=${d.nowExpr()} WHERE ${d.idEquals('id', id, b)}`,
        b.bindings,
      )
      if (updated.rowCount > 0) {
        await this.recordEvent(session, id, 'STATE_CHANGE', null, 'PROCESSED', operatorId, description)
      }
      return updated.rowCount > 0
    })
    // 落库成功后才推 WS：事务回滚时不能让浏览器收到一条不存在的状态变化。
    if (changed) {
      emitAlarmEvent({
        type: 'iot.fault-alarm.updated',
        payload: { alarmId: id, processStatus: 'PROCESSED', operatorId },
      })
    }
    return changed
  }

  /**
   * 通知派发成功后回写告警的最后通知时间。
   * `eventId` 即告警 id（规则触发时传 `eventId: alarmId`）；非十进制 id 由
   * `idEquals` 生成恒假谓词，不会误伤其它记录。
   */
  async markNotified(alarmId: string): Promise<boolean> {
    const d = this.dialect
    const b = d.bindings()
    const result = await this.db.query(
      d.sql(`UPDATE iot_fault_alarm SET last_notified_at=${d.nowExpr()} WHERE ${d.idEquals('id', alarmId, b)}`),
      b.bindings,
    )
    return result.rowCount > 0
  }

  async detail(alarmId: string): Promise<AlarmLifecycleDetail> {
    const d = this.dialect
    const b = d.bindings()
    const { rows } = await this.db.query<Row>(
      `SELECT ${d.idColumn('id', 'id')}, alarm_status, firing_since, clear_since, `
      + `${d.idColumn('ack_by', 'ack_by')}, ack_at, last_notified_at, recover_time `
      + `FROM iot_fault_alarm WHERE ${d.idEquals('id', alarmId, b)}`,
      b.bindings,
    )
    const row = rows[0]
    if (row === undefined) {
      return { alarmId, events: [], deliveries: [] }
    }
    const eventBinding = d.bindings()
    const eventRows = await this.db.query<Row>(
      `SELECT ${d.idColumn('id', 'id')}, event_type, from_state, to_state, `
      + `${d.idColumn('actor_id', 'actor_id')}, note, occurred_at `
      + `FROM iot_alarm_lifecycle_event `
      + `WHERE ${d.idEquals('alarm_id', alarmId, eventBinding)} ORDER BY occurred_at, id`,
      eventBinding.bindings,
    )
    const deliveryBinding = d.bindings()
    const deliveryRows = await this.db.query<Row>(
      `SELECT ${d.idColumn('id', 'id')}, event_id, channel, recipient, state, attempts, `
      + `sent_at, error, created_at FROM iot_notify_delivery `
      + `WHERE event_id = ${deliveryBinding.add(alarmId)} ORDER BY created_at, id`,
      deliveryBinding.bindings,
    )
    const events: LifecycleEventView[] = eventRows.rows.map((event) => ({
      id: String(event.id),
      eventType: String(event.event_type ?? ''),
      fromState: nullableText(event.from_state),
      toState: String(event.to_state ?? ''),
      actorId: nullableText(event.actor_id),
      note: nullableText(event.note),
      occurredAt: this.dialect.timeText(event.occurred_at),
    }))
    const deliveries: DeliveryReceiptView[] = deliveryRows.rows.map((receipt) => ({
      id: String(receipt.id),
      eventId: String(receipt.event_id ?? ''),
      channel: Number(receipt.channel ?? 0),
      recipient: nullableText(receipt.recipient),
      state: String(receipt.state ?? ''),
      attempts: Number(receipt.attempts ?? 0),
      sentAt: this.dialect.timeText(receipt.sent_at),
      error: nullableText(receipt.error),
      createdAt: this.dialect.timeText(receipt.created_at),
    }))
    return {
      alarmId,
      alarmStatus: nullableText(row.alarm_status),
      firingSince: this.dialect.timeText(row.firing_since),
      clearSince: this.dialect.timeText(row.clear_since),
      ackBy: nullableText(row.ack_by),
      ackAt: this.dialect.timeText(row.ack_at),
      lastNotifiedAt: this.dialect.timeText(row.last_notified_at),
      recoverTime: this.dialect.timeText(row.recover_time),
      events,
      deliveries,
    }
  }

  async acknowledge(alarmId: string, operatorId: string): Promise<boolean> {
    return this.transition(alarmId, 'ACKNOWLEDGED', 'ACK', operatorId, false)
  }

  async recover(alarmId: string, operatorId: string): Promise<boolean> {
    return this.transition(alarmId, 'RECOVERED', 'MANUAL_RECOVER', operatorId, true)
  }

  /**
   * 状态机只有三态：ACTIVE → ACKNOWLEDGED → RECOVERED，恢复可跳过确认。
   * 唯一状态列是 alarm_status（已合并 lifecycle_state），恢复时顺带写 recover_time。
   * `from_state` 现读现写，否则生命周期轨迹里「从哪来」永远是空的。
   */
  private async transition(
    alarmId: string,
    state: string,
    eventType: string,
    operatorId: string,
    recover: boolean,
  ): Promise<boolean> {
    const d = this.dialect
    const changed = await this.db.connection().transaction(async (session) => {
      const read = d.bindings()
      const before = await session.query<Row>(
        `SELECT alarm_status FROM iot_fault_alarm WHERE ${d.idEquals('id', alarmId, read)}`,
        read.bindings,
      )
      const current = before.rows[0]
      if (current === undefined) return false
      // 旧告警 alarm_status 可能为 NULL，按 ACTIVE 看待，仍允许确认/恢复。
      const fromState = nullableText(current.alarm_status) ?? 'ACTIVE'
      if (fromState === state) return false

      const b = d.bindings()
      const extra = recover ? `, recover_time=${d.nowExpr()}` : ''
      // 绑定顺序必须与 SQL 文本一致：state → ack_by → id。
      const stateSlot = b.add(state)
      const ack = state === 'ACKNOWLEDGED'
        ? `, ack_by=${b.add(operatorId)}, ack_at=${d.nowExpr()}`
        : ''
      const updated = await session.query(
        `UPDATE iot_fault_alarm SET alarm_status=${stateSlot}${ack}${extra}, `
        + `update_time=${d.nowExpr()} WHERE ${d.idEquals('id', alarmId, b)}`,
        b.bindings,
      )
      if (updated.rowCount > 0) {
        await this.recordEvent(session, alarmId, eventType, fromState, state, operatorId, null)
      }
      return updated.rowCount > 0
    })
    if (changed) {
      emitAlarmEvent({
        type: state === 'RECOVERED' ? 'iot.fault-alarm.recovered' : 'iot.fault-alarm.updated',
        payload: { alarmId, alarmStatus: state, operatorId },
      })
    }
    return changed
  }

  private async recordEvent(
    session: { query: (text: string, params?: readonly unknown[]) => Promise<{ rows: Row[]; rowCount: number }> },
    alarmId: string,
    eventType: string,
    fromState: string | null,
    toState: string,
    actorId: string,
    note: string | null,
  ): Promise<void> {
    const d = this.dialect
    const b = d.bindings()
    await session.query(
      `INSERT INTO iot_alarm_lifecycle_event(alarm_id,event_type,from_state,to_state,actor_id,note,occurred_at) `
      + `VALUES (${b.add(alarmId)},${b.add(eventType)},${b.add(fromState)},${b.add(toState)},${b.add(actorId)},`
      + `${b.add(note)},${d.nowExpr()})`,
      b.bindings,
    )
  }
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`)
}

function nullableText(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value)
}
