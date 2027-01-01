import type { PlcAddress, PlcAddressDefaults } from "../shared/address.ts"
import type { ConvertedPlcPoint, PlcAddressDirection } from "../shared/plc4x-address.ts"
import type { PlcParameterSpec, PlcUriAuth } from "../shared/uri.ts"
import type { PlcDataFormat } from "../shared/byte-order.ts"
import type { PlcError } from "../shared/errors.ts"
import type { PlcHealth } from "../shared/health.ts"
import type { PlcSample } from "../shared/quality.ts"
import type { PlcTag } from "../shared/tag.ts"
import type { PlcDataType, PlcScalar } from "../shared/types.ts"
import type { DeviceAddressScanOptions, DeviceAddressScanResult } from "../shared/device/contract.ts"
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
  /** 是否支持自动寻址（只读探测有限地址空间）。 */
  readonly addressScan?: boolean
  /** 该协议是否存在可枚举的有限地址空间；字符串地址型协议为 false。 */
  readonly enumerable?: boolean
  /** 被协议明确拒绝的地址能否判定为“不存在”；不确定的协议为 false。 */
  readonly exhaustive?: boolean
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
  /**
   * 协议层批量读：一次调用内尽量合并成更少的协议报文，返回**顺序与入参一致**。
   *
   * - 可合并的是「同站、同功能码、地址相邻」的请求；跨站/跨区/跨功能码不能合并，
   *   驱动内部仍可在同一条链路里逐批发，但对上层保持一次调用；
   * - 每项返回值必须与 `read()` 的字节口径一致（位读每字节 0/1，字读大端原字节），
   *   连接层按同样的编解码规则解释，不能因为走了批量就改变语义；
   * - 某一项读失败时，在对应位置放 `PlcError`，不要抛掉整批。抛错只会让连接层把已经成功的点再读一遍；
   * - **可选**：未实现的驱动由 `PlcConnectionImpl` 回退到逐点 `read()`。
   *   这样第三方驱动、测试替身不必为了升级契约而改一遍，也不会静默改变行为。
   */
  readMany?(requests: readonly PlcReadRequest[]): Promise<readonly (Uint8Array | PlcError)[]>
  /**
   * 协议层批量写：一次调用内完成全部写入，不返回逐项结果（成功即全部写入）。
   *
   * - 与 `readMany` 一样可合并相邻寄存器/位；寄存器内位写（读-改-写）无法合并时
   *   在驱动内部逐个发，仍保持一次调用；
   * - **可选**：未实现的驱动由连接层回退到逐点 `write()`。
   * - 写没有事务：设备在中途拒绝时前几项可能已经生效，调用方需要把它当作
   *   「整批结果不确定」处理，连接层因此不会在失败后重放整批写。
   */
  writeMany?(requests: readonly PlcWriteRequest[]): Promise<void>
  close(): void
}

export interface PlcSessionContext {
  readonly transport: PlcTransport
  /** 单次往返超时。 */
  readonly timeoutMs: number
  readonly log: PlcLogger
  /**
   * 协议自己那部分连接参数（URI query 解析出来的，已强类型化）。
   *
   * 为什么放在会话上下文而不是每条请求里：机架/槽位、网络号、PC 号、监视定时器
   * 这些是**建链时**就固定的，和站号（可按点位覆盖）不是一类东西。
   * 未提供时驱动走自己的既有默认值 —— 这里**不要**再编一遍默认值，
   * 默认只写在驱动的 `connectionParameters[].default` 上。
   */
  readonly protocolParams?: Readonly<Record<string, string | number | boolean>>
  /**
   * 协议层认证（`supportsAuth: true` 的驱动才有）。
   *
   * 与 `protocolParams` 分开，因为它的处置规则不同：`protocolParams` 可以进日志，
   * 这里的三个字段一律**只能**进握手帧与加密列。声明了 `supportsAuth: false` 的驱动
   * 永远拿不到它（URI 层已经拒掉），所以驱动里可以当作「有就是配了」。
   */
  readonly auth?: PlcUriAuth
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
   * 平台点位地址 → 驱动地址 + 类型 + 长度。
   *
   * 内置驱动的平台地址语法由 `shared/plc4x-address.ts` 统一换算，不需要各自声明。
   * 运行期源码驱动的地址语法由作者定义，必须在这里给出换算，否则平台无法从
   * `readAddress` / `writeAddress` 得到报文所需的类型与宽度。
   */
  convertAddress?(raw: string, direction: PlcAddressDirection): ConvertedPlcPoint
  /**
   * 该地址的偏移单位。不声明按 `byte` 处理；位读由连接层强制按位推进。
   * 同一驱动内不同区可能不同（GE 的 `R` 是字、`I` 是位/字节），所以是按地址判断的函数。
   */
  addressUnit?(address: PlcAddress, bit: boolean): PlcAddressUnit
  /**
   * 本协议自己的连接参数声明。**不含**传输参数（超时、串口参数）与认证，
   * 那两份由 `shared/uri.ts` 统一补；这里只写「这个协议独有、别的协议没有」的东西。
   *
   * 声明出来有三个用处：URI 解析时接受这些键、未知键报错时能列出合法清单、
   * 前端表单按它渲染（`DriverDescriptor.options` 就是从这份清单来的）。
   */
  readonly connectionParameters?: readonly PlcParameterSpec[]
  /**
   * 建链时是否做**协议层握手**（即 `connect()` 成功能否证明「设备在应答」）。
   *
   * 这是自检能不能给出 `UP` 的唯一判据，必须由驱动声明而不是上层猜：
   *
   * - `true`：S7（COTP CR/CC + Setup Communication）、FINS/TCP（节点号协商）、
   *   GE SRTP（探测帧）—— 握手过了说明对端真的是一台能说话的 PLC；
   * - `false` / 不声明：Modbus、三菱 MC 3E、FINS/UDP —— 协议本身没有会话层握手，
   *   `connect()` 只是「TCP/UDP 通了」。这时自检只能报 `DEGRADED`，
   *   因为「端口通」不等于「设备在」（现场最常见的就是网线插着、PLC 断电）。
   */
  readonly connectionHandshake?: boolean
  /**
   * 连接级**通用**参数里，本协议不适用、界面上不该出现的项（按 `CONNECTION_PARAMETERS` 的名字）。
   *
   * 为什么需要在协议侧声明而不能由页面按协议名排除：`zero-based` / `byte-order` 这类通用参数
   * 是**地址语义**，有些协议的地址语法已经把它钉死（S7 的 `%DB1.DBW0` 恒为零基字节地址，
   * 线上恒为大端 `ABCD`），界面再给一个「地址零基 / 字节序」的下拉只会让人以为能改：
   * 填了不生效，且没有任何报错。排除清单写在驱动上，页面（以及任何读目录的地方）
   * 就只渲染真的能改变行为的字段，不必再维护第二张按协议名的排除表。
   *
   * 只影响**界面目录**（`PlcDriverDescriptor.connectionParameterExclusions`），不影响 URI 解析：
   * 老数据里带着 `?zero-based=true` 仍然照常解析，不会因为这次收敛而读不出来。
   */
  readonly connectionParameterExclusions?: readonly string[]
  /**
   * 是否支持协议层认证。现场总线（Modbus / S7 / MC / FINS / SRTP）全部为 `false`：
   * URI 里写了 `?password=` 会得到「该协议不接受认证参数」的明确报错，
   * 而不是被静默丢掉后让人以为「配了密码就安全了」。
   */
  readonly supportsAuth?: boolean
  createSession(context: PlcSessionContext): PlcSession
  /**
   * 协议侧地址扫描适配层。只读探测；结果语义由协议自己判定。
   *
   * 缺省实现由连接层走批量读；没有可枚举地址空间的驱动不要声明
   * `capabilities.addressScan`，连接层会明确拒绝。
   */
  scanAddresses?(
    session: PlcSession,
    options: DeviceAddressScanOptions,
  ): Promise<DeviceAddressScanResult>
}

export type PlcConnectionState = "idle" | "connecting" | "ready" | "degraded" | "closed"

/**
 * 一份**可序列化**的驱动声明，供界面目录与接口文档使用。
 *
 * 为什么不直接返回 `PlcDriver`：它有 `parseAddress` / `createSession` 两个函数成员，
 * JSON 序列化会静默丢掉它们（得到 `{}`），而 HTTP 端点与前端表单都不该拿到闭包。
 * 这里只挑「窗口能看、能渲染」的那几项，保持和 `PlcDriver` 的字段名逐字一致，
 * 免得两套命名又要一张对照表。
 */
export interface PlcDriverDescriptor {
  readonly protocol: string
  readonly transportKind: PlcTransportKind
  readonly defaultPort?: number | undefined
  readonly defaultDataFormat: PlcDataFormat
  readonly capabilities: PlcCapabilities
  /** 协议自己的连接参数声明（不含传输参数与认证，那两份由 URI 层统一补）。 */
  readonly connectionParameters: readonly PlcParameterSpec[]
  readonly supportsAuth: boolean
  /** 建链是否含协议层握手；决定自检能不能报 `UP`（见 `PlcDriver.connectionHandshake`）。 */
  readonly connectionHandshake: boolean
  /**
   * 本协议不适用的连接级通用参数（见 `PlcDriver.connectionParameterExclusions`）。
   *
   * 目录侧据此把这些项从「通用参数」块里剔掉：它们对本协议是**恒定值**，
   * 露在表单上只会造成「填了不生效」。
   */
  readonly connectionParameterExclusions: readonly string[]
}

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

/** 一次批量写的条目：目标点位 + 要写入的值。 */
export interface PlcWriteEntry {
  readonly target: PlcTarget
  readonly value: PlcScalar | readonly PlcScalar[]
}

/**
 * `ctx.plc.connect` 交出去的客户端。
 * 寄存器连接自己按周期读。MQTT、OPC UA、IEC 104 在值到达时产出。
 * `close()` 结束 `subscribe`。
 */
export interface PlcClient {
  readonly id: string
  readonly protocol: string
  readonly uri: string
  read(target: PlcTarget): Promise<PlcSample>
  write(target: PlcTarget, value: PlcScalar | readonly PlcScalar[]): Promise<PlcSample>
  subscribe(targets: readonly string[]): AsyncIterable<PlcSample>
  close(): Promise<void>
}

/**
 * 一条寄存器连接对外暴露的全部能力。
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
export interface PlcConnection extends PlcClient {
  readonly id: string
  readonly protocol: string
  /**
   * 这条连接的唯一 URI（**已打码**，口令一类一律 `***`）。
   *
   * 它是连接的规范身份：日志、告警、`/iot/driver-binding/page` 的回显都用它，
   * 而不是让调用方自己把扁平字段拼回一个字符串（拼法会分叉）。
   */
  readonly uri: string
  readonly state: PlcConnectionState
  readonly tags: ReadonlyMap<string, PlcTag>
  connect(): Promise<void>
  close(): Promise<void>
  registerTags(tags: readonly PlcTag[]): void
  parseAddress(raw: string): PlcAddress
  /**
   * 健康自检：建链 + 协议握手能不能过。**不抛**，返回三档状态。
   *
   * 与 `read()` 的区别是它不碰业务报文：自检不应该在一条正在采集的连接上
   * 插一帧（那会和采集抢串行队列，把自检变成新的超时来源）。
   */
  ping(): Promise<PlcHealth>
  /** 单个点位读。设备失败**不抛**，返回 `quality: 'bad'` 的样本。 */
  read(target: PlcTarget): Promise<PlcSample>
  /** 批量读。顺序与入参一致，逐点独立成败。 */
  readMany(targets: readonly PlcTarget[]): Promise<PlcSample[]>
  /** 写。成功返回 `quality: 'good'` 的写入结果样本（值为写入值）。 */
  write(target: PlcTarget, value: PlcScalar | readonly PlcScalar[]): Promise<PlcSample>
  /**
   * 批量写。顺序与入参一致，返回的样本逐项标注成败。
   *
   * 与 `readMany` 不同：若底层批量写整体失败，连接层**不重放**整批（写可能已部分生效），
   * 而是把这一批全部标成 `quality: 'bad'`，由调用方决定是否逐项重试。
   */
  writeMany(entries: readonly PlcWriteEntry[]): Promise<PlcSample[]>
  /** 自动寻址：只读探测，按协议能力生成候选地址。 */
  scanAddresses(options?: DeviceAddressScanOptions): Promise<DeviceAddressScanResult>
}
