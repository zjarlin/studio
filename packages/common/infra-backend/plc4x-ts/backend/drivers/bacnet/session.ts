import { unsupportedAddress } from "../../../shared/address.ts"
import { PlcError } from "../../../shared/errors.ts"
import type {
  PlcReadRequest,
  PlcSession,
  PlcSessionContext,
  PlcWriteRequest,
} from "../../contract.ts"
import {
  BACNET_PROPERTY_PRESENT_VALUE,
  bacnetParser,
  decodeBacnetResponse,
  encodeBacnetReadProperty,
  encodeBacnetWriteProperty,
  normalizeBacnetValue,
} from "./framing.ts"

export class BacnetSession implements PlcSession {
  private invokeId = 0

  constructor(private readonly context: PlcSessionContext) {}

  async connect(): Promise<void> {
    // BACnet/IP 可直接读写对象属性，不要求先做 Who-Is 发现。
  }

  close(): void {
    // 传输由连接层关闭。
  }

  async read(request: PlcReadRequest): Promise<Uint8Array> {
    const objectType = request.address.options?.["objectType"]
    const propertyId = request.address.options?.["propertyId"]
    if (typeof objectType !== "number" || typeof propertyId !== "number") {
      throw unsupportedAddress(request.address.raw, "BACnet 地址缺少对象类型或属性")
    }
    const invokeId = this.nextInvokeId()
    const response = await this.exchange(
      encodeBacnetReadProperty({
        objectType,
        instance: request.address.offset,
        propertyId,
        invokeId,
      }),
      invokeId,
    )
    if (response.kind !== "complex-ack" || response.value === undefined) {
      throw new PlcError({ code: "PROTOCOL_ERROR", message: "BACnet ReadProperty 没有返回属性值" })
    }
    return normalizeBacnetValue(response.value, request.bit ? 1 : request.bytes, request.bit)
  }

  async write(request: PlcWriteRequest): Promise<void> {
    const objectType = request.address.options?.["objectType"]
    const propertyId = request.address.options?.["propertyId"]
    const writable = request.address.options?.["writable"]
    if (typeof objectType !== "number" || typeof propertyId !== "number") {
      throw unsupportedAddress(request.address.raw, "BACnet 地址缺少对象类型或属性")
    }
    if (writable !== 1) {
      throw unsupportedAddress(request.address.raw, "BACnet 输入对象只读，不能写入")
    }
    if (propertyId !== BACNET_PROPERTY_PRESENT_VALUE) {
      throw unsupportedAddress(request.address.raw, "BACnet 写操作只支持 present-value")
    }
    const invokeId = this.nextInvokeId()
    const response = await this.exchange(
      encodeBacnetWriteProperty({
        objectType,
        instance: request.address.offset,
        propertyId,
        invokeId,
        bit: request.bit,
        payload: request.payload,
      }),
      invokeId,
    )
    if (response.kind !== "simple-ack") {
      throw new PlcError({ code: "PROTOCOL_ERROR", message: "BACnet WriteProperty 没有 SimpleACK" })
    }
  }

  private nextInvokeId(): number {
    const value = this.invokeId
    this.invokeId = (this.invokeId + 1) & 0xff
    return value
  }

  private async exchange(frame: Uint8Array, invokeId: number) {
    const raw = await this.context.transport.transact(frame, bacnetParser, this.context.timeoutMs)
    const response = decodeBacnetResponse(raw)
    if (response.invokeId !== invokeId) {
      throw new PlcError({
        code: "PROTOCOL_ERROR",
        message: `BACnet InvokeID 不一致：请求 ${invokeId}，响应 ${response.invokeId}`,
        detail: { expected: invokeId, actual: response.invokeId },
      })
    }
    if (response.kind === "error") {
      throw new PlcError({
        code: "DEVICE_ERROR",
        message: `BACnet 设备返回错误 class=${response.errorClass ?? 0} code=${response.errorCode ?? 0}`,
        detail: { errorClass: response.errorClass, errorCode: response.errorCode },
      })
    }
    if (response.kind === "reject") {
      throw new PlcError({
        code: "PROTOCOL_ERROR",
        message: `BACnet Reject reason=${response.errorCode ?? 0}`,
        detail: { reason: response.errorCode },
      })
    }
    return response
  }
}

