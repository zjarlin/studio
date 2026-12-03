/**
 * `/system/oauth2-token/page` 的读侧。
 *
 * ## 这个包为什么终于有后端了
 *
 * 迁到第六十七轮为止，`system-oauth2` 包**只有前端**：`frontend/views/system/oauth2/token/
 * index.vue` 在，而它的两个 HTTP 调用（`getAccessTokenPage` / `deleteAccessToken`）
 * 在 TS 宿主上恒 404。`endpointmatrix.py` 把它们记成 `KNOWN_GAP` 的八条里的三条。
 *
 * ## 为什么不是「登记一份 runtime_resource」
 *
 * 先走过的正是那条路：给 `system-runtime-crud` 加 `scopes`（恒定过滤条件）与
 * `deleteKey`（按非主键列删）两个登记开关，把这张表当一张普通资源登记。走不通的
 * 原因不是「实现麻烦」，而是**它的判据与通用 CRUD 相反**，逐条实测（`:48099`）：
 *
 * | 维度 | 通用 CRUD（`/runtime-crud/**`） | `/system/oauth2-token/**` |
 * | --- | --- | --- |
 * | `page` 分页参数 | 缺省 `pageNo=1` / `pageSize=10` | **必填**：缺一个就 400 `请求参数 pageNo 不能为空` |
 * | `page` 的查询条件 | 认列名，逐条变过滤 | **全部忽略**（`?userId=7` / `?accessToken=x` 都回同一页） |
 * | `page` 的排序 | `?orderBy=` / `?orderDirection=` | **恒 `id DESC`**，两个参数都不认 |
 * | `delete` 命中 0 行 | 404 | **200 `true`** |
 * | `delete` 的键 | 主键 `id` | `accessToken`（传 `id` 不认） |
 * | `delete` 的租户判据 | 主键 + 租户 | 主键 + 租户（**与通用的那一半相同**） |
 *
 * 前四条各自都需要一个新开关，而它们合起来描述的不是「一个通用能力」，是
 * **这一个手写控制器**。加四个开关去表达一个控制器，会让「runtime-crud 的登记
 * 能表达什么」这件事失去边界；而这个控制器本身只有三条端点、一个投影、两条
 * 条件。所以这里写实现，`runtime-crud` 撤回那两个开关（见台账第六十八轮）。
 *
 * ## 三条端点、两条判据
 *
 * ```
 * getPage(pageNo, pageSize)        → 只列 expires_time > 现在 且 租户 = 访问租户
 * remove(accessToken)              → 硬删；命中 0 行也回 true
 * removeList(accessTokens)         → 同上，一条 `in (…)` 语句；整批恒回 true
 * ```
 *
 * 时区判据在 {@link TokenReadService.page} 里，逐条有实测依据。
 *
 * ## 两处时区，别混
 *
 * | 位置 | 口径 | 谁来给 |
 * | --- | --- | --- |
 * | 「现在」（`expires_time > now`） | **数据库会话**的墙上时间 | `databaseNowOf()` |
 * | 响应里的时间文本 | `pg` 交回 `Date` → **本地** getter 还原原文 | `dateTimeText()` |
 *
 * 两者看起来矛盾（一个要库里、一个要本地），其实是同一件事的两面：「列里那串数字
 * 表示哪个绝对时刻」由**写它的会话**决定，`grm-db` 把会话钉成 UTC，而读的时候
 * `pg` 又按**进程**时区把字面量解析成 `Date` —— 所以「取现在」要用会话时区、
 * 「还原原文」要用进程时区，各自把偏移抵消掉一次。写成同一套才会偏 8 小时。
 */
import { platformError, type HttpContext } from '@zjarlin/platform-http/shared'
import { dateTimeText } from '@zjarlin/date-kit/shared'
import { databaseNowOf, GRM_DB, type Db, type PageOrder, type TableFilter } from '@zjarlin/grm-db/backend'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import type { TokenPage, TokenView } from '../model/token-model.ts'
import { TOKEN_KEY_ORDER } from '../model/token-model.ts'

/**
 * 本包需要的 `Db` 表面。
 *
 * 收窄成 `Pick` 而不是收整个 `Db`：`writes()` / `registerModels()` / `useDriver()`
 * 出现在签名上就会有人「顺手」在业务里再建一个模型或换一次驱动 —— 令牌管理不该有
 * 那几把刀。名单是**枚举**的，所以 `Db` 上多一个入口时这里不会自动获得它。
 *
 * `transaction` / `deletesIn` **故意不在名单里**：本包只用描述符、一个模型都没有，
 * 而 `db.transaction()` 第一条语句就是 `requireModels()`，套上就抛
 * 「没有任何已注册模型」。而这里的两条删除各只有**一条**语句，本来也不需要事务。
 */
export type TokenDb = Pick<
  Db,
  'pages' | 'connection' | 'deletes' | 'selects'
>

/** 模型名（`grm-db` 的 `modelNamed()` 口径）。与表名 `system_oauth2_access_token` 不同。 */
const TOKEN_MODEL = 'OAuth2AccessToken'

/**
 * 投影的属性名，**顺序无关**（响应键序由 {@link TOKEN_KEY_ORDER} 决定）。
 *
 * 十四个列里这十一个出现在响应里。缺的三个：
 *
 * | 列 | 为什么不在 |
 * | --- | --- |
 * | `updater` / `creator` | JVM 的 DTO 没声明（实测有值时也不出现） |
 * | （十四个减十一个 = 三） | 见下一行 |
 *
 * 等等 —— 十四个列、十一个属性，差三个：`updater` / `creator` 之外还有
 * 一个「`updateTime` 在有值时才出现」不算差（它在清单里）。第十四个是
 * `id`（在）。重新数：`create_time, update_time, id, updater, creator, tenant_id,
 * user_id, user_type, user_info, access_token, refresh_token, client_id, scopes,
 * expires_time` = 十四个；响应里出现的是除 `updater` / `creator` 之外的
 * **十二个**（含 `updateTime`）。{@link TOKEN_KEY_ORDER} 里正是十二个 ——
 * 上一句的「十一个」是错的，实测计数以那一份清单为准。
 */
const TOKEN_PROPERTIES: readonly string[] = [
  'id',
  'createTime',
  'updateTime',
  'accessToken',
  'clientId',
  'expiresTime',
  'refreshToken',
  'tenantId',
  'userId',
  'userType',
  'scopes',
  'userInfo',
]

/**
 * 排序：**恒 `id DESC`**，不接受参数。
 *
 * 实测（`?orderBy=createTime&orderDirection=asc` / `?orderBy=nope` /
 * `?orderDirection=sideways`）四种组合都回同一个 `id` 降序序列 ——
 * JVM 那个控制器根本不读这两个参数。
 */
const PAGE_ORDERS: readonly PageOrder[] = [{ property: 'id', direction: 'desc' }]

/** `Int.MAX_VALUE`：Jimmer 用它表示「不限」。 */
const NO_LIMIT = 2147483647

/**
 * `pageSize` 的三个「不限」取值。
 *
 * 与 `system-contract-crud` 的 `contract-read.ts` 是**同一条判据**，逐条实测过这张表：
 *
 * | 请求 | 结果 |
 * | --- | --- |
 * | `?pageSize=-1` / `?pageSize=0` / `?pageSize=2147483647` | 全量，`total` 是真实行数 |
 * | `?pageNo=0&pageSize=-1` | **全量**（不限量那一支在「空页」之前） |
 * | `?pageNo=0&pageSize=10` | 200 空页 `{list: [], total: "0"}` |
 * | `?pageSize=-2` | 400 `offset is too big` |
 * | `?pageNo=0&pageSize=-2` | 200 空页（空页那一支在前） |
 *
 * 三条相互矛盾的实测只可能由这一个顺序同时满足，所以**顺序不能换**。
 */
const UNLIMITED_PAGE_SIZES: ReadonlySet<number> = new Set([-1, 0, NO_LIMIT])

/**
 * 令牌的读侧。
 *
 * `@Single()` + `@inject(GRM_DB)`：与其余功能包一致，容器里只有一份，
 * Controller 与「进程内直接调用」（`ctx.system` 那一族）取到的是同一个对象。
 */
@Single()
export class TokenReadService {
  constructor(@inject(GRM_DB) private readonly db: TokenDb) {}

  /** 造一份读侧服务（用例与「不走容器」的宿主路径用）。 */
  static of(db: TokenDb): TokenReadService {
    return new TokenReadService(db)
  }

  /**
   * `GET /system/oauth2-token/page`。
   *
   * ## 两条恒定条件，顺序即来源
   *
   * 1. **未过期**：`expires_time > 现在`。「现在」取**数据库会话**的时钟
   *    （{@link databaseNowOf}），不是进程时钟 —— 这一列是 `timestamp without
   *    time zone`，它代表哪个绝对时刻取决于写它的会话时区，而 `grm-db` 把会话
   *    钉成了 `UTC`。用 `new Date()` 会让判据随部署机器的时区漂 8 小时，且没有报错。
   *
   *    实测依据：库里 4 行历史令牌全部过期 → 回 `total: "0"`；插一行
   *    `expires_time = (now() at time zone 'UTC') + 2 hours` → 立刻回 `total: "1"`。
   *    同一行的 `expires_time` 在响应里是 `2026-12-03 01:50:10`（UTC 墙上时间），
   *    与 `expires_time` 列存的值逐字相同。
   *
   * 2. **本租户**：`tenant_id = 访问租户`。实测 `page(tenant=2002)` 不列
   *    `tenant_id=1000` 的行，也不列 `tenant_id IS NULL` 的行 —— 是**等值**，
   *    不是「本租户 or 无租户」。没有租户头时用默认租户（2002），那一页里
   *    仍然没有 `tenant_id IS NULL` 的行。
   *
   * ## 查询条件全部忽略
   *
   * `?userId=` / `?userType=` / `?clientId=` / `?accessToken=` 都**不影响行集**：
   * 实测这五个参数各自单独给、以及不给，回的都是同一页同一批行。前端那三个搜索框
   * （`userId` / `userType` / `clientId`）因此在 JVM 上是**无效的** —— 这不是
   * 本实现的选择，是照抄。要改的话得先改前端期望，那是另一件事。
   *
   * ## 分页三条判据见 {@link UNLIMITED_PAGE_SIZES}
   */
  async page(
    pageNo: number,
    pageSize: number,
    tenantId: number | null,
  ): Promise<TokenPage> {
    const filters: TableFilter[] = [
      // 顺序：先「未过期」后「本租户」。两者都是 AND，顺序不影响语义；
      // 排成这样是因为它对应「这一列代表什么（时间）→ 这一行属于谁（租户）」。
      { kind: 'gte', property: 'expiresTime', value: await databaseNowOf(this.db.connection()) },
      ...(tenantId === null
        ? []
        : [{ kind: 'equals', property: 'tenantId', value: tenantId } as const satisfies TableFilter]),
    ]
    if (UNLIMITED_PAGE_SIZES.has(pageSize)) {
      const result = await this.db.pages<Record<string, unknown>>(TOKEN_MODEL).page({
        properties: TOKEN_PROPERTIES,
        filters,
        orders: PAGE_ORDERS,
        limit: NO_LIMIT,
      })
      return { list: result.rows.map(tokenRowOf), total: result.total }
    }
    if (pageNo < 1) {
      return { list: [], total: '0' }
    }
    if (pageSize < -1) {
      throw platformError('validation', 'offset is too big')
    }
    /**
     * `(pageNo - 1) * pageSize` 会越过 `Number.MAX_SAFE_INTEGER`：那时 offset 已经
     * 比任何表的行数都大，但**仍要把真实 `total` 交回去**，所以只把 offset 钳成
     * 一个安全的大数，不改分支（与 `contract-read.ts` 的处理逐字相同）。
     */
    const offset = offsetOf(pageNo, pageSize)
    const result = await this.db.pages<Record<string, unknown>>(TOKEN_MODEL).page({
      properties: TOKEN_PROPERTIES,
      filters,
      orders: PAGE_ORDERS,
      limit: pageSize,
      offset,
    })
    return { list: result.rows.map(tokenRowOf), total: result.total }
  }

  /**
   * `DELETE /system/oauth2-token/delete?accessToken=…`。
   *
   * ## 恒回 `true`，包括「一行都没删」
   *
   * 实测四种输入都回 `{"code":0,"data":true}`：
   *
   * | 输入 | 库里 |
   * | --- | --- |
   * | 不存在的 token | 0 行受影响 |
   * | 别的租户的 token（`tenant_id = 1000`） | 0 行受影响 |
   * | `tenant_id IS NULL` 的 token | 0 行受影响 |
   * | 本租户、未过期的 token | 删掉 1 行 |
   *
   * 也就是**删除判据是「主键 + 访问租户」**（与通用 CRUD 一样），而**返回值不反映
   * 命中行数**（与通用 CRUD 相反：那边 0 行 → 404）。这条差异是照抄：
   * JVM 那个控制器的删除路径没有「不存在就报错」这一支。
   *
   * ## 过期与否**不**参与删除判据
   *
   * 实测：`expires_time` 已过 2 小时的令牌能被删掉。也就是说 `page` 看不到的行
   * 仍然能被删 —— 这不是不一致，而是「强退」这个动作要能收拾已经过期的会话。
   * 判据只叠租户那一条。
   */
  async remove(accessToken: string, tenantId: number | null): Promise<true> {
    /**
     * 条件走 `DeletePort.where()` 的**等值映射**形状（属性名 → 值），不是
     * `TableFilter[]`：那条端口是边表清表路径的接口，只认等值 AND。
     * 这里是两个等值键取 AND，正好合它的形；需要 `oneOf` 的那条见
     * {@link removeList}（它用 `whereIn()`）。
     */
    const match: Record<string, unknown> = { accessToken }
    if (tenantId !== null) {
      match.tenantId = tenantId
    }
    /**
     * 走**池上**的 `deletes()`，不走 `deletesIn()` + `transaction()`。
     *
     * 两条理由，第二条是硬的：
     *
     * 1. 一次删除只有**一条语句**，而单条 `delete … where …` 在 PG 与 SQLite 上
     *    本身就是原子的 —— 事务在这里不提供任何额外保证，只是多一次 `begin`/`commit`。
     * 2. `db.transaction()` 开头就调 `requireModels()`（见 `grm-db` 的
     *    `transaction()`），而**本包一个模型都没有**：`pages` / `selects` /
     *    `deletes` 这三条端口按**描述符**工作，正是为了不需要模型。套上事务之后
     *    这里会抛「没有任何已注册模型，无法构造客户端」—— 症状是「删除全 500，
     *    而查询正常」，看起来像权限问题。
     *
     * 也就是说：只用描述符的功能包**不能**调 `db.transaction()`。这条限制由
     * `TokenDb` 的 `Pick` 名单表达 —— 名单里没有 `transaction` / `deletesIn`。
     */
    await this.db.deletes(TOKEN_MODEL).where(match)
    return true
  }

  /**
   * `DELETE /system/oauth2-token/delete-list?accessTokens=a&accessTokens=b`。
   *
   * 判据与 {@link remove} 逐条相同（含「恒回 true」与「租户参与、过期不参与」），
   * 唯一差别是入参是一批。
   *
   * 整批是**一条** `delete … where access_token in (…, …)`：所以「要么全删掉、
   * 要么一行都不动」由数据库本身给，不需要 `transaction()` —— 「一半删了」会让
   * 前端刷新后看到剩下那几个，而它刚刚收到的是 `true`。
   *
   * 空数组**不发语句**（`whereIn` 对空集合直接回 0），但调用方走不到这里：
   * Controller 在解析阶段就把它变成 400（见 `token-controller.ts`）。
   */
  async removeList(accessTokens: readonly string[], tenantId: number | null): Promise<true> {
    if (accessTokens.length === 0) {
      return true
    }
    /**
     * `whereIn(property, values, match)`：`access_token in (…)` 再与租户等值取 AND。
     *
     * **不要**把 `match` 恒传 `{tenantId}`：`tenantId === null` 时传
     * `{tenantId: null}` 会渲染成 `tenant_id = NULL`，而 SQL 的三值逻辑让那一支
     * 恒假（一行都删不掉）。所以「没有租户上下文」= 不传这一位。
     *
     * 整批是**一条** `delete … where access_token in (?, ?, …)` 语句，所以
     * 「要么全删、要么一行不动」由数据库本身给 —— 这正是上一版用
     * `transaction()` 想守的东西，而单条语句已经满足它。为什么不套事务见
     * {@link remove}（只用描述符的包调不了 `db.transaction()`）。
     */
    await this.db.deletes(TOKEN_MODEL).whereIn(
      'accessToken',
      accessTokens,
      tenantId === null ? undefined : { tenantId },
    )
    return true
  }
}

/** `(pageNo - 1) * pageSize`，越界时钳成安全大数（见调用点注释）。 */
function offsetOf(pageNo: number, pageSize: number): number {
  const offset = (pageNo - 1) * pageSize
  return Number.isSafeInteger(offset) ? offset : Number.MAX_SAFE_INTEGER - pageSize
}

/**
 * 一行 → 响应对象：**键序 + 缺键规则**。
 *
 * 两条规则各有一份实测：
 *
 * 1. 键序照 {@link TOKEN_KEY_ORDER}（Kotlin `data class` 的声明序）；
 * 2. `null` 值的键**整个不出现**（Jimmer `NON_NULL`）—— 实测 `update_time IS NULL`
 *    的那一行响应里没有 `updateTime`，`scopes IS NULL` 的没有 `scopes`。
 *    注意空数组**不是** `null`：`scopes = '[]'::jsonb` 回 `"scopes": []`，键在。
 */
function tokenRowOf(row: Readonly<Record<string, unknown>>): TokenView {
  const result: Record<string, unknown> = {}
  for (const key of TOKEN_KEY_ORDER) {
    const value = row[key]
    if (value === null || value === undefined) continue
    result[key] = normalizeValue(key, value)
  }
  return result as unknown as TokenView
}

/**
 * 逐列归一读回值。
 *
 * | 键 | 驱动可能给的形状 | 出口 |
 * | --- | --- | --- |
 * | `id` / `tenantId` / `userId` | 字符串（`bigint` 投影成 `cast(… as text)`） | 原样 |
 * | `userType` | 数字 | 数字 |
 * | `createTime` / `updateTime` / `expiresTime` | 文本（描述符上 `readAs: 'text'`） | 截到秒 |
 * | `scopes` | `jsonb` → JS 数组，或 JSON 文本 | 数组 |
 * | `userInfo` | `jsonb` → JS 对象，或 JSON 文本 | 对象 |
 *
 * 时间列**必须截到秒**：`expires_time` 库里带微秒（`…01:50:10.8677`），
 * 而 JVM 的 DTO 是 `LocalDateTime`，Jackson 按 `yyyy-MM-dd HH:mm:ss` 序列化 ——
 * 实测响应里就是 `2026-12-03 01:50:10`。不截会让对拍在这一列上永远差六位。
 */
function normalizeValue(key: keyof TokenView, value: unknown): unknown {
  if (key === 'createTime' || key === 'updateTime' || key === 'expiresTime') {
    return secondTextOf(value)
  }
  if (key === 'scopes' || key === 'userInfo') {
    return jsonValueOf(value)
  }
  return value
}

/**
 * 时间文本截到秒。
 *
 * ## 为什么拆成「两种输入两条路」，而不是统一 `String(value)`
 *
 * 驱动交回的 `Date` 必须走 {@link dateTimeText}（**本地 getter**，`@zjarlin/date-kit`
 * 的那条判据）；文本则只需截掉小数秒。两条路**不能合并**，而这条曾经写错过：
 *
 * | 走过的写法 | 同一行 `expires_time = 2026-12-03 02:40:15` | 症状 |
 * | --- | --- | --- |
 * | `value.toISOString().slice(0,19)` | `2026-12-02 18:40:15` | 整体偏 8 小时 |
 * | `dateTimeText(value)` | `2026-12-03 02:40:15` | 对 |
 *
 * 原因不是格式，是**一次穿越两种解释**：`expires_time` 是无时区的
 * `timestamp without time zone`，`pg` 把库里那串数字按**进程时区**解析成 `Date`
 * （CST 下 `02:40:15` → `2026-12-02T18:40:15Z`），所以只能用**本地** getter
 * 还原成 `02:40:15`。`toISOString()` 走 UTC getter，等于把偏移又减了一次。
 *
 * 这条口径写在 `@zjarlin/date-kit` 的文件头第 1 条（「落库用 UTC 墙钟、读回用本地
 * getter」），全仓 40 多个使用方都照它。这里复用同一个函数而不是再写一份 ——
 * `system-post` 的 `dateTimeText(row.createTime)` 就是同一个调用。
 *
 * ## 为什么 `expiresTime` 现在走这条路
 *
 * 描述符上它声明成 `varchar`（库里是 `timestamp`），而 **`system-oauth2` 没有给
 * 这些列加 `readAs: 'text'`** —— 那个开关只对描述符端口的投影生效，且要挂在
 * 列声明上。于是 `pages()` 交回的是 `Date` 而不是原文，必须在这里还原。
 * 加 `readAs` 是另一条路（能保住微秒），但它会改动 `entity-model` 的 `ColumnSpec`
 * 词表；而这三条端点的时间出**口**只到秒，所以不需要那一层。
 *
 * **不补齐**缺的部分：`2026-12-03 01:50` 原样返回。截断是「丢掉秒之后」，
 * 不是「格式化成某个模板」—— 后者会把 `date` 列写成 `… 00:00:00`。
 */
function secondTextOf(value: unknown): string {
  if (value instanceof Date) {
    // `dateTimeText` 回 `null` 只对**无效** `Date`（`NaN`）发生；那时宁可给空串，
    // 也不要让一个坏行 500（判据与 `date-kit` 的「一条坏行不该让列表 500」一致）。
    return dateTimeText(value) ?? ''
  }
  const text = String(value).replace('T', ' ')
  const dot = text.indexOf('.')
  return dot === -1 ? text : text.slice(0, dot)
}

/**
 * JSON 列的读回值归一。
 *
 * `jsonb` 在 `pg` 侧被驱动解析成 JS 值，在 sql.js 侧是**文本**；两种都要能读。
 * 解析失败时**原样返回**而不是抛：这一列的形状由库保证（`jsonb`），
 * 解不开说明驱动给了别的东西，那时把原文交给前端比 500 更有用。
 */
function jsonValueOf(value: unknown): unknown {
  if (typeof value !== 'string') return value
  try {
    return JSON.parse(value)
  } catch {
    return value
  }
}

/**
 * 访问租户。
 *
 * 与 `platform-http` 的 `visitTenantIdOf()` 同源，但这里要区分 `null` 与
 * 「有值」两态：`null` 表示「没有租户上下文」，此时**不叠租户条件**（实测：
 * 不带 `tenant-id` 头的请求能列出并删掉任意租户的令牌 —— 那是宿主默认租户的
 * 效果，不是本服务该复制的一份判据，所以这里只是「不叠条件」）。
 */
export function tenantOf(context: HttpContext): number | null {
  return context.visitTenantId ?? null
}
