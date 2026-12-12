/**
 * 隧道面板的宿主侧服务：把宿主机 agent 的只读端点包成页面契约。
 *
 * 授权：隧道登记表里有内网服务地址与端口（指向哪台机器、哪个端口），
 * 属于基础设施拓扑，按 `infra:tunnel:read` 判（超管/通配符照旧放行）。
 * 这与 SQL 工作台「有权限才看得见表清单」同一条判据 —— 没有权限时
 * 连「有哪些服务」都不该拿到。
 */
import { ENV, type Env } from '@zjarlin/config-center/backend/env'
import { platformError, type HttpContext } from '@zjarlin/platform-http/shared'
import { grantedOf } from '@zjarlin/system-dbx-ui/backend'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import type {
  TunnelHealth,
  TunnelListResult,
  TunnelOverview,
  TunnelPage,
  TunnelQuery,
  TunnelRelayStatus,
} from '../../shared/models.ts'
import { TUNNEL_READ_PERMISSION } from '../../shared/settings.ts'
import { TunnelEngineClient } from './engine-client.ts'
import { engineConfigFromEnv } from './engine-config.ts'

/** 权限码的唯一真源在 `shared/settings.ts`；这里转出保持后端出口兼容。 */
export { TUNNEL_READ_PERMISSION }

/**
 * 判据复用 `system-dbx` 的 `grantedOf`：那条函数已经是「精确码 / `*:*` / `*:*:*` /
 * `super_admin` 角色」四档的唯一实现。再抄一份到本包，第一次加通配符就会漏。
 */
function authorize(context: HttpContext): void {
  const principal = context.principal
  if (principal === undefined || principal === null) {
    throw platformError('authorization', '没有隧道面板的访问权限')
  }
  if (!grantedOf(principal, TUNNEL_READ_PERMISSION)) {
    throw platformError('authorization', '没有隧道面板的访问权限')
  }
}

/** 空页：引擎不可达时表格区域要有合法形状，不是 `undefined`。 */
const EMPTY_PAGE: TunnelPage = { items: [], total: 0, page: 1, pageSize: 50, pages: 1 }

@Single()
export class TunnelService {
  private readonly client: TunnelEngineClient

  constructor(@inject(ENV) env: Env) {
    // 从容器注入的 `Env` 读一次：它可能是进程环境、桌面壳运行期配置，
    // 也可能已经被配置中心覆盖；隧道参数只认这一个来源。
    this.client = new TunnelEngineClient(engineConfigFromEnv(env))
  }

  /** 本形态有没有接引擎（页面据此决定是否显示「接入方式」提示）。 */
  get available(): boolean {
    return this.client.configured
  }

  async overview(context: HttpContext): Promise<TunnelOverview> {
    authorize(context)
    const health = await this.client.health()
    if (health.availability !== 'ready') return { health, snapshot: null }
    const snapshot = await this.client.snapshot()
    if (snapshot.value === null) {
      return {
        health: { availability: snapshot.availability, detail: snapshot.detail, checkedAt: health.checkedAt },
        snapshot: null,
      }
    }
    return { health, snapshot: snapshot.value }
  }

  async health(context: HttpContext): Promise<TunnelHealth> {
    authorize(context)
    return await this.client.health()
  }

  /**
   * 站点表 + 健康态 + 中继状态，一份响应。
   *
   * 三个都拿不到时**不抛错**：`unreachable` 是一种要被页面解释的状态，
   * 而不是一次接口故障。抛 5xx 会让前端拦截器把整页换成错误提示，
   * 连「为什么连不上、怎么接引擎」这段说明都显示不出来。
   */
  async list(context: HttpContext, query: TunnelQuery): Promise<TunnelListResult> {
    authorize(context)
    const health = await this.client.health()
    if (health.availability !== 'ready') return { health, page: EMPTY_PAGE, relay: null }
    const [page, relay] = await Promise.all([this.client.list(query), this.client.relay()])
    if (page.value === null) {
      return {
        health: { availability: page.availability, detail: page.detail, checkedAt: health.checkedAt },
        page: EMPTY_PAGE,
        relay: null,
      }
    }
    return { health, page: page.value, relay: relay.value ?? null }
  }

  async relay(context: HttpContext): Promise<TunnelRelayStatus> {
    authorize(context)
    const result = await this.client.relay()
    if (result.value === null) {
      throw platformError('authorization', result.detail)
    }
    return result.value
  }
}
