/**
 * `/system/operate-log`、`/system/login-log`、`/infra/api-access-log`、
 * `/infra/api-error-log` 的**协议契约**：连接面、模型名、业务码、字典编码。
 *
 * ## 为什么这一层独立于 `model/`
 *
 * `model/` 描述**对外形状**（`OperateLogView` / `OperateLogWriteView`），谁都可以
 * import 它，但它自己不含逻辑；本文件描述的是「这个包要向平台要什么、要报哪些码」
 * —— 它只被 `service/` 与 `route.ts` 消费。
 *
 * ## 四张表都有 `deleted` 与 `tenant_id`
 *
 * 与短信四张表（无 `deleted`、物理删）**相反**：`V20260926_110004__system_logger_baseline.sql`
 * 的四段 DDL 里都有 `"deleted" INTEGER` 与 `"tenant_id" BIGINT`。所以：
 *
 * - 每一条读都要带 `deleted <> 1`（Jimmer `@LogicalDeleted("1")` 是自动加的，
 *   `tgm-ext` 不会替你加，见 `entity-model/traits.ts` 的 `LOGICAL_DELETED.readFilter`）；
 * - 每一条读还要带 `tenant_id = <访问租户>`（实测：`/system/login-log/page`
 *   的 `status=true` 989 行 + `status=false` 118 行 = 1107 = 该租户总行数，
 *   `/root/wt-probe/logger/p3.py`）；
 * - `delete` 是**逻辑删**（`update` 到 `deleted = 1` + `updateTime`/`updater`），
 *   不是 `deletesIn()`。实测：`DELETE /system/operate-log/delete?id=<新行>` 之后
 *   库里那一行仍在、`deleted = 1`、`update_time` 被顶到删除时刻
 *   （`/root/wt-probe/logger/p8.sh` 那组 `psql` 回读），且 `GET /get?id=` 回 `null`。
 */
import type { Db } from '@zjarlin/tgm-ext/backend'

/**
 * 本包需要的连接表面。
 *
 * 收窄到 `Pick` 而不是收整个 `Db`：`writes()` / `registerModels()` / `useDriver()`
 * 出现在签名上就会有人「顺手」在业务里再建一个模型或换一次驱动。
 *
 * | 成员 | 谁用 | 用来做什么 |
 * | --- | --- | --- |
 * | `queries` | 读侧 | 谓词读端口（`page` / `get` / 六别名 / `page-list`） |
 * | `queriesIn` | 写侧 | 事务内读：`upsert` 预取 `createTime`、`update-status` 取当前行 |
 * | `modelNamed` | 写侧 | `saveModelOnSession()` 要模型对象 |
 * | `updatesIn` | 写侧 | `update` / `delete` / `delete-list`：条件里要带 `deleted = 0` |
 * | `connection` | 写侧 | 写入口从连接取命名策略与占位符风格 |
 * | `transaction` | 写侧 | 五条写端点与 `update-status` 的原子边界 |
 *
 * `updatesIn` 是**必须**的，不是「顺手多要一个」：`saveModelOnSession` 的条件恒为
 * 「主键 = ?」，表达不出 Jimmer 逻辑删除自带的那一半 `deleted = 0`。少了它，
 * 对一条已逻辑删的行 `update` 会回 `1`（而 JVM 回 `0`）、`delete` 再删一次也回
 * `true`（而 JVM 回 `false`）。三条都是干净库实测，见 `logger-write.ts` 文件头。
 *
 * `deletesIn` **不在**名单里：四张表都是逻辑删，物理删一个都没有。留着它等于
 * 允许「顺手写一条绕过 `deleted` 的 DELETE」—— 而那样的行会在下一次 Jimmer 读里
 * 直接消失（我们这边则不会），两端立刻分叉。
 */
export type LoggerDbConnection = Pick<
  Db,
  'queries' | 'queriesIn' | 'modelNamed' | 'updatesIn' | 'connection' | 'transaction'
>

/** 模型名（`tgm-ext` 的 `modelNamed()` 口径，不是表名）。 */
export const OPERATE_LOG_MODEL = 'OperateLog'
export const LOGIN_LOG_MODEL = 'LoginLog'
export const API_ACCESS_LOG_MODEL = 'ApiAccessLog'
export const API_ERROR_LOG_MODEL = 'ApiErrorLog'
/** `page-list` 与写响应要内联/回读用户行（`fetchPaths` 的 `user.*`）。 */
export const SYSTEM_USER_MODEL = 'SystemUser'
/** 登录结果字典（`LoggerConstants.LOGIN_RESULT_DICT_TYPE`）。 */
export const DICT_DATA_MODEL = 'DictData'

/**
 * 契约键（`lowcode_runtime_contract.contract_key` = `MODEL:<code>`）。
 *
 * 与 `R__lowcode_runtime_contract_lib_biz_system_logger.sql` 逐字一致 ——
 * 写侧的必填校验就靠它，打错一个字符的症状是从库里读不到契约（500），
 * 不是「校验被跳过」。
 */
export const OPERATE_LOG_CONTRACT = 'operateLog'
export const LOGIN_LOG_CONTRACT = 'loginLog'
export const API_ACCESS_LOG_CONTRACT = 'apiAccessLog'
export const API_ERROR_LOG_CONTRACT = 'apiErrorLog'

/**
 * `LoggerConstants.kt` 的两个业务码。
 *
 * 业务码与平台错误是两个维度：业务码恒 HTTP 200、`body.code` 是这些数字；
 * 平台错误走 HTTP 码。数字**写死**照抄 Kotlin 常量 —— 它们不可推导。
 */
export const API_ERROR_LOG_NOT_FOUND = 1_001_002_000
export const API_ERROR_LOG_PROCESSED = 1_001_002_001

/** `LoggerConstants.INITIAL_PROCESS_STATUS`：`update-status` 只接受「未处理」的行。 */
export const INITIAL_PROCESS_STATUS = 0

/** `LoggerConstants.LOGIN_RESULT_DICT_TYPE`：`page-list` 用它把 `result` 翻成中文。 */
export const LOGIN_RESULT_DICT_TYPE = 'system_login_result'

/**
 * `page-list` 里 `extra` 的 12 个键，顺序逐字照抄 `OperateLogExtra.kt`。
 *
 * 写在这里而不是渲染时从 JSON 里取：DTO 的 `params` / `attributes` 有默认值
 * `{}`，其余 11 个是 `null` —— 也就是说**库里那份 JSON 缺哪个键，响应里就补哪个
 * 默认值**，而不是跟着库里的键漂。实测（`/root/wt-probe/logger/p2.py`）：
 * 库里的 `extra` 是 `{"operationType":"delete"}` 时，响应里仍然出现 12 个键。
 */
export const OPERATE_LOG_EXTRA_KEYS: readonly string[] = [
  'result',
  'resultDesc',
  'operatorUsername',
  'operationType',
  'operationTypeDesc',
  'operationObject',
  'sourceType',
  'sourceId',
  'occurredAt',
  'params',
  'attributes',
  'error',
]

/**
 * `fetchPaths` 里的 `user.*` / `processUser.*` 在响应中内联的**用户行**列。
 *
 * 为什么这里有一份 `system_users` 的列清单：功能包之间不允许互相依赖
 * （`system-api` 的 `legacy-conditions.ts` 文件头有这条约束的出处），所以
 * `system-logger` 不能 import `system-user` 的 `UserView`。而 JVM 侧的
 * `/infra/api-access-log/page` 确实把用户行内联进来了 —— 实测那一行是
 * `{id, createTime, updateTime, nickname, password, sex, status, tenantId,
 * userType, username}`（`/root/wt-probe/logger/p4.py`），即
 * `system_users` 这一行**非空**的列。
 *
 * 所以这份清单是「`SystemUser` 的列」而不是「`UserView` 的 32 个键」：
 * JVM 内联的是 **Jimmer 实体**，不是 `/system/user/get` 那个投影 ——
 * 它没有 `depts` / `roles` / `posts` / `*_dictText`，但有 `password`
 * （bcrypt 哈希）。**照抄**：两端逐字节相同是迁移判据，脱敏要两端一起改。
 *
 * **`updater` / `creator` 不在这份清单里**：它们是 `SystemAuditable` 上的
 * `@ManyToOne` **关联**（指向 `SystemUser` 自身），不在 Jimmer
 * `allScalarFields()` 里，所以实体内联时这两个键压根不出现。252 实测
 * `GET /infra/api-error-log/page?pageSize=1` 的 `user` 恰好 10 个键：
 * `id, createTime, updateTime, nickname, password, sex, status, tenantId,
 * userType, username`。上一版照抄「列清单」时把这两列当成普通标量加了进来，
 * 于是 TS 侧多出 `creator`（`updater` 因为该行 `update_time` 非空而
 * `updater_id` 也非空 —— 真库里两个都可能出现）。
 * `dept-read.ts` 的 `personInChargeOf()` 是同一条判据的**正确**样板。
 */
export const SYSTEM_USER_ROW_PROPERTIES: readonly string[] = [
  'id',
  'createTime',
  'updateTime',
  'avatar',
  'detailAddress',
  'email',
  'entryDate',
  'idCard',
  'loginDate',
  'loginIp',
  'mobile',
  'nation',
  'nativePlace',
  'nickname',
  'password',
  'realname',
  'remark',
  'sex',
  'status',
  'tenantId',
  'userType',
  'username',
  'workNo',
  'currentAreaId',
]

/**
 * `system_users` 里 `bigint` 的列（响应里是**字符串**）。
 *
 * 与 {@link SYSTEM_USER_ROW_PROPERTIES} 对齐：`updater` / `creator` 是关联不是
 * 标量列，两份清单里都不出现。
 */
export const SYSTEM_USER_LONG_PROPERTIES: readonly string[] = [
  'id',
  'tenantId',
  'currentAreaId',
]

/** `system_users` 里 `integer` 的列（响应里是数字）。 */
export const SYSTEM_USER_INT_PROPERTIES: readonly string[] = ['status', 'userType']

/**
 * `system_users` 里**时间戳**的列（响应里是 `yyyy-MM-dd HH:mm:ss`）。
 *
 * 只有审计那两列：`loginDate` / `entryDate` 在 `SystemUser` 的实体声明里是
 * `varchar`（`entity-model/backend/entities.ts`），存的就是前端填的
 * `"2025-09-02"` 这种日期文本 —— 把它们也过一遍 `dateTimeText()` 会把
 * 「没填」与「填了但只有日期」两种值揉成同一种空串。
 */
export const SYSTEM_USER_TIME_PROPERTIES: readonly string[] = ['createTime', 'updateTime']
