/**
 * 上传进度：`GET /infra/file/upload-progress`（轮询）与
 * `GET /infra/file/upload-progress/stream`（SSE）共用的一份快照状态。
 *
 * 对齐 Kotlin `PostgresFileUploadProgressService`（`FileUploadProgress.kt`）。
 *
 * ## 一、存储是 `platform_cache_entry`（不是进程内 `Map`）
 *
 * namespace `file-upload-progress`、TTL 3600 秒、值是**协议形状**的 JSON —— 三项都与
 * Kotlin 逐字相同（见 `model/upload-progress.ts` 的 `progressSnapshotOf()`）。
 *
 * 这里曾经是进程内 `Map`，理由是「单进程交付下那张表只多带来『重启后旧进度还在』」。
 * 那条理由在**横向扩容**面前不成立：轮询可能落到另一台，于是「上传在 A、进度在 B」
 * 会永远看到 `WAITING`。台账把这一条列为「扩容前必须还」的债，本轮按
 * `KeyValueCacheStore` 的 SQL 还掉（`service/cache-store.ts`）。
 *
 * ## 二、三个行为细节，都是实测的
 *
 * | 请求 | JVM（`f8.py` / `f12.py`） |
 * | --- | --- |
 * | `?uploadId=probe-1`（从没开始过） | 200 `{"status":"WAITING","totalBytes":"0",…}` |
 * | `?uploadId=`（空串） | 400 `uploadId 不能为空` |
 * | `?uploadId=a&uploadId=b` | 400 `请求参数 uploadId 格式错误` |
 *
 * `totalBytes` / `uploadedBytes` / `updateTime` 在 JSON 里是**字符串**（Kotlin `Long`
 * 被平台 Jackson 写成字符串），只有 `percent` 是数字 —— 见 `contract.ts` 的注释。
 *
 * ## 三、进度粒度比 JVM 粗
 *
 * Kotlin 每 256 KiB 报一次（`PROGRESS_REPORT_BYTES`），因为它逐块读流。
 * 本仓的请求体是**一次 `arrayBuffer()`**（`platform-http` 的 `readRawBytes()`），
 * 所以只能在上传的几个阶段各报一次：收到体 → 校验过 → 落库完成。这是
 * 「全量进内存」这条既有偏差的直接后果，已记在台账。
 *
 * ## 四、方法是 `Promise` 而不是同步的
 *
 * Kotlin 的接口不是 `suspend`（底下是阻塞 JDBC），TS 这一侧 IO 只能是异步的 ——
 * 与 `FileStorageService.put` / `FileApplicationService.upload` 同一条处置。
 * 唯一的形状影响在 SSE 那条端点上：首帧要 `await` 之后才知道是不是终态，
 * 所以「装不装定时器」的判据从「同步首帧之后」挪到「`await` 首帧之后」，
 * 见 `route.ts` 的 `uploadProgressStream()`。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { platformError } from '@zjarlin/platform-http-contract/shared'
import {
  STATUS_COMPLETED,
  STATUS_FAILED,
  STATUS_UPLOADING,
  STATUS_WAITING,
  type FileUploadProgressOutput,
} from '../contract.ts'
import {
  fileUploadProgressOutput,
  progressSnapshotOf,
  requireUploadId,
  uploadProgressTtlSeconds,
  type UploadProgressSnapshot,
} from '../model/upload-progress.ts'
import { CacheStore } from './cache-store.ts'

/**
 * 进度服务。
 *
 * 抽象类而不是 interface：`@Single(FileUploadProgressService)` 需要运行期身份。
 */
export abstract class FileUploadProgressService {
  /** 开始一次上传。`totalBytes <= 0` 是 400 `文件大小必须大于 0`。 */
  abstract start(uploadId: string, totalBytes: number): Promise<void>

  /** 报告进度；`uploadedBytes` 会被夹到 `[0, totalBytes]`。 */
  abstract report(uploadId: string, totalBytes: number, uploadedBytes: number): Promise<void>

  /** 完成；`fileId` 是落库后的编号（**字符串**，19 位编号）。 */
  abstract complete(uploadId: string, totalBytes: number, fileId: string): Promise<void>

  /** 失败；`errorMessage` 为空时落 `文件上传失败`。 */
  abstract fail(
    uploadId: string,
    totalBytes: number,
    uploadedBytes: number,
    errorMessage: string | null,
  ): Promise<void>

  /** 查询；没有记录（或已过期）回 `WAITING`。 */
  abstract get(uploadId: string): Promise<FileUploadProgressOutput>

  /**
   * 一次 SSE 推多少条。
   *
   * Kotlin 返回 `Flow`（`observe()`），路由器用 `sse { … }` 逐条 `send`，直到
   * `isTerminal()`。本仓没有 SSE 插件，所以这条端点**降级成一次性快照**：
   * 见 `route.ts` 里 `upload-progress/stream` 的注释 —— 它注册了，但回一条
   * `text/event-stream` 快照后关闭。
   */
  abstract snapshot(uploadId: string): Promise<FileUploadProgressOutput>
}

/** Kotlin `PROGRESS_CACHE_NAMESPACE`。 */
const NAMESPACE = 'file-upload-progress'

/** Kotlin `PROGRESS_TTL_SECONDS`：3600 秒。 */
const TTL_SECONDS = uploadProgressTtlSeconds()

/**
 * 生产实现：快照落 `platform_cache_entry`。
 *
 * 构造函数只收 `CacheStore`（抽象类）：存储换成 Redis / 进程内替身都是换一个
 * `@Single`，本类一行不动。用例用 `InMemoryCacheStore` 跑同一份逻辑，
 * 生产由 `PlatformCacheStore` 跑真表。
 */
@Single(FileUploadProgressService)
export class PlatformFileUploadProgressService extends FileUploadProgressService {
  constructor(@inject(CacheStore) private readonly cache: CacheStore) {
    super()
  }

  override async start(uploadId: string, totalBytes: number): Promise<void> {
    const id = requireUploadId(uploadId)
    if (totalBytes <= 0) {
      throw platformError('validation', '文件大小必须大于 0')
    }
    await this.update(id, STATUS_UPLOADING, totalBytes, 0, null, null)
  }

  override async report(uploadId: string, totalBytes: number, uploadedBytes: number): Promise<void> {
    await this.update(
      requireUploadId(uploadId),
      STATUS_UPLOADING,
      totalBytes,
      clamp(uploadedBytes, totalBytes),
      null,
      null,
    )
  }

  override async complete(uploadId: string, totalBytes: number, fileId: string): Promise<void> {
    await this.update(requireUploadId(uploadId), STATUS_COMPLETED, totalBytes, totalBytes, fileId, null)
  }

  override async fail(
    uploadId: string,
    totalBytes: number,
    uploadedBytes: number,
    errorMessage: string | null,
  ): Promise<void> {
    await this.update(
      requireUploadId(uploadId),
      STATUS_FAILED,
      totalBytes,
      clamp(uploadedBytes, totalBytes),
      null,
      errorMessage ?? '文件上传失败',
    )
  }

  override async get(uploadId: string): Promise<FileUploadProgressOutput> {
    return await this.snapshot(uploadId)
  }

  override async snapshot(uploadId: string): Promise<FileUploadProgressOutput> {
    const id = requireUploadId(uploadId)
    const raw = await this.cache.get(NAMESPACE, id)
    if (raw === null) {
      return waitingProgress(id)
    }
    const snapshot = parseStored(raw)
    return snapshot === null ? waitingProgress(id) : fileUploadProgressOutput(snapshot)
  }

  private async update(
    uploadId: string,
    status: string,
    totalBytes: number,
    uploadedBytes: number,
    fileId: string | null,
    errorMessage: string | null,
  ): Promise<void> {
    const snapshot: UploadProgressSnapshot = {
      uploadId,
      status,
      totalBytes,
      uploadedBytes,
      fileId,
      errorMessage,
      // 与 Kotlin 一致：`updateTime` 是**毫秒**，不是秒。
      updateTime: Date.now(),
    }
    // 落**协议形状**（`Long` 已字符串化）而不是内部快照：与 Kotlin 的 Jackson
    // 输出逐字段相同，灰度期两种实现可以互相读（见 `progressSnapshotOf()`）。
    await this.cache.set(NAMESPACE, uploadId, JSON.stringify(fileUploadProgressOutput(snapshot)), TTL_SECONDS)
  }
}

/** 缓存里的 JSON → 快照；坏 JSON / 形状不对都回 `null`（调用方当作没有记录）。 */
function parseStored(raw: string): UploadProgressSnapshot | null {
  try {
    return progressSnapshotOf(JSON.parse(raw))
  } catch {
    // 不是 JSON：同样当作没有记录 —— 理由见 `progressSnapshotOf()` 的注释。
    return null
  }
}

/** Kotlin `waitingProgress()`：没有记录时的缺省快照（`updateTime` 是**当下**）。 */
function waitingProgress(uploadId: string): FileUploadProgressOutput {
  return fileUploadProgressOutput({
    uploadId,
    status: STATUS_WAITING,
    totalBytes: 0,
    uploadedBytes: 0,
    fileId: null,
    errorMessage: null,
    updateTime: Date.now(),
  })
}

/**
 * `uploadedBytes` 夹到 `[0, totalBytes]`。
 *
 * Kotlin `uploadedBytes.coerceIn(0, totalBytes)`。不夹的后果是 `percent` 冲出
 * `0..100`，而前端进度条依赖那个区间。
 */
function clamp(uploadedBytes: number, totalBytes: number): number {
  if (totalBytes <= 0) return 0
  return Math.min(Math.max(uploadedBytes, 0), totalBytes)
}
