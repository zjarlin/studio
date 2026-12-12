import { Single, type ServiceToken } from '@zjarlin/cordis-ext/backend'
import type {
  AuthProfileUpdate,
  AuthRepository,
  AuthUser,
  ProfileDuplicates,
  ProfileScope,
} from './types.ts'

/**
 * 可变单用户认证仓储，供进程内契约测试验证资料与口令写回。
 *
 * 存在的意义是让契约测试**不连库**也能跑完整条认证链路（登录 → 权限快照 →
 * 改资料 → 改密码）。它必须与 `DatabaseAuthRepository` 同语义：`updateProfile`
 * 只覆盖传入的五列、`updatePassword` 只动口令，两者都返回「命中了几行」。
 */
export class FixtureAuthRepository implements AuthRepository {
  private user: AuthUser

  constructor(user: AuthUser) {
    this.user = user
  }

  async findByUsername(username: string): Promise<AuthUser | null> {
    return username === this.user.username ? this.user : null
  }

  async findByMobile(mobile: string): Promise<AuthUser | null> {
    return this.user.mobile === mobile ? this.user : null
  }

  async findById(userId: number): Promise<AuthUser | null> {
    return userId === this.user.userId ? this.user : null
  }

  /** 与 `DatabaseAuthRepository.profileScopeOf` 同语义：只有租户这一列。 */
  async profileScopeOf(userId: number): Promise<ProfileScope | null> {
    return userId === this.user.userId ? { tenantId: this.user.tenantId } : null
  }

  /**
   * 与 `DatabaseAuthRepository.findProfileDuplicates` 同语义。
   *
   * 夹具里**只有一行**用户，所以「同租户的别人」在这个实现里恒不存在 ——
   * 冲突只有一个来源：提交值等于**自己**那一列。而 `updateProfile` 要排除自己，
   * 所以这里恒回两个 `false`。
   *
   * 为什么照抄而不是留 `throw new Error('没有库')`：契约测试要跑完整条链路，
   * 而这条方法在**每一次** `updateProfile` 之前都会被调到。留一个 throw 会让
   * 「改资料」这组用例全部变成 500，读起来像功能坏了。
   */
  async findProfileDuplicates(): Promise<ProfileDuplicates> {
    return { email: false, mobile: false }
  }

  /**
   * 与 `DatabaseAuthRepository.updateProfile` 同语义：**整行覆盖**。
   *
   * `AuthProfileUpdate` 的五个字段都是 `string | null`，而 `AuthUser` 是**读模型**
   * （`nickname` 这些是 `string | undefined`，`profile()` 再用 `?? ''` 折成空串）。
   * 所以不能 `...input` 摊平：`null` 不是 `AuthUser` 能表示的「清空」，摊进去直接
   * 编译不过（TS2375）。先把五个键从旧值里摘掉、再按提交值装回去，才等于
   * 「五列全部进 SET，缺键写 NULL」。
   *
   * `sex` 多一道折算：库里它是 TEXT，读侧 `sexOf()` 只认 `1` / `2`，其余算「未设置」。
   * 夹具要对齐**读侧**而不是写侧 —— 否则「提交 `sex:'abc'` 之后读回来是什么」在夹具与
   * 真库上是两个答案，而契约测试问的正是这一句。
   */
  async updateProfile(userId: number, input: AuthProfileUpdate): Promise<boolean> {
    if (userId !== this.user.userId) {
      return false
    }
    const {
      nickname: _nickname,
      email: _email,
      mobile: _mobile,
      avatar: _avatar,
      sex: _sex,
      ...rest
    } = this.user
    const sex = Number(input.sex)
    this.user = {
      ...rest,
      ...(input.nickname === null ? {} : { nickname: input.nickname }),
      ...(input.email === null ? {} : { email: input.email }),
      ...(input.mobile === null ? {} : { mobile: input.mobile }),
      ...(input.avatar === null ? {} : { avatar: input.avatar }),
      ...(sex === 1 || sex === 2 ? { sex } : {}),
    }
    return true
  }

  async updatePassword(userId: number, passwordHash: string): Promise<boolean> {
    if (userId !== this.user.userId) {
      return false
    }
    this.user = {
      ...this.user,
      password: passwordHash,
    }
    return true
  }
}


/** 契约夹具需要的认证仓储工厂；宿主只取工厂，不直接构造实现类。 */
export const FIXTURE_AUTH_REPOSITORY_FACTORY: ServiceToken<FixtureAuthRepositoryFactory> =
  Symbol.for('zjarlin.system-auth.fixture-repository-factory') as ServiceToken<FixtureAuthRepositoryFactory>

@Single(FIXTURE_AUTH_REPOSITORY_FACTORY)
export class FixtureAuthRepositoryFactory {
  create(user: AuthUser): AuthRepository {
    return new FixtureAuthRepository(user)
  }
}
