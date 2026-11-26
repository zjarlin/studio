/**
 * `/infra/api-access-log` 的模型层。
 *
 * 与操作日志的两处差别，都是实测出来的：
 *
 * 1. **`user` 会被内联**（`fetchPaths` 里有 `user.*`）。`user` 的值是
 *    `system_users` 那一行的**非空列**，而 `userId` 恒在（空时是 `null`）。
 *    实测：`{..., "userIp", "user": {...}, "userId"}`；`userId` 为空的行里
 *    `user` 整键不出现、`userId: null` 仍在（`/root/wt-probe/logger/p4.py`）。
 * 2. **`beginTime` / `endTime` / `duration` 都是必填**（契约 `required: true`），
 *    所以 `create {}` 的第一句 400 就落在这三个上（`p5.py`）。
 */
export interface ApiAccessLogRow {
  readonly id: unknown
  readonly createTime: unknown
  readonly updateTime: unknown
  readonly updater: unknown
  readonly creator: unknown
  readonly deleted: unknown
  readonly applicationName: unknown
  readonly beginTime: unknown
  readonly duration: unknown
  readonly endTime: unknown
  readonly operateModule: unknown
  readonly operateName: unknown
  readonly operateType: unknown
  readonly requestMethod: unknown
  readonly requestParams: unknown
  readonly requestUrl: unknown
  readonly responseBody: unknown
  readonly resultCode: unknown
  readonly resultMsg: unknown
  readonly tenantId: unknown
  readonly traceId: unknown
  readonly userAgent: unknown
  readonly userIp: unknown
  readonly userId: unknown
}

/** 读响应的一行；键序 = 契约序，`user`（内联用户行）在 `userIp` 与 `userId` 之间。 */
export interface ApiAccessLogView {
  readonly id: string
  readonly createTime: string
  readonly updateTime?: string
  readonly applicationName: string
  readonly beginTime: string
  readonly duration: number
  readonly endTime: string
  readonly operateModule?: string
  readonly operateName?: string
  readonly operateType?: number
  readonly requestMethod?: string
  readonly requestParams?: string
  readonly requestUrl?: string
  readonly responseBody?: string
  readonly resultCode: number
  readonly resultMsg?: string
  readonly tenantId?: string
  readonly traceId?: string
  readonly userAgent?: string
  readonly userIp?: string
  /** 内联的用户行（非空列）。取不到时**整键不出现**。 */
  readonly user?: Readonly<Record<string, unknown>>
  readonly userId: string | null
}

/**
 * 写响应（`modifiedEntity`）。
 *
 * `user` 与 login-log 同形（裸 id 字符串），实测键序
 * `…, userIp, user, updaterId, creatorId, userId`（`p7.py`）。
 */
export interface ApiAccessLogWriteView {
  readonly id: string
  readonly createTime: string
  readonly updateTime: string
  readonly updater?: string
  readonly creator?: string
  readonly deleted: number
  readonly applicationName?: string
  readonly beginTime?: string
  readonly duration?: number
  readonly endTime?: string
  readonly operateModule?: string
  readonly operateName?: string
  readonly operateType?: number
  readonly requestMethod?: string
  readonly requestParams?: string
  readonly requestUrl?: string
  readonly responseBody?: string
  readonly resultCode?: number
  readonly resultMsg?: string
  readonly tenantId?: string
  readonly traceId?: string
  readonly userAgent?: string
  readonly userIp?: string
  readonly user?: string
  readonly updaterId?: string | null
  readonly creatorId?: string | null
  readonly userId?: string | null
}
