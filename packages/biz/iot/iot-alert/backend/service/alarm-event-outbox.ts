/**
 * 告警事件 outbox：告警创建时同步落库，WS 断线重连按 `lastEventId` 补发。
 *
 * JVM 基线只有建表迁移（`V20261118_110000__iot_alarm_event_outbox.sql`），
 * 注释明确「WebSocket 按 id 递增补发」，索引 `(tenant_id, id)`。因此补发查询
 * 按 `id > lastEventId`，不是按 `created_at`。本仓 TS 侧此前无写入方，
 * 由这里补齐：规则产生告警 → `append()` → 事件总线广播；重连 → `replay()`。
 *
 * 事务边界：`append()` 由调用方在告警写库的事务里调用（同一 session），
 * 保证「告警落库」与「事件可补发」要么都成功要么都失败。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db, namedResultOf } from '@zjarlin/tgm-ext/backend'
import { stringifyJsonPreservingIntegers } from '@zjarlin/json-kit/shared'
import { alertSql, type AlertSql } from '../sql.ts'
import type { AlarmEvent } from './alarm-socket-hub.ts'

/** outbox 里一条可补发的事件。 */
export interface OutboxEvent {
  readonly id: string
  readonly event: AlarmEvent
  readonly createdAt: string | null
}

export type OutboxDb = Pick<Db, 'connection' | 'query' | 'client'>

@Single()
export class AlarmEventOutbox {
  private readonly dialect: AlertSql

  constructor(@inject(GRM_DB) private readonly db: OutboxDb) {
    this.dialect = alertSql(db)
  }

  /**
   * 在给定事务 session 里写 outbox。session 由调用方从 `db.connection().transaction()` 拿。
   *
   * 载荷来自规则上下文，可能带着 19 位设备号或告警号。保真序列化让这类整数按
   * 原文写进 `jsonb`，与浏览器随后从 `replay()` 拿到的值逐字节一致。
   */
  async appendInSession(
    session: { sql: { rawSql(text: string, params?: readonly unknown[]): Promise<readonly (readonly unknown[])[]> } },
    event: AlarmEvent,
  ): Promise<string> {
    const d = this.dialect
    const b = d.bindings()
    const inserted = namedResultOf<{ readonly id: unknown }>(await session.sql.rawSql(
      d.sql(
        `INSERT INTO iot_alarm_event_outbox(tenant_id,event_type,payload,created_at) `
        + `VALUES (${b.add(event.tenantId ?? null)},${b.add(event.type)},`
        + `${jsonParam(d, b.add(stringifyJsonPreservingIntegers(event.payload)))},${d.nowExpr()}) RETURNING ${d.idColumn('id', 'id')}`,
      ),
      b.bindings,
    ))
    return String(inserted.rows[0]?.id ?? '')
  }

  /** 无事务时用（如手工补录）；正常链路走 `appendInSession`。 */
  async append(event: AlarmEvent): Promise<string> {
    const d = this.dialect
    const b = d.bindings()
    const inserted = namedResultOf<{ readonly id: unknown }>(await this.db.client().rawSql(
      d.sql(
        `INSERT INTO iot_alarm_event_outbox(tenant_id,event_type,payload,created_at) `
        + `VALUES (${b.add(event.tenantId ?? null)},${b.add(event.type)},`
        + `${jsonParam(d, b.add(stringifyJsonPreservingIntegers(event.payload)))},${d.nowExpr()}) RETURNING ${d.idColumn('id', 'id')}`,
      ),
      b.bindings,
    ))
    return String(inserted.rows[0]?.id ?? '')
  }

  /**
   * 按 id 递增补发。`lastEventId` 非法（非十进制）时从头回放；
   * `tenantId` 为 null 时不按租户过滤（多租户未启用的部署形态）。
   */
  async replay(
    lastEventId: string | null,
    tenantId: string | null,
    limit = 200,
  ): Promise<OutboxEvent[]> {
    const d = this.dialect
    const b = d.bindings()
    const cursor = lastEventId !== null && /^\d+$/.test(lastEventId) ? lastEventId : '0'
    const conditions = [`id > ${b.add(cursor)}`]
    if (tenantId !== null) conditions.push(`tenant_id = ${b.add(tenantId)}`)
    const { rows } = namedResultOf<Record<string, unknown>>(await this.db.client().rawSql(
      `SELECT ${d.idColumn('id', 'id')}, ${d.idColumn('tenant_id', 'tenant_id')}, event_type, `
      + `${d.jsonText('payload')} AS payload, created_at `
      + `FROM iot_alarm_event_outbox WHERE ${conditions.join(' AND ')} `
      + `ORDER BY id LIMIT ${b.add(Math.min(Math.max(limit, 1), 1000))}`,
      b.bindings,
    ))
    return rows.map((row) => ({
      id: String(row.id),
      createdAt: d.timeText(row.created_at),
      event: {
        type: String(row.event_type) as AlarmEvent['type'],
        // 回放帧必须带与实时帧相同的稳定游标：用 outbox 自增 id 作 eventId。
        // 否则前端拿不到数字 id，只能按时间戳兜底 → 每次解析都是新事件 →
        // 把兜底串写成 lastEventId，后端又判非法从头回放，刷新就重弹全部告警。
        payload: { ...d.jsonValue(row.payload), eventId: String(row.id) },
        ...(row.tenant_id === null || row.tenant_id === undefined
          ? {}
          : { tenantId: String(row.tenant_id) }),
      },
    }))
  }
}

/** PG 的 JSON 绑定要 `::jsonb`；参数占位符已由 bindings 生成。 */
function jsonParam(d: AlertSql, placeholder: string): string {
  return d.isSqlite ? placeholder : `${placeholder}::jsonb`
}
