import { PlcError } from "../../../shared/errors.ts"
import { asciiToBytes, bytesToAscii } from "../../frame.ts"

export interface MtsicsResponseLine {
  readonly command: string
  readonly status: string
  readonly rest: string
  readonly line: string
}

export function encodeMtsicsCommand(command: string): Uint8Array {
  return asciiToBytes(`${command}\r\n`)
}

export function mtsicsParser(buffer: Uint8Array): Uint8Array | undefined {
  const end = buffer.indexOf(0x0a)
  if (end < 0) return undefined
  return buffer.slice(0, end + 1)
}

export function decodeMtsicsLine(frame: Uint8Array): MtsicsResponseLine {
  const line = bytesToAscii(frame).replace(/\r?\n$/u, "")
  if (line === "") return { command: "", status: "A", rest: "", line }
  const match = /^([^\s]+)(?:\s+([^\s]+))?(?:\s+(.*))?$/u.exec(line)
  if (match === null) throw new PlcError({ code: "PROTOCOL_ERROR", message: `MT-SICS 响应非法：${line}` })
  return {
    command: match[1] ?? "",
    status: match[2] ?? "",
    rest: match[3] ?? "",
    line,
  }
}

export interface WeightReading {
  readonly value: number | undefined
  readonly stable: boolean
  readonly status: string
  readonly unit: string
}

export function parseMtsicsWeight(response: MtsicsResponseLine): WeightReading {
  const status = response.status.toUpperCase()
  if (status === "I" || status === "A") {
    return { value: undefined, stable: false, status, unit: "" }
  }
  const stable = status === "S"
  const match = /^(-?\d+(?:\.\d+)?)\s*([A-Za-z]+)?$/u.exec(response.rest.trim())
  if (match === null) {
    if (status === "-" || status === "+") {
      return { value: undefined, stable: false, status, unit: "" }
    }
    throw new PlcError({
      code: "PROTOCOL_ERROR",
      message: `MT-SICS 重量响应无法解析：${response.line}`,
    })
  }
  return {
    value: Number(match[1]),
    stable,
    status,
    unit: match[2] ?? "",
  }
}

export function encodeMtsicsNumber(value: number, bytes: number): Uint8Array {
  const out = new Uint8Array(bytes)
  const view = new DataView(out.buffer)
  if (bytes === 4) view.setFloat32(0, value, true)
  else if (bytes === 8) view.setFloat64(0, value, true)
  else if (bytes === 2) view.setInt16(0, Math.round(value), true)
  else if (bytes === 1) view.setInt8(0, Math.round(value))
  else {
    throw new PlcError({
      code: "INVALID_VALUE",
      message: `MT-SICS 重量数值只支持 1/2/4/8 字节：${bytes}`,
    })
  }
  return out
}

export function decodeMtsicsNumber(payload: Uint8Array): number {
  const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength)
  if (payload.length === 8) return view.getFloat64(0, true)
  if (payload.length === 4) return view.getFloat32(0, true)
  if (payload.length === 2) return view.getInt16(0, true)
  if (payload.length === 1) return view.getInt8(0)
  throw new PlcError({
    code: "INVALID_VALUE",
    message: `MT-SICS 写负载只支持 1/2/4/8 字节：${payload.length}`,
  })
}

