/**
 * MIME 判定：扩展名 → 类型、类型 → 补全的扩展名、落库类型 → 响应头。
 *
 * 三件事都是**纯函数 + 常量表**，不碰库、不碰请求上下文，所以住在 `model/`
 * （与 `system-foundation` 的 `model/write-view.ts` 同一条理由：可被用例单独喂）。
 *
 * ## 一、`/root/wt-probe/f14.py` 把 JDK 的 MIME 表整张探了出来
 *
 * `FileApplicationServiceImpl.resolveContentType()` 的兜底是
 * `URLConnection.guessContentTypeFromName(name)`，也就是 `sun.net.www.MimeTable`
 * —— JDK 自带的扩展名表。**它没有可移植规格**：`ico` 不在表里、`sh` 落成
 * `application/x-shar`、`md` 落成 `text/markdown`、`wasm` 落成 `application/wasm`
 * （`mjs` 反而不在表里）。凭印象抄一份必然错，所以改成实测：
 *
 * ```
 * 332 个扩展名各上传一次（multipart part 不带 Content-Type），再查库里 type 列
 * → 94 个命中真实 MIME，238 个回落 application/octet-stream
 * ```
 *
 * 表里只有**实测命中**的那些。表外的扩展名一律 `application/octet-stream`——
 * 这正是 JDK 的行为（`MimeTable.getContentTypeFor()` 查不到就回 `null`，
 * 调用方的 `?: DEFAULT_CONTENT_TYPE` 接住），所以「漏一个」不会造成错误结果，
 * 只是与 JVM 少一次巧合命中。将来若发现某个业务扩展名分叉，补一行 + 一条实测即可。
 *
 * ## 二、匹配规则（`f17.py` 实测）
 *
 * | 文件名 | 落库 type | 说明 |
 * | --- | --- | --- |
 * | `A.TXT` / `a.Txt` | `text/plain` | 扩展名**不分大小写** |
 * | `FOO.PNG` | `image/png` | 同上 |
 * | `.txt` | `text/plain` | 点后就是扩展名 |
 * | `foo.` / `a.` | `application/octet-stream` | 扩展名是空串 |
 * | `foo.tar.gz` | `application/gzip` | **只取最后一个点之后** |
 * | `.hidden` | `application/octet-stream` | `hidden` 不在表里 |
 * | `a/b.txt` | `text/plain` | 路径里的 `/` 不影响取扩展名 |
 * | `x.txt `（尾随空格） | `application/octet-stream` | **不看 trim** |
 *
 * 最后一行是这套判定里唯一容易写错的地方：`normalizeFileName()` 会 trim，
 * 而 MIME 猜想**拿的是原始文件名**。所以 {@link resolveContentType} 刻意不 trim
 * `name` —— 两处各 trim 一次看起来「更整齐」，结果是 `x.txt ` 从
 * octet-stream 变成 `text/plain`，与 JVM 分叉。
 */

/** Kotlin `DEFAULT_CONTENT_TYPE`：`resolveContentType()` 的最终兜底。 */
export const DEFAULT_CONTENT_TYPE = 'application/octet-stream'

/**
 * Kotlin `MIME_EXTENSIONS`：**只有这七个**——`completeFileName()` 用它给
 * 「有类型但没扩展名」的名字补上后缀。
 *
 * 与 {@link EXTENSION_CONTENT_TYPES} 不是同一张表：那张是 JDK 的猜类型表（94 项，
 * 双向不闭合），这张是业务显式声明的七个补全规则。合成一张会让
 * `completeFileName()` 开始给 `audio/aac` 补 `.aac` —— 而 JVM 不会。
 */
export const MIME_EXTENSIONS: ReadonlyMap<string, string> = new Map([
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
  ['image/gif', '.gif'],
  ['image/webp', '.webp'],
  ['text/plain', '.txt'],
  ['application/pdf', '.pdf'],
  ['application/json', '.json'],
])

/**
 * 扩展名 → MIME。**实测表**，来源见文件头。
 *
 * 键是小写；查表前把扩展名 `toLowerCase()`（`A.TXT` 与 `a.txt` 同结果，`f17.py`）。
 */
const EXTENSION_CONTENT_TYPES: ReadonlyMap<string, string> = new Map([
  ['aac', 'audio/aac'],
  ['ai', 'application/postscript'],
  ['aif', 'audio/x-aiff'],
  ['aiff', 'audio/x-aiff'],
  ['au', 'audio/basic'],
  ['avi', 'application/x-troff-msvideo'],
  ['bmp', 'image/bmp'],
  ['bz2', 'application/bz2'],
  ['c', 'text/plain'],
  ['cdf', 'application/x-netcdf'],
  ['cpio', 'application/x-cpio'],
  ['css', 'text/css'],
  ['csv', 'text/csv'],
  ['doc', 'application/msword'],
  ['docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  ['dvi', 'application/x-dvi'],
  ['eps', 'application/postscript'],
  ['flac', 'audio/flac'],
  ['gif', 'image/gif'],
  ['gtar', 'application/x-gtar'],
  ['gz', 'application/gzip'],
  ['hdf', 'application/x-hdf'],
  ['htm', 'text/html'],
  ['html', 'text/html'],
  ['ief', 'image/ief'],
  ['jar', 'application/java-archive'],
  ['java', 'text/plain'],
  ['jfif', 'image/jpeg'],
  ['jpe', 'image/jpeg'],
  ['jpeg', 'image/jpeg'],
  ['jpg', 'image/jpeg'],
  ['js', 'text/javascript'],
  ['json', 'application/json'],
  ['latex', 'application/x-latex'],
  ['m4a', 'audio/mp4'],
  ['m4v', 'video/mp4'],
  ['md', 'text/markdown'],
  ['me', 'application/x-troff-me'],
  ['mov', 'video/quicktime'],
  ['movie', 'video/x-sgi-movie'],
  ['mp2', 'audio/mpeg'],
  ['mp3', 'audio/mpeg'],
  ['mp4', 'video/mp4'],
  ['mpe', 'video/mpeg'],
  ['mpeg', 'video/mpeg'],
  ['mpg', 'video/mpeg'],
  ['ms', 'application/x-troff-ms'],
  ['nc', 'application/x-netcdf'],
  ['oda', 'application/oda'],
  ['odp', 'application/vnd.oasis.opendocument.presentation'],
  ['ods', 'application/vnd.oasis.opendocument.spreadsheet'],
  ['odt', 'application/vnd.oasis.opendocument.text'],
  ['oga', 'audio/ogg'],
  ['ogg', 'audio/ogg'],
  ['ogv', 'video/ogg'],
  ['pbm', 'image/x-portable-bitmap'],
  ['pdf', 'application/pdf'],
  ['pgm', 'image/x-portable-graymap'],
  ['pl', 'text/plain'],
  ['png', 'image/png'],
  ['ppm', 'image/x-portable-pixmap'],
  ['ppt', 'application/vnd.ms-powerpoint'],
  ['pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'],
  ['ps', 'application/postscript'],
  ['py', 'text/plain'],
  ['qt', 'video/quicktime'],
  ['rar', 'application/vnd.rar'],
  ['ras', 'image/x-cmu-rast'],
  ['rgb', 'image/x-rgb'],
  ['rtf', 'application/rtf'],
  ['sh', 'application/x-shar'],
  ['shar', 'application/x-shar'],
  ['snd', 'audio/basic'],
  ['svg', 'image/svg+xml'],
  ['svgz', 'image/svg+xml'],
  ['tar', 'application/x-tar'],
  ['tex', 'application/x-tex'],
  ['texi', 'application/x-texinfo'],
  ['texinfo', 'application/x-texinfo'],
  ['tif', 'image/tiff'],
  ['tiff', 'image/tiff'],
  ['tr', 'application/x-troff'],
  ['tsv', 'text/tab-separated-values'],
  ['txt', 'text/plain'],
  ['ustar', 'application/x-ustar'],
  ['wasm', 'application/wasm'],
  ['wav', 'audio/x-wav'],
  ['webm', 'video/webm'],
  ['webp', 'image/webp'],
  ['xbm', 'image/x-xbitmap'],
  ['xls', 'application/vnd.ms-excel'],
  ['xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  ['xml', 'application/xml'],
  ['xpm', 'image/x-xbitmap'],
  ['xwd', 'application/x-xwindowdump'],
  ['zip', 'application/zip'],
])

/**
 * 浏览器可以**内联**预览的类型，逐字对齐 Kotlin `SAFE_INLINE_MEDIA_TYPES`。
 *
 * 白名单而不是黑名单：`text/html` / `image/svg+xml` / XML / JavaScript 都能在
 * 同源下执行脚本，落在黑名单外一次就是一次存储型 XSS。实测（`f16.py`）：
 * `a.html` 与 `a.svg` 落 `attachment`，`a.png` / `a.jpg` / `a.mp4` / `a.mp3` 落
 * `inline`。
 */
const SAFE_INLINE_MEDIA_TYPES: ReadonlySet<string> = new Set([
  'audio/aac',
  'audio/flac',
  'audio/mp4',
  'audio/mpeg',
  'audio/ogg',
  'audio/wav',
  'audio/webm',
  'audio/x-wav',
  'image/avif',
  'image/bmp',
  'image/gif',
  'image/jpeg',
  'image/png',
  'image/vnd.microsoft.icon',
  'image/webp',
  'image/x-icon',
  'video/mp4',
  'video/mpeg',
  'video/ogg',
  'video/quicktime',
  'video/webm',
])

/**
 * RFC 9110 的 token 字符集（`ContentType.parse` 对 type / subtype 的要求）。
 *
 * 用它判「存储的类型串是不是一个合法 MIME」，而不是自己写一个宽松版：
 * `not-a-mime` 在 JVM 上是 `BadContentTypeFormatException` → 响应头回落
 * `application/octet-stream`（`f16.py` 实测）。
 */
const TOKEN = "[!#$%&'*+.^_`|~0-9A-Za-z-]+"
const CONTENT_TYPE_PATTERN = new RegExp(`^${TOKEN}/${TOKEN}(?:\\s*;[\\s\\S]*)?$`)

/**
 * Kotlin `resolveContentType(type, name)`。
 *
 * 三步：显式类型 → 按扩展名猜 → `application/octet-stream`。
 *
 * `type` 要 trim（`" text/plain "` 合法），`name` **不 trim**（理由见文件头
 * 最后一节）。`name` 为空串时第 2 步必然落空 —— `x.txt ` 那条实测就是这么来的。
 */
export function resolveContentType(type: string | null | undefined, name: string | null | undefined): string {
  const declared = type?.trim()
  if (declared !== undefined && declared.length > 0) {
    return declared
  }
  return guessContentTypeOf(name ?? '') ?? DEFAULT_CONTENT_TYPE
}

/** 按扩展名猜类型；表外 / 没有扩展名回 `null`（而不是兜底值，兜底归调用方）。 */
export function guessContentTypeOf(name: string): string | null {
  const dot = name.lastIndexOf('.')
  if (dot < 0) {
    return null
  }
  return EXTENSION_CONTENT_TYPES.get(name.slice(dot + 1).toLowerCase()) ?? null
}

/**
 * Kotlin `completeFileName(name, contentType)`：名字没有扩展名时按
 * {@link MIME_EXTENSIONS} 补一个。
 *
 * 实测（`f16.py`）：`no-ext` + `text/plain` → `no-ext.txt`。名字**已经有**非空
 * 扩展名时原样返回（`a.bin` + `text/plain` 不会变成 `a.bin.txt`）。
 */
export function completeFileName(name: string, contentType: string): string {
  const dot = name.lastIndexOf('.')
  if (dot >= 0 && name.slice(dot + 1).length > 0) {
    return name
  }
  const extension = MIME_EXTENSIONS.get(contentType)
  return extension === undefined ? name : `${name}${extension}`
}

/** 一条文件内容响应的两个头部判据。 */
export interface StoredContentType {
  /** 直接写进 `Content-Type` 的值。 */
  readonly header: string
  /** 写进 `Content-Disposition` 的处置方式。 */
  readonly disposition: 'inline' | 'attachment'
}

/**
 * 落库的 `type` → 响应头。
 *
 * ## 两件事都是实测过的细节
 *
 * | 落库的 type | `Content-Type` | 处置 |
 * | --- | --- | --- |
 * | `NULL` / `''` | `application/octet-stream` | attachment |
 * | `not-a-mime` | `application/octet-stream` | attachment |
 * | `TEXT/HTML` | **`TEXT/HTML`**（原样，大小写不动） | attachment |
 * | `image/png; charset=utf-8` | **原样**（参数保留） | **inline** |
 *
 * 第 3、4 行说明「原样回显」：JVM 的 `ContentType.parse()` 只用来**校验**与取
 * `type/subtype`，写响应头时用的是解析出的对象的 `toString()`，而它保留了
 * 原始大小写与参数。所以这里保留原串，只在小写化之后判 inline 白名单。
 */
export function storedContentTypeOf(type: string | null | undefined): StoredContentType {
  const raw = type?.trim()
  if (raw === undefined || raw.length === 0 || !CONTENT_TYPE_PATTERN.test(raw)) {
    return { header: DEFAULT_CONTENT_TYPE, disposition: 'attachment' }
  }
  // `TEXT/HTML; charset=x` → `text/html`：处置判据只看 type/subtype，不看参数。
  const mediaType = raw.split(';', 1)[0]?.trim().replace(/\s*\/\s*/, '/').toLowerCase() ?? ''
  return {
    header: raw,
    disposition: SAFE_INLINE_MEDIA_TYPES.has(mediaType) ? 'inline' : 'attachment',
  }
}

/**
 * Kotlin `ContentType.contentDisposition()` 的 `Content-Disposition` 串。
 *
 * 引号规则是实测的（`f16.py`）。Ktor 的 `ContentDisposition.toString()` 对每个字符：
 *
 * | 输入 filename | 输出 |
 * | --- | --- |
 * | `a.txt` | `filename=a.txt` |
 * | `with space.txt` | `filename="with space.txt"` |
 * | `quote".txt` | `filename="quote\".txt"` |
 * | `中文名字.txt` | `filename=????.txt` |
 * | `中文 空格.png` | `filename="?? ??.png"` |
 *
 * 两条规则合起来看就一种解释：**引号判定看原始串**里有没有 tspecial（空格、
 * `"`、`/`、`?` 之类）；判定为需要引号后，再逐字符转义 —— `"` 写成 `\"`，
 * 可打印 ASCII 原样，**其余（含全部非 ASCII）写成 `?`**。
 *
 * 「先转义再判引号」写不出来：`中文名字.txt` 转义后是 `????.txt`，而 `?` 本身
 * 是 tspecial，那样它会变成带引号的 `"????.txt"`，与 JVM 的 `????.txt` 分叉。
 *
 * 非 ASCII 被抹成 `?` 是 Ktor 的既有行为（HTTP 头是 latin-1），**不是**本仓的选择；
 * 迁移的判据是「同一请求两端同字节」，所以这里照做。前端要显示原名应该读
 * `infra_file.name`，不要解 `Content-Disposition`。
 */
export function contentDispositionOf(kind: 'inline' | 'attachment', fileName: string): string {
  return `${kind}; filename=${quoteParameterValue(fileName)}`
}

/** `Content-Disposition` 的 tspecial 集合（RFC 9110 §5.6.2 的 tspecials）。 */
const TSPECIALS = new Set(['(', ')', '<', '>', '@', ',', ';', ':', '\\', '"', '/', '[', ']', '?', '=', '{', '}', ' ', '\t'])

function quoteParameterValue(value: string): string {
  const needsQuotes = Array.from(value).some((char) => TSPECIALS.has(char))
  const escaped = Array.from(value)
    .map((char) => {
      if (char === '"') return '\\"'
      const code = char.codePointAt(0) ?? 0
      return code >= 0x20 && code <= 0x7e ? char : '?'
    })
    .join('')
  return needsQuotes ? `"${escaped}"` : escaped
}
