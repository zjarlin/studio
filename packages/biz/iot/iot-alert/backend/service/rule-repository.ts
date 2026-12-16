/**
 * 规则引擎定义表的读侧：`/iot/general-rule-engine/page` 与 `/get` 两条。
 *
 * `NotifyPolicyService.ruleOptions()` 与 `RuleOptionService.list()/resolve()` 都依赖它们。
 * 其余规则引擎端点已在 `rule-engine-service.ts` 与 `rule-engine-controller.ts` 实现。
 *
 * 表映射（`iot_rule_definition`）：
 * - `draft_dsl` 是 JSONB（SQLite 为带 `CHECK(json_valid)` 的 TEXT），读侧取文本再解析；
 * - `id` 是 BIGINT 雪花号，裸 SQL 必须 `CAST(... AS TEXT)`；
 * - `deleted` 软删，`status` 是文本枚举（DRAFT/VALIDATED/PUBLISHED/DISABLED/ARCHIVED）。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, placeholderOf, type Db, type Dialect, namedResultOf } from '@zjarlin/tgm-ext/backend'
import { parseJsonPreservingNumbers } from '@zjarlin/platform-wire/backend'
import { platformError } from '@zjarlin/platform-http-contract/shared'
import type { RuleCompileResult, RuleDraft, RuleLifecycleState } from '../../shared/index.ts'
import { ruleSql } from '../rule-sql.ts'

/** 与冻结 Kotlin `pageDefinitions()` 的上限一致：页号 1..100000、页大小 1..100。 */
const MAX_PAGE_NO = 100_000
const MAX_PAGE_SIZE = 100

type RuleDbConnection = Pick<Db, 'connection' | 'query' | 'client'>
type Row = Record<string, unknown>

@Single()
export class RuleRepository {
  constructor(@inject(GRM_DB) private readonly db: RuleDbConnection) {}

  private get dialect(): Dialect {
    return this.db.connection().dialect
  }

  private slot(index: number): string {
    return placeholderOf(this.db.connection().placeholder, index)
  }

  private jsonText(column: string): string {
    return this.dialect === 'sqlite' ? column : `CAST(${column} AS TEXT)`
  }

  /**
   * 列表/计数的租户谓词。`params` 与占位符按调用顺序同步增长，
   * 分页的 LIMIT/OFFSET 仍接在它们之后。
   */
  private tenantPredicate(tenantId: string | null, params: unknown[]): string {
    if (tenantId === null) return 'tenant_id IS NULL'
    if (!/^\d+$/.test(tenantId)) return '1 = 0'
    params.push(tenantId)
    return this.dialect === 'sqlite'
      ? `(tenant_id IS NULL OR CAST(tenant_id AS TEXT) = ${this.slot(params.length)})`
      : `(tenant_id IS NULL OR tenant_id = ${this.slot(params.length)}::bigint)`
  }

  async page(input: {
    pageNo: number
    pageSize: number
    keyword?: string
    status?: RuleLifecycleState
    /** 访问租户；空值只返回历史全局（NULL）行，与旧 JVM 后台任务同口径。 */
    tenantId?: string | null
  }): Promise<{ list: RuleDraft[]; total: number }> {
    const conditions = ['deleted = 0']
    const params: unknown[] = []
    // 读侧谓词与旧 JVM 一致：本租户 + NULL 全局行。没有谓词时会把所有租户的
    // 规则一次性列出来，知道名称片段就能探测别人是否建过同编码规则。
    conditions.push(this.tenantPredicate(input.tenantId ?? null, params))
    if (input.keyword !== undefined && input.keyword !== '') {
      // 冻结 Kotlin 写的是 `rule_code LIKE ? OR name LIKE ?`，两个占位符各绑一次。
      // SQLite 的 `?` 每个只能消费一个参数，复用同一个占位符会让语句少一个值而
      // 直接抛错；PG 的 `$n` 虽然可以复用，但为保持两种方言形状一致仍分开编号。
      // 同时不再套 `LOWER()`：Kotlin 原样比较，PG 的 `LIKE` 大小写敏感、
      // SQLite 的 `LIKE` 对 ASCII 不敏感，把两侧都包成小写会改变 PG 的既有结果。
      const pattern = `%${escapeLike(input.keyword.trim())}%`
      params.push(pattern)
      const nameSlot = this.slot(params.length)
      params.push(pattern)
      const codeSlot = this.slot(params.length)
      conditions.push(`(rule_code LIKE ${codeSlot} ESCAPE '\\' OR name LIKE ${nameSlot} ESCAPE '\\')`)
    }
    if (input.status !== undefined) {
      params.push(input.status)
      conditions.push(`status = ${this.slot(params.length)}`)
    }
    // 分页范围与冻结 Kotlin `RuleEngineStore.pageDefinitions()` 同口径：
    // `require(pageNo in 1..100_000 && pageSize in 1..100)`，越界直接报
    // 「分页参数无效」。此前这里静默钳制到 1..100，于是 `pageSize=101` 的调用方
    // 以为拿到了 101 行、实际只拿到 100 行，`pageSize=0` 还会被悄悄改成 1 行。
    if (!Number.isInteger(input.pageNo) || input.pageNo < 1 || input.pageNo > MAX_PAGE_NO) {
      throw platformError('validation', '分页参数无效')
    }
    if (!Number.isInteger(input.pageSize) || input.pageSize < 1 || input.pageSize > MAX_PAGE_SIZE) {
      throw platformError('validation', '分页参数无效')
    }
    const where = conditions.join(' AND ')
    const size = input.pageSize
    const offset = (input.pageNo - 1) * size

    // PostgreSQL 默认 READ COMMITTED 会让同一事务里的 count 与 list 各取一次快照。
    // 两句之间提交一条规则时，响应会出现 total 与列表长度不一致。事务首条语句先提升
    // 到 REPEATABLE READ，让两条 SELECT 共用 count 建立的快照；SQLite 由驱动串行执行。
    // 本仓储只发参数化 SQL，不依赖 ts-grm 模型客户端；直接使用连接级事务，
    // 避免为了两句只读查询触发 `Db.transaction()` 的模型上下文门禁。
    const page = await this.db.connection().transaction(async (session) => {
      if (this.dialect === 'postgres') {
        await session.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ')
      }
      const { rows } = namedResultOf<Row>(await session.sql.rawSql(
        `SELECT CAST(id AS TEXT) AS id, rule_code, name, description, status, `
        + `draft_version, ${this.jsonText('draft_dsl')} AS draft_dsl, `
        + `${this.jsonText('validation')} AS validation, published_version, `
        + `CAST(tenant_id AS TEXT) AS tenant_id, create_time, update_time FROM iot_rule_definition `
        // 二级排序按主键补足：只按 update_time 排序时，同一毫秒写入的两条规则在
        // LIMIT/OFFSET 翻页间可能换位，同一条规则会被重复返回或被整页跳过。
        // 冻结 Kotlin 是 `ORDER BY update_time DESC,id DESC`，这里保持一致。
        + `WHERE ${where} ORDER BY update_time DESC, id DESC LIMIT ${this.slot(params.length + 1)} `
        + `OFFSET ${this.slot(params.length + 2)}`,
        [...params, size, offset],
      ))
      const count = namedResultOf<{ readonly n: unknown }>(await session.sql.rawSql(
        `SELECT COUNT(*) AS n FROM iot_rule_definition WHERE ${where}`,
        params,
      ))
      return { rows, total: Number(count.rows[0]?.n ?? 0) }
    })
    return { list: page.rows.map((row) => ruleDraftOf(row)), total: page.total }
  }

  async get(id: string, tenantId: string | null = null): Promise<RuleDraft | null> {
    const d = ruleSql(this.db)
    const b = d.bindings()
    // 绑定顺序必须与 SQL 文本一致：谓词先出现 id，再出现租户。
    const idPredicate = d.idEquals('id', id, b)
    const tenantPredicate = d.allowsNullTenantOf(tenantId, 'iot_rule_definition', b)
    const { rows } = namedResultOf<Row>(await this.db.client().rawSql(
      `SELECT ${d.idColumn('id', 'id')}, rule_code, name, description, status, draft_version, `
      + `${d.jsonText('draft_dsl')} AS draft_dsl, ${d.jsonText('validation')} AS validation, `
      + `published_version, ${d.idColumn('tenant_id', 'tenant_id')}, create_time, update_time FROM iot_rule_definition `
      + `WHERE deleted = 0 AND ${idPredicate} AND ${tenantPredicate}`,
      b.bindings,
    ))
    const row = rows[0]
    return row === undefined ? null : ruleDraftOf(row)
  }
}

function ruleDraftOf(row: Row): RuleDraft {
  // exactOptionalPropertyTypes：可选键有值才出现，不显式赋 undefined。
  const description = row.description === null || row.description === undefined ? null : String(row.description)
  const validation = row.validation === null || row.validation === undefined
    ? null
    : parseJson(row.validation) as RuleCompileResult
  const publishedVersion = row.published_version === null || row.published_version === undefined
    ? null
    : Number(row.published_version)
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

function parseJson(value: unknown): unknown {
  if (value === null || value === undefined) return {}
  if (typeof value === 'object') return value
  try {
    // 规则详情与列表共用这条读侧，19 位阈值不能在这里被普通解析舍入。
    return parseJsonPreservingNumbers(String(value))
  } catch {
    return {}
  }
}

function timeText(value: unknown): string {
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'number') return new Date(value).toISOString()
  return value === null || value === undefined ? '' : String(value)
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`)
}
