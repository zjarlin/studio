/**
 * 资产库的持久化（`iot_scada_asset` / `iot_scada_state` / `iot_scada_asset_change`）。
 *
 * 与 `page-repository.ts` / `runtime-repository.ts` 同一条纪律：读用**显式列投影**，
 * 编号列靠描述符自动 `cast(… as text)`（`id` / `revision` / `tenant_id` 都声明成
 * `bigint`），功能包里一个 `CAST`、一个列名都不出现。
 *
 * ## 三条写路径为什么必须有原始 SQL
 *
 * `db.updates()` 的 `set()` 全是**占位符绑定**（`update … set "revision" = ?, …`），
 * 表达不了 `revision = revision + 1`。而「修订自增」是这里唯一正确的写法：
 * 先读 3 再写 4 会让两个并发删除都成功（第二个基于过期的 3）。
 * 所以 {@link ScadaAssetRepository.archiveAsset} / {@link advance} 走
 * `namedResultOf(await session.session.sql.rawSql())`，语义与 Kotlin 的 `archive()` / `advance()` 逐字一致。
 *
 * `namedResultOf(await session.session.sql.rawSql())` 的占位符风格由**驱动**决定（PG `$1`、sql.js `?`），所以这里
 * 一律用 `placeholderOf(connection.placeholder, n)` 拼，不手写任何一个。
 *
 * ## 聚合锁
 *
 * Kotlin `lockAggregate()` 在 PostgreSQL 上发
 * `SELECT pg_advisory_xact_lock(hashtextextended(?,0))`，在 SQLite 上**什么都不做**
 * （`AssemblySqlDialect.kt:57` 的 `if (!sqlite)`）—— 桌面宿主是单连接单实例，
 * 事务本身就是串行的。这里照抄这个分叉：sqlite 直接 return，PG 才发语句。
 *
 * 为什么不「干脆都加一把锁」：SQLite 没有 advisory lock，而 `BEGIN IMMEDIATE`
 * 会与 `tgm-ext` 已经开好的事务打架。分叉是唯一与 Kotlin 等价的处置。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import {
  GRM_DB,
  notNullFlagOf,
  placeholderOf,
  type Db,
  type FieldFilter,
  type OrmSession, namedResultOf } from '@zjarlin/tgm-ext/backend'
import { platformError } from '@zjarlin/platform-http-contract/shared'
import { optionalTextOrUndefined, textOf as textOfOf } from '@zjarlin/scalar-kit/shared'
import { dateTimeText } from '@zjarlin/system-api/backend'
import {
  ARCHIVABLE_ASSET_KINDS,
  type ScadaArchivedAssetPage,
  type ScadaAssetChange,
  type ScadaAssetChangePage,
  type ScadaAssetVersion,
  type ScadaAssetView,
} from '../shared/index.ts'

/**
 * 本包需要的 ts-grm 能力。
 *
 * | 成员 | 用在 |
 * | --- | --- |
 * | `queriesIn` | 资产与状态的谓词读（**都在事务内**，没有池上读） |
 * | `upsertsIn` | `ensureStateRow()` 的 `insert … on conflict do nothing` |
 * | `transaction` | 删除必须在同一个会话里读-判-写 |
 * | `connection` | 取方言与占位符风格（拼 `revision = revision + 1` 那两句） |
 *
 * 三个**故意不在**名单里的端口，各有一条具体理由：
 *
 * - `queries`（池上读）：本包所有读都在 `transact()` 里 —— 删除要「读到的快照」与
 *   「写」在同一个会话，池上读的等价物在这里没有调用点。
 * - `insertsIn`：变更历史那一列 `changed_at` 必须是**库侧**的 `CURRENT_TIMESTAMP`，
 *   而 `InsertPort` 的每一列都是占位符绑定，没有「让库算」的位置（见 `recordChange`）。
 * - `updates`：删除与推进修订都需要 `revision = revision + 1`，而 `UpdatePort.set()`
 *   只能绑占位符 —— 收了它反而会诱导出一段「先读后写」的代码。
 *
 * 收一个用不到的端口不是「以后方便」：`Pick<>` 是这个类对外声明的能力面，
 * 多收一个就等于承诺「本类会用它」，而下一处要加池上读的人会照着它写。
 */
export type AssetAggregateDbConnection = Pick<
  Db,
  'queriesIn' | 'upsertsIn' | 'transaction' | 'connection'
>

const ASSET_MODEL = 'IotScadaAsset'
const STATE_MODEL = 'IotScadaState'
const CHANGE_MODEL = 'IotScadaAssetChange'

/** 资产投影：状态读取与引用判定都要 `content`（图纸与脚本的引用关系全在里面）。 */
const ASSET_PROPERTIES: readonly string[] = [
  'id',
  'code',
  'name',
  'kind',
  'revision',
  'content',
]

/** 只取状态的两个业务列：其余十列是运行配置，属于 `GET /runtime`。 */
const STATE_PROPERTIES: readonly string[] = ['revision', 'layout']

/**
 * 回收站的五列投影（**不含 `content`**）。
 *
 * 归档列表只显示身份：真内容只在恢复时按 id 回表取。把 `content` 一起读出来
 * 会让「回收站有 500 个画面」变成一次几十 MB 的响应，而列表页一个字节都用不到。
 * `update_time` 只用于排序，不进响应 —— 所以也不在投影里（`order by` 用的是
 * 表上的原始列，不需要它出现在 `select` 里）。
 */
const ARCHIVED_PROPERTIES: readonly string[] = ['id', 'code', 'name', 'kind', 'revision']

/**
 * 变更历史的十一个投影（**不含 `content_snapshot`**）。
 *
 * 列表页一个字节的原文都用不到，而一页 100 条 × 每条几百 KB 的图纸就是几十 MB。
 * 唯一要读原文的地方是 {@link ScadaAssetRepository.versionOf}，它按 `changeId`
 * 单取一行 —— 那里才把 `contentSnapshot` 加进投影。
 *
 * `restorable` **不**从这一列推：它由 `contentSnapshot IS NOT NULL` 算出来，
 * 所以下面用一个表达式投影单独给出（见 {@link RESTORABLE_TEXT}）。
 */
const CHANGE_PROPERTIES: readonly string[] = [
  'id',
  'assetId',
  'code',
  'name',
  'kind',
  'action',
  'revision',
  'operatorId',
  'changedAt',
  'digest',
  'contentBytes',
]

/** `version` 那一支多读一列原文。 */
const VERSION_PROPERTIES: readonly string[] = [...CHANGE_PROPERTIES, 'contentSnapshot']

/** 变更历史的一行（键名是**模型属性名**；编号列已是十进制字符串，时间列见 `changeOf`）。 */
export interface ChangeRow {
  readonly id?: unknown
  readonly assetId?: unknown
  readonly code?: unknown
  readonly name?: unknown
  readonly kind?: unknown
  readonly action?: unknown
  readonly revision?: unknown
  readonly operatorId?: unknown
  readonly changedAt?: unknown
  readonly digest?: unknown
  readonly contentBytes?: unknown
  readonly contentSnapshot?: unknown
  readonly restorable?: unknown
}

/** 回收站的一行（键名是**模型属性名**，编号列已是十进制字符串）。 */
interface ArchivedRow {
  readonly id?: unknown
  readonly code?: unknown
  readonly name?: unknown
  readonly kind?: unknown
  readonly revision?: unknown
}

/**
 * 事务内的资产库读写面。
 *
 * 只暴露**已实现**的操作，不给裸 `query` —— 与 `RuntimeSession` 同一处置：
 * 「谁都能发一句 SQL」会让「哪些语句属于本事务」失去边界。
 */
export class AssetSession {
  constructor(
    private readonly db: AssetAggregateDbConnection,
    readonly session: OrmSession,
  ) {}

  /**
   * 资产变更历史追加一行。
   *
   * 走 `namedResultOf(await session.session.sql.rawSql())` 而不是 `insertsIn().values()`，只因为 `changed_at` 必须是
   * **库侧**的 `CURRENT_TIMESTAMP`（Kotlin 那一句就是它），而 `InsertPort` 的每一列
   * 都是占位符绑定，没有「让库算」的位置。
   *
   * 用库时钟而不是 TS 的 `currentTimestamp()`：进程时钟与库时钟可能差几秒，
   * 而这条审计行的时间要与资产行的 `update_time`（同样是库算的）可比 ——
   * 两套时钟会让「先改内容、后归档」这两条记录看起来顺序颠倒。
   */
  async recordChange(row: {
    readonly assetId: string
    readonly tenantId: string
    readonly code: string
    readonly name: string
    readonly kind: string
    readonly action: string
    readonly revision: string
    readonly operatorId: number | null
    readonly digest: string
    readonly contentBytes: number
    readonly contentSnapshot: string
    readonly id: string
  }): Promise<void> {
    const at = (index: number): string => this.placeholder(index)
    await namedResultOf(await this.session.sql.rawSql(
      `INSERT INTO iot_scada_asset_change`
      + `(id,asset_id,tenant_id,code,name,kind,action,revision,operator_id,changed_at,digest,content_bytes,content_snapshot)`
      + ` VALUES (${at(1)},${at(2)},${at(3)},${at(4)},${at(5)},${at(6)},${at(7)},${at(8)},${at(9)},`
      + `CURRENT_TIMESTAMP,${at(10)},${at(11)},${at(12)})`,
      [
        row.id,
        row.assetId,
        row.tenantId,
        row.code,
        row.name,
        row.kind,
        row.action,
        row.revision,
        row.operatorId,
        row.digest,
        row.contentBytes,
        row.contentSnapshot,
      ],
    ))
  }

  /** 一个占位符；风格由驱动决定（PG `$1` / sql.js `?`）。 */
  placeholder(index: number): string {
    return placeholderOf(this.db.connection().placeholder, index)
  }

  /** 库里当前的方言 —— 只有「要不要发 advisory lock」与 `now()` 两处分叉读它。 */
  get dialect(): string {
    return this.db.connection().dialect
  }
}

/** 一条资产行（键名是**模型属性名**，编号列已是十进制字符串）。 */
interface AssetRow {
  readonly id?: unknown
  readonly code?: unknown
  readonly name?: unknown
  readonly kind?: unknown
  readonly revision?: unknown
  readonly content?: unknown
}

/** `iot_scada_state` 的一行（只取两列）。 */
interface StateRow {
  readonly revision?: unknown
  readonly layout?: unknown
}

@Single()
export class ScadaAssetRepository {
  constructor(@inject(GRM_DB) private readonly db: AssetAggregateDbConnection) {}

  /**
   * 在一个事务里跑「读状态 → 判引用 → 归档 → 推进修订」。
   *
   * 包一层而不是把 `db.transaction` 交给 service：service 拿到的只能是一个有
   * 明确方法面的会话对象，否则「事务边界」会散在业务代码里（`page-service.ts`
   * 的写侧之所以没迁，正是因为它需要的东西比一次读多得多）。
   */
  async transact<T>(work: (session: AssetSession) => Promise<T>): Promise<T> {
    return this.db.transaction((session) => work(new AssetSession(this.db, session)))
  }

  /**
   * 本租户的聚合状态（`revision` + `layout`）；没有那一行时回 `null`。
   *
   * 回 `null` 而不是给一份默认值：`initialized` 是**响应里的一个字段**，
   * 在这里把它抹成 `false` 就再也分不出「没这行」与「这行是 0」。
   */
  async stateOf(
    session: AssetSession,
    tenantId: string,
  ): Promise<{ readonly revision: string; readonly layout: Record<string, unknown> } | null> {
    const rows = await this.db
      .queriesIn<StateRow>(session.session, STATE_MODEL, STATE_PROPERTIES)
      .list({ filters: [{ kind: 'equals', property: 'tenantId', value: tenantId }] })
    const row = rows[0]
    if (row === undefined) return null
    return { revision: textOf(row.revision) || '0', layout: objectOf(row.layout) }
  }

  /** 确保本租户有状态行（`INSERT … ON CONFLICT DO NOTHING`，Kotlin `lockedState` 的第一句）。 */
  async ensureStateRow(session: AssetSession, tenantId: string): Promise<void> {
    // `upsertsIn().values({ tenantId }, ['tenantId'], [])` 生成的是
    // `insert … on conflict (tenant_id) do nothing` —— 覆盖名单为空即「已存在则不动」。
    // 它比手写 SQL 好的一点：列名由描述符给，`upsert.ts` 会在构造期拒绝拼错的属性。
    await this.db.upsertsIn(session.session, STATE_MODEL).values({ tenantId }, ['tenantId'], [])
  }

  /**
   * 本租户的**非图元**资产，序与 Kotlin `readState()` 的 `ORDER BY kind,name,id` 相同。
   *
   * 排除 `kind='SYMBOL'`：图元是跨租户共享的全局目录，由 {@link symbols} 单独取。
   * 两者在响应里是**拼起来**的（非图元在前、图元在后），顺序会进前端目录树。
   */
  async assetsOf(session: AssetSession, tenantId: string): Promise<ScadaAssetView[]> {
    const rows = await this.db
      .queriesIn<AssetRow>(session.session, ASSET_MODEL, ASSET_PROPERTIES)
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
    return rows.map(assetOf)
  }

  /**
   * 一条接口资产的**内容**（`GET /apis/{code}`；Kotlin `apiContent()`，`ScadaAssetStore.kt:807`）。
   *
   * 与 {@link assetsOf} 的差别只有三处，每一处都是那条端点的语义：
   *
   * 1. **只投影 `content`**：运行态轮询每个绑定了接口的图元都会打这条端点，返回
   *    一份图纸大小的响应会让画布每秒多几百 KB 的白流量。Kotlin 那句 SQL 也只有
   *    `SELECT content`。
   * 2. **`kind='API'` + `deleted=0`**：接口是「当前租户的活资产」，归档行不能靠
   *    这条端点复活；图元/画面即使 code 相同也不该被当成接口返回。
   * 3. **找不到回 `null`**，由 service 翻成那一句 404。仓库不抛业务错误（与
   *    `archivedAssetOf` 同一处置）：一句 404 的文案属于协议，属于 service。
   *
   * 不加聚合锁 —— Kotlin 那里就是 `database.transaction { rows(...) }`，没有
   * `lockAggregate`；这条端点会被反复轮询，加锁会把一次纯读变成排队。
   */
  async apiContentOf(
    session: AssetSession,
    tenantId: string,
    code: string,
  ): Promise<Record<string, unknown> | null> {
    const rows = await this.db
      .queriesIn<{ readonly content?: unknown }>(session.session, ASSET_MODEL, ['content'])
      .list({
        filters: [
          { kind: 'equals', property: 'tenantId', value: tenantId },
          { kind: 'equals', property: 'kind', value: 'API' },
          { kind: 'equals', property: 'code', value: code },
          { kind: 'equals', property: 'deleted', value: 0 },
        ],
      })
    const row = rows[0]
    if (row === undefined) return null
    return objectOf(row.content)
  }

  /**
   * 本租户**已占用**的接口标识与名称（`POST /default-apis` 的判据）。
   *
   * 两个刻意的选择：
   *
   * 1. **不过滤 `deleted`**：Kotlin 那一句是
   *    `SELECT code,name FROM iot_scada_asset WHERE tenant_id=? AND kind='API'`
   *    —— 回收站里的接口也算「占用」。少了这一条，一次初始化就会把用户特意归档的
   *    内置声明**复活**成新行，而用户以为它已经被删掉了。
   * 2. **`code` 与 `name` 两个集合分别判**：Kotlin 用
   *    `asset.code !in occupiedCodes && asset.name !in occupiedNames`，两个集合
   *    不交叉。改成「成对判」会让 `code` 相同但 `name` 不同的一条被重复插入
   *    （接口没有唯一索引兜底，于是库里真会出现两条同 code 的活行）。
   *
   * 只投影两列且不排序：调用方把它们装进两个 `Set`，序不参与任何判定。
   */
  async occupiedApisOf(
    session: AssetSession,
    tenantId: string,
  ): Promise<{ readonly codes: ReadonlySet<string>; readonly names: ReadonlySet<string> }> {
    const rows = await this.db
      .queriesIn<{ readonly code?: unknown; readonly name?: unknown }>(
        session.session,
        ASSET_MODEL,
        ['code', 'name'],
      )
      .list({
        filters: [
          { kind: 'equals', property: 'tenantId', value: tenantId },
          { kind: 'equals', property: 'kind', value: 'API' },
        ],
      })
    return {
      codes: new Set(rows.map((row) => textOf(row.code))),
      names: new Set(rows.map((row) => textOf(row.name))),
    }
  }

  /**
   * 全局图元目录（`kind='SYMBOL' AND deleted=0 ORDER BY name,id`）。
   *
   * 同标识重复 → 409。这道判定不是防呆：`uk_iot_scada_global_symbol_code` 是
   * `(code) WHERE kind='SYMBOL' AND deleted=0` 的全局唯一索引，而历史迁移
   * （`V20261113` 那批）在**加索引之前**可能已经种进重复行。真出现时，
   * 任何一次读都会撞同一个判定，所以它的文案要能指向「运行迁移预检」而不是
   * 一句泛泛的冲突 —— 用户看到它才知道该找谁。
   */
  async symbols(session: AssetSession): Promise<ScadaAssetView[]> {
    const rows = await this.db
      .queriesIn<AssetRow>(session.session, ASSET_MODEL, ASSET_PROPERTIES)
      .list({
        filters: [
          { kind: 'equals', property: 'kind', value: 'SYMBOL' },
          { kind: 'equals', property: 'deleted', value: 0 },
        ],
        orders: [
          { property: 'name', direction: 'asc' },
          { property: 'id', direction: 'asc' },
        ],
      })
    const assets = rows.map(assetOf)
    const counts = new Map<string, number>()
    for (const asset of assets) {
      counts.set(asset.code, (counts.get(asset.code) ?? 0) + 1)
    }
    const duplicates = [...counts.entries()].filter(([, size]) => size > 1).map(([code]) => code)
    if (duplicates.length > 0) {
      throw platformError(
        'conflict',
        `全局图元迁移存在同标识冲突，请运行迁移预检：${duplicates.sort().join(',')}`,
      )
    }
    return assets
  }

  /**
   * **全部**未归档资产，不按租户过滤。
   *
   * 只在删图元时用（Kotlin `DELETE /symbols` 分支的
   * `SELECT * FROM iot_scada_asset WHERE deleted=0`）：图元是全局的，任何租户的
   * 任何画面都可能引用它，所以「还有没有人在用」必须看全库。
   *
   * 这条查询会扫出全部资产的内容（含图纸），是本包唯一一次全表读 ——
   * 代价换的是判据完整：按租户过滤会让「别的租户还在用」的图元被删掉，
   * 而那群人的画面会静默画不出来。
   */
  async allLiveAssets(session: AssetSession): Promise<ScadaAssetView[]> {
    const rows = await this.db
      .queriesIn<AssetRow>(session.session, ASSET_MODEL, ASSET_PROPERTIES)
      .list({ filters: [{ kind: 'equals', property: 'deleted', value: 0 }] })
    return rows.map(assetOf)
  }

  /**
   * 回收站里某一类型的一页（`GET /archived`）。
   *
   * 与 Kotlin `archived()` 的两条 SQL 等值，但**不照抄那句 `OR`**：
   *
   * ```sql
   * WHERE (kind='SYMBOL' OR tenant_id=?) AND kind=? AND deleted=1
   * ```
   *
   * 拆分之后是两支：
   *
   * | 分支 | 判据 |
   * | --- | --- |
   * | `kind='SYMBOL'` | `kind='SYMBOL' AND deleted=1`（**不**按租户过滤） |
   * | 其余 | `tenant_id=? AND kind=? AND deleted=1` |
   *
   * 两支与那句 `OR` 逐行等价，理由是 `kind=?` 那一半先把类型钉死了：当
   * `?='SYMBOL'` 时第一个析取项恒真（租户条件被 `OR` 吃掉），当 `?<>'SYMBOL'`
   * 时第一个析取项恒假（只剩租户条件）。既然等价，就别写那句 `OR` —— 它的症状是
   * 「传 `null` 让 `tenant_id=?` 恒不成立」这种依赖三值逻辑的技巧，而三值逻辑
   * 在两种方言上还有 `null` 与 `NULL` 的写法差异。拆成两支之后，每支都是一个
   * 普通的等值过滤，可以走 `queriesIn()` 的端口而不是裸 SQL。
   *
   * 用端口而不是裸 SQL 的第二个理由：`id` / `revision` 是 `bigint`，端口会按
   * 描述符自动 `cast(… as text)`。手写 `SELECT id,revision …` 会把 19 位雪花号
   * 交给驱动的 double —— 实测 `681511170000000061` 读成 `681511170000000000`，
   * 而那正是「点恢复之后报『已归档的资产不存在』」的形状。
   *
   * `total` 用 `count()` 而不是数 `list.length`：`list` 是分页后的，前端靠 `total`
   * 算总页数。两条查询各自取自己的快照（PG 默认 READ COMMITTED）——「两次读之间
   * 有人删了一条」只会让总页数多一页，而那比加事务/加锁便宜得多（Kotlin 用的也是
   * `database.read`，不是 `transaction`）。
   *
   * 排序 `update_time DESC, id DESC`：`update_time` 是归档时刻。只按 `id DESC`
   * 排会变成「编号大的在前」，而雪花号与时间**不是**严格同序（同一毫秒内按
   * worker 编号分批），于是刚删的那条可能排在第二页。这条 `order by` 由端口拼成
   * `order by t."update_time"`（带表名限定，不排投影别名）。
   *
   * 投影只要五列：回收站只列身份，`content` 是几百 KB 的图纸 JSON，一页 100 条
   * 会让一次列表请求变成几十 MB 的响应。
   */
  async archivedPage(
    session: AssetSession,
    kind: string,
    tenantId: string | null,
    pageNo: number,
    pageSize: number,
  ): Promise<ScadaArchivedAssetPage> {
    // 图元是全局目录（`tenant_id=0`）：按当前租户过滤会让一个租户看不到别的租户
    // 归档的图元，而恢复它会影响所有租户。「谁删的」必须人人可见。
    const filters = kind === 'SYMBOL'
      ? [
        { kind: 'equals' as const, property: 'kind', value: kind },
        { kind: 'equals' as const, property: 'deleted', value: 1 },
      ]
      : [
        { kind: 'equals' as const, property: 'tenantId', value: tenantId ?? 0 },
        { kind: 'equals' as const, property: 'kind', value: kind },
        { kind: 'equals' as const, property: 'deleted', value: 1 },
      ]
    const orders = [
      { property: 'updateTime', direction: 'desc' as const },
      { property: 'id', direction: 'desc' as const },
    ]
    const port = this.db.queriesIn<ArchivedRow>(session.session, ASSET_MODEL, ARCHIVED_PROPERTIES)
    const total = await port.count({ filters })
    if (total === 0) {
      return { list: [], total: 0 }
    }
    const rows = await port.range({
      filters,
      orders,
      limit: pageSize,
      offset: (pageNo - 1) * pageSize,
    })
    return {
      list: rows.map((row) => ({
        id: textOf(row.id),
        code: textOf(row.code),
        name: textOf(row.name),
        kind: textOf(row.kind),
        revision: textOf(row.revision),
      })),
      total,
    }
  }

  /**
   * 变更历史一页（`GET /changes`）。
   *
   * ## 与 Kotlin 那句 `OR` 的等价拆分
   *
   * Kotlin 的 WHERE 是：
   *
   * ```sql
   * ((kind='SYMBOL' AND ?) OR (kind<>'SYMBOL' AND tenant_id=?))
   *   AND (CAST(? AS BIGINT) IS NULL OR asset_id=?)
   * ```
   *
   * 第一个 `?` 是 `canWriteSymbols()`（布尔），第二个是租户号（图元那一支传
   * `null`）。拆成两支之后与 `/archived` 同一套理由：`kind='SYMBOL'` 与
   * `kind<>'SYMBOL'` 互斥且穷尽，两支的 OR 恒等于原句，而拆完每支都是普通的
   * 等值过滤 —— 可以走 `queriesIn()` 端口而不是裸 SQL。
   *
   * | 分支 | 判据 |
   * | --- | --- |
   * | `includeSymbols` | `kind='SYMBOL'`（**不**按租户过滤：图元是全局目录） |
   * | 其余 | `kind<>'SYMBOL' AND tenant_id=?` |
   *
   * ## 第二个括弧：`assetId` 为空时不加条件
   *
   * Kotlin 用 `CAST(? AS BIGINT) IS NULL OR asset_id=?` 表达「可选过滤」。TS 侧
   * 直接按 `assetId === null` 决定加不加这条 —— 二者逐行等价（`assetId` 为空时
   * 那个析取项恒真，非空时恒假），而「不加一条判据」比「加一条恒真的判据」更容易
   * 让读的人确认范围。**这一步不能改成「传空串按空串过滤」**：`assetId` 缺省是
   * 「整个租户」，不是「不匹配任何行」。
   *
   * ## `restorable` 是**算**出来的
   *
   * 它等于 `content_snapshot IS NOT NULL`。这一列是几百 KB 的资产原文，历史列表
   * 一条都用不到 —— 所以投影里不含它，改用 {@link notNullFlagOf} 的 `CASE WHEN`
   * 计算列。读出来再判空会让「一页 100 条」变成一次几十 MB 的内存峰值。
   */
  async changesPage(
    session: AssetSession,
    kind: 'tenant' | 'symbols',
    tenantId: string | null,
    assetId: string | null,
    pageNo: number,
    pageSize: number,
  ): Promise<ScadaAssetChangePage> {
    // 图元那一支不按租户过滤（见上表第二行）。
    const filters: FieldFilter[] = kind === 'symbols'
      ? [{ kind: 'equals', property: 'kind', value: 'SYMBOL' }]
      : [
        { kind: 'notEquals', property: 'kind', value: 'SYMBOL' },
        { kind: 'equals', property: 'tenantId', value: tenantId ?? 0 },
      ]
    if (assetId !== null) {
      filters.push({ kind: 'equals', property: 'assetId', value: assetId })
    }
    const orders = [
      { property: 'changedAt', direction: 'desc' as const },
      { property: 'id', direction: 'desc' as const },
    ]
    const port = this.db.queriesIn<ChangeRow>(session.session, CHANGE_MODEL, CHANGE_PROPERTIES)
    const total = await port.count({ filters })
    if (total === 0) {
      return { list: [], total: 0 }
    }
    const rows = await port.range({
      filters,
      orders,
      computed: { restorable: notNullFlagOf('contentSnapshot') },
      limit: pageSize,
      offset: (pageNo - 1) * pageSize,
    })
    return { list: rows.map(changeOf), total }
  }

  /**
   * 某一版历史的内容快照（`GET /changes/{changeId}`）。
   *
   * 两个条件**都**要带：只按 `changeId` 取会让跨租户的人拿到别人资产的原文
   * （雪花号在响应里出现过，猜不出来但会泄漏 —— 而这条端点是唯一返回原文的读面）。
   * 取不到回 `null`，由 service 折成 404「资产历史版本不存在」。
   *
   * 没有快照的历史行（`content_snapshot IS NULL`，两张补列之前的旧行）**不**在这里
   * 判 409：那一句「该历史记录没有内容快照，无法恢复」是 service 的判据，
   * 因为它要区分「行不存在」（404）与「行在但没快照」（409），而仓库只回答「取到了什么」。
   */
  async versionOf(
    session: AssetSession,
    kind: 'tenant' | 'symbols',
    tenantId: string | null,
    assetId: string,
    changeId: string,
  ): Promise<ChangeRow | null> {
    const filters: FieldFilter[] = [
      { kind: 'equals', property: 'id', value: changeId },
      { kind: 'equals', property: 'assetId', value: assetId },
    ]
    if (kind === 'symbols') {
      filters.push({ kind: 'equals', property: 'kind', value: 'SYMBOL' })
    } else {
      filters.push({ kind: 'notEquals', property: 'kind', value: 'SYMBOL' })
      filters.push({ kind: 'equals', property: 'tenantId', value: tenantId ?? 0 })
    }
    const rows = await this.db
      .queriesIn<ChangeRow>(session.session, CHANGE_MODEL, VERSION_PROPERTIES)
      .list({ filters })
    return rows[0] ?? null
  }

  /**
   * 归档一个资产（`deleted=1` + `revision+1` + `update_time`）。
   *
   * 修订自增写在 SQL 里而不是「读出来 +1 再写」：两个并发删除都读到 3 时，
   * 后写的那个会把 4 覆盖成 4 —— 变更历史里于是有两条 `revision=4` 的 DELETE，
   * 而资产其实只被删了一次（另一次应当 409）。`archive()` 的 `revision` 由
   * 调用方给（它要写进历史行），所以这里回读一次真实修订没有意义：
   * 调用方给的值就是「existing.revision + 1」，与自增结果必然相等。
   */
  async archiveAsset(session: AssetSession, assetId: string): Promise<void> {
    const id = session.placeholder(1)
    await namedResultOf(await session.session.sql.rawSql(
      `UPDATE iot_scada_asset SET deleted=1,revision=revision+1,update_time=${this.nowSql(session)}`
      + ` WHERE id=${id}`,
      [assetId],
    ))
  }

  /**
   * 推进聚合修订（Kotlin `advance()`）。
   *
   * `next_run_at=0` + `run_token=NULL` + `lease_until=0` 三列一起清：资产库变了，
   * 上一轮采集的「下次运行时间 / 租约」就不再可信 —— 不清的话运行态会按旧配置
   * 再跑一轮，读到的是刚被删掉的位号。
   *
   * **只按 `tenant_id` 更新**，不回读、不判命中行数：Kotlin 就是一句裸 `UPDATE`。
   * 状态行由 `lockedState()` 里的 `INSERT … ON CONFLICT DO NOTHING` 保证存在。
   */
  async advance(session: AssetSession, tenantId: string): Promise<void> {
    const tenant = session.placeholder(1)
    await namedResultOf(await session.session.sql.rawSql(
      `UPDATE iot_scada_state SET revision=revision+1,next_run_at=0,run_token=NULL,lease_until=0`
      + ` WHERE tenant_id=${tenant}`,
      [tenantId],
    ))
  }

  /**
   * 本租户**可用**的设备标识集合（Kotlin `readDevices()`，`ScadaAssetStore.kt:750`）。
   *
   * 为什么是「设备 ⋈ 节点」两句表而不是一句 `iot_device`：设备是否「已装配」记在
   * `iot_node` 上（`source_type='iot_device' AND source_id=d.id`），而装配节点的
   * `archived` 才是「这台设备还在不在树上」的真相。只查 `iot_device.deleted=0`
   * 会放过一台**已从装配树上摘下**的设备，于是点表能把位号绑到一台界面上根本
   * 看不到的设备上 —— 那条位号随后永远 BAD。
   *
   * `tenant_id IS NULL` 的那一支是**平台级设备**：它们没有租户归属，所有租户
   * 都能引用（与 Kotlin 的括号同形）。去掉这个括号会让平台设备在所有租户里
   * 变成「不属于当前租户」，点表导入全线报错。
   *
   * 返回值是**字符串集合**：`id` 在 PG 上是 BIGINT（`pg` 交回字符串）、在 sql.js
   * 上是 INTEGER（交回 number），而点表里的设备列永远是文本 —— 统一成字符串
   * 才比得上（与 Kotlin `it.getLong(1).toString()` 同一处置）。
   *
   * 走裸 SQL 而不是 `queriesIn()`：本包没有 `IotDevice` / `IotNode` 的模型描述符
   * （它们属于 `iot-device` / `iot-assembly` 两个功能包），为一次两表 JOIN 去
   * 声明实体等于把别的功能包的表结构复制一份。
   */
  async deviceIdsOf(session: AssetSession, tenantId: string): Promise<Set<string>> {
    const tenant = session.placeholder(1)
    const result = await namedResultOf<{ id: unknown }>(await session.session.sql.rawSql(
      `SELECT CAST(d.id AS TEXT) AS id FROM iot_device d JOIN iot_node n ON n.source_type='iot_device' AND n.source_id=d.id`
      + ` WHERE d.deleted=0 AND n.archived=false AND (n.tenant_id IS NULL OR n.tenant_id=${tenant})`,
      [tenantId],
    ))
    return new Set(result.rows.map((row) => String(row.id)))
  }

  /**
   * 聚合锁：PostgreSQL 上取事务级 advisory lock，SQLite 上跳过。
   *
   * 键的两种形状照抄 Kotlin：`iot.scada:symbols`（全局图元目录）与
   * `iot.scada:<tenant>`（某租户的资产库）。顺序也照抄 —— 先图元后租户，
   * 与 `lockedState()` 里的两句次序一致；反过来会让两个并发事务互相等对方
   * （A 持租户锁等图元锁、B 持图元锁等租户锁）。
   *
   * `hashtextextended(key, 0)` 把文本映射成 bigint（PG 14+ 才有；本仓的生产
   * 是 PG 15，实测可用）。用 `?` 传键而不是拼进 SQL：键里有租户号，拼接会让
   * 「租户号来自请求」变成一次注入面。
   */
  async lockAggregate(session: AssetSession, key: string): Promise<void> {
    // 只有 PostgreSQL 有 advisory lock；SQLite 单连接单实例靠事务串行。
    // 其余方言（`Dialect` 是上游的完整联合）没有实现：`pg_advisory_xact_lock`
    // 在 MySQL / Oracle 上不存在，发过去只会是一句语法错，所以显式拒绝。
    switch (session.dialect) {
      case 'postgres':
        break
      case 'sqlite':
        return
      default:
        throw new Error(`SCADA 资产：方言 ${JSON.stringify(session.dialect)} 没有聚合锁实现`)
    }
    await namedResultOf(await session.session.sql.rawSql(
      `SELECT pg_advisory_xact_lock(hashtextextended(${session.placeholder(1)},0))`,
      [key],
    ))
  }

  /**
   * 一条**已归档**资产（`POST /restore-resource` 的第二步）。
   *
   * 与 Kotlin 那句 SQL 等值：
   *
   * ```sql
   * SELECT * FROM iot_scada_asset WHERE id=?
   *   AND (kind='SYMBOL' OR tenant_id=?)
   *   AND deleted=1
   *   AND kind IN ('SCREEN','VARIABLE','FUNCTION','SCRIPT','FLOW','SYMBOL','CONTROL_LOGIC','API')
   * ```
   *
   * 按 {@link archivedPage} 同一套理由拆成两支而不是照抄那句 `OR`：`kind='SYMBOL'`
   * 与 `kind IN (其余七个)` 互斥且穷尽，拆完每支都是普通等值过滤。
   *
   * **两支不是「按租户过滤」**：`kind='SYMBOL'` 那一支**不带** `tenant_id`。全局图元的
   * `tenant_id` 是 `0`，带上本租户号会让它永远查不到 —— 而「非图元支也能捞到全局
   * 图元」是至关重要的：那条路径要把它交给 `requireWritableSymbolCode()`，
   * 内置图元的归档行才不会被复活。
   *
   * 取不到回 `null`，由 service 折成 404「已归档的资产不存在」—— 那一句**不区分**
   * 「没有这一行」「在别的租户」「kind 不在八个里」，三者合成一个回答是为了不给
   * 「这个 id 存在吗」的探测口。
   *
   * 这条要读 `content`：恢复要用它的**归档前内容**原样回写，而回收站列表只给身份。
   */
  async archivedAssetOf(
    session: AssetSession,
    symbolsOnly: boolean,
    tenantId: string | null,
    assetId: string,
  ): Promise<ScadaAssetView | null> {
    const port = this.db.queriesIn<AssetRow>(session.session, ASSET_MODEL, ASSET_PROPERTIES)
    const base: FieldFilter[] = [
      { kind: 'equals', property: 'id', value: assetId },
      { kind: 'equals', property: 'deleted', value: 1 },
    ]
    if (symbolsOnly) {
      const rows = await port.list({
        filters: [{ kind: 'equals', property: 'kind', value: 'SYMBOL' }, ...base],
      })
      return rows[0] === undefined ? null : assetOf(rows[0])
    }
    // 非图元支的 `(kind='SYMBOL' OR tenant_id=?)` **不能**改写成
    // `tenant_id=? AND kind IN (…)`：全局图元的 `tenant_id` 是 `0`，那一条会
    // 永远查不到 —— 而它正是「内置图元在非图元支也要被 `requireWritableSymbolCode`
    // 挡住」这条判据的**唯一**入口（没有这一支，那些归档行根本不可能被捞到）。
    //
    // `FieldFilter` 没有析取（`OR`），所以照 {@link archivedPage} 同一套理由拆成
    // 两句、按 Kotlin 的次序合并：先 `kind='SYMBOL'`（不分租户），再本租户的其余七个。
    // 两句互斥（前者 `kind='SYMBOL'`、后者 `kind<>'SYMBOL'` 的显式集合），所以
    // 「先取到的那条」就是 Kotlin 的 `singleOrNull()` 的唯一答案。
    const symbols = await port.list({
      filters: [{ kind: 'equals', property: 'kind', value: 'SYMBOL' }, ...base],
    })
    if (symbols[0] !== undefined) {
      return assetOf(symbols[0])
    }
    const scoped = await port.list({
      filters: [
        { kind: 'equals', property: 'tenantId', value: tenantId ?? 0 },
        {
          kind: 'oneOf',
          property: 'kind',
          value: ARCHIVABLE_ASSET_KINDS.filter((kind) => kind !== 'SYMBOL'),
        },
        ...base,
      ],
    })
    return scoped[0] === undefined ? null : assetOf(scoped[0])
  }

  /**
   * 一条图元在**某个修订**上的定义（`verifySnapshotVersion` 的取数面）。
   *
   * 两处来源，**次序**是语义：
   *
   * | 先 | 后 |
   * | --- | --- |
   * | `iot_scada_asset` 里 id+revision 命中的活行 | `iot_scada_asset_change` 里同一对 id+revision 的快照 |
   *
   * 先查活行是因为「当前版本」的快照是常态；历史版本的快照（画面里内联的旧定义）
   * 才回落到变更历史。反过来会让每次保存都对历史表做一次全表扫描级的查询。
   *
   * `kind='SYMBOL'` 两个条件都带：不带的话，「同号的非图元资产」也能满足
   * id+revision，而它的内容与图元快照一定不一致 —— 报出来的会是
   * 「内容与真实资产版本不一致」而不是更准的「版本不存在」。
   *
   * 取不到回 `null`，由 service 折成 400「图元快照版本不存在：<code>」。
   */
  async symbolVersionOf(
    session: AssetSession,
    assetId: string,
    revision: string,
  ): Promise<{ readonly code: string; readonly name: string; readonly content: Record<string, unknown> } | null> {
    const at = (index: number): string => session.placeholder(index)
    const live = await namedResultOf<{ code: unknown; name: unknown; content: unknown }>(await session.session.sql.rawSql(
      'SELECT code,name,content FROM iot_scada_asset'
      + ` WHERE id=${at(1)} AND revision=${at(2)} AND kind='SYMBOL'`,
      [assetId, revision],
    ))
    const liveRow = live.rows[0]
    if (liveRow !== undefined) {
      return {
        code: textOf(liveRow.code),
        name: textOf(liveRow.name),
        content: objectOf(liveRow.content),
      }
    }
    const archived = await namedResultOf<{ code: unknown; name: unknown; contentSnapshot: unknown }>(await session.session.sql.rawSql(
      'SELECT code,name,content_snapshot FROM iot_scada_asset_change'
      + ` WHERE asset_id=${at(1)} AND revision=${at(2)} AND kind='SYMBOL' AND content_snapshot IS NOT NULL`,
      [assetId, revision],
    ))
    const archivedRow = archived.rows[0]
    if (archivedRow === undefined) {
      return null
    }
    return {
      code: textOf(archivedRow.code),
      name: textOf(archivedRow.name),
      content: objectOf(archivedRow.contentSnapshot),
    }
  }

  /**
   * 恢复一条归档资产（`UPDATE … SET deleted=0, revision=revision+1, update_time=…`）。
   *
   * 修订自增同样写在 SQL 里（与 {@link archiveAsset} 同一条理由）：调用方算出的
   * `revision + 1` 只用于写入变更历史，两边的值必须由同一句话决定。
   *
   * **不回读、不判命中行数**：调用方已经在本事务里锁到了同一行（`deleted=1`
   * 那条 `SELECT`），它要么被这次 UPDATE 命中、要么被并发恢复抢先 ——
   * 后者会在乐观锁那一关就 409（`requireRevision` 比的是它读到的
   * `archived.revision`，而抢先的那个已经把它加过一了）。
   */
  async restoreAsset(session: AssetSession, assetId: string): Promise<void> {
    const id = session.placeholder(1)
    await namedResultOf(await session.session.sql.rawSql(
      `UPDATE iot_scada_asset SET deleted=0,revision=revision+1,update_time=${this.nowSql(session)}`
      + ` WHERE id=${id}`,
      [assetId],
    ))
  }

  /**
   * 新建一条资产（`INSERT INTO iot_scada_asset …`，修订为库侧默认的 1）。
   *
   * 走 `namedResultOf(await session.session.sql.rawSql())` 而不是 `insertsIn().values()`：`content` 是 JSON 列，
   * PostgreSQL 上要 `?::jsonb` 才能从文本参数落进 `jsonb`，而 `InsertPort`
   * 只做占位符绑定（没有「让列参与表达式」的位置）。`create_time` 同理 ——
   * 它必须由库侧 `DEFAULT` 填，不能让进程时钟参与。
   *
   * `tenant_id` 由图元与非图元分叉：图元是全局目录（`0`），与 Kotlin
   * `if (kind == "SYMBOL") 0L else tenant()` 一致。
   */
  async insertAsset(
    session: AssetSession,
    asset: {
      readonly id: string
      readonly tenantId: string
      readonly code: string
      readonly name: string
      readonly kind: string
      readonly content: string
    },
  ): Promise<void> {
    const at = (index: number): string => session.placeholder(index)
    await namedResultOf(await session.session.sql.rawSql(
      'INSERT INTO iot_scada_asset(id,tenant_id,code,name,kind,content)'
      + ` VALUES (${at(1)},${at(2)},${at(3)},${at(4)},${at(5)},${this.jsonParam(session, 6)})`,
      [asset.id, asset.tenantId, asset.code, asset.name, asset.kind, asset.content],
    ))
  }

  /**
   * 改写一条资产的名称与内容（`UPDATE … SET name=?,content=?,revision=revision+1`）。
   *
   * 与 Kotlin `persist()` 的第二支逐列一致。`code` / `kind` 不在 SET 里：Kotlin 在
   * 更早的一步就拒掉了「改标识或改类型」（`资产标识与类型不可修改；名称可以修改`），
   * 在这里再写一遍只会让那句话的边界变得含糊。
   */
  async updateAsset(
    session: AssetSession,
    asset: {
      readonly id: string
      readonly name: string
      readonly content: string
    },
  ): Promise<void> {
    const at = (index: number): string => session.placeholder(index)
    await namedResultOf(await session.session.sql.rawSql(
      `UPDATE iot_scada_asset SET name=${at(1)},content=${this.jsonParam(session, 2)},`
      + `revision=revision+1,update_time=${this.nowSql(session)} WHERE id=${at(3)}`,
      [asset.name, asset.content, asset.id],
    ))
  }

  /**
   * 改写租户的 `layout`（`POST /restore-resource` 恢复画面后补写视图与导航）。
   *
   * 也是 JSON 列，同样要方言分叉。`revision` **不动**：布局是运行态视图的
   * 派生数据（`views` / `navigation` 由资产推导），推进聚合修订会让运行态
   * 白重算一轮，而它读到的资产并没有变。
   */
  async updateLayout(session: AssetSession, tenantId: string, layout: string): Promise<void> {
    const at = (index: number): string => session.placeholder(index)
    await namedResultOf(await session.session.sql.rawSql(
      `UPDATE iot_scada_state SET layout=${this.jsonParam(session, 1)} WHERE tenant_id=${at(2)}`,
      [layout, tenantId],
    ))
  }

  /**
   * 改写 `layout` **并**推进聚合修订（`PUT /drawings` 的最后一句）。
   *
   * 与 {@link updateLayout} 的差别只有一处，但那一处正是这条端点的语义：
   * 画面整批保存改的是**资产内容**，运行态必须重算，所以 `revision` 要自增；
   * 而 `POST /restore-resource` 补写 `layout` 时资产行没有变（只把归档行拉回来，
   * 那件事自己已经推进过一次修订），再自增会让所有画布收到一次假冲突。
   *
   * 三列一起清（`next_run_at` / `run_token` / `lease_until`）与 `advance()` 同一理由：
   * 资产库变了，上一轮采集的租约就不再可信。**不复用 `advance()`** 是因为它分成
   * 两句发的话，`layout` 与 `revision+1` 之间会有一个可被读到的中间态 ——
   * 一次 `GET /state` 撞上它就会拿到「新布局 + 旧修订」或反过来。
   *
   * JSON 列照样走 {@link jsonParam}（PG 要 `?::jsonb`）。
   */
  async updateStateLayoutAndAdvance(
    session: AssetSession,
    tenantId: string,
    layout: string,
  ): Promise<void> {
    const at = (index: number): string => session.placeholder(index)
    await namedResultOf(await session.session.sql.rawSql(
      `UPDATE iot_scada_state SET layout=${this.jsonParam(session, 1)},revision=revision+1,`
      + `next_run_at=0,run_token=NULL,lease_until=0 WHERE tenant_id=${at(2)}`,
      [layout, tenantId],
    ))
  }

  /** JSON 列的占位符：PostgreSQL 要 `?::jsonb`，sql.js 是裸 `?`。 */
  private jsonParam(session: AssetSession, index: number): string {
    switch (session.dialect) {
      case 'sqlite':
        return session.placeholder(index)
      case 'postgres':
        return `${session.placeholder(index)}::jsonb`
      default:
        throw new Error(`SCADA 资产：方言 ${JSON.stringify(session.dialect)} 没有 JSON 占位符`)
    }
  }

  /** `nowSql` 的等价物：sqlite 按毫秒、PG 用 `now()`（`AssemblySqlDialect.kt:13`）。 */
  private nowSql(session: AssetSession): string {
    switch (session.dialect) {
      case 'sqlite':
        return "(unixepoch('subsec') * 1000)"
      case 'postgres':
        return 'now()'
      default:
        throw new Error(`SCADA 资产：方言 ${JSON.stringify(session.dialect)} 没有当前时间表达式`)
    }
  }
}

/** 一行资产 → 视图。`content` 是 JSON 列，两种方言两种形状（见 `objectOf`）。 */
function assetOf(row: AssetRow): ScadaAssetView {
  return {
    id: textOf(row.id),
    code: textOf(row.code),
    name: textOf(row.name),
    kind: textOf(row.kind),
    revision: textOf(row.revision),
    content: objectOf(row.content),
  }
}

/**
 * 变更历史的一行 → 协议形状。
 *
 * 三处归一都不是多余的：
 *
 * - `operatorId` 与 `contentBytes` 缺省时**省略**而不是给 `null`：Kotlin 的这两个
 *   属性是 `String?` / `Int?`，Jackson 序列化 `null` 会写 `"operatorId": null`。
 *   两者在前端都是 `xs == null` 判断，用户可见行为相同；这里选「省略」是因为
 *   本包的 `ScadaAssetView` 等既有契约同样是省略风格，同一条响应里混两种会让人
 *   以为某处漏了字段。
 * - `changedAt` 走 `dateTimeText()`：PG 上 `TIMESTAMP` 是 `Date`（按**本地时区**
 *   解释无时区字面量，实测 `2026-03-04 05:06:07` 读回 `Date` 后 local getters 正是
 *   它），sql.js 上是 TEXT。两者都要落到 `yyyy-MM-dd HH:mm:ss` —— 前端
 *   `stamp()` 只做 `replace('T',' ').slice(0,19)`，给它 ISO 串会显示 UTC 时间
 *   （差 8 小时）。`dateTimeText()` 是日志包已在 182 验收过的同一份判据。
 * - `restorable` 是 `CASE WHEN` 计算列回的 0/1，`Number(...) === 1` 归一。
 */
function changeOf(row: ChangeRow): ScadaAssetChange {
  const operatorId = optionalTextOf(row.operatorId)
  const digest = optionalTextOf(row.digest)
  const contentBytes = optionalIntOf(row.contentBytes)
  return {
    id: textOf(row.id),
    assetId: textOf(row.assetId),
    code: textOf(row.code),
    name: textOf(row.name),
    kind: textOf(row.kind),
    action: textOf(row.action),
    revision: textOf(row.revision),
    ...(operatorId === undefined ? {} : { operatorId }),
    changedAt: dateTimeText(row.changedAt) ?? '',
    ...(digest === undefined ? {} : { digest }),
    ...(contentBytes === undefined ? {} : { contentBytes }),
    restorable: Number(row.restorable ?? 0) === 1,
  }
}

/**
 * 一条历史行 → 版本内容（`GET /changes/{changeId}`）。
 *
 * `contentSnapshot` 走 `objectOf()`：PG 上是 `jsonb` 已是对象，sql.js 上是 TEXT。
 * 解析失败回 `{}` 与资产读取同一口径 —— 但这里**不**静默兜底，调用方（service）
 * 已经把「没有快照」判成 409，能走到这里的快照必然是写进去的那一份。
 */
export function versionOfRow(row: ChangeRow): ScadaAssetVersion {
  return {
    changeId: textOf(row.id),
    assetId: textOf(row.assetId),
    code: textOf(row.code),
    name: textOf(row.name),
    kind: textOf(row.kind),
    revision: textOf(row.revision),
    content: objectOf(row.contentSnapshot),
  }
}

/**
 * JSON 列：字符串要 `parse`，已是对象直接用。
 *
 * | 方言 | 读回的类型 |
 * | --- | --- |
 * | PostgreSQL（`jsonb`） | 对象（`pg` 已解析） |
 * | sql.js（`TEXT`） | 字符串 |
 *
 * 解析失败回 `{}` 而不是抛：`content` 是 `NOT NULL` 且由本仓自己写，
 * 读不出来说明数据坏了 —— 但把整个状态打成 500 会让一屏资产全部不可见，
 * 而那一行本来也只是「画不出来」。响应里保留它的身份（id/code/kind），
 * 前端能显示一个空图元并提示，比整页崩掉接近真相。
 */
function objectOf(value: unknown): Record<string, unknown> {
  if (value === null || value === undefined) return {}
  if (typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>
  }
  if (typeof value !== 'string') return {}
  try {
    const parsed: unknown = JSON.parse(value)
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {}
  } catch {
    return {}
  }
}

/** 非空文本列：`null` 兜底成空串（口径见 `@zjarlin/scalar-kit` 的 `textOf`）。 */
const textOf = textOfOf

/**
 * 可空文本列：`null` / `undefined` 时给 `undefined`（调用方据此省略键）。
 *
 * 与 {@link textOf} 分开而不是「给它一个默认值」：这两个助手在同一个响应里服务
 * 两种语义 —— 必填列（`code` / `kind`）缺值说明数据坏了，兜空串继续渲染；
 * 可空列（`operatorId` / `digest`）缺值是**正常状态**（系统任务写入、旧迁移行）。
 * 合成一个助手会让「审计里 operator 变成空串」看起来像真的有一个空用户。
 */
const optionalTextOf = optionalTextOrUndefined

/**
 * 可空整数列（`content_bytes` 是 `INTEGER`）。
 *
 * `Number.isFinite` 而不是 `Number.isInteger`：`pg` 的 int4 回 `number`、
 * sql.js 回 `number`，两者都已被驱动转成 JS number，再判一次整数没有额外信息；
 * 而 `Number('')` 是 `0`（会伪造出一个「0 字节的快照」），所以先用 `typeof` 挡住。
 */
function optionalIntOf(value: unknown): number | undefined {
  if (value === null || value === undefined) return undefined
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined
  return value
}
