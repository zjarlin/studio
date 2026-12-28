/**
 * Excel 三端点的**协议翻译**：`export-excel` / `get-import-template` / `import`。
 *
 * ## 为什么这一层在 `system-api` 而不是某个功能包
 *
 * 三个端点的**语义**（表头合并、字典归一、类型强转、容器编码）在
 * `operations.ts`；但把「HTTP 请求」翻译成那层的入参还有一段纯协议工作：
 *
 * ```
 * query ──► conditions        （导出：全量透传 + 重复键取第一个）
 * 请求体 ─► { bytes, 布尔 }    （导入：6 步判据，逐 part 顺序不可换）
 * ExcelFile ─► Response       （两个响应头 + 裸字节，不套信封）
 * 异常 ────► 400 平台错误      （ExcelValidationError 是语义层唯一的失败类型）
 * ```
 *
 * 这四件事在 Kotlin 侧住在 `CrudExcelController`（`routing/controller`），
 * 与模型无关 —— 岗位、角色、用户、四张日志表**逐字相同**。第一份实现在
 * `system-post` 的 `post-controller.ts` 里，角色要用同一套时就必须下沉：
 * 复制第二份的后果不是「多几个函数」，而是「`updateSupport` 的宽容/严格两条
 * 通道在角色上悄悄变成一种」，而那是最难在两端对齐的一处语义。
 *
 * ### 与 `multipart.ts` 的分工
 *
 * 平台层的 `parseMultipartFormData` 是**严格**版（只认 `multipart/form-data`，
 * 给 `/infra/file/*` 与 IoT 证书用）。Excel 导入用的是**宽松**版
 * `parseMultipartBody`（任意 `multipart/*`）—— 182 实测 `CrudExcelController`
 * 直接 `receiveMultipart()`、不校验子类型，`multipart/mixed` 能导入。
 * 两条判据各自成立，**不要合并**。
 *
 * ## 两处最容易搞反的次序（都是 182 逐条实测的）
 *
 * 1. **query 上的 `updateSupport` 先于 Content-Type 判据**：Kotlin 的
 *    `val updateSupport: Boolean? by request.queryParameters` 是
 *    `receiveCrudExcelUpload()` 的第一行，委托求值先于 `receiveMultipart()`。
 *    于是「重复键 + 垃圾 Content-Type」报的是 `请求参数 updateSupport 格式错误`。
 * 2. **逐 part 判，先撞上哪条报哪条**：`updateSupport` 的非法值在 `file` part
 *    之前 → 报布尔；文件超限在它之前 → 报 10 MB。所以不能「先扫文件再扫布尔」。
 */
import { platformError } from '@zjarlin/platform-http-contract/shared'
import { rawRouteResponse, type RawRouteResponse } from '@zjarlin/platform-http-contract/shared'
import { isMultipartContentType, parseMultipartBody } from '@zjarlin/platform-wire/backend'

import { legacySingleParameter } from '../legacy-parameters.ts'
import { ExcelValidationError, type ExcelFile } from './operations.ts'

/**
 * `Response` 第一个参数的类型，**从构造签名取**而不是写 `BodyInit`。
 *
 * 与 `system-file/backend/service/file-content.ts` 同一手法：`BodyInit` 来自 lib，
 * 本包 tsconfig 的 `lib` 只有 `ESNext`（无 DOM），那份别名来自 `@types/bun` 的
 * undici；宿主 `backend-ts` 则同时有 DOM 与 bun。写 `BodyInit` 会让本文件在两个
 * tsconfig 下指向可能不同的别名，而 `ConstructorParameters<typeof Response>[0]`
 * 永远等于「本环境下真正被接受的那个类型」。
 */
type ResponseBody = ConstructorParameters<typeof Response>[0]

/** `CrudExcelController.MAX_EXCEL_FILE_BYTES` —— 单个 `file` part 的上限。 */
export const MAX_EXCEL_FILE_BYTES = 10 * 1024 * 1024

/**
 * 一个 Excel 文件 → 裸二进制响应（不走信封）。
 *
 * 两个头逐字照抄 `CrudExcelController.respondCrudExcel`：
 *
 * - `Content-Disposition: attachment; filename*=UTF-8''<URL 编码>`
 *   （编码后把 `+` 换回 `%20`：`URLEncoder` 用 `+` 表示空格，而 RFC 5987 要 `%20`）；
 * - `Content-Type` 按**文件后缀**选，`.xls` → `application/vnd.ms-excel`，其余 xlsx。
 *
 * 不套信封的理由见 Kotlin `call.respondBytes`：这一条响应体就是文件本身，
 * 前端 `request.download()` 直接把它当 Blob 落盘；套上 `{code, data}` 会让
 * 用户双击打开一个 JSON。
 */
export function excelFileResponse(file: ExcelFile): RawRouteResponse {
  const encoded = encodeURIComponent(file.fileName).replace(/[!'()*]/g, (character) =>
    `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  )
  const headers = new Headers({
    'content-type': file.fileName.toLowerCase().endsWith('.xls')
      ? 'application/vnd.ms-excel'
      : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'content-disposition': `attachment; filename*=UTF-8''${encoded}`,
  })
  /**
   * `content-length` 必须由这里写：`HEAD` 的长度只有生产者知道。
   *
   * 适配器按 Ktor `AutoHeadResponse` 的形状把正文丢掉、造一个 `body: null` 的响应，
   * 而那之后运行时**再也量不到**原来的字节数（实测 `Bun.serve` 在 `body: null` 上
   * 直接发 `Content-Length: 0`）—— 于是修前 `HEAD /system/user/export-excel` 说的是
   * 「这个文件是 0 字节」，而 JVM 说的是 `26112`。前端拿这个值判进度与断点续传。
   */
  headers.set('content-length', String(file.bytes.byteLength))
  return rawRouteResponse(new Response(file.bytes as unknown as ResponseBody, { status: 200, headers }))
}

/**
 * 导出的条件：**每个键取第一个值**（Kotlin `queryParameters.entries().associate { … }`）。
 *
 * 与六个别名的条件解析有一处不同：那边只认契约 `queryFields` 里的参数
 * （`pageNo` / `pageSize` 与其它键被忽略），而导出这里是**全量透传** ——
 * Kotlin 的 `associate { … }` 把整个 query 交给 `operations.page(1, -1, conditions)`，
 * 由 `buildParameterCondition` 按 `queryFields` 自己挑。理由：导出的「与页面同一套
 * 筛选」是契约承诺，而哪些键算筛选属于契约（`queryFields`）的职责，不在路由层枚举。
 *
 * ## 重复键：取**第一个**，不是最后一个
 *
 * `StringValues.entries()` 在 Ktor 里对重复键**只产出一次**，value 是
 * `get(name)` 的结果 = 第一个值。所以 `?code=e&code=z` 与 `?code=e` 同义
 * （182 两向都实测过：前者 80 行含 e，后者 0 行）。早先用
 * `for (const [key, value] of query.entries())` 逐个赋值等价于「后者覆盖前者」，
 * 与 JVM 相反。
 *
 * 空值（`?status=`）**保留**成空串：`parameterValues` 的「逗号切分 + 丢空段」
 * 会把它变成「没给」，与 `?status=` 在 JVM 上不过滤同义；而 `?status=,0`
 * 必须按 `0` 过滤，压掉空串就变成不过滤了。
 */
export function excelExportConditionsOf(
  query: URLSearchParams,
): Readonly<Record<string, readonly string[]>> {
  const conditions: Record<string, readonly string[]> = {}
  for (const key of new Set(query.keys())) {
    const first = query.getAll(key)[0]
    if (first !== undefined) {
      conditions[key] = [first]
    }
  }
  return conditions
}

/** 一次 `POST /import` 解析出来的东西。 */
export interface ExcelUpload {
  readonly bytes: Uint8Array
  readonly updateSupport: boolean
}

/**
 * `CrudExcelController.receiveCrudExcelUpload` 的翻译（6 步判据）。
 *
 * | 步 | 判据 | 结果 |
 * | --- | --- | --- |
 * | 1 | query 上的 `updateSupport` 重复键 | 400 `请求参数 updateSupport 格式错误` |
 * | 2 | 不是任意 `multipart/*` | 400 `请求体缺失、格式错误或 Content-Type 不受支持` |
 * | 3 | 结构坏了（缺 boundary / 缺分隔符） | 400 `请求体不是合法的 multipart/form-data` |
 * | 4 | 逐 part 顺序：`file` 超 10MB → `Excel 文件不能超过 10 MB`；`updateSupport` 非法 → `请求参数 updateSupport 必须是 true 或 false` | |
 * | 5 | 没有 `file` part | 400 `Excel 文件不能为空` |
 * | 6 | 都正常 | 交给语义层 |
 *
 * 第 2 步的文案是**实测**的：非 multipart 打 `POST /system/post/import` 时
 * Kotlin 抛的是 `ContentTransformationException`（`receiveMultipart()` 之前那层），
 * 落到 `StatusPages` 的 body-shape 分支 —— **不是**
 * `请求必须使用 multipart/form-data`（那是 `/infra/file/upload` 的
 * `requireMultipart()` 才有的文案）。两条端点两条文案，不要合并。
 *
 * 第 3 步的 `请求体不是合法的 multipart/form-data` **没有** JVM 对照：
 * 结构真的坏掉时 Ktor 抛未分类 `IOException` → 500。TS 侧统一成 400（台账记账）。
 */
export function excelUploadOf(rawBytes: Uint8Array | undefined, request: Request): ExcelUpload {
  // ① query 通道**最先**读，先于 Content-Type 判据（见文件头第 1 条）。
  const query = new URL(request.url).searchParams
  let updateSupport = lenientQueryBooleanOf(legacySingleParameter(query, 'updateSupport'))
  const contentType = request.headers.get('content-type')
  if (!isMultipartContentType(contentType)) {
    // 与 `PlatformWeb.kt` 的 `respondRequestBodyError()` 逐字相同。
    throw platformError('validation', '请求体缺失、格式错误或 Content-Type 不受支持')
  }
  const parts = parseMultipartBody(contentType, rawBytes ?? new Uint8Array(0))
  let fileBytes: Uint8Array | null = null
  for (const part of parts) {
    // 逐 part 判，顺序就是 Kotlin `forEachPart {}` 的顺序（见文件头第 2 条）。
    if (part.fileName !== null) {
      if (part.name === 'file') {
        if (part.bytes.length > MAX_EXCEL_FILE_BYTES) {
          throw platformError('validation', 'Excel 文件不能超过 10 MB')
        }
        fileBytes = part.bytes
      }
      continue
    }
    if (part.name === 'updateSupport') {
      updateSupport = strictFormBooleanOf(new TextDecoder('utf-8').decode(part.bytes))
    }
  }
  if (fileBytes === null) {
    throw platformError('validation', 'Excel 文件不能为空')
  }
  return { bytes: fileBytes, updateSupport }
}

/**
 * 跑一次导入，把 {@link ExcelValidationError} 翻成 400 平台错误。
 *
 * `importExcel` 把「表头不匹配 / 缺必填 / 强转失败 / 解析失败」全部表达成**同一个
 * 异常类型**（语义层只关心「这是用户输入的问题」），而平台层认的是 `kind` + `status`
 * 那个形状。不翻的话这些 400 会一路冒到 `normalizeError` 变成
 * `500 服务器内部错误` —— 实测过一次：垃圾字节打回来是 500，而 JVM 是
 * `400 Excel 文件解析失败…`。
 *
 * 其余异常照旧抛出（写库失败是 500，不是 400）。
 */
export async function withExcelValidation<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch (error) {
    if (error instanceof ExcelValidationError) {
      throw platformError('validation', error.message)
    }
    throw error
  }
}

/**
 * query 通道：`String?.toBoolean()` 的语义 —— 只有 `"true"`（trim、大小写不敏感）
 * 为真，其余（含 `null`、空串、`abc`、`1`）一律 **false**，不抛错。
 *
 * 这是 Kotlin 委托 `Boolean?` 的行为：`queryParameters.get(name)?.toBoolean()`。
 * 于是 `?updateSupport=abc` 与 `?updateSupport=false` 在 JVM 上**同义**
 * （182 实测：都插入 6 行）。写成严格版会让 `?updateSupport=abc` 从 200 变 400。
 */
export function lenientQueryBooleanOf(value: string | null): boolean {
  return value?.trim().toLowerCase() === 'true'
}

/**
 * form part 通道：`String?.toOptionalBoolean("updateSupport")` 逐字翻译。
 *
 * 空白 → `false`（Kotlin 的 `isNullOrBlank()` → `null`，调用方 `?: false`）；
 * `true` / `false`（trim、大小写不敏感）→ 布尔；其余 **400**。
 *
 * 与 {@link lenientQueryBooleanOf} 的分工是两条**不同**的通道语义，
 * 合并任意一侧都会让一条实测行为分叉。
 */
export function strictFormBooleanOf(value: string): boolean {
  const trimmed = value.trim()
  if (trimmed.length === 0) {
    return false
  }
  const normalized = trimmed.toLowerCase()
  if (normalized === 'true') {
    return true
  }
  if (normalized === 'false') {
    return false
  }
  throw platformError('validation', '请求参数 updateSupport 必须是 true 或 false')
}
