/**
 * `multipart/form-data` 的**自有**解析器（平台层唯一一份）。
 *
 * 住在平台层而不是某个功能包，是因为它描述的是**协议**（RFC 7578 /
 * Ktor 的 `PartData` 形状），不是某张表的语义：`system-file` 的 `/infra/file/upload`
 * 与 `iot-assembly` 的 `/iot/opcua/certificates/upload` 需要同一个「字节级不吃改写」
 * 的读取器，两份副本一定会漂移（其中一份被修好、另一份继续把 `text/plain` 读成
 * `text/plain;charset=utf-8`，而这种差异只在真客户端上传时才现形）。
 *
 * 与 `rawBody` 的配合：调用方必须给自己的路由标 `detail: { rawBody: true }`，
 * 再把处理器拿到的 `rawBytes` 传进来 —— 转发出去的 `Request` 没有 body
 * （见 `route-app.ts` 的 `forwardedRequest`），在它上面读体只会得到 0 字节。
 *
 * ## 为什么不用 `new Response(bytes, …).formData()`
 *
 * 那个入口能用，但两处改写让它不能作为「与 JVM 同字节」的判据（均在 okm252 的
 * Bun 1.4.2 上实测，脚本见文件末 {@link MULTIPART_PROBE}）：
 *
 * | 客户端发的 part 头 | `formData()` 里的 `File.type` | JVM 落库的 `type` |
 * | --- | --- | --- |
 * | 完全没有 `Content-Type` | `"application/octet-stream"` | 按扩展名猜：`a.txt` → **`text/plain`** |
 * | `Content-Type: text/plain` | `"text/plain;charset=utf-8"` | **`text/plain`** |
 *
 * 第二行是决定性的：平台把 `File.type` 原样落库（`system-file` 写进 `infra_file.type`），
 * 而 `formData()` 给它加了 `;charset=utf-8`。于是同一个浏览器请求在 JVM 上落
 * `text/plain`、在 TS 上落 `text/plain;charset=utf-8` —— 这个差异会一路传到
 * `content` 端点的 `Content-Type` 响应头（`f16.py` 已证明那里是原样回显）。
 *
 * 第一行同样致命：浏览器上传 `new File([...], 'a.txt')`（`type` 是空串）时，
 * FormData 序列化**不发** `Content-Type`，JVM 于是按扩展名猜出 `text/plain`；
 * 用 `formData()` 拿到的是 `application/octet-stream`，猜的机会已经没了。
 *
 * ## 与 Ktor 对齐的四条形状
 *
 * 1. **part 判定靠 `filename` 参数**：有它是 `FileItem`，没有是 `FormItem`。
 *    名字取 `name` 参数（缺失时按空串处理 —— Ktor 侧 `part.name == "file"` 的
 *    比较直接不命中）。
 * 2. **`Content-Type` 原样**，不 trim、不加 charset；缺失就是 `null`。
 * 3. **顺序**保留（`relativePaths` 与 `files` 是按**位置**配对的，
 *    `FileUploadSupport.kt` 的 `files.zip(relativePaths)` 依赖这一点；证书上传
 *    虽然只认一个 `file` part，但「多段时谁在前」同样由这里定）。
 * 4. **同名 part 全部保留**（`getAll` 语义），不做「后者覆盖前者」。
 *
 * ## 边界处理
 *
 * - 只认 `type/subtype` 是 `multipart/form-data` 的请求（参数里的 boundary 才是
 *   分隔符）；不是这一条时按 Ktor `requireMultipart()` 的同一句文案报错。
 * - 分隔符是 `\r\n--<boundary>`，首段前面允许没有 CRLF。结束标记是
 *   `--<boundary>--`。
 * - 头与体之间必须是 `\r\n\r\n`；头按 `\r\n` 切，名字小写比较。
 * - 体是**原始字节**，全程不做 UTF-8 解码（二进制通道的意义就在这里）。
 */

/**
 * 造一个 400 语义错误。默认实现与 `platformError('validation', …)` 同形
 * （`kind` / `status` / `message` 三个字段），但本包不 import 契约包 ——
 * 见文件头「它不依赖契约包」。
 */
export type MultipartErrorFactory = (message: string) => Error & {
  readonly kind: string
  readonly status: number
}

const DEFAULT_MULTIPART_ERROR: MultipartErrorFactory = (message) =>
  Object.assign(new Error(message), { kind: 'validation', status: 400 })

/**
 * 当前生效的错误工厂。
 *
 * 为什么是**进程级可替换**而不是函数入参：`parseMultipartFormData(contentType, bytes)`
 * 的签名被 3 个包与 6 处用例钉住（改签名等于给所有调用点加一个参数）；而
 * 「用哪一份 platformError」是宿主装配期的决定，不是每次调用的知识。
 * 与 `@zjarlin/platform-http/backend` 的 `installRequestLog` 同一取舍（那一条住在路由层，这一条住在协议层）。
 */
let currentMultipartError: MultipartErrorFactory = DEFAULT_MULTIPART_ERROR

/**
 * 换掉 multipart 的 400 错误工厂；返回的句柄恢复成之前那一个。
 *
 * 唯一的生产调用点是 `@zjarlin/platform-http/backend` 的 `installHttpPluginDefaults()`
 * —— 它把契约包的 `platformError` 传进来，于是两个包的错误对象形状仍然只有一份。
 */
export function installMultipartErrorFactory(factory: MultipartErrorFactory): () => void {
  const previous = currentMultipartError
  currentMultipartError = factory
  return () => {
    currentMultipartError = previous
  }
}

function multipartError(message: string): Error {
  return currentMultipartError(message)
}

/**
 * 实测脚本名（供注释追溯，不参与运行）。
 *
 * 它在 okm252 上跑过：`new Response(bytes, {headers:{'content-type': ct}}).formData()`
 * 对「无 Content-Type」与「Content-Type: text/plain」两种 part 分别给出
 * `application/octet-stream` 与 `text/plain;charset=utf-8`。
 */
export const MULTIPART_PROBE = '/tmp/mp.mjs (Bun 1.4.2, okm252)'

/** 一个 part。`fileName !== null` 等价于 Ktor 的 `PartData.FileItem`。 */
export interface MultipartPart {
  /** `Content-Disposition` 的 `name` 参数；缺失时是空串。 */
  readonly name: string
  /** `filename` 参数；缺失是 `null`（= `FormItem`）。 */
  readonly fileName: string | null
  /** part 自己的 `Content-Type`，**原样**；缺失是 `null`。 */
  readonly contentType: string | null
  /** 原始字节。 */
  readonly bytes: Uint8Array
}

const CRLF = new Uint8Array([0x0d, 0x0a])
const HEADER_END = new Uint8Array([0x0d, 0x0a, 0x0d, 0x0a])

/**
 * 请求的 `Content-Type` 是不是 `multipart/form-data`。
 *
 * 只看 type/subtype，与 Ktor 的 `request.contentType().match(ContentType.MultiPart.FormData)`
 * 同一条判据 —— 于是 `multipart/form-data`（无 boundary）在这一步**通过**，
 * 到 {@link boundaryOf} 才因为拿不到边界而报错，与 JVM 的两级判定一致。
 *
 * ## 为什么另有 {@link isMultipartContentType}
 *
 * 「是不是 multipart」在旧协议里**不是**一条判据，而是两条，两处端点各用一条：
 *
 * | 端点 | 判据 | 非 multipart 的响应 |
 * | --- | --- | --- |
 * | `/infra/file/upload`（`FileUploadSupport.requireMultipart()`） | 必须**正好** `multipart/form-data` | 400 `请求必须使用 multipart/form-data` |
 * | `/system/post/import`（`CrudExcelController` 直接 `receiveMultipart()`） | 任意 `multipart/*` | 400 `请求体缺失、格式错误或 Content-Type 不受支持` |
 *
 * 第二行是 182 实测（`:48096`）：`multipart/mixed; boundary=…` 带上真模板能成功导入
 * 并回 `data: 0`，`multipart/related` 同样；而 `multipart/mixed` 打
 * `/infra/file/upload` 是 `400 请求必须使用 multipart/form-data`。Ktor 的
 * `receiveMultipart()` 不校验子类型（它只解析 multipart 的**线格式**），
 * 而 `requireMultipart()` 显式 `match(ContentType.MultiPart.FormData)` ——
 * 两条路都在 Kotlin 源码里，语义确实不同。
 */
export function isMultipartFormData(contentType: string | null | undefined): boolean {
  if (contentType === null || contentType === undefined) return false
  const mediaType = contentType.split(';', 1)[0]?.trim().toLowerCase()
  return mediaType === 'multipart/form-data'
}

/**
 * 请求的 `Content-Type` 是不是**任意** `multipart/*`（`form-data` / `mixed` / `related`）。
 *
 * 对应 Ktor `receiveMultipart()` 的判据（见 {@link isMultipartFormData} 的表）。
 * 参数段（`boundary` / `charset`）不参与判定；大小写不敏感。
 */
export function isMultipartContentType(contentType: string | null | undefined): boolean {
  if (contentType === null || contentType === undefined) return false
  const mediaType = contentType.split(';', 1)[0]?.trim().toLowerCase() ?? ''
  return mediaType.startsWith('multipart/')
}

/** 从 `Content-Type` 里取 `boundary` 参数（去引号）；没有则 `null`。 */
export function boundaryOf(contentType: string | null | undefined): string | null {
  if (contentType === null || contentType === undefined) return null
  for (const parameter of contentType.split(';').slice(1)) {
    const eq = parameter.indexOf('=')
    if (eq < 0) continue
    if (parameter.slice(0, eq).trim().toLowerCase() !== 'boundary') continue
    const value = parameter.slice(eq + 1).trim()
    const unquoted = value.length >= 2 && value.startsWith('"') && value.endsWith('"')
      ? value.slice(1, -1)
      : value
    if (unquoted.length > 0) return unquoted
  }
  return null
}

/**
 * 解析整个请求体。
 *
 * 失败一律 `400`，两种文案分开：
 *
 * - `请求必须使用 multipart/form-data`：`Content-Type` 不是 multipart（**JVM 实测**：
 *   非 multipart 的 `POST /infra/file/upload` 回
 *   `200 {"code":400,"msg":"请求必须使用 multipart/form-data"}`）；
 * - `请求体不是合法的 multipart/form-data`：是 multipart 但结构坏了（缺 boundary、
 *   缺结束标记）。**这一条没有 JVM 对照** —— Ktor 在那条路上抛的是未分类异常
 *   （`500`），把它复刻成 500 只会让前端拿到一句「服务器内部错误」，
 *   台账已记账。
 */
export function parseMultipartFormData(
  contentType: string | null | undefined,
  body: Uint8Array,
): readonly MultipartPart[] {
  if (!isMultipartFormData(contentType)) {
    throw multipartError('请求必须使用 multipart/form-data')
  }
  return parseMultipartBody(contentType, body)
}

/**
 * 解析一份**任意** `multipart/*` 的正文（不校验子类型）。
 *
 * 只有 `CrudExcelController` 那条路需要它：Kotlin 在那里调 `receiveMultipart()`
 * 而**不**先 `requireMultipart()`，于是 `multipart/mixed` 也能进（182 实测）。
 * 调用方必须自己先判 {@link isMultipartContentType}，并按那条端点自己的文案报错 ——
 * 本函数只在「是 multipart 但结构坏了」时抛
 * `请求体不是合法的 multipart/form-data`。
 *
 * 与 {@link parseMultipartFormData} 的分工是**契约**而不是实现细节：
 * `/infra/file/upload` 与 `/iot/opcua/certificates/upload` 那两个入口在 JVM 上
 * 确实会拒 `multipart/mixed`，把宽松判据塞进它们会让两边的 400 文案换掉。
 */
export function parseMultipartBody(
  contentType: string | null | undefined,
  body: Uint8Array,
): readonly MultipartPart[] {
  const boundary = boundaryOf(contentType)
  if (boundary === null) {
    throw malformed()
  }
  const delimiter = latin1(`\r\n--${boundary}`)
  // 首段的分隔符可能没有前导 CRLF（RFC 2046 允许），之后的一律带。
  const leading = latin1(`--${boundary}`)
  let position: number
  if (startsWith(body, leading)) {
    position = leading.length
  } else {
    const found = indexOf(body, delimiter, 0)
    if (found < 0) {
      throw malformed()
    }
    position = found + delimiter.length
  }
  const parts: MultipartPart[] = []
  for (;;) {
    // 结束标记 `--<boundary>--`：分隔符之后紧跟 `--`。
    if (body[position] === 0x2d && body[position + 1] === 0x2d) {
      return parts
    }
    // 分隔符之后必须是 CRLF（否则这个 `--boundary` 出现在别的位置，不是分隔符）。
    if (body[position] !== 0x0d || body[position + 1] !== 0x0a) {
      throw malformed()
    }
    position += CRLF.length
    const headerEnd = indexOf(body, HEADER_END, position)
    if (headerEnd < 0) {
      throw malformed()
    }
    const headers = parseHeaders(body.subarray(position, headerEnd))
    const bodyStart = headerEnd + HEADER_END.length
    const next = indexOf(body, delimiter, bodyStart)
    if (next < 0) {
      throw malformed()
    }
    const disposition = parseDisposition(headers.get('content-disposition'))
    parts.push({
      name: disposition.name,
      fileName: disposition.fileName,
      contentType: headers.get('content-type') ?? null,
      // `subarray` 是**视图**不是副本：这里只读，且整份 body 的生命周期覆盖
      // 整个请求处理过程，复制一份 2 GiB 的 part 才是问题。
      bytes: body.subarray(bodyStart, next),
    })
    position = next + delimiter.length
  }
}

/** `haystack` 是否以 `prefix` 开头。 */
function startsWith(haystack: Uint8Array, prefix: Uint8Array): boolean {
  if (haystack.length < prefix.length) return false
  for (let index = 0; index < prefix.length; index += 1) {
    if (haystack[index] !== prefix[index]) return false
  }
  return true
}

function malformed(): Error {
  return multipartError('请求体不是合法的 multipart/form-data')
}

/** `Content-Disposition` 的解析结果。 */
interface ParsedDisposition {
  readonly name: string
  readonly fileName: string | null
}

/**
 * 解析 `Content-Disposition`。
 *
 * 只认 `form-data`；`name` / `filename` 支持带引号（含 `\"` 转义）与不带引号两种写法。
 * 与 Ktor 的差别：那边用完整的 RFC 头解析器，会拒绝畸形参数；这里宽松地取第一个
 * 出现的 `name` / `filename`。畸形头的判据属于 Ktor 的实现细节，没有 JVM 对照用例，
 * 宽松取值的后果只是「把畸形头当成正常头」。
 */
function parseDisposition(value: string | undefined): ParsedDisposition {
  let name = ''
  let fileName: string | null = null
  for (const parameter of (value ?? '').split(';').slice(1)) {
    const eq = parameter.indexOf('=')
    if (eq < 0) continue
    const key = parameter.slice(0, eq).trim().toLowerCase()
    const raw = parameter.slice(eq + 1).trim()
    const unquoted = unquote(raw)
    if (key === 'name') {
      name = unquoted
    } else if (key === 'filename') {
      fileName = unquoted
    }
  }
  return { name, fileName }
}

/** 去掉成对的双引号并还原 `\"`；不带引号时原样返回。 */
function unquote(value: string): string {
  if (value.length < 2 || !value.startsWith('"') || !value.endsWith('"')) {
    return value
  }
  return value.slice(1, -1).replace(/\\([\s\S])/g, '$1')
}

/**
 * 段头 → 小写名 → 值。
 *
 * ## 按 **UTF-8** 解码（非 latin1），这是 JVM 实测的结论
 *
 * 一开始这里写的是 `new TextDecoder('latin1')`，理由是「HTTP 头是 ASCII，latin1 不会
 * 造出替换符」。那个理由对**头名**成立，对 `filename` 不成立：浏览器把
 * `filename="中文.txt"` 的字节**按 UTF-8 发**（`E4 B8 AD E6 96 87`），latin1 解出来是
 * `ä¸­æ–‡.txt` —— 于是 `infra_file.name` 与 `path` 全是乱码，`keepOriginalName`
 * 时还能从 path 上一眼看出。
 *
 * 探针 `/root/wt-probe/f20.py`（okm252 → JVM `:48096`，库 `wt_foundation_probe`）
 * 四问四答，直接把「Ktor 用什么字符集」定死了：
 *
 * | 客户端发 | 落库的 `name` | 结论 |
 * | --- | --- | --- |
 * | `filename="中文.txt"`，UTF-8 字节 | **`中文.txt`** | 按 UTF-8 解 |
 * | `filename="café.txt"`，UTF-8 字节（`C3 A9`） | **`café.txt`** | 同上 |
 * | `filename="café.txt"`，latin1 字节（`E9`） | **`caf�.txt`**（一个 U+FFFD） | **不是** latin1：非法序列被替换 |
 * | 只有 `filename*`（RFC 5987） | `400 文件附件不能为空且只能上传一个文件` | `filename*` 压根不算 `filename` |
 * | `filename` + `filename*` 同时给 | `fallback.txt` | 只认 `filename`，`filename*` 忽略 |
 *
 * 所以正确形状是「**UTF-8 + 替换符**」，**不是**「UTF-8 失败回落 latin1」：
 * 后者会让第三行落 `café.txt` 而 JVM 落 `caf�.txt`，两边的库就不一样了。
 * `TextDecoder('utf-8')` 默认 `ignoreBOM: false` / `fatal: false`，非法序列按 U+FFFD
 * 替换 —— 与 Java `new String(bytes, UTF_8)` 同一条规则，用例逐格钉住了。
 *
 * `filename*` 不解析是**故意的**：Ktor 的 `ContentDisposition` 只取 `filename`，
 * {@link parseDisposition} 也就不认别的键；只发 `filename*` 的 part 在两边都会
 * 被当成普通表单项，于是走到同一句 `文件附件不能为空且只能上传一个文件`。
 */
function parseHeaders(bytes: Uint8Array): ReadonlyMap<string, string> {
  const text = new TextDecoder('utf-8').decode(bytes)
  const headers = new Map<string, string>()
  for (const line of text.split('\r\n')) {
    if (line.length === 0) continue
    const colon = line.indexOf(':')
    if (colon < 0) continue
    headers.set(line.slice(0, colon).trim().toLowerCase(), line.slice(colon + 1).trim())
  }
  return headers
}

/** 字符串 → latin1 字节（逐字符取低 8 位；分隔符里只会有 ASCII）。 */
function latin1(text: string): Uint8Array {
  const bytes = new Uint8Array(text.length)
  for (let index = 0; index < text.length; index += 1) {
    bytes[index] = text.charCodeAt(index) & 0xff
  }
  return bytes
}

/** `haystack` 里从 `from` 起第一次出现 `needle` 的下标；没有回 `-1`。 */
function indexOf(haystack: Uint8Array, needle: Uint8Array, from: number): number {
  const limit = haystack.length - needle.length
  const first = needle[0] ?? 0
  for (let index = from; index <= limit; index += 1) {
    if (haystack[index] !== first) continue
    let matched = true
    for (let offset = 1; offset < needle.length; offset += 1) {
      if (haystack[index + offset] !== needle[offset]) {
        matched = false
        break
      }
    }
    if (matched) return index
  }
  return -1
}
