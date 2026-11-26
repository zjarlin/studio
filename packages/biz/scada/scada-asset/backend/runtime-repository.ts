/**
 * 组态运行态（`GET /iot/scada-asset/runtime`）的持久化。
 *
 * 与 `page-repository.ts` 同一条纪律：所有读都用**显式列投影**，不用「先读整行
 * 再挑字段」。这里的两张表里 `asset_id` / `revision` / `configuration_revision`
 * 是 `BIGINT`，而描述符把它们声明成 `bigint`（`entities.ts`），于是
 * `queries()` 的投影自动 `cast(… as text)` —— 19 位雪花号在 sql.js 上离开 SQL
 * 之前就会被舍成同一个 double（实测见 `page-repository.ts` 文件头），任何读取侧
 * 的 `String(...)` 都救不回来。功能包因此不必自己写 cast。
 *
 * `value` 例外：它存的是 JSON 原文（SQLite `TEXT` / PostgreSQL `JSONB`），
 * 两个方言交给 service 的必须是同一形状（由 `jsonValueOf()` 收敛），
 * 让驱动自动解会让「`"1"` 与 `1` 谁是数字」变成方言差异。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db, type OrmSession } from '@zjarlin/grm-db/backend'
import type { ScadaRuntimeSettings, ScadaVariableSample } from '../shared/index.ts'

/**
 * 本包需要的 ts-grm 能力 —— **两项**，不是「顺手把整个 `Db` 收进来」。
 *
 * | 成员 | 用在 |
 * | --- | --- |
 * | `queriesIn` | 事务内的三张表读（判据 / 排序），语句落在 `session.sql` 上 |
 * | `transaction` | 「读配置 + 读资产」必须在同一个会话里（见 {@link ScadaRuntimeRepository.readSnapshot}） |
 *
 * **`queries` 不在名单里**：本包一次事务外读都没有，给了它就等于给了一个
 * 「不传会话也在池上读」的入口 —— 而那条路径的症状是「事务里写完立刻读，读到旧值」，
 * 用例里只表现为一个对不上的数字（`grm-db/backend/index.ts` 的 `queriesIn` 注释）。
 * 收窄成两项之后，那种写法在 `tsc` 阶段就报 `Property 'queries' does not exist`。
 *
 * 四张 scada 表里只有 `iot_scada_page_release` 是复合主键（走 `selects()`），
 * 这里用到的三张 —— `iot_scada_state`（`tenant_id`）、`iot_scada_variable_latest`
 * （`asset_id`）、`iot_scada_asset`（`id`）—— **都是单主键**，所以 `queriesIn()`
 * 够用，不需要按描述符读的那条端口。
 */
export type ScadaRuntimeDbConnection = Pick<Db, 'queriesIn' | 'transaction'>

const STATE_MODEL = 'IotScadaState'
const LATEST_MODEL = 'IotScadaVariableLatest'
const ASSET_MODEL = 'IotScadaAsset'

/**
 * 投影清单（**模型属性名**，不是列名）。
 *
 * 三份都是七个 / 八个 / 五个显式列而不是 `select *`：`iot_scada_asset` 的
 * `content` 是几十 KB 的图纸 JSON，把用不到的列读出来只会在跨方言序列化上
 * 多一次拷。列名由命名策略算（`interval_millis` 等），功能包不复制那份规则。
 */
const STATE_PROPERTIES: readonly string[] = [
  'revision',
  'enabled',
  'intervalMillis',
  'historyEnabled',
  'retentionDays',
  'lastRunAt',
  'lastError',
]

const LATEST_PROPERTIES: readonly string[] = [
  'assetId',
  'value',
  'quality',
  'sampledAt',
  'error',
  'alarm',
  'alarmLimit',
  'alarmLevel',
]

/** 运行态只需要资产的身份与内容，不需要修订号（那是发布页的语义）。 */
const ASSET_PROPERTIES: readonly string[] = ['id', 'code', 'name', 'kind', 'content']

/**
 * `iot_scada_state` 的一行。
 *
 * 键名是**模型属性名**（`queries()` / `queriesIn()` 的口径），不是列名 ——
 * 迁移前 TypeORM 的 `getRawOne()` 交的是 `interval_millis` 那种投影别名，
 * 这里全部改为驼峰，`settingsOf()` 随之改键（`record strictness` 会盯住漏改）。
 */
interface StateRow {
  readonly revision?: unknown
  readonly enabled?: unknown
  readonly intervalMillis?: unknown
  readonly historyEnabled?: unknown
  readonly retentionDays?: unknown
  readonly lastRunAt?: unknown
  readonly lastError?: unknown
}

/** `iot_scada_variable_latest` 的一行（同上，键名是属性名）。 */
interface LatestRow {
  readonly assetId?: unknown
  readonly value?: unknown
  readonly quality?: unknown
  readonly sampledAt?: unknown
  readonly error?: unknown
  readonly alarm?: unknown
  readonly alarmLimit?: unknown
  readonly alarmLevel?: unknown
}

/** `iot_scada_asset` 的一行（`assets()` 的投影）。 */
interface AssetRow {
  readonly id?: unknown
  readonly code?: unknown
  readonly name?: unknown
  readonly kind?: unknown
  readonly content?: unknown
}

/** 运行态只需要资产的身份与内容，不需要修订号（那是发布页的语义）。 */
export interface RuntimeAsset {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly kind: string
  readonly content: Record<string, unknown>
}

/**
 * 运行态的读仓库。
 *
 * `@Single()` 以类自身为 token，连接由容器给（`@inject(GRM_DB)`）—— 与
 * {@link ScadaPageRepository} 同一条理由：宿主手工 `new` 时传的是 `platform-db` 的
 * TypeORM 连接，类型上缺 `queries` / `queriesIn`。
 *
 * 单例也是有意义的：`readSnapshot()` 每次要开一个事务，实例本身无状态，
 * 但每请求 `new` 一个会让「谁持有哪条连接」变成两个答案。
 */
@Single()
export class ScadaRuntimeRepository {
  constructor(@inject(GRM_DB) private readonly db: ScadaRuntimeDbConnection) {}

  /**
   * 跑一次「读运行配置 + 读资产修订」的同一个事务会话。
   *
   * Kotlin `view()` 是 `database.transaction { … lockAggregate(…) … }`：读配置与
   * 读资产快照要在**同一个会话**里，否则两次读之间有人发布会让
   * `revision`（来自 `iot_scada_state`）与 `assets`（来自 `iot_scada_asset`）对不上，
   * 表现为「采样值全空」或「多出一个刚删掉的位号」。
   *
   * 会话里的三条读都走 `db.queriesIn(session, …)`（`session.sql` 钉同一条连接），
   * 不是池上的 `db.queries()` —— 后者每次 `client()` 都可能借到另一条连接，
   * 读到的是另一个快照。这正是「传了会话却仍在池上读」那个静默缺陷的形状，
   * 所以两条入口在类型上就是分开的（`grm-db/backend/index.ts` 的注释）。
   *
   * 聚合锁在 TS 侧**没有**：`grm-db` 的驱动契约不暴露「会话级 advisory lock」，
   * 而 PostgreSQL 的 `pg_advisory_xact_lock` 必须绑同一个会话（在事务里另开一条语句
   * 会锁在池化连接上）。这是已知的、与本轮目标无关的缺口 —— 影响是并发提交时
   * 一次读可能看到提交中的中间态；写入侧本来就未迁（`configure` / 计算提交都在
   * Kotlin），所以这条读路径实际只与 Kotlin 的写路径并发。见台账同名小节。
   */
  async readSnapshot<T>(work: (session: RuntimeSession) => Promise<T>): Promise<T> {
    return this.db.transaction((session) => work(new RuntimeSession(this.db, session)))
  }
}

/** 一条事务会话上的读面。它只暴露**已实现**的操作，不给裸 `query`。 */
export class RuntimeSession {
  constructor(
    private readonly db: ScadaRuntimeDbConnection,
    private readonly session: OrmSession,
  ) {}

  /** 运行配置；没有这一行时回 `null`（Kotlin `settings()` 的 `singleOrNull()`）。 */
  async settings(tenantId: number): Promise<ScadaRuntimeSettings | null> {
    const rows = await this.db
      .queriesIn<StateRow>(this.session, STATE_MODEL, STATE_PROPERTIES)
      .list({ filters: [{ kind: 'equals', property: 'tenantId', value: tenantId }] })
    const row = rows[0]
    return row === undefined ? null : settingsOf(row)
  }

  /**
   * 每个位号的最后一次采样；**按 `configuration_revision` 过滤**。
   *
   * 这道过滤不能省：`iot_scada_variable_latest` 里留着上一轮配置的采样，
   * `configuration_revision` 不等于当前资产修订时那些值已经失效。少了它，
   * 编辑位号后的第一次读会把旧值当成新配置的采样显示出来。
   *
   * `configurationRevision` 是字符串（来自 `settings().revision`，那是 bigint 的
   * 精确十进制投影），而列是 `BIGINT` —— **不 cast**：`pg` 默认不给参数带类型
   * OID，PostgreSQL 把 `$1` 当 `unknown` 按上下文推成 `bigint`；sql.js 按 INTEGER
   * 列亲和转换。两种方言都命中，实测见 `.probe/release-shape.ts`（同一件事在
   * `iot_scada_page_release.revision` 上验的）。原实现那句
   * `cast(configuration_revision as text) = ?` 因此不需要了 —— 它还会让索引失效。
   */
  async latest(tenantId: number, configurationRevision: string): Promise<Map<string, ScadaVariableSample>> {
    const rows = await this.db
      .queriesIn<LatestRow>(this.session, LATEST_MODEL, LATEST_PROPERTIES)
      .list({
        filters: [
          { kind: 'equals', property: 'tenantId', value: tenantId },
          { kind: 'equals', property: 'configurationRevision', value: configurationRevision },
        ],
      })
    const samples = new Map<string, ScadaVariableSample>()
    for (const row of rows) {
      const id = textOf(row.assetId)
      samples.set(id, {
        id,
        value: jsonValueOf(row.value),
        quality: textOf(row.quality),
        ...(row.sampledAt === null || row.sampledAt === undefined
          ? {}
          : { sampledAt: numberOf(row.sampledAt) }),
        ...(row.error === null || row.error === undefined ? {} : { message: String(row.error) }),
        alarm: textOf(row.alarm) || 'NORMAL',
        ...(row.alarmLimit === null || row.alarmLimit === undefined
          ? {}
          : { alarmLimit: numberOf(row.alarmLimit) }),
        ...(row.alarmLevel === null || row.alarmLevel === undefined
          ? {}
          : { alarmLevel: String(row.alarmLevel) }),
      })
    }
    return samples
  }

  /**
   * 本租户**非图元**资产，序与 Kotlin `readState()` 的 `ORDER BY kind,name,id` 一致。
   *
   * 取 `id` / `code` / `name` / `kind` / `content` 五列：运行态只需要「哪些位号存在」
   * 与它们的量程，图纸与函数的几十 KB `content` 不参与判定，但 `content` 仍要取 ——
   * 位号的内容里可能有量程（`rangeMin` / `rangeMax`），前端要用它做刻度。
   *
   * 图元（`kind='SYMBOL'`）排除在外，与 Kotlin 的 `kind<>'SYMBOL'` 同一句：
   * 图元是全局目录，不属于本租户的运行配置。
   *
   * 三条排序都写属性名，方向由端口拼 —— 且**顺序会进响应**（`stableSort` 只保证
   * 相同的 kind 内按 name 排），所以三列一个都不能少。
   */
  async assets(tenantId: number): Promise<RuntimeAsset[]> {
    const rows = await this.db
      .queriesIn<AssetRow>(this.session, ASSET_MODEL, ASSET_PROPERTIES)
      .list({
        filters: [
          { kind: 'equals', property: 'tenantId', value: tenantId },
          { kind: 'equals', property: 'deleted', value: 0 },
          { kind: 'notEquals', property: 'kind', value: 'SYMBOL' },
        ],
        orders: [
          { property: 'kind', direction: 'asc' },
          { property: 'name', direction: 'asc' },
          { property: 'id', direction: 'asc' },
        ],
      })
    return rows.map((row) => ({
      id: textOf(row.id),
      code: textOf(row.code),
      name: textOf(row.name),
      kind: textOf(row.kind),
      content: objectOf(row.content),
    }))
  }
}

/**
 * 一行配置 → 视图缺省。
 *
 * 四个 `|| 默认值` 与 Kotlin `?: ` 逐条对齐（`revision` 兜 `'0'`、周期兜 1000、
 * 保留天数兜 30、`historyEnabled` 只在 `null` 时兜 `true` —— 后者**不能**写成
 * `||`：`false` 会被吞掉，于是「关掉历史」在视图里变回「开着」）。
 */
function settingsOf(row: StateRow): ScadaRuntimeSettings {
  return {
    revision: textOf(row.revision) || '0',
    enabled: boolOf(row.enabled),
    intervalMillis: numberOf(row.intervalMillis) || 1000,
    historyEnabled: row.historyEnabled === undefined || row.historyEnabled === null
      ? true
      : boolOf(row.historyEnabled),
    retentionDays: numberOf(row.retentionDays) || 30,
    ...(row.lastRunAt === null || row.lastRunAt === undefined
      ? {}
      : { lastRunAt: numberOf(row.lastRunAt) }),
    ...(row.lastError === null || row.lastError === undefined
      ? {}
      : { error: String(row.lastError) }),
  }
}

/**
 * JSON 列：字符串要 parse，已是对象直接用。
 *
 * 解析失败回 `null` 而不是抛：`value` 是采样值，一行坏值不该让整个运行态 500 ——
 * 前端对 `null` 的渲染是「无值」，比整块空白更接近真相。
 *
 * 两支都要：PostgreSQL 的 `JSONB` 被 `pg` 解析成 JS 值（`object`），sql.js 的
 * `TEXT` 交回字符串。实测（`grm-db/.probe` 的 json 列探针，同一份数据两种方言）：
 *
 * ```
 * PG    typeof value = object
 * sqljs typeof value = string
 * ```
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
