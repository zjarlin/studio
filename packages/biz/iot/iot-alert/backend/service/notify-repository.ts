/**
 * 通知策略/通知组的持久化：`NotifyPolicyStore` 的 TS 对应。
 *
 * JVM 侧同一个类用 JDBC 原生 SQL 覆盖七张 iot_notify_* 表；这里保留同样的职责边界：
 * Repository 只做 SQL 与行→DTO 映射，匹配/静默/抑制/联系人解析由 Service 与
 * ResolveService 负责。所有写路径都在事务里，遵循 AGENTS.md 的命名（XxxRepository）。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db } from '@zjarlin/grm-db/backend'
import {
  jsonTokenText,
  stringifyJsonPreservingIntegers,
} from '@zjarlin/platform-http/shared'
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

  async listPolicies(tenantId: string | null): Promise<NotifyPolicy[]> {
    const d = this.sql
    const b = d.bindings()
    const { rows } = await this.db.query<Row>(
      d.sql(
        `SELECT ${d.idColumn('id', 'id')}, ${d.idColumn('tenant_id', 'tenant_id')}, name, description, `
        + `status, ${d.jsonText('match_conditions')} AS match_conditions, `
        + `${d.jsonText('effective_window')} AS effective_window, `
        + `repeat_interval_seconds, ${d.idColumn('escalation_policy_id', 'escalation_policy_id')} `
        + `FROM iot_notify_policy WHERE ${visibleTenantOf(tenantId, d, b)} ORDER BY id`,
      ),
      b.bindings,
    )
    // 渠道只读当前可见策略的：策略已按租户过滤，渠道表若全量读会把别的租户的
    // 行带进响应。历史行可能缺 tenant_id，所以按可见 policy id 取最稳妥。
    const visibleIds = rows.map((row) => String(row.id ?? '')).filter((id) => /^\d+$/.test(id))
    const cb = d.bindings()
    const channels = visibleIds.length === 0
      ? { rows: [] as Row[] }
      : await this.db.query<Row>(
        d.sql(
          `SELECT ${d.idColumn('id', 'id')}, ${d.idColumn('policy_id', 'policy_id')}, level, channel, template_code `
          + `FROM iot_notify_policy_channel WHERE policy_id IN (${cb.many(visibleIds)}) `
          + `ORDER BY policy_id, level, id`,
        ),
        cb.bindings,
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

  async enabledPolicies(tenantId: string | null): Promise<NotifyPolicy[]> {
    const all = await this.listPolicies(tenantId)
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
  async savePolicy(policy: NotifyPolicy, tenantId: string | null): Promise<string> {
    const d = this.sql
    // 值占位符按语句里出现的顺序重新登记：插入与更新语句的参数集合不同，
    // 共用一张绑定表会让 UPDATE 把 tenant 当成 name 绑进去（SQLite 直接报参数个数不符）。
    const valuesOf = (b: AlertBindings) => ({
      name: b.add(policy.name),
      status: b.add(policy.status),
      match: b.add(stringifyJsonPreservingIntegers(policy.matchConditions ?? {})),
      window: b.add(
        policy.effectiveWindow === null || policy.effectiveWindow === undefined
          ? null
          : stringifyJsonPreservingIntegers(policy.effectiveWindow),
      ),
      repeat: b.add(policy.repeatIntervalSeconds ?? null),
      escalation: b.add(policy.escalationPolicyId ?? null),
    })
    return this.db.connection().transaction(async (session) => {
      const nowSql = d.nowExpr()
      let resolvedId: string
      if (policy.id === undefined || policy.id === null) {
        const b = d.bindings()
        const tenant = b.add(tenantId)
        const v = valuesOf(b)
        const inserted = await session.query<{ readonly id: unknown }>(
          d.sql(
            `INSERT INTO iot_notify_policy(tenant_id,name,status,match_conditions,effective_window,`
            + `repeat_interval_seconds,escalation_policy_id,created_at,updated_at) `
            + `VALUES (${tenant},${v.name},${v.status},${jsonSlot(d, v.match)},${jsonSlot(d, v.window)},`
            + `${v.repeat},${v.escalation},${nowSql},${nowSql}) RETURNING ${d.idColumn('id', 'id')}`,
          ),
          b.bindings,
        )
        resolvedId = String(inserted.rows[0]?.id ?? '')
      } else {
        // 冻结基线的更新只按 id，不追加租户条件；保持同一口径，避免扩大行为变更。
        const b = d.bindings()
        const v = valuesOf(b)
        const where = d.idEquals('id', String(policy.id), b)
        await session.query(
          d.sql(
            `UPDATE iot_notify_policy SET name=${v.name}, status=${v.status}, `
            + `match_conditions=${jsonSlot(d, v.match)}, effective_window=${jsonSlot(d, v.window)}, `
            + `repeat_interval_seconds=${v.repeat}, escalation_policy_id=${v.escalation}, `
            + `updated_at=${nowSql} WHERE ${where}`,
          ),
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
          d.sql(
            `INSERT INTO iot_notify_policy_channel(tenant_id,policy_id,level,channel,template_code,created_at) `
            + `VALUES (${ib.add(tenantId)},${ib.add(resolvedId)},${ib.add(channel.level)},${ib.add(channel.channel)},`
            + `${ib.add(channel.templateCode ?? null)},${d.nowExpr()})`,
          ),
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

  async listGroups(tenantId: string | null): Promise<NotifyGroup[]> {
    const d = this.sql
    const b = d.bindings()
    const { rows } = await this.db.query<Row>(
      d.sql(
        `SELECT ${d.idColumn('id', 'id')}, ${d.idColumn('tenant_id', 'tenant_id')}, name, description, status `
        + `FROM iot_notify_group WHERE ${visibleTenantOf(tenantId, d, b)} ORDER BY id`,
      ),
      b.bindings,
    )
    return rows.map((row) => ({
      id: String(row.id),
      tenantId: nullableText(row.tenant_id),
      name: String(row.name ?? ''),
      description: nullableText(row.description),
      status: Number(row.status ?? 0),
    }))
  }

  async saveGroup(group: NotifyGroup, tenantId: string | null): Promise<string> {
    const d = this.sql
    const valuesOf = (b: AlertBindings) => ({
      name: b.add(group.name),
      description: b.add(group.description ?? null),
      status: b.add(group.status),
    })
    if (group.id === undefined || group.id === null) {
      const b = d.bindings()
      const tenant = b.add(tenantId)
      const v = valuesOf(b)
      const inserted = await this.db.query<{ readonly id: unknown }>(
        d.sql(
          `INSERT INTO iot_notify_group(tenant_id,name,description,status,created_at,updated_at) `
          + `VALUES (${tenant},${v.name},${v.description},${v.status},${d.nowExpr()},${d.nowExpr()}) `
          + `RETURNING ${d.idColumn('id', 'id')}`,
        ),
        b.bindings,
      )
      return String(inserted.rows[0]?.id ?? '')
    }
    const b = d.bindings()
    const v = valuesOf(b)
    const update = d.sql(
      `UPDATE iot_notify_group SET name=${v.name}, description=${v.description}, status=${v.status}, `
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

  async listMembers(groupId: string, tenantId: string | null): Promise<NotifyGroupMember[]> {
    const d = this.sql
    const b = d.bindings()
    // 与冻结基线一致：成员按 group_id 读；组的可见性由 listGroups 守住。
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

  async saveMember(member: NotifyGroupMember, tenantId: string | null): Promise<string> {
    const d = this.sql
    const b = d.bindings()
    const tenant = b.add(tenantId)
    const groupId = b.add(member.groupId)
    const memberType = b.add(member.memberType)
    const memberId = b.add(member.memberId)
    const channel = b.add(member.channel ?? null)
    const override = b.add(member.contactOverride ?? null)
    if (member.id === undefined || member.id === null) {
      const inserted = await this.db.query<{ readonly id: unknown }>(
        d.sql(
          `INSERT INTO iot_notify_group_member(tenant_id,group_id,member_type,member_id,channel,contact_override,created_at) `
          + `VALUES (${tenant},${groupId},${memberType},${memberId},${channel},${override},${d.nowExpr()}) `
          + `RETURNING ${d.idColumn('id', 'id')}`,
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

  async listSilences(tenantId: string | null): Promise<SilenceView[]> {
    const d = this.sql
    const b = d.bindings()
    const { rows } = await this.db.query<Row>(
      d.sql(
        `SELECT ${d.idColumn('id', 'id')}, ${d.jsonText('matcher')} AS matcher, starts_at, ends_at, reason, status `
        + `FROM iot_notify_silence WHERE ${visibleTenantOf(tenantId, d, b)} ORDER BY id`,
      ),
      b.bindings,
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
  async createSilence(input: SilenceInput, tenantId: string | null): Promise<string> {
    const d = this.sql
    const b = d.bindings()
    const inserted = await this.db.query<{ readonly id: unknown }>(
      d.sql(
        `INSERT INTO iot_notify_silence(tenant_id,matcher,starts_at,ends_at,reason,status,created_at) `
        + `VALUES (${b.add(tenantId)},${jsonSlot(d, b.add(stringifyJsonPreservingIntegers(input.matcher ?? {})))},`
        + `${b.add(input.startsAt)},${b.add(input.endsAt)},${b.add(input.reason)},`
        + `1,${d.nowExpr()}) RETURNING ${d.idColumn('id', 'id')}`,
      ),
      b.bindings,
    )
    return String(inserted.rows[0]?.id ?? '')
  }

  async updateSilence(id: string, input: SilenceInput, tenantId: string | null): Promise<boolean> {
    const d = this.sql
    const b = d.bindings()
    const matcher = b.add(stringifyJsonPreservingIntegers(input.matcher ?? {}))
    const startsAt = b.add(input.startsAt)
    const endsAt = b.add(input.endsAt)
    const reason = b.add(input.reason)
    const whereId = d.idEquals('id', id, b)
    // 冻结基线：只允许改 status=1 的静默；访问租户为空时只认租户为 NULL 的行，
    // 非空时要求 tenant_id 精确等于访问租户（全局静默不可由租户编辑）。
    // 租户谓词必须走同一份 bindings：占位符风格由连接决定，另拼 `?` 再追加值
    // 会在 PG 上与前面的 `$n` 撞号。
    const tenantGuard = tenantId === null
      ? ' AND tenant_id IS NULL'
      : ` AND ${d.idEquals('tenant_id', tenantId, b)}`
    const updated = await this.db.query(
      d.sql(
        `UPDATE iot_notify_silence SET matcher=${jsonSlot(d, matcher)}, `
        + `starts_at=${startsAt}, ends_at=${endsAt}, reason=${reason} `
        + `WHERE ${whereId} AND status = 1${tenantGuard}`,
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
  async listInhibits(tenantId: string | null): Promise<Array<{ source: Record<string, unknown>; target: Record<string, unknown>; equalLabels: unknown[] }>> {
    const d = this.sql
    const b = d.bindings()
    const { rows } = await this.db.query<Row>(
      d.sql(
        `SELECT ${d.jsonText('source_matcher')} AS source_matcher, `
        + `${d.jsonText('target_matcher')} AS target_matcher, `
        + `${d.jsonText('equal_labels')} AS equal_labels `
        + `FROM iot_notify_inhibit WHERE status = 1 AND ${visibleTenantOf(tenantId, d, b)}`,
      ),
      b.bindings,
    )
    return rows.map((row) => ({
      source: this.sql.jsonValue(row.source_matcher),
      target: this.sql.jsonValue(row.target_matcher),
      equalLabels: this.sql.jsonList(row.equal_labels),
    }))
  }

  /**
   * 活动告警：抑制判定需要查同一 tenant 下未恢复的告警。
   *
   * 冻结基线 `sourceActiveWithLabel()` 按 `device_id` / `rule_code` / `alarm_level`
   * 三列匹配；本仓这些告警没有独立的 device_id / rule_code 列，设备与规则身份写在
   * `dedup_key` 里（规则引擎写入 `{ruleCode, deviceId}`）。这里一次投影出三列 + 标签
   * JSON，由解析服务按冻结基线的键集合取值，避免按不存在的列判成永远不抑制。
   */
  async activeAlarmLabels(tenantId: string | null): Promise<Array<Record<string, unknown>>> {
    const d = this.sql
    const b = d.bindings()
    const sql = d.sql(
      `SELECT ${d.jsonText('dedup_key')} AS dedup_key, alarm_level, `
      + `${d.idColumn('device_id', 'device_id')}, rule_code FROM iot_fault_alarm `
      + `WHERE alarm_status IN ('ACTIVE','ACKNOWLEDGED') AND deleted = 0 `
      + `${tenantGuardOf(tenantId, d, b)}`,
    )
    const { rows } = await this.db.query<Row>(sql, b.bindings)
    return rows.map((row) => ({
      dedupKey: row.dedup_key === null || row.dedup_key === undefined
        ? null
        : this.sql.jsonValue(row.dedup_key),
      alarmLevel: row.alarm_level === null || row.alarm_level === undefined ? null : String(row.alarm_level),
      deviceId: row.device_id === null || row.device_id === undefined ? null : String(row.device_id),
      ruleCode: row.rule_code === null || row.rule_code === undefined ? null : String(row.rule_code),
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

/**
 * 活动告警的租户条件：冻结基线 `sourceActiveWithLabel()` 在租户非空时只查
 * `tenant_id = ?`；告警表里 `tenant_id IS NULL` 的历史行不参与跨租户抑制。
 */
function tenantGuardOf(tenantId: string | null, d: AlertSql, b: AlertBindings): string {
  if (tenantId === null) return ''
  if (!/^\d+$/.test(tenantId)) return ' AND 1 = 0'
  const placeholder = b.add(tenantId)
  return d.isSqlite
    ? ` AND CAST(tenant_id AS TEXT) = ${placeholder}`
    : ` AND tenant_id = ${placeholder}::bigint`
}

/**
 * 可见租户判据：冻结基线 `NotifyPolicyStore` 的读侧口径。
 *
 * - 访问租户为空（单租户部署）：只读 `tenant_id IS NULL` 的全局行；
 * - 访问租户非空：读全局行加本租户行；
 * - 非十进制租户号给恒假谓词，绝不把原文拼进 SQL。
 */
function visibleTenantOf(tenantId: string | null, d: AlertSql, b: AlertBindings): string {
  if (tenantId === null) return 'tenant_id IS NULL'
  if (!/^\d+$/.test(tenantId)) return '1 = 0'
  const placeholder = b.add(tenantId)
  return d.isSqlite
    ? `(tenant_id IS NULL OR CAST(tenant_id AS TEXT) = ${placeholder})`
    : `(tenant_id IS NULL OR tenant_id = ${placeholder}::bigint)`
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
