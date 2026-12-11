/**
 * 设备遥测数据的公共形状。
 *
 * 这些类型既被宿主页面（`frontend/views/iot-device-data`）使用，也被独立消费入口
 * （`frontend/standalone`）使用。所以它们**不能**依赖 Cordis、HTTP 适配器或任何
 * 宿主端口 —— 否则安装 `@zjarlin/iot-data-ui` 的消费方会被迫装上整个宿主。
 *
 * `EntityId` / `EntityInput` / `PageResult` 的平台定义在 `@zjarlin/grm-db-core`；
 * 这里保留结构相同的本地声明，因为独立形态的 tarball 只允许 `vue` 一个外链，
 * 声明文件里出现 `@zjarlin/*` 会让没装宿主的消费方解析不到。改这里时要同步那一份。
 */
export type EntityId = string | number

/** 动态查询条件；页面与 SPI 都只把它当「键值对」透传。 */
export type EntityInput = Record<string, unknown>

export type ServiceToken<T> = symbol & { readonly __serviceType?: T }

/** 分页结果。`total` 统一收成 number：后端可能返回字符串形式的 Long。 */
export interface PageResult<T> {
  list: T[]
  total: number
}

/**
 * 一条设备遥测记录，字段与 `iot_device_data` 的读侧投影对齐。
 *
 * `attributeValue` 保留成字符串：后端列是文本，页面只负责展示；采集侧想传数字/布尔
 * 时由 SPI 适配层统一 `String()`，不要让页面里出现两套格式化规则。
 */
export interface IotDeviceDataRecord {
  id: EntityId
  deviceId?: EntityId
  attributeKey: string
  attributeValue: string
  description?: string
  uploadTime: string
  [key: string]: unknown
}

/** 页面发出的查询参数；`deviceId` / `attributeKey` 为空表示不过滤。 */
export interface DeviceDataQuery {
  pageNo?: number
  pageSize?: number
  deviceId?: EntityId | ''
  attributeKey?: string
  from?: string | number
  to?: string | number
  [key: string]: unknown
}

export type DeviceDataPage = PageResult<IotDeviceDataRecord>

/**
 * 一批采集样本。
 *
 * 采集侧（MQTT / Modbus / 后端 worker / HTTP 推送）把一次采集结果收成这个形状，
 * 通过 {@link DeviceCollectionSpi.subscribe} 交给本库。`deviceId` 可以放在批次上，
 * 也可以逐条覆盖；`collectedAt` 缺省时由适配层用接收时间补齐。
 */
export interface DeviceCollectionBatch {
  readonly deviceId?: EntityId
  readonly collectedAt?: string | number | Date
  readonly samples: readonly DeviceCollectionSample[]
}

/** 单条采集样本。`attributeValue` 允许任意值，落库/展示前由适配层归一。 */
export interface DeviceCollectionSample {
  readonly id?: EntityId
  readonly deviceId?: EntityId
  readonly attributeKey: string
  readonly attributeValue: unknown
  readonly description?: string
  readonly uploadTime?: string | number | Date
}
