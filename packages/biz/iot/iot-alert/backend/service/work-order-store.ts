/**
 * 轻量待办工单持久化：`iot_rule_work_order` 表的读写。
 *
 * 与规则告警同一套方言口径（`rule-sql.ts`）：占位符 / 雪花号 cast / 租户谓词 /
 * 时间形状都收在 `RuleSql` 里，不跨包 import 告警侧的 `AlertSql`。
 *
 * 状态机：OPEN（待办池）→ CLAIMED（已认领处理中）→ CLOSED（已关闭）。
 * 本期不做转派、重开、指派人选择；认领是乐观抢占，只有 OPEN 能被认领。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, namedResultOf, type Db } from '@zjarlin/tgm-ext/backend'
import { businessError } from '@zjarlin/system-api/backend'
import type { WorkOrder, WorkOrderPageQuery, WorkOrderPriority, WorkOrderState } from '../../shared/index.ts'
import { ruleSql, type RuleBindings, type RuleSql } from '../rule-sql.ts'

type WorkOrderDb = Pick<Db, 'connection' | 'query' | 'transaction'>
type Row = Record<string, unknown>

/** 业务码：与告警族同号段，工单独立编号。 */
const WORK_ORDER_NOT_EXISTS = 1_052_015_000
const WORK_ORDER_ALREADY_CLAIMED = 1_052_015_001
const WORK_ORDER_ALREADY_CLOSED = 1_052_015_002
const WORK_ORDER_INVALID_STATE = 1_052_015_003

/** 处理结论长度上限，与告警处理描述同口径。 */
const MAX_HANDLE_NOTE_LENGTH = 1000

/** 合法优先级白名单；非法值兜底 NORMAL。 */
const PRIORITIES: readonly WorkOrderPriority[] = ['LOW', 'NORMAL', 'HIGH', 'URGENT']

/** 分页上限，参照告警报表 `MAX_PAGE_SIZE`。 */
const MAX_PAGE_SIZE = 200

export interface WorkOrderCreateInput {
  readonly tenantId: string | null
  readonly ruleCode: string
  readonly ruleName: string
  readonly episodeId: string | null
  readonly actionId: string
  readonly deviceId: string | null
  readonly rootObjectName: string | null
  readonly title: string
  readonly description: string | null
  readonly priority: string | null
}

/** 创建结果：新建返回工单 id；幂等命中返回已有活动工单 id 与标记。 */
export interface WorkOrderCreateResult {
  readonly id: string
  readonly idempotent: boolean
}

@Single()
export class WorkOrderStore {
  private readonly dialect: RuleSql

  constructor(@inject(GRM_DB) private readonly db: WorkOrderDb) {
    this.dialect = ruleSql(db)
  }

  /**
   * 规则动作落库。幂等键 = 规则 + 设备 + 动作；同一活动态（OPEN/CLAIMED）工单已存在时
   * 不再开新单（与告警去重同口径）。CLOSED 后再次触发允许开新单。
   *
   * PG 取事务级 advisory lock 串行化「检查 → 插入」；SQLite 单连接跳过。
   */
  async createPending(input: WorkOrderCreateInput): Promise<WorkOrderCreateResult> {
    const d = this.dialect
    const priority = normalizePriority(input.priority)
    const title = input.title.trim()
    if (title.length === 0) {
      return { id: '', idempotent: false }
    }
    const tenantId = input.tenantId

    const committed = await this.db.connection().transaction(async (session) => {
      if (d.name === 'postgres') {
        const lb = d.bindings()
        const lockKey = JSON.stringify(['iot.work-order', tenantId, input.ruleCode, input.deviceId, input.actionId])
        await session.sql.rawSql(
          `SELECT pg_advisory_xact_lock(hashtextextended(${lb.add(lockKey)},0))`,
          lb.bindings,
        )
      }

      // 活动态幂等检查：OPEN / CLAIMED 视为仍未处置。
      const eb = d.bindings()
      const existing = namedResultOf<Row>(await session.sql.rawSql(
        d.sql(
          `SELECT ${d.idColumn('id', 'id')} FROM iot_rule_work_order `
          + `WHERE rule_code = ${eb.add(input.ruleCode)} `
          + `AND action_id = ${eb.add(input.actionId)} `
          + `AND ${deviceEquals(input.deviceId, eb, d)} `
          + `AND state IN ('OPEN','CLAIMED') `
          + `AND ${d.exactTenantOf('iot_rule_work_order', tenantId, eb)} `
          + `ORDER BY id DESC LIMIT 1`,
        ),
        eb.bindings,
      ))
      const activeId = existing.rows[0]?.id
      if (activeId !== undefined && activeId !== null) {
        return { id: String(activeId), idempotent: true }
      }

      const ib = d.bindings()
      const inserted = namedResultOf<{ readonly id: unknown }>(await session.sql.rawSql(
        d.sql(
          `INSERT INTO iot_rule_work_order(tenant_id, rule_code, rule_name, episode_id, action_id, `
          + `device_id, root_object_name, title, description, priority, state, created_at, updated_at) `
          + `VALUES (${ib.add(tenantId)},${ib.add(input.ruleCode)},${ib.add(input.ruleName)},`
          + `${ib.add(input.episodeId)},${ib.add(input.actionId)},${ib.add(input.deviceId)},`
          + `${ib.add(input.rootObjectName)},${ib.add(title)},${ib.add(input.description)},`
          + `${ib.add(priority)},'OPEN',${d.nowExpr()},${d.nowExpr()}) `
          + `RETURNING ${d.idColumn('id', 'id')}`,
        ),
        ib.bindings,
      ))
      const newId = inserted.rows[0]?.id
      if (newId === undefined || newId === null) {
        throw businessError(WORK_ORDER_NOT_EXISTS, '工单创建未返回主键')
      }
      return { id: String(newId), idempotent: false }
    })
    return committed
  }

  /** 分页查询：状态 / 优先级 / 关键字（标题、对象名、规则名）+ 租户隔离。 */
  async page(query: WorkOrderPageQuery, tenantId: string | null): Promise<{ list: WorkOrder[]; total: string }> {
    const d = this.dialect
    const pageNo = Number.isInteger(query.pageNo) && query.pageNo >= 1 ? query.pageNo : 1
    const pageSize = Number.isInteger(query.pageSize) && query.pageSize >= 1 && query.pageSize <= MAX_PAGE_SIZE
      ? query.pageSize
      : 10
    const keyword = query.keyword?.trim() ?? ''

    const countBinding = d.bindings()
    const countWhere = this.filterSql(query, keyword, tenantId, countBinding)
    const countResult = await this.db.query<Row>(
      d.sql(`SELECT COUNT(*) AS total FROM iot_rule_work_order WHERE ${countWhere}`),
      countBinding.bindings,
    )
    const total = countResult.rows[0]?.total === undefined ? '0' : String(countResult.rows[0].total)

    const pageBinding = d.bindings()
    const pageWhere = this.filterSql(query, keyword, tenantId, pageBinding)
    const offset = (pageNo - 1) * pageSize
    const pageResult = await this.db.query<Row>(
      d.sql(
        `SELECT ${d.idColumn('id', 'id')}, ${d.idColumn('tenant_id', 'tenant_id')}, rule_code, rule_name, `
        + `episode_id, action_id, ${d.idColumn('device_id', 'device_id')}, root_object_name, title, `
        + `description, priority, state, ${d.idColumn('claimant_id', 'claimant_id')}, claimant_name, `
        + `${d.timestampText('claimed_at')}, handle_note, ${d.idColumn('handler_id', 'handler_id')}, `
        + `${d.timestampText('handled_at')}, ${d.timestampText('created_at')}, ${d.timestampText('updated_at')} `
        + `FROM iot_rule_work_order WHERE ${pageWhere} `
        + `ORDER BY state ASC, updated_at DESC, id DESC `
        + `LIMIT ${pageBinding.add(pageSize)} OFFSET ${pageBinding.add(offset)}`,
      ),
      pageBinding.bindings,
    )
    return { list: pageResult.rows.map((row) => rowOf(row, d)), total }
  }

  /** 详情；跨租户或不存在按不存在处理。 */
  async get(id: string, tenantId: string | null): Promise<WorkOrder | null> {
    const d = this.dialect
    const b = d.bindings()
    const result = await this.db.query<Row>(
      d.sql(
        `SELECT ${d.idColumn('id', 'id')}, ${d.idColumn('tenant_id', 'tenant_id')}, rule_code, rule_name, `
        + `episode_id, action_id, ${d.idColumn('device_id', 'device_id')}, root_object_name, title, `
        + `description, priority, state, ${d.idColumn('claimant_id', 'claimant_id')}, claimant_name, `
        + `${d.timestampText('claimed_at')}, handle_note, ${d.idColumn('handler_id', 'handler_id')}, `
        + `${d.timestampText('handled_at')}, ${d.timestampText('created_at')}, ${d.timestampText('updated_at')} `
        + `FROM iot_rule_work_order WHERE ${d.idEquals('id', id, b)} AND ${d.exactTenantOf('iot_rule_work_order', tenantId, b)}`,
      ),
      b.bindings,
    )
    const row = result.rows[0]
    return row === undefined ? null : rowOf(row, d)
  }

  /** 认领：仅 OPEN 可被认领；条件更新避免两人同时认领成功。 */
  async claim(id: string, actorId: string, tenantId: string | null): Promise<boolean> {
    const d = this.dialect
    const existing = await this.requireRow(id, tenantId)
    if (existing.state === 'CLAIMED') throw businessError(WORK_ORDER_ALREADY_CLAIMED, '工单已被认领')
    if (existing.state === 'CLOSED') throw businessError(WORK_ORDER_ALREADY_CLOSED, '工单已关闭')

    const b = d.bindings()
    const result = await this.db.query(
      d.sql(
        `UPDATE iot_rule_work_order SET state='CLAIMED', claimant_id=${b.add(actorId)}, `
        + `claimed_at=${d.nowExpr()}, updated_at=${d.nowExpr()} `
        + `WHERE ${d.idEquals('id', id, b)} AND state='OPEN' AND ${d.exactTenantOf('iot_rule_work_order', tenantId, b)}`,
      ),
      b.bindings,
    )
    return result.rowCount > 0
  }

  /** 关闭：OPEN / CLAIMED 均可关闭；结论必填且不超过上限。 */
  async close(id: string, handleNote: string, actorId: string, tenantId: string | null): Promise<boolean> {
    const trimmed = handleNote.trim()
    if (trimmed.length === 0) throw businessError(WORK_ORDER_INVALID_STATE, '处理结论不能为空')
    if (trimmed.length > MAX_HANDLE_NOTE_LENGTH) {
      throw businessError(WORK_ORDER_INVALID_STATE, `处理结论长度不能超过 ${MAX_HANDLE_NOTE_LENGTH} 个字符`)
    }
    const existing = await this.requireRow(id, tenantId)
    if (existing.state === 'CLOSED') throw businessError(WORK_ORDER_ALREADY_CLOSED, '工单已关闭')

    const d = this.dialect
    const b = d.bindings()
    const result = await this.db.query(
      d.sql(
        `UPDATE iot_rule_work_order SET state='CLOSED', handle_note=${b.add(trimmed)}, `
        + `handler_id=${b.add(actorId)}, handled_at=${d.nowExpr()}, updated_at=${d.nowExpr()} `
        + `WHERE ${d.idEquals('id', id, b)} AND state IN ('OPEN','CLAIMED') `
        + `AND ${d.exactTenantOf('iot_rule_work_order', tenantId, b)}`,
      ),
      b.bindings,
    )
    return result.rowCount > 0
  }

  /** 读一行状态；不存在/跨租户抛业务码。 */
  private async requireRow(id: string, tenantId: string | null): Promise<{ state: string }> {
    const d = this.dialect
    const b = d.bindings()
    const result = await this.db.query<Row>(
      d.sql(`SELECT state FROM iot_rule_work_order WHERE ${d.idEquals('id', id, b)} AND ${d.exactTenantOf('iot_rule_work_order', tenantId, b)}`),
      b.bindings,
    )
    const row = result.rows[0]
    if (row === undefined) throw businessError(WORK_ORDER_NOT_EXISTS, '工单不存在')
    return { state: String(row.state ?? '') }
  }

  /** 拼接查询条件；绑定顺序与 SQL 文本顺序一致，PG 的 $n 不错位。 */
  private filterSql(
    query: WorkOrderPageQuery,
    keyword: string,
    tenantId: string | null,
    b: RuleBindings,
  ): string {
    const d = this.dialect
    const parts: string[] = ['1 = 1']
    if (query.state !== undefined) {
      parts.push(`state = ${b.add(query.state)}`)
    }
    if (query.priority !== undefined) {
      parts.push(`priority = ${b.add(query.priority)}`)
    }
    if (keyword.length > 0) {
      const pattern = b.add(`%${keyword}%`)
      parts.push(`(title LIKE ${pattern} OR root_object_name LIKE ${pattern} OR rule_name LIKE ${pattern})`)
    }
    parts.push(d.exactTenantOf('iot_rule_work_order', tenantId, b))
    return parts.join(' AND ')
  }
}

/** 设备 id 等值谓词；空设备不过滤。 */
function deviceEquals(deviceId: string | null, b: RuleBindings, d: RuleSql): string {
  if (deviceId === null || deviceId === '') return '1 = 1'
  return d.idEquals('device_id', deviceId, b)
}

/** 优先级归一：白名单外兜底 NORMAL。 */
function normalizePriority(value: string | null | undefined): WorkOrderPriority {
  if (value !== null && PRIORITIES.includes(value as WorkOrderPriority)) return value as WorkOrderPriority
  return 'NORMAL'
}

/** 行 → 视图；时间列经方言投影后统一转 ISO 文本。 */
function rowOf(row: Row, d: RuleSql): WorkOrder {
  const time = (column: string): string | null => d.timeText(row[column])
  return {
    id: String(row.id ?? ''),
    tenantId: row.tenant_id === null || row.tenant_id === undefined ? null : String(row.tenant_id),
    ruleCode: textOf(row.rule_code) ?? '',
    ruleName: textOf(row.rule_name) ?? '',
    episodeId: textOf(row.episode_id),
    actionId: textOf(row.action_id) ?? '',
    deviceId: row.device_id === null || row.device_id === undefined ? null : String(row.device_id),
    rootObjectName: textOf(row.root_object_name),
    title: textOf(row.title) ?? '',
    description: textOf(row.description),
    priority: (textOf(row.priority) as WorkOrderPriority | null) ?? null,
    state: (textOf(row.state) as WorkOrderState | null) ?? 'OPEN',
    claimantId: row.claimant_id === null || row.claimant_id === undefined ? null : String(row.claimant_id),
    claimantName: textOf(row.claimant_name),
    claimedAt: time('claimed_at'),
    handleNote: textOf(row.handle_note),
    handlerId: row.handler_id === null || row.handler_id === undefined ? null : String(row.handler_id),
    handledAt: time('handled_at'),
    createdAt: time('created_at'),
    updatedAt: time('updated_at'),
  }
}

function textOf(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value)
}
