/**
 * `/system/login-log` 的模型层：库行 / 读响应 / 写响应 / `page-list` 行。
 *
 * ## `result` 是整数，不是布尔
 *
 * 0 = 成功，非 0 = 失败；`LoggerConstants.LOGIN_RESULT_DICT_TYPE = "system_login_result"`
 * 是它的字典编码。契约的 `status` 查询参数走 `STATE_SWITCH`：`true → result = 0`、
 * `false → result > 0`（`stateCases` 逐字；实测 `status=true` 989 行、`false` 118 行，
 * 两者之和 = 该租户总行数，`/root/wt-probe/logger/p3.py`）。
 *
 * ## `userId` 是**恒在**的空键
 *
 * `fetchPaths` 里点名了 `userId`（`R__lowcode_runtime_contract_lib_biz_system_logger.sql`），
 * 于是 Jimmer 的 `AssociationIdPropertyWriter` 在关联取不到时仍然写 `null`。
 * 实测一行 `userId` 为空的读响应是
 * `{"id","createTime","updateTime","logType","result","tenantId","userId":null}`
 * —— 其余六个空值键**不出现**，只有 `userId` 在（`/root/wt-probe/logger/p4.py`）。
 */
export interface LoginLogRow {
  readonly id: unknown
  readonly createTime: unknown
  readonly updateTime: unknown
  readonly updater: unknown
  readonly creator: unknown
  readonly deleted: unknown
  readonly logType: unknown
  readonly requestMethod: unknown
  readonly requestUrl: unknown
  readonly result: unknown
  readonly tenantId: unknown
  readonly traceId: unknown
  readonly userAgent: unknown
  readonly userIp: unknown
  readonly username: unknown
  readonly userId: unknown
}

/** 读响应的一行；键序 = 契约序，`userId` 恒在（见文件头）。 */
export interface LoginLogView {
  readonly id: string
  readonly createTime: string
  readonly updateTime?: string
  readonly logType: number
  readonly requestMethod?: string
  readonly requestUrl?: string
  readonly result: number
  readonly tenantId?: string
  readonly traceId?: string
  readonly userAgent?: string
  readonly userIp?: string
  readonly username?: string
  readonly userId: string | null
}

/**
 * 写响应（`modifiedEntity`）。
 *
 * `user` 是**裸 id 字符串**（`"user": "1"`），位置在契约里 `user` 那一格；
 * `userId` 在末尾的「关联 id 视图」段（实测 `/root/wt-probe/logger/p7.py`：
 * `login-log/create` 带 `user: {id:1}` 时，键序是
 * `…, username, user, updaterId, creatorId, userId`）。
 */
export interface LoginLogWriteView {
  readonly id: string
  readonly createTime: string
  readonly updateTime: string
  readonly updater?: string
  readonly creator?: string
  readonly deleted: number
  readonly logType?: number
  readonly requestMethod?: string
  readonly requestUrl?: string
  readonly result?: number
  readonly tenantId?: string
  readonly traceId?: string
  readonly userAgent?: string
  readonly userIp?: string
  readonly username?: string
  readonly user?: string
  readonly updaterId?: string | null
  readonly creatorId?: string | null
  readonly userId?: string | null
}

/**
 * `GET /system/login-log/page-list` 的一行（`LoginLogPageRow.kt`）。
 *
 * 五个键，全部来自 `createTime` / `userIp` / `result` 的**再加工**：
 * 时间截到分钟、`userIp` 的空值补成空串（`orEmpty()`）、`result` 过字典翻译
 * （查不到时回 `result.toString()`，实测看到过 `"result": "1"` 这种未翻译值）。
 */
export interface LoginLogPageRow {
  readonly id: string
  readonly username: string | null
  /** `yyyy-MM-dd HH:mm`。 */
  readonly loginTime: string
  /** 空值 → `""`（不是 `null`）。 */
  readonly loginIp: string
  readonly result: string
}
