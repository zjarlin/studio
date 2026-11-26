/**
 * `/system/operate-log` 的**模型层**：库行形状、读响应形状、写响应形状。
 *
 * 与 Kotlin `generated/entity/OperateLog.kt` + `generated/dto/OperateLogPageRow.kt`
 * 同一位置、同一职责 —— 只有「数据长什么样」，没有一句业务判断。
 *
 * ## 三种形状，三份契约
 *
 * | 形状 | 端点 | 规矩 |
 * | --- | --- | --- |
 * | {@link OperateLogRow} | 全部读 | 库里投影出来的裸值（`unknown`，两种方言不同形） |
 * | {@link OperateLogView} | `page` / `get` / 六别名 / `list-by-condition` | 契约序，**空值省略** |
 * | {@link OperateLogWriteView} | `create` / `upsert` | `modifiedEntity` 序，**没提交的省略** |
 *
 * `null` 的处置是这两份视图**唯一**的区别来源，实测（`/root/wt-probe/logger/p4.py`：
 * 造一行 `extra: null` 的 operate-log）：
 *
 * - 读：`{"id","createTime","updateTime","action","bizId","subType","tenantId","type"}`
 *   —— `extra` / `requestMethod` / `requestUrl` / `traceId` / `userAgent` /
 *   `userId` / `userIp` 七个空值**整键不出现**；
 * - 写：`create` 回的那一行里 `deleted: 0` 出现、`extra: null` **不出现**。
 *
 * 例外只有 `fetchPaths` 里点名的属性（本模型是**空**，见
 * `contract.ts` 的 `OPERATE_LOG_EXTRA_KEYS` 注释旁边那段 fetchPaths 对照）：
 * 那类属性由 Jimmer 的 `AssociationIdPropertyWriter` 写，取不到关联时仍然写
 * `null`。所以本模型没有「恒在的空键」，login-log / api-*-log 有。
 */
import type { OperateLogExtra } from './operate-log-extra.ts'

/**
 * 库里投影出来的一行（属性名与描述符一致，值是两种方言的原样产物）。
 *
 * 全部 `unknown`：`bigint` 列由描述符 `CAST` 成文本、`integer` 给 number、
 * `timestamp` 在 PostgreSQL 给 `Date` 而在 sql.js 给 TEXT。归一到协议形状是
 * `service/logger-read.ts` 的 `viewsOf()` 的事。
 */
export interface OperateLogRow {
  readonly id: unknown
  readonly createTime: unknown
  readonly updateTime: unknown
  readonly updater: unknown
  readonly creator: unknown
  readonly deleted: unknown
  readonly action: unknown
  readonly bizId: unknown
  readonly extra: unknown
  readonly requestMethod: unknown
  readonly requestUrl: unknown
  readonly subType: unknown
  readonly tenantId: unknown
  readonly traceId: unknown
  readonly type: unknown
  readonly userAgent: unknown
  readonly userId: unknown
  readonly userIp: unknown
}

/**
 * 读响应里的一行（键序 = 契约序，去掉关联与 `deleted`）。
 *
 * 实测键序（`/root/wt-probe/logger/p4.py`，`page?pageNo=1&pageSize=1`）：
 *
 * ```
 * id, createTime, updateTime, action, bizId, extra, requestMethod, requestUrl,
 * subType, tenantId, traceId, type, userAgent, userId, userIp
 * ```
 *
 * 与契约 `properties` 的差集是 `updater` / `creator` / `deleted` 三个 ——
 * 它们**不在** `responseFetcher` 的投影里。少写这一段（或把带 `deleted` 的
 * 全量投影直接抛出去）会让前端拿到 `deleted: 0`，而 JVM 上它从来不出现。
 */
export interface OperateLogView {
  readonly id: string
  readonly createTime: string
  readonly updateTime?: string
  readonly action: string
  readonly bizId: string
  readonly extra?: string
  readonly requestMethod?: string
  readonly requestUrl?: string
  readonly subType: string
  readonly tenantId?: string
  readonly traceId?: string
  readonly type: string
  readonly userAgent?: string
  readonly userId?: string
  readonly userIp?: string
}

/**
 * 写响应（`modifiedEntity`）。
 *
 * 实测（`/root/wt-probe/logger/p7.py`，`create` 带全部标量）：
 *
 * ```
 * id, createTime, updateTime, updater, creator, deleted, action, bizId, extra,
 * requestMethod, requestUrl, subType, tenantId, traceId, type, userAgent, userId,
 * userIp, updaterId, creatorId
 * ```
 *
 * 两处与读响应不同，都是**结构性**的：
 *
 * 1. `updater` / `creator` / `deleted` **在这里**（写响应来自 `modifiedEntity`，
 *    审计列被拦截器补上了），而读响应里没有；
 * 2. 末尾多两个 `updaterId` / `creatorId` —— Kotlin 的 `AssociationIdPropertyWriter`
 *    在序列化 `modifiedEntity` 时把两个关联列以「裸 id」的形式再写一遍。
 */
export interface OperateLogWriteView {
  readonly id: string
  readonly createTime: string
  readonly updateTime: string
  readonly updater?: string
  readonly creator?: string
  readonly deleted: number
  readonly action?: string
  readonly bizId?: string
  readonly extra?: string
  readonly requestMethod?: string
  readonly requestUrl?: string
  readonly subType?: string
  readonly tenantId?: string
  readonly traceId?: string
  readonly type?: string
  readonly userAgent?: string
  readonly userId?: string
  readonly userIp?: string
  readonly updaterId?: string | null
  readonly creatorId?: string | null
}

/**
 * `GET /system/operate-log/page-list` 的一行（`OperateLogPageRow.kt`）。
 *
 * 与 `page` 的行**不是**同一份投影：`page-list` 是手写查询，只取 8 个键，
 * 且 `extra` 被解析成对象（解析失败给 `null`），`operateTime` 只有分钟精度。
 */
export interface OperateLogPageRow {
  readonly id: string
  /** `yyyy-MM-dd HH:mm`（`LOGGER_MINUTE_FORMATTER`）。 */
  readonly operateTime: string
  readonly operator: string | null
  readonly subType: string
  readonly type: string
  readonly action: string
  readonly extra: OperateLogExtra | null
  readonly userIp: string | null
}
