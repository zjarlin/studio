/**
 * Ktor 的 URL 百分号解码器 —— 逐行移植 `io.ktor.http.CodecsKt`。
 *
 * ## 为什么需要它（而不是 `decodeURIComponent`）
 *
 * `decodeURIComponent` 与 Ktor 的 `decodeURLPart` / `decodeURLQueryComponent` 是
 * **两套判据**，差别在三个方向上都会出现，而且每一个差别都在真后端上可见：
 *
 * | 输入 | `decodeURIComponent` | Ktor `decodeURLPart` |
 * | --- | --- | --- |
 * | `%zz` / `%` / `%2` / `%GG` | 抛 `URIError` | 抛 `URLDecodeException`（**同一句话不一样**，见下） |
 * | `%E0%A4` / `%C3` / `%FF`（截断 / 非法 UTF-8） | **抛 `URIError`** | **成功**，解成 U+FFFD |
 * | `%C0%80`（过长编码） | 抛 `URIError` | **成功**，解成 **两个** U+FFFD |
 * | `%ED%A0%80`（代理区） | 抛 `URIError` | 成功，解成 **一个** U+FFFD |
 * | `%25zz` | 成功，但**只解一层** | 成功，一点一层（与前者相同） |
 * | `+` | 原样保留 | **路径里原样保留**，查询串里变成空格 |
 * | `中`（裸非 ASCII） | 原样保留 | 原样保留（`decodeScan` 只对 `%` 与 `+` 动手） |
 *
 * 第二、三行是这一轮的核心：**Ktor 只对「`%` 后面的两个字符不是十六进制」报错**，
 * 对「字节序列不是合法 UTF-8」不报错 —— 它走 `StringsKt.decodeToString`，也就是
 * `new String(bytes, UTF_8)`，非法字节一律替换成 U+FFFD。`decodeURIComponent`
 * 恰好相反：它把「解出来不是合法 UTF-8」也当成错误抛出。
 *
 * 所以我们既不能用 `decodeURIComponent`，也不能用 `TextDecoder`：
 *
 * | 字节 | JDK `new String(…, UTF_8)` | WHATWG `TextDecoder` |
 * | --- | --- | --- |
 * | `ED A0 80` | `U+FFFD` ×1 | `U+FFFD` ×3 |
 * | `E0 80 80` | `U+FFFD` ×3 | `U+FFFD` ×3 |
 * | `F7 BF BF BF` | `U+FFFD` ×4 | `U+FFFD` ×4 |
 * | `E0 9F BF` | `U+FFFD` ×3 | `U+FFFD` ×3 |
 *
 * 差别只在「3 字节序列的第二字节落在 `A0..BF` 之外、但整体又像 3 字节」这一族上，
 * 因为 JDK 用**最大子部分**规则（`malformedN` 的 `case 3` 逐字节判断），
 * 而 WHATWG 用的是另一套「先把整个序列吃掉」的规则。
 *
 * 于是这里自己实现 {@link decodeUtf8LikeJdk}（照抄 `sun.nio.cs.UTF_8` 的
 * `decodeArrayLoop`），再由 {@link ktorUrlDecode} 按 Ktor 的扫描规则拼装。
 *
 * ## 失败时抛什么
 *
 * 抛 {@link KtorUrlDecodeException}，`message` 逐字对齐 Ktor 的两句话
 * （`Incomplete trailing HEX escape: …` / `Wrong HEX escape: …`）。
 * 这句话**不会**出现在响应里 —— 上层拿到它只用来决定「回哪条 400」，
 * 见 `legacy-app.ts` 的 `routePath()`。保留原文是为了让排查者一眼看出
 * 是「少了一位」还是「不是十六进制」。
 */

/** Ktor `URLDecodeException` 的移植：一句话说明白是哪种坏法。 */
export class KtorUrlDecodeException extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'KtorUrlDecodeException'
  }
}

/**
 * `decodeToString` 的等价物：**最大子部分**替换规则，与 JDK 逐字一致。
 *
 * 逐行照抄 `sun.nio.cs.UTF_8.Decoder.decodeArrayLoop`（JDK 21）。
 * 不直接用 `TextDecoder`：两者在 `ED A0 80` 这种「3 字节序列 + 代理区码点」上
 * 给出 1 vs 3 个 U+FFFD（实测，见文件头表格）。
 *
 * `fatal` 语义不提供 —— Kotlin 的 `decodeToString(throwOnInvalidSequence = false)`
 * 是 Ktor 的调用形态（`decodeImpl` 里 `decodeToString$default` 的第 4 个参数是 0），
 * 也就是「永远替换」。
 */
export function decodeUtf8LikeJdk(bytes: Uint8Array): string {
  const out: number[] = []
  const sl = bytes.length
  let sp = 0
  while (sp < sl) {
    const b1 = bytes[sp]!
    if (b1 < 0x80) {
      // 1 byte, 7 bits: 0xxxxxxx
      out.push(b1)
      sp += 1
      continue
    }
    // 2 bytes, 11 bits: 110xxxxx 10xxxxxx —— [C2..DF] [80..BF]
    if ((b1 >> 5) === 0b110 && (b1 & 0x1e) !== 0) {
      if (sl - sp < 2) {
        // UNDERFLOW：尾部不完整 → 替换 1 个（`xflow(…, 2)` 在 decodeToString 里
        // 等价于 malformed 1 字节，因为后面已经没字节可吃了）
        out.push(0xfffd)
        sp = sl
        break
      }
      const b2 = bytes[sp + 1]!
      if ((b2 & 0xc0) !== 0x80) {
        out.push(0xfffd)
        sp += 1
        continue
      }
      out.push(((b1 << 6) ^ b2 ^ ((0xc0 << 6) ^ 0x80)) & 0x7ff)
      sp += 2
      continue
    }
    // 3 bytes, 16 bits: 1110xxxx 10xxxxxx 10xxxxxx
    if ((b1 >> 4) === 0b1110) {
      const remaining = sl - sp
      if (remaining < 3) {
        if (remaining > 1) {
          const b2 = bytes[sp + 1]!
          if (isMalformed3_2(b1, b2)) {
            out.push(0xfffd)
            sp += 1
            continue
          }
        }
        out.push(0xfffd)
        sp = sl
        break
      }
      const b2 = bytes[sp + 1]!
      const b3 = bytes[sp + 2]!
      if (isMalformed3(b1, b2, b3)) {
        const n = malformedN3(b1, b2)
        for (let i = 0; i < 1; i += 1) out.push(0xfffd)
        sp += n
        continue
      }
      const c = ((b1 << 12) ^ (b2 << 6) ^ (b3 ^ ((0xe0 << 12) ^ (0x80 << 6) ^ 0x80))) & 0xffff
      // `Character.isSurrogate(c)` —— 3 字节序列解出代理区码点（`ED A0 80`）
      if (c >= 0xd800 && c <= 0xdfff) {
        out.push(0xfffd)
        sp += 3
        continue
      }
      out.push(c)
      sp += 3
      continue
    }
    // 4 bytes, 21 bits: 11110xxx 10xxxxxx 10xxxxxx 10xxxxxx
    if ((b1 >> 3) === 0b11110) {
      const remaining = sl - sp
      if (remaining < 4) {
        const b1u = b1 & 0xff
        if (b1u > 0xf4 || (remaining > 1 && isMalformed4_2(b1u, bytes[sp + 1]! & 0xff))) {
          out.push(0xfffd)
          sp += 1
          continue
        }
        if (remaining > 2 && (bytes[sp + 2]! & 0xc0) !== 0x80) {
          out.push(0xfffd)
          sp += 2
          continue
        }
        out.push(0xfffd)
        sp = sl
        break
      }
      const b2 = bytes[sp + 1]!
      const b3 = bytes[sp + 2]!
      const b4 = bytes[sp + 3]!
      const uc =
        (b1 << 18) ^ (b2 << 12) ^ (b3 << 6) ^
        (b4 ^ ((0xf0 << 18) ^ (0x80 << 12) ^ (0x80 << 6) ^ 0x80))
      // `isMalformed4` 只查后三字节；「过短形式」由 `isSupplementaryCodePoint` 兜
      // （0x10000..0x10FFFF）。
      if (isMalformed4(b2, b3, b4) || uc < 0x10000 || uc > 0x10ffff) {
        const n = malformedN4(b1 & 0xff, b2 & 0xff, b3 & 0xff)
        for (let i = 0; i < 1; i += 1) out.push(0xfffd)
        sp += n
        continue
      }
      out.push(0xd800 + ((uc - 0x10000) >> 10))
      out.push(0xdc00 + ((uc - 0x10000) & 0x3ff))
      sp += 4
      continue
    }
    // 其余首字节（10xxxxxx 孤立续字节 / C0 C1 / F5..FF）—— `malformed(src, sp, dp, 1)`
    out.push(0xfffd)
    sp += 1
  }
  // 分块拼接：`String.fromCharCode(...out)` 在长段上会撞调用栈上限（实测
  // node 上 >~65k 个参数就 `RangeError: Maximum call stack size exceeded`），
  // 而这里处理的是**客户端可控**的路径段，长度没有上限。
  let text = ''
  for (let i = 0; i < out.length; i += 0x2000) {
    text += String.fromCharCode(...out.slice(i, i + 0x2000))
  }
  return text
}

/** `(b1 == 0xe0 && (b2 & 0xe0) == 0x80) || (b2 & 0xc0) != 0x80` */
function isMalformed3_2(b1: number, b2: number): boolean {
  return (b1 === 0xe0 && (b2 & 0xe0) === 0x80) || (b2 & 0xc0) !== 0x80
}

/** `(b1==0xe0 && (b2&0xe0)==0x80) || (b2&0xc0)!=0x80 || (b3&0xc0)!=0x80` */
function isMalformed3(b1: number, b2: number, b3: number): boolean {
  return (b1 === 0xe0 && (b2 & 0xe0) === 0x80) || (b2 & 0xc0) !== 0x80 || (b3 & 0xc0) !== 0x80
}

/** `malformedN` 的 `case 3`：坏在 b2 上算 1 字节，坏在 b3 上算 2 字节。 */
function malformedN3(b1: number, b2: number): number {
  return (b1 === 0xe0 && (b2 & 0xe0) === 0x80) || (b2 & 0xc0) !== 0x80 ? 1 : 2
}

function isMalformed4(b2: number, b3: number, b4: number): boolean {
  return (b2 & 0xc0) !== 0x80 || (b3 & 0xc0) !== 0x80 || (b4 & 0xc0) !== 0x80
}

function isMalformed4_2(b1: number, b2: number): boolean {
  return (
    (b1 === 0xf0 && (b2 < 0x90 || b2 > 0xbf)) ||
    (b1 === 0xf4 && (b2 & 0xf0) !== 0x80) ||
    (b2 & 0xc0) !== 0x80
  )
}

/** `malformedN` 的 `case 4`。 */
function malformedN4(b1: number, b2: number, b3: number): number {
  if (b1 > 0xf4 || (b1 === 0xf0 && (b2 < 0x90 || b2 > 0xbf)) || (b1 === 0xf4 && (b2 & 0xf0) !== 0x80) || (b2 & 0xc0) !== 0x80) {
    return 1
  }
  if ((b3 & 0xc0) !== 0x80) {
    return 2
  }
  return 3
}

/** `CodecsKt.charToHexDigit`：只认 `0-9A-Fa-f`，其余 `-1`。 */
function charToHexDigit(char: number): number {
  if (char >= 0x30 && char < 0x3a) return char - 0x30
  if (char >= 0x41 && char < 0x47) return char - 0x41 + 10
  if (char >= 0x61 && char < 0x67) return char - 0x61 + 10
  return -1
}

/**
 * `CodecsKt.decodeImpl` 的移植。
 *
 * 扫描规则（`decodeScan`）：从头扫，遇到 `%`（或 `plusAsSpace` 时的 `+`）才切到
 * `decodeImpl`；一个都没遇到就原样返回（**不碰任何字节**，所以裸非 ASCII 会
 * 原样穿过去，不会被重新解码）。
 *
 * 进 `decodeImpl` 之后按「连续 `%XX` 段」为单位吃字节：一段连续 `%XX` 全部收进
 * 一个字节缓冲，再一次性按 UTF-8 解出。**这就是为什么 `%C0%80` 得到两个 U+FFFD
 * 而不是一个** —— 它们是同一段里的两个字节，按 UTF-8 各坏各的。
 */
function ktorDecode(value: string, start: number, end: number, plusAsSpace: boolean): string {
  // decodeScan：找第一个需要处理的字符
  let i = start
  while (i < end) {
    const c = value.charCodeAt(i)
    if (c === 0x25 /* % */ || (plusAsSpace && c === 0x2b /* + */)) break
    i += 1
  }
  if (i >= end) {
    return start === 0 && end === value.length ? value : value.slice(start, end)
  }
  const prefix = i > start ? value.slice(start, i) : ''
  const out: string[] = []
  let p = i
  while (p < end) {
    const c = value.charCodeAt(p)
    if (plusAsSpace && c === 0x2b) {
      out.push(' ')
      p += 1
      continue
    }
    if (c !== 0x25) {
      out.push(value[p]!)
      p += 1
      continue
    }
    // 一段连续的 `%XX`
    const buffer: number[] = []
    while (p < end && value.charCodeAt(p) === 0x25) {
      if (p + 2 >= end) {
        throw new KtorUrlDecodeException(
          `Incomplete trailing HEX escape: ${value.slice(p)}, in ${value} at ${p}`,
        )
      }
      const hi = charToHexDigit(value.charCodeAt(p + 1))
      const lo = charToHexDigit(value.charCodeAt(p + 2))
      if (hi === -1 || lo === -1) {
        throw new KtorUrlDecodeException(
          `Wrong HEX escape: %${value[p + 1]}${value[p + 2]}, in ${value}, at ${p}`,
        )
      }
      buffer.push((hi * 16 + lo) & 0xff)
      p += 3
    }
    out.push(decodeUtf8LikeJdk(Uint8Array.from(buffer)))
  }
  return prefix + out.join('')
}

/**
 * `CodecsKt.decodeURLPart`：路径**段**的解码。
 *
 * `+` 在路径里是普通字符（不是空格）—— 实测 Ktor：
 * `decodeURLPart("a+b")` = `"a+b"`，而 `decodeURLQueryComponent("a+b")` = `"a b"`。
 */
export function ktorDecodeUrlPathPart(segment: string): string {
  return ktorDecode(segment, 0, segment.length, false)
}

/**
 * `CodecsKt.decodeURLQueryComponent`：查询串键与值的解码。
 *
 * `+` 变空格。**键和值分开各解一次** —— 实测 `a%26b=1` 得到键 `a&b`，
 * 不是「先整串解码再按 `&` 切」（那样会切出一个不存在的键 `a`）。
 */
export function ktorDecodeUrlQueryComponent(text: string): string {
  return ktorDecode(text, 0, text.length, true)
}

/**
 * 把原始的 `a=1&b=%zz` 解析成 `URLSearchParams`，走 Ktor 的通道。
 *
 * ## 为什么不能直接用 `new URL(...).searchParams`
 *
 * 两处都不一样，而且都在真后端上可见：
 *
 * | 输入 | `URLSearchParams` | Ktor |
 * | --- | --- | --- |
 * | `?x=%zz` | 不报错，值留成 `%zz` | **抛 `URLDecodeException`** |
 * | `?a=1;b=2` | 一个键 `a`，值 `1;b=2` | 同上（分号不是分隔符，见下） |
 * | `?a+b=1` | 键 `a b` | 键 `a+b`（**键不解 `+`**） |
 * | `?a=b+c` | 值 `b c` | 值 `b c`（值解 `+`） |
 * | `?x=%C0%80` | 值 `%C0%80` | 值 `\uFFFD\uFFFD` |
 *
 * 第一行是这一轮的主症状：TS 上「查询串里有坏百分号」会静默成功，
 * 而 JVM 回 `400 请求体缺失、格式错误或 Content-Type 不受支持`。
 *
 * ## 键与值**分开**解码
 *
 * `?a%26b=1` 在 Ktor 上是键 `a&b`；如果先整串解码再按 `&` 切，会切出一个
 * 不存在的键 `a`。所以这里先按 `&`（**不按 `;`**）切、每个 `k=v` 再按**第一个**
 * `=` 切，然后键、值各自走 `ktorDecodeUrlQueryComponent`（键 `plusToSpace=false`，
 * 值 `plusToSpace=true`）—— 与 `PipelineRequestKt.encodeParameters` 逐字对应。
 *
 * 分号不是分隔符：实测 JVM `?pageNo=1;pageSize=2` 得到键 `pageNo` 值
 * `1;pageSize=2`（于是 `pageNo 非法`），不是两个键。
 *
 * ## 空键与无值键
 *
 * `?&&` 在 Ktor 上什么键都不产生（实测 JVM 正常回数据）；`?=x` 同理。
 * `?a` 与 `?a=` 都给空串值 —— 与 `URLSearchParams` 一致，这一格不用自己发明。
 */
export function parseKtorSearchParams(search: string): URLSearchParams {
  const params = new URLSearchParams()
  // 去掉前导 `?`（调用方给的是 `window.location.search` 那种形态）
  const text = search.startsWith('?') ? search.slice(1) : search
  if (text.length === 0) return params
  for (const pair of text.split('&')) {
    if (pair.length === 0) continue
    const equals = pair.indexOf('=')
    const rawKey = equals === -1 ? pair : pair.slice(0, equals)
    const rawValue = equals === -1 ? '' : pair.slice(equals + 1)
    // **值先解、键后解**，与 `PipelineRequestKt.encodeParameters` 的字节码次序一致
    // （先 `getAll(name)` 解值，再解键）。这个次序是可观察的：`?=%zz`（空键 + 坏值）
    // 在 JVM 上是 400 而不是「空键被丢掉所以没事」—— 实测过。
    const value = ktorDecodeUrlQueryComponent(rawValue)
    const key = ktorDecodeUrlQueryComponentWithoutPlus(rawKey)
    // 解完之后才丢空键：`?=x` / `?=` 不产生条目（实测 JVM `?=` 正常回数据）。
    if (key.length === 0) continue
    params.append(key, value)
  }
  return params
}

/** 键通道：`plusToSpace=false`。单独给个名字，免得调用点再记一遍那条差别。 */
function ktorDecodeUrlQueryComponentWithoutPlus(text: string): string {
  return ktorDecode(text, 0, text.length, false)
}
