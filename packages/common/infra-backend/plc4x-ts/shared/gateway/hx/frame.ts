/**
 * 慧消 HX100（上行）/ HX103（反控）私有协议：定长帧、帧头 7A7A/7B7B/9F9F、checksum8。
 */

import type { InboundFrameDecoder } from '../../inbound/index.ts'
import type { GatewayAdapter, GatewayControlInput } from '../common/adapter.ts'
import { ByteQueue } from '../common/byte-queue.ts'
import { asciiUntilZero, checksum8, decodeBinaryTime, decodeText, hexOf } from '../common/bytes.ts'
import type { GatewayDecodeResult, GatewaySignal } from '../common/signal.ts'
import { mapHxInfo, mapHxType } from './maps.ts'

const HEARTBEAT_LENGTH = 14
const ALARM_LENGTH = 59
const CONTROL_LENGTH = 15
const CLOCK_LENGTH = 10

/** HX100/HX103 定长帧分帧器。校验失败丢 1 字节重新同步。 */
export class HxFrameDecoder implements InboundFrameDecoder {
  private readonly queue = new ByteQueue()

  push(chunk: Uint8Array): readonly Uint8Array[] {
    this.queue.push(chunk)
    const frames: Uint8Array[] = []
    while (this.queue.size >= 2) {
      const length = hxFrameLength(this.queue.peek(4), this.queue.size)
      if (length === 'wait') break
      if (length === undefined) {
        this.queue.drop(1)
        continue
      }
      if (this.queue.size < length) break
      const frame = this.queue.peek(length)
      if (needsChecksum(frame) && (frame[frame.length - 1] ?? 0) !== checksum8(frame, frame.length - 1)) {
        this.queue.drop(1)
        continue
      }
      frames.push(this.queue.take(length))
    }
    return frames
  }

  reset(): void {
    this.queue.clear()
  }
}

function hxFrameLength(head: Uint8Array, available: number): number | 'wait' | undefined {
  const b0 = head[0] ?? 0
  const b1 = head[1] ?? 0
  const b2 = head[2] ?? 0
  const b3 = head[3] ?? 0
  if (b0 === 0x7a && b1 === 0x7a) {
    if (available < 3) return 'wait'
    return b2 === 0x7a ? undefined : HEARTBEAT_LENGTH
  }
  if (b0 === 0x7b && b1 === 0x7b) {
    if (available < 4) return 'wait'
    return b2 === 0x7b && b3 !== 0x7b ? ALARM_LENGTH : undefined
  }
  if (b0 === 0x9f && b1 === 0x9f) {
    if (available < 3) return 'wait'
    return b2 === 0x9f ? CONTROL_LENGTH : undefined
  }
  if (b0 === 0x0d && b1 === 0x0a) return 6
  return undefined
}

function needsChecksum(frame: Uint8Array): boolean {
  return (frame[0] ?? 0) === 0x7a || (frame[0] ?? 0) === 0x7b
}

export function decodeHxFrame(frame: Uint8Array, receivedAt = new Date()): GatewayDecodeResult {
  if ((frame[0] ?? 0) === 0x7a) return { signals: [decodeHeartbeat(frame, receivedAt)], replies: [] }
  if ((frame[0] ?? 0) === 0x7b) return { signals: [decodeAlarm(frame)], replies: [] }
  return { signals: [], replies: [] }
}

function gatewayKeyOf(frame: Uint8Array, offset: number): string {
  return hexOf(frame.subarray(offset, offset + 5)).toUpperCase()
}

function decodeHeartbeat(frame: Uint8Array, receivedAt: Date): GatewaySignal {
  return {
    protocolKey: 'HX',
    gatewayKey: gatewayKeyOf(frame, 2),
    event: 'HEARTBEAT',
    phase: 'STATUS',
    eventTime: decodeBinaryTime(frame, 7) ?? receivedAt.toISOString().slice(0, 19),
    rawHex: hexOf(frame),
    alarm: false,
  }
}

function decodeAlarm(frame: Uint8Array): GatewaySignal {
  const infoType = frame[10] ?? 0
  const status = frame[11] ?? 0
  const mapped = mapHxInfo(infoType, status)
  const pointCode = asciiUntilZero(frame.subarray(12, 32))
  const vendorType = infoType < 0x20 ? status : undefined
  return {
    protocolKey: 'HX',
    gatewayKey: gatewayKeyOf(frame, 3),
    pointKey: pointCode || undefined,
    vendorTypeCode: vendorType,
    stdTypeCode: vendorType === undefined ? undefined : mapHxType(vendorType),
    event: mapped.mapping.event,
    phase: mapped.mapping.phase,
    eventTime: decodeBinaryTime(frame, 52),
    position: decodeText(frame.subarray(32, 52)) || undefined,
    rawHex: hexOf(frame),
    alarm: mapped.mapping.alarm,
    hostAttributes: mapped.attributes,
    detail: { infoType, status, commType: frame[8] ?? 0, systemType: frame[9] ?? 0 },
  }
}

/** 9 位二次码去掉分隔符，左侧补 0 到 10 位，两两组成 BCD。 */
export function encodeSecondaryCode(display: string): Uint8Array {
  const digits = display.replace(/\D/g, '')
  const padded = digits.padStart(10, '0').slice(-10)
  const out = new Uint8Array(5)
  for (let index = 0; index < 5; index += 1) {
    out[index] = Number.parseInt(padded.slice(index * 2, index * 2 + 2), 16)
  }
  return out
}

/** HX103 控制盘类型：帧最后一字节。01 回路板、02 总线盘、03 多线盘。 */
export type HxPanelKind = 'loop' | 'bus_panel' | 'multi_panel'

export const HX_PANEL_KIND_BYTE: Readonly<Record<HxPanelKind, number>> = {
  loop: 0x01,
  bus_panel: 0x02,
  multi_panel: 0x03,
}

export interface HxControlInput {
  /** HX103 命令码：01 消音、02 复位、03 自动允许、04 自动禁止、05 启动、06 停止。 */
  readonly command: number
  readonly secondaryCode?: string
  readonly vendorType?: number
  readonly hostNo?: number
  readonly loopNo?: number
  readonly addrNo?: number
  /** 兼容旧调用：未传 panelKind 时作为回路板的盘类型字节。 */
  readonly diskNo?: number
  readonly panelKind?: HxPanelKind
  /** 总线盘/多线盘盘号，从 1 开始。 */
  readonly panelNo?: number
  /** 总线盘按键号 / 多线盘线号。 */
  readonly keyNo?: number
}

export function encodeHxControl(input: HxControlInput): Uint8Array {
  const frame = new Uint8Array(CONTROL_LENGTH)
  frame[0] = 0x9f
  frame[1] = 0x9f
  frame[2] = 0x9f
  frame[3] = input.command & 0xff
  const secondary = encodeSecondaryCode(input.secondaryCode ?? '')
  frame.set(input.command >= 5 ? secondary : new Uint8Array(5), 4)
  if (input.command >= 5) {
    frame[9] = input.vendorType ?? 0
    frame[10] = input.hostNo ?? 0
    const kind = input.panelKind ?? 'loop'
    if (kind === 'bus_panel') {
      // 总线盘样例：主机 盘号 按键号 02
      frame[11] = (input.panelNo ?? 1) & 0xff
      frame[12] = (input.keyNo ?? 0) & 0xff
      frame[13] = HX_PANEL_KIND_BYTE.bus_panel
    } else if (kind === 'multi_panel') {
      // 多线盘样例（1 号机 1 号盘 6 号键）：主机 06 01 03，键号在前、盘号在后。
      frame[11] = (input.keyNo ?? 0) & 0xff
      frame[12] = (input.panelNo ?? 1) & 0xff
      frame[13] = HX_PANEL_KIND_BYTE.multi_panel
    } else {
      frame[11] = input.loopNo ?? 0
      frame[12] = input.addrNo ?? 0
      frame[13] = input.panelKind ? HX_PANEL_KIND_BYTE.loop : (input.diskNo ?? 0x01)
    }
  }
  frame[14] = 0x7f
  return frame
}

/** 8E8E8E + 时间 6B + 7F。 */
export function encodeHxClock(date: Date): Uint8Array {
  const frame = new Uint8Array(CLOCK_LENGTH)
  frame[0] = 0x8e
  frame[1] = 0x8e
  frame[2] = 0x8e
  frame.set([
    date.getFullYear() % 100,
    date.getMonth() + 1,
    date.getDate(),
    date.getHours(),
    date.getMinutes(),
    date.getSeconds(),
  ], 3)
  frame[9] = 0x7f
  return frame
}

const HX_COMMAND_BY_ACTION: Readonly<Record<GatewayControlInput['action'], number>> = {
  silence: 1,
  reset: 2,
  auto_allow: 3,
  auto_forbid: 4,
  start: 5,
  stop: 6,
  shield: 0,
  unshield: 0,
  set_mode: 0,
}

/** 慧消策略：平台监听，网关做客户端。 */
export const hxGatewayAdapter: GatewayAdapter = {
  protocolKey: 'HX',
  createFrameDecoder: () => new HxFrameDecoder(),
  decode: decodeHxFrame,
  encodeControl(input) {
    const command = HX_COMMAND_BY_ACTION[input.action]
    if (command === 0) throw new Error(`慧消协议不支持动作 ${input.action}`)
    return encodeHxControl({
      command,
      secondaryCode: input.secondaryCode,
      vendorType: input.vendorType,
      hostNo: input.hostNo,
      loopNo: input.loopNo,
      addrNo: input.addrNo,
      panelKind: input.panelKind,
      panelNo: input.panelNo,
      keyNo: input.keyNo,
    })
  },
  encodeClock: encodeHxClock,
}
