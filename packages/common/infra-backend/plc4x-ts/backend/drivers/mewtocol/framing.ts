import { PlcError } from "../../../shared/errors.ts"
import { asciiToBytes, bytesToAscii } from "../../frame.ts"

export const MEWTOCOL_MAX_WORDS = 27

export type MewtocolDecodedResponse =
  | {
      readonly ok: true
      readonly station: number
      readonly command: string
      readonly data: Uint8Array
    }
  | {
      readonly ok: false
      readonly station: number
      readonly errorCode: string
    }

/** BCC 覆盖从 `%` 到校验码之前的全部 ASCII 字符，输出两位大写十六进制。 */
export function mewtocolBcc(text: string): string {
  let value = 0
  for (const char of text) value ^= char.charCodeAt(0) & 0xff
  return value.toString(16).toUpperCase().padStart(2, "0")
}

export function encodeMewtocolRequest(station: number, command: string, params: string): Uint8Array {
  if (!Number.isInteger(station) || station < 1 || station > 99) {
    throw new PlcError({
      code: "INVALID_ADDRESS",
      message: `MEWTOCOL 站号必须是 1..99：${station}`,
    })
  }
  const payload = `%${String(station).padStart(2, "0")}#${command}${params}`
  return asciiToBytes(`${payload}${mewtocolBcc(payload)}\r`)
}

/** 从缓存中切出一条 CR 结束的 ASCII 帧；帧前噪声按字节跳过。 */
export function mewtocolParser(buffer: Uint8Array): Uint8Array | number | undefined {
  const start = buffer.indexOf(0x25)
  if (start < 0) return buffer.length > 0 ? buffer.length : undefined
  const end = buffer.indexOf(0x0d, start + 1)
  if (end < 0) return start > 0 ? start : undefined
  return buffer.slice(start, end + 1)
}

export function decodeMewtocolResponse(frame: Uint8Array): MewtocolDecodedResponse {
  const withoutCr = frame[frame.length - 1] === 0x0d ? frame.subarray(0, -1) : frame
  const text = bytesToAscii(withoutCr)
  if (text.length < 8 || !text.startsWith("%")) {
    throw new PlcError({ code: "PROTOCOL_ERROR", message: `MEWTOCOL 响应过短或缺少起始符：${text}` })
  }
  const given = text.slice(-2).toUpperCase()
  const core = text.slice(0, -2)
  if (given !== mewtocolBcc(core)) {
    throw new PlcError({
      code: "PROTOCOL_ERROR",
      message: `MEWTOCOL 响应 BCC 校验失败：期望 ${mewtocolBcc(core)}，收到 ${given}`,
      detail: { expected: mewtocolBcc(core), actual: given },
    })
  }
  const stationText = core.slice(1, 3)
  const station = Number(stationText)
  if (!/^\d{2}$/u.test(stationText) || !Number.isInteger(station)) {
    throw new PlcError({ code: "PROTOCOL_ERROR", message: `MEWTOCOL 响应站号非法：${stationText}` })
  }
  const marker = core[3]
  if (marker === "!") {
    const errorCode = core.slice(4, 6)
    if (!/^[0-9A-Fa-f]{2}$/u.test(errorCode)) {
      throw new PlcError({ code: "PROTOCOL_ERROR", message: `MEWTOCOL 错误响应缺少两位错误码：${core}` })
    }
    return { ok: false, station, errorCode: errorCode.toUpperCase() }
  }
  if (marker !== "$" || core.length < 6) {
    throw new PlcError({ code: "PROTOCOL_ERROR", message: `MEWTOCOL 响应标记非法：${text}` })
  }
  return {
    ok: true,
    station,
    command: core.slice(4, 6).toUpperCase(),
    data: asciiToBytes(core.slice(6)),
  }
}

/** 每个 16 位字按低字节在前写成四位十六进制，与 MEWTOCOL-COM 的线上格式一致。 */
export function encodeMewtocolWords(words: readonly number[]): string {
  let out = ""
  for (const raw of words) {
    const word = raw & 0xffff
    out += (word & 0xff).toString(16).toUpperCase().padStart(2, "0")
    out += ((word >>> 8) & 0xff).toString(16).toUpperCase().padStart(2, "0")
  }
  return out
}

export function decodeMewtocolWords(data: Uint8Array): Uint16Array {
  const text = bytesToAscii(data)
  if (text.length % 4 !== 0 || !/^[0-9A-Fa-f]*$/u.test(text)) {
    throw new PlcError({
      code: "PROTOCOL_ERROR",
      message: `MEWTOCOL 字数据格式非法：${text}`,
      detail: { length: text.length },
    })
  }
  const count = text.length / 4
  const out = new Uint16Array(count)
  for (let index = 0; index < count; index += 1) {
    const chunk = text.slice(index * 4, index * 4 + 4)
    const low = Number.parseInt(chunk.slice(0, 2), 16)
    const high = Number.parseInt(chunk.slice(2, 4), 16)
    out[index] = low | (high << 8)
  }
  return out
}

export function mewtocolWordsToBytes(words: Uint16Array): Uint8Array {
  const out = new Uint8Array(words.length * 2)
  for (let index = 0; index < words.length; index += 1) {
    const word = words[index]!
    out[index * 2] = word & 0xff
    out[index * 2 + 1] = (word >>> 8) & 0xff
  }
  return out
}

