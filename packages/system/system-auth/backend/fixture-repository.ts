import type { AuthProfileUpdate, AuthRepository, AuthUser } from '../../app/contracts.ts'

/** 可变单用户认证来源，供进程内契约测试验证资料和密码写回。 */
export class FixtureAuthRepository implements AuthRepository {
  private user: AuthUser

  constructor(user: AuthUser) {
    this.user = user
  }

  async findByUsername(username: string): Promise<AuthUser | null> {
    return username === this.user.username ? this.user : null
  }

  async findById(userId: number): Promise<AuthUser | null> {
    return userId === this.user.userId ? this.user : null
  }

  async updateProfile(userId: number, input: AuthProfileUpdate): Promise<boolean> {
    if (userId !== this.user.userId) {
      return false
    }
    this.user = {
      ...this.user,
      ...input,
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
