import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { utcDateTimeTextOfDate } from '@zjarlin/date-kit/shared'
import { isPlatformError } from '@zjarlin/platform-http-contract/shared'
import { isBusinessError } from '@zjarlin/system-api/backend'
import { SmsCodeStore, SmsReadService, SmsService } from '@zjarlin/system-sms-ui/backend'
import { AuthSmsService, AuthenticationServiceImpl, DatabaseAuthRepository } from '../backend/index.ts'
import { AuthSmsService as AuthSmsServiceFromService } from '../backend/service/auth-sms.ts'
import type { AuthConfig, PasswordHasher, PasswordVerifier } from '../backend/types.ts'
import { openAuthSqlite, query, rows, type AuthDatabase } from './support/database.ts'

/**
 * 三条短信认证端点在**真库**（sql.js + ts-grm）上的判据、事务边界与落库形状。
 *
 * 这一份只回答「语义怎么落库」；「协议怎么翻成语义」（`Content-Type` 判据、
 * `body.mobile` 原样转交、匿名标注）在 `tests/route.test.ts` 的记录实现上证明。
 * 分开之后，改 SQL 不必跟着改路由的期望值 —— 反之亦然。
 *
 * 每条判据的注释都带**实测出处**：`/root/wt-probe/sms/*.py` 是打 JVM
 * （`127.0.0.1:48095/admin-api`，库 `wt_user_probe`）的探针脚本，
 * 编号与 `docs/features/ts-backend-migration/migration-ledger.md` 的「之八」一致。
 */

const CONFIG: AuthConfig = {
  JWT_SECRET: 'auth-sms-test-secret-key',
  JWT_ISSUER: 'zjarlin-test',
  JWT_AUDIENCE: 'zjarlin-test-audience',
  JWT_ACCESS_TOKEN_SECONDS: 600,
  JWT_REFRESH_TOKEN_SECONDS: 1200,
  DEFAULT_TENANT_ID: '2002',
}

/**
 * 假的 BCrypt 端口：摘要写成 `encoded:<明文>`。
 *
 * 不用 `Bun.password`：本包的后端半边也会被前端构建图与其它宿主加载，
 * 那边没有 `Bun.*`（`backend/password.ts` 的文件头讲了这件事）。用例要断言的是
 * **谁把哪段明文交给了摘要端口**，真 BCrypt 的盐会让这条断言无法逐字比对。
 */
function password(): PasswordVerifier & PasswordHasher {
  return {
    async verify(plain: string, encoded: string): Promise<boolean> {
      return encoded === `encoded:${plain}`
    },
    async hash(plain: string): Promise<string> {
      return `encoded:${plain}`
    },
  }
}

interface Harness {
  readonly database: AuthDatabase
  readonly sms: AuthSmsService
  readonly auth: AuthenticationServiceImpl
}

/**
 * 一套真服务：`Db` 一条（sql.js 内存库）+ 三个 SMS 服务 + 认证仓储。
 *
 * 全部**手工 new**，不跑容器：`@Single()` 的装饰器只在模块求值时登记 provider，
 * 构造本身与容器无关。这样每条用例都能拿到一条**干净**的库，
 * 「60 秒内第二条」这类判据不必靠 sleep 或共享状态。
 */
async function harness(): Promise<Harness> {
  const database = await openAuthSqlite()
  const read = new SmsReadService(database.db)
  const smsService = new SmsService(database.db, read)
  const codes = new SmsCodeStore(database.db, smsService)
  const repository = new DatabaseAuthRepository(database.db, CONFIG.DEFAULT_TENANT_ID)
  const auth = new AuthenticationServiceImpl(repository, CONFIG, password())
  const sms = new AuthSmsService(repository, password(), codes, database.db, auth)
  return { database, sms, auth }
}

let current: Harness | undefined

beforeEach(async () => {
  current = await harness()
})

afterEach(async () => {
  await current?.database.dispose()
  current = undefined
})

/** 当前用例的那套服务；`beforeEach` 之后必定存在。 */
function h(): Harness {
  if (current === undefined) throw new Error('用例没有初始化夹具')
  return current
}

/**
 * **UTC** 墙钟 `yyyy-MM-dd HH:mm:ss`，往过去推 `seconds` 秒 —— 与写侧同一口径。
 *
 * 走 `@zjarlin/date-kit` 的 `utcDateTimeTextOfDate`：夹具造的「过去时刻」必须与写侧
 * （同包里的 `currentTimestamp()`，也就是 `nowUtcText`）**同一套 getter**，否则
 * 60 秒 / 每日上限这两条判据会整体错一个时区偏移，而且只在非 UTC 机器上错。
 *
 * 这一条曾经写成 `textOfEpochMillis`（本地 getter）。写侧改成 UTC 之后两者就分家了：
 * 在 CST（UTC+8）机器上，夹具给 `23:33:32`（本地）、写侧给 `15:34:32`（UTC），
 * 「60 秒内不算重发」会被算成「已经在未来 8 小时」—— 判据恒真，用例全绿而语义全错。
 * 也就是说这个分家**不会**让用例变红，只会让它测的东西变掉；所以这里改成显式 UTC。
 */
function stampBefore(seconds: number): string {
  return utcDateTimeTextOfDate(new Date(Date.now() - seconds * 1000)) ?? ''
}

/** 往 `system_users` 插一行（只填投影要读的列 + 身份列）。 */
async function seedUser(
  harnessed: Harness,
  overrides: { id: number; mobile: string | null; status?: number; username?: string },
): Promise<void> {
  await query(
    harnessed.database.db,
    `INSERT INTO system_users
       (id, create_time, update_time, tenant_id, status, username, password, nickname, mobile, user_type)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      overrides.id,
      '2026-01-01 00:00:00',
      null,
      CONFIG.DEFAULT_TENANT_ID,
      overrides.status ?? 1,
      overrides.username ?? `user${overrides.id}`,
      'encoded:old-password',
      `用户 ${overrides.id}`,
      overrides.mobile,
      1,
    ],
  )
}

/** `system_sms_code` 的全部行（按 `id` 排序，方便断言「只有一行」）。 */
async function codeRows(harnessed: Harness): Promise<{
  mobile: string
  code: string
  scene: number
  createIp: string
  todayIndex: number
  used: number
  usedIp: string | null
}[]> {
  return rows(harnessed.database.db, `SELECT mobile, code, scene, create_ip AS createIp,
      today_index AS todayIndex, used, used_ip AS usedIp
    FROM system_sms_code ORDER BY id`)
}

/** 断言一个错误是**业务码**错误（HTTP 恒 200、`body.code` 是那一串数字）。 */
function businessCodeOf(error: unknown): number {
  if (!isBusinessError(error)) {
    throw new Error(`期望业务码错误，实际拿到 ${String(error)}`)
  }
  return error.code
}

describe('短信认证：发码的判据与落库（p1 / p2 / p6 实测）', () => {
  test('scene=22（注册）对**未注册**手机号也能发码：落一行 scene=22', async () => {
    const harnessed = h()
    // `p1.py`：注册场景天生是「还没有这个用户」，所以「手机号不存在」这条判据
    // 对它不生效 —— 实测 `scene=22` 用任意合法手机号都成功。
    await expect(harnessed.sms.sendCode('13900000001', 22, '172.16.1.1')).resolves.toBe(true)

    const [row] = await codeRows(harnessed)
    expect(row).toEqual({
      mobile: '13900000001',
      // 六位数字验证码（`SMS_CODE_LENGTH`）；具体值由 `crypto.randomInt` 给，这里只验形状。
      code: expect.stringMatching(/^\d{6}$/),
      scene: 22,
      createIp: '172.16.1.1',
      todayIndex: 1,
      used: 0,
      usedIp: null,
    })
    // 「不写日志」也是实测：`admin-sms-register` 模板不存在，`SmsCodeStore.send()`
    // 第 4 步把模板缺失**吞掉**（Kotlin `sendIfTemplateExistsInCurrentTransaction`
    // 回 null 就什么也不做）。这里夹具一行模板都没插，正是那个现场。
    expect(await rows(harnessed.database.db, 'SELECT id FROM system_sms_template')).toEqual([])
  })

  test('scene=21（登录）且手机号不存在 → 1002000007，且一行码都不落', async () => {
    const harnessed = h()
    // `p1.py`：非注册场景要先确认用户存在，失败是业务码而不是 400。
    const error = await harnessed.sms.sendCode('13900000002', 21, '172.16.1.1').catch((e: unknown) => e)
    expect(businessCodeOf(error)).toBe(1_002_000_007)
    expect((error as Error).message).toBe('手机号不存在')
    expect(await codeRows(harnessed)).toEqual([])
  })

  test('scene 不在 {21,22,23} → 400 不支持的短信发送场景', async () => {
    const harnessed = h()
    for (const scene of [1, 2, 3, 4, 20, 24, null, undefined]) {
      const error = await harnessed.sms.sendCode('13900000001', scene, '').catch((e: unknown) => e)
      expect(isPlatformError(error)).toBe(true)
      expect({ scene, message: (error as Error).message }).toEqual({
        scene,
        message: '不支持的短信发送场景',
      })
    }
  })

  test('mobile 空 / 全空白 / 缺键 → 手机号不能为空；格式错 → 手机号格式不正确', async () => {
    const harnessed = h()
    // `p1.py` / `p2.py`：`null` 与缺键都落到「不能为空」，`true` 先被 Jackson
    // 转成字符串 `"true"` 再判格式 —— 所以它是「格式不正确」而不是「不能为空」。
    for (const mobile of ['', '   ', null, undefined]) {
      const error = await harnessed.sms.sendCode(mobile, 22, '').catch((e: unknown) => e)
      expect({ mobile, message: (error as Error).message }).toEqual({
        mobile,
        message: '手机号不能为空',
      })
    }
    // `1.39e10` 这类**指数写法的数字 token** 不在这里：JVM 拿的是 JSON 原文
    // （`"1.39E10"` → 格式错），TS 侧 `JSON.parse` 已经把 token 变成 `13900000000`、
    // 只能给规范化结果（→ 通过）。这条偏离记在 `migration-ledger.md`，
    // 刻意不为它去改写 JSON 解析器。
    for (const mobile of ['1390000', '1390000000a', true]) {
      const error = await harnessed.sms.sendCode(mobile, 22, '').catch((e: unknown) => e)
      expect({ mobile, message: (error as Error).message }).toEqual({
        mobile,
        message: '手机号格式不正确',
      })
    }
    // 前后空白被 trim 掉（`p2.py`：`" 13900000001 "` 通过）。
    await expect(harnessed.sms.sendCode(' 13900000001 ', 22, '')).resolves.toBe(true)
    expect((await codeRows(harnessed))[0]?.mobile).toBe('13900000001')
  })

  test('scene 的类型宽容度：21.0 截断成 21；"abc" / true / [21] / 对象是 400 请求体形状错', async () => {
    const harnessed = h()
    // `p2.py` 逐条实测。前者走「发码」那条路（注册场景 22 换成合法用户也行，
    // 这里用 22 保证不依赖用户表），后者是 Jackson 反序列化整包失败。
    await seedUser(harnessed, { id: 1, mobile: '13900000001' })
    await expect(harnessed.sms.sendCode('13900000001', 21.0, '')).resolves.toBe(true)

    for (const scene of ['abc', true, [21], { a: 1 }, {}]) {
      const error = await harnessed.sms.sendCode('13900000001', scene, '').catch((e: unknown) => e)
      expect({ scene: JSON.stringify(scene), message: (error as Error).message }).toEqual({
        scene: JSON.stringify(scene),
        message: '请求体缺失、格式错误或 Content-Type 不受支持',
      })
    }
  })

  test('60 秒内的第二条 → 1002014005，且库里仍只有一行', async () => {
    const harnessed = h()
    // `m11.py` / `p1.py`：频率判据排在每日上限**之前**（此刻 `todayIndex` 才 1）。
    await harnessed.sms.sendCode('13900000001', 22, '')
    const error = await harnessed.sms.sendCode('13900000001', 22, '').catch((e: unknown) => e)
    expect(businessCodeOf(error)).toBe(1_002_014_005)
    expect((error as Error).message).toBe('短信发送过于频繁')
    expect((await codeRows(harnessed)).length).toBe(1)
  })

  test('同一天第 11 条 → 1002014004（并且失败的那次不落行）', async () => {
    const harnessed = h()
    // 手工造一行「两分钟前、todayIndex = 10」的码：间隔判据（60s）已经过去，
    // 于是这次失败只能来自每日上限。
    await query(
      harnessed.database.db,
      `INSERT INTO system_sms_code
         (id, create_time, mobile, code, create_ip, scene, today_index, used)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [1, stampBefore(120), '13900000001', '111111', '', 22, 10, 0],
    )
    const error = await harnessed.sms.sendCode('13900000001', 22, '').catch((e: unknown) => e)
    expect(businessCodeOf(error)).toBe(1_002_014_004)
    expect((error as Error).message).toBe('超过每日短信发送数量')
    expect((await codeRows(harnessed)).length).toBe(1)
  })

  test('昨天发的那条不算进今天：todayIndex 重置成 1', async () => {
    const harnessed = h()
    // `todayIndex` 的比较对象是**本地日期**（Kotlin `LocalDate`）。夹具里那一行
    // 造在 25 小时前，跨过一个本地日界 → 间隔判据通过、计数从 1 重新开始。
    await query(
      harnessed.database.db,
      `INSERT INTO system_sms_code
         (id, create_time, mobile, code, create_ip, scene, today_index, used)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [1, stampBefore(25 * 3600), '13900000001', '111111', '', 22, 10, 0],
    )
    await harnessed.sms.sendCode('13900000001', 22, '')
    const written = await codeRows(harnessed)
    expect(written.length).toBe(2)
    expect(written[1]?.todayIndex).toBe(1)
  })

  test('create_ip / used_ip 截断到 15 字符（IPv6 会被截，不会被拒）', async () => {
    const harnessed = h()
    // `SmsCodeStoreImpl.kt` 的 `take(MAX_IP_LENGTH)`：IPv4 最长 15 字符，
    // 这条截断只影响风控排查、不参与任何判定 —— 所以「截断」而不是「拒绝」。
    await harnessed.sms.sendCode('13900000001', 22, '2001:0db8:0000:0000:0000:0000:0000:0001')
    expect((await codeRows(harnessed))[0]?.createIp).toBe('2001:0db8:0000:')
  })
})

describe('短信认证：验证码登录（p1 / p6 / p7 实测）', () => {
  /** 发一条码并把它取出来 —— 短信用例里「拿到那个六位码」的唯一途径。 */
  async function issuedCode(harnessed: Harness, mobile: string, scene = 22): Promise<string> {
    await harnessed.sms.sendCode(mobile, scene, '')
    const [row] = await codeRows(harnessed)
    if (row === undefined) throw new Error('发码没有落库')
    return row.code
  }

  test('成功：返回与口令登录同形的令牌对，且核销写 used / used_ip', async () => {
    const harnessed = h()
    await seedUser(harnessed, { id: 7, mobile: '13900000001' })
    const code = await issuedCode(harnessed, '13900000001', 21)

    const result = await harnessed.sms.login('13900000001', code, '172.16.1.9')
    expect(result.userId).toBe(7)
    // 令牌是 JWT（`issueFor()` 复用口令登录的签发路径），三段式。
    expect(result.accessToken.split('.')).toHaveLength(3)
    expect(result.refreshToken.split('.')).toHaveLength(3)
    expect(result.expiresTime).toBeGreaterThan(Date.now())

    const [row] = await codeRows(harnessed)
    expect({ used: row?.used, usedIp: row?.usedIp }).toEqual({ used: 1, usedIp: '172.16.1.9' })
  })

  test('手机号未注册 → 1002003010，且**核销被回滚**（码还能再用）', async () => {
    const harnessed = h()
    // `p6.py` 的第一支：一个**有效**的登录场景码 + 库里没有这个手机号。
    // 码直接造（不调 `sendCode`）：21 场景的发码本身会先撞「手机号不存在」，
    // 造不出「码有效但用户不存在」这个现场。
    await query(
      harnessed.database.db,
      `INSERT INTO system_sms_code
         (id, create_time, mobile, code, create_ip, scene, today_index, used)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [1, stampBefore(10), '13900000002', '246810', '', 21, 1, 0],
    )
    const code = '246810'

    const error = await harnessed.sms.login('13900000002', code, '172.16.1.9').catch((e: unknown) => e)
    expect(businessCodeOf(error)).toBe(1_002_003_010)
    expect((error as Error).message).toBe('该手机号尚未注册')
    // **本条就是事务边界的证据**：`consume()` 先写了 `used = true`，
    // 之后「查不到用户」抛出，整个事务回滚 —— 用户还能拿同一个码重试。
    expect((await codeRows(harnessed))[0]?.used).toBe(0)
  })

  test('账号被禁用 → 1002000001，且核销同样被回滚', async () => {
    const harnessed = h()
    await seedUser(harnessed, { id: 8, mobile: '13900000003', status: 0 })
    const code = await issuedCode(harnessed, '13900000003', 21)

    const error = await harnessed.sms.login('13900000003', code, '').catch((e: unknown) => e)
    expect(businessCodeOf(error)).toBe(1_002_000_001)
    expect((error as Error).message).toBe('登录失败，账号被禁用')
    expect((await codeRows(harnessed))[0]?.used).toBe(0)
  })

  test('验证码不存在 / 已过期 / 已使用 报三种码，且「过期」判在「已用」之前', async () => {
    const harnessed = h()
    await seedUser(harnessed, { id: 9, mobile: '13900000004' })

    // 1) 不存在：一行都没有。
    const missing = await harnessed.sms.login('13900000004', '000000', '').catch((e: unknown) => e)
    expect(businessCodeOf(missing)).toBe(1_002_014_000)
    expect((missing as Error).message).toBe('验证码不存在')

    // 2) 已用：`used = 1`。
    await query(
      harnessed.database.db,
      `INSERT INTO system_sms_code
         (id, create_time, mobile, code, create_ip, scene, today_index, used)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [11, stampBefore(10), '13900000004', '123456', '', 21, 1, 1],
    )
    const used = await harnessed.sms.login('13900000004', '123456', '').catch((e: unknown) => e)
    expect(businessCodeOf(used)).toBe(1_002_014_002)
    expect((used as Error).message).toBe('验证码已使用')

    // 3) 已过期：`create_time + 5min` 早于现在。**同一条既过期又已用**时
    //    JVM 回「已过期」—— 过期判在已用之前，这里用 `used = 1` 的旧码钉住次序。
    await query(
      harnessed.database.db,
      `INSERT INTO system_sms_code
         (id, create_time, mobile, code, create_ip, scene, today_index, used)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [12, stampBefore(6 * 60), '13900000004', '654321', '', 21, 1, 1],
    )
    const expired = await harnessed.sms.login('13900000004', '654321', '').catch((e: unknown) => e)
    expect(businessCodeOf(expired)).toBe(1_002_014_001)
    expect((expired as Error).message).toBe('验证码已过期')
  })

  test('同一个码在另一个场景下不算命中（scene 进了 WHERE）', async () => {
    const harnessed = h()
    await seedUser(harnessed, { id: 10, mobile: '13900000005' })
    const code = await issuedCode(harnessed, '13900000005', 22)

    // 注册场景（22）发的码拿去登录（21）：`SmsCodeStoreImpl.findLast()` 的
    // WHERE 是 `mobile + code + scene` 三者同时命中，少了 scene 的症状是
    // 「会员侧的码能用于管理端登录」。
    const error = await harnessed.sms.login('13900000005', code, '').catch((e: unknown) => e)
    expect(businessCodeOf(error)).toBe(1_002_014_000)
    expect((await codeRows(harnessed))[0]?.used).toBe(0)
  })

  test('同号两行用户时取**先插入**的那一行（没有 ORDER BY）', async () => {
    const harnessed = h()
    // `p7.py`：库里同号两行（一条 status=1、一条 status=0），JVM 回的是先插入那条的
    // `userId`。这正是「不加 ORDER BY」被当成契约的原因 —— 补一个 `order by id`
    // 会让这里变成 11（后插入那条），而 JVM 上是 10。
    await seedUser(harnessed, { id: 10, mobile: '13900000006', status: 1 })
    await seedUser(harnessed, { id: 11, mobile: '13900000006', status: 0 })
    const code = await issuedCode(harnessed, '13900000006', 21)

    const result = await harnessed.sms.login('13900000006', code, '')
    expect(result.userId).toBe(10)
  })
})

describe('短信认证：验证码重置口令（p7 / p8 实测）', () => {
  test('手机号未注册时**先**报 1002003010（在 code / password 校验之前）', async () => {
    const harnessed = h()
    // `p7.py`：未注册手机号 + 缺 code 回的是「该手机号尚未注册」。把 code 提前，
    // 用户就会因为「code 没填」而看不出「这个号没注册」。
    const error = await harnessed.sms
      .resetPassword('13900000007', undefined, undefined, '')
      .catch((e: unknown) => e)
    expect(businessCodeOf(error)).toBe(1_002_003_010)
    expect((error as Error).message).toBe('该手机号尚未注册')
  })

  test('code 空 → 验证码不能为空；password 空 → 密码不能为空', async () => {
    const harnessed = h()
    await seedUser(harnessed, { id: 12, mobile: '13900000008' })

    const noCode = await harnessed.sms.resetPassword('13900000008', '', 'newpass', '').catch((e: unknown) => e)
    expect((noCode as Error).message).toBe('验证码不能为空')

    const noPassword = await harnessed.sms.resetPassword('13900000008', '123456', '   ', '').catch((e: unknown) => e)
    expect((noPassword as Error).message).toBe('密码不能为空')
  })

  test('密码长度不在 4–16 → 400 密码长度为 4-16 位，且**不烧验证码**', async () => {
    const harnessed = h()
    await seedUser(harnessed, { id: 13, mobile: '13900000009' })
    await harnessed.sms.sendCode('13900000009', 23, '')
    const code = (await codeRows(harnessed))[0]?.code ?? ''

    for (const bad of ['abc', 'abcdefghijklmnopq']) {
      const error = await harnessed.sms
        .resetPassword('13900000009', code, bad, '')
        .catch((e: unknown) => e)
      expect(isPlatformError(error)).toBe(true)
      expect({ bad, message: (error as Error).message }).toEqual({
        bad,
        message: '密码长度为 4-16 位',
      })
    }
    // 长度判在核销**之前**（`p7.py`：短 code + 短密码回的是密码长度那条）。
    // 若先核销，用户会因为「密码填短了」白烧一个验证码。
    expect((await codeRows(harnessed))[0]?.used).toBe(0)
  })

  test('成功：写新摘要、核销写 used / used_ip，并把 update_time bump 掉', async () => {
    const harnessed = h()
    await seedUser(harnessed, { id: 14, mobile: '13900000010' })
    await harnessed.sms.sendCode('13900000010', 23, '')
    const code = (await codeRows(harnessed))[0]?.code ?? ''

    await expect(
      harnessed.sms.resetPassword('13900000010', code, 'newpass', '172.16.1.20'),
    ).resolves.toBe(true)

    const [user] = await rows<{ password: string; updateTime: string | null }>(
      harnessed.database.db,
      'SELECT password, update_time AS updateTime FROM system_users WHERE id = ?',
      [14],
    )
    // 新摘要走的是注入的端口（真宿主里是 BCrypt cost 12，`p8.py` 实测落库 `$2a$12$…`）。
    expect(user?.password).toBe('encoded:newpass')
    // `update_time` 与口令在同一条 UPDATE 里被 bump（`p8.py` 实测）。
    expect(user?.updateTime).not.toBeNull()

    const [row] = await codeRows(harnessed)
    expect({ used: row?.used, usedIp: row?.usedIp }).toEqual({ used: 1, usedIp: '172.16.1.20' })
  })

  test('重置密码用的是 23 场景的码：21 场景的码不算命中', async () => {
    const harnessed = h()
    await seedUser(harnessed, { id: 15, mobile: '13900000011' })
    await harnessed.sms.sendCode('13900000011', 21, '')
    const code = (await codeRows(harnessed))[0]?.code ?? ''

    const error = await harnessed.sms
      .resetPassword('13900000011', code, 'newpass', '')
      .catch((e: unknown) => e)
    expect(businessCodeOf(error)).toBe(1_002_014_000)
  })
})

describe('短信认证：DI 接线', () => {
  test('AuthSmsService 就是 backend/index.ts 导出的那个类（同一个构造器）', () => {
    // 出包的是类本身，不是一份适配器：`@inject(AuthSmsService)` 在
    // `controller/auth-controllers.ts` 里点的名必须是**同一个**值，
    // 否则 Cordis 会按两个不同的 token 找 provider（症状是构造期抛「找不到」）。
    expect(AuthSmsService).toBe(AuthSmsServiceFromService)
  })
})
