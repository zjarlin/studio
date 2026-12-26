/**
 * IEC 60870-5-104 的 APCI：启动字符 + 长度 + 四个控制字节。
 *
 * 一帧最多 255 字节，其中 APDU 长度字段是「控制域 + ASDU」的字节数（4 + ASDU），
 * 上限 253；ASDU 本身不超过 249。这三条上限在组帧时就拦住，而不是等对端丢帧 ——
 * 超长 ASDU 的症状是「总召唤一直等到 t1 超时」，现场只会以为子站不响应。
 *
 * 三个方向的判别只看控制字节的最低位（bit0）与 bit1：
 *
 * | 控制域 b0 | 形态 |
 * | --- | --- |
 * | `...0` | I 帧（带 ASDU，收发序号各 15 位） |
 * | `...01` | S 帧（只确认接收序号） |
 * | `...11` | U 帧（STARTDT / STOPDT / TESTFR） |
 *
 * 这里只做字节层，不关心 ASDU 内容；ASDU 的类型、传送原因、品质见 `asdu.ts`。
 */

/** 启动字符。 */
export const APCI_START = 0x68
/** APDU 长度字段上限（控制域 4 + ASDU 249）。 */
export const APDU_LENGTH_MAX = 253
/** I 帧里 ASDU 的字节上限。 */
export const ASDU_MAX = 249
/** 15 位序号回绕点。 */
export const SEQ_MODULO = 32768

/** U 帧的功能字节（控制域第一个字节，其余三个为零）。 */
export const U_FUNCTION = {
  STARTDT_ACT: 0x07,
  STARTDT_CON: 0x0b,
  STOPDT_ACT: 0x13,
  STOPDT_CON: 0x23,
  TESTFR_ACT: 0x43,
  TESTFR_CON: 0x83,
} as const

export type UFunction = (typeof U_FUNCTION)[keyof typeof U_FUNCTION]

export type Apdu =
  | {
      readonly kind: 'i'
      readonly sendSeq: number
      readonly recvSeq: number
      readonly asdu: Uint8Array
    }
  | { readonly kind: 's'; readonly recvSeq: number }
  | { readonly kind: 'u'; readonly control: number }

/** 帧长/序号越界时的错误码，便于上层区分「配置错了」与「对端不讲规矩」。 */
export class ApciError extends Error {
  readonly code: 'FRAME_TOO_LONG' | 'FRAME_TOO_SHORT' | 'BAD_START' | 'BAD_SEQUENCE'

  constructor(code: ApciError['code'], message: string) {
    super(message)
    this.name = 'ApciError'
    this.code = code
  }
}

function assertAsduLength(length: number): void {
  if (length > ASDU_MAX) {
    throw new ApciError('FRAME_TOO_LONG', `ASDU 超过 ${ASDU_MAX} 字节：${length}（104 单帧上限 255）`)
  }
}

function assertSequence(sequence: number, label: string): void {
  if (!Number.isInteger(sequence) || sequence < 0 || sequence >= SEQ_MODULO) {
    throw new ApciError('BAD_SEQUENCE', `${label}必须是 0..${SEQ_MODULO - 1}：${sequence}`)
  }
}

/** 组一个 I 帧（带 ASDU）。 */
export function encodeIFrame(asdu: Uint8Array, sendSeq: number, recvSeq: number): Uint8Array {
  assertAsduLength(asdu.length)
  assertSequence(sendSeq, '发送序号')
  assertSequence(recvSeq, '接收序号')
  const frame = new Uint8Array(6 + asdu.length)
  frame[0] = APCI_START
  frame[1] = 4 + asdu.length
  // 15 位序号按「低 7 位在 b2 的 bit1..7、高 8 位在 b3」摆；b2 的 bit0 恒为 0（I 帧标记）。
  frame[2] = (sendSeq << 1) & 0xfe
  frame[3] = (sendSeq >> 7) & 0xff
  frame[4] = (recvSeq << 1) & 0xfe
  frame[5] = (recvSeq >> 7) & 0xff
  frame.set(asdu, 6)
  return frame
}

/** 组一个 S 帧（只确认接收序号，不携带 ASDU）。 */
export function encodeSFrame(recvSeq: number): Uint8Array {
  assertSequence(recvSeq, '接收序号')
  return Uint8Array.of(APCI_START, 4, 0x01, 0x00, (recvSeq << 1) & 0xfe, (recvSeq >> 7) & 0xff)
}

/** 组一个 U 帧。 */
export function encodeUFrame(control: number): Uint8Array {
  return Uint8Array.of(APCI_START, 4, control & 0xff, 0x00, 0x00, 0x00)
}

/**
 * 解析一个完整 APDU（调用方已按长度字段切好）。
 *
 * 不在这里做 TCP 粘包处理：那需要持有一个接收缓冲，属于会话层。
 */
export function decodeApdu(frame: Uint8Array): Apdu {
  if (frame.length < 6) {
    throw new ApciError('FRAME_TOO_SHORT', `APDU 至少 6 字节：${frame.length}`)
  }
  if (frame[0] !== APCI_START) {
    throw new ApciError('BAD_START', `启动字符必须是 0x68：0x${(frame[0] ?? 0).toString(16)}`)
  }
  const length = frame[1] ?? 0
  if (length < 4 || length > APDU_LENGTH_MAX) {
    throw new ApciError('FRAME_TOO_LONG', `APDU 长度字段必须在 4..${APDU_LENGTH_MAX}：${length}`)
  }
  if (frame.length !== 2 + length) {
    throw new ApciError('FRAME_TOO_SHORT', `APDU 长度字段与实际字节数不符：声明 ${length}，实际 ${frame.length - 2}`)
  }
  const b0 = frame[2] ?? 0
  if ((b0 & 0x01) === 0) {
    const sendSeq = ((b0 >> 1) | ((frame[3] ?? 0) << 7)) & 0x7fff
    const recvSeq = (((frame[4] ?? 0) >> 1) | ((frame[5] ?? 0) << 7)) & 0x7fff
    return { kind: 'i', sendSeq, recvSeq, asdu: frame.subarray(6) }
  }
  if ((b0 & 0x03) === 0x01) {
    const recvSeq = (((frame[4] ?? 0) >> 1) | ((frame[5] ?? 0) << 7)) & 0x7fff
    return { kind: 's', recvSeq }
  }
  return { kind: 'u', control: b0 }
}

/**
 * 从 TCP 接收缓冲里切出下一个完整 APDU。
 *
 * 返回 `undefined` 表示「还不够一帧」，调用方保留缓冲等下一次 `data`。
 * 长度字段本身不合法时抛错（对端已经不同步了，继续读只会把后续字节解释错）。
 */
export function takeApdu(buffer: Uint8Array): { readonly frame: Uint8Array; readonly rest: Uint8Array } | undefined {
  if (buffer.length < 2) return undefined
  if (buffer[0] !== APCI_START) {
    throw new ApciError('BAD_START', `接收缓冲没有以 0x68 开头：0x${(buffer[0] ?? 0).toString(16)}`)
  }
  const length = buffer[1] ?? 0
  if (length < 4 || length > APDU_LENGTH_MAX) {
    throw new ApciError('FRAME_TOO_LONG', `APDU 长度字段必须在 4..${APDU_LENGTH_MAX}：${length}`)
  }
  const total = 2 + length
  if (buffer.length < total) return undefined
  return { frame: buffer.subarray(0, total), rest: buffer.subarray(total) }
}
