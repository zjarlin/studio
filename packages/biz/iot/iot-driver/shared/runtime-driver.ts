/**
 * 运行期驱动（`/iot/driver/runtime`）的浏览器安全契约。
 *
 * ## 为什么五种类型都手写，而不是 import `@zjarlin/plc4x-ts` 的类型
 *
 * 这个文件被页面、HTTP 适配器与后端三方同时 import。`@zjarlin/plc4x-ts` 的
 * `PlcDriverDescriptor` 住在 `backend/contract.ts`（入口是 `./backend`，带 `node:net`
 * 与串口），一旦这里写成 `import type { PlcDriverDescriptor } from '@zjarlin/plc4x-ts'`，
 * 浏览器产物就会顺着类型 import 解析到后端入口。类型在编译后被抹掉这件事救不了它：
 * `verbatimModuleSyntax` 只保证**运行期**不发出 import，打包器的模块图仍会去看那个说明符。
 *
 * 所以这里的五个形状与库里的声明字段逐字对齐（`protocol` / `transportKind` /
 * `defaultPort` / `defaultDataFormat` / `capabilities` / `connectionParameters` /
 * `supportsAuth` / `connectionHandshake` / `connectionParameterExclusions`），
 * 漂移由后端 `runtime-descriptor.ts` 的运行时守卫与 `tests/runtime-driver.test.ts` 钉住。
 *
 * ## 为什么 `source` 只在 `get` 的响应里
 *
 * 源码可能很长（几 KB 到上百 KB）。列表要画卡片，不需要正文；把它塞进每一行会让
 * 「打开驱动页」变成一次大传输。`GET .../get` 才是编辑器的数据源。
 */
/** 一行的来源。内置驱动是只读行，运行期驱动才可改。 */
export type RuntimeDriverOrigin = 'builtin' | 'runtime'

/** 与 `PlcTransportKind` 逐字一致。 */
export type RuntimeDriverTransport = 'tcp' | 'udp' | 'serial'

/** 与 `PlcCapabilities` 逐字一致。 */
export interface RuntimeDriverCapabilities {
  readonly read: boolean
  readonly write: boolean
  readonly bitRead: boolean
  readonly bitWrite: boolean
  readonly maxBytesPerRequest: number
}

/** 与 `PlcParameterSpec` 逐字一致（`kind` 保留字符串：库可扩展档位）。 */
export interface RuntimeDriverParameterSpec {
  readonly name: string
  readonly aliases?: readonly string[]
  readonly title: string
  readonly kind: string
  readonly default?: string | number | boolean
  readonly min?: number
  readonly max?: number
  readonly values?: readonly string[]
  readonly required?: boolean
  readonly secret?: boolean
  readonly role?: string
  readonly link?: boolean
  readonly description?: string
}

/** 与 `PlcDriverDescriptor` 逐字一致的可序列化声明。 */
export interface RuntimeDriverDescriptor {
  readonly protocol: string
  readonly transportKind: RuntimeDriverTransport
  readonly defaultPort?: number
  readonly defaultDataFormat: string
  readonly capabilities: RuntimeDriverCapabilities
  readonly connectionParameters: readonly RuntimeDriverParameterSpec[]
  readonly supportsAuth: boolean
  readonly connectionHandshake: boolean
  readonly connectionParameterExclusions: readonly string[]
}

/**
 * 阵列里的一张卡。
 *
 * `id` 的形状：内置行是 `builtin:<protocol>`，运行期行是落库的 UUID。
 * 前者的前缀是**契约**——页面据此禁用「编辑 / 启用 / 删除」，后端也会拒绝
 * 用这个 id 调写接口（它们没有可写的行）。
 */
export interface RuntimeDriverVO {
  readonly id: string
  readonly origin: RuntimeDriverOrigin
  readonly protocol: string
  readonly name: string
  /** 内置行恒 `0`（版本属于库的发布节奏，不在这里编一个假版本号）。 */
  readonly version: number
  /** 内置行恒空串（没有源码可哈希）。 */
  readonly hash: string
  readonly enabled: boolean
  /** 坏 descriptor 行为空（列表降级成 validationError），页面需 optional chain。 */
  readonly transportKind?: RuntimeDriverTransport
  readonly capabilities?: RuntimeDriverCapabilities
  readonly descriptor?: RuntimeDriverDescriptor
  /** `get` 才带；列表为 `undefined`。内置行永远没有源码。 */
  readonly source?: string
  readonly createTime?: string
  readonly updateTime?: string
  /**
   * 落库的声明解析失败时的原因（例如手工改库把 JSON 改坏）。
   *
   * 列表**不**因为一行坏数据整体 500：其余驱动照常显示，这一行在阵列里带红色标记。
   * 采集 worker 的 `loadEnabledDriverSources()` 则相反 —— 那里必须响亮失败，
   * 静默跳过会让「启用着的驱动没在采集」变成一个没人知道的空洞。
   */
  readonly validationError?: string
}

/** 保存前的诊断码，与 `DriverSourceDiagnostic['code']` 逐字一致。 */
export type RuntimeDriverDiagnosticCode =
  | 'SYNTAX'
  | 'NO_DEFAULT_EXPORT'
  | 'FACTORY_THREW'
  | 'INVALID_DRIVER'
  | 'DUPLICATE_PROTOCOL'

export interface RuntimeDriverDiagnostic {
  readonly code: RuntimeDriverDiagnosticCode
  readonly message: string
  /** 语法错的 1 起行号；其余情况省略。 */
  readonly line?: number
}

/** `POST .../validate` 的响应。校验失败是 **200 + valid:false**，不是 HTTP 错误。 */
export interface RuntimeDriverValidationVO {
  readonly valid: boolean
  readonly descriptor?: RuntimeDriverDescriptor
  readonly diagnostic?: RuntimeDriverDiagnostic
}

export interface RuntimeDriverTemplateVO {
  readonly template: string
}

/**
 * 新建 / 更新的请求体。
 *
 * `name` 可选：省略时用驱动声明的 `protocol` 作显示名。`source` 必填。
 * 协议名**不**由调用方给 —— 它来自源码里工厂返回的 `protocol`，让调用方另填一份
 * 等于允许「库里登记的协议」与「源码实际注册的协议」分叉。
 */
export interface RuntimeDriverWriteBody {
  readonly name?: string
  readonly source: string
}

/** 运行期驱动的 HTTP 服务契约（页面只依赖这一份）。 */
export abstract class RuntimeDriverService {
  abstract list(): Promise<RuntimeDriverVO[]>
  abstract get(id: string): Promise<RuntimeDriverVO>
  abstract template(): Promise<string>
  abstract validate(body: RuntimeDriverWriteBody): Promise<RuntimeDriverValidationVO>
  abstract create(body: RuntimeDriverWriteBody): Promise<RuntimeDriverVO>
  abstract update(id: string, body: RuntimeDriverWriteBody): Promise<RuntimeDriverVO>
  abstract enable(id: string): Promise<RuntimeDriverVO>
  abstract disable(id: string): Promise<RuntimeDriverVO>
  abstract remove(id: string): Promise<void>
}
