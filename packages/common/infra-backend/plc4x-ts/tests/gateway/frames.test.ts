import { describe, expect, test } from 'bun:test'
import { connect } from 'node:net'

import { InboundTcpServer } from '../../backend/inbound/index.ts'
import {
  bytesOfHex, checksum8, CtrlMonFrameDecoder, decodeCtrlMonFrame, decodeHxFrame, encodeCtrlMonControl,
  encodeHxControl, hexOf, HxFrameDecoder, mapHxInfo,
} from '../../shared/gateway/index.ts'

function hex(bytes: Uint8Array): string {
  return hexOf(bytes)
}

describe('HX100/HX103 帧', () => {
  test('心跳样例校验通过并取出网关号', () => {
    const frame = bytesOfHex('7A7A03D950A1FB18040B080D261E')
    const decoded = decodeHxFrame(frame)
    expect(decoded.signals[0]?.event).toBe('HEARTBEAT')
    expect(decoded.signals[0]?.gatewayKey).toBe('03D950A1FB')
    expect(decoded.signals[0]?.eventTime).toBe('2024-04-11T08:13:38')
  })

  test('报警帧校验失败时丢 1 字节后还能同步下一条心跳', () => {
    const bad = bytesOfHex('7B7B7B01020304050101010B' + '00'.repeat(46) + '00')
    const heartbeat = bytesOfHex('7A7A03D950A1FB18040B080D261E')
    const decoder = new HxFrameDecoder()
    const frames = decoder.push(new Uint8Array([...bad, ...heartbeat]))
    expect(frames.some((frame) => frame[0] === 0x7a && frame.length === 14)).toBe(true)
  })

  test('粘包拆出心跳和报警', () => {
    const heartbeat = bytesOfHex('7A7A03D950A1FB18040B080D261E')
    const alarm = alarmFrame()
    const split = new HxFrameDecoder().push(heartbeat.subarray(0, 5))
    expect(split).toHaveLength(0)
    const rest = new HxFrameDecoder()
    const frames = rest.push(new Uint8Array([...heartbeat, ...alarm]))
    expect(frames).toHaveLength(2)
    expect(decodeHxFrame(frames[1]!).signals[0]?.event).toBe('FIRE')
    expect(decodeHxFrame(frames[1]!).signals[0]?.pointKey).toBe('001001-003')
  })

  test('反控样例：1 号机 1 回路 4 号声光，盘号 01', () => {
    const frame = encodeHxControl({
      command: 5,
      secondaryCode: '001001-004',
      vendorType: 0x4c,
      hostNo: 1,
      loopNo: 1,
      addrNo: 4,
      diskNo: 1,
    })
    expect(hex(frame)).toBe('9f9f9f0500010010044c010104017f')
  })

  test('总线盘启动/停止：主机 盘号 按键号 02', () => {
    const start = encodeHxControl({
      command: 5,
      secondaryCode: '001001-050',
      vendorType: 0x13,
      hostNo: 1,
      panelKind: 'bus_panel',
      panelNo: 1,
      keyNo: 1,
    })
    expect(hex(start)).toBe('9f9f9f05000100105013010101027f')
    const stop = encodeHxControl({
      command: 6,
      secondaryCode: '001001-050',
      vendorType: 0x13,
      hostNo: 1,
      panelKind: 'bus_panel',
      panelNo: 1,
      keyNo: 1,
    })
    expect(hex(stop)).toBe('9f9f9f06000100105013010101027f')
  })

  test('多线盘启动/停止：主机 键号 盘号 03', () => {
    const start = encodeHxControl({
      command: 5,
      secondaryCode: '200001-006',
      vendorType: 0x12,
      hostNo: 1,
      panelKind: 'multi_panel',
      panelNo: 1,
      keyNo: 6,
    })
    expect(hex(start)).toBe('9f9f9f05020000100612010601037f')
    const stop = encodeHxControl({
      command: 6,
      secondaryCode: '200001-006',
      vendorType: 0x12,
      hostNo: 1,
      panelKind: 'multi_panel',
      panelNo: 1,
      keyNo: 6,
    })
    expect(hex(stop)).toBe('9f9f9f06020000100612010601037f')
  })

  test('规约 59 字节报警样例：字段、GBK 位置和校验和均一致', () => {
    const frame = docsAlarmFrame()
    expect(hex(frame)).toBe(
      '7b7b7b01020304050101010b3030313030312d303033' + '00'.repeat(10)
      + '31333130b7bfbce4' + '20'.repeat(12) + '1502160d111b31',
    )
    const signal = decodeHxFrame(frame).signals[0]
    expect(signal?.gatewayKey).toBe('0102030405')
    expect(signal?.pointKey).toBe('001001-003')
    expect(signal?.event).toBe('FIRE')
    expect(signal?.phase).toBe('OCCUR')
    expect(signal?.alarm).toBe(true)
    expect(signal?.vendorTypeCode).toBe(0x0b)
    expect(signal?.stdTypeCode).toBe(61)
    expect(signal?.position).toBe('1310房间')
    expect(signal?.eventTime).toBe('2021-02-22T13:17:27')
    expect(signal?.detail).toMatchObject({ infoType: 1, commType: 1, systemType: 1 })
  })

  test('位置信息兼容 UTF-8 汉字', () => {
    const frame = docsAlarmFrame()
    frame.fill(0x20, 32, 52)
    frame.set(new TextEncoder().encode('1310房间A'), 32)
    frame[58] = checksum8(frame, 58)
    expect(decodeHxFrame(frame).signals[0]?.position).toBe('1310房间A')
  })

  test('信息类型 02H-17H 与 21H 按表 2 映射', () => {
    expect(mapHxInfo(0x09, 0).mapping).toEqual({ event: 'START', phase: 'OCCUR', alarm: false })
    expect(mapHxInfo(0x0f, 0).mapping).toEqual({ event: 'STOP', phase: 'OCCUR', alarm: false })
    expect(mapHxInfo(0x13, 0).mapping).toEqual({ event: 'TEST', phase: 'RECOVER', alarm: false })
    expect(mapHxInfo(0x15, 0).mapping).toEqual({ event: 'FEEDBACK', phase: 'RECOVER', alarm: false })
    expect(mapHxInfo(0x16, 0).mapping).toEqual({ event: 'SELF_CHECK', phase: 'OCCUR', alarm: false })
    expect(mapHxInfo(0x17, 0).mapping).toEqual({ event: 'SUPERVISE', phase: 'RECOVER', alarm: false })
    expect(mapHxInfo(0x21, 0x01).mapping).toEqual({ event: 'EVENT', phase: 'STATUS', alarm: false })
  })

  test('主机状态字按表 3 补齐直控、值班、全部自动等状态', () => {
    expect(mapHxInfo(0x20, 0x0e).attributes).toEqual({ direct_allow: 1 })
    expect(mapHxInfo(0x20, 0x02).mapping.event).toBe('SYSTEM_FAULT')
    expect(mapHxInfo(0x20, 0x04).mapping.event).toBe('SYSTEM_FAULT')
    expect(mapHxInfo(0x20, 0x0d).attributes).toEqual({ direct_allow: 0 })
    expect(mapHxInfo(0x20, 0x1b).attributes).toEqual({ on_duty: 1 })
    expect(mapHxInfo(0x20, 0x1c).attributes).toEqual({ on_duty: 0 })
    expect(mapHxInfo(0x20, 0x19).attributes).toEqual({ all_auto: 1 })
    expect(mapHxInfo(0x20, 0x20).attributes).toEqual({ all_auto: 0 })
    expect(mapHxInfo(0x20, 0x22).attributes).toEqual({ monitor_status: 1 })
    expect(mapHxInfo(0x20, 0x2b).attributes).toEqual({ conn_fault: 0 })
  })

  test('全局消音不带点位参数', () => {
    expect(hex(encodeHxControl({ command: 1 }))).toBe('9f9f9f01000000000000000000007f')
  })
})

describe('控制器监控短帧', () => {
  test('事件上传 0 回路 88 号火警', () => {
    const frame = new Uint8Array(67)
    frame.set(bytesOfHex('80 E9 03 00 00 00 00 03 00 00 00 01 00 58 00'))
    const decoded = decodeCtrlMonFrame(frame)
    const signal = decoded.signals[0]
    expect(signal?.gatewayKey).toBe('1001')
    expect(signal?.event).toBe('FIRE')
    expect(signal?.hostNo).toBe(1)
    expect(signal?.loopNo).toBe(0)
    expect(signal?.addrNo).toBe(88)
    expect(signal?.pointKey).toBe('1-0-88')
    expect(signal?.alarm).toBe(true)
  })

  test('下行短帧与截图一致', () => {
    expect(hex(encodeCtrlMonControl({ command: 2, deviceNo: 1001, hostNo: 1 }))).toBe('02e903010101')
    expect(hex(encodeCtrlMonControl({ command: 3, deviceNo: 1001, hostNo: 1 }))).toBe('03e903010101')
    expect(hex(encodeCtrlMonControl({ command: 4, deviceNo: 1001, hostNo: 1, loopNo: 1, addrNo: 222 }))).toBe('04e9030101de')
    expect(hex(encodeCtrlMonControl({ command: 5, deviceNo: 1001, hostNo: 1, loopNo: 1, addrNo: 222 }))).toBe('05e9030101de')
    expect(hex(encodeCtrlMonControl({ command: 6, deviceNo: 1, hostNo: 1, mode: 2 }))).toBe('0601000102')
    expect(hex(encodeCtrlMonControl({ command: 7, deviceNo: 1001, hostNo: 1, loopNo: 1, addrNo: 222 }))).toBe('07e9030101de')
    expect(hex(encodeCtrlMonControl({ command: 8, deviceNo: 1001, hostNo: 1, loopNo: 1, addrNo: 222 }))).toBe('08e9030101de')
    expect(hex(encodeCtrlMonControl({ command: 10, deviceNo: 1001, hostNo: 1, diskNo: 2, lineNo: 6 }))).toBe('0ae903010206')
    expect(hex(encodeCtrlMonControl({ command: 11, deviceNo: 1001, hostNo: 1, diskNo: 2, lineNo: 6 }))).toBe('0be903010206')
  })

  test('心跳回 131，半帧等待后再拼出事件', () => {
    const heartbeat = bytesOfHex('82 E9 03')
    const event = new Uint8Array(67)
    event.set(bytesOfHex('80 E9 03 00 00 00 00 03 00 00 00 01 00 58 00'))
    const decoder = new CtrlMonFrameDecoder()
    const first = decoder.push(new Uint8Array([...heartbeat, ...event.subarray(0, 10)]))
    expect(first).toHaveLength(1)
    expect(decodeCtrlMonFrame(first[0]!).replies[0] && hex(decodeCtrlMonFrame(first[0]!).replies[0]!)).toBe('83e903')
    const second = decoder.push(event.subarray(10))
    expect(second).toHaveLength(1)
    expect(second[0]?.length).toBe(67)
  })

  test('九盛故障事件码 80~88 / 恢复码 100~108 映射到统一属性', () => {
    const decodeCode = (code: number) => {
      const frame = new Uint8Array([139, 0xe9, 0x03, code & 0xff, (code >> 8) & 0xff])
      return decodeCtrlMonFrame(frame).signals[0]
    }
    expect(decodeCode(80).event).toBe('FAULT')
    expect(decodeCode(80).hostAttributes).toEqual({ general_fault: 1 })
    expect(decodeCode(100).hostAttributes).toEqual({ general_fault: 0 })
    expect(decodeCode(86).event).toBe('FAULT')
    expect(decodeCode(81).event).toBe('SYSTEM_FAULT')
    expect(decodeCode(81).hostAttributes).toEqual({ comm_fault: 1 })
    expect(decodeCode(101).event).toBe('SYSTEM_FAULT')
    expect(decodeCode(101).hostAttributes).toEqual({ comm_fault: 0 })
    expect(decodeCode(84).hostAttributes).toEqual({ charge_fault: 1 })
    expect(decodeCode(104).hostAttributes).toEqual({ charge_fault: 0 })
    expect(decodeCode(85).hostAttributes).toEqual({ loop_fault: 1 })
    expect(decodeCode(105).hostAttributes).toEqual({ loop_fault: 0 })
    expect(decodeCode(86).hostAttributes).toEqual({ component_fault: 1 })
    expect(decodeCode(106).hostAttributes).toEqual({ component_fault: 0 })
    expect(decodeCode(87).hostAttributes).toEqual({ line_fault: 1 })
    expect(decodeCode(107).hostAttributes).toEqual({ line_fault: 0 })
    expect(decodeCode(88).hostAttributes).toEqual({ ground_fault: 1 })
    expect(decodeCode(108).hostAttributes).toEqual({ ground_fault: 0 })
    expect(decodeCode(82).hostAttributes).toEqual({ main_power: 0 })
    expect(decodeCode(102).hostAttributes).toEqual({ main_power: 1 })
    expect(decodeCode(83).hostAttributes).toEqual({ backup_power: 0 })
    expect(decodeCode(103).hostAttributes).toEqual({ backup_power: 1 })
    expect(decodeCode(127).hostAttributes).toEqual({ manual_allow: 1, auto_allow: 0 })
    expect(decodeCode(128).hostAttributes).toEqual({ auto_allow: 1, manual_allow: 0 })
  })

  test('入站监听能回写心跳应答', async () => {
    const frames: Uint8Array[] = []
    const server = new InboundTcpServer({
      host: '127.0.0.1',
      port: 0,
      createDecoder: () => new CtrlMonFrameDecoder(),
      onFrame(connection, frame) {
        frames.push(frame)
        const reply = decodeCtrlMonFrame(frame).replies[0]
        if (reply) void connection.write(reply)
      },
    })
    await server.listen()
    const received = await new Promise<Buffer>((resolve, reject) => {
      const socket = connect(server.port, '127.0.0.1', () => {
        socket.write(bytesOfHex('82 E9 03'))
      })
      socket.once('data', (chunk) => {
        socket.end()
        resolve(chunk)
      })
      socket.once('error', reject)
    })
    await server.close()
    expect(hex(new Uint8Array(received))).toBe('83e903')
    expect(frames).toHaveLength(1)
  })
})

function docsAlarmFrame(): Uint8Array {
  const frame = new Uint8Array(59)
  frame.set(bytesOfHex('7b7b7b0102030405'), 0)
  frame[8] = 1
  frame[9] = 1
  frame[10] = 1
  frame[11] = 0x0b
  frame.set(new TextEncoder().encode('001001-003'), 12)
  frame.set(bytesOfHex('31333130b7bfbce4' + '20'.repeat(12)), 32)
  frame.set(bytesOfHex('1502160d111b'), 52)
  frame[58] = checksum8(frame, 58)
  return frame
}

function alarmFrame(): Uint8Array {
  const frame = new Uint8Array(59)
  frame[0] = 0x7b
  frame[1] = 0x7b
  frame[2] = 0x7b
  frame.set(bytesOfHex('0102030405'), 3)
  frame[8] = 1
  frame[9] = 1
  frame[10] = 1
  frame[11] = 0x0b
  frame.set(new TextEncoder().encode('001001-003'), 12)
  frame[52] = 0x15
  frame[53] = 0x02
  frame[54] = 0x16
  frame[55] = 0x0d
  frame[56] = 0x11
  frame[57] = 0x1b
  let sum = 0
  for (let index = 0; index < 58; index += 1) sum = (sum + (frame[index] ?? 0)) & 0xff
  frame[58] = sum
  return frame
}
