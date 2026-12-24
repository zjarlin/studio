import { unsupportedAddress } from "../../../shared/address.ts"
import { PlcError } from "../../../shared/errors.ts"
import { mewtocolAreaSpecOf } from "../../../shared/mewtocol.ts"
import type {
  PlcReadRequest,
  PlcSession,
  PlcSessionContext,
  PlcWriteRequest,
} from "../../contract.ts"
import {
  decodeMewtocolResponse,
  decodeMewtocolWords,
  encodeMewtocolRequest,
  encodeMewtocolWords,
  MEWTOCOL_MAX_WORDS,
  mewtocolParser,
  mewtocolWordsToBytes,
} from "./framing.ts"

export interface MewtocolSessionOptions {
  readonly defaultStation: number
}

const ERROR_MESSAGES: Readonly<Record<string, string>> = {
  "21": "BCC 校验错",
  "22": "命令格式错",
  "40": "未定义命令",
  "41": "站号不存在",
  "43": "地址不存在或越界",
  "50": "PLC 处理失败",
}

export class MewtocolSession implements PlcSession {
  constructor(
    private readonly context: PlcSessionContext,
    private readonly options: MewtocolSessionOptions,
  ) {}

  async connect(): Promise<void> {
    // MEWTOCOL-COM 没有建链握手：TCP 建连完成即可发送第一帧。
  }

  close(): void {
    // 传输由连接层关闭。
  }

  async read(request: PlcReadRequest): Promise<Uint8Array> {
    const spec = mewtocolAreaSpecOf(request.address.area ?? "")
    if (spec === undefined) {
      throw unsupportedAddress(request.address.raw, "未知的 MEWTOCOL 区")
    }
    if (request.bit) {
      if (!spec.bit) {
        throw unsupportedAddress(request.address.raw, "字区不支持位读，请改用 X/Y/R/T/C/L 接点区")
      }
      return await this.readBits(request, spec.protocolArea)
    }
    if (spec.bit) {
      throw unsupportedAddress(request.address.raw, "接点区只能按 BOOL 读取")
    }
    if (request.bytes <= 0 || request.bytes % 2 !== 0) {
      throw new PlcError({
        code: "INVALID_VALUE",
        message: `MEWTOCOL 字读字节数必须为正偶数：${request.bytes}`,
        detail: { bytes: request.bytes },
      })
    }
    return await this.readWords(
      request.address,
      spec.protocolArea,
      request.bytes / 2,
    )
  }

  async write(request: PlcWriteRequest): Promise<void> {
    const spec = mewtocolAreaSpecOf(request.address.area ?? "")
    if (spec === undefined) {
      throw unsupportedAddress(request.address.raw, "未知的 MEWTOCOL 区")
    }
    if (!spec.writable) {
      throw unsupportedAddress(request.address.raw, `${spec.area} 是只读区，不能写入`)
    }
    if (request.bit) {
      if (!spec.bit) {
        throw unsupportedAddress(request.address.raw, "字区不支持按位写，请改用 Y/R/L 接点区")
      }
      for (let index = 0; index < request.bytes; index += 1) {
        const station = this.stationOf(request.address.station)
        const contact = request.address.offset + index
        if (contact > 9_999) {
          throw unsupportedAddress(request.address.raw, "MEWTOCOL 连续接点地址超过 9999")
        }
        const frame = encodeMewtocolRequest(
          station,
          "WCS",
          `${spec.protocolArea}${String(contact).padStart(4, "0")}${request.payload[index] === 1 ? "1" : "0"}`,
        )
        await this.exchange(frame, station, "WC")
      }
      return
    }
    if (spec.bit) {
      throw unsupportedAddress(request.address.raw, "接点区只能按 BOOL 写入")
    }
    if (request.bytes <= 0 || request.bytes % 2 !== 0 || request.payload.length !== request.bytes) {
      throw new PlcError({
        code: "INVALID_VALUE",
        message: "MEWTOCOL 字写的字节数必须为正偶数并与负载一致",
        detail: { bytes: request.bytes, payload: request.payload.length },
      })
    }
    let cursor = 0
    let offset = request.address.offset
    while (cursor < request.bytes) {
      const wordCount = Math.min(MEWTOCOL_MAX_WORDS, (request.bytes - cursor) / 2)
      if (offset + wordCount - 1 > 99_999) {
        throw unsupportedAddress(request.address.raw, "MEWTOCOL 连续字地址超过 99999")
      }
      const words: number[] = []
      for (let index = 0; index < wordCount; index += 1) {
        const at = cursor + index * 2
        words.push((request.payload[at] ?? 0) | ((request.payload[at + 1] ?? 0) << 8))
      }
      const station = this.stationOf(request.address.station)
      const frame = encodeMewtocolRequest(
        station,
        "WD",
        `${spec.protocolArea}${String(offset).padStart(5, "0")}${String(offset + wordCount - 1).padStart(5, "0")}${encodeMewtocolWords(words)}`,
      )
      await this.exchange(frame, station, "WD")
      cursor += wordCount * 2
      offset += wordCount
    }
  }

  private async readWords(
    address: PlcReadRequest["address"],
    protocolArea: string,
    count: number,
  ): Promise<Uint8Array> {
    const chunks: Uint8Array[] = []
    let cursor = 0
    let offset = address.offset
    while (cursor < count) {
      const wordCount = Math.min(MEWTOCOL_MAX_WORDS, count - cursor)
      if (offset + wordCount - 1 > 99_999) {
        throw unsupportedAddress(address.raw, "MEWTOCOL 连续字地址超过 99999")
      }
      const station = this.stationOf(address.station)
      const frame = encodeMewtocolRequest(
        station,
        "RD",
        `${protocolArea}${String(offset).padStart(5, "0")}${String(offset + wordCount - 1).padStart(5, "0")}`,
      )
      const data = await this.exchange(frame, station, "RD")
      const words = decodeMewtocolWords(data)
      if (words.length !== wordCount) {
        throw new PlcError({
          code: "PROTOCOL_ERROR",
          message: `MEWTOCOL 返回 ${words.length} 个字，期望 ${wordCount} 个`,
          detail: { actual: words.length, expected: wordCount },
        })
      }
      chunks.push(mewtocolWordsToBytes(words))
      cursor += wordCount
      offset += wordCount
    }
    if (chunks.length === 1) return chunks[0]!
    let total = 0
    for (const chunk of chunks) total += chunk.length
    const out = new Uint8Array(total)
    let at = 0
    for (const chunk of chunks) {
      out.set(chunk, at)
      at += chunk.length
    }
    return out
  }

  private async readBits(request: PlcReadRequest, protocolArea: string): Promise<Uint8Array> {
    const station = this.stationOf(request.address.station)
    if (request.bytes === 1) {
      const frame = encodeMewtocolRequest(
        station,
        "RCS",
        `${protocolArea}${String(request.address.offset).padStart(4, "0")}`,
      )
      const data = await this.exchange(frame, station, "RC")
      const bit = String.fromCharCode(...data)
      if (bit !== "0" && bit !== "1") {
        throw new PlcError({
          code: "PROTOCOL_ERROR",
          message: `MEWTOCOL 接点响应不是 0/1：${bit}`,
        })
      }
      return Uint8Array.of(bit === "1" ? 1 : 0)
    }

    const startContact = request.address.offset
    const endContact = startContact + request.bytes - 1
    if (endContact > 9_999) {
      throw unsupportedAddress(request.address.raw, "MEWTOCOL 连续接点地址超过 9999")
    }
    const startWord = Math.floor(startContact / 16)
    const endWord = Math.floor(endContact / 16)
    const wordCount = endWord - startWord + 1
    const packedWords: number[] = []
    let cursorWord = startWord
    while (cursorWord <= endWord) {
      const chunkWords = Math.min(MEWTOCOL_MAX_WORDS, endWord - cursorWord + 1)
      const frame = encodeMewtocolRequest(
        station,
        "RCC",
        `${protocolArea}${String(cursorWord).padStart(4, "0")}${String(cursorWord + chunkWords - 1).padStart(4, "0")}`,
      )
      const data = await this.exchange(frame, station, "RC")
      const words = decodeMewtocolWords(data)
      if (words.length !== chunkWords) {
        throw new PlcError({
          code: "PROTOCOL_ERROR",
          message: `MEWTOCOL 接点字返回 ${words.length} 个，期望 ${chunkWords} 个`,
        })
      }
      for (const word of words) packedWords.push(word)
      cursorWord += chunkWords
    }
    if (packedWords.length !== wordCount) {
      throw new PlcError({ code: "PROTOCOL_ERROR", message: "MEWTOCOL 接点字结果数量不符" })
    }
    const out = new Uint8Array(request.bytes)
    for (let index = 0; index < request.bytes; index += 1) {
      const contact = startContact + index
      const word = packedWords[Math.floor(contact / 16) - startWord]!
      out[index] = (word >>> (contact % 16)) & 1
    }
    return out
  }

  private stationOf(station: number | undefined): number {
    return station ?? this.options.defaultStation
  }

  private async exchange(
    frame: Uint8Array,
    station: number,
    expectedCommand: string,
  ): Promise<Uint8Array> {
    const raw = await this.context.transport.transact(
      frame,
      mewtocolParser,
      this.context.timeoutMs,
    )
    const response = decodeMewtocolResponse(raw)
    if (response.station !== station) {
      throw new PlcError({
        code: "PROTOCOL_ERROR",
        message: `MEWTOCOL 响应站号不一致：请求 ${station}，响应 ${response.station}`,
        detail: { expected: station, actual: response.station },
      })
    }
    if (!response.ok) {
      throw new PlcError({
        code: "DEVICE_ERROR",
        message: `MEWTOCOL 设备拒绝请求：${response.errorCode} ${ERROR_MESSAGES[response.errorCode] ?? "未知错误"}`,
        detail: { errorCode: response.errorCode },
      })
    }
    if (response.command !== expectedCommand) {
      throw new PlcError({
        code: "PROTOCOL_ERROR",
        message: `MEWTOCOL 响应命令不一致：请求 ${expectedCommand}，响应 ${response.command}`,
        detail: { expected: expectedCommand, actual: response.command },
      })
    }
    return response.data
  }
}

