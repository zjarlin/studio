import { unsupportedAddress } from "../../../shared/address.ts"
import { PlcError } from "../../../shared/errors.ts"
import { mtsicsAddressSpecOf } from "../../../shared/mtsics.ts"
import type {
  PlcReadRequest,
  PlcSession,
  PlcSessionContext,
  PlcWriteRequest,
} from "../../contract.ts"
import {
  decodeMtsicsLine,
  decodeMtsicsNumber,
  encodeMtsicsCommand,
  encodeMtsicsNumber,
  mtsicsParser,
  parseMtsicsWeight,
  type MtsicsResponseLine,
} from "./framing.ts"

export class MtsicsSession implements PlcSession {
  constructor(private readonly context: PlcSessionContext) {}

  async connect(): Promise<void> {
    // MT-SICS 是行命令协议，没有单独握手。
  }

  close(): void {
    // 传输由连接层关闭。
  }

  async read(request: PlcReadRequest): Promise<Uint8Array> {
    const spec = mtsicsAddressSpecOf(request.address.area ?? "")
    if (spec === undefined) throw unsupportedAddress(request.address.raw, "未知的 MT-SICS 点位")
    if (!spec.readable) {
      throw unsupportedAddress(request.address.raw, `MT-SICS ${spec.name} 是命令点，不支持读取`)
    }
    if (spec.kind === "identify") {
      const response = await this.command("I0")
      const text = /^"?(.*?)"?$/u.exec(response.rest.trim())?.[1] ?? ""
      const out = new Uint8Array(request.bytes)
      const bytes = new TextEncoder().encode(text)
      out.set(bytes.subarray(0, request.bytes))
      return out
    }
    const response = await this.command("SI")
    const weight = parseMtsicsWeight(response)
    if (spec.kind === "status") {
      if (!request.bit) throw unsupportedAddress(request.address.raw, "stable 点位必须按 BOOL 读取")
      return Uint8Array.of(weight.stable ? 1 : 0)
    }
    if (weight.value === undefined) {
      throw new PlcError({
        code: "DEVICE_ERROR",
        message: `MT-SICS 终端当前不提供重量值：${response.line}`,
        detail: { status: weight.status },
      })
    }
    return encodeMtsicsNumber(weight.value, request.bytes)
  }

  async write(request: PlcWriteRequest): Promise<void> {
    const spec = mtsicsAddressSpecOf(request.address.area ?? "")
    if (spec === undefined) throw unsupportedAddress(request.address.raw, "未知的 MT-SICS 点位")
    if (!spec.writable) {
      throw unsupportedAddress(request.address.raw, `MT-SICS ${spec.name} 是只读点`)
    }
    if (spec.kind === "tare") {
      if (request.bit) throw unsupportedAddress(request.address.raw, "tare 必须是数值，不是 BOOL")
      const value = decodeMtsicsNumber(request.payload)
      const response = await this.command(`TAR ${value}`)
      if (response.status !== "A") this.failCommand(response)
      return
    }
    if (request.payload[0] !== 1) {
      throw new PlcError({
        code: "UNSUPPORTED_OPERATION",
        message: `MT-SICS ${spec.name} 只支持写入 true 触发命令`,
      })
    }
    const command = spec.kind === "zero" ? "Z" : spec.kind === "tare-clear" ? "TAC" : "@"
    const response = await this.command(command)
    if (spec.kind !== "reset" && response.status !== "A") this.failCommand(response)
  }

  private async command(command: string): Promise<MtsicsResponseLine> {
    const raw = await this.context.transport.transact(
      encodeMtsicsCommand(command),
      mtsicsParser,
      this.context.timeoutMs,
    )
    const response = decodeMtsicsLine(raw)
    if (response.command === "ES" || response.status === "I") this.failCommand(response)
    return response
  }

  private failCommand(response: MtsicsResponseLine): never {
    throw new PlcError({
      code: "DEVICE_ERROR",
      message: `MT-SICS 设备拒绝命令：${response.line}`,
      detail: { command: response.command, status: response.status },
    })
  }
}

