/**
 * 组态运行态（`GET /iot/scada-asset/runtime`）的持久化。
 *
 * 与 `page-repository.ts` 同一条纪律：所有读都走**显式列投影**，不用
 * `repository.find()`。这里的两张表里 `asset_id` / `revision` 是 `BIGINT`，
 * 而 sql.js 的驱动把它们交成 JS `number` —— 19 位雪花号在离开 SQL 之前就被
 * 舍成同一个 double（实测见 `page-repository.ts` 文件头）。所以编号列一律
 * `CAST(... AS TEXT)`。
 *
 * `value` 例外：它存的是 JSON 原文（SQLite `TEXT` / PostgreSQL `JSONB`），
 * 两个方言交给 service 的必须是同一形状（字符串），由 service 显式 `JSON.parse`。
 * 让驱动自动解会让「`"1"` 与 `1` 谁是数字」变成方言差异。
 */
import type { EntityManager, ObjectLiteral } from 'typeorm'
import { castText, repoOf } from '@zjarlin/entity-model/backend'
import type { DbConnection } from '@zjarlin/platform-db/backend'
import type { ScadaRuntimeSettings, ScadaVariableSample } from '../shared/index.ts'

/** 本包只需要连接的这三项：多一项就会有人「顺手」写一条裸 SQL。 */
export type ScadaRuntimeDbConnection = Pick<DbConnection, 'dialect' | 'manager' | 'transaction'>

const STATE_ENTITY = 'IotScadaState'
const LATEST_ENTITY = 'IotScadaVariableLatest'
const ASSET_ENTITY = 'IotScadaAsset'
const STATE_ALIAS = 'st'
const LATEST_ALIAS = 'lv'
const ASSET_ALIAS = 'sa'

interface StateRow {
  readonly revision?: unknown
  readonly enabled?: unknown
  readonly interval_millis?: unknown
  readonly history_enabled?: unknown
  readonly retention_days?: unknown
  readonly last_run_at?: unknown
  readonly last_error?: unknown
}

interface LatestRow {
  readonly asset_id: unknown
  readonly value: unknown
  readonly quality: unknown
  readonly sampled_at: unknown
  readonly error: unknown
  readonly alarm: unknown
  readonly alarm_limit: unknown
  readonly alarm_level: unknown
}

interface VariableRow {
  readonly id: unknown
  readonly code: unknown
  readonly name: unknown
  readonly kind: unknown
  readonly content: unknown
}

/** 运行态只需要资产的身份与内容，不需要修订号（那是发布页的语义）。 */
export interface RuntimeAsset {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly kind: string
  readonly content: Record<string, unknown>
}

export class ScadaRuntimeRepository {
  constructor(private readonly db: ScadaRuntimeDbConnection) {}

  /**
   * 跑一次「读运行配置 + 读资产修订」的同一个事务会话。
   *
   * Kotlin `view()` 是 `database.transaction { … lockAggregate(…) … }`：读配置与
   * 读资产快照要在**同一个会话**里，否则两次读之间有人发布会让
   * `revision`（来自 `iot_scada_state`）与 `assets`（来自 `iot_scada_asset`）对不上，
   * 表现为「采样值全空」或「多出一个刚删掉的位号」。
   *
   * 聚合锁在 TS 侧**没有**：`platform-db` 的驱动契约不暴露「会话级 advisory lock」，
   * 而 PostgreSQL 的 `pg_advisory_xact_lock` 必须绑同一个会话（在事务里另开一条语句
   * 会锁在池化连接上）。这是已知的、与本轮目标无关的缺口 —— 影响是并发提交时
   * 一次读可能看到提交中的中间态；写入侧本来就未迁（`configure` / 计算提交都在
   * Kotlin），所以这条读路径实际只与 Kotlin 的写路径并发。见台账同名小节。
   */
  async readSnapshot<T>(work: (session: RuntimeSession) => Promise<T>): Promise<T> {
    // `session.manager()` 而不是 `db.manager()`：后者每次调用可能借到不同连接，
    // 两次读之间看不到同一快照（见 `platform-db` 的 `DbConnection.manager` 注释）。
    return this.db.transaction((session) => work(new RuntimeSession(session.manager())))
  }
}

/** 一条事务会话上的读面。它只暴露**已实现**的操作，不给裸 `query`。 */
export class RuntimeSession {
  constructor(private readonly manager: EntityManager) {}

  /** 运行配置；没有这一行时回 `null`（Kotlin `settings()` 的 `singleOrNull()`）。 */
  async settings(tenantId: number): Promise<ScadaRuntimeSettings | null> {
    const row = await repoOf<ObjectLiteral>(this.manager, STATE_ENTITY)
      .createQueryBuilder(STATE_ALIAS)
      .select([])
      .addSelect(castText(STATE_ALIAS, 'revision'), 'revision')
      .addSelect(`${STATE_ALIAS}.enabled`, 'enabled')
      .addSelect(castText(STATE_ALIAS, 'intervalMillis'), 'interval_millis')
      .addSelect(`${STATE_ALIAS}.historyEnabled`, 'history_enabled')
      .addSelect(`${STATE_ALIAS}.retentionDays`, 'retention_days')
      .addSelect(castText(STATE_ALIAS, 'lastRunAt'), 'last_run_at')
      .addSelect(`${STATE_ALIAS}.lastError`, 'last_error')
      .where(`${STATE_ALIAS}.tenantId = :tenantId`, { tenantId })
      .getRawOne<StateRow>()
    return row === undefined ? null : settingsOf(row)
  }

  /**
   * 每个位号的最后一次采样；**按 `configuration_revision` 过滤**。
   *
   * 这道过滤不能省：`iot_scada_variable_latest` 里留着上一轮配置的采样，
   * `configuration_revision` 不等于当前资产修订时那些值已经失效。少了它，
   * 编辑位号后的第一次读会把旧值当成新配置的采样显示出来。
   */
  async latest(tenantId: number, configurationRevision: string): Promise<Map<string, ScadaVariableSample>> {
    const rows = await repoOf<ObjectLiteral>(this.manager, LATEST_ENTITY)
      .createQueryBuilder(LATEST_ALIAS)
      .select([])
      .addSelect(castText(LATEST_ALIAS, 'assetId'), 'asset_id')
      .addSelect(`${LATEST_ALIAS}.value`, 'value')
      .addSelect(`${LATEST_ALIAS}.quality`, 'quality')
      .addSelect(castText(LATEST_ALIAS, 'sampledAt'), 'sampled_at')
      .addSelect(`${LATEST_ALIAS}.error`, 'error')
      .addSelect(`${LATEST_ALIAS}.alarm`, 'alarm')
      .addSelect(`${LATEST_ALIAS}.alarmLimit`, 'alarm_limit')
      .addSelect(`${LATEST_ALIAS}.alarmLevel`, 'alarm_level')
      .where(`${LATEST_ALIAS}.tenantId = :tenantId`, { tenantId })
      .andWhere(`${castText(LATEST_ALIAS, 'configurationRevision')} = :configurationRevision`, {
        configurationRevision,
      })
      .getRawMany<LatestRow>()
    const samples = new Map<string, ScadaVariableSample>()
    for (const row of rows) {
      const id = textOf(row.asset_id)
      samples.set(id, {
        id,
        value: jsonValueOf(row.value),
        quality: textOf(row.quality),
        ...(row.sampled_at === null || row.sampled_at === undefined
          ? {}
          : { sampledAt: numberOf(row.sampled_at) }),
        ...(row.error === null || row.error === undefined ? {} : { message: String(row.error) }),
        alarm: textOf(row.alarm) || 'NORMAL',
        ...(row.alarm_limit === null || row.alarm_limit === undefined
          ? {}
          : { alarmLimit: numberOf(row.alarm_limit) }),
        ...(row.alarm_level === null || row.alarm_level === undefined
          ? {}
          : { alarmLevel: String(row.alarm_level) }),
      })
    }
    return samples
  }

  /**
   * 本租户**非图元**资产，序与 Kotlin `readState()` 的 `ORDER BY kind,name,id` 一致。
   *
   * 取 `id` / `code` / `name` / `kind` / `content` 五列：运行态只需要「哪些位号存在」
   * 与它们的量程，
   * 图纸与函数的几十 KB `content` 不参与判定，但 `content` 仍要取 ——
   * 位号的内容里可能有量程（`rangeMin` / `rangeMax`），前端要用它做刻度。
   *
   * 图元（`kind='SYMBOL'`）排除在外，与 Kotlin 的 `kind<>'SYMBOL'` 同一句：
   * 图元是全局目录，不属于本租户的运行配置。
   */
  async assets(tenantId: number): Promise<RuntimeAsset[]> {
    const rows = await repoOf<ObjectLiteral>(this.manager, ASSET_ENTITY)
      .createQueryBuilder(ASSET_ALIAS)
      .select([])
      .addSelect(castText(ASSET_ALIAS, 'id'), 'id')
      .addSelect(`${ASSET_ALIAS}.code`, 'code')
      .addSelect(`${ASSET_ALIAS}.name`, 'name')
      .addSelect(`${ASSET_ALIAS}.kind`, 'kind')
      .addSelect(`${ASSET_ALIAS}.content`, 'content')
      .where(`${ASSET_ALIAS}.tenantId = :tenantId`, { tenantId })
      .andWhere(`${ASSET_ALIAS}.deleted = :notDeleted`, { notDeleted: 0 })
      .andWhere(`${ASSET_ALIAS}.kind <> :symbol`, { symbol: 'SYMBOL' })
      .orderBy(`${ASSET_ALIAS}.kind`, 'ASC')
      .addOrderBy(`${ASSET_ALIAS}.name`, 'ASC')
      .addOrderBy(`${ASSET_ALIAS}.id`, 'ASC')
      .getRawMany<VariableRow>()
    return rows.map((row) => ({
      id: textOf(row.id),
      code: textOf(row.code),
      name: textOf(row.name),
      kind: textOf(row.kind),
      content: objectOf(row.content),
    }))
  }
}

function settingsOf(row: StateRow): ScadaRuntimeSettings {
  return {
    revision: textOf(row.revision) || '0',
    enabled: boolOf(row.enabled),
    intervalMillis: numberOf(row.interval_millis) || 1000,
    historyEnabled: row.history_enabled === undefined || row.history_enabled === null
      ? true
      : boolOf(row.history_enabled),
    retentionDays: numberOf(row.retention_days) || 30,
    ...(row.last_run_at === null || row.last_run_at === undefined
      ? {}
      : { lastRunAt: numberOf(row.last_run_at) }),
    ...(row.last_error === null || row.last_error === undefined
      ? {}
      : { error: String(row.last_error) }),
  }
}

/**
 * JSON 列：字符串要 parse，已是对象直接用。
 *
 * 解析失败回 `null` 而不是抛：`value` 是采样值，一行坏值不该让整个运行态 500 ——
 * 前端对 `null` 的渲染是「无值」，比整块空白更接近真相。
 */
function jsonValueOf(value: unknown): unknown {
  if (typeof value !== 'string') {
    return value
  }
  try {
    return JSON.parse(value) as unknown
  } catch {
    return null
  }
}

function objectOf(value: unknown): Record<string, unknown> {
  const parsed = jsonValueOf(value)
  return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : {}
}

/**
 * SQLite 的 `BOOLEAN` 交回 1/0，PostgreSQL 交回 `true`/`false`。
 *
 * 两个方言都要认：`true` / `'true'` / `1` / `'1'` 为真，其余（含 `null`）为假。
 * 只写 `Boolean(value)` 会把字符串 `'false'` 判成真 —— 而 PG 的驱动在某些
 * 配置下就是给字符串。
 */
function boolOf(value: unknown): boolean {
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return value !== 0
  if (typeof value === 'string') return value === '1' || value.toLowerCase() === 'true'
  return false
}

function textOf(value: unknown): string {
  return value === null || value === undefined ? '' : String(value)
}

/** `BIGINT` → number。只用于 `sampledAt` / `lastRunAt` / `alarmLimit` 这三个非编号列。 */
function numberOf(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}
