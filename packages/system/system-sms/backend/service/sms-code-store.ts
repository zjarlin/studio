/**
 * `SmsCodeStore` —— 短信验证码的发送与核销，Kotlin `SmsCodeStore.kt` 的同构翻译。
 *
 * 这个类只有两条方法，但两条都带着一串**互相依赖**的判据，所以判据全部写成
 * 小函数并在下面逐条注明实测出处，而不是散在 `if` 里。
 *
 * ## 一、`send()` 的判据顺序（`m11.py` / `SmsCodeStore.kt`）
 *
 * | 顺序 | 判据 | 失败 |
 * | --- | --- | --- |
 * | 1 | 上一条验证码距今 `< 60s` | `1002014005 短信发送过于频繁` |
 * | 2 | 同一天且 `todayIndex >= 10` | `1002014004 超过每日短信发送数量` |
 * | 3 | 落一行 `system_sms_code` | — |
 * | 4 | 调 `SmsService.sendIfTemplateExistsInSession()` | 模板缺失时**不报错** |
 *
 * 第 1 条在 2 之前是可见行为：`m11.py` 里连打两次 `send-sms-code`，第二次回的是
 * `短信发送过于频繁` 而不是「超过每日发送数量」—— 那一刻 `todayIndex` 才 1。
 *
 * 第 4 条**吞掉**模板缺失：Kotlin 的 `sendIfTemplateExistsInCurrentTransaction`
 * 回 `null` 就什么也不做。验证码已经落库，短信模板缺了不该让整个发码请求回滚 ——
 * 失败的那条路径是「日志没写、验证码还在」，用户拿不到短信但重试会撞第 1 条。
 * 这是 Kotlin 的既有缺陷，**照抄**（台账已记账）。
 *
 * ## 二、`todayIndex` 的算法
 *
 * `lastCode.createTime.toLocalDate() == now.toLocalDate()` 且上一条存在 → `+1`，
 * 否则重置成 `1`。比较的是**本地日期**（Kotlin `LocalDate`），不是 UTC 日期 ——
 * 东八区的「今天」与 UTC 差 8 小时，用 UTC 会让每天 00:00–08:00 的发码算进前一天。
 *
 * ## 三、`consume()` 的判据顺序
 *
 * | 顺序 | 判据 | 失败 |
 * | --- | --- | --- |
 * | 1 | 按 `mobile + code + scene` 取最近一条 | `1002014000 验证码不存在` |
 * | 2 | `createTime + 5min` 已早于现在 | `1002014001 验证码已过期` |
 * | 3 | `used` 为真 | `1002014002 验证码已使用` |
 * | 4 | 更新 `used` / `usedTime` / `usedIp` | — |
 *
 * 过期判在已用之前：同一条验证码既过期又已用时，JVM 回的是「已过期」。
 *
 * ## 四、`createIp` / `usedIp` 截断到 15 字符
 *
 * `take(MAX_IP_LENGTH)`：IPv4 最长 15 字符。IPv6 会被**截断**而不是拒绝
 * （`2001:db8::1` 截成 `2001:db8::1`、`2001:0db8:0000:0000:0000:0000:0000:0001`
 * 截成前 15 位）—— 截断后的值过不了任何校验，但它只用于风控排查，不参与判定。
 *
 * ## 五、`tenant_id` **不写**
 *
 * `system_sms_code` 是 SMS 四张表里唯一带 `tenant_id` 的，但 `SmsCodeStoreImpl.kt`
 * 的 `AuthSmsCode { … }` 草稿里没赋这个属性 —— 实测落库是 NULL
 * （`m11.py` 之后 `select tenant_id` 为空）。TS 侧照抄：不写就是 NULL，
 * 补一个「当前租户」会让两端在跨租户代访问时给出不同的行。
 */
import { GRM_DB, type DbSession, type FieldFilter } from '@zjarlin/grm-db/backend'
import { saveModelOnSession } from '@zjarlin/ts-grm-ext/backend'
import {
  businessError,
  currentTimestamp,
  dateTimeText,
  legacyIdGenerator,
} from '@zjarlin/system-api/backend'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import {
  MAX_IP_LENGTH,
  SMS_CODE_BOUND,
  SMS_CODE_DAILY_LIMIT,
  SMS_CODE_DAILY_LIMIT_EXCEEDED,
  SMS_CODE_EXPIRE_MINUTES,
  SMS_CODE_EXPIRED,
  SMS_CODE_LENGTH,
  SMS_CODE_MODEL,
  SMS_CODE_NOT_FOUND,
  SMS_CODE_SEND_INTERVAL_SECONDS,
  SMS_CODE_SEND_TOO_FAST,
  SMS_CODE_USED,
  type SmsCodeScene,
  type SmsDbConnection,
} from '../contract.ts'
import { SmsService } from './sms-service.ts'

/** `AuthSmsCode` 的读投影（`SMS_CODE_FETCHER` = `allScalarFields()`）。 */
const SMS_CODE_PROPERTIES: readonly string[] = [
  'id', 'createTime', 'mobile', 'code', 'scene', 'createIp', 'todayIndex', 'used',
  'usedTime', 'usedIp', 'tenantId',
]

/** 一行 `system_sms_code`（`db.queries()` 的返回形状；值全 `unknown`）。 */
interface SmsCodeRow {
  readonly id: unknown
  readonly createTime: unknown
  readonly mobile: unknown
  readonly code: unknown
  readonly scene: unknown
  readonly createIp: unknown
  readonly todayIndex: unknown
  readonly used: unknown
  readonly usedTime: unknown
  readonly usedIp: unknown
}

/** 归一之后的一行：`send()` / `consume()` 只认这四个字段。 */
interface SmsCodeEntry {
  readonly id: string
  /** `yyyy-MM-dd HH:mm:ss`（截到秒，`dateTimeText()` 的产物）。 */
  readonly createTime: string
  readonly todayIndex: number
  readonly used: boolean
}

/**
 * 短信验证码的发送与核销。
 *
 * `@Single` 以**类自身**为 token（与三个 SMS Service 同一处置）。
 *
 * 调用方负责提供事务边界（Kotlin 的接口注释原话是「调用方负责提供 JDBC 事务边界」）：
 * `system-auth` 的三条端点各自 `db.transaction` 包一次，这里的两条方法都收
 * `session` 而不是自己开事务 —— 否则「发码 + 写日志」会变成两个事务，
 * 日志写失败时验证码留在库里。
 */
@Single()
export class SmsCodeStore {
  constructor(
    @inject(GRM_DB) private readonly db: SmsDbConnection,
    @inject(SmsService) private readonly sms: SmsService,
  ) {}

  /**
   * 生成并落库一条验证码，随后尝试发短信。
   *
   * 返回落库的验证码（`system_sms_code.code`）—— **不是** Kotlin 的 `Unit`。
   * 多返回这一个值是为了让用例能断言「落库的 code 与短信里的 code 是同一个」，
   * 而 JVM 侧这件事只能靠对 `system_sms_log.template_params` 反查。
   */
  async send(
    session: DbSession,
    mobile: string,
    scene: SmsCodeScene,
    createIp: string,
  ): Promise<string> {
    const now = currentTimestamp()
    const last = await this.findLast(session, mobile)
    requireCanSend(last, now)
    const todayIndex = last !== undefined && localDateOf(last.createTime) === localDateOf(now)
      ? last.todayIndex + 1
      : 1
    const code = randomCode()
    await saveModelOnSession(this.db, session)(this.db.modelNamed(SMS_CODE_MODEL), {
      id: legacyIdGenerator.next(),
      createTime: now,
      mobile,
      code,
      scene: scene.value,
      createIp: createIp.slice(0, MAX_IP_LENGTH),
      todayIndex,
      used: false,
    }, { root: 'INSERT' })
    // 模板缺失时静默跳过（文件头第一条第 4 行）。
    await this.sms.sendIfTemplateExistsInSession(session, {
      templateCode: scene.templateCode,
      mobile,
      templateParams: { code },
      userType: scene.userType,
    })
    return code
  }

  /**
   * 核销一条验证码：不存在 / 已过期 / 已使用分别报三种业务码，成功后置 `used`。
   *
   * 注意「不存在」的判据是 `mobile + code + scene` **三者**同时命中：同一个码在
   * 另一个场景下签发的行不算命中（`scene` 进了 WHERE）。少了 `scene` 的症状是
   * 「会员侧的码能用于管理端登录」。
   */
  async consume(
    session: DbSession,
    mobile: string,
    code: string,
    scene: SmsCodeScene,
    usedIp: string,
  ): Promise<void> {
    const row = await this.findLast(session, mobile, code, scene.value)
    if (row === undefined) {
      throw businessError(SMS_CODE_NOT_FOUND, '验证码不存在')
    }
    const now = currentTimestamp()
    if (isBefore(plusMinutes(row.createTime, SMS_CODE_EXPIRE_MINUTES), now)) {
      throw businessError(SMS_CODE_EXPIRED, '验证码已过期')
    }
    if (row.used) {
      throw businessError(SMS_CODE_USED, '验证码已使用')
    }
    await saveModelOnSession(this.db, session)(this.db.modelNamed(SMS_CODE_MODEL), {
      id: row.id,
      used: true,
      usedTime: now,
      usedIp: usedIp.slice(0, MAX_IP_LENGTH),
    }, { root: 'UPDATE' })
  }

  /**
   * `findLast()`：`ORDER BY create_time DESC, id DESC`，取第一行。
   *
   * `code` / `scene` 给了才进 WHERE（Kotlin 的两个 `code?.let` / `scene?.let`）。
   * `createTime` 的排序值是 `varchar` 列，但格式固定成 `yyyy-MM-dd HH:mm:ss`，
   * 字典序与时间序一致 —— 加 `id DESC` 兜住「同一秒内插了两行」。
   */
  private async findLast(
    session: DbSession,
    mobile: string,
    code?: string,
    scene?: number,
  ): Promise<SmsCodeEntry | undefined> {
    const filters: FieldFilter[] = [{ kind: 'equals', property: 'mobile', value: mobile }]
    if (code !== undefined) {
      filters.push({ kind: 'equals', property: 'code', value: code })
    }
    if (scene !== undefined) {
      filters.push({ kind: 'equals', property: 'scene', value: scene })
    }
    const rows = await this.db
      .queriesIn<SmsCodeRow>(session, SMS_CODE_MODEL, SMS_CODE_PROPERTIES)
      .list({
        filters,
        orders: [
          { property: 'createTime', direction: 'desc' },
          { property: 'id', direction: 'desc' },
        ],
      })
    const [row] = rows
    if (row === undefined) {
      return undefined
    }
    return {
      id: String(row.id),
      createTime: dateTimeText(row.createTime) ?? '',
      todayIndex: Number(row.todayIndex),
      // PG 给 boolean、sql.js 给 0/1。
      used: row.used === true || row.used === 1 || row.used === '1',
    }
  }
}

/** `requireCanSend()`：先「太频繁」后「超每日上限」（文件头第一节）。 */
function requireCanSend(last: SmsCodeEntry | undefined, now: string): void {
  if (last === undefined) {
    return
  }
  if (isAfter(plusSeconds(last.createTime, SMS_CODE_SEND_INTERVAL_SECONDS), now)) {
    throw businessError(SMS_CODE_SEND_TOO_FAST, '短信发送过于频繁')
  }
  if (
    localDateOf(last.createTime) === localDateOf(now)
    && last.todayIndex >= SMS_CODE_DAILY_LIMIT
  ) {
    throw businessError(SMS_CODE_DAILY_LIMIT_EXCEEDED, '超过每日短信发送数量')
  }
}

/**
 * `crypto.randomInt(bound)` 的取法。
 *
 * `node:crypto` 的 `randomInt` 在 Bun 里存在、在浏览器里没有；用
 * `globalThis.crypto.getRandomValues` 自己拼一个更稳，而且这条路径只可能在服务端
 * 跑（`system-auth` 的三条端点是 REST）。取 `[0, bound)` 与 Kotlin 的
 * `SecureRandom.nextInt(bound)` 逐字一致：两者都是左闭右开。
 *
 * 拒绝采样（`if (value >= limit) continue`）处理 `2^32 % bound != 0` 的偏差：
 * `1_000_000` 不整除 `2^32`，直接 `%` 会让前半段的概率高约 2.3e-7 —— 对 6 位码
 * 来说可以忽略，但拒绝采样只多一行、不影响可读性，就没有理由留着偏差。
 */
function randomIntOf(bound: number): number {
  const limit = Math.floor(0x1_0000_0000 / bound) * bound
  const buffer = new Uint32Array(1)
  for (;;) {
    globalThis.crypto.getRandomValues(buffer)
    const value = buffer[0] ?? 0
    if (value < limit) {
      return value % bound
    }
  }
}

/**
 * `SecureRandom.nextInt(SMS_CODE_BOUND)` + `padStart(SMS_CODE_LENGTH, '0')`。
 *
 * 用 `crypto.randomInt()` 而不是 `Math.random()`：后者是 xorshift128+，可预测，
 * 而验证码是可预测就等于可爆破。`randomInt(0, 1_000_000)` 的左闭右开区间与
 * Kotlin 的 `nextInt(bound)` 逐字一致（都是 `[0, bound)`）。
 */
function randomCode(): string {
  return String(randomIntOf(SMS_CODE_BOUND)).padStart(SMS_CODE_LENGTH, '0')
}

/**
 * `yyyy-MM-dd HH:mm:ss` → **本地时区**的 epoch 毫秒。
 *
 * 用 `new Date(y, m-1, d, …)` 而不是 `Date.parse()`：后者对
 * `yyyy-MM-dd HH:mm:ss` 这种**非 ISO** 串在各引擎上的行为不一致（V8 当本地时间、
 * 别的引擎当 UTC 或直接 `NaN`）。构造器形式是本地时间，与 Kotlin 的
 * `LocalDateTime` 语义相同。
 *
 * 秒以下的小数被忽略：`dateTimeText()` 已经截到秒，而 PG 里的原文可能带微秒
 * （`2026-11-25 06:04:26.220965`）—— `.220965` 与整秒差 0.22 秒，
 * 「60 秒间隔」的判据不会被它影响；忽略它比四舍五入更接近 Kotlin
 * （`createTime.plusSeconds(60)` 保留微秒，比较的是完整时刻，而这里截断到秒
 * 只会让判据**更宽松**最多 1 秒 —— see `tests/sms-code-store.test.ts` 的
 * 「同一秒内两条」用例）。
 */
function epochMillisOf(text: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(text)
  if (match === null) {
    return Number.NaN
  }
  return new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    Number(match[4]),
    Number(match[5]),
    Number(match[6]),
  ).getTime()
}

/** 时间戳 + 秒。 */
function plusSeconds(text: string, seconds: number): string {
  return timestampOf(epochMillisOf(text) + seconds * 1000)
}

/** 时间戳 + 分钟。 */
function plusMinutes(text: string, minutes: number): string {
  return timestampOf(epochMillisOf(text) + minutes * 60 * 1000)
}

/** epoch 毫秒 → `yyyy-MM-dd HH:mm:ss`（**本地时间**，与 `currentTimestamp()` 同形）。 */
function timestampOf(epochMillis: number): string {
  const value = new Date(epochMillis)
  const pad = (part: number): string => String(part).padStart(2, '0')
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`
    + ` ${pad(value.getHours())}:${pad(value.getMinutes())}:${pad(value.getSeconds())}`
}

/** `LocalDateTime.isBefore(other)`：`a` 早于 `b`。 */
function isBefore(a: string, b: string): boolean {
  return epochMillisOf(a) < epochMillisOf(b)
}

/** `LocalDateTime.isAfter(other)`：`a` 晚于 `b`。 */
function isAfter(a: string, b: string): boolean {
  return epochMillisOf(a) > epochMillisOf(b)
}

/** 本地日期部分（`LocalDateTime.toLocalDate()` 的字符串等价物）。 */
function localDateOf(text: string): string {
  return text.slice(0, 10)
}
