/**
 * 隧道引擎的连接参数。
 *
 * ## 为什么不放进 `host/config.ts` 的静态键表
 *
 * 那张表是**启动期**配置（`DB_DIALECT`、`ADMIN_USERNAME` 一类），改它要重启；
 * 而「隧道引擎在哪」是一台部署机器上的**安装事实**，且本仓有大量没有引擎的部署
 * （桌面单机、CI、别人的副本）。把它做成启动期必填键，那些部署会直接起不来。
 *
 * 所以这里读运行期环境：`TUNNEL_AGENT_URL` + `TUNNEL_AGENT_TOKEN`，
 * 两者都缺 → `unconfigured`（正常状态，页面显示「未接入」）；
 * 配了连不上 → `unreachable`（异常，页面要能看见原因）。
 * **绝不静默降级**成「没有站点」——那与「真的一个站点都没登记」不可区分。
 */

export interface EngineConfig {
  readonly url?: string | undefined
  readonly token?: string | undefined
  /** 超时：agent 在宿主机上要查库，2s 会误判成不可达。 */
  readonly timeoutMs: number
}

const DEFAULT_TIMEOUT_MS = 8000

/** 从环境变量读一次；空串按「没配」处理（部署模板里留着空行是常态）。 */
export function engineConfigOf(env: Readonly<Record<string, string | undefined>>): EngineConfig {
  const url = (env.TUNNEL_AGENT_URL ?? '').trim()
  const token = (env.TUNNEL_AGENT_TOKEN ?? '').trim()
  const rawTimeout = (env.TUNNEL_AGENT_TIMEOUT_MS ?? '').trim()
  const parsed = rawTimeout === '' ? Number.NaN : Number(rawTimeout)
  return {
    url: url === '' ? undefined : url.replace(/\/+$/, ''),
    token: token === '' ? undefined : token,
    timeoutMs: Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_TIMEOUT_MS,
  }
}
