import type { PlcAddress, PlcAddressDefaults } from "../../shared/address.ts"
import { createAddress, invalidAddress, unsupportedAddress } from "../../shared/address.ts"
import { PlcError } from "../../shared/errors.ts"
import type {
  PlcAddressUnit,
  PlcCapabilities,
  PlcDriver,
  PlcReadRequest,
  PlcSession,
  PlcSessionContext,
  PlcWriteRequest,
} from "../contract.ts"
import { scalarByteWidth } from "../byte-transform.ts"
import { PLC_AREA_LIMITS } from "../../shared/plc-areas.ts"
import { FrameBuilder } from "../frame.ts"
import type { FrameParser, PlcTransportKind } from "../transport.ts"
import { PLC_WORD_MAX_BIT, type PlcDataType } from "../../shared/types.ts"
import type { PlcParameterSpec } from "../../shared/uri.ts"
import type { DeviceAddressScanOptions } from "../../shared/device/contract.ts"
import { runAddressScan, type AddressCandidate, type AddressScanSource } from "./address-scan.ts"
import { PLC_DEVICE_AREAS } from "../../shared/plc-areas.ts"
import { optionalInt } from "./param.ts"

/**
 * 欧姆龙 FINS（Factory Interface Network Service），CS/CJ/CP 系列。
 *
 * 上游实现：`ts-communication/src/omron/OmronFinsNet.ts` / `OmronFinsUdp.ts`。
 * 上游这两份代码的帧结构是错的，照抄会「连得上但读出来的值全错」，所以这里按 FINS 规范重写：
 *
 * 1. **位地址**：FINS 的位访问是「字地址 2 字节 + 位号 1 字节 + 点数 2 字节」。
 *    上游把地址算成 `word * 16 + bit` 再塞进 3 字节字段，等于把位号并进了字地址
 *    （`D100.3` → 读 1603 号字），位读、位写全部错位。
 * 2. **FINS/TCP 握手**：连接后必须先做「节点地址请求」（命令码 0x00000000）交换节点号，
 *    否则设备按未注册客户端直接丢弃后续命令。上游的 pack() 里长度字段写 `18 + core`，
 *    还在同一条帧里写了两次 FINS 头，长度与实际字节数对不上。
 * 3. **结束码位置**：响应结束码在 FINS 帧的 12..13 字节（TCP 去掉 8 字节 `FINS` 头之后）。
 *    上游在 TCP 分支读 `readUInt32BE(12)` 且从 30 切开数据，偏移全偏。
 * 4. **位响应**：FINS 位读每个点回 **1 字节**（0x00/0x01），不是打包位图；
 *    上游 `Array.from(content, x => x !== 0)` 这条其实是对的，但它的地址错，值仍然不对。
 *
 * 契约提醒：`read()` 返回**协议自然字序**（每个字高字节在前），双字顺序由连接层按
 * `dataFormat` 处理。默认 `CDAB` 沿用上游构造参数（`new ByteTransform(DataFormat.CDAB)`）。
 */

/** 一个 FINS 存储区：字访问码与位访问码。CS/CJ 系列的区代码，取自 W421 3-5「变量区域」。 */
interface OmronAreaSpec {
  /** 字访问的区域代码（如 DM 区 0x82）。 */
  readonly wordCode: number
  /** 位访问的区域代码（如 DM 区 0x02）。 */
  readonly bitCode: number
}

/**
 * 区表（CS/CJ/CP）。
 *
 * 别名与上游一致：`C` = CIO（上游把 `C` 映射到 CIO，现场点表普遍这么写），
 * 计数器必须写 `CNT`，否则与 CIO 的 `C` 撞名。`E`/`EM` 只覆盖当前 EM 银行
 * （0x20/0xA0）；EM0..EM12 各自有独立代码（0x21..0x2D / 0xA1..0xAD），
 * 需要分银行时按 `EM` 另行扩展，不能猜。
 */
const OMRON_AREAS: Readonly<Record<string, OmronAreaSpec>> = {
  CIO: { wordCode: 0xb0, bitCode: 0x30 },
  W: { wordCode: 0xb1, bitCode: 0x31 },
  H: { wordCode: 0xb2, bitCode: 0x32 },
  A: { wordCode: 0xb3, bitCode: 0x33 },
  D: { wordCode: 0x82, bitCode: 0x02 },
  EM: { wordCode: 0xa0, bitCode: 0x20 },
  T: { wordCode: 0x89, bitCode: 0x09 },
  CNT: { wordCode: 0x89, bitCode: 0x09 },
}

/** 别名 → 规范区名。多写一层是为了「日志里回显的点表写法」与「区表键」不打架。 */
const OMRON_ALIASES: Readonly<Record<string, string>> = {
  C: "CIO",
  WR: "W",
  HR: "H",
  AR: "A",
  DM: "D",
  E: "EM",
  TIM: "T",
}

const AREA_NAMES = [...Object.keys(OMRON_AREAS), ...Object.keys(OMRON_ALIASES)].join("/")

/**
 * 解析 FINS 地址：`区名 + 字地址[.位号]`，如 `D100`、`D100.3`、`CIO10`、`W1.5`、`EM200`。
 *
 * `offset` 是**字地址**（0 起，FINS 没有手册偏移那套换算），位号另存 `bit`。
 * 目标节点号走连接级 `station`（对应 FINS 帧的 DA1），不写进地址文本 ——
 * 同一条点表换一台 PLC 时只改连接配置，地址不该跟着变。
 */
export function parseOmronAddress(
  raw: string,
  defaults: PlcAddressDefaults = {},
  protocol = "omron-fins-tcp",
): PlcAddress {
  const text = raw.trim()
  if (text.length === 0) throw invalidAddress(raw, "地址为空")
  const match = /^([A-Za-z]+)\s*([0-9]+)(?:\.([0-9]+))?$/u.exec(text)
  if (match === null) {
    throw invalidAddress(
      raw,
      "欧姆龙地址格式应为「区名 + 字地址[.位号]」，例如 D100 / D100.3 / CIO10 / W1.5",
    )
  }
  const name = (match[1] ?? "").toUpperCase()
  const area = OMRON_ALIASES[name] ?? name
  const spec = OMRON_AREAS[area]
  if (spec === undefined) {
    throw invalidAddress(raw, `不支持的欧姆龙区：${name}（支持 ${AREA_NAMES}）`)
  }
  const offset = Number(match[2])
  // FINS 的字地址字段是 2 字节，65535 以上发出去会被截断成另一个字。
  const limits = PLC_AREA_LIMITS.omron
  if (!Number.isSafeInteger(offset) || offset < limits.min || offset > limits.max) {
    throw invalidAddress(raw, `欧姆龙${limits.label}必须在 ${limits.min}..${limits.max}：${match[2] ?? ""}`)
  }
  const bit = match[3] === undefined ? undefined : Number(match[3])
  if (bit !== undefined && (!Number.isInteger(bit) || bit < 0 || bit > PLC_WORD_MAX_BIT)) {
    throw invalidAddress(raw, `位号必须在 0..${PLC_WORD_MAX_BIT}（一个字内的位）：${match[3] ?? ""}`)
  }
  return createAddress(
    {
      protocol,
      raw,
      area,
      offset,
      zeroBased: true,
      ...(bit === undefined ? {} : { bit }),
      options: { wordCode: spec.wordCode, bitCode: spec.bitCode, sourceArea: name },
    },
    defaults,
  )
}

/** FINS 帧的 10 字节头 + 命令码(2) + 结束码(2)。 */
const FINS_HEADER_LENGTH = 10
/** FINS/TCP 在 FINS 帧前面多一层 `FINS` + 长度(4)。 */
const FINS_TCP_HEADER_LENGTH = 8
/** 节点地址请求的总长：`FINS`(4) + 长度(4) + 命令(4) + 错误码(4) + 客户端节点(4)。 */
const NODE_REQUEST_LENGTH = 12
/** 节点地址应答比请求多一个「服务器节点」字段。 */
const NODE_RESPONSE_LENGTH = 16
const FINS_MAGIC = [0x46, 0x49, 0x4e, 0x53] as const
/** ICF 0x80：命令帧，要求应答。 */
const ICF_COMMAND = 0x80
/**
 * 应答帧的「应答位」。ICF 低 6 位由网络层填，只有 0x40 这一位稳定可判：
 * 置起表示这是应答。所以判应答用 `icf & ICF_RESPONSE_BIT`，不做整字节相等。
 */
const ICF_RESPONSE_BIT = 0x40
/** 网关计数器：跨网络时每过一层加 1；直连固定 2 是 W421 的默认值。 */
const GATEWAY_COUNT = 0x02
const CMD_READ = 0x01
const SRC_MEMORY_READ = 0x01
const SRC_MEMORY_WRITE = 0x02

/**
 * 单帧上限 960 字节 = 480 字。
 *
 * FINS 的点数字段是 16 位，但设备实际回包普遍在 1KB 左右封顶；声明更大只会让连接层
 * 不切段、然后在大点表上超时。超出的部分由连接层按 `addressUnit` 切段。
 */
const OMRON_CAPABILITIES: PlcCapabilities = {
  read: true,
  write: true,
  bitRead: true,
  bitWrite: true,
  maxBytesPerRequest: 960,
  addressScan: true,
  enumerable: true,
  exhaustive: true,
}

/** 读一个 BE 32 位。FINS/TCP 的长度字段与大端节点号都用得到。 */
function u32be(bytes: Uint8Array, at: number): number {
  return (
    (((bytes[at] ?? 0) << 24) |
      ((bytes[at + 1] ?? 0) << 16) |
      ((bytes[at + 2] ?? 0) << 8) |
      (bytes[at + 3] ?? 0)) >>>
    0
  )
}

function u16be(bytes: Uint8Array, at: number): number {
  return ((bytes[at] ?? 0) << 8) | (bytes[at + 1] ?? 0)
}

function isFinsMagic(bytes: Uint8Array, at = 0): boolean {
  return (
    bytes[at] === FINS_MAGIC[0] &&
    bytes[at + 1] === FINS_MAGIC[1] &&
    bytes[at + 2] === FINS_MAGIC[2] &&
    bytes[at + 3] === FINS_MAGIC[3]
  )
}

/**
 * FINS/TCP 帧切分：`FINS` + 长度(4, BE) + 载荷，长度只数**载荷**字节（不含这 8 字节头）。
 *
 * 这里只校验到「载荷至少放得下命令行」为止：节点地址应答的载荷是 16 字节、不带 FINS 头，
 * 命令应答的载荷是 14+ 字节；把最小长度卡太严会让握手响应被判成非法帧。
 */
export const finsTcpFrameParser: FrameParser = (buffer) => {
  if (buffer.length < FINS_TCP_HEADER_LENGTH) return undefined
  if (!isFinsMagic(buffer)) {
    throw new PlcError({
      code: "PROTOCOL_ERROR",
      message: `FINS/TCP 帧应以 FINS 开头，实际 ${(buffer[0] ?? 0).toString(16)} ${(buffer[1] ?? 0).toString(16)}`,
      detail: { byte0: buffer[0], byte1: buffer[1] },
    })
  }
  const length = u32be(buffer, 4)
  // 载荷至少要能放命令码 + 错误码（节点地址应答的最小形态）。
  if (length < 8) {
    throw new PlcError({
      code: "PROTOCOL_ERROR",
      message: `FINS/TCP 长度字段非法：${length}`,
      detail: { length },
    })
  }
  const total = FINS_TCP_HEADER_LENGTH + length
  // 数据还没到齐：TCP 分段是常态，继续等。
  if (buffer.length < total) return undefined
  return buffer.slice(0, total)
}

/** FINS/UDP 一个数据报就是一条完整的 FINS 帧（没有 `FINS` 包裹头）。 */
export const finsUdpFrameParser: FrameParser = (buffer) => {
  if (buffer.length < FINS_HEADER_LENGTH + 4) {
    throw new PlcError({
      code: "PROTOCOL_ERROR",
      message: `FINS/UDP 数据报过短：${buffer.length} 字节（至少 ${FINS_HEADER_LENGTH + 4}）`,
      detail: { length: buffer.length },
    })
  }
  return buffer.slice()
}

/** 常见 FINS 结束码。未收录的码不猜含义，只报数值。 */
const FINS_END_CODES: Readonly<Record<number, string>> = {
  0x0000: "正常结束",
  0x0101: "本地节点未加入网络",
  0x0104: "远程网络访问未完成",
  0x0105: "节点地址超出范围",
  0x0201: "目标节点不在网络中",
  0x0202: "目标节点未运行",
  0x0204: "目标节点忙",
  0x0205: "目标节点无响应",
  0x0301: "通信控制器错误",
  0x0302: "CPU 单元错误",
  0x0303: "控制器错误",
  0x0304: "单元错误",
  0x0401: "命令未定义（该单元不支持这条 MRC/SRC）",
  0x0402: "命令不支持位访问/字访问的该组合",
  0x1001: "命令长度过长",
  0x1002: "命令长度过短",
  0x1101: "区域代码未定义",
  0x1102: "地址范围越界",
  0x1103: "地址 + 点数超出区域末尾",
  0x1104: "地址与访问方式不对齐（位/字混用）",
  0x1106: "响应数据过长",
}

function describeEndCode(endCode: number): string {
  return FINS_END_CODES[endCode] ?? "未收录的结束码"
}

function deviceError(endCode: number, label: string, raw: string): PlcError {
  const code = endCode.toString(16).toUpperCase().padStart(4, "0")
  return new PlcError({
    code: "DEVICE_ERROR",
    message: `${label} 设备返回结束码 0x${code}（${describeEndCode(endCode)}）：${raw}`,
    detail: { endCode, raw, description: describeEndCode(endCode) },
  })
}

/**
 * FINS 自己的连接参数。
 *
 * 四个值早就在 `OmronFinsOptions` 里存在，但**没有入口能传进来** —— 上一版只能在
 * 代码里改驱动构造参数。这里把它们声明成 URI 参数，默认值仍由各字段自己的
 * 「未提供时走握手/0」逻辑决定，不在参数表里编默认值。
 *
 * 目标节点号的连接级默认叫 `station`（与 Modbus / MC 同一个词，同一个 `role`），
 * `remote-node` 是「固定目标节点」的显式写法，两者同时给时 `station` 优先。
 */
const OMRON_CONNECTION_PARAMETERS: readonly PlcParameterSpec[] = [
  {
    name: "station",
    aliases: ["remote-node", "destination-node", "da1"],
    title: "目标节点号（DA1）",
    kind: "int",
    // 上限取 255 而不是 254：255 是 FINS 广播节点，读它没有意义，但存量连接串里
    // 确实可能出现这个值 —— 把它判成「非法参数」会让老设备在升级后直接采不到数。
    // 真正的语义判据在会话里（DA1=0 明确拒绝），不在这里。
    min: 0,
    max: 255,
    role: "station",
    description: "UDP 必填；TCP 不写则用节点协商得到的服务端节点号。0 = 未指定，设备会丢包。",
  },
  {
    name: "client-node",
    aliases: ["source-node", "sa1", "local-node"],
    title: "本机节点号（SA1）",
    kind: "int",
    min: 0,
    max: 254,
    description: "0 = 交给设备分配（TCP 握手回填）；UDP 建议显式给 1..254。",
  },
  {
    name: "unit-number",
    aliases: ["unit-no", "da2"],
    title: "目标单元号（DA2）",
    kind: "int",
    min: 0,
    max: 255,
    description: "0 = CPU 单元；扩展单元另有编号。",
  },
  {
    name: "network-no",
    aliases: ["network", "dna"],
    title: "目标网络号（DNA）",
    kind: "int",
    min: 0,
    max: 127,
    description: "跨网段经网关访问时才非 0。",
  },
]

export interface OmronFinsOptions {
  readonly protocol: string
  readonly transportKind: PlcTransportKind
  readonly defaultPort?: number
  /**
   * 本机 FINS 节点号（SA1）。0 = 交给设备分配（TCP 握手时设备会回填一个可用值）。
   * UDP 没有握手，0 会原样发出去，多数设备接受，但接网关时建议显式给 1..254。
   */
  readonly clientNode?: number
  /**
   * 目标节点号（DA1）的默认值。地址/连接级 `station` 优先于它。
   * TCP 上如果没写，用握手拿到的服务器节点号。
   */
  readonly remoteNode?: number
  /** 目标单元号（DA2）。0 表示 CPU 单元，扩展单元另有编号。 */
  readonly unitNumber?: number
  /** 目标网络号（DNA）。跨网段经网关访问时才非 0。 */
  readonly network?: number
}

/**
 * 一条 FINS 会话。
 *
 * TCP 与 UDP 的差别只在「有没有 `FINS` 包裹头」和「要不要节点握手」，命令编码完全共用，
 * 所以 `encode` / `decode` 都写一份。TCP 的 `close()` 把 `ready` 打回 false：
 * 链路重建后必须重新握手，否则 DA1/SA1 还是旧值。
 */
export class OmronFinsSession implements PlcSession {
  private sid = 0
  private localNode: number
  private remoteNode: number
  private ready = false
  private pending: Promise<void> | undefined

  constructor(
    private readonly context: PlcSessionContext,
    private readonly options: OmronFinsOptions,
  ) {
    this.localNode = options.clientNode ?? 0
    this.remoteNode = options.remoteNode ?? 0
  }

  private get tcp(): boolean {
    return this.options.transportKind === "tcp"
  }

  async connect(): Promise<void> {
    if (this.ready) return
    if (this.pending !== undefined) return await this.pending
    if (!this.tcp) {
      // FINS/UDP 没有节点协商：DA1/SA1 全部来自配置，到 exchange 里再校验目标节点。
      this.ready = true
      return
    }
    const attempt = this.handshake().then(
      () => {
        this.ready = true
        this.pending = undefined
      },
      (error: unknown) => {
        this.pending = undefined
        throw error
      },
    )
    this.pending = attempt
    return await attempt
  }

  close(): void {
    // 传输由连接层关闭；这里只标记会话失效，重连后重新握手。
    this.ready = false
    this.pending = undefined
  }

  async read(request: PlcReadRequest): Promise<Uint8Array> {
    if (request.bytes <= 0) return new Uint8Array(0)
    await this.connect()
    const { address } = request
    const spec = areaSpec(address)
    const word = address.offset
    const bit = address.bit ?? 0
    if (request.bit) {
      // 一次位访问只能落在同一个字内（点数上限 16、且不能越过字尾），跨字由这里自己拆包：
      // 把「连续位」拆成「每字一条命令」，否则 `D0.0` 读 32 位会被设备以 0x1104 拒绝，
      // 而报错信息只会指向地址，看不出真正原因是点数。
      const out = new Uint8Array(request.bytes)
      let done = 0
      while (done < request.bytes) {
        const absolute = bit + done
        const currentWord = word + Math.floor(absolute / 16)
        const currentBit = absolute % 16
        const span = Math.min(16 - currentBit, request.bytes - done)
        const data = await this.exchange(
          SRC_MEMORY_READ,
          // 位读：区域位代码 + 字地址 + 位号 + 点数（点数按位计）。
          new FrameBuilder()
            .u8(spec.bitCode)
            .u16be(currentWord)
            .u8(currentBit)
            .u16be(span)
            .toBytes(),
          span,
          address,
        )
        // FINS 位读每个点回 1 字节（0x00/0x01），与契约的「每字节一位」同形，直接归一即可。
        for (let index = 0; index < span; index += 1) {
          out[done + index] = (data[index] ?? 0) === 0 ? 0 : 1
        }
        done += span
      }
      return out
    }
    if (request.bytes % 2 !== 0) {
      throw new PlcError({
        code: "INVALID_VALUE",
        message: `FINS 按字读写，字节数必须是偶数，实际 ${request.bytes}`,
        detail: { bytes: request.bytes, raw: address.raw },
      })
    }
    const words = request.bytes / 2
    if (words > 0xffff) {
      throw new PlcError({
        code: "INVALID_VALUE",
        message: `FINS 单条命令字数超出 16 位字段：${words}`,
        detail: { words, raw: address.raw },
      })
    }
    const data = await this.exchange(
      SRC_MEMORY_READ,
      new FrameBuilder()
        .u8(spec.wordCode)
        .u16be(word)
        // 字访问时位号字节必须是 0：非 0 会被设备当成位访问。
        .u8(0)
        .u16be(request.bytes / 2)
        .toBytes(),
      request.bytes,
      address,
    )
    return data
  }

  async write(request: PlcWriteRequest): Promise<void> {
    await this.connect()
    const { address, payload } = request
    if (payload.length === 0) {
      throw new PlcError({ code: "INVALID_VALUE", message: "FINS 写操作需要至少一个值" })
    }
    const spec = areaSpec(address)
    const word = address.offset
    const bit = address.bit ?? 0
    if (request.bit) {
      // 与位读对称：跨字拆包。位写每条命令的应答不带数据，所以逐条写即可，
      // 中途失败会抛出去（连接层转成 bad 样本），已经写下的位不会回滚 —— 这是协议本身的
      // 原子性粒度（1 字），不要在上层假装它是一次原子写。
      let done = 0
      while (done < payload.length) {
        const absolute = bit + done
        const currentWord = word + Math.floor(absolute / 16)
        const currentBit = absolute % 16
        const span = Math.min(16 - currentBit, payload.length - done)
        const bits = new Uint8Array(span)
        for (let index = 0; index < span; index += 1) {
          bits[index] = (payload[done + index] ?? 0) === 0 ? 0 : 1
        }
        await this.exchange(
          SRC_MEMORY_WRITE,
          new FrameBuilder()
            .u8(spec.bitCode)
            .u16be(currentWord)
            .u8(currentBit)
            .u16be(span)
            .bytes(bits)
            .toBytes(),
          0,
          address,
        )
        done += span
      }
      return
    }
    if (payload.length % 2 !== 0) {
      throw new PlcError({
        code: "INVALID_VALUE",
        message: `FINS 按字写，payload 必须是偶数字节，实际 ${payload.length}`,
        detail: { bytes: payload.length, raw: address.raw },
      })
    }
    await this.exchange(
      SRC_MEMORY_WRITE,
      new FrameBuilder()
        .u8(spec.wordCode)
        .u16be(word)
        .u8(0)
        .u16be(payload.length / 2)
        .bytes(payload)
        .toBytes(),
      0,
      address,
    )
  }

  /** 节点地址请求：交换客户端/服务器节点号。失败一律 `CONNECT_FAILED`。 */
  private async handshake(): Promise<void> {
    const frame = new FrameBuilder()
      .u8s(...FINS_MAGIC)
      .u32be(NODE_REQUEST_LENGTH)
      // 命令码 0x00000000 = 节点地址请求；错误码请求侧恒 0。
      .u32be(0)
      .u32be(0)
      .u32be(this.localNode)
      .toBytes()
    try {
      const response = await this.context.transport.transact(
        frame,
        finsTcpFrameParser,
        this.context.timeoutMs,
      )
      const length = u32be(response, 4)
      if (
        length < NODE_RESPONSE_LENGTH ||
        response.length < FINS_TCP_HEADER_LENGTH + NODE_RESPONSE_LENGTH
      ) {
        throw new PlcError({
          code: "CONNECT_FAILED",
          message: `FINS 节点协商应答过短：长度字段 ${length}，实际 ${response.length} 字节`,
          detail: { length, received: response.length },
        })
      }
      const command = u32be(response, 8)
      const errorCode = u32be(response, 12)
      if (command !== 0) {
        throw new PlcError({
          code: "CONNECT_FAILED",
          message: `FINS 节点协商应答命令码应为 0，实际 0x${command.toString(16)}`,
          detail: { command },
        })
      }
      if (errorCode !== 0) {
        throw new PlcError({
          code: "CONNECT_FAILED",
          message: `FINS 节点协商被拒绝，错误码 0x${errorCode.toString(16).toUpperCase().padStart(8, "0")}`,
          detail: { errorCode },
        })
      }
      // 设备可回填一个自己分配的节点号，以应答为准（请求里的 0 表示「你分一个」）。
      this.localNode = u32be(response, 16) & 0xff
      const serverNode = u32be(response, 20) & 0xff
      // 显式配置的 DA1 优先：经网关访问时服务端节点号未必是目标 PLC 的节点号。
      this.remoteNode = this.options.remoteNode ?? serverNode
      this.context.log("info", "[omron-fins] 节点协商完成", {
        localNode: this.localNode,
        remoteNode: this.remoteNode,
      })
    } catch (error) {
      if (PlcError.is(error) && error.code === "CONNECT_FAILED") throw error
      const info = error instanceof Error ? error.message : String(error)
      throw new PlcError({
        code: "CONNECT_FAILED",
        message: `FINS 节点协商失败：${info}`,
        cause: error,
      })
    }
  }

  /**
   * 组一条命令帧、发出去、校验应答头并剥出数据区。
   *
   * `expectedBytes` 是**应答数据区应有的字节数**。写操作用 `0`：FINS 的写应答只回结束码、
   * 不带数据区，如果也按 payload 长度校验，每次写都会因为「读响应短于请求」被判成坏样本。
   */
  private async exchange(
    subCommand: number,
    parameters: Uint8Array,
    expectedBytes: number,
    address: PlcAddress,
  ): Promise<Uint8Array> {
    // DA1：地址/连接级 station 优先（点表按目标节点分组时用到），其次握手/配置值。
    const destination = address.station ?? this.remoteNode
    // DA1=0 表示「未指定节点」，设备收到会静默丢包（表现是永远 TIMEOUT，看不出原因）。
    // 与其让现场去猜，不如在这里明确拒绝：UDP 必须配 station，TCP 必须等握手回填。
    if (destination === 0) {
      throw new PlcError({
        code: "CONNECT_FAILED",
        message:
          "FINS 缺少目标节点号（DA1=0）：UDP 请在连接配置写 station，TCP 请检查节点协商是否成功",
      })
    }
    this.sid = this.sid >= 0xff ? 0 : this.sid + 1
    const sid = this.sid
    const fins = new FrameBuilder()
      .u8(ICF_COMMAND)
      .u8(0x00)
      .u8(GATEWAY_COUNT)
      .u8(this.options.network ?? 0)
      .u8(destination)
      .u8(this.options.unitNumber ?? 0)
      .u8(0x00)
      .u8(this.localNode)
      .u8(0x00)
      .u8(sid)
      .u8(CMD_READ)
      .u8(subCommand)
      .bytes(parameters)
      .toBytes()
    const frame = this.tcp
      ? new FrameBuilder()
          .u8s(...FINS_MAGIC)
          .u32be(fins.length)
          .bytes(fins)
          .toBytes()
      : fins
    const response = await this.context.transport.transact(
      frame,
      this.tcp ? finsTcpFrameParser : finsUdpFrameParser,
      this.context.timeoutMs,
    )
    const body = this.tcp ? response.subarray(FINS_TCP_HEADER_LENGTH) : response
    const data = decodeResponse(body, sid, address.raw)
    if (data.length < expectedBytes) {
      throw new PlcError({
        code: "PROTOCOL_ERROR",
        message: `FINS 读响应短于请求：需要 ${expectedBytes} 字节，收到 ${data.length}：${address.raw}`,
        detail: { expected: expectedBytes, received: data.length, raw: address.raw },
      })
    }
    return data.slice(0, expectedBytes)
  }
}

/**
 * 校验 FINS 应答并返回数据区。
 *
 * 顺序：长度 → 应答标志/服务号 → 命令回显 → 结束码。结束码放在最后看，是因为
 * 「设备明确拒绝」比「消息号不对」更能说明问题；但服务号不对时结束码本身也不可信。
 */
function decodeResponse(body: Uint8Array, expectedSid: number, raw: string): Uint8Array {
  if (body.length < FINS_HEADER_LENGTH + 4) {
    throw new PlcError({
      code: "PROTOCOL_ERROR",
      message: `FINS 应答不足 ${FINS_HEADER_LENGTH + 4} 字节（实际 ${body.length}）：${raw}`,
      detail: { length: body.length, raw },
    })
  }
  const icf = body[0] ?? 0
  if ((icf & ICF_RESPONSE_BIT) === 0) {
    // 应答位（0x40）没置起：这是命令帧或别的什么，结束码位置不再可信，
    // 直接判协议错 —— 继续往下解只会把垃圾字节当成值返回。
    throw new PlcError({
      code: "PROTOCOL_ERROR",
      message: `FINS 应答标志位不对（ICF=0x${(icf & 0xff).toString(16)}，应为 0xC0）：${raw}`,
      detail: { icf, raw },
    })
  }
  const sid = body[9] ?? 0
  if (sid !== expectedSid) {
    throw new PlcError({
      code: "PROTOCOL_ERROR",
      message: `FINS 服务号不匹配：期望 ${expectedSid}，收到 ${sid}：${raw}`,
      detail: { expected: expectedSid, received: sid, raw },
    })
  }
  const endCode = u16be(body, 12)
  if (endCode !== 0) throw deviceError(endCode, "FINS", raw)
  return body.slice(FINS_HEADER_LENGTH + 4)
}

/** 从地址里取回区代码；地址不是本驱动解析的就说明装配错了，直接报错而不是猜。 */
function areaSpec(address: PlcAddress): OmronAreaSpec {
  const wordCode = address.options?.wordCode
  const bitCode = address.options?.bitCode
  if (typeof wordCode !== "number" || typeof bitCode !== "number") {
    throw invalidAddress(address.raw, "欧姆龙地址缺少区代码（不是本驱动解析出来的地址）")
  }
  return { wordCode, bitCode }
}

/** 位读必须落在位地址上：字区没有位访问（本驱动的区都支持位，但保持判据一致）。 */
function assertBitArea(address: PlcAddress): void {
  if (address.area === undefined) {
    throw unsupportedAddress(address.raw, "欧姆龙地址缺少区名")
  }
}

export function createOmronDriver(options: OmronFinsOptions): PlcDriver {
  return {
    protocol: options.protocol,
    transportKind: options.transportKind,
    ...(options.defaultPort === undefined ? {} : { defaultPort: options.defaultPort }),
    // 上游 `new ByteTransform(DataFormat.CDAB)`：字内高字节在前、双字低字在前。
    defaultDataFormat: "CDAB",
    capabilities: OMRON_CAPABILITIES,
    // FINS/TCP 有节点号协商（握手），UDP 没有会话层：UDP 版 connect() 只标记 ready。
    connectionHandshake: options.transportKind === "tcp",
    connectionParameters: OMRON_CONNECTION_PARAMETERS,
    parseAddress(raw: string, defaults: PlcAddressDefaults): PlcAddress {
      return parseOmronAddress(raw, defaults, options.protocol)
    },
    byteWidth(type: PlcDataType): number {
      return scalarByteWidth(type)
    },
    // FINS 的 offset 是字地址；位读时 offset 仍是字、位号在 address.bit。
    addressUnit(address, bit): PlcAddressUnit {
      assertBitArea(address)
      return bit ? "bit" : "word"
    },
    createSession(context: PlcSessionContext): PlcSession {
      // URI 参数覆盖构造期默认值；未给则沿用驱动自己的既有逻辑（握手回填等）。
      const params = context.protocolParams ?? {}
      const sessionOptions: OmronFinsOptions = {
        ...options,
        ...optionalInt("clientNode", params["client-node"]),
        // `station` 是规范名（`remote-node` / `da1` 是别名，解析后统一落在它上面）。
        ...optionalInt("remoteNode", params["station"]),
        ...optionalInt("unitNumber", params["unit-number"]),
        ...optionalInt("network", params["network-no"]),
      }
      return new OmronFinsSession(context, sessionOptions)
    },
    scanAddresses(session: PlcSession, scanOptions: DeviceAddressScanOptions) {
      return scanOmronAddresses(session, scanOptions, options.protocol)
    },
  }
}

/** 欧姆龙 FINS 扫描：0x1102/0x1103 是设备明确的地址越界。 */
function scanOmronAddresses(
  session: PlcSession,
  options: DeviceAddressScanOptions,
  protocol: string,
) {
  const source: AddressScanSource = {
    protocol,
    enumerable: true,
    exhaustive: true,
    candidates() {
      const out: AddressCandidate[] = []
      for (const area of PLC_DEVICE_AREAS.omron) {
        if (area.aliasOf !== undefined) continue
        const bit = area.boolOnly === true
        for (let offset = 0; offset <= Math.min(PLC_AREA_LIMITS.omron.max, 32); offset += 1) {
          out.push({ address: `${area.value}${offset}`, bytes: bit ? 1 : 2, bit })
        }
      }
      return out
    },
    async read(candidate) {
      const address = parseOmronAddress(candidate.address, {}, protocol)
      return await session.read({ address, bytes: candidate.bytes, bit: candidate.bit })
    },
    classify(error) {
      if (error instanceof PlcError && error.code === "DEVICE_ERROR") {
        const detail = error.detail as { endCode?: number } | undefined
        if (detail?.endCode === 0x1102 || detail?.endCode === 0x1103) return "not-found"
      }
      if (error instanceof PlcError && (error.code === "TIMEOUT" || error.code === "CONNECTION_LOST" || error.code === "NOT_CONNECTED" || error.code === "PROTOCOL_ERROR")) {
        return "unknown"
      }
      return "error"
    },
  }
  return runAddressScan(source, options)
}

/**
 * FINS 的两个入口。TCP/UDP 默认端口都是 9600（FINS 服务端口，不是串口波特率 ——
 * 上游构造函数的 9600 容易被误读成波特率）。
 */
export const omronDrivers: readonly PlcDriver[] = [
  createOmronDriver({ protocol: "omron-fins-tcp", transportKind: "tcp", defaultPort: 9600 }),
  createOmronDriver({ protocol: "omron-fins-udp", transportKind: "udp", defaultPort: 9600 }),
]

export { FINS_END_CODES }
