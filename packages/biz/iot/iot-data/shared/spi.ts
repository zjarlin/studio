import type {
  DeviceCollectionBatch,
  DeviceDataPage,
  DeviceDataQuery,
  EntityId,
  IotDeviceDataRecord
} from './types.ts'

/**
 * 设备采集回调的入参：一批刚采到的样本。
 *
 * 这是本库唯一认识的「实时数据入口」。采集侧不需要知道页面、表格或 Vue，
 * 只要在采到数据时调用 listener。
 */
export type DeviceCollectionListener = (batch: DeviceCollectionBatch) => void | Promise<void>

/**
 * 设备采集 SPI（Service Provider Interface）。
 *
 * **谁实现**：接入方（后端服务、MQTT 客户端、Modbus 轮询器、PLC worker……）。
 * **谁调用**：本库只在两个方向调用它：
 *
 * 1. 拉取历史：`page` / `get` / `list` —— 页面首屏、翻页、筛选、详情；
 * 2. 订阅实时：`subscribe` —— 采集侧每采到一批，就把 listener 叫醒。
 *
 * 页面里**没有** `fetch`、没有 URL、没有 axios。换一个数据源只需要换一个 SPI 实现；
 * 同一份页面在「只读历史」「实时刷新」「既历史又实时」三种形态下都不改代码。
 *
 * 约定：
 * - `deviceId` / `attributeKey` 为空字符串或 `undefined` 时必须当作「不过滤」；
 * - `page` 返回的 `total` 是**过滤后的总数**，不是当前页长度；
 * - `get` 找不到时返回 `undefined`，页面据此渲染空详情，不要抛「记录不存在」；
 * - `subscribe` 返回的退订函数必须幂等；不实现实时能力时整个方法缺省即可。
 */
export interface DeviceCollectionSpi {
  /** 拉取一页历史数据。 */
  page(query: DeviceDataQuery): Promise<DeviceDataPage>
  /** 按主键取一条详情；不存在返回 `undefined`。 */
  get(id: EntityId): Promise<IotDeviceDataRecord | undefined>
  /** 条件列表（不翻页）。缺省时库会退化为「page + 很大的 pageSize」。 */
  list?(query?: DeviceDataQuery): Promise<readonly IotDeviceDataRecord[]>
  /** 订阅采集回调；返回退订函数。 */
  subscribe?(listener: DeviceCollectionListener): () => void
  /** 释放 SPI 自带的连接/定时器；库卸载时调用（可选，且必须幂等）。 */
  close?(): void
}

/**
 * 采集侧主动推数据的窄接口。
 *
 * 内存实现 `createMemoryDeviceCollection()` 同时实现 {@link DeviceCollectionSpi} 与本接口：
 * 宿主已经有采集循环时，不必再包一层 `subscribe`，直接 `collection.push(batch)` 即可。
 */
export interface DeviceCollectionSink {
  push(batch: DeviceCollectionBatch): void
}

/** 采集事件的外部钩子；与页面刷新共用同一条回调链。 */
export interface DeviceCollectionHooks {
  /** 每收到一批采集数据调用一次；页面同时会自动刷新。 */
  onCollected?(batch: DeviceCollectionBatch): void | Promise<void>
  /** 采集回调抛错时调用；不传则只在控制台 `console.error`。 */
  onCollectionError?(error: unknown): void
}

/** 采集订阅的状态，供页面显示「实时/仅历史」。 */
export type DeviceCollectionMode = 'history' | 'live'
