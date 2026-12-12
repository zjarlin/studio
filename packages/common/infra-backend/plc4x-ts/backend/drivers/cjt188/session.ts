import { PlcError } from "../../../shared/errors.ts"
import type {
  PlcReadRequest,
  PlcSession,
  PlcSessionContext,
  PlcWriteRequest,
} from "../../contract.ts"
import { bcdToBigInt, bigIntToBytes } from "../meter/bcd.ts"
import { cjt188MeterBytes, cjt188OptionsOf } from "./address.ts"
import { buildCjt188ReadFrame, cjt188Parser, CJT188_CONTROL } from "./framing.ts"

export interface Cjt188SessionOptions {
  readonly defaultMeter: string
  readonly meterType: number
  readonly wakeupBytes: number
}

/**
 * CJ/T 188 会话（第一期只读）。
 *
 * 为什么先不做写：188 的写数据（`04H`）要求先读密钥版本、再按厂商约定的密钥流程下发，
 * 阀控还走厂家自定义的 `2AH` + `A017`。在没有真实表做回放之前实现它，只能得到一段
 * 「看起来能发帧、其实每个厂家都不一样」的代码。写与命令留给 M2（见设计文档 §5.6）。
 */
export class Cjt188Session implements PlcSession {
  constructor(
    private readonly context: PlcSessionContext,
    private readonly options: Cjt188SessionOptions,
  ) {}

  async connect(): Promise<void> {
    // 188 没有协议层握手：串口打开即就绪。
  }

  close(): void {
    // 传输由连接层关闭。
  }

  async read(request: PlcReadRequest): Promise<Uint8Array> {
    const data = await this.fetch(request)
    return materialize(data, request)
  }

  /** 按「表号 + DI」去重：`901FH` 一帧两值，两个点位只发一帧。 */
  async readMany(requests: readonly PlcReadRequest[]): Promise<readonly Uint8Array[]> {
    const results: Uint8Array[] = new Array(requests.length)
    const cache = new Map<string, Uint8Array>()
    for (let index = 0; index < requests.length; index += 1) {
      const request = requests[index]!
      const options = cjt188OptionsOf(request.address)
      const key = `${options.meter}:${options.di}`
      let data = cache.get(key)
      if (data === undefined) {
        data = await this.fetch(request)
        cache.set(key, data)
      }
      results[index] = materialize(data, request)
    }
    return results
  }

  async write(request: PlcWriteRequest): Promise<void> {
    throw new PlcError({
      code: "UNSUPPORTED_OPERATION",
      message: "CJ/T 188 写数据与阀控尚未实现（计划 M2）：本驱动第一期只读",
      detail: { address: request.address.raw },
    })
  }

  private async fetch(request: PlcReadRequest): Promise<Uint8Array> {
    const options = cjt188OptionsOf(request.address)
    const frame = buildCjt188ReadFrame({
      meter: options.meter,
      di: options.di,
      meterType: this.options.meterType,
      wakeupBytes: this.options.wakeupBytes,
    })
    const data = await this.context.transport.transact(
      frame,
      cjt188Parser({
        meter: cjt188MeterBytes(options.meter),
        control: CJT188_CONTROL.read,
        di: options.di,
      }),
      this.context.timeoutMs,
    )
    if (data.length === 0) {
      throw new PlcError({
        code: "PROTOCOL_ERROR",
        message: `CJ/T 188 应答没有数据（DI ${options.di}）`,
        detail: { di: options.di, meter: options.meter },
      })
    }
    return data
  }
}

/**
 * 从一帧数据里取出这一个值。
 *
 * 应答数据域的形状是「DI 回显(2B) + DD(1B) + 数据项」，但 DD 在各家实现里
 * 有可能是长度、子标识，甚至直接就是首个数据字节。这里的处置**只依赖可自校验的部分**：
 *
 * 1. 前两字节与请求的 DI 相同 → 当作回显剥掉（不同则不剥，某些表确实不回显）；
 * 2. 剩下首字节恰好等于「剩余长度 − 1」→ 当作 DD 剥掉（这是长度的唯一自洽解释）；
 * 3. 其余全部当数据项，BCD 解码后按点位类型宽度输出。
 *
 * 这样对单值 DI（`9110`、`8103`）稳定，也不会因为猜错 DD 而读出「看着合理」的值；
 * 多值块（`901F`）在地址解析阶段就被拒了。
 */
function materialize(data: Uint8Array, request: PlcReadRequest): Uint8Array {
  const addressOptions = cjt188OptionsOf(request.address)
  const diHigh = Number.parseInt(addressOptions.di.slice(0, 2), 16)
  const diLow = Number.parseInt(addressOptions.di.slice(2, 4), 16)
  let start = data[0] === diHigh && data[1] === diLow ? 2 : 0
  if (data[start] !== undefined && data[start] === data.length - start - 1) start += 1
  const slice = data.subarray(start)
  if (slice.length === 0) {
    throw new PlcError({
      code: "PROTOCOL_ERROR",
      message: `CJ/T 188 应答里没有数据项（DI ${addressOptions.di}，共 ${data.length} 字节）`,
      detail: { di: addressOptions.di, length: data.length },
    })
  }
  if (slice.length > 8) {
    throw new PlcError({
      code: "PROTOCOL_ERROR",
      message: `CJ/T 188 数据项 ${slice.length} 字节超出 BCD 可解码范围（DI ${addressOptions.di}）`,
      detail: { di: addressOptions.di, length: slice.length },
    })
  }
  return bigIntToBytes(bcdToBigInt(slice), request.bytes)
}
