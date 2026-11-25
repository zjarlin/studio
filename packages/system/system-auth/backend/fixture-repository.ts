import type { AuthProfileUpdate, AuthRepository, AuthUser } from './types.ts'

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
