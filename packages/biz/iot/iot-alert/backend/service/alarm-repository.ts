/**
 * 告警生命周期与通知回执的持久化：`AlarmLifecycleQueries` /
 * `AlarmLifecycleService` 的 TS 对应。
 *
 * 关键口径（javap 抽取）：
 * - `detail` 聚合 `iot_alarm_lifecycle_event` 轨迹与 `iot_notify_delivery` 回执。
 *   `event_id` 是 TEXT，按 `CAST(alarm.id AS TEXT)` 关联。
 * - `acknowledge` / `recover` 写 `iot_fault_alarm` 状态并记 `iot_alarm_lifecycle_event`，
 *   事件类型取 JVM 常量 `STATE_CHANGE` / `ACK` / `MANUAL_RECOVER`。
 *   写侧与 `detail` 共用同一条租户守卫：跨租户的告警按不存在处理。
 *
 * ## 这里**没有** `page()`
 *
 * `/iot/fault-alarm/page` 曾经是本类的一个手写 `SELECT … LIMIT`（2026-12-03 删除）。
 * 它少了三件 JVM 有的事：`pageSize` 上限被硬编码成 100、逻辑删除条件写成
 * `deleted = 0`（JVM 是 `deleted <> 1`）、**完全没有租户条件**。第三条是越权读。
 * 现在那条端点由 `system-contract-crud` 的契约内核按 `MODEL:iotFaultAlarm` 生成，
 * 本类只留「契约推不出来的那几件事」（生命周期事件、回执、跨表状态流转）。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db, namedResultOf } from '@zjarlin/tgm-ext/backend'
import type {
  AlarmLifecycleDetail,
  DeliveryReceiptView,
  FaultAlarmRecord,
  LifecycleEventView,
} from '../../shared/index.ts'
import { emitAlarmEvent } from '../socket-event-bus.ts'
import { alertSql, type AlertBindings, type AlertSql } from '../sql.ts'
import type { NotifyEvent } from './notify-resolve-service.ts'

type AlarmDbConnection = Pick<Db, 'connection' | 'query' | 'transaction' | 'client'>
type Row = Record<string, unknown>

@Single()
export class AlarmRepository {
  private readonly dialect: AlertSql

  constructor(@inject(GRM_DB) private readonly db: AlarmDbConnection) {
    this.dialect = alertSql(db)
  }

  async process(
    id: string,
    description: string,
    operatorId: string,
    tenantId: string | null,
  ): Promise<boolean> {
    const d = this.dialect
    const changed = await this.db.connection().transaction(async (session) => {
      const b = d.bindings()
      const where = d.idEquals('id', id, b)
      const tenantGuard = d.exactTenantOf('tenant_id', tenantId, b)
      const updated = namedResultOf(await session.sql.rawSql(
        `UPDATE iot_fault_alarm SET process_status='PROCESSED', process_description=${b.add(description)}, `
        + `process_time=${d.nowExpr()}, updater=${b.add(operatorId)}, `
        + `update_time=${d.nowExpr()} WHERE ${where} AND ${tenantGuard}`,
        b.bindings,
      ))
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
        ...(tenantId === null ? {} : { tenantId: String(tenantId) }),
      })
    }
    return changed
  }

  /**
   * 通知派发成功后回写告警的最后通知时间。
   * `eventId` 即告警 id（规则触发时传 `eventId: alarmId`）；非十进制 id 由
   * `idEquals` 生成恒假谓词。回写还必须带精确租户：只凭调用方提交的 id 更新会让
   * 一个租户改写另一个租户的告警通知时间。
   */
  async markNotified(alarmId: string, tenantId: string | null): Promise<boolean> {
    const d = this.dialect
    const b = d.bindings()
    const where = d.idEquals('id', alarmId, b)
    const tenantGuard = d.exactTenantOf('tenant_id', tenantId, b)
    const result = namedResultOf(await this.db.client().rawSql(
      d.sql(`UPDATE iot_fault_alarm SET last_notified_at=${d.nowExpr()} WHERE ${where} AND ${tenantGuard}`),
      b.bindings,
    ))
    return result.rowCount > 0
  }

  /**
   * 判断 ACTIVE 告警是否已到重复提醒时机。
   *
   * 与冻结 JVM `dueForRepeat()` 一致：只有仍在 ACTIVE、且上次通知为空或已超过
   * repeatIntervalSeconds 时才允许再次派发。找不到告警时返回 true，让非告警事件
   * 的手工派发保持原行为，不被重复提醒门槛误伤。
   */
  async dueForRepeat(
    alarmId: string,
    intervalSeconds: number,
    tenantId: string | null,
    nowMillis = Date.now(),
  ): Promise<boolean> {
    const d = this.dialect
    const b = d.bindings()
    const where = d.idEquals('id', alarmId, b)
    const tenantGuard = d.exactTenantOf('tenant_id', tenantId, b)
    const { rows } = await this.db.query<Row>(
      d.sql(`SELECT alarm_status, last_notified_at FROM iot_fault_alarm WHERE ${where} AND ${tenantGuard} LIMIT 1`),
      b.bindings,
    )
    const row = rows[0]
    if (row === undefined) return true
    if (String(row.alarm_status ?? 'ACTIVE') !== 'ACTIVE') return false
    if (row.last_notified_at === null || row.last_notified_at === undefined) return true
    const lastText = this.dialect.timeText(row.last_notified_at)
    const lastMillis = lastText === null ? Number.NaN : Date.parse(lastText)
    if (!Number.isFinite(lastMillis)) return true
    return nowMillis - lastMillis >= Math.max(0, intervalSeconds) * 1000
  }

  /** 仍有 ACTIVE 且已经通知过的告警租户；重复提醒调度按这些租户逐批扫描。 */
  async repeatTenants(): Promise<Array<string | null>> {
    const d = this.dialect
    const { rows } = await this.db.query<Row>(
      `SELECT DISTINCT tenant_id FROM iot_fault_alarm `
      + `WHERE (alarm_status='ACTIVE' OR alarm_status IS NULL) AND deleted=0 AND last_notified_at IS NOT NULL `
      + `ORDER BY tenant_id`,
    )
    return rows.map((row) => row.tenant_id === null || row.tenant_id === undefined
      ? null
      : String(row.tenant_id))
  }

  /** 为某个租户构造重复提醒候选事件；是否真正到期仍由 Dispatcher 按策略判断。 */
  async repeatNotificationEvents(
    tenantId: string | null,
    limit = 100,
    afterAlarmId: string | null = null,
  ): Promise<NotifyEvent[]> {
    const d = this.dialect
    const b = d.bindings()
    const tenantGuard = d.exactTenantOf('a.tenant_id', tenantId, b)
    const cursor = afterAlarmId !== null && /^\d+$/.test(afterAlarmId)
      ? ` AND ${d.idGreaterThan('a.id', afterAlarmId, b)}`
      : ''
    const rowLimit = b.add(Math.min(Math.max(limit, 1), 1000))
    const { rows } = await this.db.query<Row>(
      `SELECT ${d.idColumn('a.id', 'alarm_id')}, ${d.idColumn('a.tenant_id', 'tenant_id')}, `
      + `a.rule_code, ${d.idColumn('a.device_id', 'device_id')}, a.alarm_level, a.alarm_content, `
      + `a.metric_name, a.metric_value, dev.name AS device_name, `
      + `(SELECT r.name FROM iot_rule_definition r WHERE r.rule_code = a.rule_code `
      + `AND r.deleted = 0 AND (r.tenant_id IS NULL OR r.tenant_id = a.tenant_id) `
      + `ORDER BY r.update_time DESC, r.id DESC LIMIT 1) AS rule_name `
      + `FROM iot_fault_alarm a LEFT JOIN iot_device dev ON dev.id = a.device_id `
      + `WHERE (a.alarm_status='ACTIVE' OR a.alarm_status IS NULL) `
      + `AND a.deleted=0 AND a.last_notified_at IS NOT NULL `
      + `AND ${tenantGuard}${cursor} ORDER BY a.id LIMIT ${rowLimit}`,
      b.bindings,
    )
    return rows.map((row) => {
      const alarmId = String(row.alarm_id ?? '')
      const eventTenantId = row.tenant_id === null || row.tenant_id === undefined
        ? null
        : String(row.tenant_id)
      const ruleCode = nullableText(row.rule_code)
      const ruleName = nullableText(row.rule_name)
      const deviceId = nullableText(row.device_id)
      const labels: Record<string, string> = {}
      if (ruleCode !== null) labels.ruleCode = ruleCode
      if (deviceId !== null) labels.deviceId = deviceId
      return {
        eventId: alarmId,
        tenantId: eventTenantId,
        level: notificationLevelOf(row.alarm_level),
        labels,
        variables: {
          alarmContent: nullableText(row.alarm_content) ?? `告警事件：${alarmId}`,
          deviceName: nullableText(row.device_name) ?? '',
          ruleCode: ruleCode ?? '',
          ruleName: ruleName ?? ruleCode ?? '',
          deviceId: deviceId ?? '',
          metricName: nullableText(row.metric_name) ?? '',
          metricValue: nullableText(row.metric_value) ?? '',
        },
      }
    })
  }

  /**
   * 告警详情。租户口径照 JVM `AlarmLifecycleQueries.detail`：
   * 访问租户存在时，只认本租户的行或 `tenant_id IS NULL` 的历史行；
   * 访问租户为空（未启用多租户）时不加租户条件。
   *
   * `allowsNullTenantOf()` 返回三个参数槽，因此必须与 `idEquals` 共用同一个
   * `AlertBindings`，否则 PostgreSQL 的 `$n` 会与参数数组错位。
   */
  async detail(alarmId: string, tenantId: string | null = null): Promise<AlarmLifecycleDetail> {
    const d = this.dialect
    const b = d.bindings()
    const { rows } = namedResultOf<Row>(await this.db.client().rawSql(
      // `recover_time` 是 `timestamp without time zone`，必须投影成 UTC 文本；
      // 其余生命周期列是 `TIMESTAMPTZ`，驱动给的是绝对时刻，保持原列即可。
      `SELECT ${d.idColumn('id', 'id')}, alarm_status, firing_since, clear_since, `
      + `${d.idColumn('ack_by', 'ack_by')}, ack_at, last_notified_at, ${d.timestampText('recover_time')} `
      + `FROM iot_fault_alarm WHERE ${d.idEquals('id', alarmId, b)}`
      + `${allowsNullTenantOf(tenantId, d, b)}`,
      b.bindings,
    ))
    const row = rows[0]
    if (row === undefined) {
      return { alarmId, events: [], deliveries: [] }
    }
    // 从属表只在该告警对本访问租户可见后才查：事件表的 tenant_id 允许为空，
    // 不能拿它单独做守卫，否则会漏掉「行已隐藏但轨迹仍按 alarm_id 返回」。
    const eventBinding = d.bindings()
    const eventRows = namedResultOf<Row>(await this.db.client().rawSql(
      `SELECT ${d.idColumn('id', 'id')}, event_type, from_state, to_state, `
      + `${d.idColumn('actor_id', 'actor_id')}, note, occurred_at `
      + `FROM iot_alarm_lifecycle_event `
      + `WHERE ${d.idEquals('alarm_id', alarmId, eventBinding)} ORDER BY occurred_at, id`,
      eventBinding.bindings,
    ))
    const deliveryBinding = d.bindings()
    const deliveryRows = namedResultOf<Row>(await this.db.client().rawSql(
      `SELECT ${d.idColumn('id', 'id')}, event_id, channel, recipient, state, attempts, `
      + `sent_at, error, created_at FROM iot_notify_delivery `
      + `WHERE event_id = ${deliveryBinding.add(alarmId)} ORDER BY created_at, id`,
      deliveryBinding.bindings,
    ))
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
      recoverTime: this.dialect.instantTextOfBare(row.recover_time),
      events,
      deliveries,
    }
  }

  async acknowledge(
    alarmId: string,
    operatorId: string,
    tenantId: string | null = null,
  ): Promise<boolean> {
    return this.transition(alarmId, 'ACKNOWLEDGED', 'ACK', operatorId, false, tenantId)
  }

  async recover(
    alarmId: string,
    operatorId: string,
    tenantId: string | null = null,
  ): Promise<boolean> {
    return this.transition(alarmId, 'RECOVERED', 'MANUAL_RECOVER', operatorId, true, tenantId)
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
    tenantId: string | null,
  ): Promise<boolean> {
    const d = this.dialect
    const changed = await this.db.connection().transaction(async (session) => {
      const read = d.bindings()
      // 与 detail 同一条租户守卫：跨租户的告警按「不存在」处理，读和写都加，
      // 否则知道 id 的调用者仍能改别的租户的状态并写生命周期轨迹。
      const before = namedResultOf<Row>(await session.sql.rawSql(
        `SELECT alarm_status FROM iot_fault_alarm WHERE ${d.idEquals('id', alarmId, read)}`
        + `${allowsNullTenantOf(tenantId, d, read)}`
        + `${d.isSqlite ? '' : ' FOR UPDATE'}`,
        read.bindings,
      ))
      const current = before.rows[0]
      if (current === undefined) return false
      // 旧告警 alarm_status 可能为 NULL，按 ACTIVE 看待，仍允许确认/恢复。
      const storedState = nullableText(current.alarm_status)
      const fromState = storedState ?? 'ACTIVE'
      const allowed = fromState === 'ACTIVE'
        ? state === 'ACKNOWLEDGED' || state === 'RECOVERED'
        : fromState === 'ACKNOWLEDGED' && state === 'RECOVERED'
      if (!allowed) return false

      const b = d.bindings()
      const extra = recover ? `, recover_time=${d.nowExpr()}` : ''
      // 绑定顺序必须与 SQL 文本一致：state → ack_by → id。
      const stateSlot = b.add(state)
      const ack = state === 'ACKNOWLEDGED'
        ? `, ack_by=${b.add(operatorId)}, ack_at=${d.nowExpr()}`
        : ''
      // 绑定必须先按 SQL 文本顺序落位；SQLite 的 `?` 不认按名参数。
      const idPredicate = d.idEquals('id', alarmId, b)
      const tenantPredicate = allowsNullTenantOf(tenantId, d, b)
      // 旧状态条件是对行锁之外的第二道保护；SQLite 没有 FOR UPDATE 时尤其重要。
      const statePredicate = storedState === null
        ? ' AND alarm_status IS NULL'
        : ` AND alarm_status = ${b.add(storedState)}`
      const updated = namedResultOf(await session.sql.rawSql(
        `UPDATE iot_fault_alarm SET alarm_status=${stateSlot}${ack}${extra}, `
        + `update_time=${d.nowExpr()} WHERE ${idPredicate}${tenantPredicate}${statePredicate}`,
        b.bindings,
      ))
      if (updated.rowCount > 0) {
        await this.recordEvent(session, alarmId, eventType, fromState, state, operatorId, null)
      }
      return updated.rowCount > 0
    })
    if (changed) {
      emitAlarmEvent({
        type: state === 'RECOVERED' ? 'iot.fault-alarm.recovered' : 'iot.fault-alarm.updated',
        payload: { alarmId, alarmStatus: state, operatorId },
        // 缺租户的帧会被 Hub 当成全局事件广播给所有租户；这里必须带上本次访问租户。
        ...(tenantId === null ? {} : { tenantId: String(tenantId) }),
      })
    }
    return changed
  }

  private async recordEvent(
    session: { sql: { rawSql(text: string, params?: readonly unknown[]): Promise<readonly (readonly unknown[])[]> } },
    alarmId: string,
    eventType: string,
    fromState: string | null,
    toState: string,
    actorId: string,
    note: string | null,
  ): Promise<void> {
    const d = this.dialect
    const b = d.bindings()
    namedResultOf(await session.sql.rawSql(
      `INSERT INTO iot_alarm_lifecycle_event(alarm_id,event_type,from_state,to_state,actor_id,note,occurred_at) `
      + `VALUES (${b.add(alarmId)},${b.add(eventType)},${b.add(fromState)},${b.add(toState)},${b.add(actorId)},`
      + `${b.add(note)},${d.nowExpr()})`,
      b.bindings,
    ))
  }
}

/**
 * 跨租户读守卫：`AND (tenant_id IS NULL OR tenant_id = ?)`。
 *
 * `tenantId` 为 null 时不追加条件（单租户部署与 JVM 的 `tenant != null` 判据一致）。
 * SQLite 侧把两边都 cast 成文本比较，避免 19 位编号经过驱动后变 double。
 * 非十进制租户号直接给恒假谓词，绝不把原文拼进 SQL。
 */
function allowsNullTenantOf(tenantId: string | null, d: AlertSql, b: AlertBindings): string {
  if (tenantId === null) return ''
  if (!/^\d+$/.test(tenantId)) return ' AND 1 = 0'
  const placeholder = b.add(tenantId)
  return d.isSqlite
    ? ` AND (tenant_id IS NULL OR CAST(tenant_id AS TEXT) = ${placeholder})`
    : ` AND (tenant_id IS NULL OR tenant_id = ${placeholder}::bigint)`
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`)
}

function nullableText(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value)
}

/** 历史级别文本归一到平台的 1 / 3 / 5；未知值按警告，避免整条重复提醒丢失。 */
function notificationLevelOf(value: unknown): number {
  const text = String(value ?? '').trim().toUpperCase()
  if (/^\d+$/.test(text)) {
    const level = Number(text)
    if (level === 1 || level === 3 || level === 5) return level
  }
  if (text === 'INFO' || text === 'NORMAL') return 1
  if (text === 'ERROR' || text === 'SERIOUS' || text === 'CRITICAL' || text === 'FATAL'
    || text === 'HIHI' || text === 'LOLO') return 5
  return 3
}
