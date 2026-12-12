import { Single } from '@zjarlin/cordis-ext/backend'
import { AUTH_PASSWORD_PORT } from './ports.ts'
import type { PasswordHasher, PasswordVerifier } from './types.ts'

/**
 * 本文件用到的 `Bun.password` 形状。
 *
 * 不直接写全局 `Bun.*`：本包会被宿主的三套 tsconfig 分别看一遍
 * （包自己的 `bun`、`backend-ts` 的 `bun`、studio 编辑器视图的 `node`），
 * 最后一套里没有 Bun 全局。用结构类型从 `globalThis` 取，三处都不用额外
 * `@types/bun`，而「运行时没有它」变成一条可读报错，而不是 `undefined is not a function`。
 */
interface BunPasswordRuntime {
  readonly password: {
    verify(plain: string, encoded: string, algorithm: 'bcrypt'): Promise<boolean>
    hash(plain: string, options: { readonly algorithm: 'bcrypt'; readonly cost: number }): Promise<string>
  }
}

function bunPassword(): BunPasswordRuntime['password'] {
  const runtime = (globalThis as { readonly Bun?: Partial<BunPasswordRuntime> }).Bun
  if (runtime?.password === undefined) {
    throw new Error(
      'system-auth: 当前运行时没有 Bun.password。'
      + '口令能力必须由宿主注入：Bun 宿主用 @zjarlin/system-auth/bun-password，'
      + '其他运行时请换成 wasm / 纯 JS 实现（端口见 backend/types.ts 的 PasswordVerifier / PasswordHasher）。',
    )
  }
  return runtime.password
}

/**
 * `Bun.password`（BCrypt）的口令端口实现。
 *
 * ## 为什么在功能包里，却单独一个子路径导出
 *
 * 实现在功能包里：它是 `types.ts` 的 `PasswordVerifier` / `PasswordHasher`
 * 这对端口的**唯一默认实现**，和端口放在一起，改签名时两边一起编译。
 * 以前它住在 `backend-ts/src/auth/password.ts`，症状是「端口在包内、唯一实现在宿主」：
 * 宿主凭空多一个只服务这一条端口的目录，而包自己的 README 还要反过来指路。
 *
 * 但仍**不**放进 `backend/index.ts` 的 barrel：`./backend` 会被契约测试、`sql.js`
 * 形态与 `createRoutePlugin` 的内存处理器加载，让「某种运行时的全局」跟着 barrel
 * 出现在每个消费者的依赖图里，等于把一条「换运行时才炸」的隐患挂在登录入口旁边。
 * 所以只有**明确知道自己跑在 Bun 上**的装配处（`backend-ts/src/startup/application.ts` 的
 * 生产入口、启动门禁用例）走 `@zjarlin/system-auth/bun-password`。
 *
 * ## 为什么不在这里再做「非法摘要 ⇒ false」
 *
 * 那是**协议语义**（Kotlin 的 `BCrypt.verifyer().verify()` 对非法格式返回
 * `verified = false`，只有 `verifyStrict()` 才抛），已在 `password.ts` 的
 * `lenientVerifier()` 收敛一次。在这里重复一遍就是同一语义的两份实现，
 * 换 BCrypt 库时必然漂移。
 */
export class BunPasswordVerifier implements PasswordVerifier {
  async verify(plain: string, encoded: string): Promise<boolean> {
    return bunPassword().verify(plain, encoded, 'bcrypt')
  }
}

/** 新写入口令统一 cost 12，与 Kotlin `BCryptPasswordHasher` 保持一致。 */
export class BunPasswordHasher implements PasswordHasher {
  async hash(plain: string): Promise<string> {
    return bunPassword().hash(plain, { algorithm: 'bcrypt', cost: 12 })
  }
}


/** Bun 宿主的口令端口默认实现；宿主可用 bindInstance 覆盖同一 token。 */
@Single(AUTH_PASSWORD_PORT)
export class BunPasswordPort implements PasswordVerifier, PasswordHasher {
  private readonly verifier = new BunPasswordVerifier()
  private readonly hasher = new BunPasswordHasher()

  verify(plain: string, encoded: string): Promise<boolean> {
    return this.verifier.verify(plain, encoded)
  }

  hash(plain: string): Promise<string> {
    return this.hasher.hash(plain)
  }
}
