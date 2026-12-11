/**
 * 组态运行态（`GET` / `PUT /iot/scada-asset/runtime`）的持久化。
 *
 * 读侧与写侧在同一条事务边界里：写 (`configure`) 需要「锁 → 建行 → 带修订条件的
 * UPDATE」，读 (`view`) 需要「锁 → 读配置 → 读资产 → 读采样」。两边都用
 * {@link ScadaRuntimeRepository.transact} 开一个会话，语句落在 `session.sql` /
 * `session.query` 上，不经过池。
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
import { boolOf as boolOfOf, textOf as textOfOf } from '@zjarlin/scalar-kit/shared'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import {
  GRM_DB,
  placeholderOf,
  textOf as textProjectionOf,
  type Db,
  type OrmSession,
  type QueryComputedBuilder, namedResultOf } from '@zjarlin/tgm-ext/backend'
import type {
  ScadaRuntimeConfiguration,
  ScadaRuntimeSettings,
  ScadaVariableHistory,
  ScadaVariableHistoryPage,
  ScadaVariableSample,
} from '../shared/index.ts'

/**
 * 本包需要的 ts-grm 能力 —— **四项**，不是「顺手把整个 `Db` 收进来」。
 *
 * | 成员 | 用在 |
 * | --- | --- |
 * | `queriesIn` | 事务内的三张表读（判据 / 排序），语句落在 `session.sql` 上 |
 * | `upsertsIn` | `configure()` 的 `insert … on conflict (tenant_id) do nothing` |
 * | `transaction` | 「读配置 + 读资产」与「锁 + 建行 + 改配置」都必须在同一个会话里 |
 * | `connection` | 取方言与占位符风格（`configure()` 那句带 `revision = revision + 1` 的 UPDATE） |
 *
 * **`queries` 不在名单里**：本包一次事务外读都没有，给了它就等于给了一个
 * 「不传会话也在池上读」的入口 —— 而那条路径的症状是「事务里写完立刻读，读到旧值」，
 * 用例里只表现为一个对不上的数字（`tgm-ext/backend/index.ts` 的 `queriesIn` 注释）。
 * 收窄之后，那种写法在 `tsc` 阶段就报 `Property 'queries' does not exist`。
 *
 * **`updates` 也不在名单里**：配置提交要写 `revision = revision + 1` 与三列清零
 * （`next_run_at` / `run_token` / `lease_until`），而 `UpdatePort.set()` 全是占位符
 * 绑定，表达不了自增 —— 收了它只会诱导出一段「先读 3 再写 4」的代码，而那正是
 * 乐观锁失效的写法。所以那一句走 `namedResultOf(await this.session.sql.rawSql())`，见 {@link RuntimeSession.configure}。
 *
 * 四张 scada 表里只有 `iot_scada_page_release` 是复合主键（走 `selects()`），
 * 这里用到的三张 —— `iot_scada_state`（`tenant_id`）、`iot_scada_variable_latest`
 * （`asset_id`）、`iot_scada_asset`（`id`）—— **都是单主键**，所以 `queriesIn()`
 * 够用，不需要按描述符读的那条端口。
 */
export type ScadaRuntimeDbConnection = Pick<
  Db,
  'queriesIn' | 'upsertsIn' | 'transaction' | 'connection'
>

const STATE_MODEL = 'IotScadaState'
const LATEST_MODEL = 'IotScadaVariableLatest'
const ASSET_MODEL = 'IotScadaAsset'
const HISTORY_MODEL = 'IotScadaVariableHistory'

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
  'quality',
  'sampledAt',
  'error',
  'alarm',
  'alarmLimit',
  'alarmLevel',
]

/**
 * 历史行的投影。
 *
 * 七个字段就是 Kotlin `ScadaVariableHistory` 的全部：少一个前端就少一列，
 * 多一个（比如 `tenant_id`）会把「这一行属于谁」变成响应的一部分 ——
 * 而它已经由「按 `asset_id` 确认归属」那道判据保证了。
 */
const HISTORY_PROPERTIES: readonly string[] = [
  'id',
  'configurationRevision',
  'sampledAt',
  'recordedAt',
  'quality',
  'error',
]

/** 运行态只需要资产的身份与内容，不需要修订号（那是发布页的语义）。 */
/**
 * **JSON 标量**列（`value`）的投影：`cast(<列> as text)`，由
 * {@link jsonValueOf} 再解一次。
 *
 * ## 为什么这一列不能裸投影
 *
 * `iot_scada_variable_latest.value` / `iot_scada_variable_history.value` 在 SQLite
 * 上是 `TEXT`（交回 JSON **原文**）、在 PostgreSQL 上是 `JSONB`（`pg` 已经
 * `JSON.parse` 过，交回 **JS 值**）。`jsonValueOf()` 那一支「是字符串就 parse、
 * 不是就原样返回」对对象没错，对**标量**却是错的：
 *
 * | 库里的值 | sql.js 交回 | `pg` 交回 | 不 cast 的结局 |
 * | --- | --- | --- | --- |
 * | `1` | `'1'` | `1` | 都对 |
 * | `"运行"` | `'"运行"'` | `'运行'` | **PG 上 `JSON.parse('运行')` 抛 → `null`** |
 * | `true` | `'true'` | `true` | 都对 |
 *
 * 也就是说：位号的值只要是个字符串（枚举量、工位名、`"STOP"` 这类文本点位），
 * 在 PostgreSQL 上就会静默变成 `null` —— 而 sql.js 的用例全绿。
 *
 * `cast(… as text)` 把两方言拉回同一个起点：PG 的 `jsonb::text` 就是那份规范原文
 * （字符串带引号），于是 `jsonValueOf()` 只需要「parse 文本」一条路。这与
 * `tgm-ext` 的 `textOf()`（编号列 `cast(… as text)`）是同一条纪律 ——
 * **让差异在 SQL 边界消失，而不是在 JS 里按方言分支**。
 *
 * ## 为什么不顺手把 `content` / `payload` 也这样写
 *
 * 那三列（`iot_scada_asset.content`、`iot_scada_page_release.payload`、
 * `iot_scada_asset_change.content_snapshot`）存的**一定是 JSON 对象**，所以
 * `jsonValueOf()` 的「不是字符串就原样返回」正好命中，两方言同结果。只有
 * **标量** JSON 列有这条方言分歧 —— 判据是「这一列可能存 JSON 字符串吗」，
 * 不是「这一列是不是 JSON」。
 */
function jsonScalarProjection(
  property: string,
): Readonly<Record<string, QueryComputedBuilder>> {
  return { [property]: textProjectionOf(property).fn }
}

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

/** `iot_scada_variable_history` 的一行（`historyPage()` 的投影）。 */
interface HistoryRow {
  readonly id?: unknown
  readonly configurationRevision?: unknown
  readonly sampledAt?: unknown
  readonly recordedAt?: unknown
  readonly value?: unknown
  readonly quality?: unknown
  readonly error?: unknown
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
 * 运行态的读写仓库。
 *
 * `@Single()` 以类自身为 token，连接由容器给（`@inject(GRM_DB)`）—— 与
 * {@link ScadaPageRepository} 同一条理由：宿主手工 `new` 时传的是 `platform-db` 的
 * TypeORM 连接，类型上缺 `queries` / `queriesIn`。
 *
 * 单例也是有意义的：`transact()` 每次要开一个事务，实例本身无状态，
 * 但每请求 `new` 一个会让「谁持有哪条连接」变成两个答案。
 */
@Single()
export class ScadaRuntimeRepository {
  constructor(@inject(GRM_DB) private readonly db: ScadaRuntimeDbConnection) {}

  /**
   * 开一条「运行态」事务会话。
   *
   * Kotlin 的 `view()` 与 `configure()` **都是** `database.transaction { … }`：
   *
   * - `view()`：读配置与读资产快照要在**同一个会话**里，否则两次读之间有人发布会让
   *   `revision`（来自 `iot_scada_state`）与 `assets`（来自 `iot_scada_asset`）对不上，
   *   表现为「采样值全空」或「多出一个刚删掉的位号」。
   * - `configure()`：锁、建行、改配置三句必须同事务，否则「先锁后改」在两句之间
   *   释放锁，两个并发提交都能命中同一个 `revision`。
   *
   * 会话里的读都走 `db.queriesIn(session, …)`（`session.sql` 钉同一条连接），
   * 不是池上的 `db.queries()` —— 后者每次 `client()` 都可能借到另一条连接，
   * 读到的是另一个快照。这正是「传了会话却仍在池上读」那个静默缺陷的形状，
   * 所以两条入口在类型上就是分开的（`tgm-ext/backend/index.ts` 的注释）。
   */
  async transact<T>(work: (session: RuntimeSession) => Promise<T>): Promise<T> {
    return this.db.transaction((session) => work(new RuntimeSession(this.db, session)))
  }
}

/** 一条事务会话上的读写面。它只暴露**已实现**的操作，不给裸 `query`。 */
export class RuntimeSession {
  constructor(
    private readonly db: ScadaRuntimeDbConnection,
    private readonly session: OrmSession,
  ) {}

  /**
   * 聚合锁：PostgreSQL 上取事务级 advisory lock，SQLite 上跳过。
   *
   * 与 `AssetSession.lockAggregate` 同一份实现、同一个理由
   * （`AssemblySqlDialect.kt` 的 `if (!sqlite)`）：桌面宿主是单连接单实例，
   * 事务本身串行；而 SQLite 没有 advisory lock，`BEGIN IMMEDIATE` 会与
   * `tgm-ext` 已经开好的事务打架。
   *
   * 键照抄 Kotlin：`iot.scada:<tenant>`。用占位符传键而不是拼进 SQL ——
   * 键里有租户号，拼接会让「租户号来自请求」变成一次注入面。
   *
   * **为什么这里能用而读侧此前不能**：`asset-repository.ts` 落地时已经把
   * 「`pg_advisory_xact_lock` 必须绑同一会话」这件事解决了（`namedResultOf(await this.session.sql.rawSql())`
   * 就是那条连接上的语句），所以租户锁现在读写两侧都能取。
   */
  async lockAggregate(key: string): Promise<void> {
    // 只有 PostgreSQL 有 advisory lock；SQLite 单连接单实例靠事务串行。
    // 其余方言没有实现：显式拒绝而不是静默跳过（跳过 = 并发写会互相覆盖）。
    switch (this.db.connection().dialect) {
      case 'postgres':
        break
      case 'sqlite':
        return
      default:
        throw new Error(
          `SCADA 运行态：方言 ${JSON.stringify(this.db.connection().dialect)} 没有聚合锁实现`,
        )
    }
    await namedResultOf(await this.session.sql.rawSql(
      `SELECT pg_advisory_xact_lock(hashtextextended(${this.placeholder(1)},0))`,
      [key],
    ))
  }

  /**
   * 确保本租户有状态行（Kotlin `configure()` 的第一句 `INSERT … ON CONFLICT DO NOTHING`）。
   *
   * 必须**先建行再改**：`configure()` 那句 `UPDATE … WHERE tenant_id=? AND revision=?`
   * 在一个还没有状态行的租户上会命中 0 行，于是第一次配置提交永远 409
   * 「运行配置已被修改」—— 而其实什么都没被改过。
   *
   * `upsertsIn().values({ tenantId }, ['tenantId'], [])` 生成的是
   * `insert … on conflict (tenant_id) do nothing`：覆盖名单为空即「已存在则不动」。
   * 未出现的列由库侧 `DEFAULT` 填（`revision=0`、`interval_millis=1000`、
   * `layout='{}'`……），这正是 `expectedRevision: '0'` 能命中的原因。
   */
  async ensureStateRow(tenantId: string): Promise<void> {
    await this.db.upsertsIn(this.session, STATE_MODEL).values({ tenantId }, ['tenantId'], [])
  }

  /**
   * 提交运行配置：带修订条件的 UPDATE，返回**命中行数**。
   *
   * 与 Kotlin `configure()` 的那一句逐列一致：
   *
   * ```sql
   * UPDATE iot_scada_state SET enabled=?,interval_millis=?,history_enabled=?,retention_days=?,
   *   revision=revision+1,next_run_at=0,run_token=NULL,lease_until=0,last_error=NULL
   * WHERE tenant_id=? AND revision=?
   * ```
   *
   * 三处不能省的细节：
   *
   * 1. **`revision = revision + 1` 写在 SQL 里**：先读 3 再写 4 会让两个并发提交都
   *    成功（第二个基于过期的 3），而乐观锁的全部价值就在「只有一个能过」。
   * 2. **三列一起清**（`next_run_at` / `run_token` / `lease_until`）：配置变了，
   *    上一轮采集的「下次运行时间 / 租约」不再可信 —— 不清的话会按旧周期再跑一轮。
   *    `last_error=NULL` 同理：用户刚改了配置，那条旧错误不该继续挂在视图上。
   * 3. **`expectedRevision` 直接绑字符串、不 cast**：列是 `BIGINT`，`pg` 默认不给参数
   *    带类型 OID，PostgreSQL 把 `$1` 当 `unknown` 按上下文推成 `bigint`；sql.js 按
   *    INTEGER 列亲和转换。原实现里也没有 cast（见 `runtime-repository.ts` 里
   *    `latest()` 的同一条注释与 `.probe/release-shape.ts` 的实测）。
   *
   * `expectedRevision` 由调用方保证已是「十进制字符串或 `-1`」—— `toLongOrNull() ?: -1`
   * 的等价物在 service 里，因为那是**入参解析**而不是持久化语义。
   */
  async configure(tenantId: string, input: ScadaRuntimeConfiguration): Promise<number> {
    const at = (index: number): string => this.placeholder(index)
    const result = await namedResultOf(await this.session.sql.rawSql(
      `UPDATE iot_scada_state SET enabled=${at(1)},interval_millis=${at(2)},`
      + `history_enabled=${at(3)},retention_days=${at(4)},`
      + `revision=revision+1,next_run_at=0,run_token=NULL,lease_until=0,last_error=NULL`
      + ` WHERE tenant_id=${at(5)} AND revision=${at(6)}`,
      [
        input.enabled,
        input.intervalMillis,
        input.historyEnabled,
        input.retentionDays,
        tenantId,
        input.expectedRevision,
      ],
    ))
    return result.rowCount
  }

  /** 一个占位符；风格由驱动决定（PG `$1` / sql.js `?`）。 */
  private placeholder(index: number): string {
    return placeholderOf(this.db.connection().placeholder, index)
  }

  /** 运行配置；没有这一行时回 `null`（Kotlin `settings()` 的 `singleOrNull()`）。 */
  async settings(tenantId: string): Promise<ScadaRuntimeSettings | null> {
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
  async latest(tenantId: string, configurationRevision: string): Promise<Map<string, ScadaVariableSample>> {
    const rows = await this.db
      .queriesIn<LatestRow>(this.session, LATEST_MODEL, LATEST_PROPERTIES)
      .list({
        filters: [
          { kind: 'equals', property: 'tenantId', value: tenantId },
          { kind: 'equals', property: 'configurationRevision', value: configurationRevision },
        ],
        // `value` 是 JSON **标量**列：必须 `cast(… as text)` 才能让两方言同形
        // （见 {@link jsonScalarProjection}）。
        computed: jsonScalarProjection('value'),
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
   * 位号是否存在且属于本租户（Kotlin `history()` 的 `SELECT id FROM iot_scada_asset
   * WHERE id=? AND tenant_id=? AND kind='VARIABLE'`）。
   *
   * 这条判据挡的不是 404 的措辞，而是**越权读**：`iot_scada_variable_history` 只按
   * `asset_id` 存行，没有租户列参与过滤（`tenant_id` 在表里有，但历史查询不用它 -
   * 因为 `asset_id` 已经是全局唯一的雪花号）。少了这句，知道别人 assetId 的人就能
   * 读到别的租户的采样曲线。
   *
   * 走裸 SQL 而不是 `queriesIn(ASSET_MODEL)`：这一句只回一个 `id`，用描述符会把
   * `content`（几十 KB 的 JSON）一起拖出来 —— 而这里连它有没有都不关心。
   */
  async variableExists(assetId: string, tenantId: string): Promise<boolean> {
    const at = (index: number): string => this.placeholder(index)
    const result = await namedResultOf<{ id: unknown }>(await this.session.sql.rawSql(
      `SELECT CAST(id AS TEXT) AS id FROM iot_scada_asset WHERE id=${at(1)} AND tenant_id=${at(2)} AND kind='VARIABLE'`,
      [assetId, tenantId],
    ))
    return result.rows.length > 0
  }

  /**
   * 一页位号采样历史（Kotlin `history()` 的两条 SELECT）。
   *
   * 三条判据都是语义，不是排版：
   *
   * | 判据 | 换成别的会怎样 |
   * | --- | --- |
   * | `recorded_at >= from AND recorded_at < to` | 右开改右闭会让「同一毫秒的两条」在相邻窗口各出现一次（翻页时重复） |
   * | `ORDER BY recorded_at DESC, id DESC` | 只按时间排会让同一毫秒的多条在两次查询间换序，前端「加载更多」出现重复或丢失 |
   * | `total` 用**同一组**时间条件 | 少了它，前端算出的总页数比实际多（点「最后一页」得到空表） |
   *
   * `total` 不能拿 `list.length` 代替：一页只有 20 条，而总数可能是几十万。
   */
  async historyPage(
    assetId: string,
    from: number,
    to: number,
    pageNo: number,
    pageSize: number,
  ): Promise<ScadaVariableHistoryPage> {
    const filters = [
      { kind: 'equals' as const, property: 'assetId', value: assetId },
      { kind: 'gte' as const, property: 'recordedAt', value: from },
      // 右开区间：`lte(to)` 会把 `recorded_at = to` 那条也算进本页，
      // 而下一次翻页的第一条正是它 —— 同一条历史出现两次。
      { kind: 'lte' as const, property: 'recordedAt', value: to - 1 },
    ]
    const port = this.db.queriesIn<HistoryRow>(this.session, HISTORY_MODEL, HISTORY_PROPERTIES)
    const total = await port.count({ filters })
    if (total === 0) {
      return { list: [], total: 0 }
    }
    const rows = await port.range({
      filters,
      orders: [
        { property: 'recordedAt', direction: 'desc' },
        { property: 'id', direction: 'desc' },
      ],
      limit: pageSize,
      offset: (pageNo - 1) * pageSize,
      // 与 `latest()` 同一处判据：`value` 是 JSON 标量列，两方言只有
      // `cast(… as text)` 之后才同形（见 {@link jsonScalarProjection}）。
      computed: jsonScalarProjection('value'),
    })
    return {
      list: rows.map((row) => ({
        id: textOf(row.id),
        configurationRevision: textOf(row.configurationRevision),
        ...(row.sampledAt === null || row.sampledAt === undefined
          ? {}
          : { sampledAt: numberOf(row.sampledAt) }),
        recordedAt: numberOf(row.recordedAt),
        value: jsonValueOf(row.value),
        quality: textOf(row.quality),
        ...(row.error === null || row.error === undefined ? {} : { message: String(row.error) }),
      })),
      total,
    }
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
  async assets(tenantId: string): Promise<RuntimeAsset[]> {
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
 * `TEXT` 交回字符串。实测（`tgm-ext/.probe` 的 json 列探针，同一份数据两种方言）：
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
/** 布尔：`boolean` / `0`-`1` / `'1'` / `'true'`（口径见 `@zjarlin/scalar-kit` 的 `boolOf`）。 */
const boolOf = boolOfOf

/** 非空文本列：`null` 兜底成空串（口径见 `@zjarlin/scalar-kit` 的 `textOf`）。 */
const textOf = textOfOf

/** `BIGINT` → number。只用于 `sampledAt` / `lastRunAt` / `alarmLimit` 这三个非编号列。 */
function numberOf(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}
