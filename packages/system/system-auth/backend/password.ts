import type { PasswordVerifier } from './types.ts'

/**
 * 现有系统用户密码是 Spring `BCryptPasswordEncoder` 生成的 BCrypt。
 * Bun 内置 `Bun.password` 支持同一标准格式，并对 cost 与随机盐做原生实现。
 */
export class BcryptPasswordVerifier implements PasswordVerifier {
  async verify(plain: string, encoded: string): Promise<boolean> {
    if (plain.length === 0 || encoded.length === 0) {
      return false
    }
    return Bun.password.verify(plain, encoded, 'bcrypt')
  }
}

/** 新写入密码统一使用 cost 12，与 Kotlin `BCryptPasswordHasher` 保持一致。 */
export async function hashPassword(plain: string): Promise<string> {
  if (plain.length === 0) {
    throw new Error('密码不能为空')
  }
  return Bun.password.hash(plain, {
    algorithm: 'bcrypt',
    cost: 12,
  })
}
