/**
 * `/infra/file/content/{id}` 的响应构造：条件请求（304）、单段 Range（206）、
 * 越界 Range（416）、多段 Range（`multipart/byteranges`）、安全响应头。
 *
 * 对应 Kotlin `StoredFileContent.kt`（140 行）—— 那边靠 Ktor 的
 * `OutgoingContent.ReadChannelContent` + `versions`，条件判定与 Range 切分由
 * `ConditionalHeaders` / `PartialContent` 两个插件做；本仓没有那两个插件
 * （Elysia 的响应就是 `Response`），所以这一层的语义**全部实测下沉到这里**。
 *
 * ## 逐条实测（`/root/wt-probe/f15.py`、`f16.py`、`f18.py`、`f19.py`）
 *
 * HEAD 与 GET 同一条端点，实测的响应矩阵如下（20 字节文件，`cond.bin`）：
 *
 * | 请求 | 状态 | 关键头 |
 * | --- | --- | --- |
 * | `GET` | 200 | `ETag` / `Last-Modified` / `Accept-Ranges: bytes` / `Content-Length: 20` |
 * | `HEAD` | 200 | 同上，无体 |
 * | `GET` + `If-None-Match: <etag>` | 304 | 保留 `Content-Disposition` / `ETag` / `Last-Modified` / `X-Content-Type-Options`，**无** `Content-Type` / `Accept-Ranges`，`Content-Length: 0` |
 * | `GET` + `If-None-Match: W/<etag>` | 304 | 弱比较也算命中 |
 * | `GET` + `If-None-Match: *` | **200** | Ktor **不**特判 `*` |
 * | `GET` + `If-Modified-Since: <Last-Modified>` | 304 | 相等即未修改 |
 * | `GET` + `If-Modified-Since: 更早` | 200 | |
 * | `GET` + `If-Modified-Since: 更晚` | 304 | |
 * | `GET` + `If-Modified-Since: garbage` | 200 | 解析失败当没给 |
 * | `GET` + 两个都给，ETag 不匹配、IMS 匹配 | **304** | 两者是 **OR**，不是 RFC 的「ETag 优先」 |
 * | `GET` + `Range: bytes=0-4` | 206 | `Content-Range: bytes 0-4/20`，`Content-Length: 5` |
 * | `GET` + `Range: bytes=5-` | 206 | `bytes 5-19/20` |
 * | `GET` + `Range: bytes=-4` | 206 | `bytes 16-19/20`（后缀） |
 * | `GET` + `Range: bytes=0-9999` | 206 | 尾部夹到 `bytes 0-19/20` |
 * | `GET` + `Range: bytes=99999-` / `bytes=20-` | **416** | `Content-Range: bytes *\/20`、`Content-Length: 0`，**无** `ETag` / `Last-Modified` / `Accept-Ranges` |
 * | `GET` + `Range: bytes=abc` / `bytes=5-2` / `bytes= 0-4` / `BYTES=0-4` | **200** | 语法不合法的 Range 整条忽略（**不**报 416） |
 * | `GET` + `Range: bytes=0-4,10-14` | 206 | `multipart/byteranges; boundary=ktor-boundary-<32 hex>` |
 * | `GET` + `Range: bytes=0-4,99999-` | 206 | 不满足的段被**丢掉**，只剩一段就退回单段响应 |
 * | `HEAD` + `Range: bytes=0-4` | **200** | 状态是 200 但带 `Content-Range` 与 `Content-Length: 5` |
 * | `HEAD` + `Range: bytes=99999-` | **416** | 416 在 HEAD 上**保留** |
 * | `HEAD` + `If-None-Match: <etag>` | 304 | |
 * | `GET` + `Range` + `If-None-Match` 命中 | **304** | 条件判定**先于** Range |
 * | `GET` + `Range: bytes=0-3` + `If-Range: <etag>` | 206 | |
 * | `GET` + `Range: bytes=0-3` + `If-Range: <不匹配>` | **200** | 全量 |
 * | `GET` + `Range: bytes=0-3` + `If-Range: <Last-Modified>` | 206 | 时间形式也认 |
 *
 * 三条最容易写错的：
 *
 * 1. **`HEAD` + 有效 Range 是 200 而不是 206**，但段头照带。按直觉写成 206 会让
 *    「HEAD 探测能否续传」的客户端以为拿到了正文。
 * 2. **两个条件头是 OR**。按 RFC 9110 §13.2.2 应「有 `If-None-Match` 就忽略
 *    `If-Modified-Since`」，实测不是 —— 迁移判据是同请求同结果，所以按 OR 实现。
 * 3. **坏 Range 是 200 全量，不是 416**。416 只留给「语法正确但越界」。
 *
 * ## `size` 列与实际对象的偏差
 *
 * 协议判定（`ETag` 的 `<size>` 段、`Content-Range` 的总长、Range 的越界判据）
 * 全部用**行里的 `size`** —— 与 JVM 一致。但 `Content-Length` 与正文用**实际读到的
 * 字节数**：`size` 被改错时 JVM 会发出「声明 100 字节、实际 33 字节」的截断响应
 * （`f16.py` 里那个 `IncompleteRead` 就是它），本仓选择让响应自洽。
 * 数据正常时两者相等，所以这条只在坏数据上可见，台账已记账。
 */
import { epochMillisOf as epochMillisOfDateKit } from '@zjarlin/date-kit/shared'
import { isHeadRequest } from '@zjarlin/platform-http/backend'
import { businessError } from '@zjarlin/system-api/backend'
import { FILE_NOT_EXISTS, type StoredFileView } from '../contract.ts'
import { contentDispositionOf, type StoredContentType, storedContentTypeOf } from '../model/content-type.ts'
import type { FileApplicationService } from './file-application.ts'

/** 构造一次内容响应要的全部输入。 */
export interface StoredFileResponseInput {
  readonly service: FileApplicationService
  readonly file: StoredFileView
  /** 只允许公开访问的文件（内容端点恒为 `true`，见 `file-application.ts` 第五节）。 */
  readonly publicOnly: boolean
  readonly request: Request
  /**
   * `updateTime ?: createTime` 的**毫秒精度**原文（可选）。
   *
   * 视图里的 `updateTime` 已被协议口径截到秒（`dateTimeText`），而 Kotlin 的
   * `entityTag()` 用的是内存里那个 `LocalDateTime`（带微秒）—— `toEpochMilli()`
   * 保留到毫秒。真库上 `infra_file.update_time` 就是 `…36.562593`，所以
   * 拿截过秒的视图算 `ETag` 会少最多 999ms（实测 `…336000` vs `…336562`）。
   *
   * 给了就用它；没给（例如协议测试里的视图替身）回落到视图的 `updateTime ?? createTime`。
   */
  readonly modifiedTimeText?: string | undefined
}

/**
 * 造 `/infra/file/content/{id}` 的响应。
 *
 * 业务错误（`1001003001`）走 `throw`，由 `platform-http` 的 `onError` 翻成
 * JSON 信封 —— 内容端点虽然声明了 `rawResponse`，但错误响应仍是信封
 * （`ROUTE_ERROR_HEADER` 就是干这个的，见 `platform-http/backend/route-app.ts`）。
 */
export async function storedFileResponse(input: StoredFileResponseInput): Promise<Response> {
  const { service, file, publicOnly, request } = input
  // 与 `findContent()` 同一条判据，但这里已经拿到行了，不必再查一次库。
  if (publicOnly && !file.publicAccess) {
    throw businessError(FILE_NOT_EXISTS, '文件不存在')
  }
  const contentType = storedContentTypeOf(file.type)
  const fileName = file.name ?? `file-${file.id}`
  // Kotlin `StoredFile.entityTag()`：`updateTime ?: createTime` 的毫秒值。
  // 优先用毫秒精度原文（见 `modifiedTimeText`）：视图里的值是截过秒的。
  const modifiedMillis = epochMillisOf(
    input.modifiedTimeText ?? file.updateTime ?? file.createTime,
  )
  const etag = `"file-${file.id}-${file.size}-${modifiedMillis}"`
  const lastModified = httpDateOf(modifiedMillis)
  // 用 `isHeadRequest()` 而不是 `request.method`：适配器已经把 HEAD 重派成 GET
  // （Ktor `AutoHeadResponse` 的形状），`request.method` 在这里恒为 `GET` ——
  // 直接判它会让下面那条「HEAD + 有效 Range 是 200 而不是 206」永远走不到
  // （`/root/wt-probe/f18.py` 实测 GET 206 / HEAD 200）。
  const isHead = isHeadRequest(request)

  /** 200 / 206 / 416 共有的安全头（304 也有，见调用点）。 */
  const validators = (): Headers => {
    const headers = new Headers()
    // `nosniff` 必须带：`Content-Disposition: attachment` 挡不住「浏览器直接打开
    // `/infra/file/content/{id}`」这条路径，嗅探仍会把字节当 HTML 执行。
    headers.set('x-content-type-options', 'nosniff')
    headers.set('content-disposition', contentDispositionOf(contentType.disposition, fileName))
    return headers
  }
  const validatorHeaders = (headers: Headers): Headers => {
    headers.set('etag', etag)
    headers.set('last-modified', lastModified)
    return headers
  }

  if (isNotModified(request.headers, etag, modifiedMillis)) {
    // 304 的头集是**实测的子集**：有 disposition / ETag / Last-Modified /
    // nosniff，**没有** Content-Type 与 Accept-Ranges（`f15.py`）。
    return new Response(null, {
      status: 304,
      headers: validatorHeaders(validators()),
    })
  }

  const totalSize = file.size
  const rangeHeader = rangeOfWith(request, etag, modifiedMillis)
  const parsed = rangeHeader === null ? null : parseRanges(rangeHeader, totalSize)

  if (parsed === 'unsatisfiable') {
    const headers = validators()
    headers.set('content-range', `bytes */${totalSize}`)
    headers.set('content-length', '0')
    return new Response(null, { status: 416, headers })
  }

  if (parsed === null) {
    const bytes = await service.readContent(file.id, publicOnly)
    return bodyResponse(isHead, 200, fullHeaders(validators, validatorHeaders, contentType, bytes.byteLength, false), bytes)
  }

  if (parsed.length === 1) {
    const [only] = parsed
    // `parsed.length === 1` 时 `only` 必然存在；`??` 只是为让 `noUncheckedIndexedAccess` 收窄。
    const range = only ?? { start: 0, endInclusive: 0 }
    const bytes = await service.readContentRange(file.id, range.start, range.endInclusive, publicOnly)
    const headers = fullHeaders(validators, validatorHeaders, contentType, bytes.byteLength, false)
    headers.set('content-range', `bytes ${range.start}-${range.endInclusive}/${totalSize}`)
    // HEAD + 有效 Range：**状态仍是 200**，段头照带（`f18.py`）。
    return bodyResponse(isHead, isHead ? 200 : 206, headers, bytes)
  }

  // 多段：每一段各读一次，拼成 `multipart/byteranges`。
  const parts: ByteRangePart[] = []
  for (const range of parsed) {
    const bytes = await service.readContentRange(file.id, range.start, range.endInclusive, publicOnly)
    parts.push({ range, bytes })
  }
  const boundary = `ktor-boundary-${randomHex()}`
  const body = byterangesBody(boundary, contentType.header, totalSize, parts)
  const headers = validators()
  headers.set('x-content-type-options', 'nosniff')
  headers.set('content-disposition', contentDispositionOf(contentType.disposition, fileName))
  validatorHeaders(headers)
  headers.set('accept-ranges', 'bytes')
  headers.set('content-type', `multipart/byteranges; boundary=${boundary}`)
  headers.set('content-length', String(body.byteLength))
  return bodyResponse(isHead, isHead ? 200 : 206, headers, body)
}

/** 一段闭区间。 */
interface ByteRange {
  readonly start: number
  readonly endInclusive: number
}

interface ByteRangePart {
  readonly range: ByteRange
  readonly bytes: Uint8Array
}

/** 200 / 206 的公共头：安全头 + 校验头 + `Content-Type` + `Accept-Ranges` + 长度。 */
function fullHeaders(
  validators: () => Headers,
  validatorHeaders: (headers: Headers) => Headers,
  contentType: StoredContentType,
  contentLength: number,
  includeContentRange: boolean,
): Headers {
  const headers = validatorHeaders(validators())
  headers.set('content-type', contentType.header)
  headers.set('accept-ranges', 'bytes')
  if (!includeContentRange) {
    headers.set('content-length', String(contentLength))
  }
  return headers
}

/**
 * `Response` 第一个参数的类型，**从构造签名取**而不是写 `BodyInit`。
 *
 * `BodyInit` 是全局类型别名，但它来自 lib：本包 tsconfig 的 `lib` 只有 `ESNext`
 * （没有 DOM），那份别名来自 `@types/bun` 的 undici；宿主 `backend-ts` 则同时有
 * DOM 与 bun。写 `BodyInit` 会让本文件在两个 tsconfig 下指向可能不同的别名，
 * 而 `ConstructorParameters<typeof Response>[0]` 永远等于「本环境下真正被接受的
 * 那个类型」—— 断言的对象与编译器的判据同一来源。
 */
type ResponseBody = ConstructorParameters<typeof Response>[0]

/**
 * 出响应。
 *
 * `HEAD` 时体必须是 `null`，但 `Content-Length` 要保留（HTTP 对 HEAD 的要求，
 * 也是 `f15.py` 实测：`HEAD` 的 `content-length` 与 `GET` 相同）。
 * 用 `null` 体时 `Response` 不会自己算长度，所以两个头都在调用点显式设好。
 *
 * ## 为什么这一行要断言
 *
 * `body` 的类型是裸 `Uint8Array`（= `Uint8Array<ArrayBufferLike>`）：字节来自
 * `pg` 的 `Buffer` 或 `sql.js` 的 `BLOB`，两者都只承诺「视图」，不承诺底层是
 * `ArrayBuffer` 还是 `SharedArrayBuffer`。而 TS 6 的 DOM lib 把 `BufferSource`
 * 收窄成 `ArrayBufferView<ArrayBuffer> | ArrayBuffer`
 * （`lib.dom.d.ts` 的 `type BufferSource = ArrayBufferView<ArrayBuffer> | ArrayBuffer`），
 * 于是 `Uint8Array<ArrayBufferLike>` 与 `BodyInit` 不再重叠。
 *
 * 这条错误**只在宿主里现形**：实测宿主 `backend-ts`（`lib` 含 DOM）跑
 * `tsc --noEmit` 报 TS2345 在本行，而本包自己的 `tsc`（`lib: ["ESNext"]`，无 DOM）
 * 干净。所以「包内 tsc 绿」不足以说明接线没问题，接进宿主才算验过。
 *
 * 为什么就断言而不改数据形状：`new Uint8Array(body.buffer)` 同样能过类型，
 * 但 `readRange()` 返回的是 `subarray` **视图**，`.buffer` 是整块底层字节 ——
 * 类型对了、字节错了（206 会把整块发出去）。运行期 `Response` 收的本来就是
 * `BufferSource`，这个断言只是把「这是一个视图片段」告诉类型系统。
 */
function bodyResponse(isHead: boolean, status: number, headers: Headers, body: Uint8Array): Response {
  if (isHead) {
    return new Response(null, { status, headers })
  }
  return new Response(body as unknown as ResponseBody, { status, headers })
}

/**
 * Kotlin `StoredFileContent.entityTag()` 里的时间基。
 *
 * `updateTime ?: createTime` 是 `yyyy-MM-dd HH:mm:ss[.ffffff]` 的**UTC 墙钟**文本
 * （写侧统一写 UTC，见 `date-kit` 的 `nowUtcText` 与 `system-api` 的
 * `currentTimestamp()`）。Kotlin 那行是
 * `LocalDateTime.atZone(systemDefault()).toInstant().toEpochMilli()`，而容器时区是
 * `Etc/UTC` —— 所以它等价于「按 UTC 解释库里的串，并把微秒截到毫秒」。
 *
 * 这就是 {@link epochMillisOfDateKit} 现在的口径（UTC + 保留小数），所以这里只做
 * 「解析不出来怎么办」。修前 shared 那份按**本地**时区解析且丢掉小数，于是在 CST
 * 进程里 `ETag` / `Last-Modified` 整体偏 8 小时，在 UTC 进程上也差最多 999ms。
 */
function epochMillisOf(timestamp: string): number {
  const millis = epochMillisOfDateKit(timestamp)
  // 解析不出就给 0：`ETag` 里会变成 `-0`，`Last-Modified` 变成 epoch。
  // 抛错更糟 —— 一行坏时间戳会让那个文件永远下载不了。判据本身在 `@zjarlin/date-kit`。
  return Number.isNaN(millis) ? 0 : millis
}

/** HTTP-date（`Last-Modified` 的形状：`Tue, 24 Nov 2026 22:49:52 GMT`）。 */
function httpDateOf(millis: number): string {
  return new Date(millis).toUTCString()
}

/**
 * `If-None-Match` / `If-Modified-Since` 的 OR 判定（实测口径见文件头第 2 条）。
 *
 * `If-None-Match` 的匹配是**弱比较**：把 `W/` 前缀剥掉再比（`f15.py`：`W/<etag>` 命中）。
 * `*` **不**特判 —— Ktor 在 `*` 上回 200，本仓照做。
 */
function isNotModified(headers: Headers, etag: string, modifiedMillis: number): boolean {
  const ifNoneMatch = headers.get('if-none-match')
  if (ifNoneMatch !== null && matchesEntityTag(ifNoneMatch, etag)) {
    return true
  }
  const ifModifiedSince = headers.get('if-modified-since')
  if (ifModifiedSince === null) {
    return false
  }
  const since = Date.parse(ifModifiedSince)
  if (Number.isNaN(since)) {
    return false
  }
  // 相等也算「未修改」：`If-Modified-Since: <Last-Modified>` 回 304。
  // HTTP-date 只有秒精度，所以这里按秒比较。
  return Math.floor(modifiedMillis / 1000) <= Math.floor(since / 1000)
}

/** `If-None-Match` 是否命中给定 ETag（逗号列表、弱比较）。 */
function matchesEntityTag(headerValue: string, etag: string): boolean {
  return headerValue
    .split(',')
    .map((candidate) => candidate.trim().replace(/^W\//, ''))
    .includes(etag)
}

/**
 * 取 `Range` 头；`If-Range` 不匹配时回 `null`（= 忽略 Range，走全量）。
 *
 * `If-Range` 的两种形式都认（`f15.py` 实测：ETag 形式与 HTTP-date 形式各一条）。
 * 不匹配时按 RFC 9110 §13.1.5 忽略 `Range` 回全量 —— 这里 JVM 与 RFC 一致
 * （`f15.py`：不匹配 → 200 全量）。判据：带引号（或 `W/` 前缀）的是 ETag，
 * 否则当 HTTP-date 解析。
 */
function rangeOfWith(request: Request, etag: string, modifiedMillis: number): string | null {
  const range = request.headers.get('range')
  if (range === null) {
    return null
  }
  const ifRange = request.headers.get('if-range')
  if (ifRange === null) {
    return range
  }
  const trimmed = ifRange.trim()
  if (trimmed.startsWith('"') || trimmed.startsWith('W/')) {
    return matchesEntityTag(trimmed, etag) ? range : null
  }
  const since = Date.parse(trimmed)
  if (Number.isNaN(since)) {
    return null
  }
  // 与 `If-Modified-Since` 同一条秒级比较（`If-Range` 的日期形式也是「没变就继续」）。
  return Math.floor(modifiedMillis / 1000) <= Math.floor(since / 1000) ? range : null
}

/**
 * 解析 `Range` 头。
 *
 * 三种结果：
 *
 * - `null`：**整条忽略**（语法不合法），调用方回 200 全量。实测这一支包括
 *   `bytes=abc`、`bytes=5-2`（起点大于终点）、`bytes= 0-4`（有空格）、
 *   `BYTES=0-4`（单位大小写）。
 * - `'unsatisfiable'`：语法合法但一段都不落在 `[0, size)` 里 → 416。
 * - 数组：每段已夹到 `[0, size-1]`，且不满足的段已**丢掉**
 *   （`bytes=0-4,99999-` 只剩一段，实测回的是单段 206 而不是 416）。
 */
function parseRanges(header: string, size: number): readonly ByteRange[] | 'unsatisfiable' | null {
  // 单位大小写敏感：`BYTES=0-4` 在 JVM 上等于没给 Range。
  if (!header.startsWith('bytes=')) {
    return null
  }
  const specs = header.slice('bytes='.length).split(',')
  const ranges: ByteRange[] = []
  for (const spec of specs) {
    // 空格也算不合法（`bytes= 0-4` → 200）。所以这里不做 trim。
    const match = /^(\d*)-(\d*)$/.exec(spec)
    if (match === null) {
      return null
    }
    const [, rawStart = '', rawEnd = ''] = match
    if (rawStart.length === 0 && rawEnd.length === 0) {
      return null
    }
    if (rawStart.length === 0) {
      // 后缀形式 `-4`：最后 N 个字节。
      const suffixLength = Number(rawEnd)
      if (suffixLength === 0) {
        // `-0` 不满足任何字节；继续看其它段。
        continue
      }
      const start = Math.max(0, size - suffixLength)
      ranges.push({ start, endInclusive: size - 1 })
      continue
    }
    const start = Number(rawStart)
    if (rawEnd.length === 0) {
      // 开区间 `N-`：**先**判越界再算终点。顺序写反会让 `bytes=99999-` 的
      // `end = size - 1` 落进下面的 `end < start` 分支，于是一个「语法正确但越界」
      // 的请求从 416 变成 200 全量 —— 而 `f15.py` 实测 `bytes=99999-` 与
      // `bytes=20-`（size=20）都是 416。
      if (start >= size) {
        continue
      }
      ranges.push({ start, endInclusive: size - 1 })
      continue
    }
    const end = Number(rawEnd)
    if (end < start) {
      // 起点大于终点：整条 Range 作废（实测 200 全量，不是 416）。
      return null
    }
    if (start >= size) {
      // 越界段：丢掉，留给后面的段决定是单段 206 还是 416。
      continue
    }
    ranges.push({ start, endInclusive: Math.min(end, size - 1) })
  }
  if (ranges.length === 0) {
    return 'unsatisfiable'
  }
  return ranges
}

/**
 * `multipart/byteranges` 正文，逐字节对齐 Ktor（`f19.py` 的 `repr`）：
 *
 * ```
 * --<boundary>\r\n
 * Content-Type: <ct>\r\n
 * Content-Range: bytes 0-4/20\r\n
 * \r\n
 * <5 字节>\r\n
 * ...
 * --<boundary>--\r\n
 * ```
 *
 * 每个 part **没有** `Content-Length` 头（Ktor 不写）。边界串是
 * `ktor-boundary-` + 32 位十六进制 —— 前缀照抄 Ktor，因为它是响应里唯一
 * 能被客户端「按前缀识别」的部分（真随机的是那 32 位，两边都随机，
 * 所以只能逐字节相同的部分是正文布局）。
 */
function byterangesBody(
  boundary: string,
  contentType: string,
  totalSize: number,
  parts: readonly ByteRangePart[],
): Uint8Array {
  const encoder = new TextEncoder()
  const chunks: Uint8Array[] = []
  for (const part of parts) {
    chunks.push(encoder.encode(
      `--${boundary}\r\n`
      + `Content-Type: ${contentType}\r\n`
      + `Content-Range: bytes ${part.range.start}-${part.range.endInclusive}/${totalSize}\r\n`
      + '\r\n',
    ))
    chunks.push(part.bytes)
    chunks.push(encoder.encode('\r\n'))
  }
  chunks.push(encoder.encode(`--${boundary}--\r\n`))
  const total = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0)
  const body = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    body.set(chunk, offset)
    offset += chunk.byteLength
  }
  return body
}

/** 32 位十六进制（Ktor 的 boundary 后缀形状）。 */
function randomHex(): string {
  return globalThis.crypto.randomUUID().replace(/-/g, '')
}
