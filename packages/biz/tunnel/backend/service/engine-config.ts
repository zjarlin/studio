/**
 * 隧道引擎的连接参数。
 *
 * ## 为什么不把 URL / 令牌做成启动期必填键
 *
 * `TUNNEL_AGENT_URL` / `TUNNEL_AGENT_TOKEN` 是**可选集成**：本仓有大量没有引擎的
 * 部署（桌面单机、CI、别人的副本），两者都缺是正常的「未接入」状态。
 * 超时 `TUNNEL_AGENT_TIMEOUT_MS` 则是所有部署都给的普通运行期值（写在 `.env`），
 * 所以它在 schema 里是必填正整数 —— 代码不再提供 `8000` 这类默认值。
 *
 * 配了连不上 → `unreachable`（异常，页面要能看见原因）。
 * **绝不静默降级**成「没有站点」——那与「真的一个站点都没登记」不可区分。
 */

// 副作用 import：本文件直接读 `TUNNEL_AGENT_*`，注册必须跟着读取点一起发生。
// `backend/index.ts` 也会 import 它；两处是幂等的（注册表按包名去重），
// 这样「只 import 这个 service 的用例」同样拿到 schema 校验与补全。
import '../environment.ts'
import type { Env } from '@zjarlin/config-center/shared/config'

export interface EngineConfig {
  readonly url?: string | undefined
  readonly token?: string | undefined
  /** 超时：agent 在宿主机上要查库，2s 会误判成不可达。缺键 / 非法值由 `Env.get()` 抛错。 */
  readonly timeoutMs: number
}

/**
 * 从注入的 `Env` 读隧道引擎参数。
 *
 * 读取点不直接摸 `process.env`：`Env` 可能来自 Bun 进程环境、桌面壳的
 * Vite/运行期配置，或者配置中心覆盖之后的同一个实例。键登记在
 * `@zjarlin/config-center/shared/config` 的 schema 里，因此 `env.get('TUNNEL_AGENT_URL')`
 * 有补全和精确类型。
 *
 * 空串按「没配」处理（部署模板里留着空行是常态），这不是默认值：可选键缺席
 * 就是 `undefined`，必填的超时键缺席会直接抛错。
 */
export function engineConfigFromEnv(env: Env): EngineConfig {
  return {
    url: env.get('TUNNEL_AGENT_URL')?.trim().replace(/\/+$/, '') || undefined,
    token: env.get('TUNNEL_AGENT_TOKEN')?.trim() || undefined,
    timeoutMs: env.get('TUNNEL_AGENT_TIMEOUT_MS'),
  }
}
