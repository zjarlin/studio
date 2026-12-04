import type { PasswordHasher, PasswordVerifier } from './types.ts'

/** 内置管理员的登录名。 */
export const ADMIN_USERNAME = 'admin'

/**
 * 口令校验/摘要的**端口**，不在这里实现。
 *
 * 为什么不直接在这里调 `Bun.password`：本包的后端半边也会被前端构建图与契约测试
 * 加载（`platform-http` 的 `defineRouteApp` 就是为了在没有 socket 的宿主里
 * 当处理器跑）。`Bun` 是宿主运行时的全局，在那里是 `undefined` ——
 * 编译期看不出来，只有那条分支被真的执行时才炸，而它恰好是登录入口。
 *
 * 所以 BCrypt 能力由装配方注入。Bun 宿主的默认实现就在本包，但从
 * `@zjarlin/system-auth/bun-password` 这个**独立子路径**取（不随 `./backend` barrel
 * 出现在每个消费者的依赖图里）；其他运行时换成 wasm / 纯 JS 实现。
 * 本包只声明端口与「非法摘要不抛错」这条语义要求。
 */
export interface PasswordPort extends PasswordVerifier, PasswordHasher {}

/**
 * 校验器装饰器：把「摘要格式非法」收敛成 `false`。
 *
 * Kotlin 侧用的是 `at.favre.lib` 的 `BCrypt.verifyer().verify()`（见
 * `PasswordHashing.kt`），它对非法格式返回 `verified = false`（只有
 * `verifyStrict()` 才抛）。宿主的 BCrypt 实现（Bun 的 `Bun.password.verify()`）
 * 抛 `PASSWORD_INVALID_ENCODING`，不拦就会把「库里存了一行非 BCrypt 的历史口令」
 * 变成 500「服务器内部错误」：用户看到的是服务端挂了，实际是自己这条账号的口令
 * 无法校验 —— 而且登录入口对**所有**账号共用，一个脏行足以让整个登录接口在
 * 监控上「红」。
 *
 * 放在本包而不是宿主实现里：这是**协议语义**（JVM 的行为），不是某种 BCrypt
 * 库的性格。换实现（wasm / 别的库）时这条必须跟着走，所以它不能留在注入侧。
 */
export function lenientVerifier(verifier: PasswordVerifier): PasswordVerifier {
  return {
    async verify(plain: string, encoded: string): Promise<boolean> {
      if (plain.length === 0 || encoded.length === 0) {
        return false
      }
      try {
        return await verifier.verify(plain, encoded)
      } catch {
        // 与 Kotlin 的宽松校验一致：无法解析的摘要一律判为「不匹配」。
        return false
      }
    },
  }
}
