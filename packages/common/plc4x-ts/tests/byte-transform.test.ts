import { describe, expect, test } from "bun:test"

import {
  decodeArray,
  decodeScalar,
  decodeString,
  encodeScalar,
  encodeString,
  reorderBytes,
  scalarByteWidth,
} from "../backend/byte-transform.ts"
import type { PlcDataFormat } from "../shared/byte-order.ts"

/** 4 字节样本：报文顺序 41 42 43 44（ASCII "ABCD"），便于人眼核对重排结果。 */
const abcd = Uint8Array.of(0x41, 0x42, 0x43, 0x44)

describe("字节序重排", () => {
  // 四个格式的定义来自上游 ByteTransform，必须逐字节等价：
  // 否则拿现成点表接进来，读出来的浮点数会整体错位。
  const table: Array<[PlcDataFormat, string]> = [
    ["ABCD", "44434241"],
    ["BADC", "43444142"],
    ["CDAB", "42414443"],
    ["DCBA", "41424344"],
  ]

  for (const [format, expected] of table) {
    test(`4 字节 ${format}`, () => {
      const ordered = reorderBytes(abcd, 4, format)
      expect(Buffer.from(ordered).toString("hex")).toBe(expected)
    })
  }

  test("2 字节 ABCD 与 CDAB 等价（只交换一半）", () => {
    const bytes = Uint8Array.of(0x12, 0x34)
    expect(Buffer.from(reorderBytes(bytes, 2, "ABCD")).toString("hex")).toBe("3412")
    expect(Buffer.from(reorderBytes(bytes, 2, "CDAB")).toString("hex")).toBe("3412")
    expect(Buffer.from(reorderBytes(bytes, 2, "BADC")).toString("hex")).toBe("1234")
  })

  test("8 字节 DCBA 原样（小端已是最终序列）", () => {
    const bytes = Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8)
    expect(Buffer.from(reorderBytes(bytes, 8, "DCBA")).toString("hex")).toBe("0102030405060708")
    expect(Buffer.from(reorderBytes(bytes, 8, "ABCD")).toString("hex")).toBe("0807060504030201")
  })

  test("多元素时逐元素重排，不跨元素", () => {
    const bytes = Uint8Array.of(0x01, 0x02, 0x03, 0x04)
    // 两个 16 位元素：各自交换字节。
    expect(Buffer.from(reorderBytes(bytes, 2, "ABCD")).toString("hex")).toBe("02010403")
  })
})

describe("标量解码", () => {
  // 大端浮点 1.0 = 3F 80 00 00。用 ABCD（大端）读出来必须是 1.0，
  // 这条断言同时验证了「重排 + 小端读取」这条组合路径。
  test("ABCD 读大端浮点 1.0", () => {
    const bytes = Uint8Array.of(0x3f, 0x80, 0x00, 0x00)
    expect(decodeScalar("float", bytes, 0, "ABCD")).toBe(1)
  })

  test("DCBA 读小端浮点 1.0", () => {
    const bytes = Uint8Array.of(0x00, 0x00, 0x80, 0x3f)
    expect(decodeScalar("float", bytes, 0, "DCBA")).toBe(1)
  })

  test("有符号 16 位负值", () => {
    const bytes = Uint8Array.of(0xff, 0xff)
    expect(decodeScalar("int16", bytes, 0, "BADC")).toBe(-1)
    expect(decodeScalar("uint16", bytes, 0, "BADC")).toBe(65535)
  })

  test("64 位走 bigint，不丢精度", () => {
    const bytes = Uint8Array.of(0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x2a)
    expect(decodeScalar("int64", bytes, 0, "ABCD")).toBe(42n)
  })

  test("bool 只看 bit0", () => {
    expect(decodeScalar("bool", Uint8Array.of(0x01), 0, "ABCD")).toBe(true)
    expect(decodeScalar("bool", Uint8Array.of(0x00), 0, "ABCD")).toBe(false)
    expect(decodeScalar("bool", Uint8Array.of(0x02), 0, "ABCD")).toBe(false)
  })

  test("偏移读取（数组元素）", () => {
    // 报文是大端字序 [00 01][00 02]，ABCD 逐字交换后按小端读 → 1、2。
    const bytes = Uint8Array.of(0x00, 0x01, 0x00, 0x02)
    expect(decodeArray("uint16", bytes, 2, "ABCD")).toEqual([1, 2])
  })

  test("报文过短必须抛 PROTOCOL_ERROR，不能返回 NaN", () => {
    expect(() => decodeScalar("float", Uint8Array.of(0x00), 0, "ABCD")).toThrow(/长度不足/u)
  })
})

describe("标量编码", () => {
  test("编码后再解码回到原值（四个格式各一遍）", () => {
    const formats: PlcDataFormat[] = ["ABCD", "BADC", "CDAB", "DCBA"]
    for (const format of formats) {
      const bytes = encodeScalar("float", 3.5, format)
      expect(decodeScalar("float", bytes, 0, format)).toBe(3.5)
    }
  })

  test("uint16 越界是 INVALID_VALUE，不是静默截断", () => {
    expect(() => encodeScalar("uint16", 70000, "BADC")).toThrow(/超出范围/u)
    expect(() => encodeScalar("byte", 256, "BADC")).toThrow(/超出范围/u)
  })

  test("类型不符（字符串传给 int16）报 INVALID_VALUE", () => {
    expect(() => encodeScalar("int16", "5" as never, "BADC")).toThrow(/需要数字/u)
  })

  test("NaN 不能写进 float", () => {
    expect(() => encodeScalar("float", Number.NaN, "BADC")).toThrow(/非有限数/u)
  })
})

describe("字符串", () => {
  test("尾部 \\0 填充被剥掉", () => {
    expect(decodeString(Uint8Array.of(0x41, 0x42, 0x00, 0x00))).toBe("AB")
  })

  test("按字交换字节", () => {
    expect(decodeString(Uint8Array.of(0x42, 0x41, 0x44, 0x43), { reverseWords: true })).toBe(
      "ABDC".slice(0, 0) + "ABCD",
    )
  })

  test("encode/decode 往返", () => {
    const bytes = encodeString("HELLO", {})
    expect(decodeString(bytes)).toBe("HELLO")
  })
})

describe("元素宽度", () => {
  test("与协议表一致", () => {
    expect(scalarByteWidth("bool")).toBe(1)
    expect(scalarByteWidth("int16")).toBe(2)
    expect(scalarByteWidth("float")).toBe(4)
    expect(scalarByteWidth("double")).toBe(8)
  })
})
