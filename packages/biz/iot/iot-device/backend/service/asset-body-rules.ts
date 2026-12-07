/**
 * 产品 / 设备 / 分类写端点的**请求体判据**（JVM 的反序列化那一层）。
 *
 * ## 这一层为什么必须存在（缺陷现场）
 *
 * JVM 上 `call.receiveCrudEntity<IotProductDraft>()` 先把请求体读成 Draft，**再**进业务
 * 逻辑。读不进就是 400 —— 也就是说「`createTime: "bad"`」「`deleted: true`」
 * 「`name: []`」这类形状错误在**碰库之前**就被拦掉了。TS 侧原来没有这一层：
 * `productPatch()` / `devicePatch()` 只挑白名单里的键，挑到了就 `String(value)`
 * 或 `legacyBodyInt()`，**没挑到就当没提交**。于是同一份请求体：
 *
 * | 提交 | JVM | 修前 TS |
 * | --- | --- | --- |
 * | `{"name":"x","createTime":"bad"}` | `400` | `200`（时间列根本不在白名单里） |
 * | `{"name":"x","deleted":true}` | `400` | `200`（同上） |
 * | `{"name":[]}` | `400` | `200`，`name` 落成 `""` |
 * | `{"id":P,"updaterId":"bad"}` | `400` | `200` |
 *
 * 逐列实测（`:48099`，`PUT /iot/{product,device}/update`，8 种垃圾值 × 35 列）：
 * **191 个格子**里两侧不一致，全部是「JVM 400 / TS 200」（另有 5 格 JVM 200 / TS 500，
 * 即 `installDate` 那一条）。
 *
 * ## 判据按**文档顺序**逐键走，第一条坏的就抛
 *
 * 实测（同一份请求体，只改键序）：
 *
 * ```
 * {"id":P,"createTime":"bad","deleted":"bad"}   → 400 `... java.time.LocalDateTime`   ← 时间报错
 * {"id":P,"deleted":"bad","createTime":"bad"}   → 400 `... java.lang.Integer`        ← deleted 报错
 * ```
 *
 * 所以这不是「按实体的属性顺序校验」，是 **Jackson 的流式顺序**：读到哪儿炸到哪儿。
 * 复刻方式是 `Object.entries(body)` —— `JSON.parse` 保留源文本的键序，这正是需要的那份顺序。
 *
 * ## 「两种 400 文案」与「一种 500」的边界
 *
 * 形状错误统一成 {@link LEGACY_BODY_SHAPE_ERROR}（本仓既有纪律：JVM 的 Jackson 英文栈
 * 不抄进契约，与 `legacyBody*` 全族同一处置）。但**有两条不能并进 400**：
 *
 * - `creator: {}` / `{"id":null}` / `{"id":""}` / `{"id":"null"}` → JVM **500**
 *   （Jimmer 拿不到目标实体、构造不出 Draft）。这是「服务端缺能力」，不是「客户端形状错」。
 * - 关联数组里 `[{}]` / `[{"name":"x"}]` → 同样 500（`NeitherIdNorKey`）。
 *
 * 两条都抛普通 `Error`（平台层 → 500），与 `requireId()` 同一处置。
 *
 * ## `Long?` 与「扁平 id 视图」是两套判据
 *
 * 同一个 `""`：`tenantId: ""` → `null`（列清空），而 `categoryId: ""` → **400**。
 * 后者是 Jimmer 生成的 `@IdView` 扁平属性，走纯 `Long` 通道、没有 null 字面量分支，
 * 即 `legacyBodyLongStrict()`。这条在 `legacy-body.ts` 里已经记过（`SystemMenu.parentId`
 * 那次），本模块只是把它套到 IoT 的五列上（`categoryId` / `protocolId` / `areaId` /
 * `creatorId` / `updaterId`）。
 *
 * `rulePlanId` **不在**这五列里：它不是 `@IdView` 而是普通 `Long?` 属性，所以
 * `""` / `"null"` 在那里是「清空」而不是 400（实测：同一次 sweeper 里唯一一格
 * `rulePlanId|emptystr` 判成「JVM 200 / TS 400」的就是这条）。
 *
 * ## `updater` 与 `creator` 不对称，且 `updater` **永远不落库**
 *
 * | 端点 / 提交 | JVM | 库里的 `updater` |
 * | --- | --- | --- |
 * | `updater: 1` / `"x"` / `[]` | `400`（反序列化不成 `SystemUser`） | 不变 |
 * | `updater: {}` / `{"id":null}` / `{"id":""}` | **`200`**（不报错、也不写） | 不变（`1`） |
 * | `updater: {"id":888}` / `{"id":1.9}` | `200` | **仍是 `1`** |
 * | `updater: {"id":true}` / `{"id":"abc"}` / `{"id":{}}` / `{"id":[]}` | `400` | 不变 |
 *
 * 原因：`updater` 是审计列，被 DraftInterceptor 用上下文用户覆盖，所以「提交了也不写」。
 * 而 `creator` **会**写（`update` / `upsert`：提交值优先，`null` 清空），于是它的
 * 「构造不出目标实体」就真能炸出来 —— 两个字段必须分开判。
 *
 * 注意 `updater` 空对象是 200 而 `creator` 空对象是 500：**不是笔误**，成因就是上面那条
 * 「写不写」。判据跟着「这一列到底有没有被用」走，而不是跟着类型走。
 */
import { platformError } from '@zjarlin/platform-http-contract/shared'
import { exactIntegerTextAt, jsonTokenText, stringifyJsonPreservingIntegers } from '@zjarlin/json-kit/shared'
import { parseJsonPreservingNumbers } from '../../shared/json-fidelity.ts'
import { displayConfigShapeOf } from './display-config-shape.ts'
import {
  LEGACY_BODY_SHAPE_ERROR,
  legacyBodyDateTime,
  legacyBodyInt,
  legacyBodyLocalDate,
  legacyBodyLong,
  legacyBodyLongStrict,
  legacyBodyText,
} from '@zjarlin/system-api/backend'

/**
 * 一个属性按哪套反序列化规则读。
 *
 * 这些名字是 **Jackson 侧的类型**，不是数据库列类型 —— 两者在本域里确实不同名：
 * `lat` / `lng` 在库上是 `numeric(19,2)`（`BigDecimal`）、`ratedCurrent` 是
 * `double precision`（`Double`），两套判据对 `"NaN"` 的答案相反。
 */
export type AssetFieldKind =
  /** `String?`：数字/布尔转文本，容器 400，`null` → NULL。 */
  | 'text'
  /** `Int?`：截断浮点、收数字串，`""` / `"null"` → NULL。 */
  | 'int'
  /** `Int?` 但这一列**不被写**（`deleted`）。 */
  | 'intIgnored'
  /** `Long?` 但这一列**不被写**（`tenantId`）。 */
  | 'longIgnored'
  /** `Long?`：同 `int` 但 64 位。 */
  | 'long'
  /** 扁平 `@IdView Long`：`""` / `"null"` 是 **400**，不是 NULL。 */
  | 'idView'
  /** 同 `idView` 但这一列**不被写**（`updaterId`：审计列由上下文覆盖）。 */
  | 'idViewIgnored'
  /** `LocalDateTime?`：平台格式 / ISO 两支，见 `legacyBodyDateTime()`。 */
  | 'dateTime'
  /** `LocalDateTime?` 但这一列**不被写**（`createTime` / `updateTime` 由拦截器接管）。 */
  | 'dateTimeIgnored'
  /** `LocalDate?`：`yyyy-MM-dd` / ISO / `[y,m,d]` / epochDay。 */
  | 'localDate'
  /** `BigDecimal`（PG `numeric`）：不收 `NaN` / `Infinity` / 十六进制。 */
  | 'decimal'
  /** `Double`：收 `NaN` / `Infinity` / `1e400`。 */
  | 'double'
  /** `@ManyToOne`：只收对象；内层 `id` 读不出 → **500**。 */
  | 'ref'
  /** `@ManyToOne` 但这一列**不会被写**（`updater`）：空对象也 200。 */
  | 'refIgnored'
  /**
   * 同 `ref`，但内层 `id` 读不出来时**不抛**（只在 `create` 上用，见
   * {@link ReadAssetOptions.looseCreator}）。
   */
  | 'refLoose'
  /** 设备的 `config`：只收对象，字符串也 400。 */
  | 'config'
  /** 设备的 `displayConfig`：收对象，也收「能 parse 成对象的字符串」。 */
  | 'displayConfig'

/** 一个属性落到哪一列、按哪套规则读。 */
export interface AssetFieldSpec {
  /** 列/模型的属性名（`category` / `protocol` / `area` 与扁平 id 共用同一列）。 */
  readonly column: string
  readonly kind: AssetFieldKind
  /**
   * 这一列的「构造不出目标实体」只在 `update` / `upsert` 上炸，`create` 上不炸。
   *
   * 目前只有 `creator` 一位：`create` 的 `creator` 由 DraftInterceptor 用上下文用户
   * 覆盖（Jimmer 不解析它），`update` / `upsert` 真的会去构造 —— 详见
   * {@link ReadAssetOptions.looseCreator}。
   */
  readonly looseOnCreate?: true
}

/**
 * 产品的可读属性表。
 *
 * 键是**请求体里的属性名**，`column` 是它落到的列 —— 两者只有三对不相等：
 * `category`→`categoryId`、`protocol`→`protocolId`、`creator`→`creator`（同名）。
 *
 * 不在表里的键（`sort` / `bogusKey` / `devices` 之外的一切）JVM 直接忽略：
 * 实测 `{"sort":5}` / `{"bogusKey":{}}` 都是 200 且库不动。
 */
export const PRODUCT_FIELDS: Readonly<Record<string, AssetFieldSpec>> = {
  id: { column: 'id', kind: 'long' },
  createTime: { column: 'createTime', kind: 'dateTimeIgnored' },
  updateTime: { column: 'updateTime', kind: 'dateTimeIgnored' },
  updater: { column: 'updater', kind: 'refIgnored' },
  creator: { column: 'creator', kind: 'ref', looseOnCreate: true },
  creatorId: { column: 'creator', kind: 'idView' },
  updaterId: { column: 'updater', kind: 'idViewIgnored' },
  deleted: { column: 'deleted', kind: 'intIgnored' },
  tenantId: { column: 'tenantId', kind: 'longIgnored' },
  name: { column: 'name', kind: 'text' },
  productKey: { column: 'productKey', kind: 'text' },
  manufacturer: { column: 'manufacturer', kind: 'text' },
  model: { column: 'model', kind: 'text' },
  icon: { column: 'icon', kind: 'text' },
  description: { column: 'description', kind: 'text' },
  remark: { column: 'remark', kind: 'text' },
  config: { column: 'config', kind: 'text' },
  useScenarios: { column: 'useScenarios', kind: 'text' },
  image: { column: 'image', kind: 'text' },
  namespace: { column: 'namespace', kind: 'text' },
  nodeType: { column: 'nodeType', kind: 'text' },
  dataFormat: { column: 'dataFormat', kind: 'int' },
  netType: { column: 'netType', kind: 'int' },
  authType: { column: 'authType', kind: 'int' },
  state: { column: 'state', kind: 'int' },
  categoryId: { column: 'categoryId', kind: 'idView' },
  category: { column: 'categoryId', kind: 'ref' },
  protocolId: { column: 'protocolId', kind: 'idView' },
  protocol: { column: 'protocolId', kind: 'ref' },
}

/**
 * 设备的可读属性表。
 *
 * 与产品不同的六处（都是实测出来的分叉）：
 *
 * 1. `onlineTime` / `offlineTime` / `activeTime` 是**可写**的 `LocalDateTime?` ——
 *    修之前 TS 侧连白名单都没有，`create` 提交它们静默丢字段；
 * 2. `installDate` 是 `LocalDate?`（判据见 `legacyBodyLocalDate()`），
 *    不是「取前 10 个字符」；
 * 3. `latitude` / `longitude` 是 `BigDecimal`、`ratedCurrent` / `topologyLimitCurrent`
 *    是 `Double` —— 对 `"NaN"` 的答案相反（前者 400、后者 200）；
 * 4. `config` / `displayConfig` 是两套 JSON 判据（见 `grm-asset-write.ts` 的 `DEVICE_JSON`）；
 * 5. `status` / `keepaliveTime` 是 `Int?`；
 * 6. `productId` / `product` 不在这张表里：它们先按 `Long` 反序列化、再由业务规则
 *    统一拒成 400（`产品归属请在设备的模型与装配页修改`），两条路都是 400，不需分。
 */
export const DEVICE_FIELDS: Readonly<Record<string, AssetFieldSpec>> = {
  id: { column: 'id', kind: 'long' },
  createTime: { column: 'createTime', kind: 'dateTimeIgnored' },
  updateTime: { column: 'updateTime', kind: 'dateTimeIgnored' },
  onlineTime: { column: 'onlineTime', kind: 'dateTime' },
  offlineTime: { column: 'offlineTime', kind: 'dateTime' },
  activeTime: { column: 'activeTime', kind: 'dateTime' },
  updater: { column: 'updater', kind: 'refIgnored' },
  creator: { column: 'creator', kind: 'ref', looseOnCreate: true },
  creatorId: { column: 'creator', kind: 'idView' },
  updaterId: { column: 'updater', kind: 'idViewIgnored' },
  deleted: { column: 'deleted', kind: 'intIgnored' },
  tenantId: { column: 'tenantId', kind: 'longIgnored' },
  name: { column: 'name', kind: 'text' },
  namespace: { column: 'namespace', kind: 'text' },
  nodeType: { column: 'nodeType', kind: 'text' },
  address: { column: 'address', kind: 'text' },
  image: { column: 'image', kind: 'text' },
  industryType: { column: 'industryType', kind: 'text' },
  serialNumber: { column: 'serialNumber', kind: 'text' },
  videoUrl: { column: 'videoUrl', kind: 'text' },
  deviceStatus: { column: 'deviceStatus', kind: 'text' },
  deviceKey: { column: 'deviceKey', kind: 'text' },
  status: { column: 'status', kind: 'int' },
  keepaliveTime: { column: 'keepaliveTime', kind: 'int' },
  installDate: { column: 'installDate', kind: 'localDate' },
  latitude: { column: 'latitude', kind: 'decimal' },
  longitude: { column: 'longitude', kind: 'decimal' },
  ratedCurrent: { column: 'ratedCurrent', kind: 'double' },
  topologyLimitCurrent: { column: 'topologyLimitCurrent', kind: 'double' },
  areaId: { column: 'areaId', kind: 'idView' },
  area: { column: 'areaId', kind: 'ref' },
  // `rulePlanId` 不是 `@IdView` 而是普通 `Long?` 属性 —— 判据差一格：同一个 `""`
  // 在 `areaId` / `categoryId` 上是 400、在这里是「清空」（实测 8 种垃圾值矩阵）。
  rulePlanId: { column: 'rulePlanId', kind: 'long' },
  config: { column: 'config', kind: 'config' },
  displayConfig: { column: 'displayConfig', kind: 'displayConfig' },
}

/**
 * 分类的属性表（两张分类表共用）。
 *
 * 分类**没有**审计列与 `deleted` 列（那两张表连这四列都没有），所以表里只有五个属性。
 * `sort` 只有产品分类有：设备分类提交 `sort` 在 JVM 上是 **200 且忽略**（实测
 * `device-category` 的 `sort` 八种垃圾值全 200），所以它不进设备分类的判据表。
 */
export const CATEGORY_FIELDS: Readonly<Record<string, AssetFieldSpec>> = {
  id: { column: 'id', kind: 'long' },
  name: { column: 'name', kind: 'text' },
  namespace: { column: 'namespace', kind: 'text' },
  nodeType: { column: 'nodeType', kind: 'text' },
}

/** 产品分类多一列 `sort`（`Int?`）。 */
export const PRODUCT_CATEGORY_FIELDS: Readonly<Record<string, AssetFieldSpec>> = {
  ...CATEGORY_FIELDS,
  sort: { column: 'sort', kind: 'int' },
}

/**
 * 三层里出现过的关联集合属性 → 落在哪个「列表槽」，以及它的元素形状。
 *
 * `scalar` 那一位是必须的：`categoryIds` 与 `categories` 指向**同一列**（设备的
 * `device_category_mapping`），但 `categoryIds:["1"]` 是合法入参、`categories:["1"]`
 * 是 400 —— Jackson 对前者的元素按 `Long` 读、对后者按 `IotDeviceCategory` 读。
 * 这两条实测过（`categoryIds` 收标量、`categories` 只收对象）。
 */
const ASSOCIATION_PROPERTIES: Readonly<Record<string, { slot: string; scalar: boolean }>> = {
  thingModels: { slot: 'thingModels', scalar: false },
  protocols: { slot: 'protocols', scalar: false },
  categories: { slot: 'categories', scalar: false },
  categoryIds: { slot: 'categories', scalar: true },
}

/**
 * 一份求和后的请求体：**已按文档顺序判过**、值已归一。
 *
 * `values` 的键是**列名**（`categoryId` 这类），`undefined` 不出现在里面 —— 「键缺失」
 * 与「显式 null」（`values[col] === null`）是两件事，整个写侧都靠这个区分。
 */
export interface AssetBodyValues {
  /** 主键（`Long?`；`""` / `"null"` 折成「没给」）。 */
  readonly id?: string | undefined
  readonly values: Record<string, unknown>
  /**
   * 「判过、但不落库」的那些列的**归一值**（目前只有 `deleted`）。
   *
   * 为什么回包需要它：`PUT`/`upsert` 命中已有行时，JVM 的回包会显示**提交值**
   * （库里不写），而那个提交值是**归一后**的 —— 实测 `deleted:"1"` 回 `1`、
   * `deleted:1.9` 也回 `1`（`Int` 截断）。TS 上一版直接把 body 里的原值吐回去，
   * 于是同一个请求一边回 `1`、一边回 `"1"`。
   */
  readonly echo: Record<string, unknown>
  /** 关联集合（`undefined` = 没提交；`[]` = 提交了空数组）。 */
  readonly thingModels?: readonly string[] | undefined
  readonly protocols?: readonly string[] | undefined
  readonly categories?: readonly string[] | undefined
  /** `categories` / `categoryIds` 是否出现过（`[]` 也算出现过）。 */
  readonly hasCategories: boolean
}

/** {@link readAssetBody} 的开关。 */
export interface ReadAssetOptions {
  /**
   * `creator` 的「构造不出目标实体」要不要炸。
   *
   * `create` 上**不炸**：那条路径的 `creator` 由 DraftInterceptor 用上下文用户覆盖，
   * Jimmer 从来不去构造那个目标实体，于是 `{"creator":{}}` / `{"id":null}` /
   * `{"id":""}` 都是 **200**（实测）。而 `update` / `upsert` 上同一个请求体是 **500**
   * —— 那两条路径真的会去解析 `creator`。
   *
   * 内层 `id` **能读出但读不成 Long**（`{"id":"abc"}`）在三种路径上都是 400：
   * 那是反序列化阶段的事，与「构造不构造」无关。
   */
  readonly looseCreator?: boolean
}

/**
 * 把一份请求体读成 {@link AssetBodyValues}。
 *
 * 顺序即判据：`Object.entries()` 是 `JSON.parse` 的键序，第一条坏值就地抛 400。
 * 同一列被两种写法命中（`category` 与 `categoryId`）时**后者赢** —— 实测
 * `{"categoryId":11,"category":{"id":22}}` 落 `22`，反过来落 `11`。
 */
export function readAssetBody(
  fields: Readonly<Record<string, AssetFieldSpec>>,
  body: Readonly<Record<string, unknown>>,
  options: ReadAssetOptions = {},
): AssetBodyValues {
  const values: Record<string, unknown> = {}
  const echo: Record<string, unknown> = {}
  const lists: Record<string, readonly string[]> = {}
  let id: string | undefined
  for (const [property, raw] of Object.entries(body)) {
    const association = ASSOCIATION_PROPERTIES[property]
    if (association !== undefined) {
      lists[association.slot] = associationIdsOf(raw, property, association.scalar)
      continue
    }
    const spec = fields[property]
    if (spec === undefined) continue
    const kind = spec.looseOnCreate === true && options.looseCreator === true ? 'refLoose' : spec.kind
    // 19 位整数：`coerceField` 内部把值包成 `{ [property]: raw }` 再交给
    // `legacyBody*`，那个包壳对象不在旁表里 —— 所以**在这里**按 (body, property)
    // 取一次原文再传下去。少这一步的症状是「主键指向另一行」，静默且可测。
    const coerced = coerceField(kind, raw, property, options, exactIntegerTextAt(body, property))
    if (spec.column === 'id') {
      id = coerced === null || coerced === undefined ? undefined : String(coerced)
      continue
    }
    // `*Ignored` 那几种**不落值**：那几列由拦截器 / 上下文 / `delete` 端点写。
    // 但值已经归一过了，回包要显示的是**这个**值，不是 body 里的原值。
    if (IGNORED_KINDS.has(spec.kind)) {
      if (coerced !== undefined && coerced !== null) echo[spec.column] = coerced
      continue
    }
    if (coerced === undefined) continue
    values[spec.column] = coerced
  }
  return {
    id,
    values,
    echo,
    ...(lists.thingModels === undefined ? {} : { thingModels: lists.thingModels }),
    ...(lists.protocols === undefined ? {} : { protocols: lists.protocols }),
    ...(lists.categories === undefined ? {} : { categories: lists.categories }),
    hasCategories: lists.categories !== undefined,
  }
}

/** 判形状、不落值的那几种（`updater` / `deleted` / `tenantId` / 两个时间戳）。 */
const IGNORED_KINDS: ReadonlySet<AssetFieldKind> = new Set<AssetFieldKind>([
  'refIgnored',
  'intIgnored',
  'longIgnored',
  'dateTimeIgnored',
  'idViewIgnored',
])

/** 一列按它的 Jackson 类型读。`undefined` = 「不落这一列」（只有 `updater` 会走）。 */
function coerceField(
  kind: AssetFieldKind,
  raw: unknown,
  property: string,
  options: ReadAssetOptions,
  /** 这个属性在**请求体原文**里的整数 token（旁表查询结果），见调用点注释。 */
  exactText?: string | undefined,
): unknown {
  const single = { [property]: raw }
  switch (kind) {
    case 'text':
      // 容器进文本列：JVM 报 `Cannot deserialize value of type java.lang.String from
      // Object value`。本仓不抄 Jackson 英文栈，但这个键名要留在文案里 ——
      // 「请求体里哪个字段坏了」是这条 400 唯一有用的信息。
      if (typeof raw === 'object' && raw !== null) {
        throw platformError('validation', `请求参数 ${property} 必须是字符串`)
      }
      return legacyBodyText(single, property, exactText)
    case 'int':
      return legacyBodyInt(single, property, exactText)
    case 'intIgnored': {
      // 判形状、不落值：`deleted` 由 `delete` 端点写，`create` / `update` 上的提交值被
      // Jimmer 的 `@LogicalDeleted` 与 DraftInterceptor 覆盖（实测 `deleted:1` 落库仍是 0）。
      return legacyBodyInt(single, property, exactText)
    }
    case 'longIgnored':
      // 同上：`tenantId` 恒写上下文租户（实测提交 9999 落库仍是 2002）。
      return legacyBodyLong(single, property, exactText)
    case 'long':
      return legacyBodyLong(single, property, exactText)
    case 'idView':
      return legacyBodyLongStrict(single, property, exactText)
    case 'idViewIgnored':
      // `updaterId` 与 `creatorId` 是同一份 `@IdView` 形状，但**写不写**不同：
      // `creatorId` 会改 `creator` 列，`updaterId` 提交什么都不改（`updater` 由
      // DraftInterceptor 用上下文用户覆盖 —— 实测 `updaterId:888` 落库仍是 `1`）。
      // 判据（`""` / `"null"` 是 400）照 `idView` 走，只是不落值。
      return legacyBodyLongStrict(single, property, exactText)
    case 'dateTime':
      return legacyBodyDateTime(single, property)
    case 'dateTimeIgnored': {
      // 判形状、不落值：`createTime` / `updateTime` 由两个 DraftInterceptor 接管
      // （实测提交 `2020-01-01 00:00:00` 落库仍是 `now()`）。
      return legacyBodyDateTime(single, property)
    }
    case 'localDate':
      return legacyBodyLocalDate(single, property)
    case 'decimal':
      return decimalOf(raw)
    case 'double':
      return doubleOf(raw)
    case 'ref':
      return associationIdOf(raw, property)
    case 'refLoose':
      return associationIdOfLoose(raw, property, options.looseCreator === true)
    case 'refIgnored':
      // 形状要判，值不要（见模块头「`updater` 永远不落库」）。空对象在这里合法，
      // 而 `creator` 的空对象是 500 —— 两个字段的判据**故意**不同。
      assertReferenceShape(raw, property)
      assertReferenceIdReadable(raw)
      return undefined
    case 'config':
      return configTextOf(raw, property)
    case 'displayConfig':
      return displayConfigTextOf(raw, property)
  }
}

/**
 * `BigDecimal`（PG `numeric`）的入参判据。
 *
 * 实测（`:48099`，`latitude` / `longitude` 各 14 种形状）：
 *
 * | 输入 | 结果 |
 * | --- | --- |
 * | `'1.5'` / `' 2.5 '` / `'.5'` / `'5.'` / `'+1'` / `'1e3'` | 值 |
 * | `''` / `'  '` / `'null'` / `null` | `null`（列清空） |
 * | `'NaN'` / `'Infinity'` / `'-Infinity'` | **400** |
 * | `'0x10'` / `'1,5'` / `'1_0'` | **400** |
 * | `'1e400'` | **500**（`BigDecimal` 构造成功但 PG 收不下，落到库错误） |
 * | 数字 `1.5` / 布尔 / 数组 / 对象 | 400（Jackson 不收容器） |
 *
 * `''` 折成 `null` 而不是 400：与 `legacyBodyInt()` 同一条（`BigDecimal` 的反序列化器
 * 也挂了 null 字面量识别）。而 `installDate` / `idView` 那两个通道**没有**这一条 ——
 * 同一个空串在三种类型上三个答案，这就是本模块存在的一半理由。
 */
function decimalOf(raw: unknown): number | null {
  if (raw === null) return null
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
    return raw
  }
  if (typeof raw !== 'string') throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
  const text = raw.trim()
  if (text.length === 0 || text === 'null') return null
  // Java 的 `BigDecimal` 收 `1e3` / `.5` / `5.` / `+1`，但不收 `NaN` / `Infinity` /
  // 十六进制 / 下划线分隔。用 `Number()` 判「能不能读成数」会把前三者的字符形态
  // 放宽到 `0x10`（`Number('0x10')` 是 16）与 `1_0`（`NaN`，恰好对）—— 所以先按
  // 十进制字面量的正则过一道，再交给 `Number()`。
  if (!/^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(text)) {
    throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
  }
  const parsed = Number(text)
  if (!Number.isFinite(parsed)) {
    // `1e400`：`BigDecimal` 侧读成一个巨大的数、随后 PG 拒收 —— 那是 500 不是 400。
    throw new Error(`数值 ${text} 超出双精度范围`)
  }
  return parsed
}

/**
 * `Double` 的入参判据 —— 与 {@link decimalOf} 只差两格。
 *
 * 实测（`ratedCurrent` / `topologyLimitCurrent`）：`'NaN'` / `'Infinity'` /
 * `'-Infinity'` 是 **200**（Java 的 `Double.valueOf` 认这三个字面量，PG 的
 * `double precision` 也存得下），`'1e400'` 同样是 200（变成 `Infinity`）。
 * 所以这里**不能**复用 {@link decimalOf}：同一份请求体在两列上一次 400 一次 200。
 */
function doubleOf(raw: unknown): number | null {
  if (raw === null) return null
  if (typeof raw === 'number') return raw
  if (typeof raw !== 'string') throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
  const text = raw.trim()
  if (text.length === 0 || text === 'null') return null
  if (text === 'NaN') return Number.NaN
  if (text === 'Infinity' || text === '+Infinity') return Number.POSITIVE_INFINITY
  if (text === '-Infinity') return Number.NEGATIVE_INFINITY
  if (!/^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(text)) {
    throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
  }
  return Number(text)
}

/**
 * `@ManyToOne` 的单数关联（`category` / `protocol` / `area` / `creator`）。
 *
 * 判据三条，实测（`:48099`）：
 *
 * | 提交 | JVM |
 * | --- | --- |
 * | `{"id":1}` / `{"id":"1"}` / `{"id":1.9}` | 值 |
 * | `null` | 列清空 |
 * | `'x'` / `1` / `[{...}]` | **400**（Jackson 构造不出对象） |
 * | `{}` / `{"id":null}` / `{"id":""}` / `{"id":"null"}` | **500**（Jimmer 拿不到目标） |
 * | `{"id":"abc"}` / `{"id":{}}` / `{"id":[]}` | **400**（内层 id 反序列化失败） |
 *
 * 「500 而不是 400」这一条与 `legacyBodyRef()` 同判据、同一段注释（那边是部门/岗位的
 * `parent`，本域是 `creator`）；不复用它是因为它把 400/500 的文案换成通用中文，
 * 而这里要把 400 统一成 {@link LEGACY_BODY_SHAPE_ERROR}、500 保留原样。
 */
function associationIdOf(raw: unknown, property: string): string | null {
  assertReferenceShape(raw, property)
  return referenceIdOf(raw, property)
}

/**
 * `ref` 的 `create` 变体：形状照判，但 `looksUnconstructible` 且允许宽松时回 `null`。
 *
 * 详见 {@link ReadAssetOptions.looseCreator}。
 */
function associationIdOfLoose(raw: unknown, property: string, loose: boolean): string | null {
  assertReferenceShape(raw, property)
  if (raw === null) return null
  const record = raw as Readonly<Record<string, unknown>>
  const id = record.id
  const missing = id === undefined || id === null
    || (typeof id === 'string' && (id.trim().length === 0 || id.trim() === 'null'))
  if (missing) {
    if (loose) return null
    throw new Error(`请求体 ${property} 缺少 id，无法构造关联实体`)
  }
  return legacyBodyLong(record, 'id') ?? null
}

/** 只判形状（`updater` 用：它不落库，但形状错了仍然是 400）。 */
function assertReferenceShape(raw: unknown, property: string): void {
  if (raw === null) return
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
  }
  void property
}

/**
 * 内层 `id` 的**可读性**判据：读不出（`true` / `"abc"` / `{}` / `[]`）→ 400。
 *
 * 与 {@link referenceIdOf} 的差别是「缺席」的判定：`referenceIdOf` 把
 * `{}` / `{"id":null}` / `{"id":""}` 当作**构造不出关联实体**（JVM 500），
 * 而 `updater` 这一列由 DraftInterceptor 覆盖、Jimmer 根本不构造，所以同样的
 * 三种形状是 **200**（实测 `{"updater":{}}` / `{"updater":{"id":null}}` /
 * `{"updater":{"id":""}}` 全部 200）。
 *
 * 所以这里只做一件事：**present 的 id 必须读得出 `Long`**。
 * `{"updater":{"id":true}}` / `{"id":"abc"}` / `{"id":{}}` / `{"id":[]}` 实测全是 400。
 */
function assertReferenceIdReadable(raw: unknown): void {
  if (raw === null) return
  const record = raw as Readonly<Record<string, unknown>>
  const inner = record.id
  const absent =
    inner === undefined ||
    inner === null ||
    (typeof inner === 'string' && (inner.trim().length === 0 || inner.trim() === 'null'))
  if (absent) return
  // `Long` 通道：只判「读不出就 400」，返回值不用（这一列不落值）。
  // 传**内层对象**而不是 `{ id: inner }` 包壳：旁表按父容器引用查，包壳查不到原文。
  legacyBodyLong(record, 'id')
}

/** 从已经过 {@link assertReferenceShape} 的对象里取 id；读不出就是 500。 */
function referenceIdOf(raw: unknown, property: string): string | null {
  if (raw === null) return null
  const record = raw as Readonly<Record<string, unknown>>
  const id = record.id
  if (id === undefined || id === null) {
    // Jimmer 侧：`IllegalArgumentException`（构造不出 `SystemUser` Draft）→ 500。
    throw new Error(`请求体 ${property} 缺少 id，无法构造关联实体`)
  }
  if (typeof id === 'string' && (id.trim().length === 0 || id.trim() === 'null')) {
    throw new Error(`请求体 ${property} 的 id 读不出主键，无法构造关联实体`)
  }
  // 内层 id 仍然是 `Long?`（`{"id":1.9}` → `1`，实测）。
  // 同样传**内层对象本身**，让旁表按 (record, "id") 取到 19 位原文。
  return legacyBodyLong(record, 'id') ?? null
}

/**
 * 设备的 `config`：**只收对象**，字符串也是 400。
 *
 * 实测 `config: '{}'`（一个能 parse 成对象的字符串）在 JVM 上是
 * `Cannot construct instance of IotDeviceConfig` —— 它连「JSON 文本」这个转义形状都不认。
 * 所以这里不做「先 parse 再判」的兜底。
 */
function configTextOf(raw: unknown, property: string): string | null {
  if (raw === null) return null
  // 旁表里记着内层 19 位整数的原文，`JSON.stringify` 看不到 —— 用保真序列化，
  // 否则 `{"config":{"big":2121000000000000009}}` 会落成 `…000`（静默损坏）。
  if (typeof raw === 'object' && !Array.isArray(raw)) return stringifyJsonPreservingIntegers(raw)
  throw platformError('validation', `请求参数 ${property} 必须是对象`)
}

/**
 * 设备的 `displayConfig`：收对象，也收**能 parse 成对象**的字符串。
 *
 * 与 {@link configTextOf} 的差别是实测的：`displayConfig: '{"twoDimensional":{"x":2}}'`
 * 在 JVM 上是 200 并落成一个真对象。空串 / `'null'` / `'abc'` / `'[1,2]'` 全 400。
 *
 * ## 落库的是 tagged 展开之后的复合对象
 *
 * JVM 在反序列化时就走 `IotDeviceDisplayConfigDeserializer`：`{"type":"2d",...}`
 * 落库后是 `{"twoDimensional":{...},"threeDimensional":null}`，`type` 键不会留下。
 * 所以这里不是「原样落文本」，而是先 {@link displayConfigShapeOf} 展开，再保真序列化。
 *
 * 字符串输入同样要展开：JVM 的 `unwrapLegacyString()` 先把文本解成 JsonNode，
 * 然后走**同一个** tagged 判定；对象与字符串两条路的落库形状一致。
 *
 * 解析字符串时用 {@link parseJsonPreservingNumbers} 而不是 `JSON.parse`：扩展字段里的
 * 19 位整数（`{"aaa":2121000000000000009}`）必须逐字落库，`JSON.parse` 会舍成
 * `…000`。保真标记在 `JSON.stringify` 里仍写数字字面量，不影响 `type` 的字符串判定。
 */
function displayConfigTextOf(raw: unknown, property: string): string | null {
  if (raw === null) return null
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    return stringifyJsonPreservingIntegers(displayConfigShapeOf(raw as Readonly<Record<string, unknown>>))
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    if (trimmed.length === 0) {
      throw platformError('validation', `请求参数 ${property} 不能是空字符串`)
    }
    const parsed = parseJsonObject(trimmed)
    if (parsed === undefined) {
      throw platformError('validation', `请求参数 ${property} 必须是 JSON 对象`)
    }
    return stringifyJsonPreservingIntegers(displayConfigShapeOf(parsed))
  }
  throw platformError('validation', `请求参数 ${property} 必须是 JSON 对象`)
}

function parseJsonObject(text: string): Readonly<Record<string, unknown>> | undefined {
  let parsed: unknown
  try {
    parsed = parseJsonPreservingNumbers(text)
  } catch {
    return undefined
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined
  // 保真数字标记（`JSON.rawJSON`）在 `typeof` 下也是对象：顶层 `"2121000000000000009"`
  // 必须判成「不是对象」，否则会被当成 `{rawJSON: …}` 落库。
  if (jsonTokenText(parsed) !== undefined) return undefined
  return parsed as Readonly<Record<string, unknown>>
}

/**
 * 关联集合（`thingModels` / `protocols` / `categories` / `categoryIds`）。
 *
 * 四条的判据分成两种，分界线是**元素按什么类型反序列化**（`scalar` 那一位）：
 *
 * | 属性 | 合法形状 | 元素读不出 id |
 * | --- | --- | --- |
 * | `thingModels` / `protocols` | `[{id}]`（`["1"]` 是 400） | **500**（`NeitherIdNorKey`） |
 * | `categories` | `[{id}]`（`["1"]` 是 400） | 500 |
 * | `categoryIds` | `["1"]` / `[1]`（`[{id}]` 是 **400**） | **400**（`Long` 反序列化失败） |
 *
 * `null` 与 `[]` 都是「清空」，但只有**提交过**才清（回 `[]` 而不是 `undefined`）。
 */
function associationIdsOf(raw: unknown, property: string, scalar: boolean): readonly string[] {
  if (raw === null) return []
  if (!Array.isArray(raw)) throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
  return raw.map((element, index) => {
    // 19 位编号的**数字**元素：旁表按 (数组, 下标) 给原文。
    // 判据仍按数字走 —— 原文只影响取值，不改判「数字 vs 对象」的协议形状。
    if (typeof element === 'number') {
      const exact = exactIntegerTextAt(raw, index)
      if (exact !== undefined) {
        if (!scalar) throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
        return exact
      }
    }
    if (typeof element === 'string' || typeof element === 'number') {
      // 标量元素只对 `categoryIds` 合法：`thingModels: ["1"]` 在 JVM 上是 400
      // （`Cannot deserialize value of type IotThingModel from String`）。
      if (!scalar) throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
      const parsed = legacyBodyLong({ element }, 'element', exactIntegerTextAt(raw, index))
      if (parsed === undefined || parsed === null) {
        throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
      }
      return parsed
    }
    // 反过来也一样：`categoryIds: [{id:"1"}]` 在 JVM 上是 400（`Long` 收不了对象）。
    if (scalar) throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
    // `[null]`（对象数组位置）是 **500**，不是 400 —— 实测 `thingModels:[null]` /
    // `categories:[null]` 都炸在 Jimmer 的 `NeitherIdNorKey` 上。数组 / 标量元素
    // 仍是 400（Jackson 在那里就构造不出对象）。
    if (element === null) {
      throw new Error('关联集合的元素是 null，无法构造目标实体')
    }
    void property
    if (typeof element !== 'object' || Array.isArray(element)) {
      throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
    }
    const record = element as Readonly<Record<string, unknown>>
    const id = record.id
    // `[{}]` / `[{"name":"x"}]`：Jimmer 的 `NeitherIdNorKey` → 500。
    if (id === undefined || id === null
      || (typeof id === 'string' && (id.trim().length === 0 || id.trim() === 'null'))) {
      throw new Error('关联集合的元素缺少主键，无法构造目标实体')
    }
    const parsed = legacyBodyLong(record, 'id')
    if (parsed === undefined || parsed === null) {
      throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
    }
    return parsed
  })
}
