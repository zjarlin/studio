import { unsupportedAddress } from "../../../shared/address.ts"
import { PlcError } from "../../../shared/errors.ts"
import { parseFanucAddressParts, type FanucFieldSpec } from "../../../shared/fanuc.ts"
import type {
  PlcReadRequest,
  PlcSession,
  PlcSessionContext,
  PlcWriteRequest,
} from "../../contract.ts"
import {
  decodeDbpResponse,
  encodeDbpRequest,
  encodeDbpU16Pair,
  FANUC_DBP_CONNECT,
  fanucParser,
} from "./framing.ts"

export class FanucSession implements PlcSession {
  constructor(private readonly context: PlcSessionContext) {}

  async connect(): Promise<void> {
    await this.command(FANUC_DBP_CONNECT, new Uint8Array(0))
  }

  close(): void {
    // DBP 的 disconnect 是可选清理帧；关闭连接本身即可释放会话。
  }

  async read(request: PlcReadRequest): Promise<Uint8Array> {
    if (request.bit) throw unsupportedAddress(request.address.raw, "FANUC 字段不支持 BOOL 位读")
    const parts = parseFanucAddressParts(request.address.raw)
    const body = requestBody(parts.field, parts.axis ?? 0)
    const data = await this.command(parts.field.command, body)
    if (parts.field.text === true) {
      const out = new Uint8Array(request.bytes)
      out.set(data.subarray(0, request.bytes))
      return out
    }
    const end = parts.field.offset + parts.field.width
    if (request.bytes !== parts.field.width || data.length < end) {
      throw new PlcError({
        code: "PROTOCOL_ERROR",
        message: `FANUC ${parts.field.name} 返回 ${data.length} 字节，与点位 ${request.bytes} 字节不一致`,
        detail: { field: parts.field.name, expected: request.bytes, actual: data.length },
      })
    }
    return data.slice(parts.field.offset, end)
  }

  async write(request: PlcWriteRequest): Promise<void> {
    throw new PlcError({
      code: "UNSUPPORTED_OPERATION",
      message: `FANUC ${request.address.raw} 当前为只读`,
    })
  }

  private async command(command: number, body: Uint8Array): Promise<Uint8Array> {
    const frame = await this.context.transport.transact(
      encodeDbpRequest(command, body),
      fanucParser,
      this.context.timeoutMs,
    )
    const response = decodeDbpResponse(frame)
    if (response.code !== 0) {
      throw new PlcError({
        code: "DEVICE_ERROR",
        message: `FANUC DBP 命令 0x${command.toString(16)} 失败：ret=${response.code}`,
        detail: { command, returnCode: response.code },
      })
    }
    return response.data
  }
}

function requestBody(field: FanucFieldSpec, axis: number): Uint8Array {
  if (field.positionType !== undefined) return encodeDbpU16Pair(field.positionType, axis)
  if (field.parameterNumber !== undefined) return encodeDbpU16Pair(field.parameterNumber, 4)
  return new Uint8Array(0)
}

