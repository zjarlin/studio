/**
 * 驱动功能包对外契约：驱动清单、能力清单、健康自检、驱动包配置、驱动绑定。
 *
 * 页面只从这里取类型与 token；HTTP 实现在 `shared/api.ts`，演示数据或测试桩
 * 换一个 `@Single(...)` 实现即可，页面一行不改。
 */
import type { EntityId, EntityInput, EntityRecord, PageResult } from '@zjarlin/ui-foundation/types'

export type { EntityId, EntityInput, EntityRecord, PageResult }

// ---------------------------------------------------------------------------
// 驱动清单与能力
// ---------------------------------------------------------------------------

/** 一次健康自检的结果。`status` 保留字符串：驱动侧可以扩展自定义状态。 */
export interface IotDriverHealthVO {
  driverKey: string
  driverName?: string
  driverVersion?: string
  vendor?: string
  status?: 'UP' | 'DEGRADED' | 'DOWN' | 'UNKNOWN' | string
  message?: string
  checkTime?: Date | string
  durationMillis?: number
  details?: Record<string, string>
}

export interface IotDriverCapabilityVO {
  driverKey: string
  driverName: string
  driverVersion?: string
  vendor?: string
  capabilityKey: string
  name: string
  protocolKey: string
  transportType?: string
  productType?: string
  description?: string
  subscribeTopicTemplates?: string[]
  commandTopicTemplates?: string[]
  featureKeys?: string[]
  implementationClassName?: string
}

export interface IotDriverCapabilityGroupVO {
  vendor: string
  count: number
  capabilities: IotDriverCapabilityVO[]
}

export interface IotDriverRestEndpointVO {
  driverKey: string
  driverName: string
  driverVersion?: string
  vendor?: string
  paths: string[]
  internalPaths?: string[]
  externalPaths?: string[]
  methods?: string[]
  beanName?: string
  beanClassName?: string
  methodName?: string
  publicAccess?: boolean
}

/** 一条可直接复制执行的 curl 模板；`{baseUrl}` 等占位符在页面渲染时替换。 */
export interface IotDriverTestCurlVO {
  driverKey: string
  driverName: string
  driverVersion?: string
  vendor?: string
  key: string
  name: string
  description?: string
  curlTemplate?: string
  curl?: string
}

export interface IotDriverVO {
  driverKey: string
  name: string
  vendor?: string
  version?: string
  transportType?: string
  protocolKeys?: string[]
  sourceUrl?: string
  sha256?: string
  cacheJarPath?: string
  implementationClassName?: string
  registered?: boolean
  lifecycleState?: string
  registeredTime?: Date | string
  health?: IotDriverHealthVO
  healthTestCurl?: string
  capabilities?: IotDriverCapabilityVO[]
  restEndpoints?: IotDriverRestEndpointVO[]
  testCurls?: IotDriverTestCurlVO[]
}

/** 协议到驱动的候选匹配：`autoBindable` 为真时页面可以直接绑定。 */
export interface IotDriverMatchVO {
  protocolKey: string
  autoBindable: boolean
  capability?: IotDriverCapabilityVO
  candidates?: IotDriverCapabilityVO[]
}

export abstract class IotDriverService {
  abstract getDriverList(): Promise<IotDriverVO[]>
  abstract getCapabilityList(): Promise<IotDriverCapabilityVO[]>
  abstract getCapabilityGroupList(): Promise<IotDriverCapabilityGroupVO[]>
  abstract getRestEndpointList(): Promise<IotDriverRestEndpointVO[]>
  abstract testDriver(driverKey: string): Promise<IotDriverHealthVO>
  abstract matchDriverCapability(protocolKey: string): Promise<IotDriverMatchVO>
}

// ---------------------------------------------------------------------------
// 驱动包配置（上传 / 启用 / 状态）
// ---------------------------------------------------------------------------

export interface PluginConfigVO {
  id: number
  pluginKey: string
  name: string
  description: string
  deployType: number
  fileName: string
  version: string
  type: number
  protocol: string
  status: number
  configSchema: string
  config: string
  script: string
  fileUrl?: string
  sha256?: string
  registered?: boolean
  lifecycleState?: string
  health?: IotDriverHealthVO
  healthTestCurl?: string
  createTime?: Date
  updateTime?: Date
}

/**
 * 驱动包配置表单模型。
 *
 * 与 `PluginConfigVO` 的差别是「哪些字段由用户填」：`id` 在新建时不存在，
 * `registered` / `lifecycleState` / `health` / `createTime` / `updateTime` 都是后端回传的运行态。
 */
export interface PluginConfigFormData {
  id?: number
  pluginKey: string
  name: string
  description: string
  deployType: number
  fileName: string
  version: string
  type: number
  protocol: string
  status: number
  configSchema: string
  config: string
  script: string
  fileUrl?: string
  sha256?: string
}

/** 已启用的驱动包发布清单项。 */
export interface DriverPluginArtifactVO {
  driverKey: string
  name?: string
  version?: string
  fileName?: string
  sourceUrl: string
  sha256?: string
  enabled: boolean
}

/** 批量上传驱动的逐个结果：失败项带 `message`，不影响其他文件。 */
export interface PluginConfigBatchUploadRespVO {
  fileName?: string
  success: boolean
  message?: string
  pluginKey?: string
  config?: PluginConfigVO
}

/**
 * 多文件上传的响应信封。
 *
 * `upload` 类请求拿的是后端原始信封（`code` / `msg` / `data`），不是像普通请求那样
 * 只取 `data`：批量上传要按文件逐条报告失败原因，失败在信封里表达而不是抛异常。
 */
export interface UploadEnvelope<T> {
  code: number
  msg?: string
  message?: string
  data?: T
}

export abstract class PluginConfigService {
  abstract getPluginConfigPage(params: Record<string, unknown>): Promise<PageResult<PluginConfigVO[]>>
  abstract getPluginConfig(id: number): Promise<PluginConfigVO>
  abstract createPluginConfig(data: PluginConfigVO): Promise<unknown>
  abstract updatePluginConfig(data: PluginConfigVO): Promise<unknown>
  abstract deletePluginConfig(id: number): Promise<unknown>
  abstract updatePluginStatus(data: Record<string, unknown>): Promise<unknown>
  abstract reloadPluginConfig(): Promise<unknown>
  abstract enableUploadedPluginConfig(): Promise<number>
  abstract uploadPluginFiles(data: FormData): Promise<UploadEnvelope<PluginConfigBatchUploadRespVO[]>>
  abstract getArtifactList(): Promise<DriverPluginArtifactVO[]>
}

// ---------------------------------------------------------------------------
// 驱动绑定
// ---------------------------------------------------------------------------

export abstract class DriverBindingService {
  abstract getIotDriverBindingPage(params: Record<string, unknown>): Promise<PageResult<EntityRecord>>
  abstract getIotDriverBinding(id: EntityId): Promise<EntityRecord>
  abstract getIotDriverBindingSimpleList(params?: Record<string, unknown>): Promise<EntityRecord[]>
  abstract listIotDriverBindingByCondition(data?: EntityInput): Promise<EntityRecord[]>
}
