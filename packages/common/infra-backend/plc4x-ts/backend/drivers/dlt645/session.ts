import type { PlcAddress } from "../../../shared/address.ts"
import { PlcError } from "../../../shared/errors.ts"
import type {
  PlcReadRequest,
  PlcSession,
  PlcSessionContext,
  PlcWriteRequest,
} from "../../contract.ts"
import { dlt645MeterBytes, dlt645OptionsOf } from "./address.ts"
import type { Dlt645AddressOptions } from "./address.ts"
import {
  bcdToBigInt,
  bigIntToBcdBytes,
  bigIntToBytes,
  buildDlt645ControlFrame,
  buildDlt645ReadFrame,
  buildDlt645WriteFrame,
  DLT645_CONTROL,
  DLT645_CONTROL_LAYOUTS,
  dlt645DiBytes,
  dlt645OperatorBytes,
  dlt645Parser,
  dlt645PasswordBytes,
} from "./framing.ts"
import type { Dlt645ControlLayout } from "./framing.ts"

export interface Dlt645ControlConfig {
  /** 动作 → 控制码的布局：`code`（标准 1CH/1DH）或 `word`（固定码 + 命令字）。 */
  readonly layout: Dlt645ControlLayout
  /** 跳闸控制码，默认 `0x1C`。 */
  readonly tripControl: number
  /** 合闸控制码，默认 `0x1D`。 */
  readonly closeControl: number
  /** `word` 布局用的固定控制码（默认同 `tripControl`，即 1CH）。 */
  readonly commandControl: number
}

export interface Dlt645SessionOptions {
  /** 连接级默认表号（12 位 BCD 十进制串）。 */
  readonly defaultMeter: string
  /** 前导 `FE` 个数。 */
  readonly wakeupBytes: number
  /** 二级密码；写数据（14H）与控制命令都必须。 */
  readonly password?: string
  /** 操作者代码（8 位十进制）。 */
  readonly operatorCode: string
  /** 密码级别字节（PA），默认 0x02。 */
  readonly passwordLevel: number
  /** 控制命令布局，缺省按标准（控制码区分动作）。 */
  readonly control?: Dlt645ControlConfig
}

/**
 * DL/T 645 会话。
 *
 * 三个刻意的取舍：
 * 1. **不重试**。串行总线上重发一帧会让「设备真的没答」与「答得慢」混在一起，
 *    退避与重连归连接层；驱动只负责这一问一答。
 * 2. **BCD 在这里解码**（见设计文档 ADR-3）。DI 决定线路编码，不是点位类型决定；
 *    解成整数后按大端返回，连接层照 `dataFormat` 解释，点位只用 `scale` 管小数位。
 * 3. **一个 DI 一帧**。数据块（`FFH`）也走同一条路径，`.N` 只在返回的字节里切片，
 *    不额外发帧；`readMany` 按「表号 + DI」去重，一块表十几个点位只发十几帧，
 *    不会因为点位多而翻倍。
 */
export class Dlt645Session implements PlcSession {
  constructor(
    private readonly context: PlcSessionContext,
    private readonly options: Dlt645SessionOptions,
  ) {}

  async connect(): Promise<void> {
    // 645 没有协议层握手：串口打开即就绪。设备在不在，要读一次才知道。
  }

  close(): void {
    // 传输由连接层关闭。
  }

  async read(request: PlcReadRequest): Promise<Uint8Array> {
    const data = await this.fetch(request.address)
    return materialize(data, request)
  }

  /**
   * 批量读：按「表号 + DI」去重后逐帧发，点位从同一帧里切片。
   *
   * 顺序与入参一致；跨表/跨 DI 不能合并（本来也是不同帧）。
   */
  async readMany(requests: readonly PlcReadRequest[]): Promise<readonly Uint8Array[]> {
    const results: Uint8Array[] = new Array(requests.length)
    const cache = new Map<string, Uint8Array>()
    for (let index = 0; index < requests.length; index += 1) {
      const request = requests[index]!
      const options = dlt645OptionsOf(request.address)
      const key = `${options.meter}:${options.di}`
      let data = cache.get(key)
      if (data === undefined) {
        data = await this.fetch(request.address)
        cache.set(key, data)
      }
      results[index] = materialize(data, request)
    }
    return results
  }

  async write(request: PlcWriteRequest): Promise<void> {
    const options = dlt645OptionsOf(request.address)
    if (options.kind === "control") {
      await this.control(request, options)
      return
    }
    const password = this.options.password
    if (password === undefined || password === "") {
      throw new PlcError({
        code: "INVALID_VALUE",
        message: "DL/T 645 写数据需要连接参数 level-2-password（二级密码）",
        detail: { di: options.di },
      })
    }
    const frame = buildDlt645WriteFrame({
      meter: options.meter,
      di: options.di,
      password: dlt645PasswordBytes(password, this.options.passwordLevel),
      operatorCode: dlt645OperatorBytes(this.options.operatorCode),
      value: bigIntToBcdBytes(bytesToBigInt(request.payload), request.payload.length),
      wakeupBytes: this.options.wakeupBytes,
    })
    await this.context.transport.transact(
      frame,
      dlt645Parser({
        meter: dlt645MeterBytes(options.meter),
        control: DLT645_CONTROL.write,
        expectedDataBytes: 0,
        di: options.di,
      }),
      this.context.timeoutMs,
    )
  }

  /**
   * 控制命令（跳闸 / 合闸）。
   *
   * 值口径：`1`（或 `true`）= 合闸，`0`（或 `false`）= 分闸/跳闸。其它值直接拒 ——
   * 控制位是多值语义，收下 2 再「猜一个」等于替现场决定闸刀位置。
   *
   * 布局由连接参数 `control-layout` 选（见 `framing.ts` 的 `Dlt645ControlLayout`）：
   * 标准是控制码区分动作（1CH 跳 / 1DH 合），部分是固定码 + 数据域命令字。这是
   * **唯一**允许按厂家切换的地方：帧结构、校验、数据域偏移都不开放配置。
   */
  private async control(request: PlcWriteRequest, options: Dlt645AddressOptions): Promise<void> {
    const password = this.options.password
    if (password === undefined || password === "") {
      throw new PlcError({
        code: "INVALID_VALUE",
        message: "DL/T 645 控制命令需要连接参数 level-2-password（二级密码）",
        detail: { meter: options.meter },
      })
    }
    const action = controlActionOf(bytesToBigInt(request.payload))
    const config = this.options.control ?? DEFAULT_CONTROL
    const control = config.layout === "word" ? config.commandControl : action === "close" ? config.closeControl : config.tripControl
    const frame = buildDlt645ControlFrame({
      meter: options.meter,
      control,
      password: dlt645PasswordBytes(password, this.options.passwordLevel),
      operatorCode: dlt645OperatorBytes(this.options.operatorCode),
      ...(config.layout === "word" ? { commandByte: action === "close" ? 0x01 : 0x00 } : {}),
      wakeupBytes: this.options.wakeupBytes,
    })
    // 控制应答的数据域长度各家不一（标准 L=0，部分表回显命令字），所以不校验字节数；
    // 控制码与表号仍严格校验，异常应答照样落 DEVICE_ERROR。
    await this.context.transport.transact(
      frame,
      dlt645Parser({ meter: dlt645MeterBytes(options.meter), control }),
      this.context.timeoutMs,
    )
  }

  private async fetch(address: PlcAddress): Promise<Uint8Array> {
    const options = dlt645OptionsOf(address)
    if (options.kind === "control") {
      throw new PlcError({
        code: "UNSUPPORTED_OPERATION",
        message: "DL/T 645 控制地址（ctl）只能写，不能读",
        detail: { address: address.raw },
      })
    }
    const frame = buildDlt645ReadFrame({
      meter: options.meter,
      di: options.di,
      wakeupBytes: this.options.wakeupBytes,
    })
    const data = await this.context.transport.transact(
      frame,
      dlt645Parser({
        meter: dlt645MeterBytes(options.meter),
        control: DLT645_CONTROL.read,
        di: options.di,
      }),
      this.context.timeoutMs,
    )
    if (data.length === 0) {
      throw new PlcError({
        code: "PROTOCOL_ERROR",
        message: `DL/T 645 应答没有数据（DI ${options.di}）`,
        detail: { di: options.di, meter: options.meter },
      })
    }
    return data
  }
}

/**
 * 应答数据域开头的 DI 回显长度。
 *
 * 645-2007 的读应答数据域是 `DI(4) + 数据项`，DI 同样 +33H。早先的实现直接从第 0 字节
 * 取数据，单测里用「不含 DI 的假应答」所以全绿，接上真表会把 DI 字节当读数
 * （读 `00010000` 得到 10000 而不是电能值）—— 软表联调用例 `tests/loopback-meter.test.ts`
 * 抓到的就是这个。少数表不回显 DI，所以按「前 4 字节是否等于请求的 DI」判定，不硬编码。
 */
function dataBase(data: Uint8Array, options: Dlt645AddressOptions): number {
  const di = dlt645DiBytes(options.di)
  if (data.length < 4) return 0
  for (let index = 0; index < 4; index += 1) {
    if (data[index] !== di[index]) return 0
  }
  return 4
}

/** 从一帧数据里取出点位要的那一段，并解成大端整数。 */
function materialize(data: Uint8Array, request: PlcReadRequest): Uint8Array {
  const options = dlt645OptionsOf(request.address)
  const base = dataBase(data, options)
  if (request.bit) {
    const out = new Uint8Array(request.bytes)
    for (let index = 0; index < request.bytes; index += 1) {
      const byteIndex = base + options.field + Math.floor(index / 8)
      const byte = data[byteIndex]
      if (byte === undefined) {
        throw new PlcError({
          code: "PROTOCOL_ERROR",
          message: `DL/T 645 位读越界：DI ${options.di} 只有 ${data.length} 字节，需要第 ${byteIndex} 字节`,
          detail: { di: options.di, length: data.length, byteIndex },
        })
      }
      out[index] = ((byte >> (index % 8)) & 0x01) === 1 ? 1 : 0
    }
    return out
  }
  const start = base + options.field * request.bytes
  const slice = data.subarray(start, start + request.bytes)
  if (slice.length === 0) {
    throw new PlcError({
      code: "PROTOCOL_ERROR",
      message: `DL/T 645 数据块切分越界：DI ${options.di} 只有 ${data.length} 字节，字段 ${options.field} 需要 ${request.bytes} 字节`,
      detail: { di: options.di, length: data.length, field: options.field },
    })
  }
  return bigIntToBytes(bcdToBigInt(slice), request.bytes)
}

function bytesToBigInt(bytes: Uint8Array): bigint {
  let value = 0n
  for (const byte of bytes) value = (value << 8n) | BigInt(byte)
  return value
}

/** 控制值口径：1/true = 合闸，0/false = 分闸。 */
function controlActionOf(value: bigint): "close" | "trip" {
  if (value === 0n) return "trip"
  if (value === 1n) return "close"
  throw new PlcError({
    code: "INVALID_VALUE",
    message: `DL/T 645 控制命令只接受 1（合闸）/ 0（分闸）：收到 ${value.toString()}`,
  })
}

const DEFAULT_CONTROL: Dlt645ControlConfig = {
  layout: "code",
  tripControl: DLT645_CONTROL.close,
  closeControl: DLT645_CONTROL.open,
  commandControl: DLT645_CONTROL.close,
}

/** 连接参数 `control-layout` 的取值校验（供驱动层复用）。 */
export function assertControlLayout(text: string): Dlt645ControlLayout {
  const normalized = text.trim().toLowerCase()
  if (!DLT645_CONTROL_LAYOUTS.has(normalized)) {
    throw new PlcError({
      code: "INVALID_VALUE",
      message: `连接参数 control-layout 只接受 code / word：${text}`,
    })
  }
  return normalized as Dlt645ControlLayout
}
