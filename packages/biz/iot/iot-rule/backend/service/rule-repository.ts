/**
 * 规则引擎定义表的读侧：`/iot/general-rule-engine/page` 与 `/get` 两条。
 *
 * `NotifyPolicyService.ruleOptions()` 与 `RuleOptionService.list()/resolve()` 都依赖它们。
 * 其余规则引擎端点已在 `rule-engine-service.ts` 与 `rule-engine-controller.ts` 实现；
 * 只有已停用的 `/iot/data-bridge/**` 六条仍由独立 Controller 登记为 reserved。
 *
 * 表映射（`iot_rule_definition`）：
 * - `draft_dsl` 是 JSONB（SQLite 为带 `CHECK(json_valid)` 的 TEXT），读侧取文本再解析；
 * - `id` 是 BIGINT 雪花号，裸 SQL 必须 `CAST(... AS TEXT)`；
 * - `deleted` 软删，`status` 是文本枚举（DRAFT/VALIDATED/PUBLISHED/DISABLED/ARCHIVED）。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, placeholderOf, type Db } from '@zjarlin/grm-db/backend'
import type { RuleCompileResult, RuleDraft, RuleLifecycleState } from '../../shared/index.ts'
import { ruleSql } from '../sql.ts'

type RuleDbConnection = Pick<Db, 'connection' | 'query'>
type Row = Record<string, unknown>

@Single()
export class RuleRepository {
  constructor(@inject(GRM_DB) private readonly db: RuleDbConnection) {}

  private get dialect(): 'postgres' | 'sqlite' {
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
      params.push(`%${escapeLike(input.keyword.trim())}%`)
      const p = this.slot(params.length)
      conditions.push(`(LOWER(name) LIKE LOWER(${p}) ESCAPE '\\' OR LOWER(rule_code) LIKE LOWER(${p}) ESCAPE '\\')`)
    }
    if (input.status !== undefined) {
      params.push(input.status)
      conditions.push(`status = ${this.slot(params.length)}`)
    }
    const where = conditions.join(' AND ')
    const size = Math.min(Math.max(input.pageSize, 1), 100)
    const offset = (Math.max(input.pageNo, 1) - 1) * size

    const { rows } = await this.db.query<Row>(
      `SELECT CAST(id AS TEXT) AS id, rule_code, name, description, status, `
      + `draft_version, ${this.jsonText('draft_dsl')} AS draft_dsl, `
      + `${this.jsonText('validation')} AS validation, published_version, `
      + `CAST(tenant_id AS TEXT) AS tenant_id, create_time, update_time FROM iot_rule_definition `
      + `WHERE ${where} ORDER BY update_time DESC LIMIT ${this.slot(params.length + 1)} `
      + `OFFSET ${this.slot(params.length + 2)}`,
      [...params, size, offset],
    )
    const count = await this.db.query<{ readonly n: unknown }>(
      `SELECT COUNT(*) AS n FROM iot_rule_definition WHERE ${where}`,
      params,
    )
    return { list: rows.map((row) => ruleDraftOf(row)), total: Number(count.rows[0]?.n ?? 0) }
  }

  async get(id: string, tenantId: string | null = null): Promise<RuleDraft | null> {
    const d = ruleSql(this.db)
    const b = d.bindings()
    // 绑定顺序必须与 SQL 文本一致：谓词先出现 id，再出现租户。
    const idPredicate = d.idEquals('id', id, b)
    const tenantPredicate = d.allowsNullTenantOf(tenantId, 'iot_rule_definition', b)
    const { rows } = await this.db.query<Row>(
      `SELECT ${d.idColumn('id', 'id')}, rule_code, name, description, status, draft_version, `
      + `${d.jsonText('draft_dsl')} AS draft_dsl, ${d.jsonText('validation')} AS validation, `
      + `published_version, ${d.idColumn('tenant_id', 'tenant_id')}, create_time, update_time FROM iot_rule_definition `
      + `WHERE deleted = 0 AND ${idPredicate} AND ${tenantPredicate}`,
      b.bindings,
    )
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
    return JSON.parse(String(value)) as unknown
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
