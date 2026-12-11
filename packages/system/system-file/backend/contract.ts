import type { Db } from '@zjarlin/tgm-ext/backend'

/**
 * `/infra/file` 的协议契约与连接表面。
 *
 * ## 一个反直觉的事实：这个模块的 CRUD 端点**不存在**
 *
 * `system-file` 的前端有两个服务：`FileLibraryService`（`/infra/file/{page,delete,
 * delete-list,upload-folder}`）与 `FileConfigService`（`/infra/file-config/**`）。
 * 在真 JVM 上逐条打过来的结果是：`page` / `delete-list` / `presigned-url` /
 * `create` 与整个 `/infra/file-config/**` **全是 404**（`/root/wt-probe/f8.py`），
 * 因为 `StoredFileController` 只在 `CrudController` 之上装了 8 个自己写的端点，
 * 通用 CRUD 一条都没注册，`file-config` 更是从来没有 Controller。
 *
 * 所以本包**只**实现那 8 条。给 `page` 造一个端点不是「顺手补齐」——
 * 那会让 JVM 的 404 在 TS 侧变成 200，前端「文件管理」页面从「点开是空的」
 * 变成「点开有数据但字段对不上」，故障更难查。
 */

/**
 * 本包需要的连接表面。
 *
 * 收窄成 `Pick` 而不是收整个 `Db`：名单是**枚举**的，`Db` 将来多一个入口时
 * 不会自动获得它。
 *
 * | 成员 | 谁用 | 为什么不能少 |
 * | --- | --- | --- |
 * | `queries` | 三处查找（按内容 SHA-256、按 path、按 id） | 谓词端口，投影按描述符自动 `cast` 编号列 |
 * | `modelNamed` | `saveModelOnSession()` 的第一参 | 它要的是模型，不是表名 |
 * | `transaction` | 上传、删除 | 元数据行 + 对象存储字节必须成对提交 |
 * | `deletesIn` | `delete?id=` | `infra_file` 没有 `deleted` 列，删除是**物理删** |
 * | `connection` | 对象存储的裸 SQL、`saveModelOnSession()` 的端口形状 | `platform_object_storage` 有 `bytea`，走 ORM 描述符表达不了 |
 *
 * 没有 `writes()`：本包的每一行写都必须能说清「哪个端点的哪一步」，裸写入端口
 * 不该出现在功能包里（与 `system-foundation` / `system-post` 同一口径）。
 */
export type FileDbConnection = Pick<
  Db,
  'connection' | 'client' | 'modelNamed' | 'queries' | 'transaction' | 'deletesIn'
>

/**
 * `infra_file` 的一行（**模型属性名**，驼峰）。
 *
 * 时间列写成 `unknown`：sql.js 的 `TEXT` 原样回来，PostgreSQL 的 `timestamp` 会被
 * `pg` 解析成 `Date`。两种形状都要接住。
 *
 * `id` 是 `bigint`：`db.queries()` 对 `bigint` 属性自动投影成 `cast(<列> as text)`，
 * 所以这里拿到的一定是**精确十进制字符串**（19 位雪花编号过 `number` 会丢精度）。
 */
export interface StoredFileRow {
  readonly id: unknown
  readonly createTime: unknown
  readonly updateTime?: unknown
  readonly updater?: unknown
  readonly creator?: unknown
  readonly name?: unknown
  readonly path: unknown
  readonly size: unknown
  readonly type?: unknown
  readonly publicAccess?: unknown
  readonly contentSha256?: unknown
}

/**
 * 一条文件记录归一之后的样子。
 *
 * `url` **不来自数据库**：Kotlin 侧是 `@Formula(dependencies = ["id"])`，值恒为
 * `/infra/file/content/$id`（`V20260825_130100__drop_stored_file_url.sql` 已经
 * 把列删了）。这里按同一条公式算，字段名与顺序对齐 JVM 的 `StoredFile` 投影。
 */
export interface StoredFileView {
  /** 19 位雪花编号，**字符串**。前端任何地方都不许转 `number`。 */
  readonly id: string
  readonly createTime: string
  readonly updateTime: string | null
  readonly name: string | null
  readonly path: string
  readonly size: number
  readonly type: string | null
  readonly publicAccess: boolean
  readonly contentSha256: string | null
  /** `/infra/file/content/$id`。 */
  readonly url: string
}

/**
 * 一次上传的输入。
 *
 * 与 Kotlin `FileUploadInput` 的差别只有两处，都是「把隐式的东西显式化」：
 *
 * 1. **字节代替流**。那边传 `openStream`（它要流式落盘再转存对象存储），这里直接传
 *    已经读进内存的字节 —— 见 `platform-http` 的 `readRawBytes()` 与 `digest.ts`
 *    文件头。「全量进内存」是本轮接受的偏差，上限仍是 Kotlin 那条
 *    `MAX_FILE_SIZE_BYTES`。
 * 2. **多一个 `userId`**。Kotlin 的 `creator` / `updater` 由 Jimmer 的
 *    `withWriteContext` 拦截器从环境里的 `CallContext` 补，本仓没有那层拦截器，
 *    所以登录主体由调用方显式传进来（未登录传 `null`，落库就是 NULL ——
 *    `f13.py` 实测匿名上传的 `creator` / `updater` 都是 NULL）。
 *
 * `onProgress` **不在**这里：Kotlin 的进度回调挂在 `ProgressInputStream` 上
 * （边读边报），而本层拿到的是一整块字节，没有「边读」这件事。进度归
 * `upload-stream-with-id` 那条端点自己报（见 `route.ts`）。
 */
export interface FileUploadInput {
  /** 原始文件名（**未** trim：MIME 猜想看的是原文，见 `model/content-type.ts`）。 */
  readonly name: string | null
  readonly directory: string | null
  readonly contentType: string | null
  readonly contentLength: number
  readonly contentSha256: string
  readonly keepOriginalName: boolean
  readonly publicAccess: boolean
  readonly bytes: Uint8Array
  /** 当前登录用户编号；未登录是 `null`（写 `creator` / `updater` 为 NULL）。 */
  readonly userId: string | null
}

/**
 * 上传响应（`upload-with-id` / `upload-stream-with-id`）。
 *
 * `id` 是**字符串**：Kotlin `FileUploadOutput.id` 是 `String`（雪花编号在 JSON 里
 * 按字符串返回，前端不得转换为 number）。
 */
export interface FileUploadOutput {
  readonly id: string
  readonly url: string
}

/**
 * 上传进度（`upload-progress`）。
 *
 * ## 三个 `Long` 字段在 JSON 里是**字符串**
 *
 * `totalBytes` / `uploadedBytes` / `updateTime` 在 Kotlin 侧都是 `Long`，平台的
 * Jackson 配置把它们写成字符串；只有 `percent` 是 `Int`，仍是数字。182 实测
 * （`/root/wt-probe/f8.py`）：
 *
 * ```json
 * {"uploadId":"probe-1","status":"WAITING","totalBytes":"0","uploadedBytes":"0",
 *  "percent":0,"fileId":null,"errorMessage":null,"updateTime":"1795559539625"}
 * ```
 *
 * 改成数字不会「更正确」—— 前端的进度组件按 `Number(x)` 算百分比，两种形状都过；
 * 但契约一变，任何按字符串比较的调用点（例如 `=== '0'`）就静默失效。
 */
export interface FileUploadProgressOutput {
  readonly uploadId: string
  readonly status: string
  readonly totalBytes: string
  readonly uploadedBytes: string
  readonly percent: number
  readonly fileId: string | null
  readonly errorMessage: string | null
  readonly updateTime: string
}

/**
 * 文件管理功能使用的业务常量，逐字对齐 Kotlin `FileConstants`。
 *
 * 两个错误码的**数字本身**是契约：前端 `ui-kit` 的上传组件按 `code` 分支，
 * 换一个值等于换一份协议。
 */
export const FILE_NOT_EXISTS = 1001003001
export const FILE_PATH_EXISTS = 1001003000

export const STATUS_COMPLETED = 'COMPLETED'
export const STATUS_FAILED = 'FAILED'
export const STATUS_UPLOADING = 'UPLOADING'
export const STATUS_WAITING = 'WAITING'
