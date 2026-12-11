/**
 * 规则引擎写侧持久化：`RuleEngineStore` 的 TS 对应（S3 补全）。
 *
 * 与 `RuleRepository`（读侧 page/get）分工：本类管草稿写、校验结果落库、
 * 发布版本、episode 状态迁移与执行记录。表映射见 V20260930_120000：
 * - `iot_rule_definition`：draft_dsl / validation 均为 JSON 列，id 是雪花号；
 * - `iot_rule_version` 有 BEFORE UPDATE/DELETE 触发器 —— 版本不可变，只能 INSERT；
 * - `iot_rule_execution` 的 facts/evidence/action_results 都是 JSON 列。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { legacyIdGenerator } from '@zjarlin/system-api/backend'
import { GRM_DB, type Db, namedResultOf } from '@zjarlin/tgm-ext/backend'
import { platformError } from '@zjarlin/platform-http-contract/shared'
import { parseJsonPreservingNumbers, stringifyJsonPreservingIntegers } from '@zjarlin/platform-wire/backend'
import type {
  RuleCompileResult,
  RuleDraft,
  RuleExecution,
  RuleLifecycleState,
  RuleVersion,
} from '../../shared/index.ts'
import { ruleSql, type RuleBindings, type RuleSql } from '../rule-sql.ts'

import { markObservedEventDispatched } from './observed-event-dispatch-state.ts'

export type RuleStoreDb = Pick<Db, 'connection' | 'query' | 'transaction' | 'client'>
type Row = Record<string, unknown>

export interface RuleVersionRow extends RuleVersion {
  readonly dsl: unknown
  readonly queryPlan: unknown
}

/** 一次 episode 状态迁移的结果；只暴露规则执行链需要的稳定编号。 */
export interface RuleEpisodeRef {
  readonly id: string
}

@Single()
export class RuleStore {
  private readonly dialect: RuleSql

  constructor(@inject(GRM_DB) private readonly db: RuleStoreDb) {
    this.dialect = ruleSql(db)
  }

  async create(input: {
    ruleCode: string
    name: string
    description: string | null
    dsl: unknown
    validation: RuleCompileResult
    tenantId: string | null
    creator: string | null
  }): Promise<RuleDraft | null> {
    const id = nextId()
    const d = this.dialect
    const b = d.bindings()
    namedResultOf(await this.db.client().rawSql(
      d.sql(
        `INSERT INTO iot_rule_definition(id, rule_code, name, description, status, draft_version, `
        + `draft_dsl, validation, tenant_id, creator, updater, create_time, update_time) `
        + `VALUES (${b.add(id)},${b.add(input.ruleCode)},${b.add(input.name)},${b.add(input.description)},`
        + `'DRAFT',1,${jsonParam(d, b.add(stringifyJsonPreservingIntegers(input.dsl)))},`
        + `${jsonParam(d, b.add(stringifyJsonPreservingIntegers(input.validation)))},${b.add(input.tenantId)},`
        + `${b.add(input.creator)},${b.add(input.creator)},${d.nowExpr()},${d.nowExpr()})`,
      ),
      b.bindings,
    ))
    return await this.get(id, input.tenantId)
  }

  async update(input: {
    id: string
    ruleCode: string
    name: string
    description: string | null
    dsl: unknown
    validation: RuleCompileResult
    expectedVersion: number | null
    updater: string | null
    /** 访问租户；写侧只允许改本租户行，NULL 历史行不在此处被借用。 */
    tenantId: string | null
  }): Promise<RuleDraft | null> {
    const id = input.id
    // 读取可见集包含 NULL 全局行；写侧必须在进入乐观锁比较前先按精确归属
    // 过滤，否则全局行的版本号会被拿来和本租户请求比较，报错语义也不对。
    const current = await this.getOwned(id, input.tenantId)
    if (current === null) return null
    if (input.expectedVersion !== null && current.version !== input.expectedVersion) {
      throw new Error('规则草稿已更新，请重新校验')
    }
    const d = this.dialect
    const b = d.bindings()
    // 绑定顺序与 SQL 文本顺序一致：SET 全部先绑定，WHERE 的 id 最后。
    const codeSlot = b.add(input.ruleCode)
    const nameSlot = b.add(input.name)
    const descSlot = b.add(input.description)
    const dslSlot = jsonParam(d, b.add(stringifyJsonPreservingIntegers(input.dsl)))
    const validationSlot = jsonParam(d, b.add(stringifyJsonPreservingIntegers(input.validation)))
    const updaterSlot = b.add(input.updater)
    const idSlot = d.idEquals('id', id, b)
    const tenantSlot = d.exactTenantOf('iot_rule_definition', input.tenantId, b)
    const result = namedResultOf(await this.db.client().rawSql(
      d.sql(
        `UPDATE iot_rule_definition SET rule_code=${codeSlot}, name=${nameSlot}, `
        + `description=${descSlot}, status='DRAFT', draft_version=draft_version+1, `
        + `draft_dsl=${dslSlot}, validation=${validationSlot}, `
        + `updater=${updaterSlot}, update_time=${d.nowExpr()} `
        + `WHERE ${idSlot} AND ${tenantSlot}`,
      ),
      b.bindings,
    ))
    // 全局 NULL 行对非空租户可读但不可写：UPDATE 命中 0 行时必须报「不存在」，
    // 不能回读仍然可见的旧行，让调用方误以为保存成功。
    if (result.rowCount === 0) return null
    return await this.get(id, input.tenantId)
  }

  async saveValidation(
    id: string,
    validation: RuleCompileResult,
    tenantId: string | null,
  ): Promise<boolean> {
    const d = this.dialect
    const b = d.bindings()
    const validationSlot = jsonParam(d, b.add(stringifyJsonPreservingIntegers(validation)))
    const validSlot = b.add(validation.valid ? 1 : 0)
    const idSlot = d.idEquals('id', id, b)
    const tenantSlot = d.exactTenantOf('iot_rule_definition', tenantId, b)
    const where = `${idSlot} AND ${tenantSlot}`
    const result = namedResultOf(await this.db.client().rawSql(
      d.sql(`UPDATE iot_rule_definition SET validation=${validationSlot}, `
        + `status=CASE WHEN ${validSlot} = 1 THEN 'VALIDATED' ELSE 'DRAFT' END, `
        + `update_time=${d.nowExpr()} WHERE ${where}`),
      b.bindings,
    ))
    return result.rowCount > 0
  }

  async publish(input: {
    id: string
    version: number
    dsl: unknown
    compiled: unknown
    ruleCode: string
    name: string
    publishedBy: string | null
    tenantId: string | null
  }): Promise<RuleVersionRow | null> {
    // 空租户不得发布：全局 NULL 定义可被读取，但不能由无上下文任务生成新版本
    // 再挂到自身名下；已有全局版本只能通过迁移/历史数据保留。
    if (input.tenantId === null) return null
    const d = this.dialect
    const versionId = nextId()
    let claimed = false
    await this.db.connection().transaction(async (session) => {
      const b = d.bindings()
      const versionSlot = b.add(input.version)
      const idSlot = d.idEquals('id', input.id, b)
      const tenantSlot = d.exactTenantOf('iot_rule_definition', input.tenantId, b)
      const updated = namedResultOf(await session.sql.rawSql(
        d.sql(`UPDATE iot_rule_definition SET status='PUBLISHED', published_version=${versionSlot}, `
          + `update_time=${d.nowExpr()} WHERE ${idSlot} AND ${tenantSlot}`),
        b.bindings,
      ))
      // 定义不属于当前租户（或已被删除/不存在）时不能插入版本行：版本的外键
      // 只校验 id 存在，不校验租户，单靠后续读侧守卫拦不住这次跨租户发布。
      if (updated.rowCount === 0) return
      claimed = true
      const ib = d.bindings()
      namedResultOf(await session.sql.rawSql(
        d.sql(
          `INSERT INTO iot_rule_version(id, rule_id, version, rule_code, name, dsl, compiled, `
          + `published_by, published_at, tenant_id) VALUES (${ib.add(versionId)},`
          + `${ib.add(input.id)},${ib.add(input.version)},${ib.add(input.ruleCode)},${ib.add(input.name)},`
          + `${jsonParam(d, ib.add(stringifyJsonPreservingIntegers(input.dsl)))},${jsonParam(d, ib.add(stringifyJsonPreservingIntegers(input.compiled)))},`
          + `${ib.add(input.publishedBy)},${d.nowExpr()},${ib.add(input.tenantId)})`,
        ),
        ib.bindings,
      ))
    })
    if (!claimed) return null
    return await this.version(versionId, input.tenantId)
  }

  async updateStatus(
    id: string,
    status: RuleLifecycleState,
    tenantId: string | null,
  ): Promise<RuleDraft | null> {
    const d = this.dialect
    const b = d.bindings()
    const statusSlot = b.add(status)
    const idSlot = d.idEquals('id', id, b)
    const tenantSlot = d.exactTenantOf('iot_rule_definition', tenantId, b)
    const result = namedResultOf(await this.db.client().rawSql(
      d.sql(`UPDATE iot_rule_definition SET status=${statusSlot}, update_time=${d.nowExpr()} `
        + `WHERE ${idSlot} AND ${tenantSlot}`),
      b.bindings,
    ))
    if (result.rowCount === 0) return null
    return await this.get(id, tenantId)
  }

  async softDelete(id: string, tenantId: string | null): Promise<boolean> {
    const d = this.dialect
    const b = d.bindings()
    const idSlot = d.idEquals('id', id, b)
    const tenantSlot = d.exactTenantOf('iot_rule_definition', tenantId, b)
    const result = namedResultOf(await this.db.client().rawSql(
      d.sql(`UPDATE iot_rule_definition SET deleted=1, status='ARCHIVED', update_time=${d.nowExpr()} `
        + `WHERE ${idSlot} AND ${tenantSlot} AND deleted=0`),
      b.bindings,
    ))
    // 冻结 Kotlin `delete()` 在命中 0 行时 `check(updated == 1) { "规则不存在" }`，
    // 而不是把布尔 false 当成成功结果返回。端点若回 200 + false，前端会以为
    // 删除成功；记录不存在与记录属于别的租户都必须报同一条「规则不存在」。
    if (result.rowCount === 0) throw platformError('validation', '规则不存在')
    return true
  }

  /**
   * 当前租户与 NULL 全局行的已发布版本。
   *
   * 空租户只取 NULL 行，匹配旧 JVM 周期任务在无请求上下文时的行为；
   * 非空租户额外看到共享版本。版本行必须与所属定义同租户（NULL 对 NULL、
   * 非空对同一非空），历史上定义与版本错位的行一律隐藏，避免把别人的
   * 版本当成本租户发布物执行。
   */
  async activeVersions(tenantId: string | null = null): Promise<RuleVersionRow[]> {
    const d = this.dialect
    const b = d.bindings()
    const tenantSlot = pairedVersionTenant(d, 'v', 'd', tenantId, b)
    const { rows } = namedResultOf<Row>(await this.db.client().rawSql(
      `SELECT ${d.idColumn('v.id', 'id')}, ${d.idColumn('v.rule_id', 'rule_id')}, `
      + `v.version AS version, v.rule_code AS rule_code, v.name AS name, `
      + `${d.jsonText('v.dsl')} AS dsl, ${d.jsonText('v.compiled')} AS compiled, `
      + `${d.idColumn('v.published_by', 'published_by')}, `
      + `${d.idColumn('v.tenant_id', 'tenant_id')}, v.published_at AS published_at `
      + `FROM iot_rule_version v JOIN iot_rule_definition d `
      + `ON ${d.idColumn('d.id')} = ${d.idColumn('v.rule_id')} `
      + `WHERE d.status='PUBLISHED' AND d.deleted=0 AND d.published_version=v.version `
      + `AND ${tenantSlot} `
      + `ORDER BY v.published_at DESC`,
      b.bindings,
    ))
    return rows.map(versionOf)
  }

  /**
   * 周期任务要扫描的租户集合。
   *
   * 全局规则必须在每个设备租户下各执行一次，否则 `tenantId = NULL` 只能扫到
   * NULL 租户设备，租户设备永远不参与复判。集合由两部分并集组成：
   * 已发布租户版本的所属租户，以及仍有未删除设备的租户。
   *
   * 历史库可能仍有 `tenant_id IS NULL` 的设备，它们也要自己的 NULL 槽位；
   * NULL 与两个非空租户并存时，全局规则会分别在 NULL 与每个租户下执行。
   * 版本行与所属定义必须同租户，和 `activeVersions()` 保持同一一致性守卫。
   */
  async scheduledTenants(): Promise<Array<string | null>> {
    const d = this.dialect
    const b = d.bindings()
    // SQLite 不接受 `SELECT DISTINCT expr AS alias ... ORDER BY alias` 这种组合，
    // 排序放在派生表外，PG 与 SQLite 走同一条语句形状。
    const { rows } = namedResultOf<Row>(await this.db.client().rawSql(
      `SELECT tenant_id FROM (`
      + `SELECT DISTINCT ${d.isSqlite ? 'CAST(v.tenant_id AS TEXT)' : 'v.tenant_id'} AS tenant_id `
      + `FROM iot_rule_version v JOIN iot_rule_definition d `
      + `ON ${d.idColumn('d.id')} = ${d.idColumn('v.rule_id')} `
      + `WHERE d.status='PUBLISHED' AND d.deleted=0 AND d.published_version=v.version `
      + `AND v.tenant_id IS NOT NULL AND v.tenant_id = d.tenant_id `
      + `UNION `
      + `SELECT DISTINCT ${d.isSqlite ? 'CAST(x.tenant_id AS TEXT)' : 'x.tenant_id'} AS tenant_id `
      + `FROM iot_device x WHERE x.deleted = 0`
      + `) t ORDER BY tenant_id`,
      b.bindings,
    ))
    const tenants: string[] = []
    let includeNull = false
    for (const row of rows) {
      const value = row.tenant_id
      if (value === null || value === undefined) {
        includeNull = true
        continue
      }
      const text = String(value)
      // 租户号只来自数据库十进制列；异常形状跳过，不能让它变成非法租户谓词。
      if (/^\d+$/.test(text) && !tenants.includes(text)) tenants.push(text)
    }
    // 排序放在 JS 侧，PG 与 SQLite 对 NULL 的默认次序不同，执行顺序不应分叉。
    tenants.sort()
    return includeNull || tenants.length === 0 ? [null, ...tenants] : tenants
  }

  /**
   * 原子占用一条「已提交事件 × 规则版本」的消费权。
   *
   * 同一事件可能被多个实例、多个同步回调同时收到，也可能在上一个实例崩溃后
   * 由租约过期重新派发。这里用一条 `INSERT … ON CONFLICT DO UPDATE` 完成：
   * - 没有行 → 插入 CLAIMED；
   * - 已有 COMPLETED → 条件不成立，返回空；
   * - 已有未过期 CLAIMED → 条件不成立，返回空；
   * - 已有过期 CLAIMED → 换成本次 claimToken 与新租约，返回一行。
   *
   * 返回 `claimed` 才允许执行规则；`completed` 表示该版本已成功，永久跳过；
   * `busy` 表示另一个实例仍持有未过期租约，本次派发跳过。规则执行失败时调用
   * `releaseEventVersion()` 删除占位，后续重放可以重新占用；成功后才调用
   * `completeEventVersion()`。
   *
   * 事件编号与版本编号都来自数据库 BIGINT / SQLite INTEGER，按十进制文本绑定；
   * 非数字形状直接不记账，避免把异常编号塞进 BIGINT 比较导致整条派发失败。
   */
  async claimEventVersion(input: {
    observedEventId: string
    ruleVersionId: string
    claimToken: string
    leaseMillis: number
    tenantId: string | null
    deviceNodeId: string
  }): Promise<'claimed' | 'busy' | 'completed'> {
    if (!decimalId(input.observedEventId) || !decimalId(input.ruleVersionId)) return 'busy'
    if (input.claimToken === '' || !Number.isFinite(input.leaseMillis) || input.leaseMillis <= 0) {
      throw new Error('事件消费租约参数不合法')
    }
    const d = this.dialect
    const b = d.bindings()
    const eventSlot = b.add(input.observedEventId)
    const versionSlot = b.add(input.ruleVersionId)
    const tenantSlot = b.add(validTenantOrNull(input.tenantId))
    const deviceSlot = decimalId(input.deviceNodeId) ? b.add(input.deviceNodeId) : b.add(null)
    const tokenSlot = b.add(input.claimToken)
    const leaseSlot = b.add(Math.ceil(input.leaseMillis))
    const { rows } = namedResultOf<Row>(await this.db.client().rawSql(
      d.sql(
        `INSERT INTO iot_rule_event_consume(observed_event_id, rule_version_id, tenant_id, `
        + `device_node_id, state, claim_token, lease_until, consumed_at, updated_at) `
        + `VALUES (${eventSlot},${versionSlot},${tenantSlot},${deviceSlot},'CLAIMED',${tokenSlot},`
        + `${nowPlus(d, leaseSlot)},NULL,${d.nowExpr()}) `
        + `ON CONFLICT(observed_event_id, rule_version_id) DO UPDATE SET`
        + ` tenant_id=excluded.tenant_id, device_node_id=excluded.device_node_id, `
        + `state='CLAIMED', claim_token=excluded.claim_token, lease_until=excluded.lease_until, `
        + `updated_at=${d.nowExpr()} `
        + `WHERE iot_rule_event_consume.state='CLAIMED' `
        + `AND iot_rule_event_consume.lease_until < ${d.nowExpr()} `
        + `RETURNING state`,
      ),
      b.bindings,
    ))
    if (rows.length === 1) return 'claimed'
    // 没抢到要区分「已完成」与「别人正在跑」：完成是永久跳过，不能当成临时
    // busy 记日志；否则每次重放都会报一条假失败。
    // 查询用独立 bindings：PG 的 `$n` 能复用占位符，但参数数组仍按语句实际
    // 引用数量校验；直接把上面 6 个绑定传给只引用 `$1/$2` 的 SELECT 会报
    // bind message supplies 6 parameters, but prepared statement requires 2。
    const check = d.bindings()
    const checkEventSlot = check.add(input.observedEventId)
    const checkVersionSlot = check.add(input.ruleVersionId)
    const existing = namedResultOf<Row>(await this.db.client().rawSql(
      d.sql(
        `SELECT state FROM iot_rule_event_consume WHERE observed_event_id=${checkEventSlot} `
        + `AND rule_version_id=${checkVersionSlot}`,
      ),
      check.bindings,
    ))
    return existing.rows[0]?.state === 'COMPLETED' ? 'completed' : 'busy'
  }

  async markObservedEventDispatched(eventId: string): Promise<void> {
    await markObservedEventDispatched(this.db, eventId)
  }

  /** 成功执行后把占位改成 COMPLETED；token 不匹配时返回 false，避免抢别人的结论。 */
  async completeEventVersion(input: {
    observedEventId: string
    ruleVersionId: string
    claimToken: string
  }): Promise<boolean> {
    return await this.finishEventVersion(input, 'COMPLETED')
  }

  /** 失败或取消时删除本次占位，让下一次重放重新占用；token 不匹配时不误删。 */
  async releaseEventVersion(input: {
    observedEventId: string
    ruleVersionId: string
    claimToken: string
  }): Promise<boolean> {
    return await this.finishEventVersion(input, 'RELEASE')
  }

  private async finishEventVersion(input: {
    observedEventId: string
    ruleVersionId: string
    claimToken: string
  }, mode: 'COMPLETED' | 'RELEASE'): Promise<boolean> {
    if (!decimalId(input.observedEventId) || !decimalId(input.ruleVersionId)) return false
    if (input.claimToken === '') return false
    const d = this.dialect
    const b = d.bindings()
    const eventSlot = b.add(input.observedEventId)
    const versionSlot = b.add(input.ruleVersionId)
    const tokenSlot = b.add(input.claimToken)
    const result = mode === 'COMPLETED'
      ? namedResultOf(await this.db.client().rawSql(
        d.sql(
          `UPDATE iot_rule_event_consume SET state='COMPLETED', claim_token=NULL, `
          + `lease_until=NULL, consumed_at=${d.nowExpr()}, updated_at=${d.nowExpr()} `
          + `WHERE observed_event_id=${eventSlot} AND rule_version_id=${versionSlot} `
          + `AND state='CLAIMED' AND claim_token=${tokenSlot}`,
        ),
        b.bindings,
      ))
      : namedResultOf(await this.db.client().rawSql(
        d.sql(
          `DELETE FROM iot_rule_event_consume WHERE observed_event_id=${eventSlot} `
          + `AND rule_version_id=${versionSlot} AND state='CLAIMED' AND claim_token=${tokenSlot}`,
        ),
        b.bindings,
      ))
    return result.rowCount > 0
  }

  async version(id: string, tenantId: string | null = null): Promise<RuleVersionRow | null> {
    const d = this.dialect
    const b = d.bindings()
    const idSlot = d.idEquals('v.id', id, b)
    const tenantSlot = pairedVersionTenant(d, 'v', 'd', tenantId, b)
    const { rows } = namedResultOf<Row>(await this.db.client().rawSql(
      `SELECT ${d.idColumn('v.id', 'id')}, ${d.idColumn('v.rule_id', 'rule_id')}, `
      + `v.version, v.rule_code, v.name, `
      + `${d.jsonText('v.dsl')} AS dsl, ${d.jsonText('v.compiled')} AS compiled, `
      + `${d.idColumn('v.published_by', 'published_by')}, `
      + `${d.idColumn('v.tenant_id', 'tenant_id')}, v.published_at `
      + `FROM iot_rule_version v JOIN iot_rule_definition d `
      + `ON ${d.idColumn('d.id')} = ${d.idColumn('v.rule_id')} `
      + `WHERE ${idSlot} AND ${tenantSlot}`,
      b.bindings,
    ))
    const row = rows[0]
    return row === undefined ? null : versionOf(row)
  }

  async versions(ruleId: string, tenantId: string | null = null): Promise<RuleVersion[]> {
    const d = this.dialect
    const b = d.bindings()
    const ruleSlot = d.idEquals('v.rule_id', ruleId, b)
    const tenantSlot = pairedVersionTenant(d, 'v', 'd', tenantId, b)
    const { rows } = namedResultOf<Row>(await this.db.client().rawSql(
      `SELECT ${d.idColumn('v.id', 'id')}, ${d.idColumn('v.rule_id', 'rule_id')}, v.version, `
      + `v.rule_code, v.name, ${d.idColumn('v.published_by', 'published_by')}, `
      + `${d.idColumn('v.tenant_id', 'tenant_id')}, v.published_at `
      + `FROM iot_rule_version v JOIN iot_rule_definition d `
      + `ON ${d.idColumn('d.id')} = ${d.idColumn('v.rule_id')} `
      + `WHERE ${ruleSlot} AND ${tenantSlot} ORDER BY v.version DESC`,
      b.bindings,
    ))
    return rows.map((row) => ({
      id: String(row.id),
      ruleId: String(row.rule_id),
      version: Number(row.version ?? 0),
      ruleCode: String(row.rule_code ?? ''),
      name: String(row.name ?? ''),
      publishedAt: timeText(row.published_at),
    }))
  }

  /**
   * 按（规则版本，根对象）维护 episode。
   *
   * 冻结 Kotlin 的 `RuleEngineStore.updateEpisode()` 对首次命中插入 ACTIVE，
   * 条件回落时改成 RECOVERED。TS 侧的表同时有 `(rule_version_id, scope_object_id)`
   * 唯一约束和「每对象一条 ACTIVE」的部分唯一索引，因此再次命中不能照搬 Kotlin
   * 的「另插一行」：那会撞唯一约束。这里复用同一行，把已恢复的 episode 重新打开，
   * 既保留执行记录与告警对同一 episode 的引用，也不会留下第二条同对象 episode。
   *
   * 首次命中与状态更新都用单条 SQL 完成。PostgreSQL 的并发 `run()` 可能同时看到
   * 无 episode；`ON CONFLICT` 让后到者改成更新，不会把一条规则执行变成唯一键异常。
   */
  async updateEpisode(input: {
    ruleVersionId: string
    scopeObjectId: string
    scopeObjectName: string
    matched: boolean
    matchRatio: number | null
    matchedCount: number | null
    totalCount: number | null
    tenantId: string | null
    /** 本次求值时刻；episode、告警与执行记录共用同一个时间点。 */
    evaluatedAt: string
  }): Promise<RuleEpisodeRef | null> {
    if (!decimalId(input.ruleVersionId) || input.scopeObjectId.trim() === '') return null
    const d = this.dialect
    // 调用方传的是执行记录使用的求值时刻；两种方言都绑定同一份值，
    // 不靠数据库时钟各自取时。SQLite 的时间列存毫秒整数，PG 存 ISO 文本。
    const evaluatedTimeValue = timeBindingOf(d, input.evaluatedAt)
    const b = d.bindings()
    if (input.matched) {
      const id = nextId()
      // 绑定顺序必须与 SQL 文本顺序一致：SQLite 的 `?` 按出现顺序取值，
      // 不能因为生成编号在函数内较晚构造，就把 id 放到其它参数之后绑定。
      const idSlot = b.add(id)
      const versionSlot = b.add(input.ruleVersionId)
      const scopeSlot = b.add(input.scopeObjectId)
      const nameSlot = b.add(input.scopeObjectName)
      // SQLite 的每个 `?` 都算独立参数，即使需要写入相同的时刻也必须分别绑定；
      // PostgreSQL 的编号占位符可以重复，但为保持两种方言的 SQL 形状一致，
      // 这里同样按出现顺序绑定。
      const startedSlot = b.add(evaluatedTimeValue)
      const lastEvaluatedSlot = b.add(evaluatedTimeValue)
      const ratioSlot = b.add(input.matchRatio)
      const matchedSlot = b.add(input.matchedCount)
      const totalSlot = b.add(input.totalCount)
      const tenantSlot = b.add(validTenantOrNull(input.tenantId))
      const { rows } = namedResultOf<Row>(await this.db.client().rawSql(
        d.sql(
          `INSERT INTO iot_rule_episode(id, rule_version_id, scope_object_id, scope_object_name, `
          + `state, started_at, last_evaluated_at, ended_at, end_reason, match_ratio, `
          + `matched_count, total_count, tenant_id) `
          + `VALUES (${idSlot},${versionSlot},${scopeSlot},${nameSlot},'ACTIVE',`
          + `${startedSlot},${lastEvaluatedSlot},NULL,NULL,${ratioSlot},${matchedSlot},${totalSlot},`
          + `${tenantSlot}) `
          + `ON CONFLICT(rule_version_id, scope_object_id) DO UPDATE SET `
          + `scope_object_name=excluded.scope_object_name, state='ACTIVE', `
          + `started_at=CASE WHEN iot_rule_episode.state='ACTIVE' `
          + `THEN iot_rule_episode.started_at ELSE excluded.started_at END, `
          + `last_evaluated_at=excluded.last_evaluated_at, ended_at=NULL, end_reason=NULL, `
          + `match_ratio=excluded.match_ratio, matched_count=excluded.matched_count, `
          + `total_count=excluded.total_count, tenant_id=excluded.tenant_id `
          + `RETURNING ${d.idColumn('id', 'id')}`,
        ),
        b.bindings,
      ))
      const row = rows[0]
      return row === undefined ? null : { id: String(row.id) }
    }

    // 未命中只在已有 episode 上收敛状态；没有历史 episode 时返回 null，
    // 与 Kotlin 的 `else -> null` 一致。
    const nameSlot = b.add(input.scopeObjectName)
    const lastEvaluatedSlot = b.add(evaluatedTimeValue)
    const endedSlot = b.add(evaluatedTimeValue)
    const ratioSlot = b.add(input.matchRatio)
    const matchedSlot = b.add(input.matchedCount)
    const totalSlot = b.add(input.totalCount)
    const versionSlot = b.add(input.ruleVersionId)
    const scopeSlot = b.add(input.scopeObjectId)
    const { rows } = namedResultOf<Row>(await this.db.client().rawSql(
      d.sql(
        `UPDATE iot_rule_episode SET scope_object_name=${nameSlot}, `
        + `state=CASE WHEN state='ACTIVE' THEN 'RECOVERED' ELSE state END, `
        + `last_evaluated_at=${lastEvaluatedSlot}, `
        + `ended_at=CASE WHEN state='ACTIVE' THEN ${endedSlot} ELSE ended_at END, `
        + `end_reason=CASE WHEN state='ACTIVE' THEN 'RECOVERED' ELSE end_reason END, `
        + `match_ratio=${ratioSlot}, matched_count=${matchedSlot}, total_count=${totalSlot} `
        + `WHERE rule_version_id=${versionSlot} AND scope_object_id=${scopeSlot} `
        + `RETURNING ${d.idColumn('id', 'id')}`,
      ),
      b.bindings,
    ))
    const row = rows[0]
    return row === undefined ? null : { id: String(row.id) }
  }

  async saveExecution(input: {
    ruleVersionId: string
    episodeId: string | null
    triggerMode: string
    matched: boolean
    evaluatedAt: string
    durationMillis: number
    rootObjectId: string
    rootObjectName: string
    facts: unknown
    evidence: unknown
    actionResults: unknown
    tenantId: string | null
  }): Promise<RuleExecution> {
    const d = this.dialect
    const b = d.bindings()
    const id = nextId()
    // 执行记录与 episode 共用同一份方言时间形状：SQLite 写毫秒整数，
    // PostgreSQL 写 ISO 文本。不能一份写整数、另一份写文本，否则同一
    // 求值时刻在两个列里的存储类型和排序语义会分叉。
    const evaluatedAtValue = timeBindingOf(d, input.evaluatedAt)
    namedResultOf(await this.db.client().rawSql(
      d.sql(
        `INSERT INTO iot_rule_execution(id, rule_version_id, episode_id, trigger_mode, matched, `
        + `evaluated_at, duration_millis, root_object_id, root_object_name, facts, evidence, `
        + `action_results, tenant_id) VALUES (${b.add(id)},${b.add(input.ruleVersionId)},`
        + `${b.add(input.episodeId)},${b.add(input.triggerMode)},${b.add(input.matched ? 1 : 0)},`
        + `${b.add(evaluatedAtValue)},${b.add(input.durationMillis)},${b.add(input.rootObjectId)},`
        + `${b.add(input.rootObjectName)},${jsonParam(d, b.add(stringifyJsonPreservingIntegers(input.facts)))},`
        + `${jsonParam(d, b.add(stringifyJsonPreservingIntegers(input.evidence)))},`
        + `${jsonParam(d, b.add(stringifyJsonPreservingIntegers(input.actionResults)))},${b.add(input.tenantId)})`,
      ),
      b.bindings,
    ))
    return {
      id,
      ruleVersionId: input.ruleVersionId,
      ...(input.episodeId === null ? {} : { episodeId: input.episodeId }),
      triggerMode: input.triggerMode,
      matched: input.matched,
      evaluatedAt: input.evaluatedAt,
      durationMillis: input.durationMillis,
      rootObjectName: input.rootObjectName,
      facts: asObject(input.facts),
      evidence: asArray(input.evidence) as RuleExecution['evidence'],
      actionResults: asArray(input.actionResults) as RuleExecution['actionResults'],
    }
  }

  async executions(ruleId: string, limit: number, tenantId: string | null = null): Promise<RuleExecution[]> {
    // 冻结 Kotlin `executionsByRule()`：`require(limit in 1..500)`，越界报
    // 「查询条数须为 1 至 500」。此前这里静默钳制到 1..1000，调用方无法察觉
    // 传入的 1000 被截成 1000、传入的 0 被悄悄改成 1 条。
    if (!Number.isInteger(limit) || limit < 1 || limit > 500) {
      throw platformError('validation', '查询条数须为 1 至 500')
    }
    const d = this.dialect
    const b = d.bindings()
    const ruleSlot = d.idEquals('v.rule_id', ruleId, b)
    // 执行记录自身、所属版本、所属定义都按访问租户取可见集合；再把版本与定义
    // 对齐成同租户，避免历史错位行通过执行记录旁路泄漏执行结果。
    const executionTenant = tenantWhere(d, 'e.tenant_id', tenantId, b)
    const versionTenant = tenantWhere(d, 'v.tenant_id', tenantId, b)
    const definitionTenant = pairedVersionTenant(d, 'v', 'd', tenantId, b)
    const { rows } = namedResultOf<Row>(await this.db.client().rawSql(
      `SELECT ${d.idColumn('e.id')} AS id, ${d.idColumn('e.rule_version_id', 'rule_version_id')}, `
      + `${d.idColumn('e.episode_id', 'episode_id')}, e.trigger_mode, e.matched, e.evaluated_at, `
      + `e.duration_millis, e.root_object_id, e.root_object_name, ${d.jsonText('e.facts')} AS facts, `
      + `${d.jsonText('e.evidence')} AS evidence, ${d.jsonText('e.action_results')} AS action_results `
      + `FROM iot_rule_execution e JOIN iot_rule_version v `
      + `ON ${d.idColumn('e.rule_version_id')} = ${d.idColumn('v.id')} `
      + `JOIN iot_rule_definition d ON ${d.idColumn('d.id')} = ${d.idColumn('v.rule_id')} `
      + `WHERE ${ruleSlot} AND ${executionTenant} AND ${versionTenant} AND ${definitionTenant} `
      + `ORDER BY e.evaluated_at DESC LIMIT ${b.add(limit)}`,
      b.bindings,
    ))
    return rows.map((row) => ({
      id: String(row.id),
      ruleVersionId: String(row.rule_version_id),
      ...(row.episode_id === null || row.episode_id === undefined ? {} : { episodeId: String(row.episode_id) }),
      triggerMode: String(row.trigger_mode ?? ''),
      matched: Number(row.matched ?? 0) === 1,
      evaluatedAt: timeText(row.evaluated_at),
      durationMillis: Number(row.duration_millis ?? 0),
      rootObjectName: String(row.root_object_name ?? ''),
      facts: asObject(parseJson(row.facts)),
      evidence: asArray(parseJson(row.evidence)) as RuleExecution['evidence'],
      actionResults: asArray(parseJson(row.action_results)) as RuleExecution['actionResults'],
    }))
  }

  /** 读侧回读：本租户 + NULL 全局行，供 get 与写后回显使用。 */
  private async get(id: string, tenantId: string | null = null): Promise<RuleDraft | null> {
    const d = this.dialect
    const b = d.bindings()
    // 绑定顺序必须与 SQL 文本一致：WHERE 先 id，再租户。
    const idSlot = d.idEquals('id', id, b)
    const tenantSlot = d.allowsNullTenantOf(tenantId, 'iot_rule_definition', b)
    return await this.getWithPredicate(idSlot, tenantSlot, b)
  }

  /** 写侧回读：与 UPDATE 使用同一条精确归属，不回退到 NULL 全局行。 */
  private async getOwned(id: string, tenantId: string | null): Promise<RuleDraft | null> {
    const d = this.dialect
    const b = d.bindings()
    const idSlot = d.idEquals('id', id, b)
    const tenantSlot = d.exactTenantOf('iot_rule_definition', tenantId, b)
    return await this.getWithPredicate(idSlot, tenantSlot, b)
  }

  /**
   * 同一份 SELECT 只换租户谓词，避免读侧与写侧的回读列集合分叉。
   * 谓词必须由调用方用同一个 bindings 生成，保证 PG 的 $n 与参数顺序一致。
   */
  private async getWithPredicate(idSlot: string, tenantSlot: string, b: RuleBindings): Promise<RuleDraft | null> {
    const d = this.dialect
    const { rows } = namedResultOf<Row>(await this.db.client().rawSql(
      `SELECT ${d.idColumn('id', 'id')}, rule_code, name, description, status, draft_version, `
      + `${d.jsonText('draft_dsl')} AS draft_dsl, ${d.jsonText('validation')} AS validation, `
      + `published_version, ${d.idColumn('tenant_id', 'tenant_id')}, create_time, update_time FROM iot_rule_definition `
      + `WHERE deleted=0 AND ${idSlot} AND ${tenantSlot}`,
      b.bindings,
    ))
    const row = rows[0]
    if (row === undefined) return null
    const description = row.description === null || row.description === undefined ? null : String(row.description)
    const validation = parseJson(row.validation) as RuleCompileResult | null
    const publishedVersion = row.published_version === null || row.published_version === undefined ? null : Number(row.published_version)
    return {
      id: String(row.id),
      ruleCode: String(row.rule_code ?? ''),
      name: String(row.name ?? ''),
      ...(description === null ? {} : { description }),
      status: String(row.status ?? 'DRAFT') as RuleLifecycleState,
      version: Number(row.draft_version ?? 1),
      tenantId: row.tenant_id === null || row.tenant_id === undefined ? null : String(row.tenant_id),
      dsl: parseJson(row.draft_dsl) as RuleDraft['dsl'],
      ...(validation === null ? {} : { validation }),
      ...(publishedVersion === null ? {} : { publishedVersion }),
      createTime: timeText(row.create_time),
      updateTime: timeText(row.update_time),
    }
  }
}

/**
 * 十进制雪花式 id：PG BIGINT / SQLite INTEGER 都能存，`idEquals` 也接受。
 *
 * 这里复用全仓唯一的 `legacyIdGenerator`：旧写法用「毫秒 × 100000 + 随机数」，
 * 同一毫秒内的多次保存有可测的撞主键概率（20 万次调用实测约 3500 次重复）；
 * 而规则 episode / 执行记录在并发事件下恰好会同时保存。生成器本身带进程内
 * 序列，返回的仍是十进制字符串，19 位也不会经过 `Number`。
 */
function nextId(): string {
  return legacyIdGenerator.next()
}

/** 数据库编号只接受无符号十进制文本；不经过 Number，19 位值保持原文。 */
function decimalId(value: string): boolean {
  return /^\d+$/.test(value)
}

/** 租户号只写十进制或 NULL；异常形状落到 NULL，不把它绑成可比较值。 */
function validTenantOrNull(value: string | null): string | null {
  return value !== null && decimalId(value) ? value : null
}

/** 租约到期时间：PG 用 now() + interval；SQLite 用毫秒整数。 */
function nowPlus(d: RuleSql, leaseSlot: string): string {
  return d.isSqlite
    ? `((unixepoch('subsec') * 1000) + ${leaseSlot})`
    : `(now() + (${leaseSlot} * interval '1 millisecond'))`
}

function jsonParam(d: RuleSql, placeholder: string): string {
  return d.isSqlite ? placeholder : `${placeholder}::jsonb`
}

/**
 * 求值时刻的方言绑定值。
 *
 * 同一次求值会写 episode 与执行记录两处时间列；两处必须走这一个函数，
 * 否则 SQLite 上会出现「episode 是毫秒整数、execution 是 ISO 文本」的分叉。
 * 非法或空文本按当前时刻兜底，调用方仍拿到同一份值。
 */
function timeBindingOf(d: RuleSql, text: string): string | number {
  const normalized = text.trim() === '' ? new Date().toISOString() : text
  const millis = Date.parse(normalized)
  return d.timeValue(Number.isFinite(millis) ? millis : Date.now())
}

/**
 * 版本与所属定义的联合租户谓词。
 *
 * 非空租户只接受「定义与版本都等于该租户」或「两者都为 NULL」；
 * 空租户只接受两者都为 NULL。历史错位（租户版本挂在全局定义上，
 * 或全局版本挂在租户定义上）一律不成立，避免读取侧把不同归属的
 * 两行拼成一条可见版本。
 */
function pairedVersionTenant(
  d: RuleSql,
  versionAlias: string,
  definitionAlias: string,
  tenantId: string | null,
  b: RuleBindings,
): string {
  const versionColumn = `${versionAlias}.tenant_id`
  const definitionColumn = `${definitionAlias}.tenant_id`
  if (tenantId === null) {
    return `${versionColumn} IS NULL AND ${definitionColumn} IS NULL`
  }
  if (!/^\d+$/.test(tenantId)) return '1 = 0'
  const versionPlaceholder = b.add(tenantId)
  // SQLite 的 `?` 每个占位符只能消费一个参数，不能复用同一个占位符；
  // PG 的 `$n` 可以复用，因此只在 SQLite 下追加第二个绑定。
  const definitionPlaceholder = d.isSqlite ? b.add(tenantId) : versionPlaceholder
  const equality = d.isSqlite
    ? `CAST(${versionColumn} AS TEXT) = ${versionPlaceholder} AND CAST(${definitionColumn} AS TEXT) = ${definitionPlaceholder}`
    : `${versionColumn} = ${versionPlaceholder}::bigint AND ${definitionColumn} = ${versionPlaceholder}::bigint`
  return `((${versionColumn} IS NULL AND ${definitionColumn} IS NULL) OR (${equality}))`
}

/**
 * 版本类读侧谓词：非空租户看「本租户 + NULL 全局」，空租户只看 NULL 行。
 *
 * 非法租户号返回恒假，避免绑定成错误形状；字符串比较不经过 Number。
 */
function tenantWhere(d: RuleSql, column: string, tenantId: string | null, b: RuleBindings): string {
  if (tenantId === null) return `${column} IS NULL`
  if (!/^\d+$/.test(tenantId)) return '1 = 0'
  const placeholder = b.add(tenantId)
  return d.isSqlite
    ? `(${column} IS NULL OR CAST(${column} AS TEXT) = ${placeholder})`
    : `(${column} IS NULL OR ${column} = ${placeholder}::bigint)`
}

function versionOf(row: Row): RuleVersionRow {
  return {
    id: String(row.id),
    ruleId: String(row.rule_id),
    version: Number(row.version ?? 0),
    ruleCode: String(row.rule_code ?? ''),
    name: String(row.name ?? ''),
    publishedAt: timeText(row.published_at),
    tenantId: row.tenant_id === null || row.tenant_id === undefined ? null : String(row.tenant_id),
    dsl: parseJson(row.dsl),
    queryPlan: parseJson(row.compiled),
  }
}

function parseJson(value: unknown): unknown {
  if (value === null || value === undefined) return null
  if (typeof value === 'object') return value
  try {
    // 规则版本与执行记录同样可能含 19 位整数，读侧统一保留 JSON 原文。
    return parseJsonPreservingNumbers(String(value))
  } catch {
    return null
  }
}

function asObject(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {}
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function timeText(value: unknown): string {
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'number') return new Date(value).toISOString()
  return value === null || value === undefined ? '' : String(value)
}

