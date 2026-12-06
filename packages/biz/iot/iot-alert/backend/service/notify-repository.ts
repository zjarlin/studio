/**
 * 通知策略/通知组的持久化：`NotifyPolicyStore` 的 TS 对应。
 *
 * JVM 侧同一个类用 JDBC 原生 SQL 覆盖七张 iot_notify_* 表；这里保留同样的职责边界：
 * Repository 只做 SQL 与行→DTO 映射，匹配/静默/抑制/联系人解析由 Service 与
 * ResolveService 负责。所有写路径都在事务里，遵循 AGENTS.md 的命名（XxxRepository）。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db } from '@zjarlin/grm-db/backend'
import { jsonTokenText, stringifyJsonPreservingIntegers } from '@zjarlin/platform-http/shared'
import type {
  NotifyGroup,
  NotifyGroupMember,
  NotifyPolicy,
  NotifyPolicyChannel,
  SilenceInput,
  SilenceView,
} from '../../shared/index.ts'
import { alertSql, type AlertSql, type AlertBindings } from '../sql.ts'

/** 本域只收裸 SQL 读、事务与连接方言来源。 */
export type NotifyDbConnection = Pick<Db, 'connection' | 'query' | 'transaction'>

type Row = Record<string, unknown>

/**
 * 通知策略 Repository。
 *
 * 事务用 `db.connection().transaction()` 而不是 `db.transaction()`：后者会
 * `requireModels()`，而本包没有注册模型（`grm-db/backend/index.ts:1023`）。
 */
@Single()
export class NotifyRepository {
  private readonly dialect: AlertSql

  constructor(@inject(GRM_DB) private readonly db: NotifyDbConnection) {
    this.dialect = alertSql(db)
  }

  private get sql(): AlertSql {
    return this.dialect
  }

  // ── 策略 ────────────────────────────────────────────────────────────────

  async listPolicies(): Promise<NotifyPolicy[]> {
    const d = this.sql
    const { rows } = await this.db.query<Row>(
      `SELECT ${d.idColumn('id', 'id')}, ${d.idColumn('tenant_id', 'tenant_id')}, name, description, `
      + `status, ${d.jsonText('match_conditions')} AS match_conditions, `
      + `${d.jsonText('effective_window')} AS effective_window, `
      + `repeat_interval_seconds, ${d.idColumn('escalation_policy_id', 'escalation_policy_id')} `
      + `FROM iot_notify_policy ORDER BY id`,
    )
    const channels = await this.db.query<Row>(
      `SELECT ${d.idColumn('id', 'id')}, ${d.idColumn('policy_id', 'policy_id')}, level, channel, template_code `
      + `FROM iot_notify_policy_channel ORDER BY policy_id, level, id`,
    )
    const byPolicy = new Map<string, NotifyPolicyChannel[]>()
    for (const row of channels.rows) {
      const policyId = String(row.policy_id ?? '')
      const list = byPolicy.get(policyId) ?? []
      list.push({
        id: String(row.id),
        level: Number(row.level ?? 0),
        channel: Number(row.channel ?? 0),
        templateCode: row.template_code === null || row.template_code === undefined
          ? null
          : String(row.template_code),
      })
      byPolicy.set(policyId, list)
    }
    return rows.map((row): NotifyPolicy => {
      const id = String(row.id)
      return {
        id,
        tenantId: nullableText(row.tenant_id),
        name: String(row.name ?? ''),
        status: Number(row.status ?? 0),
        matchConditions: groupIdsAsText(this.sql.jsonValue(row.match_conditions)),
        effectiveWindow: row.effective_window === null || row.effective_window === undefined
          ? null
          : this.sql.jsonValue(row.effective_window),
        repeatIntervalSeconds: nullableNumber(row.repeat_interval_seconds),
        escalationPolicyId: nullableText(row.escalation_policy_id),
        channels: byPolicy.get(id) ?? [],
      }
    })
  }

  async enabledPolicies(): Promise<NotifyPolicy[]> {
    const all = await this.listPolicies()
    return all.filter((policy) => policy.status === 1)
  }

  /**
   * 保存通知策略。
   *
   * 两个 JSON 列必须用保真序列化：控制器交给这里的对象来自
   * `receiveJsonBody()`，19 位整数在值上已经舍过，原文只记在旁表里。
   * 普通 `JSON.stringify()` 会把 `{"groupIds":[2080523674778288136]}` 静默写成
   * `…000`，随后 `membersOfGroups()` 查不到任何成员，通知计划为空。
   */
  async savePolicy(policy: NotifyPolicy): Promise<string> {
    const d = this.sql
    return this.db.connection().transaction(async (session) => {
      const b = d.bindings()
      const name = b.add(policy.name)
      const status = b.add(policy.status)
      const match = b.add(stringifyJsonPreservingIntegers(policy.matchConditions ?? {}))
      const window = b.add(
        policy.effectiveWindow === null || policy.effectiveWindow === undefined
          ? null
          : stringifyJsonPreservingIntegers(policy.effectiveWindow),
      )
      const repeat = b.add(policy.repeatIntervalSeconds ?? null)
      const escalation = b.add(policy.escalationPolicyId ?? null)
      const nowSql = d.nowExpr()
      let resolvedId: string
      if (policy.id === undefined || policy.id === null) {
        const inserted = await session.query<{ readonly id: unknown }>(
          `INSERT INTO iot_notify_policy(name,status,match_conditions,effective_window,`
          + `repeat_interval_seconds,escalation_policy_id,created_at,updated_at) `
          + `VALUES (${name},${status},${jsonSlot(d, match)},${jsonSlot(d, window)},`
          + `${repeat},${escalation},${nowSql},${nowSql}) RETURNING ${d.idColumn('id', 'id')}`,
          b.bindings,
        )
        resolvedId = String(inserted.rows[0]?.id ?? '')
      } else {
        const where = d.idEquals('id', String(policy.id), b)
        await session.query(
          `UPDATE iot_notify_policy SET name=${name}, status=${status}, `
          + `match_conditions=${jsonSlot(d, match)}, effective_window=${jsonSlot(d, window)}, `
          + `repeat_interval_seconds=${repeat}, escalation_policy_id=${escalation}, `
          + `updated_at=${nowSql} WHERE ${where}`,
          b.bindings,
        )
        resolvedId = String(policy.id)
      }
      if (!/^\d+$/.test(resolvedId)) throw new Error('通知策略保存失败')

      const cb = d.bindings()
      await session.query(
        `DELETE FROM iot_notify_policy_channel WHERE ${d.idEquals('policy_id', resolvedId, cb)}`,
        cb.bindings,
      )
      for (const channel of policy.channels ?? []) {
        const ib = d.bindings()
        await session.query(
          `INSERT INTO iot_notify_policy_channel(policy_id,level,channel,template_code,created_at) `
          + `VALUES (${ib.add(resolvedId)},${ib.add(channel.level)},${ib.add(channel.channel)},`
          + `${ib.add(channel.templateCode ?? null)},${d.nowExpr()})`,
          ib.bindings,
        )
      }
      return resolvedId
    })
  }

  async deletePolicy(id: string): Promise<boolean> {
    const d = this.sql
    return this.db.connection().transaction(async (session) => {
      const channelsBinding = d.bindings()
      await session.query(
        `DELETE FROM iot_notify_policy_channel WHERE ${d.idEquals('policy_id', id, channelsBinding)}`,
        channelsBinding.bindings,
      )
      const b = d.bindings()
      const deleted = await session.query(
        `DELETE FROM iot_notify_policy WHERE ${d.idEquals('id', id, b)}`,
        b.bindings,
      )
      return deleted.rowCount > 0
    })
  }

  // ── 通知组 ──────────────────────────────────────────────────────────────

  async listGroups(): Promise<NotifyGroup[]> {
    const d = this.sql
    const { rows } = await this.db.query<Row>(
      `SELECT ${d.idColumn('id', 'id')}, ${d.idColumn('tenant_id', 'tenant_id')}, name, description, status `
      + `FROM iot_notify_group ORDER BY id`,
    )
    return rows.map((row) => ({
      id: String(row.id),
      tenantId: nullableText(row.tenant_id),
      name: String(row.name ?? ''),
      description: nullableText(row.description),
      status: Number(row.status ?? 0),
    }))
  }

  async saveGroup(group: NotifyGroup): Promise<string> {
    const d = this.sql
    const b = d.bindings()
    const name = b.add(group.name)
    const description = b.add(group.description ?? null)
    const status = b.add(group.status)
    if (group.id === undefined || group.id === null) {
      const inserted = await this.db.query<{ readonly id: unknown }>(
        d.sql(
          `INSERT INTO iot_notify_group(name,description,status,created_at,updated_at) `
          + `VALUES (${name},${description},${status},${d.nowExpr()},${d.nowExpr()}) RETURNING ${d.idColumn('id', 'id')}`,
        ),
        b.bindings,
      )
      return String(inserted.rows[0]?.id ?? '')
    }
    const update = d.sql(
      `UPDATE iot_notify_group SET name=${name}, description=${description}, status=${status}, `
      + `updated_at=${d.nowExpr()} WHERE ${d.idEquals('id', String(group.id), b)}`,
    )
    await this.db.query(update, b.bindings)
    return String(group.id)
  }

  async deleteGroup(id: string): Promise<boolean> {
    const d = this.sql
    return this.db.connection().transaction(async (session) => {
      const membersBinding = d.bindings()
      await session.query(
        `DELETE FROM iot_notify_group_member WHERE ${d.idEquals('group_id', id, membersBinding)}`,
        membersBinding.bindings,
      )
      const b = d.bindings()
      const deleted = await session.query(
        d.sql(`DELETE FROM iot_notify_group WHERE ${d.idEquals('id', id, b)}`),
        b.bindings,
      )
      return deleted.rowCount > 0
    })
  }

  async listMembers(groupId: string): Promise<NotifyGroupMember[]> {
    const d = this.sql
    const b = d.bindings()
    const { rows } = await this.db.query<Row>(
      d.sql(
        `SELECT ${d.idColumn('id', 'id')}, ${d.idColumn('group_id', 'group_id')}, member_type, `
        + `${d.idColumn('member_id', 'member_id')}, channel, contact_override `
        + `FROM iot_notify_group_member WHERE ${d.idEquals('group_id', groupId, b)} ORDER BY id`,
      ),
      b.bindings,
    )
    return rows.map((row) => ({
      id: String(row.id),
      groupId: String(row.group_id),
      memberType: String(row.member_type) === 'ROLE' ? 'ROLE' : 'USER',
      memberId: String(row.member_id),
      channel: nullableNumber(row.channel),
      contactOverride: nullableText(row.contact_override),
    }))
  }

  async saveMember(member: NotifyGroupMember): Promise<string> {
    const d = this.sql
    const b = d.bindings()
    const groupId = b.add(member.groupId)
    const memberType = b.add(member.memberType)
    const memberId = b.add(member.memberId)
    const channel = b.add(member.channel ?? null)
    const override = b.add(member.contactOverride ?? null)
    if (member.id === undefined || member.id === null) {
      const inserted = await this.db.query<{ readonly id: unknown }>(
        d.sql(
          `INSERT INTO iot_notify_group_member(group_id,member_type,member_id,channel,contact_override,created_at) `
          + `VALUES (${groupId},${memberType},${memberId},${channel},${override},${d.nowExpr()}) RETURNING ${d.idColumn('id', 'id')}`,
        ),
        b.bindings,
      )
      return String(inserted.rows[0]?.id ?? '')
    }
    const mb = d.bindings()
    await this.db.query(
      d.sql(
        `UPDATE iot_notify_group_member SET group_id=${mb.add(member.groupId)}, `
        + `member_type=${mb.add(member.memberType)}, member_id=${mb.add(member.memberId)}, `
        + `channel=${mb.add(member.channel ?? null)}, contact_override=${mb.add(member.contactOverride ?? null)} `
        + `WHERE ${d.idEquals('id', String(member.id), mb)}`,
      ),
      mb.bindings,
    )
    return String(member.id)
  }

  async deleteMember(id: string): Promise<boolean> {
    const d = this.sql
    const b = d.bindings()
    const deleted = await this.db.query(
      d.sql(`DELETE FROM iot_notify_group_member WHERE ${d.idEquals('id', id, b)}`),
      b.bindings,
    )
    return deleted.rowCount > 0
  }

  /** 策略 matchConditions.groupIds → 组成员，无关联表无外键。 */
  async membersOfGroups(groupIds: readonly string[]): Promise<NotifyGroupMember[]> {
    if (groupIds.length === 0) return []
    const d = this.sql
    const b = d.bindings()
    const { rows } = await this.db.query<Row>(
      d.sql(
        `SELECT ${d.idColumn('id', 'id')}, ${d.idColumn('group_id', 'group_id')}, member_type, `
        + `${d.idColumn('member_id', 'member_id')}, channel, contact_override `
        + `FROM iot_notify_group_member WHERE group_id IN (${b.many(groupIds)}) ORDER BY group_id, id`,
      ),
      b.bindings,
    )
    return rows.map((row) => ({
      id: String(row.id),
      groupId: String(row.group_id),
      memberType: String(row.member_type) === 'ROLE' ? 'ROLE' : 'USER',
      memberId: String(row.member_id),
      channel: nullableNumber(row.channel),
      contactOverride: nullableText(row.contact_override),
    }))
  }

  // ── 静默与抑制 ──────────────────────────────────────────────────────────

  async listSilences(): Promise<SilenceView[]> {
    const d = this.sql
    const { rows } = await this.db.query<Row>(
      `SELECT ${d.idColumn('id', 'id')}, ${d.jsonText('matcher')} AS matcher, starts_at, ends_at, reason, status `
      + `FROM iot_notify_silence ORDER BY id`,
    )
    return rows.map((row) => ({
      id: String(row.id),
      matcher: groupIdsAsText(this.sql.jsonValue(row.matcher)),
      startsAt: this.sql.timeText(row.starts_at) ?? '',
      endsAt: this.sql.timeText(row.ends_at) ?? '',
      reason: String(row.reason ?? ''),
      status: Number(row.status ?? 0),
    }))
  }

  /** 静默匹配器同样要保留请求体里的 19 位整数原文（理由见 `savePolicy()`）。 */
  async createSilence(input: SilenceInput): Promise<string> {
    const d = this.sql
    const b = d.bindings()
    const inserted = await this.db.query<{ readonly id: unknown }>(
      d.sql(
        `INSERT INTO iot_notify_silence(matcher,starts_at,ends_at,reason,status,created_at) `
        + `VALUES (${jsonSlot(d, b.add(stringifyJsonPreservingIntegers(input.matcher ?? {})))},`
        + `${b.add(input.startsAt)},${b.add(input.endsAt)},${b.add(input.reason)},`
        + `1,${d.nowExpr()}) RETURNING ${d.idColumn('id', 'id')}`,
      ),
      b.bindings,
    )
    return String(inserted.rows[0]?.id ?? '')
  }

  async updateSilence(id: string, input: SilenceInput): Promise<boolean> {
    const d = this.sql
    const b = d.bindings()
    const updated = await this.db.query(
      d.sql(
        `UPDATE iot_notify_silence SET matcher=${jsonSlot(d, b.add(stringifyJsonPreservingIntegers(input.matcher ?? {})))}, `
        + `starts_at=${b.add(input.startsAt)}, ends_at=${b.add(input.endsAt)}, reason=${b.add(input.reason)} `
        + `WHERE ${d.idEquals('id', id, b)}`,
      ),
      b.bindings,
    )
    return updated.rowCount > 0
  }

  async revokeSilence(id: string): Promise<boolean> {
    const d = this.sql
    const b = d.bindings()
    const updated = await this.db.query(
      d.sql(`UPDATE iot_notify_silence SET status=0 WHERE ${d.idEquals('id', id, b)}`),
      b.bindings,
    )
    return updated.rowCount > 0
  }

  /** 抑制规则：source/target matcher + equal_labels 全部是 JSON 列。 */
  async listInhibits(): Promise<Array<{ source: Record<string, unknown>; target: Record<string, unknown>; equalLabels: unknown[] }>> {
    const d = this.sql
    const { rows } = await this.db.query<Row>(
      `SELECT ${d.jsonText('source_matcher')} AS source_matcher, `
      + `${d.jsonText('target_matcher')} AS target_matcher, `
      + `${d.jsonText('equal_labels')} AS equal_labels `
      + `FROM iot_notify_inhibit WHERE status = 1`,
    )
    return rows.map((row) => ({
      source: this.sql.jsonValue(row.source_matcher),
      target: this.sql.jsonValue(row.target_matcher),
      equalLabels: this.sql.jsonList(row.equal_labels),
    }))
  }

  /** 活动告警：抑制判定需要查同一 tenant 下未恢复的告警标签，本批只取必要列。 */
  async activeAlarmLabels(tenantId: string | null): Promise<Array<Record<string, unknown>>> {
    const d = this.sql
    const sql = d.sql(
      `SELECT ${d.jsonText('dedup_key')} AS dedup_key, alarm_level FROM iot_fault_alarm `
      + `WHERE alarm_status IN ('ACTIVE','ACKNOWLEDGED') `
      + (tenantId === null ? '' : `AND ${d.idEqualsParam('tenant_id')} `),
    )
    const { rows } = await this.db.query<Row>(sql, tenantId === null ? [] : [tenantId])
    return rows.map((row) => ({
      dedupKey: row.dedup_key === null || row.dedup_key === undefined
        ? null
        : this.sql.jsonValue(row.dedup_key),
      alarmLevel: row.alarm_level === null || row.alarm_level === undefined ? null : String(row.alarm_level),
    }))
  }

  /** 投递回执：resolve 只计划，不写；dispatch 后置批次才调用。 */
  async insertDelivery(plan: {
    tenantId: string | null
    eventId: string
    policyId: string
    channel: number
    recipient: string
    message: string
    repeatIntervalSeconds: number | null
  }): Promise<string> {
    const d = this.sql
    const b = d.bindings()
    const inserted = await this.db.query<{ readonly id: unknown }>(
      d.sql(
        `INSERT INTO iot_notify_delivery(tenant_id,event_id,policy_id,channel,recipient,message,`
        + `repeat_interval_seconds,state,attempts,created_at) `
        + `VALUES (${b.add(plan.tenantId)},${b.add(plan.eventId)},${b.add(plan.policyId)},`
        + `${b.add(plan.channel)},${b.add(plan.recipient)},${b.add(plan.message)},`
        + `${b.add(plan.repeatIntervalSeconds)},'PENDING',0,${d.nowExpr()}) RETURNING ${d.idColumn('id', 'id')}`,
      ),
      b.bindings,
    )
    return String(inserted.rows[0]?.id ?? '')
  }
}

/** PG 的 JSON 绑定要 `::jsonb`；占位符已由 bindings 生成，只需在片段后追加 cast。 */
function jsonSlot(d: AlertSql, placeholderText: string): string {
  return d.isSqlite ? placeholderText : `${placeholderText}::jsonb`
}

/**
 * 响应 DTO 边界把 `groupIds` 收敛成十进制字符串数组。
 *
 * 库内历史行可能是 JSON 数字 token，甚至越过 JS 安全整数范围。即使仓储用
 * `parseJsonPreservingNumbers()` 把原文保真到响应正文，浏览器读回时仍会用
 * `JSON.parse()` 把这个数字舍成附近另一个值。`groupIds` 是前端会选择、编辑并
 * 回传的业务主键，因此必须在 DTO 边界改成字符串；其余任意 JSON 字段保持原形状。
 */
function groupIdsAsText(value: Record<string, unknown>): Record<string, unknown> {
  const groupIds = value.groupIds
  if (!Array.isArray(groupIds)) return value
  return {
    ...value,
    groupIds: groupIds.flatMap((item) => {
      const id = decimalIdText(item)
      return id === null ? [] : [id]
    }),
  }
}

/** 保真数字标记 / 字符串 / 安全整数 → 十进制原文；其它形状不冒充主键。 */
function decimalIdText(value: unknown): string | null {
  const token = jsonTokenText(value)
  if (token !== undefined) return /^\d+$/.test(token) ? token : null
  if (typeof value === 'string') {
    const text = value.trim()
    return /^\d+$/.test(text) ? text : null
  }
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return String(value)
  return null
}

function nullableText(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value)
}

function nullableNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}
