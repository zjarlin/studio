import type { ServiceToken } from '@zjarlin/cordis-ext/backend'
import type { AuthConfig, AuthRepository, PasswordHasher, PasswordVerifier, RegisteredIdentity, RegistrationApi, RegistrationCommand } from './types.ts'

/**
 * 认证服务要的三样东西，都由**宿主**提供，本包只声明形状。
 *
 * ## 为什么是容器 token，不是构造参数
 *
 * `AuthenticationServiceImpl` 现在是 `@Single()`：`root.di.getAll(ApiController)` 要能
 * 直接构造 `AuthController` / `ProfileController`，而它们注入的是这个服务。
 * `root.di.get()` 不接受调用参数，所以「令牌五项配置从哪来」「口令能力用谁」
 * 必须变成**绑定**，否则功能包就得退回 `new` 手工拼装 —— 那正是
 * 「装一个包 = 全部 Controller 自动挂上」不成立的原因。
 *
 * ## 为什么是三个 token 而不是一个「AuthDependencies」对象
 *
 * 三者变化频率完全不同：
 *
 * - {@link AUTH_REPOSITORY}：换的是**数据来源**（真库 / 契约夹具 / 未来的缓存层），
 *   与配置无关；
 * - {@link AUTH_CONFIG}：换的是**部署参数**（密钥、有效期、回落租户），
 *   与数据来源无关；
 * - {@link AUTH_PASSWORD_PORT}：换的是**运行时能力**（`Bun.password` / 浏览器 wasm /
 *   测试用的明文桩），与前两者都无关。
 *
 * 合成一个对象会让「只想换口令实现」的调用方被迫构造另两份，
 * 而那两份里有密钥 —— 为一个测试桩把密钥搬来搬去，迟早会搬到日志里。
 *
 * 都用 `Symbol.for`：同一进程里多次 import 必须得到同一个值
 * （与 `AUTH_DEFAULT_TENANT_ID` / `GRM_DB` 同一理由）。
 */
export const AUTH_REPOSITORY: ServiceToken<AuthRepository> = Symbol.for('zjarlin.system-auth.repository') as ServiceToken<AuthRepository>

/** 令牌五项 + 回落租户。宿主从自己的运行期配置里取这六项绑进来。 */
export const AUTH_CONFIG: ServiceToken<AuthConfig> = Symbol.for('zjarlin.system-auth.config') as ServiceToken<AuthConfig>

/**
 * 口令摘要与校验能力。
 *
 * 不在这里给一个「默认实现」：`system-auth` 的后端半边会打进浏览器产物，
 * 而 `Bun.password` 在浏览器里是 `undefined` —— 那个「默认值」只会在登录入口
 * 崩掉，且崩在运行期。缺绑定时由容器报 `BINDING_NOT_FOUND`，
 * 那是一条指向装配顺序的、装配期就能看到的错误。
 */
export const AUTH_PASSWORD_PORT: ServiceToken<PasswordVerifier & PasswordHasher> = Symbol.for('zjarlin.system-auth.password') as ServiceToken<PasswordVerifier & PasswordHasher>

/** 认证编排服务的契约 token；宿主据它取会话能力，不依赖具体实现类。 */
export const AUTH_SERVICE: ServiceToken<import('./service.ts').AuthenticationServiceImpl> =
  Symbol.for('zjarlin.system-auth.service') as ServiceToken<import('./service.ts').AuthenticationServiceImpl>

/**
 * 用户注册能力的可选端口。
 *
 * 认证包只声明「给我一个注册实现」的形状，具体落库在 `system-user`。没有绑定
 * 时 `AuthController` 不注册 `POST /register`，与 Kotlin
 * `registrationProviders.singleOrNull() ?: return` 一致。
 *
 * 用抽象类而不是 interface：`@Single(RegistrationProvider)` 需要运行期的值，
 * 接口在编译后被擦除，无法作为容器 token。
 */
export abstract class RegistrationProvider implements RegistrationApi {
  abstract register(command: RegistrationCommand): Promise<RegisteredIdentity>
}

export type { AuthConfig, AuthRepository }
