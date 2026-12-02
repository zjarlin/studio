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
import { GRM_DB, type Db } from '@zjarlin/grm-db/backend'
import type {
  RuleCompileResult,
  RuleDraft,
  RuleExecution,
  RuleLifecycleState,
  RuleVersion,
} from '../../shared/index.ts'
import { ruleSql, type RuleBindings, type RuleSql } from '../sql.ts'

export type RuleStoreDb = Pick<Db, 'connection' | 'query' | 'transaction'>
type Row = Record<string, unknown>

export interface RuleVersionRow extends RuleVersion {
  readonly dsl: unknown
  readonly queryPlan: unknown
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
    await this.db.query(
      d.sql(
        `INSERT INTO iot_rule_definition(id, rule_code, name, description, status, draft_version, `
        + `draft_dsl, validation, tenant_id, creator, updater, create_time, update_time) `
        + `VALUES (${b.add(id)},${b.add(input.ruleCode)},${b.add(input.name)},${b.add(input.description)},`
        + `'DRAFT',1,${jsonParam(d, b.add(JSON.stringify(input.dsl)))},`
        + `${jsonParam(d, b.add(JSON.stringify(input.validation)))},${b.add(input.tenantId)},`
        + `${b.add(input.creator)},${b.add(input.creator)},${d.nowExpr()},${d.nowExpr()})`,
      ),
      b.bindings,
    )
    return await this.get(id)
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
  }): Promise<RuleDraft | null> {
    const id = input.id
    const current = await this.get(id)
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
    const dslSlot = jsonParam(d, b.add(JSON.stringify(input.dsl)))
    const validationSlot = jsonParam(d, b.add(JSON.stringify(input.validation)))
    const updaterSlot = b.add(input.updater)
    const where = d.idEquals('id', id, b)
    await this.db.query(
      d.sql(
        `UPDATE iot_rule_definition SET rule_code=${codeSlot}, name=${nameSlot}, `
        + `description=${descSlot}, status='DRAFT', draft_version=draft_version+1, `
        + `draft_dsl=${dslSlot}, validation=${validationSlot}, `
        + `updater=${updaterSlot}, update_time=${d.nowExpr()} WHERE ${where}`,
      ),
      b.bindings,
    )
    return await this.get(id)
  }

  async saveValidation(id: string, validation: RuleCompileResult): Promise<void> {
    const d = this.dialect
    const b = d.bindings()
    const validationSlot = jsonParam(d, b.add(JSON.stringify(validation)))
    const validSlot = b.add(validation.valid ? 1 : 0)
    const where = d.idEquals('id', id, b)
    await this.db.query(
      d.sql(`UPDATE iot_rule_definition SET validation=${validationSlot}, `
        + `status=CASE WHEN ${validSlot} = 1 THEN 'VALIDATED' ELSE 'DRAFT' END, `
        + `update_time=${d.nowExpr()} WHERE ${where}`),
      b.bindings,
    )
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
    const d = this.dialect
    const versionId = nextId()
    await this.db.connection().transaction(async (session) => {
      const b = d.bindings()
      const versionSlot = b.add(input.version)
      const where = d.idEquals('id', input.id, b)
      await session.query(
        d.sql(`UPDATE iot_rule_definition SET status='PUBLISHED', published_version=${versionSlot}, `
          + `update_time=${d.nowExpr()} WHERE ${where}`),
        b.bindings,
      )
      const ib = d.bindings()
      await session.query(
        d.sql(
          `INSERT INTO iot_rule_version(id, rule_id, version, rule_code, name, dsl, compiled, `
          + `published_by, published_at, tenant_id) VALUES (${ib.add(versionId)},`
          + `${ib.add(input.id)},${ib.add(input.version)},${ib.add(input.ruleCode)},${ib.add(input.name)},`
          + `${jsonParam(d, ib.add(JSON.stringify(input.dsl)))},${jsonParam(d, ib.add(JSON.stringify(input.compiled)))},`
          + `${ib.add(input.publishedBy)},${d.nowExpr()},${ib.add(input.tenantId)})`,
        ),
        ib.bindings,
      )
    })
    return await this.version(versionId)
  }

  async updateStatus(id: string, status: RuleLifecycleState): Promise<RuleDraft | null> {
    const d = this.dialect
    const b = d.bindings()
    const statusSlot = b.add(status)
    const where = d.idEquals('id', id, b)
    await this.db.query(
      d.sql(`UPDATE iot_rule_definition SET status=${statusSlot}, update_time=${d.nowExpr()} WHERE ${where}`),
      b.bindings,
    )
    return await this.get(id)
  }

  async softDelete(id: string): Promise<boolean> {
    const d = this.dialect
    const b = d.bindings()
    const where = d.idEquals('id', id, b)
    const result = await this.db.query(
      d.sql(`UPDATE iot_rule_definition SET deleted=1, status='ARCHIVED', update_time=${d.nowExpr()} WHERE ${where}`),
      b.bindings,
    )
    return result.rowCount > 0
  }

  async activeVersions(): Promise<RuleVersionRow[]> {
    const d = this.dialect
    const { rows } = await this.db.query<Row>(
      `SELECT ${d.idColumn('v.id', 'id')}, ${d.idColumn('v.rule_id', 'rule_id')}, `
      + `v.version AS version, v.rule_code AS rule_code, v.name AS name, `
      + `${d.jsonText('v.dsl')} AS dsl, ${d.jsonText('v.compiled')} AS compiled, `
      + `${d.idColumn('v.published_by', 'published_by')}, `
      + `${d.idColumn('v.tenant_id', 'tenant_id')}, v.published_at AS published_at `
      + `FROM iot_rule_version v JOIN iot_rule_definition d `
      + `ON ${d.idColumn('d.id')} = ${d.idColumn('v.rule_id')} `
      + `WHERE d.status='PUBLISHED' AND d.deleted=0 AND d.published_version=v.version `
      + `ORDER BY v.published_at DESC`,
    )
    return rows.map(versionOf)
  }

  async version(id: string): Promise<RuleVersionRow | null> {
    const d = this.dialect
    const b = d.bindings()
    const { rows } = await this.db.query<Row>(
      `SELECT ${d.idColumn('id', 'id')}, ${d.idColumn('rule_id', 'rule_id')}, version, rule_code, name, `
      + `${d.jsonText('dsl')} AS dsl, ${d.jsonText('compiled')} AS compiled, `
      + `${d.idColumn('published_by', 'published_by')}, `
      + `${d.idColumn('tenant_id', 'tenant_id')}, published_at `
      + `FROM iot_rule_version WHERE ${d.idEquals('id', id, b)}`,
      b.bindings,
    )
    const row = rows[0]
    return row === undefined ? null : versionOf(row)
  }

  async versions(ruleId: string): Promise<RuleVersion[]> {
    const d = this.dialect
    const b = d.bindings()
    const { rows } = await this.db.query<Row>(
      `SELECT ${d.idColumn('id', 'id')}, ${d.idColumn('rule_id', 'rule_id')}, version, rule_code, name, `
      + `${d.idColumn('published_by', 'published_by')}, published_at `
      + `FROM iot_rule_version WHERE ${d.idEquals('rule_id', ruleId, b)} ORDER BY version DESC`,
      b.bindings,
    )
    return rows.map((row) => ({
      id: String(row.id),
      ruleId: String(row.rule_id),
      version: Number(row.version ?? 0),
      ruleCode: String(row.rule_code ?? ''),
      name: String(row.name ?? ''),
      publishedAt: timeText(row.published_at),
    }))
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
    await this.db.query(
      d.sql(
        `INSERT INTO iot_rule_execution(id, rule_version_id, episode_id, trigger_mode, matched, `
        + `evaluated_at, duration_millis, root_object_id, root_object_name, facts, evidence, `
        + `action_results, tenant_id) VALUES (${b.add(id)},${b.add(input.ruleVersionId)},`
        + `${b.add(input.episodeId)},${b.add(input.triggerMode)},${b.add(input.matched ? 1 : 0)},`
        + `${b.add(input.evaluatedAt)},${b.add(input.durationMillis)},${b.add(input.rootObjectId)},`
        + `${b.add(input.rootObjectName)},${jsonParam(d, b.add(JSON.stringify(input.facts)))},`
        + `${jsonParam(d, b.add(JSON.stringify(input.evidence)))},`
        + `${jsonParam(d, b.add(JSON.stringify(input.actionResults)))},${b.add(input.tenantId)})`,
      ),
      b.bindings,
    )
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

  async executions(ruleId: string, limit: number): Promise<RuleExecution[]> {
    const d = this.dialect
    const b = d.bindings()
    const { rows } = await this.db.query<Row>(
      `SELECT ${d.idColumn('e.id')} AS id, ${d.idColumn('e.rule_version_id', 'rule_version_id')}, `
      + `${d.idColumn('e.episode_id', 'episode_id')}, e.trigger_mode, e.matched, e.evaluated_at, `
      + `e.duration_millis, e.root_object_id, e.root_object_name, ${d.jsonText('e.facts')} AS facts, `
      + `${d.jsonText('e.evidence')} AS evidence, ${d.jsonText('e.action_results')} AS action_results `
      + `FROM iot_rule_execution e JOIN iot_rule_version v ON ${d.idColumn('e.rule_version_id')} = ${d.idColumn('v.id')} `
      + `WHERE ${d.idEquals('v.rule_id', ruleId, b)} ORDER BY e.evaluated_at DESC LIMIT ${b.add(Math.min(Math.max(limit, 1), 1000))}`,
      b.bindings,
    )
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

  private async get(id: string): Promise<RuleDraft | null> {
    const d = this.dialect
    const b = d.bindings()
    const { rows } = await this.db.query<Row>(
      `SELECT ${d.idColumn('id', 'id')}, rule_code, name, description, status, draft_version, `
      + `${d.jsonText('draft_dsl')} AS draft_dsl, ${d.jsonText('validation')} AS validation, `
      + `published_version, create_time, update_time FROM iot_rule_definition `
      + `WHERE deleted=0 AND ${d.idEquals('id', id, b)}`,
      b.bindings,
    )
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
      dsl: parseJson(row.draft_dsl) as RuleDraft['dsl'],
      ...(validation === null ? {} : { validation }),
      ...(publishedVersion === null ? {} : { publishedVersion }),
      createTime: timeText(row.create_time),
      updateTime: timeText(row.update_time),
    }
  }
}

/** 十进制雪花式 id：PG BIGINT / SQLite INTEGER 都能存，`idEquals` 也接受。 */
function nextId(): string {
  return `${BigInt(Date.now()) * 100000n + BigInt(Math.floor(Math.random() * 100000))}`
}

function jsonParam(d: RuleSql, placeholder: string): string {
  return d.isSqlite ? placeholder : `${placeholder}::jsonb`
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
    return JSON.parse(String(value)) as unknown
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

