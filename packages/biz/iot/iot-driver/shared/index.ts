/**
 * 驱动功能包对外契约：驱动清单、能力清单、健康自检、驱动包配置、驱动绑定。
 *
 * 页面只从这里取类型与 token；HTTP 实现在 `shared/api.ts`，演示数据或测试桩
 * 换一个 `@Single(...)` 实现即可，页面一行不改。
 */
import type { EntityId, EntityInput, PageResult } from '@zjarlin/grm-db-core'

export type { EntityId, EntityInput, PageResult }

/**
 * 一条「通用 CRUD 记录」的形状（`/iot/driver-binding/*` 的读写面都用它）。
 *
 * `EntityId` / `EntityInput` / `PageResult` 是平台契约，住 `@zjarlin/grm-db-core`：
 * 这三份类型曾经在 `ui-foundation/types` 与各功能包里各写一遍，同名不同源。
 * `EntityRecord` 是**记录形状**（`id` 必填、其余任意），属于本包。
 */
export interface EntityRecord extends EntityInput {
  id: EntityId
}

// ---------------------------------------------------------------------------
// 驱动清单与能力
// ---------------------------------------------------------------------------

/**
 * 驱动目录的四份契约对象定义在本文件 `./catalog.ts`，这里**再导出**。
 *
 * 为什么单独一个文件：`shared/index.ts` 是包的对外入口，被浏览器、宿主与
 * 后端三处同时 import；目录对象只有一张表（协议列表 + 能力清单 + 表单 schema 形状），
 * 放在 `catalog.ts` 里让「驱动域对象」与「驱动域服务契约」分屏，`iot-assembly`
 * 侧则一致地从 `@zjarlin/iot-driver-ui/shared` 取（不深挖到 `./catalog`）。
 */
export type { Capability, DriverDescriptor, DriverOption, DriverOptionScope, JsonSchema, MappingMode } from './catalog.ts'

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
// 驱动绑定
// ---------------------------------------------------------------------------

export abstract class DriverBindingService {
  abstract getIotDriverBindingPage(params: Record<string, unknown>): Promise<PageResult<EntityRecord>>
  abstract getIotDriverBinding(id: EntityId): Promise<EntityRecord>
  abstract getIotDriverBindingSimpleList(params?: Record<string, unknown>): Promise<EntityRecord[]>
  abstract listIotDriverBindingByCondition(data?: EntityInput): Promise<EntityRecord[]>
}

// ---------------------------------------------------------------------------
// 运行期驱动（源码草稿 / 校验 / 启停）
// ---------------------------------------------------------------------------

/**
 * 运行期驱动的浏览器安全契约住 `./runtime-driver.ts`，这里只做再导出。
 *
 * 为什么单独一个文件：它被页面、HTTP 适配器与后端三方同时 import，形状必须与
 * `@zjarlin/plc4x-ts` 的 `PlcDriverDescriptor` 逐字对齐；把 `plc4x-ts` 的
 * 后端类型直接引进来会让浏览器模块图顺着类型 import 解析到带 `node:net`
 * 的入口。再导出的写法让页面只认识 `@zjarlin/iot-driver-ui/shared`。
 */
export {
  RuntimeDriverService,
  type RuntimeDriverCapabilities,
  type RuntimeDriverDescriptor,
  type RuntimeDriverDiagnostic,
  type RuntimeDriverDiagnosticCode,
  type RuntimeDriverOrigin,
  type RuntimeDriverParameterSpec,
  type RuntimeDriverTemplateVO,
  type RuntimeDriverTransport,
  type RuntimeDriverValidationVO,
  type RuntimeDriverVO,
  type RuntimeDriverWriteBody
} from './runtime-driver.ts'

// 通用 JSON 接入表单 schema：Controller 与页面都从这里取，不跨包 import backend。
export { genericSchemas } from './generic-schema.ts'

// 设备域 Controller 使用的驱动能力端口与预览请求类型。
export { DriverHostPort, type DriverPreviewBody, type DriverPreviewMode } from './driver-host-port.ts'
