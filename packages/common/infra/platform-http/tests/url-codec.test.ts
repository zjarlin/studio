import { describe, expect, test } from 'bun:test'
import {
  decodeUtf8LikeJdk,
  KtorUrlDecodeException,
  ktorDecodeUrlPathPart,
  ktorDecodeUrlQueryComponent,
  parseKtorSearchParams,
} from '../backend/url-codec.ts'

/**
 * Ktor 的 `io.ktor.http.CodecsKt` 移植。
 *
 * ## 这些期望值是怎么来的
 *
 * 全表都是**跑真 Ktor 类**得到的，不是读文档推的：
 *
 * ```bash
 * # 真实 jar（`/tmp/wtjarfull/BOOT-INF/lib/ktor-http-jvm-3.5.1.jar`）上跑
 * java -cp "…:." Cmp cands.txt real.txt path
 * # 同一批候选喂给本移植
 * bun cmp.ts cands.txt mine.txt path
 * diff real.txt mine.txt
 * ```
 *
 * 对拍规模：`scan`（所有 `%XY` 组合 + 单字节 0..FF + 典型双字节 + 截断族）1117 条、
 * `big`（**穷举** 2 字节 65536 条 + 3/4 字节边界 + 随机 6000 条）95152 条、
 * `rand`（随机字母表 + 随机字节串）7718 条，path 与 query 两条通道各跑一遍 ——
 * **合计 2 × 1117 + 2 × 95152 + 2 × 7718 = 207,974 条，0 处分叉**。
 *
 * 下面只是把那批里最有判别力的几十条固定下来（对拍脚本不进口仓库，用例要能独立跑）。
 */
describe('Ktor URL 解码器移植', () => {
  const decodePath = (s: string): string => ktorDecodeUrlPathPart(s)
  const decodeQuery = (s: string): string => ktorDecodeUrlQueryComponent(s)

  test('普通段原样返回（一个 `%` 都没有时不碰任何字节）', () => {
    expect(decodePath('orders')).toBe('orders')
    // 裸非 ASCII 原样穿过去：Ktor 的 `decodeScan` 只对 `%`（查询串还加 `+`）动手
    expect(decodePath('中文')).toBe('中文')
    expect(decodePath('a b')).toBe('a b')
  })

  test('`%XX` 解成字符，大小写都认', () => {
    expect(decodePath('%41')).toBe('A')
    expect(decodePath('%4A')).toBe('J')
    expect(decodePath('%e4%b8%ad')).toBe('中')
    expect(decodePath('%E4%B8%AD')).toBe('中')
    expect(decodePath('%41%42')).toBe('AB')
    expect(decodePath('%2e')).toBe('.')
  })

  test('`+` 在路径里是普通字符，在查询串里是空格', () => {
    expect(decodePath('a+b')).toBe('a+b')
    expect(decodeQuery('a+b')).toBe('a b')
    // `%2B` 两条通道都是字面量 `+`
    expect(decodePath('a%2Bb')).toBe('a+b')
    expect(decodeQuery('a%2Bb')).toBe('a+b')
  })

  test('四句坏转义各自抛 `URLDecodeException`，文案逐字对齐', () => {
    // Ktor 分两种：少一位（Incomplete trailing）与不是十六进制（Wrong）
    expect(() => decodePath('%')).toThrow(KtorUrlDecodeException)
    expect(() => decodePath('%')).toThrow('Incomplete trailing HEX escape: %, in % at 0')
    expect(() => decodePath('%2')).toThrow('Incomplete trailing HEX escape: %2, in %2 at 0')
    expect(() => decodePath('%zz')).toThrow('Wrong HEX escape: %zz, in %zz, at 0')
    expect(() => decodePath('%GG')).toThrow('Wrong HEX escape: %GG, in %GG, at 0')
    // `%%32`：第一个 `%` 的后两位是 `%3` —— 不是十六进制
    expect(() => decodePath('%%32')).toThrow('Wrong HEX escape: %%3, in %%32, at 0')
    // `%E0%A4%A`：前两个完整，第三个只剩一位
    expect(() => decodePath('%E0%A4%A')).toThrow(
      'Incomplete trailing HEX escape: %A, in %E0%A4%A at 6',
    )
  })

  test('**截断 / 非法 UTF-8 不抛，解成 U+FFFD** —— 这是与 `decodeURIComponent` 的根本分叉', () => {
    // `decodeURIComponent('%E0%A4')` 抛 URIError；Ktor 成功。
    expect(decodePath('%E0%A4')).toBe('\uFFFD')
    expect(decodePath('%C3')).toBe('\uFFFD')
    expect(decodePath('%FF')).toBe('\uFFFD')
    // `%C3%28`：坏的 2 字节首 + 一个正常的 `(` —— 前半个坏、后面继续
    expect(decodePath('%C3%28')).toBe('\uFFFD(')
    expect(decodePath('%41%80%42')).toBe('A\uFFFD B'.replace(' ', ''))
  })

  test('替换字符个数走 **JDK 的最大子部分**规则，不是 WHATWG 的', () => {
    // 这一格是 `TextDecoder` 与 JDK 唯一分岔的地方：3 字节序列 + 代理区码点
    //   `new String(new byte[]{(byte)0xED,(byte)0xA0,(byte)0x80}, UTF_8)` → 1 个 U+FFFD
    //   `new TextDecoder().decode(…)`                                   → 3 个 U+FFFD
    expect(decodePath('%ED%A0%80')).toBe('\uFFFD')
    // 过长编码 `C0 80`（单字节 0 的 2 字节形式）：两个孤立续字节各替换一次
    expect(decodePath('%C0%80')).toBe('\uFFFD\uFFFD')
    // `E0 80 80`：首字节合法但第二字节落在 A0..BF 之外 → 三个
    expect(decodePath('%E0%80%80')).toBe('\uFFFD\uFFFD\uFFFD')
    // `F4 90 80 80`：b1 合法、b2 越界（>0x8F）→ 首字节单独坏，后三个各坏 → 4 个
    expect(decodePath('%F4%90%80%80')).toBe('\uFFFD\uFFFD\uFFFD\uFFFD')
    // 合法的星形面码点：解成一个代理对（JS 里长度 2）
    expect(decodePath('%F0%9F%98%80')).toBe('\u{1F600}')
    expect(decodePath('%F0%9F%98%80').length).toBe(2)
  })

  test('一段连续的 `%XX` 一起解 —— 段内 `/` 不造边界、`%25` 只解一层', () => {
    expect(decodePath('a%2Fb')).toBe('a/b')
    expect(decodePath('%2525')).toBe('%25')
    expect(decodePath('a%25b')).toBe('a%b')
    expect(decodePath('%41%42%43')).toBe('ABC')
  })

  test('`%00` 解成 NUL（不截断）', () => {
    expect(decodePath('%00').length).toBe(1)
    expect(decodePath('%00').charCodeAt(0)).toBe(0)
  })

  describe('parseKtorSearchParams：键与值两条通道', () => {
    test('普通的 `k=v&k2=v2`', () => {
      expect([...parseKtorSearchParams('?a=1&b=2')]).toEqual([['a', '1'], ['b', '2']])
    })

    test('**键不解 `+`、值解 `+`** —— 实测 `PipelineRequestKt.encodeParameters` 的 mask', () => {
      // 键：`decodeURLQueryComponent$default(…, plusToSpace=false, mask=15)`
      // 值：`decodeURLQueryComponent$default(…, plusToSpace=true,  mask=11)`
      expect([...parseKtorSearchParams('a+b=1')]).toEqual([['a+b', '1']])
      expect([...parseKtorSearchParams('a=1+2')]).toEqual([['a', '1 2']])
    })

    test('分号**不是**分隔符（实测 JVM `?pageNo=1;pageSize=2` → `pageNo 非法`）', () => {
      expect([...parseKtorSearchParams('a=1;b=2')]).toEqual([['a', '1;b=2']])
    })

    test('键与值**分开**解码：`a%26b=1` 是键 `a&b`，不是两个键', () => {
      expect([...parseKtorSearchParams('a%26b=1')]).toEqual([['a&b', '1']])
      expect([...parseKtorSearchParams('a=%26')]).toEqual([['a', '&']])
    })

    test('空键被丢掉、空对跳过（`?&&` 与 `?=` 都不产生条目）', () => {
      expect([...parseKtorSearchParams('?&&')]).toEqual([])
      expect([...parseKtorSearchParams('?=')]).toEqual([])
      expect([...parseKtorSearchParams('?=x')]).toEqual([])
      expect([...parseKtorSearchParams('')]).toEqual([])
      expect([...parseKtorSearchParams('?')]).toEqual([])
    })

    test('`?a` 与 `?a=` 都给空串值（与 `URLSearchParams` 一致）', () => {
      expect([...parseKtorSearchParams('?a')]).toEqual([['a', '']])
      expect([...parseKtorSearchParams('?a=')]).toEqual([['a', '']])
    })

    test('**值先解、键后解**：空键 + 坏值也要抛（`?=%zz` 在 JVM 上是 400）', () => {
      expect(() => parseKtorSearchParams('?=%zz')).toThrow(KtorUrlDecodeException)
      expect(() => parseKtorSearchParams('?%zz=%41')).toThrow(KtorUrlDecodeException)
    })

    test('重复键保留全部（顺序即出现顺序）', () => {
      expect([...parseKtorSearchParams('?a=2&a=1')]).toEqual([['a', '2'], ['a', '1']])
    })
  })

  describe('decodeUtf8LikeJdk：单独的 UTF-8 解码口', () => {
    test('空输入', () => {
      expect(decodeUtf8LikeJdk(new Uint8Array())).toBe('')
    })

    test('ASCII 直通', () => {
      expect(decodeUtf8LikeJdk(Uint8Array.from([0x41, 0x42]))).toBe('AB')
    })

    test('长段不撞调用栈上限（分块拼接）', () => {
      // 10 万个 `A`：`String.fromCharCode(...out)` 一次性展开会 RangeError
      const bytes = new Uint8Array(100_000).fill(0x41)
      const text = decodeUtf8LikeJdk(bytes)
      expect(text.length).toBe(100_000)
      expect(text === 'A'.repeat(100_000)).toBe(true)
    })
  })
})
