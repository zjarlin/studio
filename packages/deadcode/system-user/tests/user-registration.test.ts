import { afterEach, describe, expect, test } from 'bun:test'
import type { Db } from '@zjarlin/tgm-ext/backend'
import { isBusinessError } from '@zjarlin/system-api/backend'
import { isPlatformError } from '@zjarlin/platform-http-contract/shared'
import type { RegistrationCommand } from '@zjarlin/system-auth/backend'
import {
  REGISTER_ENABLED_CONFIG_KEY,
  USER_BUSINESS_CODE,
} from '../backend/model/user-model.ts'
import {
  UserRegistrationService,
  normalizeRegistration,
} from '../backend/service/user-registration.ts'
import { query } from './support/grm.ts'
import {
  insertConfig,
  openUserSqlite,
  seedUserDatabase,
  type UserDatabase,
} from './support/user.ts'

/**
 * 用户注册（`POST /system/auth/register` 的业务半边）真 sql.js 用例。
 *
 * ## 每一格对应的 Kotlin 判据
 *
 * | 用例组 | Kotlin 来源 |
 * | --- | --- |
 * | 开关键与严格 `"true"` | `UserRegistrationServiceImpl.requireRegistrationEnabled()` |
 * | 七步规范化与文案 | `UserRegistration.normalized()` |
 * | 用户名 / 手机号全局唯一 | `requireUsernameAvailable` / `requireMobileAvailable` |
 * | 落库列（status / userType / tenant_id / mobile 空） | `SystemUser { … }` 草稿 |
 * | 失败不留行 | `transaction { … }` 的回滚语义 |
 *
 * 唯一性是**不带租户**的：夹具里 `othertenant`（`tenant_id = 2001`）就是用来
 * 证明「跨租户同名仍然冲突」的那一行。
 */

/** 假摘要端口：只验调用与落值，不跑 bcrypt。 */
const HASHER = {
  async hash(plain: string): Promise<string> {
    return `sha:${plain}`
  },
}

const opened: UserDatabase[] = []

afterEach(async () => {
  while (opened.length > 0) {
    await opened.pop()?.dispose()
  }
})

/** 打开一个灌好种子、并**默认开启注册**的库。 */
async function openDatabase(
  options: { readonly registerEnabled?: string | null } = {},
): Promise<Db> {
  const handle = await openUserSqlite()
  opened.push(handle)
  await seedUserDatabase(handle.db)
  const enabled = options.registerEnabled === undefined ? 'true' : options.registerEnabled
  if (enabled !== null) {
    await insertConfig(handle.db, {
      // 与种子里那条 `init-password` 不撞号。
      id: 9000000000002,
      key: REGISTER_ENABLED_CONFIG_KEY,
      value: enabled,
    })
  }
  return handle.db
}

function service(db: Db): UserRegistrationService {
  return new UserRegistrationService(db, HASHER)
}

function command(overrides: Partial<Record<keyof RegistrationCommand, unknown>> = {}): RegistrationCommand {
  return {
    username: 'user2026',
    nickname: '新用户',
    password: 'secret',
    mobile: '',
    ...overrides,
  }
}

/** 断言抛的是业务码错误（`1002003xxx`），返回它供后续比对。 */
async function businessErrorOf(promise: Promise<unknown>): Promise<{ code: number; message: string }> {
  try {
    await promise
  } catch (error) {
    if (isBusinessError(error)) return error
    throw error
  }
  throw new Error('期望业务码错误，但调用成功返回了')
}

/** 断言抛的是平台 400，返回文案。 */
async function validationMessageOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise
  } catch (error) {
    if (isPlatformError(error) && error.kind === 'validation') return error.message
    throw error
  }
  throw new Error('期望平台校验错误，但调用成功返回了')
}

async function userCount(db: Db): Promise<number> {
  const { rows } = await query<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM system_users')
  return rows[0]?.n ?? -1
}

interface StoredUser {
  readonly id: string
  readonly username: string
  readonly nickname: string | null
  readonly password: string | null
  readonly mobile: string | null
  readonly status: number
  readonly user_type: number
  readonly tenant_id: number | null
}

async function storedUser(db: Db, id: string): Promise<StoredUser | null> {
  const { rows } = await query<StoredUser>(
    db,
    `SELECT CAST(id AS TEXT) AS id, username, nickname, password, mobile, status, user_type, tenant_id
       FROM system_users WHERE id = ?`,
    [id],
  )
  return rows[0] ?? null
}

describe('用户注册：规范化判据与文案（不碰库）', () => {
  test('合法输入被 trim，空白手机号落成 null', () => {
    expect(normalizeRegistration(command({
      username: ' user2026 ',
      nickname: ' 新用户 ',
      password: ' secret ',
      mobile: ' ',
    }))).toEqual({
      username: 'user2026',
      nickname: '新用户',
      password: 'secret',
      mobile: null,
    })
  })

  test('手机号前后空白被 trim，非空值原样保留', () => {
    expect(normalizeRegistration(command({ mobile: ' 13800138000 ' })).mobile)
      .toBe('13800138000')
  })

  test('七步次序：账号为空先于格式、昵称为空先于长度、密码为空先于长度', async () => {
    // 空账号 + 非法昵称 + 短密码：报第一条。
    expect(await validationMessageOf(Promise.resolve().then(() =>
      normalizeRegistration(command({ username: '  ', nickname: '', password: '1' })),
    ))).toBe('用户账号不能为空')
    // 账号格式先于昵称。
    expect(await validationMessageOf(Promise.resolve().then(() =>
      normalizeRegistration(command({ username: 'abc', nickname: '' })),
    ))).toBe('用户账号由 4-30 位数字、字母组成')
    // 昵称为空先于密码。
    expect(await validationMessageOf(Promise.resolve().then(() =>
      normalizeRegistration(command({ nickname: ' ', password: '1' })),
    ))).toBe('用户昵称不能为空')
    // 昵称超长先于密码。
    expect(await validationMessageOf(Promise.resolve().then(() =>
      normalizeRegistration(command({ nickname: 'n'.repeat(31), password: '1' })),
    ))).toBe('用户昵称长度不能超过 30 个字符')
    // 密码为空先于手机号格式。
    expect(await validationMessageOf(Promise.resolve().then(() =>
      normalizeRegistration(command({ password: '  ', mobile: 'nope' })),
    ))).toBe('密码不能为空')
  })

  test('账号正则、密码长度、手机号正则三处的边界', async () => {
    for (const username of ['abc', 'a'.repeat(31), 'abc_1', '用户2026']) {
      expect(await validationMessageOf(Promise.resolve().then(() =>
        normalizeRegistration(command({ username })),
      ))).toBe('用户账号由 4-30 位数字、字母组成')
    }
    // 3 位与 31 位都拒，4 位与 30 位都收。
    expect(normalizeRegistration(command({ username: 'a'.repeat(4) })).username).toHaveLength(4)
    expect(normalizeRegistration(command({ username: 'a'.repeat(30) })).username).toHaveLength(30)

    expect(await validationMessageOf(Promise.resolve().then(() =>
      normalizeRegistration(command({ password: 'p'.repeat(17) })),
    ))).toBe('密码长度为 4-16 位')
    expect(await validationMessageOf(Promise.resolve().then(() =>
      normalizeRegistration(command({ password: 'p'.repeat(3) })),
    ))).toBe('密码长度为 4-16 位')
    expect(normalizeRegistration(command({ password: 'p'.repeat(16) })).password).toHaveLength(16)

    for (const mobile of ['1380013800a', '12345678901', '23800138000']) {
      expect(await validationMessageOf(Promise.resolve().then(() =>
        normalizeRegistration(command({ mobile })),
      ))).toBe('手机号格式不正确')
    }
    // `+86` / `0086` 前缀与几个合法号段。
    for (const mobile of [
      '13800138000',
      '+8613800138000',
      '008613800138000',
      '14700138000',
      '15000138000',
      '16600138000',
      '17700138000',
      '19900138000',
    ]) {
      expect(normalizeRegistration(command({ mobile })).mobile).toBe(mobile)
    }
  })

  test('数字与布尔按 Jackson 文本转换；容器报固定的请求体文案', async () => {
    expect(normalizeRegistration(command({ username: 12345 })).username).toBe('12345')
    expect(await validationMessageOf(Promise.resolve().then(() =>
      normalizeRegistration(command({ username: [] })),
    ))).toBe('请求体缺失、格式错误或 Content-Type 不受支持')
    expect(await validationMessageOf(Promise.resolve().then(() =>
      normalizeRegistration(command({ nickname: {} })),
    ))).toBe('请求体缺失、格式错误或 Content-Type 不受支持')
    expect(await validationMessageOf(Promise.resolve().then(() =>
      normalizeRegistration(command({ mobile: [] })),
    ))).toBe('请求体缺失、格式错误或 Content-Type 不受支持')
  })
})

describe('用户注册：开关', () => {
  test('配置行缺失视为关闭：1002003011 注册功能已关闭', async () => {
    const db = await openDatabase({ registerEnabled: null })
    const error = await businessErrorOf(service(db).register(command()))
    expect(error.code).toBe(USER_BUSINESS_CODE.USER_REGISTER_DISABLED)
    expect(error.message).toBe('注册功能已关闭')
    // 关闭时连行都不该插。
    expect((await storedUser(db, '1'))?.username).toBe('admin')
  })

  test('严格等于 "true" 才放行：FALSE / TRUE / 1 / 空白都拒绝', async () => {
    for (const value of ['false', 'TRUE', 'True', '1', ' true ', '']) {
      const db = await openDatabase({ registerEnabled: value })
      const error = await businessErrorOf(service(db).register(command()))
      expect({ value, code: error.code }).toEqual({
        value,
        code: USER_BUSINESS_CODE.USER_REGISTER_DISABLED,
      })
    }
  })

  test('关闭状态的优先级高于字段校验', async () => {
    const db = await openDatabase({ registerEnabled: 'false' })
    const error = await businessErrorOf(service(db).register(command({ username: '', password: '' })))
    expect(error.code).toBe(USER_BUSINESS_CODE.USER_REGISTER_DISABLED)
  })
})

describe('用户注册：成功落库', () => {
  test('插入完整行：status=1、user_type=2、tenant_id=NULL、密码是摘要、手机号落 NULL', async () => {
    const db = await openDatabase()
    const before = await userCount(db)
    const identity = await service(db).register(command({
      username: ' user2026 ',
      nickname: ' 新用户 ',
      password: ' secret ',
      mobile: ' ',
    }))

    expect(identity).toEqual({
      userId: expect.any(String),
      userType: 2,
      tenantId: null,
    })
    // 十进制字符串口径：不经过 Number。
    expect(identity.userId).toMatch(/^\d+$/)
    expect(Number.isSafeInteger(Number(identity.userId))).toBe(true)

    const stored = await storedUser(db, identity.userId)
    expect(stored).toEqual({
      id: identity.userId,
      username: 'user2026',
      nickname: '新用户',
      password: 'sha:secret',
      mobile: null,
      status: 1,
      user_type: 2,
      tenant_id: null,
    })
    expect(await userCount(db)).toBe(before + 1)
  })

  test('手机号与昵称按 trim 后的值落库', async () => {
    const db = await openDatabase()
    const identity = await service(db).register(command({
      nickname: '  程序员  ',
      mobile: ' 13800138000 ',
    }))
    const stored = await storedUser(db, identity.userId)
    expect(stored?.nickname).toBe('程序员')
    expect(stored?.mobile).toBe('13800138000')
  })

  test('生成的编号是十进制字符串且不重复', async () => {
    const db = await openDatabase()
    const first = await service(db).register(command({ username: 'user2026' }))
    const second = await service(db).register(command({ username: 'user2027', mobile: '' }))
    expect(first.userId).not.toBe(second.userId)
    expect(BigInt(first.userId) < BigInt(second.userId)).toBe(true)
  })
})

describe('用户注册：唯一性（全局，不带租户）', () => {
  test('用户名已存在：1002003000', async () => {
    const db = await openDatabase()
    const error = await businessErrorOf(service(db).register(command({ username: 'admin' })))
    expect(error.code).toBe(USER_BUSINESS_CODE.USERNAME_EXISTS)
    expect(error.message).toBe('用户账号已经存在')
  })

  test('跨租户同名仍然冲突：othertenant 的 tenant_id 是 2001', async () => {
    const db = await openDatabase()
    const error = await businessErrorOf(
      service(db).register(command({ username: 'othertenant' })),
    )
    expect(error.code).toBe(USER_BUSINESS_CODE.USERNAME_EXISTS)
  })

  test('手机号已存在：1002003001（flat02 的 13900002222）', async () => {
    const db = await openDatabase()
    const error = await businessErrorOf(
      service(db).register(command({ username: 'user2026', mobile: '13900002222' })),
    )
    expect(error.code).toBe(USER_BUSINESS_CODE.MOBILE_EXISTS)
    expect(error.message).toBe('手机号已经存在')
  })

  test('用户名冲突先于手机号冲突', async () => {
    const db = await openDatabase()
    const error = await businessErrorOf(
      service(db).register(command({ username: 'admin', mobile: '13900002222' })),
    )
    expect(error.code).toBe(USER_BUSINESS_CODE.USERNAME_EXISTS)
  })

  test('手机号为空时跳过唯一性检查（可以连注册两个）', async () => {
    const db = await openDatabase()
    await service(db).register(command({ username: 'user2026', mobile: '' }))
    const second = await service(db).register(command({ username: 'user2027', mobile: ' ' }))
    expect(second.tenantId).toBeNull()
  })
})

describe('用户注册：失败不留行', () => {
  test('规范化失败（400）不插入任何行', async () => {
    const db = await openDatabase()
    const before = await userCount(db)
    await validationMessageOf(service(db).register(command({ password: '123' })))
    expect(await userCount(db)).toBe(before)
  })

  test('唯一性失败后不留下半行', async () => {
    const db = await openDatabase()
    const before = await userCount(db)
    await businessErrorOf(service(db).register(command({ username: 'admin' })))
    await businessErrorOf(service(db).register(command({ mobile: '13900002222' })))
    expect(await userCount(db)).toBe(before)
  })

  test('摘要函数抛错时整个事务回滚', async () => {
    const db = await openDatabase()
    const before = await userCount(db)
    const failing = new UserRegistrationService(db, {
      async hash(): Promise<string> {
        throw new Error('摘要不可用')
      },
    })
    let caught: unknown
    try {
      await failing.register(command({ username: 'user2026' }))
    } catch (error) {
      caught = error
    }
    expect((caught as Error | undefined)?.message).toBe('摘要不可用')
    expect(await userCount(db)).toBe(before)
  })
})
