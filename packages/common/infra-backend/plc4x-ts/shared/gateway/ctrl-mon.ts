import type { InboundFrameDecoder } from '../inbound/index.ts'
import {
  asciiUntilZero, decodeBinaryTime, decodeText, encodeBinaryTime, hexOf, readU16Le, writeU16Le,
} from './bytes.ts'
import { ctrlHostAttributes, mapCtrlEvent, mapCtrlType } from './maps.ts'
import type { GatewayDecodeResult, GatewaySignal } from './signal.ts'

/** 命令码 → 整帧长度。未列出的命令无法定长切帧。 */
export const CTRL_MON_FRAME_LENGTH: Readonly<Record<number, number>> = {
  1: 3,
  2: 6,
  3: 6,
  4: 6,
  5: 6,
  6: 5,
  7: 6,
  8: 6,
  9: 3,
  10: 6,
  11: 6,
  12: 4,
  13: 4,
  14: 4,
  15: 4,
  16: 4,
  17: 4,
  128: 67,
  129: 46,
  130: 3,
  131: 3,
  134: 3,
  135: 3,
  136: 3,
  137: 3,
  138: 9,
  139: 5,
}

class ByteQueue {
  private buffer = new Uint8Array(0)

  push(chunk: Uint8Array): void {
    const next = new Uint8Array(this.buffer.length + chunk.length)
    next.set(this.buffer, 0)
    next.set(chunk, this.buffer.length)
    this.buffer = next
  }

  get size(): number {
    return this.buffer.length
  }

  peek(length: number): number {
    return this.buffer[0] ?? 0
  }

  take(length: number): Uint8Array {
    const frame = this.buffer.slice(0, length)
    this.buffer = this.buffer.slice(length)
    return frame
  }

  drop(length: number): void {
    this.buffer = this.buffer.slice(length)
  }

  clear(): void {
    this.buffer = new Uint8Array(0)
  }
}

/** B 厂家按命令码定长分帧。未知命令丢 1 字节。 */
export class CtrlMonFrameDecoder implements InboundFrameDecoder {
  private readonly queue = new ByteQueue()

  push(chunk: Uint8Array): readonly Uint8Array[] {
    this.queue.push(chunk)
    const frames: Uint8Array[] = []
    while (this.queue.size > 0) {
      const length = CTRL_MON_FRAME_LENGTH[this.queue.peek(1)]
      if (length === undefined) {
        this.queue.drop(1)
        continue
      }
      if (this.queue.size < length) break
      frames.push(this.queue.take(length))
    }
    return frames
  }

  reset(): void {
    this.queue.clear()
  }
}

export function decodeCtrlMonFrame(frame: Uint8Array, now = new Date()): GatewayDecodeResult {
  const command = frame[0] ?? 0
  const deviceNo = readU16Le(frame, 1)
  const gatewayKey = String(deviceNo)
  const rawHex = hexOf(frame)
  if (command === 130) {
    return {
      signals: [signal(gatewayKey, deviceNo, 'HEARTBEAT', 'STATUS', false, rawHex)],
      replies: [encodeCtrlMonAck(131, deviceNo)],
    }
  }
  if (command === 129) {
    return {
      signals: [{
        ...signal(gatewayKey, deviceNo, 'DEVICE_INFO', 'STATUS', false, rawHex),
        detail: {
          iccid: asciiUntilZero(frame.subarray(3, 23)),
          imei: asciiUntilZero(frame.subarray(23, 38)),
          hardware: asciiUntilZero(frame.subarray(38, 42)),
          software: asciiUntilZero(frame.subarray(42, 46)),
        },
      }],
      replies: [encodeCtrlMonAck(1, deviceNo), encodeCtrlMonClock(deviceNo, now)],
    }
  }
  if (command === 128) return { signals: [decodeEvent(frame, gatewayKey, deviceNo, rawHex)], replies: [] }
  if (command === 139) {
    const code = readU16Le(frame, 3)
    const mapped = mapCtrlEvent(code)
    return {
      signals: [{
        ...signal(gatewayKey, deviceNo, mapped.event, mapped.phase, mapped.alarm, rawHex),
        hostAttributes: ctrlHostAttributes(code),
        detail: { eventCode: code },
      }],
      replies: [],
    }
  }
  if (command === 134 || command === 135) {
    const recover = command === 135
    return {
      signals: [{
        ...signal(gatewayKey, deviceNo, 'SYSTEM_FAULT', recover ? 'RECOVER' : 'OCCUR', !recover, rawHex),
        hostAttributes: { system_fault: recover ? 0 : 1, controller_online: recover ? 1 : 0 },
      }],
      replies: [],
    }
  }
  if (command === 1 || command === 137) {
    return {
      signals: [signal(gatewayKey, deviceNo, command === 1 ? 'ACK' : 'HOST_STATUS', 'STATUS', false, rawHex)],
      replies: [],
    }
  }
  return { signals: [], replies: [] }
}

function signal(
  gatewayKey: string,
  deviceNo: number,
  event: GatewaySignal['event'],
  phase: GatewaySignal['phase'],
  alarm: boolean,
  rawHex: string,
): GatewaySignal {
  return { protocolKey: 'CTRL_MON', gatewayKey, deviceNo, event, phase, alarm, rawHex }
}

function decodeEvent(frame: Uint8Array, gatewayKey: string, deviceNo: number, rawHex: string): GatewaySignal {
  const block = frame.subarray(3, 67)
  const eventCode = readU16Le(block, 4)
  const vendorType = readU16Le(block, 6)
  const hostNo = block[8] ?? 0
  const loopNo = block[9] ?? 0
  const addrNo = readU16Le(block, 10)
  const mapped = mapCtrlEvent(eventCode)
  const analog = analogOf(block)
  const eventTime = decodeBinaryTime(block, 18)
  const position = decodeText(block.subarray(24, 64))
  return {
    protocolKey: 'CTRL_MON',
    gatewayKey,
    deviceNo,
    hostNo,
    loopNo,
    addrNo,
    pointKey: `${hostNo}-${loopNo}-${addrNo}`,
    vendorTypeCode: vendorType,
    stdTypeCode: mapCtrlType(vendorType),
    event: mapped.event,
    phase: mapped.phase,
    eventTime,
    analogValue: analog,
    position: position || undefined,
    rawHex,
    alarm: mapped.alarm,
    hostAttributes: ctrlHostAttributes(eventCode),
    detail: { eventCode, eventKind: block[0] ?? 0, productType: block[1] ?? 0, channelType: block[2] ?? 0 },
  }
}

function analogOf(block: Uint8Array): number | undefined {
  const view = new DataView(block.buffer, block.byteOffset, block.byteLength)
  const floatValue = view.getFloat32(12, true)
  if (Number.isFinite(floatValue) && floatValue !== -1 && floatValue !== 0) return floatValue
  const intValue = view.getInt16(16, true)
  if (intValue === -1 || intValue === 0) return undefined
  return intValue / 100
}

export function encodeCtrlMonAck(command: number, deviceNo: number): Uint8Array {
  const frame = new Uint8Array(3)
  frame[0] = command & 0xff
  writeU16Le(frame, 1, deviceNo)
  return frame
}

export function encodeCtrlMonClock(deviceNo: number, date: Date): Uint8Array {
  const frame = new Uint8Array(9)
  frame[0] = 138
  writeU16Le(frame, 1, deviceNo)
  frame.set(encodeBinaryTime(date), 3)
  return frame
}

export interface CtrlMonControlInput {
  readonly command: number
  readonly deviceNo: number
  readonly hostNo?: number
  readonly loopNo?: number
  readonly addrNo?: number
  readonly mode?: number
  readonly diskNo?: number
  readonly lineNo?: number
}

/** 按截图组短帧：命令码 + 参数，不补齐到 15 字节。复位/消音尾部按样例保留 01 01。 */
export function encodeCtrlMonControl(input: CtrlMonControlInput): Uint8Array {
  const command = input.command
  const length = CTRL_MON_FRAME_LENGTH[command]
  if (length === undefined) throw new Error(`未知控制命令 ${command}`)
  const frame = new Uint8Array(length)
  frame[0] = command
  writeU16Le(frame, 1, input.deviceNo)
  if (command === 2 || command === 3) {
    frame[3] = input.hostNo ?? 1
    frame[4] = 0x01
    frame[5] = 0x01
  } else if (command === 4 || command === 5 || command === 7 || command === 8) {
    frame[3] = input.hostNo ?? 1
    frame[4] = input.loopNo ?? 0
    frame[5] = (input.addrNo ?? 0) & 0xff
  } else if (command === 6) {
    frame[3] = input.hostNo ?? 1
    frame[4] = input.mode ?? 2
  } else if (command === 10 || command === 11) {
    frame[3] = input.hostNo ?? 1
    frame[4] = input.diskNo ?? 1
    frame[5] = input.lineNo ?? 1
  } else if (command >= 12 && command <= 17) {
    frame[3] = input.hostNo ?? 1
  }
  return frame
}
