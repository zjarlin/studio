/**
 * 发布页与图元的持久化（ts-grm）。
 *
 * ## 编号列的精度靠**描述符**而不是手写 CAST
 *
 * `iot_scada_page_release.revision` 与 `iot_scada_asset.id` 都是 `BIGINT`，
 * 而 sql.js 的驱动把它交成 JS `number`（double）。实测（本机 sql.js，
 * 空库 + 真实图元种子）：`SELECT id FROM iot_scada_asset` 回 42 行、只有 **1** 个
 * 不同的值（`681511170000003200`）—— 19 位雪花号在**离开 SQL 之前**就已经被舍成
 * 同一个 double，任何读取侧的 `String(...)` 都救不回来。
 *
 * 迁移前这里是每处投影手写 `CAST(revision AS TEXT)`；现在由
 * `tgm-ext` 的 `projectionOf()` 按**描述符**判断哪一列是 `bigint` 并自动 cast
 * （`entities.ts` 把它们声明成 `bigint`），所以本文件里一处 `cast`、一处列名都
 * 不出现 —— 属性名（驼峰）进，列名由连接的命名策略出。
 *
 * 只有 `payload` / `content`（JSON 列）**不** cast：它们不是数字，`CAST` 到 TEXT 在
 * PostgreSQL 上会把 `jsonb` 规范化（键序、空白都变），而发布快照的
 * 「按引用补齐后仍逐字节可复算」正是要去读的两件事。描述符把它们声明成
 * `varchar`，端口据此直投影（`tgm-ext/backend/query.ts` 只对 `bigint` 加 cast）。
 *
 * ## 排序按原始列，不按投影别名
 *
 * 两条端口都给投影起了与属性名同名的别名，而两种方言的 `ORDER BY` 都**优先解析
 * 输出别名**。所以 `selects()` / `queries()` 拼排序列时一律带表名限定
 * （`order by t."revision"`）—— 否则 `cast(revision as text)` 之后排的是**文本**，
 * 「最新一版」会变成字典序最大的那一版（99 > 105）。实测输出见
 * `tgm-ext/tests/select.test.ts` 的「排序按原始列」一组的注释。
 */
import { textOf as textOfOf } from '@zjarlin/scalar-kit/shared'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, placeholderOf, type Db, type OrmSession, namedResultOf } from '@zjarlin/tgm-ext/backend'
import { GLOBAL_TENANT_ID } from '../shared/index.ts'
import type {
  ScadaAssetView,
  ScadaPageCurrent,
  ScadaPageRelease,
  ScadaPageSummary,
} from '../shared/index.ts'

/**
 * 本包需要的 ts-grm 能力。
 *
 * 两张表走**两条不同的读端口**，原因是主键形状不同，不是风格选择：
 *
 * | 表 | 主键 | 端口 | 为什么 |
 * | --- | --- | --- | --- |
 * | `iot_scada_page_release` | 复合 `(tenant_id, code, revision)` | `selects()` / `selectsIn()` | `model()` 只收一个 `idKey`，复合主键**建不出模型**（`tgm-ext/model.ts` 实测抛错） |
 * | `iot_scada_asset` | 单 `id` | `queries()` | 有模型，且要 `oneOf` / `notEquals` / 多列排序 |
 *
 * `queries()` 的判据、投影、排序、限量都比 `selects()` 全；发布页那边只用到
 * 「等值 AND + 排序 + 限量」，`selects().list()` 刚好够 —— 而如果为了整齐把发布页
 * 也塞进 `queries()`，就得先给这张表造一个假主键，那条路会让写侧条件少一半
 * （`model.ts` 的报错原文：「静默改到别的行」）。
 *
 * ## 写侧为什么多收四个端口（R3.48 发布写侧）
 *
 * | 成员 | 用在 |
 * | --- | --- |
 * | `connection` 之外的会话入口 | 不开自己事务：见 {@link ScadaPageRepository.sessionOf} —— 锁、读、写必须在**资产库那一条**事务上 |
 * | `selectsIn` | 事务内取 `MAX(revision)`：走池上的 `selects()` 会读到另一个快照，于是 `nextRevision` 与 `append` 之间可以插进一版 |
 * | `connection` | 取事务连接的方言与占位符风格，并发 advisory lock 只在 PostgreSQL 上执行 |
 * | `queries` / `selects` | 池上的纯读（`read` / `history` / `resolve`），与事务无关 |
 * | `queriesIn` | 回滚补齐图元（`PageSession.symbolsOf`）：读图元与写快照必须同一会话 |
 *
 * **`insertsIn` 故意不在名单里**：发布写侧还要把列顺序与不可变快照的单条 INSERT
 * 固定在同一处，便于和 Kotlin 的发布事务逐句对照。所以
 * {@link ScadaPageRepository.appendRelease} 走 `namedResultOf(await this.session.sql.rawSql())`，与
 * `asset-repository.insertAsset()` 同一处置。
 */
export type ScadaAssetDbConnection = Pick<
  Db,
  'queries' | 'queriesIn' | 'selects' | 'selectsIn' | 'connection'
>

/**
 * 发布行与资产的**模型名**（`db.queries()` / `db.selects()` 的口径，不是表名）。
 *
 * 名字来自 `@zjarlin/entity-model` 的 `defineEntity` 第一个参数，由装配层的
 * `grmModelOf()` 投影进描述符。打错会在端口构造期报「没有对应的描述符」并列出
 * 已登记清单 —— 可诊断的失败，比拼错列名后静默 0 行好得多。
 */
const RELEASE_MODEL = 'IotScadaPageRelease'
const ASSET_MODEL = 'IotScadaAsset'

/**
 * 发布行的标量投影（**模型属性名**）。
 *
 * 编号列（`revision` / `publishedAt`）由端口自动 `cast(… as text)` —— 描述符把它们
 * 声明成 `bigint`（见 `tgm-ext/text.ts`）。所以这里写的 `revision` 回来是精确十进制
 * 字符串，而裸投影在 sql.js 上会把 19 位编号舍成同一个 double
 * （实测见 `tests/support/database.ts` 文件头）。
 *
 * `payload` **不在**这份清单里：快照是几百 KB，只有真要快照的那几条路径才加它
 * （见 {@link ScadaPageRepository.listReleases}）。
 */
const RELEASE_PROPERTIES: readonly string[] = [
  'tenantId',
  'code',
  'name',
  'revision',
  'screenCode',
  'publishedAt',
]

/**
 * `symbols()` 的投影：图元的身份 + 内容。
 *
 * `content` 是 JSON 原文（含量程与图元几何，前端要靠它画），`revision` 进响应
 * 是为了「补齐时用哪一版」这件事在结果里可读 —— Kotlin `symbolAssets` 取的是
 * 同一批列。
 */
const SYMBOL_PROPERTIES: readonly string[] = ['id', 'code', 'name', 'kind', 'revision', 'content']

/** 发布历史的上限（Kotlin 同口径）。 */
const HISTORY_LIMIT = 100

/**
 * JSON 列在两种方言上的形状不同：PostgreSQL 的 `jsonb` 被 `pg` 解析成 JS 值，
 * sql.js 的 `TEXT` 交回字符串。**解析失败回 `null` 而不是抛**：真库里不该有坏值
 * （迁移里 `json_valid` 的 CHECK 兜着），读侧崩掉会让整个页面 500，而调用方能对
 * `null` 做「快照损坏」的处理。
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

/**
 * 发布页写侧的事务会话。
 *
 * 与 `AssetSession` / `RuntimeSession` 同一形态：只暴露**已实现**的操作，不给裸
 * `query` —— 「谁都能发一句 SQL」会让「哪些语句属于本事务」失去边界。
 *
 * 三条方法各自对应 Kotlin `ScadaPageStore` 的一句：
 *
 * | Kotlin | 这里 |
 * | --- | --- |
 * | `connection.lockAggregate("iot.scada:${tenant()}")` | {@link lockAggregate} |
 * | `SELECT COALESCE(MAX(revision),0) …` | {@link maxRevisionOf} |
 * | `INSERT INTO iot_scada_page_release …` | {@link appendRelease} |
 *
 * 还有一处**读**：回滚要按 `(tenant, code, revision)` 取到被回滚那一版的 payload，
 * 而这一句必须在事务里（Kotlin 的 `readRelease(connection, code, revision)` 就是在
 * `database.transaction` 内调的）—— 在锁外面读会让「读到的旧版」与「写下的新版」
 * 之间插进一次别人的回滚。
 */
export class PageSession {
  constructor(
    private readonly db: ScadaAssetDbConnection,
    readonly session: OrmSession,
  ) {}

  /** 一个占位符；风格由驱动决定（PG `$1` / sql.js `?`）。 */
  placeholder(index: number): string {
    return placeholderOf(this.db.connection().placeholder, index)
  }

  /** 库里当前的方言；PostgreSQL 事务锁需要用到。 */
  get dialect(): string {
    return this.db.connection().dialect
  }

  /**
   * 聚合锁：PostgreSQL 上取事务级 advisory lock，SQLite 上跳过。
   *
   * 与 `AssetSession.lockAggregate` 是**同一个键、同一条语句**（`iot.scada:<tenant>`），
   * 这正是这一轮要保住的不变量：发布与图纸保存抢同一把锁，所以发布快照不可能
   * 混进另一个修订的图库内容。SQLite 上直接 return 的理由也照抄 —— 桌面宿主是
   * 单连接单实例，事务本身就是串行的。
   */
  async lockAggregate(key: string): Promise<void> {
    // 只有 PostgreSQL 有 advisory lock；SQLite 单连接单实例靠事务串行。
    // 其余方言没有实现：显式拒绝而不是静默跳过（跳过 = 并发写会互相覆盖）。
    switch (this.dialect) {
      case 'postgres':
        break
      case 'sqlite':
        return
      default:
        throw new Error(`SCADA 页面：方言 ${JSON.stringify(this.dialect)} 没有聚合锁实现`)
    }
    await namedResultOf(await this.session.sql.rawSql(
      `SELECT pg_advisory_xact_lock(hashtextextended(${this.placeholder(1)},0))`,
      [key],
    ))
  }

  /**
   * 本租户本页面的**当前最大修订**（没有行时回 `0`）。
   *
   * 用「`revision` 降序取第一条」而不是 `SELECT COALESCE(MAX(revision),0)`：
   * `SelectPort` 没有聚合能力，而给这一句单开一条裸 SQL 端口会让「编号列的精度
   * 由描述符兜」这条纪律出现例外 —— `selectsIn()` 的投影会 `cast(… as text)`，
   * 于是返回的修订号是精确十进制串，可以直接与 `expectedRevision` 比、也可以
   * 直接 `+1`。
   *
   * 两种写法的语义在此处等价：`revision` 上有 `CHECK`/主键约束且只增不减，
   * 所以「最大的一行」与「`MAX()`」是同一个值。差一点的地方是**空表**：
   * `MAX()` 回一行 `0`，这里回零行 —— 由调用方 `?? 0` 兜住，一行代码的差别，
   * 换来的是不必为一句 SQL 再开一个端口。
   */
  async maxRevisionOf(tenantId: string, code: string): Promise<string> {
    const rows = await this.db
      .selectsIn<ReleaseRow>(this.session, RELEASE_MODEL, ['revision'])
      .list(
        { kind: 'equals', match: { tenantId, code } },
        { orders: [{ property: 'revision', direction: 'desc' }], limit: 1 },
      )
    const row = rows[0]
    return row === undefined ? '0' : textOf(row.revision) || '0'
  }

  /**
   * 取某一确定版本的快照（回滚的来源）。
   *
   * 三个条件都是等值，与 `ScadaPageRepository.releaseAt` 同一套判据，只是落在
   * 事务会话上。取不到回 `null`：404 那一句文案属于 service（与
   * `archivedAssetOf` 同一处置 —— 仓库只回答「取到了什么」）。
   */
  async releaseOf(tenantId: string, code: string, revision: string): Promise<ScadaPageRelease | null> {
    const rows = await this.db
      .selectsIn<ReleaseRow>(this.session, RELEASE_MODEL, [...RELEASE_PROPERTIES, 'payload'])
      .list({ kind: 'equals', match: { tenantId, code, revision } }, { limit: 1 })
    const row = rows[0]
    return row === undefined ? null : releaseOf(row.payload)
  }

  /**
   * 按标识取图元定义（**事务内**版本，回滚补齐用）。
   *
   * 判据与 `ScadaPageRepository.symbols()` 逐字一致：不按租户过滤（图元是跨租户共享
   * 的全局目录）、`deleted=0`、`ORDER BY name,id`（补齐进来的图元顺序会直接进响应）。
   * 事务外那条留给读侧 `enrich()`；这一条存在的唯一理由是**回滚要写库**：
   * 补齐的图元随新快照一起落库，所以读图元与写快照必须在同一个会话里，
   * 否则「读到的图元目录」与「锁内那份」可以是两个修订。
   */
  async symbolsOf(codes: readonly string[]): Promise<ScadaAssetView[]> {
    if (codes.length === 0) {
      return []
    }
    const rows = await this.db
      .queriesIn<AssetRow>(this.session, ASSET_MODEL, SYMBOL_PROPERTIES)
      .list({
        filters: [
          { kind: 'equals', property: 'kind', value: 'SYMBOL' },
          { kind: 'equals', property: 'deleted', value: 0 },
          { kind: 'oneOf', property: 'code', value: [...new Set(codes)].sort() },
        ],
        orders: [
          { property: 'name', direction: 'asc' },
          { property: 'id', direction: 'asc' },
        ],
      })
    return rows.map((row) => assetOf(row)).filter((asset): asset is ScadaAssetView => asset !== null)
  }

  /**
   * 追加一行发布（`INSERT INTO iot_scada_page_release …`）。
   *
   * 走 `namedResultOf(await this.session.sql.rawSql())` 而不是 `insertsIn().values()`：发布快照的列序和单条 INSERT
   * 需要在事务里保持可见，并与 `asset-repository.insertAsset()` 共用参数化 SQL 的
   * 写法。
   *
   * `operatorId` 可空：Kotlin 传的是 `context.current.principal?.userId`，
   * 系统任务（无主体）写进去的是 `NULL`。
   */
  async appendRelease(row: {
    readonly tenantId: string
    readonly release: ScadaPageRelease
    readonly operatorId: number | null
    readonly payload: string
  }): Promise<void> {
    const at = (index: number): string => this.placeholder(index)
    const json = at(8)
    await namedResultOf(await this.session.sql.rawSql(
      'INSERT INTO iot_scada_page_release'
      + '(tenant_id,code,revision,name,screen_code,published_at,operator_id,payload)'
      + ` VALUES (${at(1)},${at(2)},${at(3)},${at(4)},${at(5)},${at(6)},${at(7)},${json})`,
      [
        row.tenantId,
        row.release.code,
        row.release.revision,
        row.release.name,
        row.release.screenCode,
        row.release.publishedAt,
        row.operatorId,
        row.payload,
      ],
    ))
  }
}

/**
 * 发布页与图元的读仓库。
 *
 * `@Single()` 以**类自身**为 token（与 Koin `@Single` 的默认行为一致）：消费者注入
 * `ScadaPageRepository` 就拿到这一个实例。连接由容器给（`@inject(GRM_DB)`），
 * 宿主不再 `new ScadaPageRepository(options.db)` —— 后者传进来的是 `platform-db`
 * 的 TypeORM 连接，而这里要的是 ts-grm 的 `Db`，类型上根本对不上
 * （`bun x tsc` 报 `TS2345 … Property 'queries' is missing`）。
 */
@Single()
export class ScadaPageRepository {
  constructor(@inject(GRM_DB) private readonly db: ScadaAssetDbConnection) {}

  /**
   * 把一个**已在事务里**的会话包成发布页读写面。
   *
   * 为什么这里不开自己的事务（与 `ScadaAssetRepository.transact()` 不同）：
   * 发布与回滚都是**资产库聚合的一部分** —— 它们要在同一把 `iot.scada:<tenant>`
   * 锁里读聚合修订（`readState`）与写发布行。若这里另开一个事务，锁与读、读与写
   * 就分在三条连接上，那把锁等于没加。所以事务由 `ScadaAssetService.transact()`
   * 开，这里只在同一个 `OrmSession` 上补发布表的读写面。
   */
  sessionOf(session: OrmSession): PageSession {
    return new PageSession(this.db, session)
  }

  /**
   * 一条发布行的原始投影：`payload` 是**原文**，解析在 service 里做。
   *
   * `withPayload` 是真/假两种投影，不是「查回来再丢掉」—— 发布快照几百 KB，
   * `history` / `currentReleases` 只需要标量（Kotlin 的注释：
   * 「不把所有页面的完整 payload 传到 JVM 或浏览器」）。
   */
  private async listReleases(
    match: Readonly<Record<string, unknown>>,
    options: {
      readonly withPayload?: boolean
      readonly orders: readonly { readonly property: string; readonly direction: 'asc' | 'desc' }[]
      readonly limit?: number
    },
  ): Promise<readonly ReleaseRow[]> {
    const properties = options.withPayload === true
      ? [...RELEASE_PROPERTIES, 'payload']
      : RELEASE_PROPERTIES
    return await this.db.selects<ReleaseRow>(RELEASE_MODEL, properties).list(
      { kind: 'equals', match },
      {
        orders: options.orders,
        ...(options.limit === undefined ? {} : { limit: options.limit }),
      },
    )
  }

  /** 按 `code` 取**某个租户**的发布行（含 payload），修订号降序、取第一条。 */
  private async latestReleaseOf(
    tenantId: string,
    code: string,
  ): Promise<ScadaPageRelease | null> {
    const rows = await this.listReleases(
      { tenantId, code },
      { withPayload: true, orders: [{ property: 'revision', direction: 'desc' }], limit: 1 },
    )
    const row = rows[0]
    return row === undefined ? null : releaseOf(row.payload)
  }

  /**
   * 租户自己的最新一版。
   *
   * `ORDER BY revision DESC LIMIT 1` 而不是 `MAX(revision)` + 二次查询：
   * 后者在两次查询之间可能插进一版，回的 payload 与 revision 会对不上。
   */
  async latestRelease(tenantId: string, code: string): Promise<ScadaPageRelease | null> {
    return await this.latestReleaseOf(tenantId, code)
  }

  /**
   * 回退到随应用交付的全局版本（`tenant_id = 0`）。
   *
   * 排序里 `tenant_id` 优先于 `revision`：租户只要发布过自己的一版，就**不能**
   * 被全局版本更高的修订号顶回去 —— 全局那一版是「没人覆盖时用」，不是「谁新用谁」。
   *
   * ## 为什么是两次查询而不是一条 `CASE` 排序
   *
   * 原实现是一条 SQL：`WHERE code = ? AND tenant_id IN (?, 0)` +
   * `ORDER BY CASE WHEN tenant_id = ? THEN 0 ELSE 1 END, revision DESC LIMIT 1`。
   * 那条 `CASE` 是**表达式排序**，而 `SelectPort` 的 `orders` 只收属性名 + 方向
   * （复合主键表建不出模型，走不了 `queries()` 的谓词构造器）。
   *
   * 两次查询的语义**逐条等价**，而且不依赖任何方言细节：先查租户自己那一版，
   * 有就返回（这正是 `CASE` 把 `tenant_id = ?` 排在前面的效果）；没有才查全局版。
   * 两条都是「按 `revision DESC` 取第一条」同一套判据。
   *
   * 代价是多一次往返 —— 只在「租户没发布过」时发生，而那正是全局回退的窄路径。
   */
  async latestGlobalRelease(
    tenantId: string,
    code: string,
  ): Promise<ScadaPageRelease | null> {
    const own = await this.latestReleaseOf(tenantId, code)
    if (own !== null) {
      return own
    }
    return await this.latestReleaseOf(GLOBAL_TENANT_ID, code)
  }

  /**
   * 当前有效版本：**每页一条**，租户自己的版本优先于全局版本。
   *
   * 这是 `resolve` 的候选集来源，语义与 Kotlin `ScadaPageStore.resolve` 的
   * `WITH ranked AS (… ROW_NUMBER() OVER (PARTITION BY code ORDER BY CASE WHEN tenant_id=? THEN 0 ELSE 1 END, revision DESC))`
   * 逐条一致，但**不用窗口函数**：`ROW_NUMBER()` 在 sql.js 上可用、在 PostgreSQL 上
   * 也当然可用，可它会让「当前版本」这件事只能在那条 SQL 里读懂。
   *
   * ## 为什么是两次查询 + JS 合并
   *
   * 原实现一条 SQL 带 `OR (tenant_id = 0 AND code IN (…))` + `CASE` 表达式排序，
   * 而 `SelectPort` 只能表达「等值 AND」（{@link ScadaPageRepository.listReleases}）。
   * 拆成「本租户的行」+「全局租户的行」两条，各自按 `code ASC, revision DESC` 取，
   * 然后按 code 先到先得 —— 与 `ROW_NUMBER()` 的分区次序**逐条等价**：
   *
   * - `CASE WHEN tenant_id = ? THEN 0 ELSE 1 END` 的效果是「本租户的全部排在全局之前」；
   * - 拆开之后先灌本租户、再灌全局，`if (current.has(code)) continue` 就实现了同一件事；
   * - 同一优先级里 `revision DESC` 让第一条最大 —— 与窗口函数的 `ORDER BY` 相同。
   *
   * 这条等价关系由 `tests/page-service.test.ts` 的「全局版本回退」一组钉住
   * （其中一格刻意让全局版本号**高于**租户版本号，用来证明不是「谁新用谁」）。
   *
   * 只回标量：发布快照是几百 KB 的 `payload`，`resolve` 真正需要快照的只有
   * 「按入口图纸 id 匹配」那一支，那时再按 `(tenant, code, revision)` 单独取
   * （见 {@link releaseAt}）。
   */
  async currentReleases(tenantId: string): Promise<readonly ScadaPageCurrent[]> {
    const orders = [
      { property: 'code', direction: 'asc' as const },
      { property: 'revision', direction: 'desc' as const },
    ]
    const own = await this.listReleases({ tenantId }, { orders })
    /**
     * 全局租户（`tenant_id = 0`）的行**全取**，不再按一份源码里的白名单过滤。
     *
     * 这里原本有一条 `.filter(row => GLOBAL_PAGE_CODES.includes(code))`，白名单是
     * `['home_overview', 'profile']` 两个写死的字符串。那等于把「哪些页面随应用
     * 交付」这件事从库里搬回源码：新加一张随应用交付的页面（本轮七张画布页就是）
     * 必须在改迁移之外**再改一次源码**，漏改不报错 —— 症状是菜单点进去 404
     * （`resolve` 的候选集少一格、`read` 直接 notFound）。
     *
     * 判据本来就只有一条，而且它完全在库里：`tenant_id = 0` 的行就是随应用交付的
     * 版本。下面那个 `if (current.has(code)) continue` 已经保证了「租户自己的版本
     * 优先」，所以全局行多摆几条也不会顶掉任何租户自己的页面；反过来，`tenant_id = 0`
     * 里真混进了别的应用的行时，`code` 撞不上本应用的页面标识，也就不会被选中。
     *
     * ## 会不会让一个租户看到另一个租户的内容
     *
     * 不会。这条只收 `GLOBAL_TENANT_ID`（0）的行，那是「随应用交付」的公用租户，
     * 不是任何一个真实租户 —— 真实租户号从 2001 起（见 `system_tenant`）。
     * 而且能走到 `read`/`resolve` 的那一行，已经过了 `canRead()` 与
     * `scada:page:<code>:view` 两道闸。
     */
    const global = await this.listReleases({ tenantId: GLOBAL_TENANT_ID }, { orders })

    const current = new Map<string, ScadaPageCurrent>()
    for (const row of [...own, ...global]) {
      const code = textOf(row.code)
      // 顺序已经把「租户优先、修订降序」放在前面，第一条就是当前版本。
      if (current.has(code)) continue
      current.set(code, {
        tenantId: row.tenantId === null || row.tenantId === undefined ? '' : String(row.tenantId),
        summary: {
          code,
          name: textOf(row.name),
          revision: textOf(row.revision),
          screenCode: textOf(row.screenCode),
          publishedAt: numberOf(row.publishedAt),
        },
      })
    }
    return [...current.values()]
  }

  /**
   * 取**某一确定版本**的完整快照。
   *
   * 参数是三元组而不是「code + 最新」：`resolve` 从 {@link currentReleases} 拿到了
   * 版本号，再按「最新」查一次就可能拿到另一版（两次查询之间有人发布）。
   * 这也正是为什么不是 `WHERE code IN (…) AND revision IN (…)` —— 那是叉积，
   * 会把「A 页第 1 版」和「B 页第 2 版」拼成一行不存在的组合。
   *
   * 三个条件都是等值，所以 `revision` 直接当字符串比较：`pg` 默认不给参数带类型
   * OID，PostgreSQL 把 `$1` 当 `unknown` 并按上下文推成 `bigint`；sql.js 按 INTEGER
   * 列亲和转换。实测两种方言都命中（`.probe/release-shape.ts`），所以这里不需要
   * 原实现那句 `CAST(revision AS TEXT) = ?`。
   */
  async releaseAt(
    tenantId: string,
    code: string,
    revision: string,
  ): Promise<ScadaPageRelease | null> {
    const rows = await this.listReleases(
      { tenantId, code, revision },
      { withPayload: true, orders: [{ property: 'revision', direction: 'desc' }], limit: 1 },
    )
    const row = rows[0]
    return row === undefined ? null : releaseOf(row.payload)
  }

  /** 发布历史摘要：只回标量，不下载历史 payload。上限 100 条（Kotlin 同口径）。 */
  async history(tenantId: string, code: string): Promise<ScadaPageSummary[]> {
    const rows = await this.listReleases(
      { tenantId, code },
      { orders: [{ property: 'revision', direction: 'desc' }], limit: HISTORY_LIMIT },
    )
    return rows.map((row) => ({
      code: textOf(row.code),
      name: textOf(row.name),
      revision: textOf(row.revision),
      screenCode: textOf(row.screenCode),
      publishedAt: numberOf(row.publishedAt),
    }))
  }

  /**
   * 按标识取图元定义，供历史快照补齐。
   *
   * **不按租户过滤**：图元本来就是跨租户共享的全局目录（`uk_iot_scada_global_symbol_code`
   * 是 `(code) WHERE kind='SYMBOL' AND deleted=0` 的全局唯一索引）。按租户过滤会让
   * 一个租户看不到别的租户发布过的内置图元，历史页面就画不出来。
   *
   * 三个条件与 `ORDER BY name, id` 与 Kotlin `symbolAssets` 逐字一致：补齐进来的
   * 图元顺序会直接进响应，顺序不同就不是「同一次发布同一份字节」。
   *
   * `codes` 去重并排序之后再进 `oneOf`：`in (…)` 的判等与参数顺序无关，但**排序是
   * 为了命中计划缓存**（同一批 code 的不同排列会生成不同的 SQL 文本）。
   */
  async symbols(codes: readonly string[]): Promise<ScadaAssetView[]> {
    if (codes.length === 0) {
      return []
    }
    const rows = await this.db.queries<AssetRow>(ASSET_MODEL, SYMBOL_PROPERTIES).list({
      filters: [
        { kind: 'equals', property: 'kind', value: 'SYMBOL' },
        { kind: 'equals', property: 'deleted', value: 0 },
        { kind: 'oneOf', property: 'code', value: [...new Set(codes)].sort() },
      ],
      orders: [
        { property: 'name', direction: 'asc' },
        { property: 'id', direction: 'asc' },
      ],
    })
    return rows.map((row) => assetOf(row)).filter((asset) => asset !== null)
  }
}

/** 一条发布行的标量投影（键名就是模型属性名，见 {@link RELEASE_PROPERTIES}）。 */
interface ReleaseRow {
  readonly tenantId?: unknown
  readonly code?: unknown
  readonly name?: unknown
  readonly revision?: unknown
  readonly screenCode?: unknown
  readonly publishedAt?: unknown
  readonly payload?: unknown
}

/** `iot_scada_asset` 的一行（`queries()` 的投影，键名是属性名）。 */
interface AssetRow {
  readonly id?: unknown
  readonly code?: unknown
  readonly name?: unknown
  readonly kind?: unknown
  readonly revision?: unknown
  readonly content?: unknown
}


/**
 * payload → 发布快照。
 *
 * 抛错而不是回 `null`：`payload` 是 `NOT NULL` 列且由本仓自己写入，读不出来
 * 说明数据真的坏了，静默回 null 会让前端显示「页面不存在」，把一次数据事故
 * 伪装成一次用户误操作。
 */
function releaseOf(payload: unknown): ScadaPageRelease {
  const parsed = jsonValueOf(payload)
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('发布快照无法解析：payload 不是 JSON 对象')
  }
  const value = parsed as Partial<ScadaPageRelease> & { assets?: unknown }
  const assets = Array.isArray(value.assets)
    ? value.assets.map((entry) => assetOf(entry)).filter((asset): asset is ScadaAssetView => asset !== null)
    : []
  return {
    code: textOf(value.code),
    name: textOf(value.name),
    revision: textOf(value.revision),
    screenCode: textOf(value.screenCode),
    stateRevision: textOf(value.stateRevision),
    publishedAt: numberOf(value.publishedAt),
    assets,
  }
}

/** 快照里的单个资产。形状对不上就丢弃，交给上层按「缺定义」处理。 */
function assetOf(row: unknown): ScadaAssetView | null {
  if (row === null || typeof row !== 'object' || Array.isArray(row)) {
    return null
  }
  const value = row as Record<string, unknown>
  const content = jsonValueOf(value.content)
  return {
    id: textOf(value.id),
    code: textOf(value.code),
    name: textOf(value.name),
    kind: textOf(value.kind),
    revision: textOf(value.revision),
    content: content !== null && typeof content === 'object' && !Array.isArray(content)
      ? (content as Record<string, unknown>)
      : {},
  }
}

/** 非空文本列：`null` 兜底成空串，避免一行脏数据把整个响应打成 500。 */
/** 非空文本列：`null` 兜底成空串（口径见 `@zjarlin/scalar-kit` 的 `textOf`）。 */
const textOf = textOfOf

/**
 * `BIGINT` → number。
 *
 * `publishedAt` 是 epoch 毫秒，安全整数范围内（2^53 ≈ 9.0e15 ≈ 年份 285426），
 * 所以这里是**唯一**可以安全转 number 的编号列；`revision` 与 `id` 一律保持字符串。
 */
function numberOf(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}
