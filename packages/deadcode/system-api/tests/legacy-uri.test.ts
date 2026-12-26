import { describe, expect, test } from 'bun:test'
import {
  isValidAvatarUrlReference,
  javaUri,
  JavaUriSyntaxError,
  parseJavaUri,
} from '../backend/legacy-uri.ts'

/**
 * `java.net.URI` 的移植与 avatar 判据。
 *
 * ## 这些期望值是怎么来的
 *
 * 不是「按 RFC 推导」也不是「按 `new URL` 猜」，是拿 jar 里**真实的**
 * `site.addzero.biz.system.user.AvatarReferenceKt.isValidAvatarUrlReference`
 * 跑出来的：
 *
 * ```bash
 * # 候选 → base64 每行一条 → 真实 Kotlin 实现 → 逐条比对
 * java -cp .:user-jvm.jar:kotlin-stdlib.jar Real cands.txt > real.txt
 * bun /tmp/uricmp.ts cands.txt ts.txt
 * diff real.txt ts.txt     # 0 行
 * ```
 *
 * 三套候选合计 **4843 条**（475 结构化 + 368 边界 + 4000 随机模糊）全部逐条相同。
 * 下面只挑有代表性的写进用例 —— 把 4843 条都写进来会让「哪一条是重点」消失，
 * 而回归价值主要来自那几个**类别**：
 *
 * | 类别 | 例子 | 为什么值得单列 |
 * | --- | --- | --- |
 * | `URI` 与 `URL` 分叉 | `http:/x` / `//x` / `http://x:abc/` | `new URL` 全放行 |
 * | IPv4 的「三段数字必是坏地址」 | `http://1.2.3/a` | 直觉会以为「不是 IPv4 就当 hostname」 |
 * | host 的字符集 | `http://x_y/a` / `http://x` 加 `*` 再 `/a` | `new URL` 放行下划线 |
 * | 路径里的非法字符 | `[]` / `^` / 反引号 / 双引号 | 与 URL 的差别在 `[]` 与 `^` |
 * | 坏转义 | `/a%` / `/a%zz` / `/%4` | `new URL` **不校验**转义 |
 * | 非 ASCII 空白 | `/\u00a0/` 拒、`/\u200b/` 放行 | 与 JS `\s` **不同**（`\uFEFF`） |
 * | 端口 | `:65536` 通过、`:2147483648` 拒 | `URI` 只校验是数字且不溢出 int |
 * | 相对与绝对的分界 | `abc` 拒、`/abc` 通过 | `isAbsolute` 只看有没有 scheme |
 */

describe('java.net.URI 移植：解析成功的形状', () => {
  test('绝对地址：scheme / host / authority / path 四个取值', () => {
    expect(javaUri('http://x/a')).toEqual({
      scheme: 'http',
      host: 'x',
      rawAuthority: 'x',
      rawPath: '/a',
    })
    // 大小写原样保留（Kotlin 侧才 `lowercase()`）。
    expect(javaUri('HTTPS://X.io/A')).toEqual({
      scheme: 'HTTPS',
      host: 'X.io',
      rawAuthority: 'X.io',
      rawPath: '/A',
    })
    // 端口不进 host，也不进 authority 之外的任何地方。
    expect(javaUri('http://x:8080/a')).toEqual({
      scheme: 'http',
      host: 'x',
      rawAuthority: 'x:8080',
      rawPath: '/a',
    })
    // userinfo 归 authority，host 只有主机名。
    expect(javaUri('http://user:pw@x/a')).toEqual({
      scheme: 'http',
      host: 'x',
      rawAuthority: 'user:pw@x',
      rawPath: '/a',
    })
  })

  test('相对地址：scheme 与 authority 都是 null', () => {
    expect(javaUri('/a.png')).toEqual({
      scheme: null,
      host: null,
      rawAuthority: null,
      rawPath: '/a.png',
    })
    expect(javaUri('')).toEqual({ scheme: null, host: null, rawAuthority: null, rawPath: '' })
    expect(javaUri('?q')).toEqual({ scheme: null, host: null, rawAuthority: null, rawPath: '' })
    expect(javaUri('#f')).toEqual({ scheme: null, host: null, rawAuthority: null, rawPath: '' })
  })

  test('IPv4 与 IPv6 的 host 形态', () => {
    expect(javaUri('http://1.2.3.4/a').host).toBe('1.2.3.4')
    // 前导零可以（`scanByte` 只数有效位）。
    expect(javaUri('http://01.2.3.4/a').host).toBe('01.2.3.4')
    // IPv6 的 host 带方括号（`substring(p-1, q+1)`）。
    expect(javaUri('http://[::1]/a').host).toBe('[::1]')
    expect(javaUri('http://[1:2:3:4:5:6:7:8]/a').host).toBe('[1:2:3:4:5:6:7:8]')
  })

  test('协议相对的 //x：authority 有值、scheme 为 null', () => {
    expect(javaUri('//a')).toEqual({ scheme: null, host: 'a', rawAuthority: 'a', rawPath: '' })
  })
})

describe('java.net.URI 移植：解析失败的形状', () => {
  /**
   * 失败的判据是「抛不抛」，不是「抛的哪一句」—— 那几句是 JDK 的英文诊断文案，
   * Kotlin 侧被 `runCatching { }.getOrNull()` 吞掉了，任何调用方都看不到。
   * 所以这里只断言**成败**与「是不是那个异常类型」。
   */
  const rejected = [
    // 字符集：这些都**不在** path 允许的字符里
    '/a b', '/a[]', '/a^', '/a`', '/a"', '/a\\', '/a\tb', '/a\rb',
    // 坏转义：`%` 后面必须跟两位十六进制
    '/a%', '/a%zz', '/%4', '/a?%zz', '/a#%zz',
    // authority 结构
    '//', '://', 'http://', 'https://', 'http://[::1',
    // 不透明部分不能为空（`http:` 的 schemeSpecificPart 一个字都没有）
    'http:',
    // IPv6 段数不对 / 过长
    'http://[1:2:3:4:5:6:7:8:9]/a', 'http://[:]/a',
    // 端口只允许数字，且要装进 int —— 注意这两条**不抛**（见下面那条用例）

    // host 的非法字符，且 reg-name 也不接受
    'http://x y/a', 'http:// x/a',
  ]
  test('逐条都抛 JavaUriSyntaxError', () => {
    for (const value of rejected) {
      expect({ value, threw: thrownOf(value) }).toEqual({ value, threw: true })
    }
  })

  test('parseJavaUri 把失败折成 null（对齐 runCatching().getOrNull()）', () => {
    for (const value of rejected) {
      expect({ value, parsed: parseJavaUri(value) }).toEqual({ value, parsed: null })
    }
  })

  /**
   * **解析成功但 `host` 为 null** 的那一族 —— 与「解析失败」是两件事，但 avatar 判据
   * 把两者都归成「拒」，所以很容易混。实测（JDK 源码 `parseAuthority()`）：
   *
   * 一个 authority 如果**不是**合法的 server-based 形式，JDK 会退回去当
   * **registry-based**（`reg_name`）处理 —— 此时 `authority` 有值、`host` 保持 null，
   * 解析**不报错**。`http://1.2.3/a` 就是这一支：三段纯数字不构成合法 IPv4，
   * 而「最右 label 必须以字母开头」又挡住它当 hostname，于是落到 reg_name。
   *
   * 所以 avatar 判据里 `!uri.host.isNullOrBlank()` 那一条**必须存在** ——
   * 只判「解析成功了没」会把 `http://1.2.3/a` 放行。
   */
  test('解析成功但 host 为 null（registry-based authority）', () => {
    for (const value of [
      'http://1.2.3/a',
      'http://1.2.3.4.5/a',
      'http://1..2.3/a',
      'http://1.2.3.256/a',
      'http://x_y/a',
      'http://-x/a',
      'http://x:abc/',
      'http://x:2147483648/a',
      'http:///a',
      'http:/x',
    ]) {
      expect({ value, parsed: parseJavaUri(value) })
        .toEqual({
          value,
          parsed: expect.objectContaining({ scheme: 'http', host: null }),
        })
    }
  })

  test('异常带上原文、原因与位置', () => {
    try {
      javaUri('/a%zz')
      throw new Error('期望抛错')
    } catch (error) {
      expect(error).toBeInstanceOf(JavaUriSyntaxError)
      expect(error).toMatchObject({ input: '/a%zz', reason: 'Malformed escape pair', at: 2 })
    }
  })
})

function thrownOf(value: string): boolean {
  try {
    javaUri(value)
    return false
  } catch (error) {
    return error instanceof JavaUriSyntaxError
  }
}

describe('avatar 判据：绝对地址只认 http(s) 且有 host', () => {
  test('通过的形状', () => {
    for (const value of [
      'http://x',
      'https://x.io/a',
      'HTTPS://x.io/a',
      'HtTpS://X/A',
      'http://x:8080/a',
      'http://user:pw@x/a',
      'http://1.2.3.4/a',
      'http://[::1]/a',
      'http://x?b',
      'http://x#f',
      // 端口：只校验是数字且不溢出 int，65536 / 2147483647 都通过（**不是**「端口范围」）
      'http://x:0/a',
      'http://x:65536/a',
      'http://x:2147483647/a',
      'http://x:00001/a',
    ]) {
      expect({ value, ok: isValidAvatarUrlReference(value) }).toEqual({ value, ok: true })
    }
  })

  test('拒的形状：host 解析不成（`new URL` 会放行这些）', () => {
    for (const value of [
      'http:/x', // URL 会补 `//`
      'http:x', // 不透明，host 是 null
      'http://x:abc/', // 端口不是数字
      'http://x:2147483648/a', // 端口溢出 int
      'http://x_y/a', // 下划线不在 hostname 字符集里
      'http://-x/a', // label 不能以 `-` 结尾
      'http://x*/a',
      'http://1.2.3/a', // 三段数字
      'http://x..y/a',
      'http:///a', // 空 authority 后跟 path → host 仍是 null
      'http://x%C3%A9/a', // 主机名不接受百分号转义（不像 path）
      'http://é.com/a', // 主机名不接受非 ASCII
    ]) {
      expect({ value, ok: isValidAvatarUrlReference(value) }).toEqual({ value, ok: false })
    }
  })

  test('scheme 白名单：只有 http / https（大小写不敏感）', () => {
    for (const value of [
      'ftp://x',
      'mailto:a@b.c',
      'file:///a',
      'data:text/plain,x',
      'javascript:alert(1)',
      'tel:+123',
      'urn:isbn:123',
      'a:b',
    ]) {
      expect({ value, ok: isValidAvatarUrlReference(value) }).toEqual({ value, ok: false })
    }
  })
})

describe('avatar 判据：相对地址只认 `/` 开头且没有 authority', () => {
  test('通过的形状', () => {
    for (const value of [
      '/', '/a', '/a.png', '/A.PNG', '/a/b', '/a//b', '/a/../b', '/.', '/..', '/:a', '/@a',
      '/a:b', '/a@b', "/a'b", '/a(b)', '/a*b', '/a+b', '/a,b', '/a;b', '/a=b', '/a&b', '/a$b',
      '/a!b', '/a~b', '/a:8080-ish', '/a%41', '/~a', '/中', '/a中b', '/a\u200bb', '/a\ufeffb',
      '/?a', '/#a', '/?a#b', '/a?b#c', '/a?b/c', '/a#b/c',
    ]) {
      expect({ value, ok: isValidAvatarUrlReference(value) }).toEqual({ value, ok: true })
    }
  })

  test('拒的形状：不以 `/` 开头，或者有 authority', () => {
    for (const value of [
      // 有 authority（`rawAuthority != null`）
      '//', '//a', '//a/b', '//a//b', '//x_y', '//1.2.3.4', '//?x', '//#x', '//中',
      // 不以 `/` 开头（`rawPath` 不以 `/` 起，或整段不是 URI 的相对形态）
      'abc', 'a.png', 'x/y', 'a/b', './a', '../a', '.', '..', '~', 'a:b', 'a@b', 'a//b',
      'x', '?x', '#x', 'a?x', 'a#x', '?', '#', ':', '_/a', 'A/B',
    ]) {
      expect({ value, ok: isValidAvatarUrlReference(value) }).toEqual({ value, ok: false })
    }
  })

  test('`///` 与 `///a` 通过：空 authority 后面还有 path', () => {
    // JDK 的 DEVIATION：`file:///foo/bar` 要能解析。`///a` 的 authority 解析成
    // null（空段被跳过），path 是 `/a` —— 两个条件都满足。
    expect(isValidAvatarUrlReference('///')).toBe(true)
    expect(isValidAvatarUrlReference('///a')).toBe(true)
    expect(isValidAvatarUrlReference('////')).toBe(true)
  })
})

describe('avatar 判据：字符集与空白（JS `\\s` 在这里会答错）', () => {
  /**
   * `URI.scanEscape()` 放行「`> 128` 且不是 `isSpaceChar`、不是 `isISOControl`」的字符。
   *
   * 两处与 JS 直觉相反，都实测过：
   *
   * 1. **`U+0080`–`U+009F` 被拒**：它们不 `> 128`（`0x80` 不大于 `128`），
   *    虽然也不满足 `isISOControl` 那一支之外的条件 —— 恰好落在两不管上。
   * 2. **`U+FEFF` 放行**，而 JS 的 `\s` 认它。用 `/\s/` 会**多拒**一个 JVM 放行的值。
   *
   * `U+200B`（零宽空格）在两边都算「不是空白」，放行。
   */
  test('放行：非 ASCII 且不是空白的可见字符', () => {
    for (const cp of [0x00a1, 0x00e9, 0x0100, 0x4e2d, 0x200b, 0xfeff, 0x1f600]) {
      const value = `/a${String.fromCodePoint(cp)}b`
      expect({ cp: cp.toString(16), ok: isValidAvatarUrlReference(value) })
        .toEqual({ cp: cp.toString(16), ok: true })
    }
  })

  test('拒：各类空白、控制字符、U+0080–U+009F', () => {
    for (const cp of [
      0x00a0, 0x1680, 0x2000, 0x2007, 0x200a, 0x2028, 0x2029, 0x202f, 0x205f, 0x3000,
      0x0000, 0x0009, 0x001f, 0x007f, 0x0080, 0x009f,
    ]) {
      const value = `/a${String.fromCodePoint(cp)}b`
      expect({ cp: cp.toString(16), ok: isValidAvatarUrlReference(value) })
        .toEqual({ cp: cp.toString(16), ok: false })
    }
  })

  test('单独一个空白码位当整条路径时：`/` 之后没有内容也算通过', () => {
    // `/` 后面接一个空白：空白会被 `scan` 拦下 → 解析失败 → 拒。
    expect(isValidAvatarUrlReference('/\u00a0')).toBe(false)
    // 但 `/` 单独就是通过的（path 恰是 `/`）。
    expect(isValidAvatarUrlReference('/')).toBe(true)
  })
})
