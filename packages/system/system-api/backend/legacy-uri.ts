/**
 * **`java.net.URI` 的移植**（只到「能不能解析、host 是什么」这一步）。
 *
 * ## 为什么需要它
 *
 * `UserServiceImpl.validateForProfileUpdate()` 的 avatar 判据是一条 Kotlin
 * 顶层函数 `site.addzero.biz.system.user.AvatarReferenceKt.isValidAvatarUrlReference`，
 * 它做的事是：
 *
 * ```kotlin
 * val uri = runCatching { URI(avatar) }.getOrNull() ?: return false
 * if (uri.isAbsolute) {
 *     return URL_SCHEMES.contains(uri.scheme.lowercase(Locale.ROOT)) &&
 *         !uri.host.isNullOrBlank()
 * }
 * return uri.rawAuthority == null && uri.rawPath.orEmpty().startsWith("/")
 * ```
 *
 * 反出来的字节码与 JDK 的 `java.net.URI(String)` 一字不差地证明了这一点
 * （`:48099` 的 `avatar` 矩阵实测见下）。**不能用 `new URL()` 代替**：两者对
 * 「什么算合法」的答案差得很远，而且**两边都既不是超集也不是子集** ——
 *
 * | 提交 | JVM（`URI`） | `new URL` |
 * | --- | --- | --- |
 * | `http:/x` | 400（`isAbsolute` 真但 `host` 空） | 通过（URL 会补 `//`） |
 * | `//x` | 400（无 scheme，`rawAuthority` 非 null） | 通过（协议相对） |
 * | `http://x_y/a` | 400（`host` 为 null） | 通过 |
 * | `http://x:abc/` | 400（端口非法） | 通过 |
 * | `/a[]` | 400（`[]` 不在 path 字符集里） | 通过 |
 * | `/a%zz` | 400（坏转义） | **通过**（URL 不校验转义） |
 * | `abc` | 400（相对路径不以 `/` 开头） | 抛错 |
 * | `http://1.2.3/a` | 400（三段数字必是 IPv4，而三段不合法） | 通过 |
 *
 * 所以这里是**逐行移植 JDK 的 `URI.Parser`**，不是「写个差不多的正则」。
 *
 * ## 移植的范围与精度
 *
 * - **只到解析成功/失败，以及 `scheme` / `host` / `rawAuthority` / `rawPath` 四个取值**，
 *   不收 `query` / `fragment` / `port` / `userInfo` —— avatar 判据用不到它们。但**必须**
 *   照样校验它们（坏转义在 query 里也是解析失败）。
 * - 用 `utf16` 码元逐位扫（JDK 用 `charAt`），非 ASCII 走 `Character.isSpaceChar` /
 *   `isISOControl` 的同义判据 —— 实测 `U+00A0` / `U+3000` / `U+2028` 在路径里都被拒，
 *   而 `U+200B` / `U+FEFF` / `U+4E2D` 通过。用 `/\s/` 代替会**多拒** `U+200B`（JS 的
 *   `\s` 不含它，但 `\s` 的 Unicode 集合与 Java 的两个谓词并不相同）：
 *   这里直接按码位判 `isSpaceChar ∪ isISOControl`，与实测逐点吻合。
 * - IPv4 / IPv6 / hostname 三段解析都是原样搬过来的（含 `scanByte` 的
 *   「前导零不算有效位、有效位 >3 或值 >255 就失败」）。
 *
 * ## 与 `:48099` 的对拍
 *
 * 用 jar 里**真实的** `AvatarReferenceKt.isValidAvatarUrlReference` 跑同一批候选
 * （475 条：ASCII 全表 × 5 种位置 × 若干结构），与本文件的结论逐条相同
 * （`/tmp/jucmp` 的 `Real.java` vs `Cmp.java`，`diff` 为 0）。这个比对方式比
 * 「照着文档写」强得多：文档只说「格式不正确」，没说判据是哪个类。
 */

/**
 * `URI` 的整套字符掩码。原样照抄 JDK `URI.Parser` 的常量。
 *
 * ## 为什么是 `BigInt` 而不是 `number`
 *
 * 这些掩码是 **64 位**（`long`），而 JS 的位运算是 **32 位有符号**：`1 << 32`
 * 是 `1`，`0x3FF000000000000 | 0` 会把高位全丢掉。写成 `number` 字面量时
 * `tsc` 不报错（数字本身就大于 2^32 也没事），只有到 `matchChar()` 那一刻才静默
 * 出错 —— 症状是「所有带 `!` / `$` / `&` 的合法路径全被拒」（实测 399 条候选里
 * 差了这一整族），而 `L_MARK` 的 `0x678200000000` 恰好落在低 48 位。
 *
 * 所以从常量到 `matchChar()` 全用 `bigint`，`1n << BigInt(code)` 才是 64 位语义。
 */
const L_DIGIT = 0x3ff000000000000n
const H_DIGIT = 0n
const L_UPALPHA = 0n
const H_UPALPHA = 0x7fffffen
const L_LOWALPHA = 0n
const H_LOWALPHA = 0x7fffffe00000000n
const L_ALPHA = L_LOWALPHA | L_UPALPHA
const H_ALPHA = H_LOWALPHA | H_UPALPHA
const L_ALPHANUM = L_DIGIT | L_ALPHA
const H_ALPHANUM = H_DIGIT | H_ALPHA
const L_HEX = L_DIGIT
const H_HEX = 0x7e0000007en
const L_MARK = 0x678200000000n
const H_MARK = 0x4000000080000000n
const L_UNRESERVED = L_ALPHANUM | L_MARK
const H_UNRESERVED = H_ALPHANUM | H_MARK
const L_RESERVED = 0xac00985000000000n
const H_RESERVED = 0x28000001n
const L_ESCAPED = 1n
const H_ESCAPED = 0n
const L_URIC = L_RESERVED | L_UNRESERVED | L_ESCAPED
const H_URIC = H_RESERVED | H_UNRESERVED | H_ESCAPED
const L_PCHAR = L_UNRESERVED | L_ESCAPED | 0x2400185000000000n
const H_PCHAR = H_UNRESERVED | H_ESCAPED | 0x1n
const L_PATH = L_PCHAR | 0x800800000000000n
const H_PATH = H_PCHAR
const L_DASH = 0x200000000000n
const H_DASH = 0n
const L_DOT = 0x400000000000n
const H_DOT = 0n
const L_USERINFO = L_UNRESERVED | L_ESCAPED | 0x2c00185000000000n
const H_USERINFO = H_UNRESERVED | H_ESCAPED
const L_REG_NAME = L_UNRESERVED | L_ESCAPED | 0x2c00185000000000n
const H_REG_NAME = H_UNRESERVED | H_ESCAPED | 0x1n
const L_SERVER = L_USERINFO | L_ALPHANUM | L_DASH | 0x400400000000000n
const H_SERVER = H_USERINFO | H_ALPHANUM | H_DASH | 0x28000001n
const L_SERVER_PERCENT = L_SERVER | 0x2000000000n
const H_SERVER_PERCENT = H_SERVER
const L_SCHEME = L_ALPHA | L_DIGIT | 0x680000000000n
const H_SCHEME = H_ALPHA | H_DIGIT
const L_SCOPE_ID = L_ALPHANUM | 0x400000000000n
const H_SCOPE_ID = H_ALPHANUM | 0x80000000n

/** `URI.Parser.match()`：掩码只覆盖 ASCII 的 0–127，其余一律不匹配（`\0` 也不行）。 */
function matchChar(code: number, lowMask: bigint, highMask: bigint): boolean {
  if (code === 0) return false
  if (code < 64) return ((1n << BigInt(code)) & lowMask) !== 0n
  if (code < 128) return ((1n << BigInt(code - 64)) & highMask) !== 0n
  return false
}

/** 解析成功后的四个取值（`URI` 的其余分量本判据用不到，不收）。 */
export interface JavaUriParts {
  readonly scheme: string | null
  readonly host: string | null
  readonly rawAuthority: string | null
  readonly rawPath: string | null
}

/** 解析失败（对应 `URISyntaxException`）。 */
export class JavaUriSyntaxError extends Error {
  constructor(readonly input: string, readonly reason: string, readonly at: number) {
    super(`${reason} at ${at}`)
    this.name = 'JavaUriSyntaxError'
  }
}

/**
 * `new java.net.URI(text)` 的等价物。
 *
 * 失败抛 {@link JavaUriSyntaxError}；要「成功/失败」两态就用 {@link parseJavaUri}。
 */
export function javaUri(text: string): JavaUriParts {
  return new UriParser(text).parse()
}

/** `runCatching { URI(text) }.getOrNull()` 的同义物：坏输入得到 `null` 而不是抛错。 */
export function parseJavaUri(text: string): JavaUriParts | null {
  try {
    return javaUri(text)
  } catch {
    return null
  }
}

/** JDK `URI.Parser` 的状态机。字段名、方法名、判定次序全部对齐，方便逐行比对。 */
class UriParser {
  private scheme: string | null = null
  private authority: string | null = null
  private host: string | null = null
  private path: string | null = null
  private readonly requireServerAuthority = false
  private ipv6byteCount = 0

  constructor(private readonly input: string) { }

  parse(): JavaUriParts {
    const n = this.input.length
    let p = this.scanStrErr(0, n, '/?#', ':')
    if (p >= 0 && this.at(p, n, ':')) {
      if (p === 0) this.failExpecting('scheme name', 0)
      this.checkChar(0, L_ALPHA, H_ALPHA, 'scheme name')
      this.checkChars(1, p, L_SCHEME, H_SCHEME, 'scheme name')
      this.scheme = this.input.slice(0, p)
      p += 1
      if (this.at(p, n, '/')) {
        p = this.parseHierarchical(p, n)
      } else {
        // opaque：scheme 后面不是 `/`，整段都是 schemeSpecificPart。
        const q = this.scanStr(p, n, '#')
        if (q <= p) this.failExpecting('scheme-specific part', p)
        this.checkChars(p, q, L_URIC, H_URIC, 'opaque part')
        p = q
      }
    } else {
      p = this.parseHierarchical(0, n)
    }
    if (this.at(p, n, '#')) {
      this.checkChars(p + 1, n, L_URIC, H_URIC, 'fragment')
      p = n
    }
    if (p < n) this.fail('end of URI', p)
    return {
      scheme: this.scheme,
      host: this.host,
      rawAuthority: this.authority,
      rawPath: this.path,
    }
  }

  // ---- 基础扫描 ----------------------------------------------------------

  private at(start: number, end: number, c: string): boolean {
    if (c.length === 1) return start < end && this.input[start] === c
    if (c.length > end - start) return false
    return this.input.startsWith(c, start)
  }

  /**
   * ⚠️ JDK 里 `scan(...)` 有**三个**重载，逐个对上才不会错位：
   *
   * | JDK 签名 | 返回值 | 本文件的对应 |
   * | --- | --- | --- |
   * | `scan(int, int, char)` | 吃掉一个字符 → `start + 1`，否则 `start` | {@link scanChar} |
   * | `scan(int, int, String stop)` | **第一个**落在 `stop` 里的字符的**下标**（找不到= `end`） | {@link scanStr} |
   * | `scan(int, int, String err, String stop)` | 先撞 `err` 返回 `-1`，再撞 `stop` 就停 | {@link scanStrErr} |
   *
   * 三个混用的后果都是**不报错但判错**，且症状各不相同（实测各踩过一次）：
   *
   * - 把 `parseHostname` 的 `scan(p, n, '.')`（单字符）写成串版：`p` 推不过那个点，
   *   `host` 停在第一个 label 之前 → `http://x.y/a` 被拒（`x/a` 却是好的）。
   * - 把端口的 `scan(p, n, "/")`（串版）写成单字符版：`p` 原地不动，
   *   紧接着的 `failExpecting("port number")` → **所有带端口**的地址被拒
   *   （`http://x:0/a` / `http://x:65535/a` 全错）。
   * - 把 IPv6 scope id 的 `scan(p, q, "%")`（串版）写成单字符版：拿到的是
   *   `'%' 的下标 + 1`，于是 `parseIPv6Reference` 的区间多带一个 `%`
   *   → `http://[::%25eth0]/a` 被拒。
   *
   * 三处都不是「读源码能读出来」的错，是用 jar 里的真实实现跑 475 + 366 条候选
   * 对拍时暴露出来的。
   */

  /**
   * `scan(start, end, c)`：**单字符**版本 —— `input[start] === c` 时返回 `start + 1`，
   * 否则返回 `start`。
   */
  private scanChar(start: number, end: number, c: string): number {
    return start < end && this.input[start] === c ? start + 1 : start
  }

  /** `scan(start, end, stop)`：停在 `stop` 里任一字符上，返回该下标。 */
  private scanStr(start: number, end: number, stop: string): number {
    let p = start
    while (p < end) {
      if (stop.includes(this.input[p] as string)) break
      p += 1
    }
    return p
  }

  /** `scan(start, end, err, stop)`：先遇 `err` 返回 `-1`，再遇 `stop` 就停。 */
  private scanStrErr(start: number, end: number, err: string, stop: string): number {
    let p = start
    while (p < end) {
      const c = this.input[p] as string
      if (err.includes(c)) return -1
      if (stop.includes(c)) break
      p += 1
    }
    return p
  }

  /** `scanEscape()`：`%XX` 或「可见非 US-ASCII」。返回新下标，扫不动返回原值。 */
  private scanEscape(start: number, n: number, first: string): number {
    if (first === '%') {
      if (
        start + 3 <= n
        && matchChar(this.input.charCodeAt(start + 1), L_HEX, H_HEX)
        && matchChar(this.input.charCodeAt(start + 2), L_HEX, H_HEX)
      ) {
        return start + 3
      }
      this.fail('Malformed escape pair', start)
    }
    // `c > 128` 是 JDK 原文（`U+0080` 不满足，所以它落在「非法」那一侧 —— 实测吻合）。
    if (first.charCodeAt(0) > 128 && !isSpaceChar(first) && !isIsoControl(first)) {
      return start + 1
    }
    return start
  }

  /** `scan(start, n, lowMask, highMask)`：按掩码扫，遇到转义/可打印非 ASCII 也放行。 */
  private scanMask(start: number, n: number, lowMask: bigint, highMask: bigint): number {
    let p = start
    while (p < n) {
      const c = this.input[p] as string
      if (matchChar(c.charCodeAt(0), lowMask, highMask)) {
        p += 1
        continue
      }
      if ((lowMask & L_ESCAPED) !== 0n) {
        const q = this.scanEscape(p, n, c)
        if (q > p) {
          p = q
          continue
        }
      }
      break
    }
    return p
  }

  private checkChars(start: number, end: number, lowMask: bigint, highMask: bigint, what: string): void {
    const p = this.scanMask(start, end, lowMask, highMask)
    if (p < end) this.fail(`Illegal character in ${what}`, p)
  }

  private checkChar(p: number, lowMask: bigint, highMask: bigint, what: string): void {
    this.checkChars(p, p + 1, lowMask, highMask, what)
  }

  // ---- 层级与 authority --------------------------------------------------

  private parseHierarchical(start: number, n: number): number {
    let p = start
    if (this.at(p, n, '/') && this.at(p + 1, n, '/')) {
      p += 2
      const q = this.scanStr(p, n, '/?#')
      if (q > p) {
        p = this.parseAuthority(p, q)
      } else if (q < n) {
        // DEVIATION（JDK 原文）：空 authority 后面跟非空 path / query / fragment 是合法的。
      } else {
        this.failExpecting('authority', p)
      }
    }
    let q = this.scanStr(p, n, '?#')
    this.checkChars(p, q, L_PATH, H_PATH, 'path')
    this.path = this.input.slice(p, q)
    p = q
    if (this.at(p, n, '?')) {
      p += 1
      q = this.scanStr(p, n, '#')
      this.checkChars(p, q, L_URIC, H_URIC, 'query')
      p = q
    }
    return p
  }

  private parseAuthority(start: number, n: number): number {
    const p = start
    let q = p
    let qreg = p

    const hasLiteralIpv6 = this.scanStr(p, n, ']') > p
    const serverChars = hasLiteralIpv6
      ? this.scanMask(p, n, L_SERVER_PERCENT, H_SERVER_PERCENT) === n
      : this.scanMask(p, n, L_SERVER, H_SERVER) === n
    qreg = this.scanMask(p, n, L_REG_NAME, H_REG_NAME)
    const regChars = qreg === n

    if (regChars && !serverChars) {
      this.authority = this.input.slice(p, n)
      return n
    }

    const skipParseException = !this.requireServerAuthority && regChars
    if (serverChars) {
      try {
        q = this.parseServer(p, n, skipParseException)
        if (q < n) {
          if (skipParseException) {
            this.host = null
            q = p
          } else {
            this.failExpecting('end of authority', q)
          }
        } else {
          this.authority = this.input.slice(p, n)
        }
      } catch (error) {
        if (!(error instanceof JavaUriSyntaxError)) throw error
        this.host = null
        if (this.requireServerAuthority) throw error
        q = p
      }
    }

    if (q < n) {
      if (regChars) {
        this.authority = this.input.slice(p, n)
      } else {
        this.fail('Illegal character in authority', hasLiteralIpv6 ? q : qreg)
      }
    }

    return n
  }

  private parseServer(start: number, n: number, skipParseException: boolean): number {
    let p = start
    let q

    // `[<userinfo>@]`：userinfo 只校验字符集，不收值。
    q = this.scanStrErr(p, n, '/?#', '@')
    if (q >= p && this.at(q, n, '@')) {
      this.checkChars(p, q, L_USERINFO, H_USERINFO, 'user info')
      p = q + 1
    }

    if (this.at(p, n, '[')) {
      p += 1
      q = this.scanStrErr(p, n, '/?#', ']')
      if (q > p && this.at(q, n, ']')) {
        const r = this.scanStr(p, q, '%')
        if (r > p) {
          this.parseIpv6Reference(p, r)
          if (r + 1 === q) this.fail('scope id expected')
          this.checkChars(r + 1, q, L_SCOPE_ID, H_SCOPE_ID, 'scope id')
        } else {
          this.parseIpv6Reference(p, q)
        }
        this.host = this.input.slice(p - 1, q + 1)
        p = q + 1
      } else {
        this.failExpecting('closing bracket for IPv6 address', q)
      }
    } else {
      q = this.parseIpv4Address(p, n)
      if (q <= p) q = this.parseHostname(p, n, skipParseException)
      p = q
    }

    if (this.at(p, n, ':')) {
      p += 1
      q = this.scanStr(p, n, '/')
      if (q > p) {
        this.checkChars(p, q, L_DIGIT, H_DIGIT, 'port number')
        // `Integer.parseInt` 的溢出在 JDK 里抛 `NumberFormatException` → `fail`。
        const port = Number(this.input.slice(p, q))
        if (!Number.isSafeInteger(port) || port > 2147483647) {
          this.fail('Malformed port number', p)
        }
        p = q
      }
    } else if (p < n && skipParseException) {
      return p
    }

    if (p < n) this.failExpecting('port number', p)
    return p
  }

  // ---- IPv4 --------------------------------------------------------------

  /** `scanByte()`：不超过 3 位有效数字（前导零不算）且值 ≤ 255。 */
  private scanByte(start: number, n: number): number {
    const p = start
    const q = this.scanMask(p, n, L_DIGIT, H_DIGIT)
    if (q <= p) return q
    let i = p
    let j
    while ((j = this.scanChar(i, q, '0')) > i) i = j
    const significantDigitsNum = q - i
    if (significantDigitsNum < 3) return q
    if (significantDigitsNum > 3) return p
    if (Number(this.input.slice(p, q)) > 255) return p
    return q
  }

  /** `scanIPv4Address()`：四段 `scanByte` 用 `.` 连起来；`strict=false` 允许后面还有东西。 */
  private scanIpv4Address(start: number, n: number, strict: boolean): number {
    let p = start
    let q
    const m = this.scanMask(p, n, L_DIGIT | L_DOT, H_DIGIT | H_DOT)
    if (m <= p || (strict && m !== n)) return -1
    for (; ;) {
      if ((q = this.scanByte(p, m)) <= p) break
      p = q
      if ((q = this.scanChar(p, m, '.')) <= p) break
      p = q
      if ((q = this.scanByte(p, m)) <= p) break
      p = q
      if ((q = this.scanChar(p, m, '.')) <= p) break
      p = q
      if ((q = this.scanByte(p, m)) <= p) break
      p = q
      if ((q = this.scanChar(p, m, '.')) <= p) break
      p = q
      if ((q = this.scanByte(p, m)) <= p) break
      p = q
      if (q < m) break
      return q
    }
    if (strict) this.fail('Malformed IPv4 address', q)
    return -1
  }

  private takeIpv4Address(start: number, n: number, expected: string): number {
    const p = this.scanIpv4Address(start, n, true)
    if (p <= start) this.failExpecting(expected, start)
    return p
  }

  private parseIpv4Address(start: number, n: number): number {
    let p: number
    try {
      p = this.scanIpv4Address(start, n, false)
    } catch {
      return -1
    }
    if (p === -1) return p
    if (p > start && p < n) {
      // 地址后面只能跟 `:`（端口）。
      if (this.input[p] !== ':') return -1
    }
    if (p > start) this.host = this.input.slice(start, p)
    return p
  }

  // ---- hostname ----------------------------------------------------------

  private parseHostname(start: number, n: number, skipParseException: boolean): number {
    let p = start
    let q
    let l = -1

    do {
      q = this.scanMask(p, n, L_ALPHANUM, H_ALPHANUM)
      if (q <= p) break
      l = p
      p = q
      q = this.scanMask(p, n, L_ALPHANUM | L_DASH, H_ALPHANUM | H_DASH)
      if (q > p) {
        if (this.input[q - 1] === '-') this.fail('Illegal character in hostname', q - 1)
        p = q
      }
      q = this.scanChar(p, n, '.')
      if (q <= p) break
      p = q
    } while (p < n)

    if (p < n && !this.at(p, n, ':')) {
      if (skipParseException) return p
      this.fail('Illegal character in hostname', p)
    }
    if (l < 0) this.failExpecting('hostname', start)

    // 最右侧 label 必须以字母开头（`1.2.3.4` 这种全数字的走 IPv4 那条分支）。
    if (l > start && !matchChar(this.input.charCodeAt(l), L_ALPHA, H_ALPHA)) {
      this.fail('Illegal character in hostname', l)
    }

    this.host = this.input.slice(start, p)
    return p
  }

  // ---- IPv6 --------------------------------------------------------------

  private parseIpv6Reference(start: number, n: number): number {
    let p = start
    let q
    let compressedZeros = false

    q = this.scanHexSeq(p, n)
    if (q > p) {
      p = q
      if (this.at(p, n, '::')) {
        compressedZeros = true
        p = this.scanHexPost(p + 2, n)
      } else if (this.at(p, n, ':')) {
        p = this.takeIpv4Address(p + 1, n, 'IPv4 address')
        this.ipv6byteCount += 4
      }
    } else if (this.at(p, n, '::')) {
      compressedZeros = true
      p = this.scanHexPost(p + 2, n)
    }
    if (p < n) this.fail('Malformed IPv6 address', start)
    if (this.ipv6byteCount > 16) this.fail('IPv6 address too long', start)
    if (!compressedZeros && this.ipv6byteCount < 16) this.fail('IPv6 address too short', start)
    if (compressedZeros && this.ipv6byteCount === 16) this.fail('Malformed IPv6 address', start)
    return p
  }

  private scanHexPost(start: number, n: number): number {
    let p = start
    let q
    if (p === n) return p
    q = this.scanHexSeq(p, n)
    if (q > p) {
      p = q
      if (this.at(p, n, ':')) {
        p += 1
        p = this.takeIpv4Address(p, n, 'hex digits or IPv4 address')
        this.ipv6byteCount += 4
      }
    } else {
      p = this.takeIpv4Address(p, n, 'hex digits or IPv4 address')
      this.ipv6byteCount += 4
    }
    return p
  }

  private scanHexSeq(start: number, n: number): number {
    let p = start
    let q
    q = this.scanMask(p, n, L_HEX, H_HEX)
    if (q <= p) return -1
    // 后面跟 `.` 说明是 IPv4 的开头，不是 hex 段。
    if (this.at(q, n, '.')) return -1
    if (q > p + 4) this.fail('IPv6 hexadecimal digit sequence too long', p)
    this.ipv6byteCount += 2
    p = q
    while (p < n) {
      if (!this.at(p, n, ':')) break
      if (this.at(p + 1, n, ':')) break
      p += 1
      q = this.scanMask(p, n, L_HEX, H_HEX)
      if (q <= p) this.failExpecting('digits for an IPv6 address', p)
      if (this.at(q, n, '.')) {
        p -= 1
        break
      }
      if (q > p + 4) this.fail('IPv6 hexadecimal digit sequence too long', p)
      this.ipv6byteCount += 2
      p = q
    }
    return p
  }

  // ---- 失败 --------------------------------------------------------------

  private fail(reason: string, at?: number): never {
    throw new JavaUriSyntaxError(this.input, reason, at ?? 0)
  }

  private failExpecting(expected: string, at: number): never {
    this.fail(`Expected ${expected}`, at)
  }
}

/**
 * `Character.isSpaceChar(c)`：类别是 **SPACE_SEPARATOR / LINE_SEPARATOR /
 * PARAGRAPH_SEPARATOR** 三个（`Zs` / `Zl` / `Zp`）。
 *
 * 与 JS 的 `/\s/` **不是一回事**，而差别正好落在本判据的实测值上：
 *
 * | 码位 | 类别 | `isSpaceChar` | JS `\s` |
 * | --- | --- | --- | --- |
 * | `U+00A0` / `U+1680` / `U+2000`–`U+200A` / `U+202F` / `U+205F` / `U+3000` | `Zs` | 真（拒） | 真 |
 * | `U+2028` / `U+2029` | `Zl` / `Zp` | 真（拒） | 真 |
 * | `U+200B`（零宽空格） | `Cf` | **假**（放行） | **假** |
 * | `U+FEFF`（BOM） | `Cf` | 假（放行） | 真 ← 分叉 |
 *
 * `U+FEFF` 这一格就是不能用 `\s` 的理由：它会**多拒**一个 JVM 放行的值。
 * 所以这里按类别逐个区间写，不借 `\s`。
 */
function isSpaceChar(c: string): boolean {
  const cp = c.charCodeAt(0)
  return (
    cp === 0x20
    // Zs
    || (cp >= 0x00a0 && cp <= 0x00a0)
    || (cp >= 0x1680 && cp <= 0x1680)
    || (cp >= 0x2000 && cp <= 0x200a)
    || (cp >= 0x202f && cp <= 0x202f)
    || (cp >= 0x205f && cp <= 0x205f)
    || (cp >= 0x3000 && cp <= 0x3000)
    // Zl / Zp
    || (cp >= 0x2028 && cp <= 0x2029)
  )
}

/**
 * `Character.isISOControl(c)`：`U+0000`–`U+001F` 与 `U+007F`–`U+009F`。
 *
 * 实测这一整段在路径里都被拒（`U+0080` 也在，因为它既不是 `isSpaceChar` 又
 * 不满足 `> 128` 那一条 —— 见 `scanEscape()`）。这里写出来是为了让
 * 「`U+0080` 为什么进不来」在代码里能读到，而不是靠推导。
 */
function isIsoControl(c: string): boolean {
  const cp = c.charCodeAt(0)
  return (cp >= 0 && cp <= 0x1f) || (cp >= 0x7f && cp <= 0x9f)
}

/**
 * Kotlin `AvatarReferenceKt.isValidAvatarUrlReference` 的同义物。
 *
 * 就是上面 `java.net.URI` 解析之后那两句判断，一字不多：
 *
 * ```kotlin
 * if (uri.isAbsolute) {
 *     URL_SCHEMES.contains(uri.scheme.lowercase(Locale.ROOT)) && !uri.host.isNullOrBlank()
 * } else {
 *     uri.rawAuthority == null && uri.rawPath.orEmpty().startsWith("/")
 * }
 * ```
 *
 * ## 两处容易写错的细节
 *
 * 1. **`isAbsolute` 只看有没有 `scheme`**（`URI.isAbsolute() = scheme != null`），
 *    与「有没有 host」无关。所以 `http:x`（不透明）也是 absolute，然后卡在
 *    `host == null` 上 —— 不是卡在「不是 http」上。
 * 2. **相对那一支判的是 `rawPath.startsWith("/")`**，不是 `path`。两者在含转义时
 *    不同（`path` 会解码），但首字符都是 `/`，所以在本判据上等价；写 `rawPath`
 *    是为了与 Kotlin 逐字对上。
 *
 * 实测（`:48099`，`avatar` 矩阵）：
 *
 * | 提交 | 结果 |
 * | --- | --- |
 * | `/a.png` / `/` / `///` / `/a//b` / `/A.PNG` / `/中` / `/a%41` | 通过 |
 * | `//` / `//a` / `//x_y` / `//?x` / `//1.2.3.4` | **拒**（`rawAuthority` 非 null） |
 * | `abc` / `a.png` / `x/y` / `./a` / `../a` / `.` / `~` | 拒（不以 `/` 开头） |
 * | `/a b` / `/a[]` / `/a^` / `/a\\` / `/a%` / `/a%zz` / `/a\u00a0b` | 拒（字符集） |
 * | `http://x` / `HTTPS://x.io/a` / `http://x:8080/a` / `http://user:pw@x/a` | 通过 |
 * | `http:/x` / `http:x` / `http://` / `http:///a` / `http://x:abc/` | 拒（host 空） |
 * | `http://x_y/a` / `http://-x/a` / `http://x` + `*` + `/a` / `http://1.2.3/a` | 拒（host 解析不成） |
 * | `ftp://x` / `mailto:a@b.c` / `file:///a` / `javascript:alert(1)` | 拒（scheme 不在白名单） |
 */
export function isValidAvatarUrlReference(value: string): boolean {
  const uri = parseJavaUri(value)
  if (uri === null) return false
  if (uri.scheme !== null) {
    const scheme = uri.scheme.toLowerCase()
    if (scheme !== 'http' && scheme !== 'https') return false
    // `isBlank()`：null 或全空白都算空（`host` 里出现空白本就解析不进来，
    // 但 `\u00a0` 这类在 host 位置会让 URI 判 host 为 null —— 两条都要留）。
    return uri.host !== null && uri.host.trim().length > 0 && !/^[\s\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+$/.test(uri.host)
  }
  return uri.rawAuthority === null && (uri.rawPath ?? '').startsWith('/')
}
