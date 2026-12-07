/**
 * 驱动功能包对外契约：驱动清单、能力清单、健康自检、驱动包配置、驱动绑定。
 *
 * 页面只从这里取类型与 token；HTTP 实现在 `shared/api.ts`，演示数据或测试桩
 * 换一个 `@Single(...)` 实现即可，页面一行不改。
 */
import type { EntityId, PageResult } from '@zjarlin/ui-foundation/types'

export type { EntityId, PageResult }

/**
 * 一条「通用 CRUD 记录」的形状（`/iot/driver-binding/*` 的读写面都用它）。
 *
 * ## 为什么这三份类型住在这里，而不是继续从 `@zjarlin/ui-foundation/types` 取
 *
 * `ui-foundation` 只导出 `EntityId` 与 `PageResult`（实测 `frontend/types/api.ts`：
 * 两份，没有 `EntityInput` / `EntityRecord`）。本文件**曾经**从它 import 这四份，
 * 而驱动包长期没有自己的 `tsconfig.json`（后端半边没人检查），于是这条错误一直
 * 没现形；补上 tsconfig 的第一次 `tsc` 就报 TS2305「没有导出成员 EntityInput」。
 *
 * 判据：这两个是**记录形状**，不是平台契约 —— `id` 必填、其余任意，各功能包自己
 * 说得清（`iot-device/shared/index.ts` 也是同一份本地声明）。平台层只该持有
 * 「主键是什么类型」与「一页长什么样」。
 *
 * 值类型写 `unknown` 而不是 `any`：这两个类型会被页面用于 `scope.row.xxx` 之外的
 * 强类型位置，`any` 会把拼错的字段名也放过去。
 */
export type EntityInput = Record<string, unknown>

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
