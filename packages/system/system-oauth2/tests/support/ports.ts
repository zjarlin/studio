/**
 * 协议端点用例的两个**端口桩**：`AuthRepository` 与 `PasswordPort`。
 *
 * ## 为什么用桩而不是把真实现装进来
 *
 * 被测的 `OAuth2ProtocolService` 从这两个端口只取三样东西 ——
 * 「按用户名找用户」「按编号找用户」「校验口令」「写个人资料」。装上真的
 * `AuthenticationServiceImpl` 会连带拉进 JWT 签发、会话撤销表、权限快照，
 * 而那条链上每一步都需要另外五份夹具。桩把「本包要验的东西」与「别的包的
 * 正确性」切开 —— 后者由 `system-auth` 自己的用例守。
 *
 * ## 桩**记录**调用，而不是只回值
 *
 * `updateUser()` 的关键判据是「校验失败时**一行都没改**」（实测：`email` 格式错
 * 回 400，且 `nickname` 也保持原值）。只回值的桩验不出这件事 —— 它会静默吞掉
 * 一次「先写一半再校验」的实现。所以 {@link RepositoryStub.updates} 是断言面。
 *
 * 同理 `findByUsername` 的次数：`/token` 的 `password` grant 在**用户不存在**时
 * 也要跑一次 `verify`（恒定时间，防用户名枚举）。桩记录 `verifications` 让那条
 * 判据有地方落。
 */
import type { AuthProfileUpdate, AuthRepository, AuthUser, PasswordPort } from '@zjarlin/system-auth/backend'

/** 一条夹具用户（只写本包读到的字段，其余给「一条正常用户」的默认）。 */
export interface StubUser {
  readonly userId: number
  readonly username?: string
  readonly password?: string
  readonly nickname?: string
  readonly tenantId?: number
  readonly userType?: number
}

/** 桩的对外面：端口本体 + 断言用的记录。 */
export interface RepositoryStub {
  readonly repository: AuthRepository
  /** `updateProfile` 收到的每一次入参，按调用序。 */
  readonly updates: readonly { readonly userId: number; readonly input: AuthProfileUpdate }[]
  /** `findByUsername` 被查过的用户名（含查不到的），按调用序。 */
  readonly lookups: readonly string[]
}

function authUserOf(user: StubUser): AuthUser {
  return {
    userId: user.userId,
    username: user.username ?? `u${user.userId}`,
    password: user.password ?? '$2b$10$stub',
    nickname: user.nickname ?? `nick${user.userId}`,
    tenantId: user.tenantId ?? 2002,
    userType: user.userType ?? 2,
    status: 1,
    // 认证聚合的其余字段与本包无关（协议端点的响应自己投影，不复用登录快照，
    // 见 `protocol-service.ts` 的 `userInfoOfId()` 注释）。
    roles: [],
    permissions: [],
  }
}

/**
 * 一个有 `users` 这些行的仓储。
 *
 * 六个未用到的成员给**会抛**的实现而不是空值：一旦被测代码开始依赖它们
 * （例如有人把 `userInfoOfId()` 改成走 `findById()`），用例会立刻以
 * 「不该调这个」的形式红，而不是静默拿到一个空结果。
 */
export function repositoryOf(users: readonly StubUser[]): RepositoryStub {
  const table = users.map(authUserOf)
  const updates: { userId: number; input: AuthProfileUpdate }[] = []
  const lookups: string[] = []
  const unused = (name: string) => () => {
    throw new Error(`协议端点不该调 repository.${name}()`)
  }
  const repository: AuthRepository = {
    async findByUsername(username: string): Promise<AuthUser | null> {
      lookups.push(username)
      return table.find((user) => user.username === username) ?? null
    },
    async findById(userId: number): Promise<AuthUser | null> {
      return table.find((user) => user.userId === userId) ?? null
    },
    findByMobile: unused('findByMobile'),
    profileScopeOf: unused('profileScopeOf'),
    findProfileDuplicates: unused('findProfileDuplicates'),
    async updateProfile(userId: number, input: AuthProfileUpdate): Promise<boolean> {
      updates.push({ userId, input })
      return true
    },
    updatePassword: unused('updatePassword'),
  }
  return { repository, updates, lookups }
}

/** 口令桩的对外面：端口本体 + 每次 `verify` 的入参。 */
export interface PasswordStub {
  readonly port: PasswordPort
  /** 每一次 `verify(plain, encoded)`，按调用序 —— 用来验「用户不存在也跑了一次」。 */
  readonly verifications: readonly { readonly plain: string; readonly encoded: string }[]
}

/**
 * 摘要形如 `plain:<明文>` 的桩：`verify` 做**逐字相等**比较。
 *
 * 不引 BCrypt：真摘要的 cost 轮换会让用例慢到不可接受（每次 ~100ms，而
 * 「六种失败输入」这条用例要跑六次），而本包对 `verify` 的唯一要求是
 * 「回一个布尔」—— 它的正确性归 `system-auth` 的 `password.ts`。
 */
export function passwordOf(): PasswordStub {
  const verifications: { plain: string; encoded: string }[] = []
  const port: PasswordPort = {
    async verify(plain: string, encoded: string): Promise<boolean> {
      verifications.push({ plain, encoded })
      return encoded === `plain:${plain}`
    },
    async hash(plain: string): Promise<string> {
      return `plain:${plain}`
    },
  }
  return { port, verifications }
}
