import { describe, expect, test } from 'bun:test'

import { ApciError, decodeApdu, encodeIFrame, encodeSFrame, encodeUFrame, takeApdu, U_FUNCTION } from '../../shared/iec104/apci.ts'
import { AsduError, CAUSE, buildInterrogationAsdu, decodeCp56Time2a, parseAsdu, TYPE_ID } from '../../shared/iec104/asdu.ts'
import { parseIoa } from '../../shared/iec104/address.ts'
import { IEC104_CONNECTION_PARAMETERS, parseIec104Connection } from '../../shared/iec104/settings.ts'

function hex(bytes: Uint8Array): string {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

describe('APCI：帧界与序号', () => {
  test('I 帧黄金字节：序号 0/0 时控制域全零', () => {
    const asdu = buildInterrogationAsdu(1)
    // 长度字段 = 控制域 4 + ASDU 10 = 0x0e
    expect(hex(encodeIFrame(asdu, 0, 0))).toBe('680e0000000064010600010000000014')
  })

  test('I 帧序号按 15 位左移一位编码，解码往返一致', () => {
    const asdu = buildInterrogationAsdu(1)
    const frame = encodeIFrame(asdu, 0x1234, 0x00ff)
    const apdu = decodeApdu(frame)
    expect(apdu.kind).toBe('i')
    if (apdu.kind !== 'i') return
    expect(apdu.sendSeq).toBe(0x1234)
    expect(apdu.recvSeq).toBe(0x00ff)
    expect(apdu.asdu).toEqual(asdu)
  })

  test('S 帧与 U 帧形态固定', () => {
    expect(hex(encodeSFrame(5))).toBe('680401000a00')
    expect(hex(encodeUFrame(U_FUNCTION.STARTDT_ACT))).toBe('680407000000')
    const apdu = decodeApdu(encodeUFrame(U_FUNCTION.TESTFR_ACT))
    expect(apdu).toEqual({ kind: 'u', control: U_FUNCTION.TESTFR_ACT })
  })

  test('粘包：一次缓冲里两帧，按长度字段逐帧切出', () => {
    const first = encodeIFrame(buildInterrogationAsdu(1), 0, 0)
    const second = encodeUFrame(U_FUNCTION.TESTFR_CON)
    const taken = takeApdu(new Uint8Array([...first, ...second]))
    expect(taken).toBeDefined()
    if (taken === undefined) return
    expect(taken.frame).toEqual(first)
    expect(taken.rest).toEqual(second)
  })

  test('长度字段越界与启动字符错误都明确报错', () => {
    expect(() => takeApdu(Uint8Array.of(0x69, 4, 0, 0, 0, 0))).toThrow(ApciError)
    expect(() => takeApdu(Uint8Array.of(0x68, 3, 0, 0, 0, 0))).toThrow(ApciError)
    expect(() => encodeIFrame(new Uint8Array(250), 0, 0)).toThrow(ApciError)
  })
})

describe('ASDU：总召唤与监视方向', () => {
  test('总召唤帧黄金字节（CA=1，QOI=20）', () => {
    expect(hex(buildInterrogationAsdu(1))).toBe('64010600010000000014')
  })

  test('M_ME_NC_1：短浮点 + 品质 + CP56Time2a', () => {
    const time = new Uint8Array(7)
    const asdu = new Uint8Array(6 + 3 + 5 + 7)
    asdu[0] = TYPE_ID.M_ME_NC_1
    asdu[1] = 0x01
    asdu[2] = CAUSE.INTERROGATED_BY_STATION
    asdu[4] = 0x01
    asdu.set([0xb9, 0x0b, 0x00], 6) // IOA 3001
    new DataView(asdu.buffer).setFloat32(9, 12.5, false)
    asdu[13] = 0x00 // QDS 好值
    asdu.set(time, 14)

    const parsed = parseAsdu(asdu)
    expect(parsed.typeId).toBe(TYPE_ID.M_ME_NC_1)
    expect(parsed.cause).toBe(CAUSE.INTERROGATED_BY_STATION)
    expect(parsed.commonAddress).toBe(1)
    expect(parsed.objects).toHaveLength(1)
    expect(parsed.objects[0]?.ioa).toBe(3001)
    expect(parsed.objects[0]?.value).toBe(12.5)
    expect(parsed.objects[0]?.quality.invalid).toBe(false)
  })

  test('品质位：IV / NT / SB / BL 各自独立', () => {
    const asdu = new Uint8Array(6 + 3 + 1)
    asdu[0] = TYPE_ID.M_SP_NA_1
    asdu[1] = 0x01
    asdu[2] = CAUSE.SPONTANEOUS
    asdu[4] = 0x01
    asdu.set([0xa1, 0x0f, 0x00], 6) // IOA 4001
    asdu[9] = 0x01 | 0x80 | 0x40 | 0x20 | 0x10
    const object = parseAsdu(asdu).objects[0]
    expect(object?.value).toBe(true)
    expect(object?.quality).toEqual({ invalid: true, notTopical: true, substituted: true, blocked: true })
  })

  test('顺序信息对象：SQ=1 时只写第一个 IOA，后续按 +1 递增', () => {
    const asdu = new Uint8Array(6 + 3 + 3)
    asdu[0] = TYPE_ID.M_SP_NA_1
    asdu[1] = 0x80 | 0x03
    asdu[2] = CAUSE.SPONTANEOUS
    asdu[4] = 0x01
    asdu.set([0x64, 0x00, 0x00], 6) // IOA 100
    asdu[9] = 0x01
    asdu[10] = 0x00
    asdu[11] = 0x01
    const objects = parseAsdu(asdu).objects
    expect(objects.map((object) => [object.ioa, object.value])).toEqual([
      [100, true],
      [101, false],
      [102, true],
    ])
  })

  test('双点不折算成布尔：0/1/2 原样给出', () => {
    const asdu = new Uint8Array(6 + 3 + 1)
    asdu[0] = TYPE_ID.M_DP_NA_1
    asdu[1] = 0x01
    asdu[2] = CAUSE.SPONTANEOUS
    asdu[4] = 0x01
    asdu.set([0x01, 0x00, 0x00], 6)
    asdu[9] = 0x02
    expect(parseAsdu(asdu).objects[0]?.value).toBe(2)
  })

  test('被截断的 ASDU 明确报错，而不是给出半个值', () => {
    expect(() => parseAsdu(Uint8Array.of(TYPE_ID.M_ME_NC_1, 0x01, 0x03, 0x00, 0x01, 0x00, 0x01))).toThrow(AsduError)
  })
})

describe('CP56Time2a', () => {
  test('毫秒/秒/分/时/日/月/年逐字段解码', () => {
    // 2026-12-12 08:30:15.250 —— 前两个字节是「本分钟内的毫秒」（0..59999）
    const bytes = Uint8Array.of(0x92, 0x3b, 30, 8, 12, 12, 26)
    const time = decodeCp56Time2a(bytes, 0)
    expect(time).toBe(new Date(2026, 11, 12, 8, 30, 15, 250).getTime())
  })

  test('月份非法时不猜时间', () => {
    expect(decodeCp56Time2a(Uint8Array.of(0, 0, 0, 0, 1, 0, 26), 0)).toBeUndefined()
  })
})

describe('地址与连接串', () => {
  test('IOA 必须是 1..16777215 的十进制', () => {
    expect(parseIoa('3001')).toBe(3001)
    expect(() => parseIoa('0')).toThrow()
    expect(() => parseIoa('16777216')).toThrow()
    expect(() => parseIoa('M_ME_NC_1:3001')).toThrow()
    expect(() => parseIoa('')).toThrow()
  })

  test('兼容「类型标识/IOA」写法，类型只校验范围不参与解析', () => {
    expect(parseIoa('1/4001')).toBe(4001)
    // 类型标识写错也不影响取址：真正解出来的类型看 ASDU。
    expect(parseIoa('13/16385')).toBe(16385)
    expect(() => parseIoa('0/4001')).toThrow('类型标识')
    expect(() => parseIoa('128/4001')).toThrow('类型标识')
    expect(() => parseIoa('1/2/3')).toThrow('斜杠')
  })

  test('连接串：默认端口 2404、公共地址 1、k/w/t1..t3 默认值', () => {
    const settings = parseIec104Connection('iec-60870-5-104:tcp://10.0.0.9')
    expect(settings).toMatchObject({
      host: '10.0.0.9',
      port: 2404,
      commonAddress: 1,
      k: 12,
      w: 8,
      t1Ms: 15_000,
      t2Ms: 10_000,
      t3Ms: 20_000,
    })
  })

  test('时间参数可写秒也可写毫秒，混写报冲突', () => {
    expect(parseIec104Connection('iec104:tcp://h:2404?t1=7&t2=5').t1Ms).toBe(7000)
    expect(parseIec104Connection('iec104:tcp://h:2404?t1-ms=7000&t2-ms=5000').t1Ms).toBe(7000)
    expect(() => parseIec104Connection('iec104:tcp://h:2404?t1=7&t1-ms=7000')).toThrow()
  })

  test('不认识的参数、w>k、t2≥t1、t3≤t1 都拒绝', () => {
    expect(() => parseIec104Connection('iec104:tcp://h:2404?foo=1')).toThrow()
    expect(() => parseIec104Connection('iec104:tcp://h:2404?k=4&w=8')).toThrow()
    expect(() => parseIec104Connection('iec104:tcp://h:2404?t1=10&t2=10')).toThrow()
    expect(() => parseIec104Connection('iec104:tcp://h:2404?t1=20&t3=20')).toThrow()
    expect(() => parseIec104Connection('iec104:udp://h:2404')).toThrow()
  })

  test('平台传入的 timeoutMillis 作为 t0 缺省', () => {
    expect(parseIec104Connection('iec104:tcp://h:2404', 4321).connectTimeoutMs).toBe(4321)
  })
})

/**
 * 连接参数声明（给界面表单用）与解析器必须闭合。
 *
 * 判据不是「声明里有几项」，而是**两边键集相等**：解析器加了一个键、声明没加，
 * 症状是「界面上没有输入框，只能手写连接串」；反过来的症状是「表单能填、保存报
 * 不接受该参数」。默认值同理 —— 声明里的 `default` 必须等于不填时解析器实际生效的值。
 */
describe('IEC104_CONNECTION_PARAMETERS 与解析器闭合', () => {
  /** 表单暴露的键：秒制 `t1/t2/t3` 与毫秒键同时出现会被解析器判冲突，界面只给毫秒。 */
  const FORM_KEYS = [
    'common-address',
    'k',
    'w',
    't0-ms',
    't1-ms',
    't2-ms',
    't3-ms',
    'select-before-operate',
    'command-timeout-ms',
  ]

  test('键集与解析器认的键一一对应（秒制三键只在手写连接串里）', () => {
    expect(IEC104_CONNECTION_PARAMETERS.map((spec) => spec.name).sort()).toEqual([...FORM_KEYS].sort())
    for (const spec of IEC104_CONNECTION_PARAMETERS) {
      // 逐个塞进连接串：解析器不认就会在这里抛「不接受连接参数」。
      const value = spec.default === undefined ? (spec.kind === 'bool' ? 'false' : '1000') : String(spec.default)
      expect(() => parseIec104Connection(`iec104:tcp://h:2404?${spec.name}=${value}`)).not.toThrow()
    }
  })

  test('声明里的默认值等于不填时实际生效的值', () => {
    const defaults = parseIec104Connection('iec104:tcp://h:2404')
    const applied: Record<string, string> = {
      'common-address': String(defaults.commonAddress),
      k: String(defaults.k),
      w: String(defaults.w),
      't0-ms': String(defaults.connectTimeoutMs),
      't1-ms': String(defaults.t1Ms),
      't2-ms': String(defaults.t2Ms),
      't3-ms': String(defaults.t3Ms),
      'select-before-operate': String(defaults.selectBeforeOperate),
    }
    for (const spec of IEC104_CONNECTION_PARAMETERS) {
      if (spec.default === undefined) continue
      expect(applied[spec.name] ?? '<未映射>').toBe(String(spec.default))
    }
    // `command-timeout-ms` 不声明默认值：解析器缺省取 t1，写死数字就与 t1 脱钩。
    expect(IEC104_CONNECTION_PARAMETERS.find((spec) => spec.name === 'command-timeout-ms')?.default).toBeUndefined()
    expect(defaults.commandTimeoutMs).toBe(defaults.t1Ms)
  })

  test('上下界与解析器一致：越界值当场被拒，不是建链时才报', () => {
    const bound = (name: string) => IEC104_CONNECTION_PARAMETERS.find((spec) => spec.name === name)
    expect([bound('k')?.min, bound('k')?.max]).toEqual([1, 32767])
    expect([bound('common-address')?.min, bound('common-address')?.max]).toEqual([1, 65535])
    expect([bound('command-timeout-ms')?.min, bound('command-timeout-ms')?.max]).toEqual([100, 600000])
    expect(() => parseIec104Connection('iec104:tcp://h:2404?k=0')).toThrow()
    expect(() => parseIec104Connection('iec104:tcp://h:2404?common-address=0')).toThrow()
    expect(() => parseIec104Connection('iec104:tcp://h:2404?command-timeout-ms=99')).toThrow()
  })
})