/**
 * 上传进度：`GET /infra/file/upload-progress`（轮询）与
 * `GET /infra/file/upload-progress/stream`（SSE）共用的一份快照状态。
 *
 * 对齐 Kotlin `PostgresFileUploadProgressService`（`FileUploadProgress.kt`）的**语义**，
 * 但**存储换了**——这是本模块唯一一处刻意的实现偏离，理由见下面第一节。
 *
 * ## 一、为什么用进程内 `Map` 而不是 `platform_cache_entry`
 *
 * JVM 落的是 `platform_cache_entry`（namespace `file-upload-progress`，TTL 3600 秒），
 * 目的只有一个：**多实例部署时，轮询请求可能落在另一台**。本仓当前的交付形态是
 * 单进程（「前后端不分离」，`ui/src/main.ts` 里 `new Elysia()` 起的就是这一个），
 * 于是那张表能带来的唯一好处是「重启之后旧进度还在」——而进度天然是
 * 「本次上传请求的瞬时状态」，重启之后那个请求早就断了。
 *
 * 换成 `platform_cache_entry` 的代价倒是实在的：那张表的方言分支（PG 的
 * `INTERVAL` / `::text`，SQLite 没有这两个）要复制第二份，而它已经在
 * `PostgresCacheStore.kt` / `SqliteCacheStore.kt` 里各有一份。
 *
 * 台账已记账：**横向扩容时必须换成 `platform_cache_entry`**，SQL 直接抄
 * `impl-cache-ktor` 的 `UPSERT_SQL` / `GET_SQL`。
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
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { platformError } from '@zjarlin/platform-http/shared'
import {
  STATUS_COMPLETED,
  STATUS_FAILED,
  STATUS_UPLOADING,
  STATUS_WAITING,
  type FileUploadProgressOutput,
} from '../contract.ts'
import {
  fileUploadProgressOutput,
  requireUploadId,
  uploadProgressTtlMillis,
  type UploadProgressSnapshot,
} from '../model/upload-progress.ts'

/**
 * 进度服务。
 *
 * 抽象类而不是 interface：`@Single(FileUploadProgressService)` 需要运行期身份。
 */
export abstract class FileUploadProgressService {
  /** 开始一次上传。`totalBytes <= 0` 是 400 `文件大小必须大于 0`。 */
  abstract start(uploadId: string, totalBytes: number): void

  /** 报告进度；`uploadedBytes` 会被夹到 `[0, totalBytes]`。 */
  abstract report(uploadId: string, totalBytes: number, uploadedBytes: number): void

  /** 完成；`fileId` 是落库后的编号（**字符串**，19 位编号）。 */
  abstract complete(uploadId: string, totalBytes: number, fileId: string): void

  /** 失败；`errorMessage` 为空时落 `文件上传失败`。 */
  abstract fail(uploadId: string, totalBytes: number, uploadedBytes: number, errorMessage: string | null): void

  /** 查询；没有记录（或已过期）回 `WAITING`。 */
  abstract get(uploadId: string): FileUploadProgressOutput

  /**
   * 一次 SSE 推多少条。
   *
   * Kotlin 返回 `Flow`（`observe()`），路由器用 `sse { … }` 逐条 `send`，直到
   * `isTerminal()`。本仓没有 SSE 插件，所以这条端点**降级成一次性快照**：
   * 见 `route.ts` 里 `upload-progress/stream` 的注释 —— 它注册了，但回一条
   * `text/event-stream` 快照后关闭。
   */
  abstract snapshot(uploadId: string): FileUploadProgressOutput
}

/** Kotlin `PROGRESS_TTL_SECONDS`：3600 秒。 */
const TTL_MILLIS = uploadProgressTtlMillis()

@Single(FileUploadProgressService)
export class InMemoryFileUploadProgressService extends FileUploadProgressService {
  /**
   * 进程内快照表。
   *
   * 键是**规范化之后**的 uploadId（trim 过、非空），所以查询与写入用的是同一个键 ——
   * 否则 `?uploadId=%20probe-1%20` 会写进去读不出来。
   */
  private readonly entries = new Map<string, StoredProgress>()

  override start(uploadId: string, totalBytes: number): void {
    const id = requireUploadId(uploadId)
    if (totalBytes <= 0) {
      throw platformError('validation', '文件大小必须大于 0')
    }
    this.update(id, STATUS_UPLOADING, totalBytes, 0, null, null)
  }

  override report(uploadId: string, totalBytes: number, uploadedBytes: number): void {
    this.update(
      requireUploadId(uploadId),
      STATUS_UPLOADING,
      totalBytes,
      clamp(uploadedBytes, totalBytes),
      null,
      null,
    )
  }

  override complete(uploadId: string, totalBytes: number, fileId: string): void {
    this.update(requireUploadId(uploadId), STATUS_COMPLETED, totalBytes, totalBytes, fileId, null)
  }

  override fail(uploadId: string, totalBytes: number, uploadedBytes: number, errorMessage: string | null): void {
    this.update(
      requireUploadId(uploadId),
      STATUS_FAILED,
      totalBytes,
      clamp(uploadedBytes, totalBytes),
      null,
      errorMessage ?? '文件上传失败',
    )
  }

  override get(uploadId: string): FileUploadProgressOutput {
    return this.snapshot(uploadId)
  }

  override snapshot(uploadId: string): FileUploadProgressOutput {
    const id = requireUploadId(uploadId)
    const stored = this.entries.get(id)
    if (stored === undefined || stored.expiresAt <= Date.now()) {
      // 过期条目顺手清掉：留着的唯一效果是让下一次 `get` 多判一次时间。
      this.entries.delete(id)
      return fileUploadProgressOutput({
        uploadId: id,
        status: STATUS_WAITING,
        totalBytes: 0,
        uploadedBytes: 0,
        fileId: null,
        errorMessage: null,
        updateTime: Date.now(),
      })
    }
    return fileUploadProgressOutput(stored.snapshot)
  }

  private update(
    uploadId: string,
    status: string,
    totalBytes: number,
    uploadedBytes: number,
    fileId: string | null,
    errorMessage: string | null,
  ): void {
    this.entries.set(uploadId, {
      snapshot: {
        uploadId,
        status,
        totalBytes,
        uploadedBytes,
        fileId,
        errorMessage,
        // 与 Kotlin 一致：`updateTime` 是**毫秒**，不是秒。
        updateTime: Date.now(),
      },
      expiresAt: Date.now() + TTL_MILLIS,
    })
  }
}

/** 一条落内存的记录：快照本体 + 过期时刻。 */
interface StoredProgress {
  readonly snapshot: UploadProgressSnapshot
  readonly expiresAt: number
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
