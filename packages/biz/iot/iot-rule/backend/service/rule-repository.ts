/**
 * 规则引擎读侧：`/iot/general-rule-engine/page` 与 `/get` 两条。
 *
 * 本批只交这两条——`NotifyPolicyService.ruleOptions()` 与 `RuleOptionService.list()/resolve()`
 * 都依赖它们。其余 11 条规则端点与 `/iot/data-bridge/**` 由 Controller 的 reserved 占位。
 *
 * 表映射（`iot_rule_definition`）：
 * - `draft_dsl` 是 JSONB（SQLite 为带 `CHECK(json_valid)` 的 TEXT），读侧取文本再解析；
 * - `id` 是 BIGINT 雪花号，裸 SQL 必须 `CAST(... AS TEXT)`；
 * - `deleted` 软删，`status` 是文本枚举（DRAFT/VALIDATED/PUBLISHED/DISABLED/ARCHIVED）。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, placeholderOf, type Db } from '@zjarlin/grm-db/backend'
import type { RuleCompileResult, RuleDraft, RuleLifecycleState } from '../../shared/index.ts'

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

  async page(input: {
    pageNo: number
    pageSize: number
    keyword?: string
    status?: RuleLifecycleState
  }): Promise<{ list: RuleDraft[]; total: number }> {
    const conditions = ['deleted = 0']
    const params: unknown[] = []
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
      + `create_time, update_time FROM iot_rule_definition `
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

  async get(id: string): Promise<RuleDraft | null> {
    const { rows } = await this.db.query<Row>(
      `SELECT CAST(id AS TEXT) AS id, rule_code, name, description, status, `
      + `draft_version, ${this.jsonText('draft_dsl')} AS draft_dsl, `
      + `${this.jsonText('validation')} AS validation, published_version, `
      + `create_time, update_time FROM iot_rule_definition `
      + `WHERE deleted = 0 AND CAST(id AS TEXT) = ${this.slot(1)}`,
      [id],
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
