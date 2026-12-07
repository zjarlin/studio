/**
 * 宿主机隧道 agent 的 HTTP 客户端。
 *
 * 只实现**只读**三条（state / list / relay），因为 agent 只开了这三条：
 * 写操作会改 Caddy 与云 DNS，必须在宿主机上真的有人按下去 —— 见
 * `aio-plugin-tunnel/src/tunnel/agent.ts` 的文件头。
 *
 * 错误分档与页面语义对齐（`TunnelAvailability`）：
 * - 没配 → `unconfigured`，**不抛错**（页面正常显示「未接入」）；
 * - 配了但连不上/令牌错/5xx → `unreachable`，带上人话原因。
 * 不要在这里抛异常当成 500：那会让「这台机器没接引擎」看起来像程序缺陷。
 */
import type {
  TunnelAvailability,
  TunnelHealth,
  TunnelPage,
  TunnelQuery,
  TunnelRelayConfig,
  TunnelRelayStatus,
  TunnelSnapshot,
} from '../../shared/models.ts'
import type { EngineConfig } from './engine-config.ts'

export interface EngineResult<T> {
  readonly availability: TunnelAvailability
  readonly detail: string
  readonly value: T | null
}

/** 把 `Error` 翻成一句能摆在界面上的话（保留原始 message 的前半段）。 */
function describe(error: unknown): string {
  if (error instanceof Error) {
    const message = error.message.trim()
    if (message !== '') return message.length > 200 ? `${message.slice(0, 200)}…` : message
    return error.name
  }
  return String(error)
}

export class TunnelEngineClient {
  constructor(private readonly config: EngineConfig) {}

  get configured(): boolean {
    return this.config.url !== undefined && this.config.token !== undefined
  }

  /** 缓存开关：`/state` 已经带整张表，页面首屏一次就够。 */
  private async call<T>(path: string): Promise<EngineResult<T>> {
    if (!this.configured) {
      return {
        availability: 'unconfigured',
        detail: '未配置隧道引擎（TUNNEL_AGENT_URL / TUNNEL_AGENT_TOKEN）',
        value: null,
      }
    }
    try {
      const response = await fetch(`${this.config.url}${path}`, {
        headers: { 'x-tunnel-agent-token': this.config.token ?? '' },
        signal: AbortSignal.timeout(this.config.timeoutMs),
      })
      if (response.status === 401) {
        return { availability: 'unreachable', detail: '隧道引擎拒绝了令牌（TUNNEL_AGENT_TOKEN 不匹配）', value: null }
      }
      if (!response.ok) {
        return { availability: 'unreachable', detail: `隧道引擎返回 ${response.status}`, value: null }
      }
      return { availability: 'ready', detail: '', value: (await response.json()) as T }
    } catch (error) {
      return { availability: 'unreachable', detail: `连接隧道引擎失败：${describe(error)}`, value: null }
    }
  }

  async health(): Promise<TunnelHealth> {
    const result = await this.call<{ ok: boolean }>('/agent/health')
    return {
      availability: result.availability,
      detail: result.detail,
      checkedAt: new Date().toISOString(),
    }
  }

  snapshot(): Promise<EngineResult<TunnelSnapshot>> {
    return this.call<TunnelSnapshot>('/agent/state')
  }

  async list(query: TunnelQuery): Promise<EngineResult<TunnelPage>> {
    const params = new URLSearchParams()
    if (query.search !== undefined && query.search !== '') params.set('search', query.search)
    if (query.visibility !== undefined) params.set('visibility', query.visibility)
    if (query.sort !== undefined) params.set('sort', query.sort)
    if (query.order !== undefined) params.set('order', query.order)
    if (query.page !== undefined) params.set('page', String(query.page))
    if (query.pageSize !== undefined) params.set('pageSize', String(query.pageSize))
    const suffix = params.toString()
    return await this.call<TunnelPage>(`/agent/list${suffix === '' ? '' : `?${suffix}`}`)
  }

  async relay(): Promise<EngineResult<TunnelRelayStatus>> {
    return await this.call<TunnelRelayStatus>('/agent/relay/status')
  }

  async relayConfig(): Promise<EngineResult<{ config: TunnelRelayConfig; file: string }>> {
    return await this.call<{ config: TunnelRelayConfig; file: string }>('/agent/relay')
  }
}
