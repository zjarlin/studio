/**
 * 投递回执的持久化：`NotifyPolicyStore` 的投递状态机部分。
 *
 * JVM 基线（javap 抽取）：
 * - `insertDelivery` 写 `state='PENDING', attempts=0`
 * - `markDeliverySent(id, externalId)` → `SENT` + `sent_at` + `external_id`
 * - `markDeliveryFailed(id, error)` → `FAILED` + `error`
 * - `markDeliveryRetrying(id, error)` → 保持 `PENDING`，只 `attempts+1` + `error`
 * - `pendingPlans(tenantId, limit)` → 只取访问租户的 PENDING 回执
 *
 * 状态只有三值：`PENDING` / `SENT` / `FAILED`，没有 `RETRYING`；重试失败仍留在
 * PENDING 队列里等下一轮，`attempts` 达到 5 才由 Dispatcher 标 FAILED 放弃。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db, namedResultOf } from '@zjarlin/tgm-ext/backend'
import type { ResolveResult } from '../../shared/index.ts'
import { alertSql, type AlertBindings, type AlertSql } from '../sql.ts'

export type DeliveryPlan = ResolveResult['plans'][number]

export interface PendingDelivery {
  readonly id: string
  readonly tenantId: string | null
  readonly plan: DeliveryPlan
  readonly attempts: number
}

export type DeliveryDb = Pick<Db, 'connection' | 'query' | 'client'>

@Single()
export class DeliveryRepository {
  private readonly dialect: AlertSql

  constructor(@inject(GRM_DB) private readonly db: DeliveryDb) {
    this.dialect = alertSql(db)
  }

  async insertDelivery(plan: DeliveryPlan, tenantId: string | null): Promise<string> {
    const d = this.dialect
    const b = d.bindings()
    // 冻结 JVM 在回执写库边界截断收件人与正文；后续重试只读回执，不会再经过解析器。
    const recipient = plan.recipient.slice(0, 1000)
    const message = plan.message.slice(0, 2000)
    const inserted = namedResultOf<{ readonly id: unknown }>(await this.db.client().rawSql(
      d.sql(
        `INSERT INTO iot_notify_delivery(tenant_id,event_id,policy_id,channel,recipient,message,`
        + `repeat_interval_seconds,state,attempts,created_at) `
        + `VALUES (${b.add(tenantId)},${b.add(plan.eventId)},${b.add(plan.policyId)},`
        + `${b.add(plan.channel)},${b.add(recipient)},${b.add(message)},`
        + `${b.add(plan.repeatIntervalSeconds ?? null)},'PENDING',0,${d.nowExpr()}) RETURNING ${d.idColumn('id', 'id')}`,
      ),
      b.bindings,
    ))
    return String(inserted.rows[0]?.id ?? '')
  }

  async markDeliverySent(id: string, externalId: string): Promise<boolean> {
    const d = this.dialect
    const b = d.bindings()
    // 占位符顺序必须与 SQL 文本顺序一致：SET 里的 external_id 先绑定，WHERE 的 id 后绑定。
    const externalSlot = b.add(externalId)
    const where = d.idEquals('id', id, b)
    const result = namedResultOf(await this.db.client().rawSql(
      d.sql(`UPDATE iot_notify_delivery SET state='SENT', attempts=attempts+1, `
        + `sent_at=${d.nowExpr()}, external_id=${externalSlot} WHERE ${where}`),
      b.bindings,
    ))
    return result.rowCount > 0
  }

  async markDeliveryFailed(id: string, error: string): Promise<boolean> {
    const d = this.dialect
    const b = d.bindings()
    const errorSlot = b.add(error.slice(0, 1000))
    const where = d.idEquals('id', id, b)
    const result = namedResultOf(await this.db.client().rawSql(
      d.sql(`UPDATE iot_notify_delivery SET state='FAILED', attempts=attempts+1, `
        + `error=${errorSlot} WHERE ${where}`),
      b.bindings,
    ))
    return result.rowCount > 0
  }

  /** 重试失败：保持 PENDING，只递增 attempts 并覆盖 error。 */
  async markDeliveryRetrying(id: string, error: string): Promise<boolean> {
    const d = this.dialect
    const b = d.bindings()
    const errorSlot = b.add(error.slice(0, 1000))
    const where = d.idEquals('id', id, b)
    const result = namedResultOf(await this.db.client().rawSql(
      d.sql(`UPDATE iot_notify_delivery SET attempts=attempts+1, error=${errorSlot} `
        + `WHERE ${where} AND state='PENDING'`),
      b.bindings,
    ))
    return result.rowCount > 0
  }

  async pendingPlans(tenantId: string | null, limit = 100): Promise<PendingDelivery[]> {
    const d = this.dialect
    const b = d.bindings()
    // 重试是写路径：空访问租户只处理 `tenant_id IS NULL` 的全局回执，
    // 非空租户只处理本租户回执。不能继续按 state 全表扫描，否则一个租户
    // 点一次「重试」会把别租户的待投递消息也发出去。
    const tenantGuard = d.exactTenantOf('q.tenant_id', tenantId, b)
    const { rows } = namedResultOf<Record<string, unknown>>(await this.db.client().rawSql(
      `SELECT ${d.idColumn('q.id', 'id')}, ${d.idColumn('q.tenant_id', 'tenant_id')}, q.event_id, q.policy_id, `
      + `q.channel, q.recipient, q.message, q.repeat_interval_seconds, q.attempts `
      + `FROM iot_notify_delivery q WHERE q.state='PENDING' AND ${tenantGuard} `
      + `ORDER BY q.id LIMIT ${b.add(Math.min(Math.max(limit, 1), 1000))}`,
      b.bindings,
    ))
    return rows.map((row) => ({
      id: String(row.id),
      tenantId: row.tenant_id === null || row.tenant_id === undefined ? null : String(row.tenant_id),
      attempts: Number(row.attempts ?? 0),
      plan: {
        eventId: String(row.event_id ?? ''),
        policyId: String(row.policy_id ?? ''),
        level: 0,
        channel: Number(row.channel ?? 0),
        recipient: String(row.recipient ?? ''),
        message: String(row.message ?? ''),
        // 投递回执表既没有 template_code 列也没有 level 列：重试时拿不到原始模板编码，
        // 且这里回填的 level 恒为 0。宿主发送器只按 (policyId, channel) 回查渠道行补上，
        // 不能把 level 加进 WHERE（渠道行的 level 通常是 1/3/5，否则永远查不到）。
        templateCode: null,
        ...(row.repeat_interval_seconds === null || row.repeat_interval_seconds === undefined
          ? {}
          : { repeatIntervalSeconds: Number(row.repeat_interval_seconds) }),
      },
    }))
  }
}
