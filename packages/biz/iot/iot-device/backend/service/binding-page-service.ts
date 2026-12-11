/**
 * 协议接入绑定分页：`GET /iot/driver-binding/page` 与 `GET /iot/thing-binding/page`。
 *
 * Kotlin 侧这两条是通用 `CrudController.page` 生成的，契约里 driver-binding 只
 * 声明了 `ownerNodeId` 一个 queryField，thing-binding 的 queryFields 是空的。
 * 前端 ingestion 首屏两条都带 `ownerNodeId` 来取当前装配的绑定（见
 * `HttpIotIngestionService.bootstrap()`），所以这里**两边都按 ownerNodeId 过滤** ——
 * 这与 Kotlin 的 thing-binding 契约有意的偏差，否则首屏会混入其它资产的绑定。
 *
 * 其余口径按 Kotlin `PersistentCrudOperations.page`：
 *
 * - `deleted = 0` 固定（BaseDeleted 的逻辑删除），`status` 不过滤；
 * - 有访客租户时 `tenant_id = :visitTenantId`，无租户上下文时不过滤；
 * - 缺省 `pageNo=1` / `pageSize=10`，`pageSize=-1|0|2147483647` 表示全量；
 * - 无 defaultOrders，按 id DESC；
 * - 返回 `{ list, total }`，`total` 是字符串（Kotlin `PageResult` 的 Long 序列化器）。
 */
import { bindId } from '@zjarlin/entity-model/backend'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import {
  GRM_DB,
  type Db,
  type FieldFilter,
  type QueryOrder,
  type QueryPort,
} from '@zjarlin/tgm-ext/backend'
import { platformError } from '@zjarlin/platform-http-contract/shared'
import { dateTimeText } from '@zjarlin/system-api/backend'
import { thingModelViewOf } from '@zjarlin/system-contract-crud/backend'
import type { ConnectionBinding, ThingBinding } from '../../shared/assembly.ts'

const DRIVER = 'IotDriverBinding'
const THING = 'IotThingBinding'

/**
 * `iot_thing_model` 的模型名。
 *
 * 它由 `iot-device` 的实体贡献登记（`IOT_DEVICE_ENTITIES` 的 `IotThingModel`），
 * 本包**不 import 那个包**也读得到 —— 与 `AssemblyViewService.ownerNodeId()` 里
 * 直接写 `'IotDevice'` / `'IotProduct'` 是同一条路：模型名是装配层的公共词表，
 * 包与包之间只在实体注册表上相认。
 */
const THING_MODEL = 'IotThingModel'

/**
 * 两条分页共用的投影。
 *
 * `id` / `ownerNodeId` / `thingModelId` / `connectionBindingId` 都是 `bigint`：
 * 描述符把它们投影成 `cast(… as text)`（见 `tgm-ext/backend/text.ts`），所以这里
 * 不必再手写 `CAST(... AS TEXT)`，也不必在行形状里区分「PG 给 string、sql.js 给 number」。
 */
/**
 * 投影 = JVM 响应里**全部**的键，逐条实测（`/iot/{driver,thing}-binding/page`）。
 *
 * `createTime` / `updateTime` / `tenantId` / `ownerNodeId` 曾经漏在这里，症状不是
 * 「少几个键」那么轻：`ownerNodeId` 是这两个绑定的**关联主体**（指向 `iot_node`），
 * 前端 `ingestion` 首屏就是靠它把绑定挂回装配树的。漏了它，绑定在树上找不到位置。
 *
 * `updateTime` 按 Jimmer 的 DTO 语义**可缺席**（值为 NULL 时不出键），所以它仍然在
 * 投影里、由行映射决定出不出现 —— 不能因为「这一行没有」就从投影里删。
 */
const DRIVER_PROPERTIES = [
  'id', 'createTime', 'updateTime', 'tenantId', 'status', 'ownerNodeId',
  'capabilityKey', 'capabilityVersion', 'configuration',
] as const
const THING_PROPERTIES = [
  'id', 'createTime', 'updateTime', 'tenantId', 'status', 'ownerNodeId',
  'capabilityKey', 'capabilityVersion', 'configuration',
  // `thingModel` 是**关联对象**（契约 `fetchPaths` 里有 `thingModel.*`），不是这一行的列，
  // 所以不进投影 —— 由 `thingModelsOf()` 单独一趟 `in (...)` 取回。
  // `thingModelId` 是 id 视图（关联对象的 id），它**是**列，留在投影里。
  'thingModelId', 'connectionBindingId',
] as const

/**
 * 嵌套 `thingModel` 的投影。
 *
 * 逐字等于 `system-contract-crud` 的 `ASSOCIATION_PROPERTIES[ContractViewIotThingModel]`
 * 与 `iot-device` 的 `THING_MODEL_PROPERTIES` —— 三处必须同源，因为
 * `/iot/thing-model/get`、`/iot/thing-binding/page` 的嵌套对象在 JVM 上是**同一个
 * DTO**（实测 13 个键逐字相同）。`thingModelViewOf()` 只读自己点名的键，所以这里
 * 多一列只是白读、少一列才是缺陷（症状是那个键在两个端点上一致地缺席）。
 *
 * `deleted` 不在这里：它是**过滤**用的列，由 `thingModelsOf()` 的判据带上。
 */
const THING_MODEL_PROPERTIES = [
  'id', 'createTime', 'updateTime', 'accessMode', 'dataType', 'description', 'identifier',
  'name', 'type', 'unit', 'protocolSpec', 'eventSpec', 'serviceSpec', 'propertySpec',
] as const

/** `page` / `list-by-condition` 的排序（Kotlin 无 defaultOrders 时的兜底）。 */
const ID_DESC: readonly QueryOrder[] = [{ property: 'id', direction: 'desc' }]

/** Jimmer `Int.MAX_VALUE` / -1 / 0 都表示「不限」。 */
const UNLIMITED = new Set([-1, 0, 2147483647])

/**
 * 本服务用到的连接面：只有谓词读端口。
 *
 * 收窄成 `Pick<Db, 'queries'>` 而不是整个 `Db`：写端口与装配入口出现在签名上
 * 就会有人「顺手」在读服务里写库。
 */
export type BindingPageDbConnection = Pick<Db, 'queries'>

export interface BindingPageQuery {
  readonly pageNo?: number | null
  readonly pageSize?: number | null
  readonly ownerNodeId?: string | null
}

@Single()
export class BindingPageService {
  private readonly db: BindingPageDbConnection

  constructor(@inject(GRM_DB) connection: Db) {
    this.db = connection
  }

  /**
   * 两条分页共用的取数：过滤 → 计数 → 排序 → 分页。
   *
   * 走 `db.queries()`（`createQuery(model, fn)` + `where(predicate)`）而不是
   * TypeORM 形状的 `repoOf(...).createQueryBuilder()`：判据是
   * {@link FieldFilter}（属性名 + 判据），列名由命名策略给，功能包一个字面量列名都不出现。
   *
   * 三段语义与迁移前逐字相同：
   * 1. `pageSize ∈ {-1, 0, MAX}` → 全量、按 `id DESC`、`total` 是真实行数；
   * 2. `pageNo < 1` → 空页（`total` 仍然真实）；
   * 3. 其余 → `count` + `range(limit, offset)`。
   */
  private async pageRows<Row>(
    model: string,
    properties: readonly string[],
    query: BindingPageQuery,
    tenantId: string | null,
  ): Promise<{ readonly rows: readonly Row[]; readonly total: number }> {
    /**
     * `deleted <> 1`，**不是** `= 0`。
     *
     * 与 `system-contract-crud` 的 `TABLE_SCOPE` 是同一条实测（真实库里存在
     * `deleted = 2` / `3` 的行，它们不是已删除）。写在 `= 0` 会让这些绑定整行消失。
     */
    const filters: FieldFilter[] = [{ kind: 'notEquals', property: 'deleted', value: 1 }]
    if (tenantId !== null) filters.push({ kind: 'equals', property: 'tenantId', value: tenantId })
    if (query.ownerNodeId) {
      filters.push({
        kind: 'equals',
        property: 'ownerNodeId',
        value: bindId(query.ownerNodeId) ?? query.ownerNodeId,
      })
    }
    const port: QueryPort<Row> = this.db.queries<Row>(model, properties)
    const { pageNo, pageSize } = normalizedPage(query)
    /**
     * 四个分支的**顺序**是判据的一部分，不是风格。
     *
     * 与 JVM `PersistentCrudOperations.page` 逐条对齐（48099 实测，`/iot/driver-binding`）：
     *
     * | 请求 | JVM | 分支 |
     * | --- | --- | --- |
     * | `pageSize=-1` / `0` / `INT_MAX` | 全量、**忽略 pageNo**（`pageNo=0/-3/5` 都回全量） | ① 不限量 |
     * | `pageNo=0`（分页态） | `{list: [], total: "0"}` —— **不计数** | ② 负页 |
     * | `pageNo=1&pageSize=-2` | `400 offset is too big` | ③ 非法页宽 |
     * | 其余 | `count` + `range` | ④ 普通 |
     *
     * 三处曾经都不对：`pageNo=0` 抛 400（应空页）、`pageSize=-2` 抛 500
     * （`range` 收到负 limit）、不限量分支先 `count` 再 `list`（多一趟且
     * `pageNo` 会被 `normalizedPage()` 拦下）。第 ② 条**不计数**这一点也有实测：
     * JVM 回 `total: "0"` 而不是真实行数。
     */
    if (UNLIMITED.has(pageSize)) {
      const rows = await port.list({ filters, orders: ID_DESC })
      return { rows, total: rows.length }
    }
    if (pageNo < 1) {
      return { rows: [], total: 0 }
    }
    if (pageSize < -1) {
      throw platformError('validation', 'offset is too big')
    }
    const total = await port.count({ filters })
    const rows = await port.range({
      filters,
      orders: ID_DESC,
      limit: pageSize,
      offset: (pageNo - 1) * pageSize,
    })
    return { rows, total }
  }

  async driverPage(query: BindingPageQuery, tenantId: string | null): Promise<BindingPage<ConnectionBinding>> {
    const { rows, total } = await this.pageRows<DriverBindingRow>(
      DRIVER,
      DRIVER_PROPERTIES,
      query,
      tenantId,
    )
    return {
      list: rows.map((row) => ({
        id: text(row.id),
        createTime: dateTimeText(row.createTime) ?? '',
        ...(dateTimeText(row.updateTime) === undefined ? {} : { updateTime: dateTimeText(row.updateTime)! }),
        ...(nullText(row.tenantId) === null ? {} : { tenantId: nullText(row.tenantId)! }),
        status: numberOr(row.status, 1),
        ownerNodeId: text(row.ownerNodeId),
        ...(nullText(row.capabilityKey) === null ? {} : { capabilityKey: nullText(row.capabilityKey)! }),
        ...(nullText(row.capabilityVersion) === null ? {} : { capabilityVersion: nullText(row.capabilityVersion)! }),
        configuration: jsonOf(row.configuration),
      })),
      total: String(total),
    }
  }

  async thingPage(query: BindingPageQuery, tenantId: string | null): Promise<BindingPage<ThingBinding>> {
    const { rows, total } = await this.pageRows<ThingBindingRow>(
      THING,
      THING_PROPERTIES,
      query,
      tenantId,
    )
    // 嵌套的 `thingModel` 与 `GET /iot/thing-model/get` 是**逐字段相同**的对象（实测），
    // 所以视图只实现一处（`system-contract-crud` 的 `thingModelViewOf`），这里只负责取行。
    const models = await this.thingModelsOf(rows.map((row) => row.thingModelId))
    /**
     * `thingModelId` 是**关联对象的 id 视图**（契约 `referencePropertyName: 'thingModel'`），
     * 所以它的值与关联对象同生共死。
     *
     * 实测（`iot_thing_model.deleted` 逐值改）：
     *
     * | `deleted` | `thingModel` | `thingModelId` |
     * | --- | --- | --- |
     * | `0` | 对象 | `"881…041"` |
     * | `1` | **缺席** | **`null`** ← 键仍在、值为 null |
     *
     * 这是「id 视图为 null 时键不缺席」在**读侧关联**上的那一面（`contract-rows.ts`
     * 的 `isIdView` 分支写的是同一个判据）。原样输出 id 是**把一条不可见的外键
     * 当成可见**：前端拿着这个 id 再去 `/iot/thing-model/get` 会 404，而且它会
     * 让「这个点位绑到了已删除的物模型上」这个状态在页面上看不出来。
     */
    const modelIdOf = (row: ThingBindingRow): string | null => {
      const id = text(row.thingModelId)
      return models.has(id) ? id : null
    }
    return {
      list: rows.map((row) => ({
        id: text(row.id),
        createTime: dateTimeText(row.createTime) ?? '',
        ...(dateTimeText(row.updateTime) === undefined ? {} : { updateTime: dateTimeText(row.updateTime)! }),
        ...(nullText(row.tenantId) === null ? {} : { tenantId: nullText(row.tenantId)! }),
        status: numberOr(row.status, 1),
        ownerNodeId: text(row.ownerNodeId),
        // `connectionBindingId` 排在 `ownerNodeId` **之后**、`capabilityKey` 之前
        // （实测 JVM；不是末尾）。它在库里是可空的普通列，`NULL` 时整键缺席。
        ...(nullText(row.connectionBindingId) === null ? {} : { connectionBindingId: nullText(row.connectionBindingId)! }),
        ...(nullText(row.capabilityKey) === null ? {} : { capabilityKey: nullText(row.capabilityKey)! }),
        ...(nullText(row.capabilityVersion) === null ? {} : { capabilityVersion: nullText(row.capabilityVersion)! }),
        configuration: jsonOf(row.configuration),
        // 关联对象排在它自己的 id 视图**之前**（`thingModel` → `thingModelId`）。
        ...(models.has(text(row.thingModelId))
          ? { thingModel: models.get(text(row.thingModelId)) }
          : {}),
        thingModelId: modelIdOf(row),
      })),
      total: String(total),
    }
  }

  /**
   * 一批 `thingModelId` → `id → 物模型视图`，一趟 `in (…)` 取回。
   *
   * ## 为什么是单独一趟，而不是 join
   *
   * 谓词读端口按**一个模型**声明投影，没有 join 入口（见 `tgm-ext/backend/query.ts`
   * 文件头），所以「左连接」的语义只能拆成「取主行 → 收集外键 → 再查一次」。
   * 这一趟与 `contract-associations.ts` 的 `associationViewsOf()` 是同一形状。
   *
   * ## 可见性：`deleted <> 1`，且**没有**租户条件
   *
   * 逐值实测（`/iot/thing-binding/page`，`iot_thing_model.deleted` 改三次）：
   *
   * | `deleted` | 响应里有没有 `thingModel` |
   * | --- | --- |
   * | `0` | 有 |
   * | `2` | **有**（只有 `1` 算删，与 `iot-device` 的 `NOT_DELETED` 同一条） |
   * | `1` | 没有（只剩 `thingModelId`） |
   *
   * 表上没有 `tenant_id` 列（`\d iot_thing_model` 只有 `updater` / `creator`），
   * 所以这里**不加**租户判据 —— 加了会让跨租户共享的物模型整块消失。
   *
   * ## 不是 `deleted = 0`
   *
   * 这一条与 `iot-device` 的 `NOT_DELETED` 是同一条实测（台账 R3.61 §2）：真实库里
   * 存在 `deleted = 2` 的行，它们**不是**已删除。按 `= 0` 过滤会让这张表上的
   * `thingModel` 突然整块缺席，而页面照常渲染（只是物模型列全空）。
   *
   * ## 查不到就不产出键
   *
   * 目标行被逻辑删除 / 不存在 ⇒ 这一位**整键缺席**（不是 `null`）。实测同上：
   * `deleted=1` 时响应里只有 `thingModelId`，没有 `thingModel: null`。
   * 这条判据在调用点（`?? undefined` 的三元），这里只保证「查不到就不在 Map 里」。
   */
  private async thingModelsOf(
    ids: readonly unknown[],
  ): Promise<ReadonlyMap<string, Record<string, unknown>>> {
    const unique = [...new Set(
      ids
        .filter((id): id is NonNullable<typeof id> => id !== null && id !== undefined)
        .map((id) => String(id)),
    )]
    if (unique.length === 0) return new Map()
    const rows = await this.db.queries<Record<string, unknown>>(THING_MODEL, THING_MODEL_PROPERTIES).list({
      filters: [
        { kind: 'oneOf', property: 'id', value: unique },
        { kind: 'notEquals', property: 'deleted', value: 1 },
      ],
    })
    return new Map(rows.map((row) => [String(row.id), thingModelViewOf(row)] as const))
  }
}

export interface BindingPage<T> {
  readonly list: readonly T[]
  readonly total: string
}

/**
 * 缺省值：`pageNo ?: 1` / `pageSize ?: 10`（Kotlin 的 `CrudController°page` 那两个 `?:`）。
 *
 * **不在这里做校验**：`pageNo < 1` 与 `pageSize < -1` 都是**语义分支**而不是参数错
 * （前者回空页、后者回 400 `offset is too big`），塞进这里会把它们压成同一个 400。
 * 「不是整数」那一类已经在 Controller 的 `legacyOptionalInt` 里 400 掉了。
 */
function normalizedPage(query: BindingPageQuery): { readonly pageNo: number; readonly pageSize: number } {
  return { pageNo: query.pageNo ?? 1, pageSize: query.pageSize ?? 10 }
}

/**
 * 两条分页的行形状（属性名与描述符一致）。
 *
 * `id` 由端口 cast 成文本；`configuration` 是 `simple-json` 列，两种方言都回原文
 * 字符串（PG 的 `varchar`、sql.js 的 `TEXT`），所以 `jsonOf()` 同时收两种形态。
 */
interface DriverBindingRow {
  readonly id: unknown
  readonly createTime: unknown
  readonly updateTime: unknown
  readonly tenantId: unknown
  readonly ownerNodeId: unknown
  readonly status: unknown
  readonly capabilityKey: unknown
  readonly capabilityVersion: unknown
  readonly configuration: unknown
}

interface ThingBindingRow {
  readonly id: unknown
  readonly createTime: unknown
  readonly updateTime: unknown
  readonly tenantId: unknown
  readonly ownerNodeId: unknown
  readonly status: unknown
  /**
   * 关联对象（`thingModel.*`）。
   *
   * **不在投影里**：它不是这一行的列，由 `thingModelsOf()` 单独一趟取回，
   * 再按 `thingModelId` 合到键序的空位上。这个字段在这里只为「有没有解析到」
   * 留个形状说明，行对象本身不会带它。
   */
  readonly thingModel?: unknown
  readonly thingModelId: unknown
  readonly connectionBindingId: unknown
  readonly capabilityKey: unknown
  readonly capabilityVersion: unknown
  readonly configuration: unknown
}

/**
 * `configuration` 列 → 响应里的值：**任意 JSON 原样透传**。
 *
 * 这一列在真库上是 `jsonb`，在 Kotlin 侧声明成 `Object?`（`simple-json`），
 * 所以 Jackson 序列化时**不做任何收窄** —— 标量也是合法值。实测三行：
 *
 * | 库里 | JVM 响应 |
 * | --- | --- |
 * | `"zz"` | `"configuration": "zz"` |
 * | `1` | `"configuration": 1` |
 * | `{"a":1}` | `"configuration": {"a":1}` |
 * | `[]`（thing-binding） | `"configuration": []` |
 * | `NULL` | `"configuration": null` |
 *
 * 修复前这个函数只放行「非数组对象」，其余（标量、数组、解析失败）一律折叠成
 * `{}` —— 于是 `"zz"` 与 `1` 在响应里都变成 `{}`，前端把它们当「空配置」处理，
 * 而它们其实是**有值但形状不同**的配置。这一格不是「少几个键」，是把数据读错。
 *
 * `typeof value !== 'string'` 的分支要保留：PG 驱动把 `jsonb` 解析成 JS 值，
 * 而 sql.js / `simple-json` 的 `varchar` 列交回原文 —— 两种形态都得接。
 */
function jsonOf(value: unknown): unknown {
  if (value === null || value === undefined) return null
  if (typeof value !== 'string') return value
  const trimmed = value.trim()
  if (trimmed.length === 0) return null
  try {
    return JSON.parse(trimmed) as unknown
  } catch {
    // 存进去的不是合法 JSON（历史遗留的裸字符串，比如早期版本直接写 `zz`）。
    // 原样交出去：JVM 的 `Object` 反序列化对非 JSON 文本也会尽量还原成字符串，
    // 而折叠成 `null` 会把它变成「没有配置」。
    return value
  }
}

function numberOr(value: unknown, fallback: number): number {
  const parsed = Number(value)
  return value === null || value === undefined || !Number.isFinite(parsed) ? fallback : parsed
}

function text(value: unknown): string {
  return value === null || value === undefined ? '' : String(value)
}

function nullText(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value)
}
