import { createToken } from '@zjarlin/cordis-ext/backend'
import type { Env } from '../../shared/environment/config.ts'

/**
 * 后端环境配置的 DI token。
 *
 * 读取点：`@inject(ENV) private readonly env: Env`，或启动期 `root.di.get(ENV)`。
 * 值的来源由组合根选（Bun 进程环境 / 运行期配置中心 / Vite 构建期变量），
 * token 本身不绑定任何来源。
 *
 * 类型与键来自「宿主核心 schema ∪ 已 import 到的功能包 schema」：功能包各自在
 * `backend/environment.ts` 注册，IDE 对 `env.get('...')` 补全，无需代码生成。
 */
export const ENV = createToken<Env>('app.host.env')

export {
    BunEnv,
    RuntimeEnv,
    ViteEnv,
    bunEnv,
    runtimeEnv,
    viteEnv,
} from '../../shared/environment/env.ts'
export type {
    Env,
    EnvKey,
    EnvOverrides,
    EnvShape,
    EnvironmentKeysOf,
    EnvironmentRegistry,
    EnvironmentShape,
    EnvironmentValueOf,
} from '../../shared/environment/config.ts'
