import { unsupportedAddress } from "../../../shared/address.ts"
import { PlcError } from "../../../shared/errors.ts"
import type {
  PlcReadRequest,
  PlcSession,
  PlcSessionContext,
  PlcWriteRequest,
} from "../../contract.ts"
import { parseAbAddressInfo } from "./address.ts"
import {
  CIP_READ_TAG,
  CIP_WRITE_TAG,
  decodeCipReadValue,
  decodeCipReply,
  decodeEipFrame,
  EIP_SEND_RR_DATA,
  eipParser,
  encodeCipReadTag,
  encodeCipWriteTag,
  encodeRegisterSession,
  encodeSendRRData,
  unconnectedCipOf,
} from "./framing.ts"

export class AbSession implements PlcSession {
  private session = 0
  private senderContext = 1

  constructor(private readonly context: PlcSessionContext) {}

  async connect(): Promise<void> {
    const context = this.nextContext()
    const frame = await this.context.transport.transact(
      encodeRegisterSession(context),
      eipParser,
      this.context.timeoutMs,
    )
    const response = decodeEipFrame(frame)
    if (response.command !== 0x0065 || response.status !== 0) {
      throw new PlcError({
        code: "CONNECT_FAILED",
        message: `EtherNet/IP RegisterSession 失败（cmd=0x${response.command.toString(16)} status=0x${response.status.toString(16)}）`,
      })
    }
    this.session = response.session
    if (this.session === 0) {
      throw new PlcError({ code: "CONNECT_FAILED", message: "EtherNet/IP 未返回有效 session handle" })
    }
  }

  close(): void {
    this.session = 0
  }

  async read(request: PlcReadRequest): Promise<Uint8Array> {
    const info = this.addressInfo(request.address.raw)
    const reply = await this.sendCip(encodeCipReadTag(info.tag, 1), CIP_READ_TAG)
    const decoded = decodeCipReadValue(reply)
    if (request.bit) {
      if (decoded.typeCode === 0xa0) {
        throw new PlcError({ code: "PROTOCOL_ERROR", message: "EtherNet/IP STRING 不能按 BOOL 读取" })
      }
      let nonZero = false
      for (const byte of decoded.value) nonZero ||= byte !== 0
      return Uint8Array.of(nonZero ? 1 : 0)
    }
    if (decoded.typeCode === 0xa0) {
      if (decoded.value.length < 2) {
        throw new PlcError({ code: "PROTOCOL_ERROR", message: "EtherNet/IP STRING 缺少长度字段" })
      }
      const length = (decoded.value[0] ?? 0) | ((decoded.value[1] ?? 0) << 8)
      if (decoded.value.length < 2 + length) {
        throw new PlcError({ code: "PROTOCOL_ERROR", message: "EtherNet/IP STRING 数据截断" })
      }
      const out = new Uint8Array(request.bytes)
      out.set(decoded.value.subarray(2, 2 + Math.min(length, request.bytes)))
      return out
    }
    if (decoded.type === undefined || decoded.type.width !== request.bytes) {
      throw new PlcError({
        code: "PROTOCOL_ERROR",
        message: `EtherNet/IP 返回类型宽度 ${decoded.type?.width ?? "未知"} 与点位 ${request.bytes} 字节不一致`,
        detail: { typeCode: decoded.typeCode, expectedBytes: request.bytes },
      })
    }
    if (decoded.value.length < request.bytes) {
      throw new PlcError({ code: "PROTOCOL_ERROR", message: "EtherNet/IP 值数据截断" })
    }
    return decoded.value.slice(0, request.bytes)
  }

  async write(request: PlcWriteRequest): Promise<void> {
    const info = this.addressInfo(request.address.raw)
    const typeCode = this.writeTypeCode(request, info.cipType)
    const reply = await this.sendCip(
      encodeCipWriteTag(info.tag, typeCode, request.payload, 1),
      CIP_WRITE_TAG,
    )
    if (reply.body.length > 0) {
      throw new PlcError({ code: "PROTOCOL_ERROR", message: "EtherNet/IP Write Tag 响应不应附带数据" })
    }
  }

  private addressInfo(raw: string): ReturnType<typeof parseAbAddressInfo> {
    try {
      return parseAbAddressInfo(raw)
    } catch (error) {
      throw unsupportedAddress(raw, error instanceof Error ? error.message : "tag 名非法")
    }
  }

  private writeTypeCode(request: PlcWriteRequest, configured: number | undefined): number {
    if (configured !== undefined) return configured
    if (request.bit) return 0xc1
    if (request.bytes === 1) return 0xc6
    if (request.bytes === 2) return 0xc3
    if (request.bytes === 4) return 0xc4
    if (request.bytes === 8) return 0xcb
    throw new PlcError({
      code: "INVALID_VALUE",
      message: `无法为 ${request.bytes} 字节 EtherNet/IP 值推断 CIP 类型，请在地址后写 :INT32 / :FLOAT32 等类型`,
    })
  }

  private nextContext(): Uint8Array {
    const value = this.senderContext
    this.senderContext = (this.senderContext + 1) & 0xffffffff
    return Uint8Array.of(value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, (value >>> 24) & 0xff, 0, 0, 0, 0)
  }

  private async sendCip(cip: Uint8Array, expectedService: number) {
    if (this.session === 0) throw new PlcError({ code: "NOT_CONNECTED", message: "EtherNet/IP 会话未建立" })
    const frame = await this.context.transport.transact(
      encodeSendRRData(this.session, cip, this.nextContext()),
      eipParser,
      this.context.timeoutMs,
    )
    const eip = decodeEipFrame(frame)
    if (eip.command !== EIP_SEND_RR_DATA || eip.session !== this.session) {
      throw new PlcError({
        code: "PROTOCOL_ERROR",
        message: "EtherNet/IP 响应 command/session 与请求不一致",
      })
    }
    const reply = decodeCipReply(unconnectedCipOf(frame), expectedService)
    if (reply.status !== 0) {
      throw new PlcError({
        code: "DEVICE_ERROR",
        message: `EtherNet/IP CIP 设备错误：status=0x${reply.status.toString(16)}`,
        detail: { status: reply.status },
      })
    }
    return reply
  }
}

