import { createHash, timingSafeEqual } from 'node:crypto'
import { Single, type ServiceToken } from '@zjarlin/cordis-ext/backend'

/**
 * `ADMIN_LOGIN_PASSWORD_OVERRIDE` 的**认证规则**：应急登录口令摘要。
 *
 * ## 为什么它在本包
 *
 * 「应急口令绕过库里的摘要校验」是一条认证规则，不是宿主接线。宿主原先用
 * `createHash` / `timingSafeEqual` 自己拼了这段，于是「怎么比较」有了第二个实现点：
 * 任何改比较方式（加盐、换摘要）的动作都要同时改认证包与宿主。这里只暴露
 * 「配置值 → 校验函数」这一次转换。
 *
 * ## 为什么用摘要比较而不是明文比较
 *
 * 配置值会一直留在进程内存里，但比较时不应把明文再展开成第二个长期驻留的字符串；
 * 摘要也避免把比较长度泄漏成时序差。两者都是 `timingSafeEqual` 的常规用法，
 * 与登录路径的校验口径一致。
 *
 * 返回 `undefined` = 未配置（或空白）⇒ 应急登录关闭。空串不能当成「口令为空」：
 * 那会让一次误配把管理员的数据库口令整个旁路掉。
 */
export function adminLoginPasswordOverrideOf(value: string | undefined): ((password: string) => boolean) | undefined {
  const secret = value?.trim()
  if (secret === undefined || secret === '') return undefined
  const digest = createHash('sha256').update(secret).digest()
  return (password: string) => timingSafeEqual(createHash('sha256').update(password).digest(), digest)
}


/** 应急登录配置的转换服务；配置值仍由宿主传入。 */
export const ADMIN_LOGIN_PASSWORD_OVERRIDE: ServiceToken<AdminLoginPasswordOverride> =
  Symbol.for('zjarlin.system-auth.admin-login-password-override') as ServiceToken<AdminLoginPasswordOverride>

@Single(ADMIN_LOGIN_PASSWORD_OVERRIDE)
export class AdminLoginPasswordOverride {
  of(value: string | undefined): ((password: string) => boolean) | undefined {
    return adminLoginPasswordOverrideOf(value)
  }
}
