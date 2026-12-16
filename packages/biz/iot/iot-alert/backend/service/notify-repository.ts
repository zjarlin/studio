/**
 * 通知策略/通知组的持久化：`NotifyPolicyStore` 的 TS 对应。
 *
 * JVM 侧同一个类用 JDBC 原生 SQL 覆盖七张 iot_notify_* 表；这里保留同样的职责边界：
 * Repository 只做 SQL 与行→DTO 映射，匹配/静默/抑制/联系人解析由 Service 与
 * ResolveService 负责。所有写路径都在事务里，遵循 AGENTS.md 的命名（XxxRepository）。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db, namedResultOf } from '@zjarlin/tgm-ext/backend'
import {
  jsonTokenText,
  stringifyJsonPreservingIntegers,
} from '@zjarlin/platform-wire/backend'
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
export type NotifyDbConnection = Pick<Db, 'connection' | 'query' | 'transaction' | 'client'>

type Row = Record<string, unknown>

/**
 * 通知策略 Repository。
 *
 * 事务用 `db.connection().transaction()` 而不是 `db.transaction()`：后者会
 * `requireModels()`，而本包没有注册模型（`tgm-ext/backend/index.ts:1023`）。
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
    const { rows } = namedResultOf<Row>(await this.db.client().rawSql(
      d.sql(
        `SELECT ${d.idColumn('p.id', 'id')}, ${d.idColumn('p.tenant_id', 'tenant_id')}, p.name, p.description, `
        + `p.status, ${d.jsonText('p.match_conditions')} AS match_conditions, `
        + `${d.jsonText('p.effective_window')} AS effective_window, `
        + `p.repeat_interval_seconds, ${d.idColumn('p.escalation_policy_id', 'escalation_policy_id')} `
        + `FROM iot_notify_policy p WHERE ${d.visibleTenantOf('p.tenant_id', tenantId, b)} ORDER BY p.id`,
      ),
      b.bindings,
    ))
    // 渠道只读当前可见策略的：策略已按租户过滤，渠道表若全量读会把别的租户的
    // 行带进响应。历史行可能缺 tenant_id，所以按可见 policy id 取最稳妥。
    const visibleIds = rows.map((row) => String(row.id ?? '')).filter((id) => /^\d+$/.test(id))
    const cb = d.bindings()
    const channels = visibleIds.length === 0
      ? { rows: [] as Row[] }
      : namedResultOf<Row>(await this.db.client().rawSql(
        d.sql(
          `SELECT ${d.idColumn('c.id', 'id')}, ${d.idColumn('c.policy_id', 'policy_id')}, c.level, c.channel, c.template_code `
          + `FROM iot_notify_policy_channel c WHERE c.policy_id IN (${cb.many(visibleIds)}) `
          + `ORDER BY c.policy_id, c.level, c.channel`,
        ),
        cb.bindings,
      ))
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
  async savePolicy(policy: NotifyPolicy, tenantId: string | null): Promise<string | null> {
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
        const inserted = namedResultOf<{ readonly id: unknown }>(await session.sql.rawSql(
          d.sql(
            `INSERT INTO iot_notify_policy(tenant_id,name,status,match_conditions,effective_window,`
            + `repeat_interval_seconds,escalation_policy_id,created_at,updated_at) `
            + `VALUES (${tenant},${v.name},${v.status},${d.jsonParam(v.match)},${d.jsonParam(v.window)},`
            + `${v.repeat},${v.escalation},${nowSql},${nowSql}) RETURNING ${d.idColumn('id', 'id')}`,
          ),
          b.bindings,
        ))
        resolvedId = String(inserted.rows[0]?.id ?? '')
      } else {
        // 更新必须带精确归属：全局行可被所有租户看见，但不能被任一租户改写。
        // 子渠道的整组替换要等父行更新确认命中后再做，避免越权请求先删掉
        // 别的租户的渠道行、随后父行不匹配却留下半完成的写。
        const b = d.bindings()
        const v = valuesOf(b)
        const whereId = d.idEquals('id', String(policy.id), b)
        const tenantGuard = d.exactTenantOf('tenant_id', tenantId, b)
        const updated = namedResultOf(await session.sql.rawSql(
          d.sql(
            `UPDATE iot_notify_policy SET name=${v.name}, status=${v.status}, `
            + `match_conditions=${d.jsonParam(v.match)}, effective_window=${d.jsonParam(v.window)}, `
            + `repeat_interval_seconds=${v.repeat}, escalation_policy_id=${v.escalation}, `
            + `updated_at=${nowSql} WHERE ${whereId} AND ${tenantGuard}`,
          ),
          b.bindings,
        ))
        if (updated.rowCount === 0) return null
        resolvedId = String(policy.id)
      }
      if (!/^\d+$/.test(resolvedId)) throw new Error('通知策略保存失败')

      const cb = d.bindings()
      namedResultOf(await session.sql.rawSql(
        `DELETE FROM iot_notify_policy_channel WHERE ${d.idEquals('policy_id', resolvedId, cb)}`,
        cb.bindings,
      ))
      for (const channel of policy.channels ?? []) {
        const ib = d.bindings()
        namedResultOf(await session.sql.rawSql(
          d.sql(
            `INSERT INTO iot_notify_policy_channel(tenant_id,policy_id,level,channel,template_code,created_at) `
            + `VALUES (${ib.add(tenantId)},${ib.add(resolvedId)},${ib.add(channel.level)},${ib.add(channel.channel)},`
            + `${ib.add(channel.templateCode ?? null)},${d.nowExpr()})`,
          ),
          ib.bindings,
        ))
      }
      return resolvedId
    })
  }

  async deletePolicy(id: string, tenantId: string | null): Promise<boolean> {
    const d = this.sql
    return this.db.connection().transaction(async (session) => {
      const pb = d.bindings()
      const owned = namedResultOf<Row>(await session.sql.rawSql(
        d.sql(
          `SELECT ${d.idColumn('id', 'id')} FROM iot_notify_policy WHERE `
          + `${d.idEquals('id', id, pb)} AND ${d.exactTenantOf('tenant_id', tenantId, pb)}`,
        ),
        pb.bindings,
      ))
      // 先确认父行归属，再碰子表：否则越权删除会先抹掉别的租户的渠道行，
      // 随后父行 0 行才发现不匹配，留下不可回滚的孤儿写入。
      if (owned.rows.length === 0) return false
      const channelsBinding = d.bindings()
      namedResultOf(await session.sql.rawSql(
        `DELETE FROM iot_notify_policy_channel WHERE ${d.idEquals('policy_id', id, channelsBinding)}`,
        channelsBinding.bindings,
      ))
      const b = d.bindings()
      // 绑定顺序必须与 SQL 文本一致：id 先出现，租户谓词后出现。
      const deleted = namedResultOf(await session.sql.rawSql(
        `DELETE FROM iot_notify_policy WHERE ${d.idEquals('id', id, b)} `
        + `AND ${d.exactTenantOf('tenant_id', tenantId, b)}`,
        b.bindings,
      ))
      return deleted.rowCount > 0
    })
  }

  // ── 通知组 ──────────────────────────────────────────────────────────────

  async listGroups(tenantId: string | null): Promise<NotifyGroup[]> {
    const d = this.sql
    const b = d.bindings()
    const { rows } = namedResultOf<Row>(await this.db.client().rawSql(
      d.sql(
        `SELECT ${d.idColumn('g.id', 'id')}, ${d.idColumn('g.tenant_id', 'tenant_id')}, g.name, g.description, g.status `
        + `FROM iot_notify_group g WHERE ${d.visibleTenantOf('g.tenant_id', tenantId, b)} ORDER BY g.id`,
      ),
      b.bindings,
    ))
    return rows.map((row) => ({
      id: String(row.id),
      tenantId: nullableText(row.tenant_id),
      name: String(row.name ?? ''),
      description: nullableText(row.description),
      status: Number(row.status ?? 0),
    }))
  }

  async saveGroup(group: NotifyGroup, tenantId: string | null): Promise<string | null> {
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
      const inserted = namedResultOf<{ readonly id: unknown }>(await this.db.client().rawSql(
        d.sql(
          `INSERT INTO iot_notify_group(tenant_id,name,description,status,created_at,updated_at) `
          + `VALUES (${tenant},${v.name},${v.description},${v.status},${d.nowExpr()},${d.nowExpr()}) `
          + `RETURNING ${d.idColumn('id', 'id')}`,
        ),
        b.bindings,
      ))
      return String(inserted.rows[0]?.id ?? '')
    }
    const b = d.bindings()
    const v = valuesOf(b)
    const update = d.sql(
      `UPDATE iot_notify_group SET name=${v.name}, description=${v.description}, status=${v.status}, `
      + `updated_at=${d.nowExpr()} WHERE ${d.idEquals('id', String(group.id), b)} `
      + `AND ${d.exactTenantOf('tenant_id', tenantId, b)}`,
    )
    const updated = namedResultOf(await this.db.client().rawSql(update, b.bindings))
    if (updated.rowCount === 0) return null
    return String(group.id)
  }

  async deleteGroup(id: string, tenantId: string | null): Promise<boolean> {
    const d = this.sql
    return this.db.connection().transaction(async (session) => {
      const gb = d.bindings()
      const owned = namedResultOf<Row>(await session.sql.rawSql(
        d.sql(
          `SELECT ${d.idColumn('id', 'id')} FROM iot_notify_group WHERE `
          + `${d.idEquals('id', id, gb)} AND ${d.exactTenantOf('tenant_id', tenantId, gb)}`,
        ),
        gb.bindings,
      ))
      if (owned.rows.length === 0) return false
      const membersBinding = d.bindings()
      namedResultOf(await session.sql.rawSql(
        `DELETE FROM iot_notify_group_member WHERE ${d.idEquals('group_id', id, membersBinding)}`,
        membersBinding.bindings,
      ))
      const b = d.bindings()
      // 同上：先登记 id，再登记租户，顺序与 WHERE 文本一致。
      const deleted = namedResultOf(await session.sql.rawSql(
        d.sql(`DELETE FROM iot_notify_group WHERE ${d.idEquals('id', id, b)} `
          + `AND ${d.exactTenantOf('tenant_id', tenantId, b)}`),
        b.bindings,
      ))
      return deleted.rowCount > 0
    })
  }

  async listMembers(groupId: string, tenantId: string | null): Promise<NotifyGroupMember[]> {
    const d = this.sql
    const b = d.bindings()
    // 成员读侧同时校验父组与成员行：父组可见只说明这个组可以被当前租户
    // 引用，成员行仍要按全局 + 当前租户过滤，避免全局组把别租户的成员
    // 行带进当前租户的编辑界面。
    // SQL 文本顺序是「组 id → 父组可见性 → 成员可见性」，绑定也必须同序；
    // 先把可见性谓词登记进 bindings 会让组 id 绑到租户槽位，查询恒空。
    const { rows } = namedResultOf<Row>(await this.db.client().rawSql(
      d.sql(
        `SELECT ${d.idColumn('m.id', 'id')}, ${d.idColumn('m.group_id', 'group_id')}, `
        + `m.member_type, ${d.idColumn('m.member_id', 'member_id')}, m.channel, `
        + `m.mobile_override, m.email_override `
        + `FROM iot_notify_group_member m JOIN iot_notify_group g ON g.id = m.group_id `
        + `WHERE ${d.idEquals('m.group_id', groupId, b)} `
        + `AND ${d.visibleTenantOf('g.tenant_id', tenantId, b)} `
        + `AND ${d.visibleTenantOf('m.tenant_id', tenantId, b)} `
        + `ORDER BY m.id`,
      ),
      b.bindings,
    ))
    return rows.map((row) => ({
      id: String(row.id),
      groupId: String(row.group_id),
      memberType: String(row.member_type) === 'ROLE' ? 'ROLE' : 'USER',
      memberId: String(row.member_id),
      channel: nullableNumber(row.channel),
      mobileOverride: nullableText(row.mobile_override),
      emailOverride: nullableText(row.email_override),
    }))
  }

  async saveMember(member: NotifyGroupMember, tenantId: string | null): Promise<string | null> {
    const d = this.sql
    return this.db.connection().transaction(async (session) => {
      // 父组必须先确认属于当前访问租户，子表才会被写。更新成员时新旧父组
      // 都要校验，否则可以用一次 update 把成员塞进别租户的组里。
      const gb = d.bindings()
      const parent = namedResultOf<Row>(await session.sql.rawSql(
        d.sql(
          `SELECT ${d.idColumn('id', 'id')} FROM iot_notify_group WHERE `
          + `${d.idEquals('id', String(member.groupId), gb)} AND ${d.exactTenantOf('tenant_id', tenantId, gb)}`,
        ),
        gb.bindings,
      ))
      if (parent.rows.length === 0) return null
      const overrides = overrideValuesOf(member)
      const b = d.bindings()
      const tenant = b.add(tenantId)
      const groupId = b.add(member.groupId)
      const memberType = b.add(member.memberType)
      const memberId = b.add(member.memberId)
      const channel = b.add(member.channel ?? null)
      const mobile = b.add(overrides.mobile)
      const email = b.add(overrides.email)
      if (member.id === undefined || member.id === null) {
        const inserted = namedResultOf<{ readonly id: unknown }>(await session.sql.rawSql(
          d.sql(
            `INSERT INTO iot_notify_group_member(tenant_id,group_id,member_type,member_id,channel,`
            + `mobile_override,email_override,contact_override,created_at) `
            + `VALUES (${tenant},${groupId},${memberType},${memberId},${channel},${mobile},${email},NULL,${d.nowExpr()}) `
            + `RETURNING ${d.idColumn('id', 'id')}`,
          ),
          b.bindings,
        ))
        return String(inserted.rows[0]?.id ?? '')
      }
      const mb = d.bindings()
      // SET 列在前、id 与租户谓词在后：先登记 SET 值，再登记 id 与租户。
      const updated = namedResultOf(await session.sql.rawSql(
        d.sql(
          `UPDATE iot_notify_group_member SET group_id=${mb.add(member.groupId)}, `
          + `member_type=${mb.add(member.memberType)}, member_id=${mb.add(member.memberId)}, `
          + `channel=${mb.add(member.channel ?? null)}, mobile_override=${mb.add(overrides.mobile)}, `
          + `email_override=${mb.add(overrides.email)}, contact_override=NULL `
          + `WHERE ${d.idEquals('id', String(member.id), mb)} `
          + `AND ${d.exactTenantOf('tenant_id', tenantId, mb)}`,
        ),
        mb.bindings,
      ))
      return updated.rowCount > 0 ? String(member.id) : null
    })
  }

  async deleteMember(id: string, tenantId: string | null): Promise<boolean> {
    const d = this.sql
    return this.db.connection().transaction(async (session) => {
      // 先按成员行与父组双重归属确认；父组已删或不属于当前租户时，成员行
      // 即使 tenant_id 匹配也不得单独删除，避免留下别租户的孤儿引用被清理掉。
      const ob = d.bindings()
      const owned = namedResultOf<Row>(await session.sql.rawSql(
        d.sql(
          `SELECT ${d.idColumn('m.id', 'id')} FROM iot_notify_group_member m `
          + `JOIN iot_notify_group g ON g.id = m.group_id WHERE ${d.idEquals('m.id', id, ob)} `
          + `AND ${d.exactTenantOf('m.tenant_id', tenantId, ob)} `
          + `AND ${d.exactTenantOf('g.tenant_id', tenantId, ob)}`,
        ),
        ob.bindings,
      ))
      if (owned.rows.length === 0) return false
      const b = d.bindings()
      // 绑定顺序与 SQL 文本一致：id 先于租户。
      const deleted = namedResultOf(await session.sql.rawSql(
        d.sql(`DELETE FROM iot_notify_group_member WHERE ${d.idEquals('id', id, b)} `
          + `AND ${d.exactTenantOf('tenant_id', tenantId, b)}`),
        b.bindings,
      ))
      return deleted.rowCount > 0
    })
  }

  /** 策略 matchConditions.groupIds → 组成员，无关联表无外键。 */
  async membersOfGroups(groupIds: readonly string[], tenantId: string | null): Promise<NotifyGroupMember[]> {
    if (groupIds.length === 0) return []
    const d = this.sql
    const b = d.bindings()
    // 父组也必须可见：策略里的 groupIds 是普通 JSON 值，可以写入任意编号。
    // 只按 group_id 读成员会让一条本租户策略把别租户的组展开进收件人。
    // 与 listMembers 同一口径：IN 的 groupIds 在 SQL 文本里最靠前，必须
    // 先登记，再登记父组/成员可见性；否则第一个租户占位符会吃掉组编号。
    const { rows } = namedResultOf<Row>(await this.db.client().rawSql(
      d.sql(
        `SELECT ${d.idColumn('m.id', 'id')}, ${d.idColumn('m.group_id', 'group_id')}, `
        + `m.member_type, ${d.idColumn('m.member_id', 'member_id')}, m.channel, `
        + `m.mobile_override, m.email_override `
        + `FROM iot_notify_group_member m JOIN iot_notify_group g ON g.id = m.group_id `
        + `WHERE m.group_id IN (${b.many(groupIds)}) `
        + `AND ${d.visibleTenantOf('g.tenant_id', tenantId, b)} `
        + `AND ${d.visibleTenantOf('m.tenant_id', tenantId, b)} `
        + `ORDER BY m.group_id, m.id`,
      ),
      b.bindings,
    ))
    const members: NotifyGroupMember[] = rows.map((row) => ({
      id: String(row.id),
      groupId: String(row.group_id),
      memberType: String(row.member_type) === 'ROLE' ? 'ROLE' : 'USER',
      memberId: String(row.member_id),
      channel: nullableNumber(row.channel),
      mobileOverride: nullableText(row.mobile_override),
      emailOverride: nullableText(row.email_override),
    }))
    const byGroup = new Map<string, NotifyGroupMember[]>()
    for (const member of members) {
      const memberGroupId = String(member.groupId)
      const group = byGroup.get(memberGroupId) ?? []
      group.push(member)
      byGroup.set(memberGroupId, group)
    }
    // JVM `groupIds.flatMap(::groupMembers)` 保留 matcher 数组顺序；SQL 的 IN 结果
    // 只保证组内 id 顺序，必须在 JS 侧按原 groupIds 重组。
    return groupIds.flatMap((groupId) => byGroup.get(String(groupId)) ?? [])
  }

  // ── 静默与抑制 ──────────────────────────────────────────────────────────

  async listSilences(tenantId: string | null): Promise<SilenceView[]> {
    const d = this.sql
    const b = d.bindings()
    const { rows } = namedResultOf<Row>(await this.db.client().rawSql(
      d.sql(
        `SELECT ${d.idColumn('s.id', 'id')}, ${d.jsonText('s.matcher')} AS matcher, s.starts_at, s.ends_at, s.reason, s.status `
        + `FROM iot_notify_silence s WHERE ${d.visibleTenantOf('s.tenant_id', tenantId, b)} `
        // 冻结 JVM `listSilences()` 按 starts_at DESC；同时间再用 id DESC 保证跨页稳定。
        + `ORDER BY s.starts_at DESC, s.id DESC`,
      ),
      b.bindings,
    ))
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
    // 冻结 JVM 在仓储写库处执行 `reason.take(1000)`，不能只依赖 HTTP 控制器的裁剪。
    const reason = input.reason.slice(0, 1000)
    const inserted = namedResultOf<{ readonly id: unknown }>(await this.db.client().rawSql(
      d.sql(
        `INSERT INTO iot_notify_silence(tenant_id,matcher,starts_at,ends_at,reason,status,created_at) `
        + `VALUES (${b.add(tenantId)},${d.jsonParam(b.add(stringifyJsonPreservingIntegers(input.matcher ?? {})))},`
        + `${b.add(input.startsAt)},${b.add(input.endsAt)},${b.add(reason)},`
        + `1,${d.nowExpr()}) RETURNING ${d.idColumn('id', 'id')}`,
      ),
      b.bindings,
    ))
    return String(inserted.rows[0]?.id ?? '')
  }

  async updateSilence(id: string, input: SilenceInput, tenantId: string | null): Promise<boolean> {
    const d = this.sql
    const b = d.bindings()
    const matcher = b.add(stringifyJsonPreservingIntegers(input.matcher ?? {}))
    const startsAt = b.add(input.startsAt)
    const endsAt = b.add(input.endsAt)
    const reason = b.add(input.reason.slice(0, 1000))
    const whereId = d.idEquals('id', id, b)
    // 冻结基线：只允许改 status=1 的静默；访问租户为空时只认租户为 NULL 的行，
    // 非空时要求 tenant_id 精确等于访问租户（全局静默不可由租户编辑）。
    // 租户谓词必须走同一份 bindings：占位符风格由连接决定，另拼 `?` 再追加值
    // 会在 PG 上与前面的 `$n` 撞号。
    const tenantGuard = ` AND ${d.exactTenantOf('tenant_id', tenantId, b)}`
    const updated = namedResultOf(await this.db.client().rawSql(
      d.sql(
        `UPDATE iot_notify_silence SET matcher=${d.jsonParam(matcher)}, `
        + `starts_at=${startsAt}, ends_at=${endsAt}, reason=${reason} `
        + `WHERE ${whereId} AND status = 1${tenantGuard}`,
      ),
      b.bindings,
    ))
    return updated.rowCount > 0
  }

  async revokeSilence(id: string, tenantId: string | null): Promise<boolean> {
    const d = this.sql
    const b = d.bindings()
    // 绑定顺序与 SQL 文本一致：先 id，再租户。
    const updated = namedResultOf(await this.db.client().rawSql(
      d.sql(`UPDATE iot_notify_silence SET status=0 WHERE ${d.idEquals('id', id, b)} `
        + `AND ${d.exactTenantOf('tenant_id', tenantId, b)}`),
      b.bindings,
    ))
    return updated.rowCount > 0
  }

  /** 抑制规则：source/target matcher + equal_labels 全部是 JSON 列。 */
  async listInhibits(tenantId: string | null): Promise<Array<{ source: Record<string, unknown>; target: Record<string, unknown>; equalLabels: unknown[] }>> {
    const d = this.sql
    const b = d.bindings()
    const { rows } = namedResultOf<Row>(await this.db.client().rawSql(
      d.sql(
        `SELECT ${d.jsonText('source_matcher')} AS source_matcher, `
        + `${d.jsonText('target_matcher')} AS target_matcher, `
        + `${d.jsonText('equal_labels')} AS equal_labels `
        + `FROM iot_notify_inhibit WHERE status = 1 AND ${d.visibleTenantOf('tenant_id', tenantId, b)}`,
      ),
      b.bindings,
    ))
    return rows.map((row) => ({
      source: this.sql.jsonValue(row.source_matcher),
      target: this.sql.jsonValue(row.target_matcher),
      equalLabels: this.sql.jsonList(row.equal_labels),
    }))
  }

  /**
   * 活动告警：抑制判定只认冻结 JVM 的 `alarm_status='ACTIVE'`。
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
      + `WHERE alarm_status = 'ACTIVE' AND deleted = 0 `
      + `AND ${d.exactTenantOf('tenant_id', tenantId, b)}`,
    )
    const { rows } = namedResultOf<Row>(await this.db.client().rawSql(sql, b.bindings))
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
    const inserted = namedResultOf<{ readonly id: unknown }>(await this.db.client().rawSql(
      d.sql(
        `INSERT INTO iot_notify_delivery(tenant_id,event_id,policy_id,channel,recipient,message,`
        + `repeat_interval_seconds,state,attempts,created_at) `
        + `VALUES (${b.add(plan.tenantId)},${b.add(plan.eventId)},${b.add(plan.policyId)},`
        + `${b.add(plan.channel)},${b.add(plan.recipient)},${b.add(plan.message)},`
        + `${b.add(plan.repeatIntervalSeconds)},'PENDING',0,${d.nowExpr()}) RETURNING ${d.idColumn('id', 'id')}`,
      ),
      b.bindings,
    ))
    return String(inserted.rows[0]?.id ?? '')
  }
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

/** 去掉空白并把空串归一成 null，覆盖值不需要保留前后空格。 */
function textOrNull(value: unknown): string | null {
  if (value === null || value === undefined) return null
  const text = String(value).trim()
  return text === '' ? null : text
}

/**
 * 新旧覆盖字段归一：新字段优先；只有两个新字段都没给时才兼容旧客户端的
 * `contactOverride`（带 @ 当邮箱，否则当手机号）。前端已改为分别提交两列，
 * 这条兼容路径只服务于 API 直调的旧协议。
 */
function overrideValuesOf(member: NotifyGroupMember): { mobile: string | null; email: string | null } {
  const legacy = textOrNull(member.contactOverride)
  let mobile = textOrNull(member.mobileOverride)
  let email = textOrNull(member.emailOverride)
  if (mobile === null && email === null && legacy !== null) {
    if (legacy.includes('@')) email = legacy
    else mobile = legacy
  }
  return { mobile, email }
}

function nullableNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}
