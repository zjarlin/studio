import { describe, expect, test } from 'bun:test'
import { AuthenticationServiceImpl } from '../backend/service.ts'
import type {
  AuthConfig,
  AuthProfileUpdate,
  AuthRepository,
  AuthUser,
  PasswordHasher,
  PasswordVerifier,
  ProfileDuplicates,
  ProfileScope,
} from '../backend/types.ts'

/**
 * 个人资料写回（`PUT /system/user/profile/update`）的判据。
 *
 * ## 为什么这一组值得单开一个文件
 *
 * 这条端点有**四条与直觉相反**的行为，全部在 `:48099` 上逐条改库实测过：
 *
 * 1. `nickname` **不是**必填 —— `{}` 是 200，五列全写 NULL；
 * 2. `sex` **不做取值校验** —— 库里它是 `text`，`'abc'` / `'2.5'` / `'true'` 原样进库；
 * 3. `mobile` **只判长度 11**，不判是不是数字（`'abcdefghijk'` 是 200）；
 * 4. 唯一性**带租户**，且 `email` 先于 `mobile`。
 *
 * 四条都属于「照直觉写就会错，且错了之后没有任何报错」的那一类：前三条会让
 * 页面把正常提交判成 400，第四条会让两个租户里相同的手机号互斥。
 *
 * 判据实现是 `service.ts` 的 `profileChangesOf()`（前五步，纯函数）与
 * `AuthenticationServiceImpl.updateProfile()`（第六步，要查库）。这里用**记录实现**
 * 打桩仓储，因为要证明的正是「哪一步先说、说了什么」，而不是 SQL 长什么样 ——
 * 后者在 `tests/database-repository.test.ts` 的真库上。
 */

const CONFIG: AuthConfig = {
  JWT_SECRET: 'test-secret-key-for-profile-tests',
  JWT_ISSUER: 'zjarlin-test',
  JWT_AUDIENCE: 'zjarlin-test-audience',
  JWT_ACCESS_TOKEN_SECONDS: 600,
  JWT_REFRESH_TOKEN_SECONDS: 1200,
  DEFAULT_TENANT_ID: '2002',
}

const PASSWORDS: PasswordVerifier & PasswordHasher = {
  async verify(plain: string, encoded: string): Promise<boolean> {
    return encoded === `encoded:${plain}`
  },
  async hash(plain: string): Promise<string> {
    return `encoded:${plain}`
  },
}

const USER: AuthUser = {
  userId: 7,
  username: 'operator',
  password: 'encoded:secret',
  nickname: '操作员',
  tenantId: '2002',
  userType: 1,
  status: 1,
  roles: ['operator'],
  permissions: [],
}

/**
 * 记录实现：**默认不冲突**、写回总是命中一行。
 *
 * 不直接用 `FixtureAuthRepository`：那条实现恒回「没有冲突」（夹具只有一行用户，
 * 那是对的），于是**唯一性这整条分支在这里就是死代码** —— 而它恰恰是本轮补的。
 */
function repository(
  options: {
    exists?: boolean
    tenantId?: string | null
    duplicates?: ProfileDuplicates
  } = {},
): AuthRepository & { writes: AuthProfileUpdate[]; probes: { tenantId: string | null; email: string | null; mobile: string | null }[] } {
  const writes: AuthProfileUpdate[] = []
  const probes: { tenantId: string | null; email: string | null; mobile: string | null }[] = []
  const tenantId = options.tenantId === undefined ? '2002' : options.tenantId
  return {
    writes,
    probes,
    async findByUsername(username: string) {
      return username === USER.username ? USER : null
    },
    async findByMobile(mobile: string) {
      return mobile === USER.mobile ? USER : null
    },
    async findById(userId: number) {
      return options.exists === false || userId !== USER.userId ? null : USER
    },
    async profileScopeOf(userId: number): Promise<ProfileScope | null> {
      return options.exists === false || userId !== USER.userId ? null : { tenantId }
    },
    async findProfileDuplicates(
      _userId: number,
      tenant: string | null,
      email: string | null,
      mobile: string | null,
    ): Promise<ProfileDuplicates> {
      probes.push({ tenantId: tenant, email, mobile })
      return options.duplicates ?? { email: false, mobile: false }
    },
    async updateProfile(_userId: number, input: AuthProfileUpdate) {
      writes.push(input)
      return options.exists !== false
    },
    async updatePassword() {
      return true
    },
  }
}

function service(repo: AuthRepository = repository()): AuthenticationServiceImpl {
  return new AuthenticationServiceImpl(repo, CONFIG, PASSWORDS)
}

/** 一次调用的结果：抛出的平台错误原文，或「写回了什么」。 */
async function outcomeOf(
  input: unknown,
  repo: AuthRepository = repository(),
): Promise<{ message: string } | { written: AuthProfileUpdate }> {
  try {
    await service(repo).updateProfile(USER.userId, input)
  } catch (error) {
    return { message: (error as Error).message }
  }
  const written = (repo as unknown as { writes: AuthProfileUpdate[] }).writes[0]
  if (written === undefined) throw new Error('没有写回任何东西')
  return { written }
}

describe('个人资料写回：nickname 不是必填（整行覆盖）', () => {
  test('{} 是 200，五列全部写 null', async () => {
    expect(await outcomeOf({})).toEqual({
      written: { nickname: null, email: null, mobile: null, sex: null, avatar: null },
    })
  })

  test('只给 email：nickname 仍然写 null，不是保留旧值', async () => {
    expect(await outcomeOf({ email: 'a@b.c' })).toEqual({
      written: { nickname: null, email: 'a@b.c', mobile: null, sex: null, avatar: null },
    })
  })

  test('空串 / 全空白 / null 都归到「清空」，不是「不写」', async () => {
    for (const value of ['', '   ', null]) {
      expect({ value, ...(await outcomeOf({ nickname: value })) }).toEqual({
        value,
        written: { nickname: null, email: null, mobile: null, sex: null, avatar: null },
      })
    }
  })
})

describe('个人资料写回：sex 不做取值校验（库里是 TEXT）', () => {
  test('任意非空白文本原样写回：abc / 2.5 / true / 9 / 00', async () => {
    for (const value of ['abc', '2.5', 'true', '9', '00']) {
      expect({ value, ...(await outcomeOf({ sex: value })) }).toEqual({
        value,
        written: { nickname: null, email: null, mobile: null, sex: value, avatar: null },
      })
    }
  })

  test('数字与布尔也照写（Jackson 转成文本）：1 / 1.5 / true', async () => {
    // 实测 `sex: 1` 落 `1`、`sex: 1.5` 落 `1.5`、`sex: true` 落 `true`。
    expect(await outcomeOf({ sex: 1 })).toEqual({
      written: { nickname: null, email: null, mobile: null, sex: '1', avatar: null },
    })
    expect(await outcomeOf({ sex: 1.5 })).toEqual({
      written: { nickname: null, email: null, mobile: null, sex: '1.5', avatar: null },
    })
    expect(await outcomeOf({ sex: true })).toEqual({
      written: { nickname: null, email: null, mobile: null, sex: 'true', avatar: null },
    })
  })
})

describe('个人资料写回：mobile 只判长度 11，不判数字形态', () => {
  test('数字之外的东西也放行：1380000000a / abcdefghijk / １３９…（全角）', async () => {
    for (const value of ['1380000000a', 'abcdefghijk', '１３９１１１１３３３３']) {
      expect({ value, ...(await outcomeOf({ mobile: value })) }).toEqual({
        value,
        written: { nickname: null, email: null, mobile: value, sex: null, avatar: null },
      })
    }
  })

  test('长度不等于 11 才拒，文案逐字', async () => {
    for (const value of ['1380000000', '138000000000', ' abcdefghijkl ']) {
      expect({ value, ...(await outcomeOf({ mobile: value })) }).toEqual({
        value,
        message: '手机号长度必须 11 位',
      })
    }
  })

  test('长度按 trim 后算：两侧带空格的 11 位通过', async () => {
    expect(await outcomeOf({ mobile: ' 13800000000 ' })).toEqual({
      written: { nickname: null, email: null, mobile: '13800000000', sex: null, avatar: null },
    })
  })
})

describe('个人资料写回：判据次序（实测两两组合，与键序无关）', () => {
  /**
   * 六步的次序是**可见行为**：两个字段同时不合法时报的是靠前那一步。
   * 下面每一条都同时提交两个坏字段，断言先说话的是哪一个。
   */
  const before = async (body: Record<string, unknown>): Promise<string> => {
    const result = await outcomeOf(body)
    if (!('message' in result)) throw new Error(`期望报错，实际写回 ${JSON.stringify(result)}`)
    return result.message
  }

  test('nickname 长度 先于 其它一切', async () => {
    expect(await before({ nickname: 'x'.repeat(31), email: 'bad', mobile: '1', avatar: 'x' }))
      .toBe('用户昵称长度不能超过 30 个字符')
  })

  test('email 长度 先于 email 格式', async () => {
    // 52 字符且**没有点**：两处都坏。实测 JVM 报长度，所以长度在前。
    // 反过来 `'x'*45 + '@bad'`（49 字符、无点）只坏格式 —— 长度是 49，本来就合法。
    expect(await before({ email: `${'x'.repeat(50)}@b` })).toBe('邮箱长度不能超过 50 个字符')
    expect(await before({ email: `${'x'.repeat(45)}@bad` })).toBe('邮箱格式不正确')
  })

  test('email 格式 先于 mobile 长度', async () => {
    expect(await before({ email: 'bad', mobile: '1' })).toBe('邮箱格式不正确')
  })

  test('mobile 长度 先于 avatar 格式', async () => {
    expect(await before({ mobile: '1', avatar: 'x' })).toBe('手机号长度必须 11 位')
  })

  test('avatar 格式 先于唯一性（实测：撞号 + 头像非法时报头像）', async () => {
    const repo = repository({ duplicates: { email: false, mobile: true } })
    const result = await outcomeOf({ mobile: '13800000000', avatar: 'x' }, repo)
    expect(result).toEqual({ message: '头像地址格式不正确' })
    // 判据在唯一性之前，所以**一次库探测都不该发生**。
    expect((repo as unknown as { probes: unknown[] }).probes).toHaveLength(0)
  })

  test('唯一性在最后：两个唯一性同时撞，email 先说话', async () => {
    const repo = repository({ duplicates: { email: true, mobile: true } })
    expect(await outcomeOf({ email: 'a@b.c', mobile: '13800000000' }, repo))
      .toEqual({ message: '邮箱已经存在' })
  })

  test('键序不影响次序：先 mobile 后 email 也是邮箱先说话', async () => {
    const repo = repository({ duplicates: { email: true, mobile: true } })
    const body = JSON.parse('{"mobile":"13800000000","email":"a@b.c"}') as Record<string, unknown>
    expect(await outcomeOf(body, repo)).toEqual({ message: '邮箱已经存在' })
  })
})

describe('个人资料写回：唯一性（业务码，HTTP 200）', () => {
  /**
   * 这两条是**业务码**错误（`LegacyBusinessError`），不是 `platformError`：
   * 前端按 `code` 分支给不同 toast。所以判据不是「文案对不对」，而是
   * 「抛的是哪一类」—— 用 `kind` 区分不了，得看有没有 `code` 字段。
   */
  test('邮箱撞别人：1002003002', async () => {
    const repo = repository({ duplicates: { email: true, mobile: false } })
    try {
      await service(repo).updateProfile(USER.userId, { email: 'a@b.c' })
      throw new Error('期望抛错')
    } catch (error) {
      expect((error as { code?: number; message: string }).code).toBe(1002003002)
      expect((error as Error).message).toBe('邮箱已经存在')
    }
  })

  test('手机号撞别人：1002003001', async () => {
    const repo = repository({ duplicates: { email: false, mobile: true } })
    try {
      await service(repo).updateProfile(USER.userId, { mobile: '13800000000' })
      throw new Error('期望抛错')
    } catch (error) {
      expect((error as { code?: number; message: string }).code).toBe(1002003001)
      expect((error as Error).message).toBe('手机号已经存在')
    }
  })

  test('唯一性按**这一行**的 tenant_id 查，不是请求头', async () => {
    const repo = repository({ tenantId: '2001' })
    await service(repo).updateProfile(USER.userId, { mobile: '13800000000', email: 'a@b.c' })
    expect((repo as unknown as { probes: unknown[] }).probes).toEqual([
      { tenantId: '2001', email: 'a@b.c', mobile: '13800000000' },
    ])
  })

  test('tenant_id 为 NULL 时把 null 传下去（= 不加租户条件，查全表）', async () => {
    const repo = repository({ tenantId: null })
    await service(repo).updateProfile(USER.userId, { mobile: '13800000000' })
    expect((repo as unknown as { probes: unknown[] }).probes[0]).toMatchObject({ tenantId: null })
  })

  test('两列都没提交时也探测一次（值都是 null，仓储两次都不查库）', async () => {
    const repo = repository()
    await service(repo).updateProfile(USER.userId, {})
    expect((repo as unknown as { probes: unknown[] }).probes).toEqual([
      { tenantId: '2002', email: null, mobile: null },
    ])
  })
})

describe('个人资料写回：容器与形状', () => {
  test('容器值（[] / {}）是协议层那句固定文案，不是业务文案', async () => {
    const shape = '请求体缺失、格式错误或 Content-Type 不受支持'
    for (const body of [{ nickname: [] }, { avatar: {} }, { sex: [] }, { email: [] }]) {
      expect({ body, ...(await outcomeOf(body)) }).toEqual({ body, message: shape })
    }
  })

  test('请求体本身不是对象：请求必须是 JSON 对象', async () => {
    for (const body of [[], 1, 'x', true, null]) {
      expect({ body, ...(await outcomeOf(body)) }).toEqual({ body, message: '请求必须是 JSON 对象' })
    }
  })

  test('avatar 的三种合法形状与三种非法形状', async () => {
    // `/` 开头（但不是 `//`）的相对地址、http(s) 绝对地址、协议大小写不敏感。
    for (const value of ['/a.png', 'http://x', 'HTTPS://x.io/a']) {
      expect({ value, ...(await outcomeOf({ avatar: value })) }).toMatchObject({
        value,
        written: { avatar: value },
      })
    }
    for (const value of ['//x', 'http:/x', 'ftp://x', 'a/']) {
      expect({ value, ...(await outcomeOf({ avatar: value })) }).toEqual({
        value,
        message: '头像地址格式不正确',
      })
    }
  })

  test('email 正则比教科书宽：a@b..c / a@b_c.d / a@b.c! 都放行', async () => {
    for (const value of ['a@b..c', 'a@b_c.d', 'a@b-c.d', 'a@b.c!', 'é@b.c']) {
      expect({ value, ...(await outcomeOf({ email: value })) }).toMatchObject({
        value,
        written: { email: value },
      })
    }
    for (const value of ['a@@b.c', 'a@.b', '@b.c', 'a@b.', '.@.', 'x y@z.w']) {
      expect({ value, ...(await outcomeOf({ email: value })) }).toEqual({
        value,
        message: '邮箱格式不正确',
      })
    }
  })

  test('昵称长度按 UTF-16 码元：30 个 emoji 就超长', async () => {
    // 30 个「字符」但 60 个码元 —— Kotlin 侧走的是 `String.length`。
    expect(await outcomeOf({ nickname: '😀'.repeat(30) })).toEqual({
      message: '用户昵称长度不能超过 30 个字符',
    })
    expect(await outcomeOf({ nickname: '😀'.repeat(15) })).toMatchObject({
      written: { nickname: '😀'.repeat(15) },
    })
  })
})

describe('个人资料写回：用户不存在', () => {
  test('找不到那一行是 notFound，不是 400', async () => {
    try {
      await service(repository({ exists: false })).updateProfile(USER.userId, {})
      throw new Error('期望抛错')
    } catch (error) {
      expect(error).toMatchObject({ kind: 'notFound', message: '用户不存在' })
    }
  })
})
