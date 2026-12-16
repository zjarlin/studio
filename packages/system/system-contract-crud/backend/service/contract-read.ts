/**
 * 契约驱动的**读侧**：`page` / `get` / 六个 `SIMPLE_LIST` 别名 /
 * `POST list-by-condition`，四类端点共用一份「行 → 响应对象」的投影。
 *
 * ## 一条 SQL 都不手写
 *
 * 全部走 `tgm-ext` 的**按描述符**读端口：
 *
 * ```
 * 请求 →（契约判据）→ TableFilter[] → db.pages() / db.selects() → 行
 *          ↓ 关联投影（第二条 selects）
 *        一行 → rowOf()（键序 + 类型收口）
 * ```
 *
 * 为什么不是 `db.queries()`：那条端口工作在 `client().createQuery(model, …)` 上，
 * 而运行期的 17 张表**建不出模型**（`model()` 只收一个静态 `idKey`，见
 * `tgm-ext/backend/model.ts` 文件头）。`db.pages()` / `db.selects()` 只读描述符，
 * 于是「表名与列名在运行期才知道」这件事在这里不构成阻塞。
 *
 * ## 分页的四条分支，顺序即语义
 *
 * `pageSize ∈ {-1, 0, 2147483647}` → 全量（Jimmer 的 `fetchPage` 里 `limit <= 0`
 * 就不下发 `LIMIT`）；否则 `pageNo < 1` → 空页；否则 `pageSize < -1` → 400
 * `offset is too big`；否则真分页。
 *
 * **顺序不能换**：实测 `?pageSize=-2&pageNo=0` 是 200 空页（`pageNo<1` 先命中），
 * 而 `?pageSize=-2` 单独是 400；`?pageSize=-1&pageNo=0` 又是**全量**（不限量那一支
 * 在 `pageNo<1` **之前**）。三条相互矛盾的实测只可能由这一个顺序同时满足。
 *
 * ## `pageSize=-2` 的文案是**照抄**的 `offset is too big`
 *
 * 与岗位 / 角色 / 部门那几个手写模块的 `分页范围非法` **不同**：它们的 JVM 侧
 * 也是 `offset is too big`，但那几个包已经统一成中文了。本包服务的是 18 个
 * 「原来就有 JVM 实现」的模块，逐字节对齐优先于全仓文案统一 —— 台账记着这条
 * 有意偏离（偏离的不是 JVM，而是别的 TS 包）。
 */

import { platformError } from '@zjarlin/platform-http-contract/shared'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import type { Db, PageOrder, TableFilter } from '@zjarlin/tgm-ext/backend'
import { GRM_DB } from '@zjarlin/tgm-ext/backend'
import { grmContractSource, LowcodeContractResolver } from '@zjarlin/system-api/backend'
import type { ContractCrudSpec } from '../model/contract-spec.ts'
import { canonicalTenantId } from '../model/tenant-id.ts'
import { SIMPLE_LIST_SEMANTICS } from '../model/contract-spec.ts'
import { scopeFiltersOf, type Conditions, filtersOf } from '../model/contract-conditions.ts'
import { contractFiltersOf } from '../model/contract-filters.ts'
import type { Row } from '../model/contract-rows.ts'
import { rowOf } from '../model/contract-rows.ts'
import { associationViewsOf } from './contract-associations.ts'
import { dictionaryOf } from './dictionary.ts'
import { modelNameOf } from './contract-model-name.ts'

/** 一页的响应形状（`{list, total}`，`total` 是十进制字符串）。 */
export interface ContractPage {
  readonly list: readonly Record<string, unknown>[]
  readonly total: string
}

/** `Int.MAX_VALUE`：Jimmer 用它表示「不限」。 */
const NO_LIMIT = 2147483647

/**
 * 通用兜底排序：`id DESC`。
 *
 * 两处用它：`ordersOf()` 在契约**没有** `defaultOrders` 时的兜底，以及
 * `listByCondition()` —— 后者**恒**用它，与契约无关（判据见那段注释）。
 * 抽成常量而不是两处各写一遍字面量：`list-by-condition` 漏掉这一条时
 * 症状只有「行序变了」，读代码看不出来。
 */
const ID_DESC: readonly PageOrder[] = [{ property: 'id', direction: 'desc' }]

/**
 * `pageSize` 的三个「不限」取值。
 *
 * `-1` 是平台约定；`0` 与 `Int.MAX_VALUE` 是 Jimmer `fetchPage(pageNo - 1, pageSize)`
 * 自己的判据（`limit <= 0` 就不下发 `LIMIT`）。只抄显式的那一条会让 `pageSize=0`
 * 掉进「offset 越界」分支 —— 而 JVM 回全量。
 */
const UNLIMITED_PAGE_SIZES: ReadonlySet<number> = new Set([-1, 0, NO_LIMIT])

/** 读侧真正需要的 `Db` 表面（收窄成 `Pick`，见下）。 */
export type ContractReadDb = Pick<
  Db,
  'pages' | 'pagesIn' | 'selects' | 'queries' | 'connection' | 'dialect' | 'modelNamed' | 'transaction'
>

/**
 * 读侧的四个入口。
 *
 * ## 为什么收窄成 `Pick<Db, …>` 而不是收整个 `Db`
 *
 * `writes()` / `registerModels()` / `useDriver()` 出现在签名上就会有人「顺手」
 * 在业务里再建一个模型或换一次驱动 —— 契约驱动的 CRUD 不该有那几把刀。
 * 名单是**枚举**的，所以将来 `Db` 上多一个入口时这里不会自动获得它。
 */
@Single()
export class ContractReadService {
  /**
   * 契约解析器（进程级缓存）。
   *
   * 构造期建而不是每次用：`LowcodeContractResolver` 的缓存是**进程级**的，
   * 每条请求新建一份就等于「每条请求多一次 `select`」，而那正是它要消掉的东西。
   */
  private readonly contracts: LowcodeContractResolver

  /**
   * 生产构造点（容器）。
   *
   * 只注入 `GRM_DB`：读侧的**规格**由调用方逐条传进来（`page(spec, …)`），
   * 所以它不需要目录快照 —— 那一位只给 Controller 用来枚举「有哪些基址」。
   * 少一个依赖的收益是「读侧服务能在没有契约目录的夹具里直接 new 出来」。
   */
  constructor(@inject(GRM_DB) private readonly db: ContractReadDb) {
    this.contracts = new LowcodeContractResolver(grmContractSource(db as unknown as Pick<Db, 'queries'>))
  }

  /** 造一份读侧服务（用例与「不走容器」的宿主路径用）。 */
  static of(db: ContractReadDb): ContractReadService {
    return new ContractReadService(db)
  }

  /**
   * `GET <base>/page`。
   *
   * 条件来自契约 `queryFields`（**不是** `list-by-condition` 那一套）：
   * 两条通道的判据不同，理由见 `contract-conditions.ts` 与 `contract-filters.ts`
   * 的文件头。
   */
  async page(
    spec: ContractCrudSpec,
    pageNo: number,
    pageSize: number,
    conditions: Conditions,
    tenantId: string | null,
  ): Promise<ContractPage> {
    tenantId = canonicalTenantId(tenantId)
    const filters: readonly TableFilter[] = [
      ...filtersOf(spec, conditions, tenantId),
      ...scopeFiltersOf(spec, tenantId),
    ]
    const orders = ordersOf(spec)
    if (UNLIMITED_PAGE_SIZES.has(pageSize)) {
      const rows = await this.rows(spec, filters, orders, NO_LIMIT, 0)
      return { list: await this.viewsOf(spec, rows, tenantId), total: String(rows.length) }
    }
    if (pageNo < 1) {
      return { list: [], total: '0' }
    }
    if (pageSize < -1) {
      throw platformError('validation', 'offset is too big')
    }
    // `(pageNo - 1) * pageSize` 在 `pageNo` 很大时会越过 `Number.MAX_SAFE_INTEGER`，
    // 那时 `offset` 已经比任何表的行数都大 —— 但**仍然要把真实 total 交回去**，
    // 所以只把 offset 钳成一个安全的大数，不改分支。
    const offset = offsetOf(pageNo, pageSize)
    // count 与 list 必须在同一个事务会话内读取。分页端口本身不会替调用方开事务；
    // 直接用池上的 `pages()` 会让第十一条提交落在两句之间时出现 `total:"10"` 但
    // 列表已有 11 行。PostgreSQL 默认 READ COMMITTED 下，同一事务的两条 SELECT
    // 仍各取一次快照，所以这里在首条读之前提升到 REPEATABLE READ，让 total 与
    // 列表共享同一数据库快照。SQLite 的写事务已串行，且不支持这句 SET。
    const page = await this.db.transaction(async (session) => {
      if (this.db.dialect() === 'postgres') {
        await session.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ')
      }
      return await this.db.pagesIn<Row>(session, modelNameOf(spec)).page({
        properties: projectionOf(spec),
        filters,
        orders,
        limit: pageSize,
        offset,
      })
    })
    return { list: await this.viewsOf(spec, page.rows, tenantId), total: page.total }
  }

  /**
   * 六个 `SIMPLE_LIST` 别名：**没有 ORDER BY**（实测，见文件头）。
   *
   * **例外**：{@link SIMPLE_LIST_SEMANTICS} 点名的模型走手写实现，行集与排序都不同
   * —— 那一支**不读** `conditions`（手写实现不读请求参数）也不走通用的「无
   * `ORDER BY`」。
   */
  async simpleList(
    spec: ContractCrudSpec,
    conditions: Conditions,
    tenantId: string | null,
  ): Promise<readonly Record<string, unknown>[]> {
    tenantId = canonicalTenantId(tenantId)
    const semantics = SIMPLE_LIST_SEMANTICS[spec.modelCode]
    if (semantics !== undefined) {
      return await this.handWrittenSimpleList(spec, semantics, tenantId)
    }
    const rows = await this.rows(
      spec,
      [...filtersOf(spec, conditions, tenantId), ...scopeFiltersOf(spec, tenantId)],
      undefined,
      NO_LIMIT,
      0,
    )
    return this.viewsOf(spec, rows, tenantId)
  }

  /**
   * `SIMPLE_LIST_SEMANTICS` 那一支：`?k=v` 全部忽略、条件写死、按 `id ASC`。
   *
   * 判据来自 JVM 的字节码（`MailApplicationServiceImpl.findEnabledTemplates`
   * 的全部逻辑就是 `templateService.page(1, -1, mapOf("status" to 1)).list.reversed()`），
   * 三件事一一对应：
   *
   * | JVM | 这里 |
   * | --- | --- |
   * | `page(1, -1, …)` | `pageSize = -1` → 全量，不分页 |
   * | `mapOf("status" to 1)` | 一条写死的等值条件 |
   * | `.list.reversed()` | `page` 的 `id DESC` **逆序** → `id ASC` |
   *
   * 排序写成显式的 `id ASC` 而不是「取回来再 `reverse()`」：`page` 的 `id DESC`
   * 来自 `ordersOf(spec)`（契约没 `defaultOrders` 时的兜底），把「逆序它」当实现
   * 会让这条端点悄悄依赖另一个兜底常量 —— 而那正是 #1 里
   * `listByCondition` 出过的那类错。
   *
   * 逻辑删除 / 租户照旧叠加（`scopeFiltersOf`）：`system_mail_template` 两者都没有，
   * 那两条恒为空，写在这里是为了「换了表也不会漏」。
   */
  private async handWrittenSimpleList(
    spec: ContractCrudSpec,
    semantics: { readonly property: string; readonly equals: number },
    tenantId: string | null,
  ): Promise<readonly Record<string, unknown>[]> {
    tenantId = canonicalTenantId(tenantId)
    const rows = await this.rows(
      spec,
      [
        { kind: 'equals', property: semantics.property, value: semantics.equals },
        ...scopeFiltersOf(spec, tenantId),
      ],
      [{ property: 'id', direction: 'asc' }],
      NO_LIMIT,
      0,
    )
    return this.viewsOf(spec, rows, tenantId)
  }

  /** `GET <base>/get?id=`：不存在时回 `null`（不是 404）。 */
  async findOne(
    spec: ContractCrudSpec,
    id: string,
    tenantId: string | null,
  ): Promise<Record<string, unknown> | null> {
    tenantId = canonicalTenantId(tenantId)
    const rows = await this.rows(
      spec,
      [{ kind: 'equals', property: 'id', value: id }, ...scopeFiltersOf(spec, tenantId)],
      undefined,
      1,
      0,
    )
    const [view] = await this.viewsOf(spec, rows, tenantId)
    return view ?? null
  }

  /**
   * `GET <base>/export-excel` 的行来源（**只在 `customExport = true` 时用**）。
   *
   * ## 为什么不能复用 `page(1, -1, …)`
   *
   * `page` 给的是 DTO：时间列已经归一成 `yyyy-MM-dd HH:mm:ss`，**微秒没了**。
   * 而 JVM 的自定义导出投影的是**实体**（`IotFaultAlarmExcelExportImpl` 直接
   * `getAlarmTime()`），POI 对 `LocalDateTime` 调 `toString()` —— 于是单元格里是
   * `2026-01-02T03:04:05.123456`（带 `T`、带微秒、秒为 0 时省略秒）。
   *
   * 真库对拍（`wt_imp_jvm`，178 行）里这一列有 **15 格**因此不同：
   * TS 写 `2026-01-02 03:04:05`、JVM 写 `2026-01-02T03:04`。这不是格式偏好
   * —— `Date` 里那三位之后的信息补不回来，只能在**读的时候就按文本取**。
   *
   * 所以这条路径：主表列**原样**（描述符上时间列已标 `readAs: 'text'`，
   * 投影拼 `cast(… as text)`），关联仍走 `associationViewsOf()` 那一趟 ——
   * 与 `page` 用的是同一个关联实现，两个端点的 `device` / `processor` 不会分叉。
   */
  async exportList(
    spec: ContractCrudSpec,
    conditions: Conditions,
    tenantId: string | null,
  ): Promise<readonly Record<string, unknown>[]> {
    tenantId = canonicalTenantId(tenantId)
    const rows = await this.rows(
      spec,
      [...filtersOf(spec, conditions, tenantId), ...scopeFiltersOf(spec, tenantId)],
      ordersOf(spec),
      NO_LIMIT,
      0,
    )
    if (rows.length === 0) return []
    const associations = await associationViewsOf(this.db, spec, rows, tenantId)
    // 主表列**不做 DTO 归一**（那正是本方法存在的理由）；键名已经是模型属性名
    // —— `projectionOf()` 的别名就是它，所以直接摊开即可。
    return rows.map((row, index) => ({ ...row, ...associations[index] }))
  }

  /**
   * `POST <base>/list-by-condition`：请求体直接是「属性 → 值」。
   *
   * 排序**恒**是 `id DESC`，**不读**契约 `defaultOrders` —— 这一条是实测推翻的。
   *
   * ## 为什么 `page` 与它不同源
   *
   * `iotDeviceData` 是全库唯一带 `defaultOrders` 的模型（`uploadTime DESC`），
   * 于是它成了唯一能把两条通道分开的探针。真库（`wt_user_probe`，4 行、
   * `uploadTime` 依次 2026 / 2025 / 2022 / 2020）实测：
   *
   * ```
   * GET  /iot/device-data/page?pageNo=1&pageSize=10
   *        → 0101(2026) 0402(2025) 0403(2022) 0401(2020)      ← uploadTime DESC
   * POST /iot/device-data/list-by-condition   {}
   *        → 0403 0402 0401 0101                                ← id DESC
   * ```
   *
   * 也就是说 JVM 的 `listByCondition` 不是 `page` 的另一半入口，它走通用
   * `PersistentCrudOperations.listByCondition`，那里只有一个写死的 `id DESC`；
   * `defaultOrders` 只喂 `fetchPage`。上一版把两者当成同一套排序，症状是
   * **这一条端点的行序与首行都错**，而单看形状（键集、`total`）完全正常 ——
   * 正是「对拍形状」抓不到、必须比 `id` 序列的那一类缺陷。
   *
   * 六个别名那一族仍然**没有** `ORDER BY`（见 {@link simpleList}），三族三套判据。
   */
  async listByCondition(
    spec: ContractCrudSpec,
    condition: Readonly<Record<string, unknown>>,
    tenantId: string | null,
  ): Promise<readonly Record<string, unknown>[]> {
    const rows = await this.rows(
      spec,
      [...contractFiltersOf(spec, condition), ...scopeFiltersOf(spec, tenantId)],
      ID_DESC,
      NO_LIMIT,
      0,
    )
    return this.viewsOf(spec, rows, tenantId)
  }

  /** 一趟带条件的读（不限量）。`pages()` 的两条语句都由它发。 */
  private async rows(
    spec: ContractCrudSpec,
    filters: readonly TableFilter[],
    orders: readonly PageOrder[] | undefined,
    limit: number,
    offset: number,
  ): Promise<readonly Row[]> {
    const page = await this.db.pages<Row>(modelNameOf(spec)).page({
      properties: projectionOf(spec),
      filters,
      ...(orders === undefined ? {} : { orders }),
      limit,
      offset,
    })
    return page.rows
  }

  /**
   * 一批行 → 响应对象：**字典翻译 + 关联投影**两组 `extras`。
   *
   * 两件事都必须发生在**整批**之上而不是逐行：
   *
   * - `_dictText` 要按 `dictType` 查一次字典（逐行查会把 20 行的列表变成 20 条
   *   `select`，而 JVM 是一趟 `@BatchSize`）；
   * - 关联投影要按「这批行里出现过的外键」一次 `in (…)` 取回（逐行查是 N+1）。
   */
  private async viewsOf(
    spec: ContractCrudSpec,
    rows: readonly Row[],
    tenantId: string | null,
  ): Promise<readonly Record<string, unknown>[]> {
    if (rows.length === 0) return []
    const associations = await associationViewsOf(this.db, spec, rows, tenantId)
    const dictionary = await dictionaryOf(this.db, spec, rows)
    return rows.map((row, index) => rowOf(
      spec,
      row,
      { ...associations[index], ...dictionary[index], ...computedViewsOf(spec, row) },
    ))
  }
}

/**
 * 排序：契约 `defaultOrders`，空则 `id DESC`。
 *
 * 写**模型属性名**（不是列名）：`pages()` 的 `PageOrder` 按属性名解析，
 * 列名由描述符给 —— 于是「排序键写成列名」这类错误在类型上就不存在。
 */
export function ordersOf(spec: ContractCrudSpec): readonly PageOrder[] {
  if (spec.defaultOrders.length === 0) {
    return ID_DESC
  }
  return spec.defaultOrders.map((order) => ({
    property: order.propertyName,
    direction: order.direction,
  }))
}

/**
 * 投影清单：**有列的那些契约属性**，按契约声明序。
 *
 * 不选没有列的属性（关联对象 / 计算值）：`pages()` 的投影列表里出现一个
 * 描述符未声明的属性会直接抛错，而「响应里该不该有这一位」是 `rowOf` 的事。
 *
 * `id` 不手写 `CAST`：描述符把它声明成 `bigint`，投影自动 `cast(… as text)`。
 */
export function projectionOf(spec: ContractCrudSpec): readonly string[] {
  return spec.properties
    .map((property) => property.name)
    .filter((name) => spec.columnTypes.has(name))
}

/**
 * 纯**计算**列：库里没有那一列、值由别的列算出来的那些属性。
 *
 * 目前只有一位 —— `storedFile.url`。它的形状是实测的：
 * `GET /infra/file/page` 的第一行给 `"url": "/infra/file/content/2118268483134140416"`，
 * 而库里 `infra_file` 没有 `url` 列（见 `/tmp/pg_cols_probe.txt`）。
 *
 * 为什么放在这一层而不是 `rowOf`：`rowOf` 是同步纯函数（用例要在不连库的地方
 * 断言行的形状），而「哪些属性是计算列」是**模型的知识**，属于规格而不是序列化。
 * 写成一张小表而不是 `if (spec.modelCode === 'storedFile')` 散在读侧，是因为
 * 下一个计算列出现时只加一行、不改分支。
 */
function computedViewsOf(
  spec: ContractCrudSpec,
  row: Row,
): Readonly<Record<string, unknown>> {
  switch (spec.modelCode) {
    case 'storedFile': {
      const id = row.id
      if (id === null || id === undefined) return {}
      // 路径前缀与 `system-file` 的 `contentRouteKey` 一致（JVM 的 `FileController`
      // 也是 `/infra/file/content/{id}`）。这里拼字符串而不是 import 那边的常量：
      // `system` 分层里两个包互不依赖，而这个前缀是**对外契约**的一部分（前端直接请求它）。
      return { url: `/infra/file/content/${String(id)}` }
    }
    default:
      return {}
  }
}

/** 分页偏移：`(pageNo - 1) * pageSize`，越过安全整数时钳到 `NO_LIMIT`。 */
function offsetOf(pageNo: number, pageSize: number): number {
  const offset = (pageNo - 1) * pageSize
  if (!Number.isSafeInteger(offset)) {
    // 越界时任何 offset 都比表大，钳成一个安全的大数即可 —— `pages()` 不做
    // 「先数再判」的短路，`total` 仍由库给出真实值。
    return NO_LIMIT
  }
  return offset
}

export { modelNameOf }
