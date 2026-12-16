/**
 * IoT 装配功能包的对外契约。
 *
 * 这里回答三个问题：
 *   1. 装配域的对象长什么样（`AssemblyView` / `AssemblyConfiguration` / 物模型文档 …）；
 *   2. 协议接入域的对象长什么样（绑定与映射 …；`Capability` / `JsonSchema` 由驱动包定义、此处再导出）；
 *   3. 页面能向服务要什么（`IotAssemblyService` / `IotIngestionService` /
 *      `IotComponentLibraryService` 三个抽象类 token）。
 *
 * 切片目录里的 `assembly/shared/types.ts` 与 `ingestion/types.ts` 只是再导出，
 * 定义只有这一份：同一个后端契约不允许在两个切片各镜像一遍。
 */

// ---------------------------------------------------------------------------
// 驱动域类型（再导出；定义在 `@zjarlin/iot-driver-ui/shared`）
// ---------------------------------------------------------------------------

/**
 * 私有能力（产品/设备自定、不进模型库的 WoT 片段）的纯逻辑。
 *
 * 前后端**共用一份**：页面要按它渲染 affordance 与校验标识，服务端要按它把
 * 私有能力并进本体命名空间。放在两处各写一遍，症状是「页面显示了、后端不认」。
 */
export {
  PRIVATE_MODEL_SECTIONS,
  composeCoreSections,
  coreConflicts,
  emptySections,
  hasCapabilities,
  invalidIdentifiers,
  sectionsOf,
  serializeSections,
} from './private-model.ts'
export type { SectionBundle, SectionDefinitions } from './private-model.ts'

/**
 * 驱动目录的四份契约对象**定义在驱动包**，这里只再导出。
 *
 * 判据是「谁生产谁定义」：`DriverDescriptor` / `Capability` / `JsonSchema` /
 * `MappingMode` 的生产者全在 `iot-driver` 的 `backend/catalog/*`，装配包只是
 * 消费者（工作台选协议、面板渲染 schema）。定义放在装配包会让驱动包为了拿到
 * 自己的返回类型反向依赖装配包 —— 那正是拆包前 `driver-catalog.ts` 的处境。
 *
 * 装配侧 59 处 import 走的是这一层，所以迁移不动任何调用点。
 */
export type {
  Capability,
  DriverDescriptor,
  DriverOption,
  DriverOptionScope,
  JsonSchema,
  MappingMode
} from '@zjarlin/iot-driver-ui/shared'

/**
 * 同上四份的**本地可见**副本。
 *
 * `export type { … } from '…'` 只把名字挂到本模块的导出面，**不**把它们带进本文件的
 * 作用域 —— 本文件下面还有几处自己用到它们（`ComponentDefinition.protocol`、
 * `ConnectionConfiguration` 的 options、能力清单的返回类型）。只写再导出会报
 * TS2304「Cannot find name」，而报错位置在这些结构体定义里，看起来像「类型没定义」。
 */
import type { Capability, DriverDescriptor, JsonSchema, MappingMode } from '@zjarlin/iot-driver-ui/shared'
import type { DeviceEventTypeBrowseOptions, DeviceEventTypeNode } from '@zjarlin/device-client-ts/shared'

// ---------------------------------------------------------------------------
// 装配域（物模型、组件实例、连接、点位、动作、事件）
// ---------------------------------------------------------------------------

export interface ModelDocument { id: string; key: string; version: number; title: string; document: string; referenceCount?: number }
/**
 * 组件库条目：组件就是「一种协议 + 一个物模型」（如 Modbus 电表、Modbus 三色灯）。
 * 组件属于租户、不绑定现场连接；键与标题由服务端派生，向导只让用户选协议和物模型。
 *
 * `protocol` 里的 `properties` 不再承载寄存器地址：组件只管定义「有哪些属性」，
 * 取哪个寄存器、换算多少，要到设备「接入」页按实例填（plc4x 上下文绑定在设备侧）。
 */
export interface ComponentDefinition {
  id: string
  key: string
  title: string
  modelId: string
  protocol: ComponentProtocol
}
/**
 * 装配里的组件实例：这台设备装了哪一个组件、第几个、接哪条现场连接。
 * `key`/`title`/`modelId`/`protocol` 由组件库回填，前端只提交 `catalogId` 与 `instanceKey`。
 */
export interface ComponentInstance {
  id?: string; catalogId?: string | null
  key: string; instanceKey: string; title: string; modelId: string
  protocol?: ComponentProtocol | null; connectionId?: string | null
}
export interface ComponentProtocol {
  driverId: string; protocolCode: string
  /**
   * 模板点位。**新建组件恒为空数组**：组件定义不关心寄存器。
   *
   * 保留这个字段是为了读回存量组件（改造前填过模板地址）。设备侧的现场点位
   * 只来自「接入」页，装配保存不会再从这里补点，所以存量的模板地址也不会
   * 再被灌进设备。
   */
  properties: ComponentProperty[]
}
/** 存量组件的模板点位形状；只读路径会见到，写入路径不再产生新的值。 */
export interface ComponentProperty {
  key: string; readAddress?: string; writeAddress?: string; scale: number; offset: number
}
export interface ConnectionConfiguration {
  id?: string; name: string; protocolCode: string; driverId: string; connectionString: string
  timeoutMillis: number; intervalMillis: number; enabled: boolean
}
export interface PropertyConfiguration {
  id?: string; key: string; connectionId: string; readAddress?: string; writeAddress?: string; scale: number; offset: number; quadratic: number
  /** 自定义点类型（白皮书 §5.7.7）；默认 NUMERIC。 */
  pointType?: string
  /**
   * 自定义点参数（白皮书 §5.7.7）。当前用于挂字典绑定：
   * `dictType` 引用系统字典，`valueMap` 为内联「值→含义」映射。
   */
  parameters?: Record<string, any>
  /** 历史保存精度（百分数，白皮书 §5.2.5）；空表示不压缩。 */
  historyPrecision?: number | null
}
export interface ActionStep { kind: 'WRITE' | 'WAIT' | 'DELAY'; propertyKey?: string; value?: unknown; inputKey?: string; timeoutMillis: number; delayMillis: number }
export interface ActionBinding { key: string; connectionId?: string; objectAddress?: string; methodAddress?: string; argumentKeys: string[]; steps: ActionStep[] }
export interface EventSubscriptionConfiguration {
  address: string
  fields: string[]
  /**
   * 协议原生事件类型；只对提供类型筛选能力的协议生效。
   *
   * OPC UA 使用 EventType NodeId 列表，空列表表示接收事件源上的全部类型。
   * MQTT 等没有类型维度的协议拒绝非空值，避免保存成功后在运行期静默放宽。
   */
  eventTypes?: string[]
}
export interface EventBinding { key: string; connectionId?: string; subscription?: EventSubscriptionConfiguration; condition?: { propertyKey: string; operator: string; value: unknown }; intervalMillis: number }
export interface AssemblyConfiguration {
  /**
   * 本体模型的 id。**可空**：`data class AssemblyConfiguration(val modelId: String? = null, …)`
   * 上 Jackson 恒出键、无模型时给 `null`，所以这里的类型必须允许 `null` 而不只是缺席
   * （`modelId?: string` 会让服务端「按契约恒出 `null`」编译不过 —— 实测 TS2322）。
   */
  expectedRevision: string; modelId?: string | null; productId?: string | null; components: ComponentInstance[]
  connections: ConnectionConfiguration[]; properties: PropertyConfiguration[]; actions: ActionBinding[]; events: EventBinding[]; enabled: boolean
  /**
   * 本体协议：装配自身讲哪一种协议。点位键不带组件前缀。
   *
   * 寄存器地址、倍率与偏移属于设备的 plc4x 上下文绑定，在「接入」页按实例填写；
   * 写侧保存时只保留协议种类，`properties` 恒为空数组。字段仍可读回存量模板地址，
   * 用于迁移提示与旧条目审计。
   */
  protocol?: ComponentProtocol | null
  /** 设备本体绑定的现场连接；产品模板为空。 */
  connectionId?: string | null
  /**
   * 私有能力：本产品/设备自己定义、**不进模型库**的 WoT 片段（`properties` / `actions` / `events`）。
   *
   * 为什么是「片段」而不是又一份模型文档：模型库里的每一行都是一个**有版本、可被别的
   * 产品复用、删除前要查引用**的资产，而私有能力恰恰是「只属于这一台、改了不许影响别人」
   * 的那部分。把它塞进模型库会让一次现场微调变成一次全租户可见的版本发布，也会在
   * `availableModels` 里长出一堆只被一台设备用过的条目。
   *
   * 键（`properties` 等三段的键）与本体模型同处一个命名空间、**不带前缀**：点位绑定、
   * 告警与组态按完整标识对齐，私有属性与本体模型的属性在这一层没有区别。与组件组合后的
   * 冲突由 `assembly-plan` 的「组合后的能力标识冲突」统一兜底。
   *
   * JSON 文本而不是对象：它与 `iot_assembly_state.private_model` 那一列一一对应，
   * 读侧恒出键（无私有能力时为 `null`），与 `modelId` / `protocol` 同一口径。
   */
  privateModel?: string | null
}
export interface AssemblyView {
  owner: { kind: 'DEVICE' | 'PRODUCT'; id: string }
  nodeId: string; revision: string; configuration: AssemblyConfiguration; models: ModelDocument[]
  interactions: { id: string; key: string; kind: string }[]
}
export interface Affordance { key: string; title: string; kind: 'PROPERTY' | 'ACTION' | 'EVENT'; schema: Record<string, any> }
/**
 * 一次采样。
 *
 * `sourceTimeMillis` 与 `error` 在**协议响应里恒出键**：Kotlin `PropertySample`
 * 的两个 `Long?` / `String?` 位在 Jackson 里恒序列化（无值时是 `null`）。服务端
 * 出参一律补齐这两个键（`null` 也是值），而**构造**这一侧保持可选：采集 worker
 * 手里就是「没有源时间戳 / 没有错误」，逼它写 `null` 只是噪声。
 *
 * 也就是说：这个类型的 `?` 描述的是**写入侧**，读侧的两条查询（`observationOf()`）
 * 负责把键补满。两侧都读这一份类型，不要另抄一个「wire 形状」——两份形状的
 * 分叉不会报错，只会让某一条端点在某个分支上少一个键（正是这一轮修掉的缺陷）。
 */
export interface PropertySample {
  propertyId: string; key: string; value: unknown; rawValue: unknown; quality: string
  sourceTimeMillis?: number | null; error?: string | null
}
export interface Observation { id: string; sampledAt: string; sample: PropertySample }
/**
 * 一次写/调用记录。`completedAt` 恒出键（未完成时 `null`），见 {@link PropertySample}。
 * `createdAt` 来自 `Instant`，按 JVM `Instant.toString()` 的形状给出。
 */
export interface OperationRecord { id: string; requestKey: string; kind: string; key: string; state: string; input: unknown; result: unknown; createdAt: string; completedAt: string | null }

/**
 * 绑定表上与 JVM 响应**一一对应**的那些键。
 *
 * `configuration` 的类型是 `unknown` 而不是 `Record<string, unknown>`，这是协议事实：
 * 那一列在真库上是 `jsonb`、在 Kotlin 侧是 `Object?`（`simple-json`），Jackson
 * 序列化**不做收窄** —— 标量、数组、null 都是合法响应。实测过这几种：
 *
 * | 库里 | 响应 |
 * | --- | --- |
 * | `{"a":1}` | `{"a":1}` |
 * | `[]` | `[]` |
 * | `"zz"` | `"zz"` |
 * | `1` | `1` |
 * | `NULL` | `null` |
 *
 * 声明成 `Record<string, unknown>` 会让**读代码的人**以为它一定是对象，于是写出
 * `configuration.mappingMode` 这种在「库里存的是数组」时静默拿到 `undefined` 的取法。
 * 真正要按对象用它的地方（`useIngestionConfiguration`）自己做收窄 —— 那里本来就
 * 需要处理「老数据没有这个键」的情况，收窄是同一件事的延伸。
 */
interface BindingRowBase {
  id?: string | number
  createTime?: string
  updateTime?: string
  tenantId?: string | number | null
  status: number
  /** 绑定挂在哪一个装配节点上（`iot_node.id`）。前端首屏靠它把绑定挂回装配树。 */
  ownerNodeId?: string | number | null
  capabilityKey?: string | null
  capabilityVersion?: string | null
  configuration: unknown
}

export interface ConnectionBinding extends BindingRowBase {}

export interface ThingBinding extends BindingRowBase {
  /**
   * 关联物模型的 id（契约里的 id 视图，`referencePropertyName: 'thingModel'`）。
   *
   * **可以是 `null`**：关联目标被逻辑删除（`iot_thing_model.deleted = 1`）时，
   * JVM 给 `"thingModelId": null`（键仍在、值为 null），同时不给 `thingModel`。
   * 声明成非空会让读侧不得不「把不可见的外键当可见」交出去 —— 那是一条读错。
   */
  thingModelId: string | number | null
  connectionBindingId?: string | number | null
  /** 关联的物模型（`fetchPaths` 里的 `thingModel.*`）；被逻辑删除时缺席。 */
  thingModel?: unknown
  localConnectionKey?: string
}

/** 映射目标：当前产品/设备有效物模型里的一个属性项。 */
export interface ThingModel {
  /** 属性的完整标识（本体为 identifier，组件为 组件键.实例键.identifier）。 */
  id: string
  identifier: string
  name?: string
  kind: 'PROPERTY'
}

export interface DecodedEvent {
  eventType: string
  sourceNodeKey?: string
  thingIdentifier: string
  value?: unknown
  occurredAtEpochMillis?: number
  attributes?: Record<string, string>
}

export interface OutboundPreview {
  channel: string
  payload: string
  payloadEncoding: string
  attributes: Record<string, string>
}

/**
 * 编辑侧草稿：把 `configuration` 收窄成**对象**。
 *
 * 服务端契约里它是 `unknown`（`jsonb` 列，标量 / 数组都合法，见 {@link BindingRowBase}），
 * 但接入面板的编辑模型是一个「表单值对象」：`SchemaFields` 按 `v-model` 整块改写它，
 * 各条映射逻辑也是 `Object.entries(...)` / 展开 / `delete` 按对象用。
 *
 * 这层收窄只发生在**唯一入口**（`useIngestionConfiguration` 的 `bootstrap()` 里
 * `draftOf()`），于是：
 *
 * - 类型上不再谎报「服务端一定给对象」，读服务端原始响应的代码必须显式面对 `unknown`；
 * - 编辑逻辑不必处处 `isJsonObject()` —— 那样每个 `thing.configuration.foo` 都要先判一次，
 *   而它们在同一个对象上重复判同一件事。
 *
 * ## 载入时「不是对象」的存量配置按 `{}` 起
 *
 * 读侧原样返回它们（那是对协议的忠实），但编辑模型表达不出标量 / 数组。这里选
 * `{}` 而不是「保住原值」，因为旧写法（类型谎报成 `Record`）在这两种值上都会出事：
 *
 * | 库里 | 旧写法（类型说对象、值是标量/数组） | 现在 |
 * | --- | --- | --- |
 * | `"zz"` | `normalizeGenericThing()` 里 `config.mappingMode = …` 对字面量赋值，严格模式下 **TypeError**（整页载入崩） | `{}`，表单显示「未配置」 |
 * | `[]` | `{ …[] }` → `{}`，但只要有任何写回就带出 `{"0":…}` 这类下标键 | `{}` |
 *
 * 代价是「用户在面板里编辑后保存」会把这行的 `configuration` 写成对象 —— 但那一列
 * 是 `NOT NULL` 且运行时要读 `transport` / `mappings`，标量 / 数组本来就**解码不出任何东西**，
 * 属于「必须重填」的坏数据。让它显式变成空配置，好过让整页崩掉、也好过写进下标键。
 */
export interface DraftConfiguration {
  [key: string]: unknown
}

export type ConnectionDraft = Omit<ConnectionBinding, 'configuration'> & {
  key: string
  configuration: DraftConfiguration
}
export type ThingDraft = Omit<ThingBinding, 'configuration'> & {
  key: string
  configuration: DraftConfiguration
}


/** 接入绑定分两类：现场连接绑定与点位绑定，接口前缀与字段集都不同。 */
export type IngestionBindingKind = 'connection' | 'thing'

/** 接入面板首屏：装配交互项 + 两类绑定 + 通用 schema。 */
export interface IngestionBootstrap {
  assembly: AssemblyView
  connections: ConnectionBinding[]
  things: ThingBinding[]
  connectionSchema: JsonSchema
  bindingSchema: JsonSchema
}

// ---------------------------------------------------------------------------
// 服务的入参与出参补充类型（只描述契约形状，不含实现）
// ---------------------------------------------------------------------------

/** 装配的所有者：产品模板或设备实例。 */
export type AssemblyOwnerKind = 'device' | 'product'

/** 装配工作台的寻址：所有者类型 + 业务 id（`/iot/{kind}/assembly?id=`） 。 */
export interface AssemblyTarget {
  kind: AssemblyOwnerKind
  id: string
}

/** 物模型库检索：关键词、是否只要最新版、条数上限都由服务端过滤。 */
export interface AssemblyModelQuery {
  keyword?: string
  latestOnly?: boolean
  limit?: number
}

/**
 * 单条现场连接的运行状态；`state` 是后端枚举（RUNNING / DEGRADED / DISABLED …）。
 *
 * `lastAttemptAt` / `lastSuccessAt` / `error` 三个可空位**恒出键**（见
 * {@link PropertySample}）。
 */
export interface ConnectionStatusView {
  connectionId: string
  state: string
  lastAttemptAt: string | null
  lastSuccessAt: string | null
  error: string | null
}

/**
 * 设备列表每行的运行时总览：由批量端点一次返回，不在前端逐台调用 `/latest` + `/status`。
 *
 * `connectionState` 取所有连接里最差的一档；`pointCount` / `abnormalPointCount`
 * 来自 `iot_aggregate_latest`，`lastSampledAt` 是落库时刻（不是设备源时间）。
 */
export interface AssemblyOverviewView {
  deviceId: string
  enabled: boolean
  revision: string | null
  connectionState: string
  lastSampledAt: string | null
  pointCount: number
  abnormalPointCount: number
  /** 活跃告警条数（`alarm_status IN ('ACTIVE','ACKNOWLEDGED')`）；无告警为 0。 */
  activeAlarmCount: number
  /** 活跃告警里的最高级别（归一后为 '1'/'3'/'5'）；无告警为 null。 */
  alarmLevel: string | null
  /**
   * 活跃告警按等级分组的条数，按严重度降序（如 `[{level:'3',count:1},{level:'1',count:1}]`）。
   * 列表徽标按等级分别出标签，避免用最高等级配总数把低等级告警误标成高等级。
   */
  alarmLevels: ReadonlyArray<{ readonly level: string; readonly count: number }>
}

/**
 * 装配事件流：`id` 递增，客户端用 `after` 做增量拉取。
 *
 * `sourceTime` 恒出键（`Instant?`，无源时间戳时 `null`）。
 */
export interface AssemblyEventView {
  id: string
  key: string
  source: string
  /** MQTT 实际命中的主题；OPC UA 与旧事件省略该键。 */
  sourceChannel?: string
  data: unknown
  receivedAt: string
  sourceTime: string | null
}

/** 采集历史的一页；`total` 可能是 Long 序列化后的字符串。 */
export interface AssemblyHistoryPage {
  list: Observation[]
  total: number | string
}

/** 采集历史查询参数：时间窗、分页与点位筛选同进同出，翻页不会串点位。 */
export interface AssemblyHistoryQuery {
  pageNo: number
  pageSize: number
  from: string
  to: string
  propertyKey?: string
}

/** 写点位 / 调用动作；`requestKey` 让重复提交在服务端幂等。 */
export type AssemblyOperationKind = 'write' | 'invoke'

export interface AssemblyOperationInput {
  expectedRevision?: string
  key: string
  value: unknown
  requestKey: string
}

/** 机型下拉项：设备只关心 id 与名字。 */
export interface ProductOptionView {
  id: string
  name: string
}

/** 「从别的设备拷贝」的来源候选：设备 id + 展示名 + 现场标识（重名时用来分辨）。 */
export interface DeviceOptionView {
  id: string
  name: string
  serialNumber?: string | null
}

/** 证书上传：`kind` 决定落哪个证书槽位（client-certificate / trust-certificates …）。 */
export interface CertificateUploadInput {
  kind: string
  file: Blob
  signal?: AbortSignal
}

/** 证书上传结果：后端返回 `cert://<文件名>` 逻辑引用，`path` 只作旧版本兼容回退。 */
export interface CertificateUploadResult {
  data?: { reference?: string; path?: string }
  reference?: string
  path?: string
}

/** 协议预览的两种方向。 */
export type IngestionPreviewMode = 'decode' | 'encode'

/** 协议预览入参：解码看原始报文，编码看目标属性与参数。 */
export interface IngestionPreviewInput {
  capabilityKey: string | null
  config: Record<string, unknown>
  context: Record<string, unknown> | null
  attributes: Record<string, string>
  channel?: string
  payload?: string
  payloadEncoding?: string
  thingIdentifier?: string
  /** 编码模板里的 `{sourceNodeKey}`；旧 JVM 请求可选，缺省按空串渲染。 */
  sourceNodeKey?: string
  parameters?: Record<string, unknown>
}

/** 新建资源接口返回主键；后端可能直接返回 id，也可能返回 `{ id }`。 */
export type SavedId = string | number | { id: string | number }



// ---------------------------------------------------------------------------
// 服务契约（抽象类即运行时 token）
// ---------------------------------------------------------------------------

/**
 * 装配工作台的数据入口。
 *
 * 所有方法都带 `target`：页面知道自己正在编辑哪个产品/设备，服务不需要
 * 记住「当前是谁」，因此同一个页面可以并行打开两个所有者而不串数据。
 */
export abstract class IotAssemblyService {
  /** 一次取齐工作台首屏：装配视图、模型库、协议能力。 */
  abstract load(target: AssemblyTarget): Promise<{
    assembly: AssemblyView
    models: ModelDocument[]
    drivers: DriverDescriptor[]
  }>

  /** 保存装配配置（`enabled` 决定这次保存是否同时启用采集）。 */
  abstract save(target: AssemblyTarget, configuration: AssemblyConfiguration, enabled: boolean): Promise<AssemblyView>

  /** 停止采集：连接与点位配置保留，只是不再轮询。 */
  abstract stop(target: AssemblyTarget): Promise<AssemblyView>

  /** 把机型的成套清单整份套到这台设备上。 */
  abstract applyProduct(target: AssemblyTarget, productId: string, expectedRevision?: string): Promise<AssemblyView>

  /** 装配描述文件（供排障与导出）。 */
  abstract describe(target: AssemblyTarget): Promise<Blob>

  /** 有效物模型：本体字段 + 各组件实例字段（键已带组件前缀）。 */
  abstract effectiveModel(target: AssemblyTarget): Promise<string>

  /** 物模型库分页/检索：关键词、最新版过滤与条数上限都由服务端处理。 */
  abstract listModels(target: AssemblyTarget, query?: AssemblyModelQuery): Promise<ModelDocument[]>

  /** 发布一个物模型版本到租户模型库。 */
  abstract publishModel(target: AssemblyTarget, key: string, document: string): Promise<ModelDocument>

  /** 删除物模型版本；仍有装配引用时由后端拒绝。 */
  abstract removeModel(target: AssemblyTarget, id: string): Promise<void>

  /** 装配已声明的现场连接（接入向导里复用的那批）。 */
  abstract listConnections(target: AssemblyTarget): Promise<ConnectionConfiguration[]>

  /** 沿协议地址空间浏览事件类型树；当前由 OPC UA 实现。 */
  abstract browseEventTypes(
    target: AssemblyTarget,
    connectionId: string,
    options?: DeviceEventTypeBrowseOptions,
  ): Promise<DeviceEventTypeNode>

  /** 读一次点位实时值（不依赖采集是否启用）。 */
  abstract readPoints(target: AssemblyTarget, component?: string): Promise<PropertySample[]>

  /** 最近一次采样。 */
  abstract latest(target: AssemblyTarget): Promise<Observation[]>

  /** 各现场连接的运行状态。 */
  abstract status(target: AssemblyTarget): Promise<ConnectionStatusView[]>

  /** 一批设备的运行时总览（设备列表页用；ids 为设备 id）。 */
  abstract overview(ids: readonly string[]): Promise<AssemblyOverviewView[]>

  /** 最近的写/调用操作记录。 */
  abstract operations(target: AssemblyTarget): Promise<OperationRecord[]>

  /** 增量事件流：`after` 是上一批最后一条的 id。 */
  abstract events(target: AssemblyTarget, after?: string): Promise<AssemblyEventView[]>

  /** 采集历史一页。 */
  abstract history(target: AssemblyTarget, query: AssemblyHistoryQuery): Promise<AssemblyHistoryPage>

  /** 写点位。 */
  abstract write(target: AssemblyTarget, input: AssemblyOperationInput): Promise<OperationRecord>

  /** 调用动作。 */
  abstract invoke(target: AssemblyTarget, input: AssemblyOperationInput): Promise<OperationRecord>

  /** 机型下拉：设备套用成套清单时选择来源产品。 */
  abstract productOptions(): Promise<ProductOptionView[]>

  /**
   * 设备候选：从别的设备拷贝装配时选择来源。
   *
   * `keyword` 走服务端 `deviceName` 过滤（`GET /iot/device/page` 的既有查询字段），
   * 不是把整张设备表拉到前端再筛 —— 现场几百台设备时那一次请求就是几 MB。
   */
  abstract deviceOptions(keyword?: string): Promise<DeviceOptionView[]>

  /**
   * 按目标读取另一台设备/产品的装配视图（只读）。
   *
   * 拷贝走它而不是自己拼 `/iot/{kind}/assembly`：算「另一台设备」是业务语义，
   * 页面不该知道端点前缀怎么拼；同时也让「来源必须是设备」这条判据留在服务侧。
   */
  abstract loadAssembly(target: AssemblyTarget): Promise<AssemblyView>

  /** OPC UA 证书上传；返回 `cert://<文件名>` 逻辑引用。 */
  abstract uploadCertificate(input: CertificateUploadInput): Promise<CertificateUploadResult>
}

/**
 * 组件库（租户级共享）：组件 = 一种协议 + 一个物模型，不挂在具体产品/设备下。
 */
export abstract class IotComponentLibraryService {
  abstract list(keyword?: string): Promise<ComponentDefinition[]>
  abstract drivers(): Promise<DriverDescriptor[]>
  abstract models(query?: { keyword?: string }): Promise<ModelDocument[]>
  abstract model(id: string): Promise<ModelDocument>
  abstract publishModel(key: string, document: string): Promise<ModelDocument>
  abstract save(definition: ComponentDefinition): Promise<ComponentDefinition>
  abstract remove(id: string): Promise<void>
}

/** 协议接入（连接绑定 + 点位绑定 + 报文预览）。 */
export abstract class IotIngestionService {
  abstract listCapabilities(): Promise<Capability[]>

  /** 接入面板首屏：装配交互项、两类绑定、两份通用 schema。 */
  abstract bootstrap(target: AssemblyTarget): Promise<IngestionBootstrap>

  /** 新建绑定；后端可能直接回主键，也可能回 `{ id }`。 */
  abstract createBinding(kind: IngestionBindingKind, payload: Record<string, unknown>): Promise<SavedId>

  abstract updateBinding(kind: IngestionBindingKind, payload: Record<string, unknown>): Promise<void>

  abstract deleteBinding(kind: IngestionBindingKind, id: string | number): Promise<void>

  /** 解码/编码预览：不落库，只回答「这包报文会解成什么」。 */
  abstract preview(mode: IngestionPreviewMode, input: IngestionPreviewInput): Promise<unknown>
}
