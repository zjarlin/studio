import type { PlcAddress, PlcAddressDefaults } from "../shared/address.ts"
import type { PlcDataFormat } from "../shared/byte-order.ts"
import type { PlcSample } from "../shared/quality.ts"
import type { PlcTag } from "../shared/tag.ts"
import type { PlcDataType, PlcScalar } from "../shared/types.ts"
import type { PlcLogger } from "./log.ts"
import type { PlcTransport, PlcTransportKind } from "./transport.ts"

/** 驱动的能力声明。**用于提前拒绝**，不是文档：`write()` 前先看 `capabilities.write`。 */
export interface PlcCapabilities {
  readonly read: boolean
  readonly write: boolean
  readonly bitRead: boolean
  readonly bitWrite: boolean
  /** 单次报文最多多少字节。驱动内部按它分批，不要指望设备宽容。 */
  readonly maxBytesPerRequest: number
}

/**
 * 一次读取请求。
 *
 * 两个字段的语义**必须**分清楚，否则位读会在某个驱动里退化：
 * - `bit = true` → 返回长度 = 位个数，**每字节一个 0/1**（驱动负责拆包）；
 * - `bit = false` → 返回长度 = `bytes`，协议自然字序（大端字序），由上层按 `dataFormat` 重排。
 */
export interface PlcReadRequest {
  readonly address: PlcAddress
  readonly bytes: number
  readonly bit: boolean
}

export interface PlcWriteRequest extends PlcReadRequest {
  /** 已按 `dataFormat` 重排、可直接进报文的字节。位写为每字节 0/1。 */
  readonly payload: Uint8Array
}

/**
 * 协议会话：一条链路 + 一个协议的帧编解码。
 *
 * 生命周期：`connect()`（TCP 已连上之后才调用，做协议握手）→ 多次 `read`/`write` → `close()`。
 * 实现里**不要**自己建 socket：传输由 `context.transport` 提供，这样同一份协议代码
 * 能同时跑在 TCP、UDP、串口和测试用假传输上。
 */
export interface PlcSession {
  connect(): Promise<void>
  read(request: PlcReadRequest): Promise<Uint8Array>
  write(request: PlcWriteRequest): Promise<void>
  close(): void
}

export interface PlcSessionContext {
  readonly transport: PlcTransport
  /** 单次往返超时。 */
  readonly timeoutMs: number
  readonly log: PlcLogger
}

/**
 * 协议驱动。
 *
 * 三件事必须在这里说清而不能留给上层猜：
 * 1. `transportKind`：同一协议族可能同时有 TCP/UDP/串口实现，由驱动名决定；
 * 2. `defaultDataFormat`：多字节值的默认字节序（告警里要能回答「谁定的」）；
 * 3. `parseAddress`：**纯函数**，不碰 IO，测试可以表驱动覆盖。
 */
/**
 * 地址偏移的协议单位。
 *
 * - `byte`：`offset` 是字节序号（S7 的 `DB1.DBB10`）；
 * - `word`：`offset` 是字/寄存器序号（Modbus 的 40001、三菱的 `D100`、欧姆龙的 `D100`）；
 * - `bit`：`offset` 是位序号（三菱/欧姆龙的 `M0`、GE 的 `I1`）。
 *
 * 连接层按单帧上限分段读时必须知道它，否则「240 字节」会被当成「240 个寄存器」
 * 去推进地址，第二段直接跳到 240 号寄存器，读出来的是一段错位数据。
 */
export type PlcAddressUnit = "byte" | "word" | "bit"

export interface PlcDriver {
  readonly protocol: string
  readonly transportKind: PlcTransportKind
  readonly defaultPort?: number
  readonly defaultDataFormat: PlcDataFormat
  readonly capabilities: PlcCapabilities
  /** 把地址文本解析成结构化地址；不合法抛 `PlcError('INVALID_ADDRESS')`。 */
  parseAddress(raw: string, defaults: PlcAddressDefaults): PlcAddress
  /** 该数据类型的单元素协议字节宽度。字符串/位由连接层用 `length` 展开。 */
  byteWidth(type: PlcDataType): number
  /**
   * 该地址的偏移单位。不声明按 `byte` 处理；位读由连接层强制按位推进。
   * 同一驱动内不同区可能不同（GE 的 `R` 是字、`I` 是位/字节），所以是按地址判断的函数。
   */
  addressUnit?(address: PlcAddress, bit: boolean): PlcAddressUnit
  createSession(context: PlcSessionContext): PlcSession
}

export type PlcConnectionState = "idle" | "connecting" | "ready" | "degraded" | "closed"

/**
 * 读写的目标。
 *
 * 三种写法各有用途，**都不要丢**：
 * - 字符串：已注册点位的 `id`（生产代码的常态）；
 * - `PlcTag`：写死在代码里的点位（迁移期、一次性脚本）；
 * - 省略 `id` 的对象：临时按地址读，必须显式给 `dataType`——
 *   裸地址字符串不带类型是**拒绝**的，猜一个 `uint16` 会在某个点位上读出差两个字节的值。
 */
export type PlcTarget = string | (Omit<PlcTag, "id"> & { readonly id?: string })

/**
 * 一条连接对外暴露的全部能力。
 *
 * 设计取向：**面向点表**，不是面向 `ReadInt16(address)` 这类字符串方法。
 * 后者在业务代码里会散成几十个分支（读之前先判 `IsSuccess`、再判 `Content` 空不空），
 * 而这套系统真正需要的是「一个点位的一次采样：值 + 质量 + 时间戳」。
 *
 * 这里**不提供**上游那种字符串方法（`ReadInt16` / `WriteFloat`）的兼容层：
 * 一层「旧名字转新接口」的适配会把两套语义的差异藏起来（旧 API 每次返回
 * `OperateResult`，调用方要继续判 `IsSuccess` + `Content` 是否为空），
 * 迁移时应该显式改成按点表 `read` / `write`，让类型检查指出每一处调用点。
 */
export interface PlcConnection {
  readonly id: string
  readonly protocol: string
  readonly state: PlcConnectionState
  readonly tags: ReadonlyMap<string, PlcTag>
  connect(): Promise<void>
  close(): Promise<void>
  registerTags(tags: readonly PlcTag[]): void
  parseAddress(raw: string): PlcAddress
  /** 单个点位读。设备失败**不抛**，返回 `quality: 'bad'` 的样本。 */
  read(target: PlcTarget): Promise<PlcSample>
  /** 批量读。顺序与入参一致，逐点独立成败。 */
  readMany(targets: readonly PlcTarget[]): Promise<PlcSample[]>
  /** 写。成功返回 `quality: 'good'` 的写入结果样本（值为写入值）。 */
  write(target: PlcTarget, value: PlcScalar | readonly PlcScalar[]): Promise<PlcSample>
}
