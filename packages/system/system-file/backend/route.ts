/**
 * `/infra/file` 的 8 条旧协议路由。
 *
 * 逐条对齐 Kotlin `StoredFileController.installEndpoints()`。**没有**通用 CRUD：
 * 那个 Controller 只装了这 8 条自己写的端点，`page` / `get` / `create` /
 * `delete-list` / `presigned-url` 与整个 `/infra/file-config/**` 在真 JVM 上全是 404
 * （`/root/wt-probe/f8.py` 逐条打过），见 `contract.ts` 的文件头。
 *
 * | 端点 | 方法 | 匿名 | `rawBody` | `rawResponse` |
 * | --- | --- | --- | --- | --- |
 * | `/upload` | POST | ✔ | ✔ | |
 * | `/upload-with-id` | POST | ✔ | ✔ | |
 * | `/upload-stream-with-id` | POST | ✔ | ✔ | |
 * | `/upload-folder` | POST | ✔ | ✔ | |
 * | `/content/:id` | GET | ✔ | | ✔ |
 * | `/upload-progress` | GET | | | |
 * | `/upload-progress/stream` | GET | | | ✔（SSE 正文不能套 JSON 信封） |
 * | `/delete` | DELETE | | | |
 *
 * ## 两个开关**分开**标，它们在真实端点上并不同时出现
 *
 * `rawBody`（收原始字节）与 `rawResponse`（原样回字节）是两件正交的事：上传四条
 * 收 multipart 但回 JSON 信封，`content` 回字节但请求体是空的。合成一个开关的后果
 * 是上传响应丢掉信封（前端 `.data` 变成 `undefined`）。实现与实测口径见
 * `platform-http/backend/route-app.ts` 的 `RouteMeta`。
 *
 * ## 匿名矩阵是 JVM 的快照，不许为了让用例变绿而改
 *
 * `f8.py` 逐格打出来的（每格 `状态码|信封 code`，四列依次 GET/POST/PUT/DELETE）：
 *
 * ```
 * "/infra/file/upload":                 "405|- 200|400 405|- 405|-"
 * "/infra/file/upload-with-id":         "405|- 200|400 405|- 405|-"
 * "/infra/file/upload-stream-with-id":  "405|- 200|400 405|- 405|-"
 * "/infra/file/upload-folder":          "405|- 200|400 405|- 405|-"
 * "/infra/file/content/1":              "200|1001003001 404|404 404|404 404|404"
 * "/infra/file/upload-progress":        "200|401 405|- 405|- 405|-"
 * "/infra/file/upload-progress/stream": "200|401 405|- 405|- 405|-"
 * "/infra/file/delete":                 "405|- 405|- 405|- 200|401"
 * ```
 *
 * 四处必须照抄的细节：
 *
 * 1. **`POST /upload` 匿名是 `200|400`**，不是 401：这条路由匿名可进，400 是因为
 *    没带 multipart 体（`请求必须使用 multipart/form-data`）。
 * 2. **`GET /content/1` 匿名是 `200|1001003001`**：匿名可以进这条路由，拿不到数据
 *    是因为 id=1 那行不存在。其余方法 404 —— 动态路径的方法不匹配在 Ktor 上是 404
 *    （方法选择器挂在叶子上），静态路径才是 405。
 * 3. **`upload-progress/stream` 必须注册**：JVM 上匿名给 401 而不是 404。不注册会让
 *    矩阵变成 `404|404`，等于对外宣称「这条端点没迁」。它是 SSE，正文是流，
 *    套不了 JSON 信封，所以标 `rawResponse`。
 * 4. **`/delete` 是 `DELETE` 且要令牌**：`GET /delete` 在 JVM 上是 405（静态路径）。
 */
import { userIdOf, type HttpContext } from '@zjarlin/platform-http/shared'
import { platformError } from '@zjarlin/platform-http/shared'
import {
  legacyIdentifier,
  legacySingleParameter,
  type LegacyRouteDetail,
} from '@zjarlin/system-api/backend'
import { defineRouteApp, type RouteApp } from '@zjarlin/platform-http/backend'
import type {
  FileUploadInput,
  FileUploadOutput,
  FileUploadProgressOutput,
  StoredFileView,
} from './contract.ts'
import {
  addStagedFileBytes,
  lenientBooleanOf,
  optionalTextOf,
  requiredLongOf,
  requiredTextOf,
  strictBooleanOf,
  validateFileContentLength,
} from './parameters.ts'
import { parseMultipartFormData, type MultipartPart } from '@zjarlin/platform-http/backend'
import { sha256Hex } from './digest.ts'
import { isTerminalStatus } from './model/upload-progress.ts'
import type { FileApplicationService } from './service/file-application.ts'
import { storedFileResponse } from './service/file-content.ts'
import type { FileUploadProgressService } from './service/upload-progress.ts'

/** 与 Kotlin `StoredFileController.routeKey` 逐字一致。 */
export const FILE_ROUTE_KEY = '/infra/file'

/**
 * 这八条在接口库里归到哪一栏。
 *
 * 这是**唯一**一个中文栏目名，八条共用：`/infra/file/**` 在旧协议里就是一个 Controller，
 * 拆成「上传 / 下载 / 进度」三栏会让接口库里的八张卡片散在三个抽屉里 —— 而调用方
 * （前端上传控件、预览弹窗）从来是连着用的。
 */
const FILE_DOC_TAG = '文件管理'

/**
 * 一条端点的文档字段，直接喂给 `defineRouteApp` 的 `{ detail }`。
 *
 * ## 为什么不复用 `crudDetailOf`
 *
 * 那九句是「新建 / 分页查询 / 导出…」+ 对象名，前提是**同一张表的标准 CRUD**。
 * 这八条一条 CRUD 都没有：四条收 multipart 字节、一条回文件字节、一条是 SSE 流。
 * 硬套词表会得到「新建文件」「分页查询文件」——那是**错的**，而且错得很安静
 * （编译通过、用例通过，只有接口库那几张卡片的标题说不通）。
 *
 * 同一条判据见 `scada-asset/backend/route.ts` 的 `assetDetailOf` 与
 * `iot-device/backend/controller/asset-controller.ts` 的 `GRAPH_SUMMARIES`。
 */
function fileDocOf(summary: string): LegacyRouteDetail {
  return { summary, tags: [FILE_DOC_TAG] }
}

/**
 * `content/:id` 的路径段下标（0 起）。
 *
 * 转发进来的路径带 `routeKey`（`RouteAppRequest.path` 的定义是「去掉 API 前缀」，
 * 不是「去掉 routeKey」）：`/infra/file/content/1` 切出来是
 * `['', 'infra', 'file', 'content', '1']`，所以 id 在第 **4** 段。
 *
 * 不用 Elysia 的 `params.id`：与 `system-runtime-crud` / `scada-asset` 同一条理由
 * （`%2F` 不解码、解码失败时 `undefined`）。对纯数字 id 两者的结果一样，但
 * 「同一个仓库里取动态段只有一种写法」这件事比省一行重要。
 */
const CONTENT_ID_SEGMENT = 4

/** 一个 multipart 文件 part 读完之后的形状（Kotlin `StagedFile` 的内存版）。 */
interface StagedFile {
  readonly fileName: string | null
  readonly contentType: string | null
  readonly contentLength: number
  readonly contentSha256: string
  readonly bytes: Uint8Array
}

/**
 * 把 part 读成 {@link StagedFile}（Kotlin `stageFile()`）。
 *
 * Kotlin 先写临时文件再算摘要；这里字节已经在内存里，所以只算摘要。
 * `contentLength` 用**实际字节数**而不是 part 头里的 `Content-Length`：part 头
 * 那一位经常缺失，缺失时 Kotlin 也是在写完临时文件之后用 `Files.size()`。
 */
async function stagePart(part: MultipartPart): Promise<StagedFile> {
  return {
    fileName: part.fileName,
    contentType: part.contentType,
    contentLength: part.bytes.byteLength,
    contentSha256: await sha256Hex(part.bytes),
    bytes: part.bytes,
  }
}

/**
 * 解析上传四条共同的请求体。
 *
 * `rawBytes` 是 `platform-http` 为 `detail.rawBody === true` 的端点准备的原始字节；
 * `undefined` 只有一个来源：**忘了在路由上标 `rawBody`**。那时 `forwardedRequest`
 * 没转发体，`request.formData()` 会抛 `Body already used` 之类的远端错误，
 * 排查方向会完全错（看起来像客户端发的体有问题）。所以这里显式报装配缺陷。
 */
function parseUploadBody(
  rawBytes: Uint8Array | undefined,
  request: Request,
): readonly MultipartPart[] {
  return parseMultipartFormData(request.headers.get('content-type'), bytesOf(rawBytes))
}

/**
 * 取转发的原始字节；`undefined` 说明路由**没标 `rawBody`**。
 *
 * 上传四条（含 `upload-stream-with-id` 那条裸字节的）都必须走这里，**不能**
 * `await request.arrayBuffer()`：转发的 `Request` 没有 body（正文挂在
 * {@link RAW_BYTES} 符号上，见 `platform-http` 的 `forwardedRequest`），
 * 在它上面读体得到的是 0 字节 —— 而 `upload-stream-with-id` 会把这个 0 字节
 * 与查询串的 `size` 一比，报出 `文件大小与实际内容不一致`。
 * 那条错误看起来像「客户端没把体发完」，排查方向完全是错的。
 */
function bytesOf(rawBytes: Uint8Array | undefined): Uint8Array {
  if (rawBytes === undefined) {
    throw new Error(
      'system-file: 这条路由没有声明 detail.rawBody，请求体没有被转发。'
      + '上传端点必须标 rawBody（见 backend/route.ts 文件头的开关表）。',
    )
  }
  return rawBytes
}

/**
 * `upload` / `upload-with-id` 的公共前半段（Kotlin `receiveSingleUpload()`）。
 *
 * 次序与 Kotlin 一致：`file` part 有且只有一个 → 表单字段 `directory` /
 * `keepOriginalName` → 拼成 `FileUploadInput`。
 *
 * 表单字段里的 `keepOriginalName` 是**严格**布尔：`maybe` → 400
 * `请求参数 keepOriginalName 必须是 true 或 false`（`f9.py`）。同一个词在
 * `upload-stream-with-id` 的查询串里是**宽松**的（只认 `"true"`，其余当假，
 * `f12.py`）—— 两条入口的严格度来自 Kotlin 的两套转换，所以是两个函数。
 */
async function receiveSingleUpload(
  parts: readonly MultipartPart[],
  userId: string | null,
): Promise<FileUploadInput> {
  let staged: StagedFile | null = null
  let directory: string | null = null
  let keepOriginalName = false
  for (const part of parts) {
    if (part.fileName !== null) {
      // 只认名为 `file` 的文件 part；别的名字直接跳过（Kotlin 的 `part.name == "file"`）。
      if (part.name !== 'file') {
        continue
      }
      if (staged !== null) {
        // 两个 `file` part：与「一个都没有」同一句文案（`f9.py` 实测）。
        throw platformError('validation', '文件附件不能为空且只能上传一个文件')
      }
      staged = await stagePart(part)
      continue
    }
    if (part.name === 'directory') {
      directory = partText(part)
    } else if (part.name === 'keepOriginalName') {
      keepOriginalName = strictBooleanOf(partText(part), 'keepOriginalName', false)
    }
  }
  if (staged === null) {
    throw platformError('validation', '文件附件不能为空且只能上传一个文件')
  }
  const trimmedDirectory = directory?.trim()
  return {
    // 名字用**原始**文件名（不 trim）：MIME 猜想看的是原文，见 `model/content-type.ts`。
    name: staged.fileName,
    directory: trimmedDirectory !== undefined && trimmedDirectory.length > 0 ? trimmedDirectory : null,
    contentType: staged.contentType,
    contentLength: staged.contentLength,
    contentSha256: staged.contentSha256,
    keepOriginalName,
    // 单文件端点的 `publicAccess` 恒为 `true`：Kotlin `FileUploadInput` 的
    // `publicAccess` 默认值就是 `true`（`StagedFile.toRequest()` 没给它赋值），
    // 与 `V20260811_190000__add_file_public_access.sql` 的 `DEFAULT TRUE` 一致。
    publicAccess: true,
    bytes: staged.bytes,
    userId,
  }
}

/** 一个非文件 part 的文本值（字段值是 UTF-8 字节）。 */
function partText(part: MultipartPart): string {
  return new TextDecoder().decode(part.bytes)
}

/**
 * `upload-folder`（Kotlin `receiveFolderUpload()` + `uploadFiles()`）。
 *
 * `files` 与 `relativePaths` 是**按位置配对**的两个多值 part，所以数量必须相等；
 * 不相等是 `files 与 relativePaths 数量不一致`（`f9.py` 实测）。
 *
 * 路径归一（Kotlin `normalizeRelativePath()`）：trim、反斜杠归一、去掉 `./` 前缀与
 * 前导 `/`、丢掉空段；结果为空或含 `.` / `..` → `文件相对路径不合法`。
 *
 * 目录（Kotlin `joinDirectory()`）：根目录与相对目录各 trim 掉两端的 `/` 之后用 `/`
 * 连接，空段丢掉。累计大小上限用 `addStagedFileBytes()`，文案是
 * `上传文件总大小不能超过 …` —— 与单文件的 `文件大小不能超过 …` **不同**，
 * 前端据此区分「某个文件太大」与「整批太大」。
 *
 * 返回的是落库后的 `path` 数组（**不是** url）：`f8.py` 实测 `upload-folder` 的
 * `data` 是 `["probe-folder/2026/11/24/<uuid>.txt", …]`。
 */
async function receiveFolderUpload(
  parts: readonly MultipartPart[],
  service: FileApplicationService,
  userId: string | null,
): Promise<readonly string[]> {
  const files: StagedFile[] = []
  const relativePaths: string[] = []
  let directory: string | null = null
  let keepOriginalName = false
  let stagedBytes = 0
  for (const part of parts) {
    if (part.fileName !== null) {
      if (part.name !== 'files') {
        continue
      }
      const staged = await stagePart(part)
      // 先累计再入列：超限时这一批整个失败，不会留下「前几个已落库」的半批。
      stagedBytes = addStagedFileBytes(stagedBytes, staged.contentLength)
      files.push(staged)
      continue
    }
    if (part.name === 'relativePaths') {
      relativePaths.push(partText(part))
    } else if (part.name === 'directory') {
      directory = partText(part)
    } else if (part.name === 'keepOriginalName') {
      keepOriginalName = strictBooleanOf(partText(part), 'keepOriginalName', false)
    }
  }
  if (files.length === 0) {
    throw platformError('validation', 'files 不能为空')
  }
  if (files.length !== relativePaths.length) {
    throw platformError('validation', 'files 与 relativePaths 数量不一致')
  }
  const paths: string[] = []
  for (let index = 0; index < files.length; index += 1) {
    const file = files[index]
    const rawPath = relativePaths[index]
    if (file === undefined || rawPath === undefined) {
      continue
    }
    const relativePath = normalizeRelativePath(rawPath)
    const slash = relativePath.lastIndexOf('/')
    const stored = await service.upload({
      name: slash < 0 ? relativePath : relativePath.slice(slash + 1),
      directory: joinDirectory(directory, slash < 0 ? '' : relativePath.slice(0, slash)),
      contentType: file.contentType,
      contentLength: file.contentLength,
      contentSha256: file.contentSha256,
      keepOriginalName,
      publicAccess: true,
      bytes: file.bytes,
      userId,
    })
    paths.push(stored.path)
  }
  return paths
}

/** Kotlin `normalizeRelativePath()`。 */
function normalizeRelativePath(relativePath: string): string {
  const normalized = relativePath
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/^\/+/, '')
  const segments = normalized.split('/').filter((segment) => segment.length > 0)
  if (segments.length === 0 || segments.some((segment) => segment === '.' || segment === '..')) {
    throw platformError('validation', '文件相对路径不合法')
  }
  return segments.join('/')
}

/** Kotlin `joinDirectory()`：两段各 trim 掉两端的 `/`，空的丢掉，剩下的用 `/` 连。 */
function joinDirectory(root: string | null, relative: string | null): string | null {
  const segments = [trimSlashes(root), trimSlashes(relative)]
    .filter((segment): segment is string => segment !== null)
  const joined = segments.join('/')
  return joined.length === 0 ? null : joined
}

function trimSlashes(value: string | null): string | null {
  if (value === null) return null
  const trimmed = value.trim().replace(/^\/+/, '').replace(/\/+$/, '')
  return trimmed.length === 0 ? null : trimmed
}

/** `{id, url}`（Kotlin `toFileUploadOutput()`）。 */
function fileUploadOutputOf(file: StoredFileView): FileUploadOutput {
  return { id: file.id, url: file.url }
}

/**
 * `upload-stream-with-id`：查询串给元数据、请求体是裸字节。
 *
 * ## 六个查询参数，两条严格度不同
 *
 * | 参数 | 缺失 | 空串 |
 * | --- | --- | --- |
 * | `uploadId` | 400 `请求参数 uploadId 不能为空` | 400 `uploadId 不能为空`（服务层文案） |
 * | `name` | 400 `请求参数 name 不能为空` | **合法**（文件名退化成 uuid，`f12.py`） |
 * | `size` | 400 `请求参数 size 不能为空` | 400 `请求参数 size 格式错误` |
 * | `type` / `directory` | `null` | 原样（`resolveContentType` 再判空） |
 * | `keepOriginalName` | `false` | `false`（**宽松**：只认 `"true"`） |
 *
 * 最后一行与 multipart 表单字段那条**故意不同**：`?keepOriginalName=maybe` 在 JVM 上
 * 是正常上传（`f12.py`），而表单字段里同一句是 400（`f9.py`）。
 *
 * ## 大小校验三道，次序不能动
 *
 * 1. `validateFileContentLength(size)` —— 先判 `<= 0` 与 `> Int.MAX_VALUE`
 *    （`f12.py`：`?size=0` → `文件内容不能为空`；`?size=2147483648` →
 *    `文件大小不能超过 2147483647 字节`）；
 * 2. `Content-Length` 与 `size` 不一致 → `文件大小与请求体长度不一致`
 *    （读的是转发请求上的 `content-length` 头：`platform-http` 对声明了
 *    `rawBody` 的端点**保留**这个头，正是为了这条判据）；
 * 3. 实际字节数与 `size` 不一致 → `文件大小与实际内容不一致`。
 *
 * 三道文案各不相同，前端据此区分「参数填错」与「传输被截断」。
 *
 * ## 进度：起、报、成/败各一次
 *
 * Kotlin 每 256 KiB 报一次（它逐块读流）；本仓的体是 `platform-http` 一次
 * `readRawBytes()` 读出来的整块字节，所以只能按阶段报 —— 见
 * `service/upload-progress.ts` 文件头第三节，已记台账。
 */
async function receiveStreamUpload(
  bytes: Uint8Array,
  request: Request,
  service: FileApplicationService,
  progress: FileUploadProgressService,
  userId: string | null,
): Promise<StoredFileView> {
  const query = searchParamsOf(request)
  const uploadId = requiredTextOf(query, 'uploadId')
  const name = requiredTextOf(query, 'name')
  const size = requiredLongOf(query, 'size')
  const type = optionalTextOf(query, 'type')
  const directory = optionalTextOf(query, 'directory')
  const keepOriginalName = lenientBooleanOf(optionalTextOf(query, 'keepOriginalName'))
  validateFileContentLength(size)

  const declaredLength = request.headers.get('content-length')
  if (declaredLength !== null) {
    const parsedLength = Number(declaredLength)
    if (Number.isSafeInteger(parsedLength) && parsedLength > 0 && BigInt(parsedLength) !== size) {
      throw platformError('validation', '文件大小与请求体长度不一致')
    }
  }
  // `Number(size)` 在这里是安全的：`validateFileContentLength()` 已经把它卡在
  // `Int.MAX_VALUE` 以内，远小于 2^53。
  await progress.start(uploadId, Number(size))
  try {
    if (BigInt(bytes.byteLength) !== size) {
      throw platformError('validation', '文件大小与实际内容不一致')
    }
    await progress.report(uploadId, Number(size), bytes.byteLength)
    const stored = await service.upload({
      name,
      directory,
      contentType: type,
      contentLength: bytes.byteLength,
      contentSha256: await sha256Hex(bytes),
      keepOriginalName,
      publicAccess: true,
      bytes,
      userId,
    })
    await progress.complete(uploadId, Number(size), stored.id)
    return stored
  } catch (error) {
    await progress.fail(
      uploadId,
      Number(size),
      bytes.byteLength,
      error instanceof Error ? error.message : null,
    )
    throw error
  }
}

/** 重复键语义只能从原始 URL 串读 —— 理由见 `system-foundation/route.ts` 的同名函数。 */
function searchParamsOf(request: Request): URLSearchParams {
  return new URL(request.url).searchParams
}

/** 路径里第 `index` 段，已百分号解码；解不开保留原文（与 `scada-asset` 同一条判据）。 */
function segmentOf(request: Request, index: number): string {
  const segment = new URL(request.url).pathname.split('/')[index] ?? ''
  try {
    return decodeURIComponent(segment)
  } catch {
    return segment
  }
}

/** 当前登录用户编号（写 `creator` / `updater`）；匿名路由上恒为 `null`。 */
function userIdOfContext(context: HttpContext | undefined): string | null {
  if (context === undefined) {
    return null
  }
  const userId = userIdOf(context)
  return userId === null ? null : String(userId)
}

/**
 * `upload-progress/stream`：SSE。
 *
 * ## 逐条对齐 Kotlin，只有一处不同
 *
 * Kotlin：`progressService.observe(uploadId).takeWhile { … !isTerminal() }` 然后
 * `collect()` —— 每 250 ms 取一次快照，**变了才发**，终态（COMPLETED / FAILED）
 * 发完就结束。
 *
 * 本仓用 `ReadableStream` + `setInterval` 复刻同一件事：值不变不发、终态关闭。
 * 差别只在**取消路径**：Kotlin 靠协程作用域随连接断开而取消，这里靠
 * `ReadableStream.cancel()` 清掉定时器。两条都不能漏 —— 漏了 cancel 会让
 * 每个断开的客户端在服务端留一个永远跑着的定时器。
 *
 * 报文格式（`event:` + `data:` + 空行）是 SSE 规范，**没有**与 JVM 逐字节对拍：
 * JVM 那条流不会自己结束，抓不到一份「完整响应」来比。台账已记账。
 *
 * ## 为什么需要 `finished` 这一位
 *
 * 第一帧是**同步**跑的（`start()` 里直接 `tick()`）。如果那一帧取到的就是终态
 * （上传在开流之前已经完成 —— 前端「传完再订阅进度」就是这种次序），
 * `controller.close()` 会在 `timer` **还没赋值**时执行，于是
 *
 * ```ts
 * tick()                                  // 已经 close + 以为清掉了定时器
 * timer = setInterval(tick, 250)          // 照样装上（这一句在 close 之后才执行）
 * ```
 *
 * 250 ms 后定时器回调对着已关闭的 controller 再 `close()`，抛
 * `Invalid state: Controller is already closed`。这次抛错发生在**响应已经结束之后**，
 * 与任何请求都不在同一个调用栈里 —— 实测（`tests/route.test.ts` 的
 * 「首帧就是终态」用例）在修复前报的就是这一句，且在宿主契约用例里表现为
 * 「打完 `upload-progress/stream` 之后进程带着一个未捕获异常退出」。
 * 所以「首帧是终态」这条分支必须**不装定时器**，而不是装上再取消。
 */
function uploadProgressStream(progress: FileUploadProgressService, uploadId: string): Response {
  const encoder = new TextEncoder()
  const intervalMillis = 250
  let timer: ReturnType<typeof setInterval> | null = null
  /** 流是否已经结束（终态 / 取快照失败 / 消费方取消，三条路都会置它）。 */
  let finished = false
  const stopTimer = (): void => {
    if (timer !== null) {
      clearInterval(timer)
      timer = null
    }
  }
  /** 一次 `tick()` 还没跑完时不再发起第二次：Kotlin 的 `observe()` 是顺序 collect 的。 */
  let running = false
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      /**
       * 结束这条流。**幂等**：终态与 `cancel()` 可能都走到这里，
       * 而 `controller.close()` 第二次会抛。
       */
      const finish = (): void => {
        if (finished) return
        finished = true
        stopTimer()
        controller.close()
      }
      let previous: string | null = null
      const tick = async (): Promise<void> => {
        if (finished || running) return
        running = true
        let snapshot: FileUploadProgressOutput
        try {
          snapshot = await progress.snapshot(uploadId)
        } catch (error) {
          // `uploadId 不能为空` 这类校验错误在开流时就该抛出，不该变成一条 SSE 事件；
          // 走到这里说明取快照中途出错，关掉流并把错误写进事件里。
          if (!finished) {
            controller.enqueue(encoder.encode(`event: error\ndata: ${JSON.stringify({
              message: error instanceof Error ? error.message : String(error),
            })}\n\n`))
            finish()
          }
          return
        } finally {
          running = false
        }
        // 取快照是一次 `await`：这期间消费方可能已经 `cancel()`（`finished = true`），
        // 那时再 `enqueue` 会抛 `Invalid state: Controller is already closed` ——
        // 也就是那条「响应结束之后才炸、不在任何请求调用栈里」的实测故障。
        if (finished) return
        const data = JSON.stringify(snapshot)
        if (data !== previous) {
          controller.enqueue(encoder.encode(`event: progress\ndata: ${data}\n\n`))
          previous = data
        }
        if (isTerminalStatus(snapshot.status)) finish()
      }
      // 立刻发一次：Kotlin 的 `observe()` 第一轮也是先 `emit` 再判终态。
      // **`await` 它**，否则定时器会在首帧还不知道是不是终态时就装上。
      await tick()
      // 首帧就是终态时 `finish()` 已经置了 `finished` —— 这时**不能**装定时器，
      // 见本函数注释里那段 `Invalid state: Controller is already closed` 的实测。
      if (!finished) timer = setInterval(() => void tick(), intervalMillis)
    },
    cancel() {
      finished = true
      stopTimer()
    },
  })
  const headers = new Headers()
  headers.set('content-type', 'text/event-stream; charset=UTF-8')
  headers.set('cache-control', 'no-cache')
  return new Response(stream, { status: 200, headers })
}

/**
 * 把 8 条路由装到一个 `RouteApp` 上。
 *
 * 三条注册次序上的注意点：
 *
 * 1. `upload-progress/stream` 与 `upload-progress` 是两条**不同**路径（前者多一段），
 *    Elysia 不会互相吃掉，但写在 `upload-progress` **之前**更接近 Kotlin 的声明序。
 * 2. `content/:id` 的 `:id` 只吃一段。**但**「`/content/1/`（末尾多一个斜杠）
 *    在 JVM 上是 404 信封」这条结论**不是** Elysia 给的：实测 Elysia 会把
 *    `/content/1/` 匹配到 `/content/:id`（`id = "1"`），于是这条请求会进处理器。
 *    拦住它的是**适配器**的段数判据（`system-api` 的 `pathMatches`：段数必须相等，
 *    末尾空段算一段），它在分发之前就抛 `RouteNotRegistered` → 404 信封。
 *    所以这条规则不能写在路由里当兜底，也没法在这一层的用例里断言。
 * 3. 上传四条都在 `anonymous` 块里：前端上传控件在登录页也可能用到，
 *    而 JVM 那两侧的 `allowAnonymous` 就是这么圈的。
 */
export function fileRouteApp(
  service: FileApplicationService,
  progress: FileUploadProgressService,
): RouteApp<HttpContext> {
  return defineRouteApp<HttpContext>(FILE_ROUTE_KEY, (app) => app
    .post(
      '/upload',
      async ({ rawBytes, request, context }) => {
        const parts = parseUploadBody(rawBytes, request)
        const file = await service.upload(await receiveSingleUpload(parts, userIdOfContext(context)))
        // Kotlin `call.respond<String>(file.url)`：`data` 是**裸字符串**
        // （`f8.py` 实测 `{"code":0,"data":"/infra/file/content/<id>"}`）。
        return file.url
      },
      { detail: { anonymous: true, rawBody: true, ...fileDocOf('上传文件（匿名，返回内容地址）') } },
    )
    .post(
      '/upload-with-id',
      async ({ rawBytes, request, context }) => {
        const parts = parseUploadBody(rawBytes, request)
        return fileUploadOutputOf(
          await service.upload(await receiveSingleUpload(parts, userIdOfContext(context))),
        )
      },
      { detail: { anonymous: true, rawBody: true, ...fileDocOf('上传文件（匿名，返回文件记录）') } },
    )
    .post(
      '/upload-stream-with-id',
      async ({ rawBytes, request, context }) => fileUploadOutputOf(
        await receiveStreamUpload(
          bytesOf(rawBytes),
          request,
          service,
          progress,
          userIdOfContext(context),
        ),
      ),
      { detail: { anonymous: true, rawBody: true, ...fileDocOf('流式上传文件（匿名，边传边报进度）') } },
    )
    .post(
      '/upload-folder',
      async ({ rawBytes, request, context }) => receiveFolderUpload(
        parseUploadBody(rawBytes, request),
        service,
        userIdOfContext(context),
      ),
      { detail: { anonymous: true, rawBody: true, ...fileDocOf('上传目录（匿名，一次提交多个文件）') } },
    )
    .get(
      '/upload-progress/stream',
      ({ request }) => uploadProgressStream(
        progress,
        // `requiredTextOf` 在 `?uploadId=` 上给的是 `uploadId 不能为空`？不是 ——
        // 那一句是**服务层**的文案。这里的 `requiredTextOf` 只判「键是不是出现了」，
        // 空串原样放行，再由 `progress.snapshot()` 抛 `uploadId 不能为空`
        // （`f12.py` 实测的就是这一句）。
        requiredTextOf(searchParamsOf(request), 'uploadId'),
      ),
      { detail: { rawResponse: true, ...fileDocOf('订阅上传进度（SSE 事件流）') } },
    )
    .get(
      '/upload-progress',
      ({ request }) => progress.get(requiredTextOf(searchParamsOf(request), 'uploadId')),
      { detail: fileDocOf('查询上传进度快照') },
    )
    .get(
      '/content/:id',
      async ({ request }) => {
        const id = legacyIdentifier(segmentOf(request, CONTENT_ID_SEGMENT))
        // `publicOnly` 恒为 `true`：实测（`f16.py`）`public_access=false` 的文件
        // **带令牌**访问也是 `1001003001`，登录态不参与这条判定。
        const file = await service.findContent(id, true)
        return await storedFileResponse({ service, file, publicOnly: true, request })
      },
      { detail: { anonymous: true, rawResponse: true, ...fileDocOf('读取文件内容（匿名，原样回字节）') } },
    )
    .delete(
      '/delete',
      ({ request }) => service.delete(
        legacyIdentifier(legacySingleParameter(searchParamsOf(request), 'id')),
      ),
      { detail: fileDocOf('删除文件记录') },
    ))
}
