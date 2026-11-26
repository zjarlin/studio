/**
 * `/infra/api-error-log` 的模型层。
 *
 * 三个与其它三个模型不同的点：
 *
 * 1. **`processTime` / `processUserId` 可空**，其余异常列必填（契约逐字）；
 * 2. **`user` 与 `processUser` 都会被内联**，`userId` / `processUserId` 恒在
 *    （两个都在 `fetchPaths` 里）。实测：`user` 取不到时整键不出现、
 *    `userId: null` 仍在，`processUser` 与 `processUserId` 同理（`p4.py`）；
 * 3. 它是四个模型里**唯一**有 `PUT /update-status` 的（`ApiErrorLogController`
 *    的 `installApiErrorLogEndpoints`），另外三个在 JVM 上是 404
 *    （`/root/wt-probe/logger/l1.py`）。
 */
export interface ApiErrorLogRow {
  readonly id: unknown
  readonly createTime: unknown
  readonly updateTime: unknown
  readonly updater: unknown
  readonly creator: unknown
  readonly deleted: unknown
  readonly applicationName: unknown
  readonly exceptionClassName: unknown
  readonly exceptionFileName: unknown
  readonly exceptionLineNumber: unknown
  readonly exceptionMessage: unknown
  readonly exceptionMethodName: unknown
  readonly exceptionName: unknown
  readonly exceptionRootCauseMessage: unknown
  readonly exceptionStackTrace: unknown
  readonly exceptionTime: unknown
  readonly processStatus: unknown
  readonly processTime: unknown
  readonly processUserId: unknown
  readonly requestMethod: unknown
  readonly requestParams: unknown
  readonly requestUrl: unknown
  readonly tenantId: unknown
  readonly traceId: unknown
  readonly userAgent: unknown
  readonly userIp: unknown
  readonly userId: unknown
}

/** 读响应的一行；键序 = 契约序（`user` 在 `userIp` 与 `processUser` 之间）。 */
export interface ApiErrorLogView {
  readonly id: string
  readonly createTime: string
  readonly updateTime?: string
  readonly applicationName: string
  readonly exceptionClassName: string
  readonly exceptionFileName: string
  readonly exceptionLineNumber: number
  readonly exceptionMessage: string
  readonly exceptionMethodName: string
  readonly exceptionName: string
  readonly exceptionRootCauseMessage: string
  readonly exceptionStackTrace: string
  readonly exceptionTime: string
  readonly processStatus: number
  readonly processTime?: string
  readonly requestMethod?: string
  readonly requestParams: string
  readonly requestUrl?: string
  readonly tenantId?: string
  readonly traceId?: string
  readonly userAgent?: string
  readonly userIp?: string
  readonly user?: Readonly<Record<string, unknown>>
  readonly processUser?: Readonly<Record<string, unknown>>
  readonly userId: string | null
  readonly processUserId: string | null
}

/** 写响应（`modifiedEntity`）；`user` / `processUser` 是裸 id 字符串。 */
export interface ApiErrorLogWriteView {
  readonly id: string
  readonly createTime: string
  readonly updateTime: string
  readonly updater?: string
  readonly creator?: string
  readonly deleted: number
  readonly applicationName?: string
  readonly exceptionClassName?: string
  readonly exceptionFileName?: string
  readonly exceptionLineNumber?: number
  readonly exceptionMessage?: string
  readonly exceptionMethodName?: string
  readonly exceptionName?: string
  readonly exceptionRootCauseMessage?: string
  readonly exceptionStackTrace?: string
  readonly exceptionTime?: string
  readonly processStatus?: number
  readonly processTime?: string
  readonly requestMethod?: string
  readonly requestParams?: string
  readonly requestUrl?: string
  readonly tenantId?: string
  readonly traceId?: string
  readonly userAgent?: string
  readonly userIp?: string
  readonly user?: string
  readonly processUser?: string
  readonly updaterId?: string | null
  readonly creatorId?: string | null
  readonly userId?: string | null
  readonly processUserId?: string | null
}
