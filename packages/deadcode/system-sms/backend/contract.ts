/**
 * `/system/sms-channel`、`/system/sms-template`、`/system/sms-log` 与
 * `/system/sms/callback` 的**协议契约**：连接面、业务码、验证码场景枚举，
 * 以及三份模型元数据（哪个属性、什么类型、哪些是 NOT NULL）。
 *
 * ## 为什么这一层独立于 `model/`
 *
 * `model/` 描述**对外形状**（`XxxView` / `XxxWriteView`），谁都可以 import 它，
 * 但它自己不含逻辑；本文件描述的是「这个包要向平台要什么、要报哪些码」——
 * 它只被 `service/` 与 `route.ts` 消费。合成一个文件的后果是
 * 「加一个业务码」与「改一个响应键」变成同一次 diff，而它们的影响面完全不同。
 *
 * ## 三张表都是物理删除
 *
 * 四张 SMS 表的迁移里**都没有 `deleted` 列**（`V20260926_110006__system_sms_baseline.sql`
 * 逐字可见）。所以 `delete` / `delete-list` 走 `db.deletesIn()` 而不是
 * `updatesIn().set({ deleted: 1 })` —— `system-foundation` 的软删做法在这里
 * 会写一个不存在的列，两种方言各报一种错。
 *
 * ## `SmsCodeScene` 为什么住在这个包里
 *
 * 它同时被 `system-auth`（三条短信认证端点）与本包（`SmsCodeStore`）使用。
 * 依赖方向是 **`system-auth` → `system-sms`**：短信能力是底座，认证是消费者。
 * 反过来放会让本包为了一个枚举依赖整个认证包，而认证包又要注入本包的
 * `SmsCodeStore` —— 那就是循环。
 */
import type { Db } from '@zjarlin/tgm-ext/backend'

/**
 * 本包需要的连接表面。
 *
 * 收窄到 `Pick` 而不是收整个 `Db`：`writes()` / `registerModels()` / `useDriver()`
 * 出现在签名上就会有人「顺手」在业务里再建一个模型或换一次驱动。名单是**枚举**的，
 * `Db` 将来多一个入口时这里不会自动获得它。
 *
 * | 成员 | 谁用 | 用来做什么 |
 * | --- | --- | --- |
 * | `queries` | 读侧 | 谓词读端口（`page` / `get` / 六别名清单） |
 * | `queriesIn` | 写侧 | 事务内读：`upsert` 预取 `createTime`、字典翻译 |
 * | `modelNamed` | 写侧 | `saveModelOnSession()` 要模型对象，不要模型名 |
 * | `connection` | 写侧 | 写入口从连接取命名策略与占位符风格 |
 * | `transaction` | 写侧 | 五条写端点的原子边界 |
 * | `deletesIn` | 写侧 | 四张表都没有 `deleted` 列 → 物理删除按描述符删 |
 *
 * `updatesIn` **不在**名单里：本包的删除全是物理删，逻辑删位一个都没有，
 * 留着它就等于允许「顺手写一条不带 `save` 语义的 UPDATE」。
 */
export type SmsDbConnection = Pick<
  Db,
  'queries' | 'queriesIn' | 'modelNamed' | 'connection' | 'transaction' | 'deletesIn'
>

/** 模型名（`tgm-ext` 的 `modelNamed()` 口径，不是表名）。 */
export const SMS_CHANNEL_MODEL = 'SmsChannel'
export const SMS_TEMPLATE_MODEL = 'SmsTemplate'
export const SMS_LOG_MODEL = 'SmsLog'
export const SMS_CODE_MODEL = 'AuthSmsCode'
export const DICT_DATA_MODEL = 'DictData'

/** 契约键的后半段（`lowcode_runtime_contract.contract_key` = `MODEL:<code>`）。 */
export const SMS_CHANNEL_CONTRACT = 'smsChannel'
export const SMS_TEMPLATE_CONTRACT = 'smsTemplate'
export const SMS_LOG_CONTRACT = 'smsLog'

/** `SmsConstants.kt` 的 `ENABLED_STATUS`：渠道「启用」状态。 */
export const ENABLED_STATUS = 1
/** `SmsConstants.kt` 的 `SMS_SEND_STATUS_SUCCESS`。 */
export const SMS_SEND_STATUS_SUCCESS = 10
/** `SmsConstants.kt` 的 `SMS_RECEIVE_STATUS_INIT`。 */
export const SMS_RECEIVE_STATUS_INIT = 0
/** `SmsConstants.kt` 的 `SMS_CODE_LENGTH`。 */
export const SMS_CODE_LENGTH = 6
/** `SmsConstants.kt` 的 `SMS_CODE_BOUND`：`SecureRandom.nextInt` 的上界。 */
export const SMS_CODE_BOUND = 1_000_000
/** `SmsConstants.kt` 的 `SMS_CODE_EXPIRE_MINUTES`。 */
export const SMS_CODE_EXPIRE_MINUTES = 5
/** `SmsConstants.kt` 的 `SMS_CODE_SEND_INTERVAL_SECONDS`。 */
export const SMS_CODE_SEND_INTERVAL_SECONDS = 60
/** `SmsConstants.kt` 的 `SMS_CODE_DAILY_LIMIT`。 */
export const SMS_CODE_DAILY_LIMIT = 10

/**
 * `SmsConstants.kt` 的六个业务码。
 *
 * 业务码与平台错误是两个维度（`legacy-business-error.ts` 的文件头有完整对照）：
 * 业务码恒 HTTP 200、`body.code` 是这些数字，前端按码分支；平台错误走 HTTP 码。
 * 数字**写死**照抄 Kotlin 常量，不从任何映射推导 —— 它们不可推导。
 */
export const SMS_TEMPLATE_NOT_EXISTS = 1_002_012_000
export const SMS_CODE_NOT_FOUND = 1_002_014_000
export const SMS_CODE_EXPIRED = 1_002_014_001
export const SMS_CODE_USED = 1_002_014_002
export const SMS_CODE_DAILY_LIMIT_EXCEEDED = 1_002_014_004
export const SMS_CODE_SEND_TOO_FAST = 1_002_014_005

/**
 * `AuthSmsServiceImpl` 用到的 `UserConstants.kt` 六个常量。
 *
 * 认证那三条端点虽然住在 `system-auth`，但这些码的语义属于用户域
 * （「该手机号尚未注册」「手机号不存在」），所以常量也放在这里 ——
 * 两个包都要用同一批数字，各抄一份就会在某次改动后分叉。
 */
export const AUTH_MOBILE_NOT_EXISTS = 1_002_000_007
export const USER_MOBILE_NOT_EXISTS = 1_002_003_010
export const AUTH_LOGIN_USER_DISABLED = 1_002_000_001
export const ADMIN_USER_TYPE = 2
export const MIN_PASSWORD_LENGTH = 4
export const MAX_PASSWORD_LENGTH = 16
export const USER_ENABLED_STATUS = 1
export const SUPER_ADMIN_ROLE = 'super_admin'
export const WILDCARD_PERMISSION = '*:*'

/**
 * `SmsCodeStore.kt` 的 `SmsCodeScene` 枚举 —— **七个**场景，逐字照抄。
 *
 * `templateCode` 与 `userType` 是枚举的载荷：发码时用 `templateCode` 找模板、
 * 用 `userType` 落到 `system_sms_log.user_type`。`value` 是 `system_sms_code.scene`
 * 的落库值，也是协议里 `scene` 参数的口径。
 *
 * 顺序照抄 Kotlin（`fromValue()` 用 `entries.firstOrNull`，重复值取第一个 ——
 * 保持同序才能保证「将来有人加了重复值」时两端选同一个）。
 */
export const SMS_CODE_SCENES = [
  { name: 'MEMBER_LOGIN', value: 1, templateCode: 'user-sms-login', userType: 1 },
  { name: 'MEMBER_UPDATE_MOBILE', value: 2, templateCode: 'user-update-mobile', userType: 1 },
  { name: 'MEMBER_UPDATE_PASSWORD', value: 3, templateCode: 'user-update-password', userType: 1 },
  { name: 'MEMBER_RESET_PASSWORD', value: 4, templateCode: 'user-reset-password', userType: 1 },
  { name: 'ADMIN_LOGIN', value: 21, templateCode: 'admin-sms-login', userType: 2 },
  { name: 'ADMIN_REGISTER', value: 22, templateCode: 'admin-sms-register', userType: 2 },
  { name: 'ADMIN_RESET_PASSWORD', value: 23, templateCode: 'admin-reset-password', userType: 2 },
] as const

/** 一个短信场景。 */
export type SmsCodeScene = (typeof SMS_CODE_SCENES)[number]

/** `SmsCodeScene.fromValue()`：找不到回 `null`（不是抛错，调用方给 400 文案）。 */
export function smsCodeSceneOf(value: unknown): SmsCodeScene | null {
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    return null
  }
  return SMS_CODE_SCENES.find((scene) => scene.value === value) ?? null
}

/**
 * `AuthSmsServiceImpl.kt` 的 `ADMIN_SMS_SCENES`：管理端只认这三个场景。
 *
 * 抽取成值集合而不是在每个调用点写三个比较：`sendCode` 的判据是
 * 「不是这三个 → 400 `不支持的短信发送场景`」，漏一个的症状是某个场景在
 * TS 上能用、在 JVM 上不能用（或反过来），而它只在登录页上体现。
 */
export const ADMIN_SMS_SCENES: ReadonlySet<number> = new Set([21, 22, 23])

/** `AuthSmsServiceImpl.kt` 的 `MOBILE_PATTERN`，逐字。 */
export const MOBILE_PATTERN =
  /^(?:(?:\+|00)86)?1(?:(?:3[\d])|(?:4[0,1,4-9])|(?:5[0-3,5-9])|(?:6[2,5-7])|(?:7[0-8])|(?:8[\d])|(?:9[0-3,5-9]))\d{8}$/

/** `SmsCodeStoreImpl.kt` 的 `MAX_IP_LENGTH`。 */
export const MAX_IP_LENGTH = 15
