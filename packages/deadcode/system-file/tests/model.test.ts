/**
 * `model/` 与 `parameters.ts` 的纯函数契约：MIME 表、`Content-Disposition` 引号规则、
 * 入参三套判据、进度快照的取整与字符串化。
 *
 * 这些函数不碰库、不碰请求，所以这一份是**最快的哨兵**：改一个常量或一条正则，
 * 它立刻红，而不用等 sql.js 起库。所有期望值都来自 182 上的实测快照
 * （`/root/wt-probe/f14.py`~`f19.py`），不是「看起来合理」。
 */
import { describe, expect, test } from 'bun:test'
import { isPlatformError } from '@zjarlin/platform-http-contract/shared'
import {
  DEFAULT_CONTENT_TYPE,
  MAX_FILE_SIZE_BYTES,
  addStagedFileBytes,
  completeFileName,
  contentDispositionOf,
  fileUploadProgressOutput,
  guessContentTypeOf,
  isTerminalStatus,
  lenientBooleanOf,
  optionalTextOf,
  requireUploadId,
  requiredLongOf,
  requiredTextOf,
  resolveContentType,
  sha256Hex,
  storedContentTypeOf,
  strictBooleanOf,
  uploadProgressTtlMillis,
  validateFileContentLength,
} from '../backend/index.ts'

/** 跑一次并取平台错误的 `{kind, message}`。 */
function platformFailure(run: () => unknown): { readonly kind: string; readonly message: string } {
  try {
    run()
  } catch (error) {
    if (!isPlatformError(error)) {
      throw new Error(`期待平台错误，实际是：${String(error)}`)
    }
    return { kind: error.kind, message: error.message }
  }
  throw new Error('期待抛错，但没有')
}

describe('按扩展名猜 MIME（`f17.py` 实测口径）', () => {
  test('94 项实测命中的代表值，含三条「凭印象一定写错」的', () => {
    // 这三条是这张表存在的理由：JDK 的 `MimeTable` 没有可移植规格。
    expect(guessContentTypeOf('a.sh')).toBe('application/x-shar')
    expect(guessContentTypeOf('a.md')).toBe('text/markdown')
    expect(guessContentTypeOf('a.avi')).toBe('application/x-troff-msvideo')
    // 常见业务类型
    expect(guessContentTypeOf('a.txt')).toBe('text/plain')
    expect(guessContentTypeOf('a.json')).toBe('application/json')
    expect(guessContentTypeOf('a.png')).toBe('image/png')
    expect(guessContentTypeOf('a.docx')).toBe(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    )
    expect(guessContentTypeOf('a.wasm')).toBe('application/wasm')
    expect(guessContentTypeOf('a.csv')).toBe('text/csv')
  })

  test('不在表里的六个：`ico` / `mjs` / `yaml` / `woff` / `apk` / `exe`', () => {
    // JDK 的 `MimeTable` 里真的没有它们（`f14.py` 332 个扩展名里测出来的），
    // 「补上」就等于与 JVM 分叉 —— 落库的 `type` 会从 octet-stream 变成 image/x-icon。
    for (const extension of ['ico', 'mjs', 'yaml', 'woff', 'apk', 'exe']) {
      expect(guessContentTypeOf(`a.${extension}`)).toBeNull()
    }
  })

  test('大小写不敏感，只取最后一个点之后', () => {
    expect(guessContentTypeOf('A.TXT')).toBe('text/plain')
    expect(guessContentTypeOf('a.Txt')).toBe('text/plain')
    expect(guessContentTypeOf('foo.tar.gz')).toBe('application/gzip')
    expect(guessContentTypeOf('.txt')).toBe('text/plain')
    expect(guessContentTypeOf('a/b.txt')).toBe('text/plain')
  })

  test('尾随空格**不** trim：`x.txt ` 是 octet-stream', () => {
    // 这条是 `resolveContentType()` 刻意不 trim `name` 的唯一理由。
    expect(guessContentTypeOf('x.txt ')).toBeNull()
    expect(resolveContentType(null, 'x.txt ')).toBe(DEFAULT_CONTENT_TYPE)
    // 对照：`normalizeFileName()` 会把同一个名字 trim 成 `x.txt` 落库。
    expect(guessContentTypeOf('x.txt')).toBe('text/plain')
  })

  test('没有点、点在末尾、只有点，都是 `null`（兜底归调用方）', () => {
    expect(guessContentTypeOf('noext')).toBeNull()
    expect(guessContentTypeOf('a.')).toBeNull()
    expect(guessContentTypeOf('')).toBeNull()
  })
})

describe('`resolveContentType()`：显式 → 猜 → 兜底', () => {
  test('显式类型优先，且要 trim；名字不 trim', () => {
    expect(resolveContentType(' text/plain ', 'a.png')).toBe('text/plain')
    expect(resolveContentType('', 'a.png')).toBe('image/png')
    expect(resolveContentType('   ', 'a.png')).toBe('image/png')
    expect(resolveContentType(null, 'a.png')).toBe('image/png')
    expect(resolveContentType(undefined, null)).toBe(DEFAULT_CONTENT_TYPE)
  })
})

describe('`completeFileName()`：七个补全规则', () => {
  test('没有扩展名时按 MIME 补（`f16.py`：`no-ext` + text/plain → `no-ext.txt`）', () => {
    expect(completeFileName('no-ext', 'text/plain')).toBe('no-ext.txt')
    expect(completeFileName('no-ext', 'image/png')).toBe('no-ext.png')
    expect(completeFileName('no-ext', 'application/pdf')).toBe('no-ext.pdf')
  })

  test('已有非空扩展名时原样返回，不会被追加第二个后缀', () => {
    expect(completeFileName('a.bin', 'text/plain')).toBe('a.bin')
    expect(completeFileName('a.tar.gz', 'application/gzip')).toBe('a.tar.gz')
  })

  test('表外的 MIME 不补；空扩展名（`foo.`）算没有扩展名', () => {
    // 只有 `MIME_EXTENSIONS` 那七项会补：`audio/aac` 不在里面，所以不动。
    expect(completeFileName('no-ext', 'audio/aac')).toBe('no-ext')
    // Kotlin `substringAfterLast('.', "").isNotBlank()` 对 `foo.` 是 false → 追加。
    expect(completeFileName('foo.', 'image/png')).toBe('foo..png')
  })
})

describe('`storedContentTypeOf()`：落库类型 → 响应头（`f16.py`）', () => {
  test('缺失与非法串都回落 `application/octet-stream` + attachment', () => {
    for (const type of [null, undefined, '', 'not-a-mime', 'a/b/c', ' text ']) {
      expect(storedContentTypeOf(type)).toEqual({
        header: DEFAULT_CONTENT_TYPE,
        disposition: 'attachment',
      })
    }
  })

  test('合法串**原样回显**（大小写与参数都不动），处置只看 type/subtype', () => {
    // JVM 用 `ContentType.parse()` 的 `toString()`，它保留原始大小写与参数。
    expect(storedContentTypeOf('TEXT/HTML')).toEqual({
      header: 'TEXT/HTML',
      disposition: 'attachment',
    })
    expect(storedContentTypeOf('image/png; charset=utf-8')).toEqual({
      header: 'image/png; charset=utf-8',
      disposition: 'inline',
    })
    expect(storedContentTypeOf('IMAGE/PNG')).toEqual({ header: 'IMAGE/PNG', disposition: 'inline' })
  })

  test('白名单里 inline，其余一律 attachment（`html` / `svg` 必须在外面）', () => {
    expect(storedContentTypeOf('image/jpeg').disposition).toBe('inline')
    expect(storedContentTypeOf('video/mp4').disposition).toBe('inline')
    expect(storedContentTypeOf('audio/mpeg').disposition).toBe('inline')
    // 这两条是同源 XSS 的入口，`f16.py` 实测都是 attachment。
    expect(storedContentTypeOf('text/html').disposition).toBe('attachment')
    expect(storedContentTypeOf('image/svg+xml').disposition).toBe('attachment')
    expect(storedContentTypeOf('text/plain').disposition).toBe('attachment')
    expect(storedContentTypeOf('application/json').disposition).toBe('attachment')
  })
})

describe('`contentDispositionOf()`：先判引号、再转义（`f16.py`）', () => {
  test('五条实测逐字对齐', () => {
    expect(contentDispositionOf('attachment', 'a.txt')).toBe('attachment; filename=a.txt')
    expect(contentDispositionOf('attachment', 'with space.txt'))
      .toBe('attachment; filename="with space.txt"')
    expect(contentDispositionOf('attachment', 'quote".txt'))
      .toBe('attachment; filename="quote\\".txt"')
    // 非 ASCII 一律 `?`（HTTP 头是 latin-1），而**引号判定看的是原始串** ——
    // 所以这里没有引号：转义后出现的 `?` 不参与判定。
    expect(contentDispositionOf('attachment', '中文名字.txt'))
      .toBe('attachment; filename=????.txt')
    expect(contentDispositionOf('inline', '中文 空格.png'))
      .toBe('inline; filename="?? ??.png"')
  })
})

describe('查询串的三套判据', () => {
  const query = (raw: string): URLSearchParams => new URLSearchParams(raw)

  test('`requiredTextOf`：缺键 400、空串合法、重复键 400', () => {
    expect(platformFailure(() => requiredTextOf(query(''), 'name')))
      .toEqual({ kind: 'validation', message: '请求参数 name 不能为空' })
    // `?name=` 是**合法**的：键出现了，值空着由下游决定（文件名退化成 uuid）。
    expect(requiredTextOf(query('name='), 'name')).toBe('')
    expect(platformFailure(() => requiredTextOf(query('name=a&name=b'), 'name')))
      .toEqual({ kind: 'validation', message: '请求参数 name 格式错误' })
  })

  test('`optionalTextOf`：缺键 null、空串是空串、重复键仍是 400', () => {
    expect(optionalTextOf(query(''), 'directory')).toBeNull()
    expect(optionalTextOf(query('directory='), 'directory')).toBe('')
    expect(platformFailure(() => optionalTextOf(query('directory=a&directory=b'), 'directory')))
      .toEqual({ kind: 'validation', message: '请求参数 directory 格式错误' })
  })

  test('`requiredLongOf`：int64 判据，越 int32 仍合法', () => {
    expect(requiredLongOf(query('size=5'), 'size')).toBe(5n)
    expect(platformFailure(() => requiredLongOf(query('size='), 'size')))
      .toEqual({ kind: 'validation', message: '请求参数 size 格式错误' })
    expect(platformFailure(() => requiredLongOf(query('size=abc'), 'size')))
      .toEqual({ kind: 'validation', message: '请求参数 size 格式错误' })
    // 越 int64 才是「格式错误」；2147483648 只是「太大」，交给 validateFileContentLength。
    expect(platformFailure(() => requiredLongOf(query('size=9223372036854775808'), 'size')))
      .toEqual({ kind: 'validation', message: '请求参数 size 格式错误' })
    expect(requiredLongOf(query('size=2147483648'), 'size')).toBe(2147483648n)
    // `+` 在查询串里是**空格的编码**，不是正号：字面量 `?size=+7` 解出来是 `" 7"`，
    // 两端都过不了 `toLongOrNull` / `BigInt`，所以这里必须也是 400。
    // 要传正号得写 `%2B7`（解出来才是 `"+7"`）。
    expect(platformFailure(() => requiredLongOf(query('size=+7'), 'size')))
      .toEqual({ kind: 'validation', message: '请求参数 size 格式错误' })
    expect(requiredLongOf(query('size=%2B7'), 'size')).toBe(7n)
    expect(requiredLongOf(query('size=-7'), 'size')).toBe(-7n)
  })

  test('两个布尔入口的严格度**故意不同**（`f9.py` vs `f12.py`）', () => {
    // 查询串：只认 `true`，其余一律假 —— `?keepOriginalName=maybe` 是正常上传。
    expect(lenientBooleanOf('true')).toBe(true)
    expect(lenientBooleanOf('TRUE')).toBe(false)
    expect(lenientBooleanOf('maybe')).toBe(false)
    expect(lenientBooleanOf(null)).toBe(false)
    // 表单字段：`trim()` 之后空 → 取默认；否则必须**逐字**是小写 true/false。
    // 依据是 Kotlin `strictBoolean()` 的两步：`this?.trim()?.takeIf(String::isNotEmpty)`
    // 再 `toBooleanStrictOrNull()` —— 后者大小写敏感，所以 `' TRUE '` 也是 400。
    expect(strictBooleanOf(null, 'keepOriginalName', false)).toBe(false)
    expect(strictBooleanOf(undefined, 'keepOriginalName', true)).toBe(true)
    expect(strictBooleanOf('', 'keepOriginalName', true)).toBe(true)
    expect(strictBooleanOf('   ', 'keepOriginalName', true)).toBe(true)
    expect(strictBooleanOf(' true ', 'keepOriginalName', false)).toBe(true)
    expect(strictBooleanOf(' false ', 'keepOriginalName', true)).toBe(false)
    for (const bad of [' maybe ', 'TRUE', '1', 'yes']) {
      expect(platformFailure(() => strictBooleanOf(bad, 'keepOriginalName', false))).toEqual({
        kind: 'validation',
        message: '请求参数 keepOriginalName 必须是 true 或 false',
      })
    }
  })
})

describe('大小校验与批量累计', () => {
  test('`validateFileContentLength`：先「不能为空」再「不能超过」', () => {
    expect(MAX_FILE_SIZE_BYTES).toBe(2_147_483_647)
    for (const size of [0, -1, 0n]) {
      expect(platformFailure(() => validateFileContentLength(size)))
        .toEqual({ kind: 'validation', message: '文件内容不能为空' })
    }
    expect(platformFailure(() => validateFileContentLength(MAX_FILE_SIZE_BYTES + 1))).toEqual({
      kind: 'validation',
      message: '文件大小不能超过 2147483647 字节',
    })
    expect(() => validateFileContentLength(MAX_FILE_SIZE_BYTES)).not.toThrow()
    expect(() => validateFileContentLength(1)).not.toThrow()
  })

  test('`addStagedFileBytes` 的文案是「总大小」，与单文件那条不同', () => {
    expect(addStagedFileBytes(0, 5)).toBe(5)
    expect(platformFailure(() => addStagedFileBytes(MAX_FILE_SIZE_BYTES, 1))).toEqual({
      kind: 'validation',
      message: '上传文件总大小不能超过 2147483647 字节',
    })
    // 负数不是用户输入，是内部缺陷：抛普通 Error，不套 400 文案。
    expect(() => addStagedFileBytes(-1, 1)).toThrow('文件大小不能为负数')
  })
})

describe('进度快照的取整与字符串化', () => {
  test('`percent` 是整数除（99.5% 显示 99，不是 100）', () => {
    expect(fileUploadProgressOutput({
      uploadId: 'u', status: 'UPLOADING', totalBytes: 200, uploadedBytes: 199,
      fileId: null, errorMessage: null, updateTime: 1,
    }).percent).toBe(99)
    expect(fileUploadProgressOutput({
      uploadId: 'u', status: 'UPLOADING', totalBytes: 20, uploadedBytes: 5,
      fileId: null, errorMessage: null, updateTime: 1,
    }).percent).toBe(25)
  })

  test('夹到 [0, 100]；`totalBytes` 为 0 时百分比是 0', () => {
    const percentOf = (totalBytes: number, uploadedBytes: number): number => fileUploadProgressOutput({
      uploadId: 'u', status: 'UPLOADING', totalBytes, uploadedBytes,
      fileId: null, errorMessage: null, updateTime: 1,
    }).percent
    expect(percentOf(0, 0)).toBe(0)
    expect(percentOf(-5, 3)).toBe(0)
    expect(percentOf(10, 999)).toBe(100)
  })

  test('三个 Long 字段是字符串，`percent` 是数字（`f8.py` 的 JSON 形状）', () => {
    expect(fileUploadProgressOutput({
      uploadId: 'probe-1', status: 'WAITING', totalBytes: 0, uploadedBytes: 0,
      fileId: null, errorMessage: null, updateTime: 1795559539625,
    })).toEqual({
      uploadId: 'probe-1',
      status: 'WAITING',
      totalBytes: '0',
      uploadedBytes: '0',
      percent: 0,
      fileId: null,
      errorMessage: null,
      updateTime: '1795559539625',
    })
  })

  test('`requireUploadId` 的空串文案没有「请求参数」前缀', () => {
    expect(requireUploadId(' probe-1 ')).toBe('probe-1')
    expect(platformFailure(() => requireUploadId('   ')))
      .toEqual({ kind: 'validation', message: 'uploadId 不能为空' })
  })

  test('终态只有两个；TTL 是 3600 秒', () => {
    expect(isTerminalStatus('COMPLETED')).toBe(true)
    expect(isTerminalStatus('FAILED')).toBe(true)
    expect(isTerminalStatus('UPLOADING')).toBe(false)
    expect(isTerminalStatus('WAITING')).toBe(false)
    expect(uploadProgressTtlMillis()).toBe(3_600_000)
  })
})

describe('摘要', () => {
  test('两个外部常量：空串与 `hello`', async () => {
    // 用 RFC 里的已知值当断言，别用同一个函数算出来的值自证。
    expect(await sha256Hex(new Uint8Array()))
      .toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
    expect(await sha256Hex(new TextEncoder().encode('hello')))
      .toBe('2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824')
  })

  test('二进制字节不被当成文本处理（`0x00` / `0xff` / 高位字节）', async () => {
    // 这三位是「走 text() 就有损」的证据：`0xff` 在 UTF-8 里不是合法单字节。
    const bytes = Uint8Array.of(0x00, 0xff, 0x10, 0x89)
    expect(await sha256Hex(bytes)).toMatch(/^[0-9a-f]{64}$/)
    expect(await sha256Hex(bytes)).not.toBe(
      await sha256Hex(new TextEncoder().encode(new TextDecoder().decode(bytes))),
    )
  })
})
