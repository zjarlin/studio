/**
 * 隧道登记表的形状（只读快照）。
 *
 * 字段与 `aio-plugin-tunnel` 的 `/agent/state` 一一对应，刻意**保持同形**：
 * 控制面不做第二种投影，否则「界面上有的字段」与「宿主机注册表里有的字段」
 * 会在下次引擎加字段时分成两份真相。
 */

/** 一条站点登记的对外视图。 */
export interface TunnelRow {
  readonly alias: string
  readonly fqdn: string
  readonly scheme: 'http' | 'https'
  readonly host: string
  readonly port: number
  readonly visibility: 'internal' | 'public'
  readonly disabled: boolean
  readonly note: string
  readonly stream: boolean
  /** 本实例是否渲染该条（`edges` 含 `localmesh` 且未停用）。 */
  readonly rendered: boolean
  readonly publicUrl?: string
  readonly authorizedBy?: string
  readonly suffix?: string
  readonly upstreamHost?: string
}

/** 引擎侧全局配置里**非机密**的那部分。 */
export interface TunnelEngineConfig {
  readonly home: string
  readonly suffix: string
  readonly lanIp: string
  readonly registrySource: string
  readonly resolver: { readonly configFile: string | null; readonly service: string | null }
  readonly caddy: {
    readonly sitesDir: string | null
    readonly prefix: string
    readonly bind: string | null
    readonly reload: string | null
  }
  readonly providers: {
    readonly dns: string | null
    readonly connectivity: string | null
    readonly certificate: string | null
    readonly policy: string | null
    readonly cloud: Readonly<Record<string, { readonly enabled: boolean; readonly zone: string | null; readonly hasInlineKeys: boolean }>>
  }
  /** 云凭据只报路径与「配过没」，凭据本身不过网。 */
  readonly credentials: { readonly file: string; readonly configured: boolean }
}

/** `/agent/state` 的完整响应。 */
export interface TunnelSnapshot extends TunnelEngineConfig {
  readonly total: number
  readonly rows: readonly TunnelRow[]
  readonly at: string
}

/** 一条登记的分页结果（`/agent/list`）。 */
export interface TunnelPage {
  readonly items: readonly TunnelRow[]
  readonly total: number
  readonly page: number
  readonly pageSize: number
  readonly pages: number
}

/** 中继（家宽 443 被封时用 VPS 顶入口）的只读状态。 */
export interface TunnelRelayConfig {
  readonly host?: string
  readonly publicIp?: string
  readonly meshIp?: string
  readonly enabled?: boolean
  [key: string]: unknown
}

export interface TunnelRelayStatus {
  readonly ok: boolean
  readonly detail: string
  readonly status: unknown
}

/** 查询参数：与引擎 `query()` 同名同义。 */
export interface TunnelQuery {
  readonly search?: string
  readonly visibility?: 'internal' | 'public'
  readonly sort?: 'alias' | 'visibility' | 'host' | 'port'
  readonly order?: 'asc' | 'desc'
  readonly page?: number
  readonly pageSize?: number
}

/**
 * 控制面能回答的三件事。
 *
 * `unconfigured` 是**正常状态**：没配 `TUNNEL_AGENT_URL` 的部署（桌面单机、CI）
 * 根本没有隧道引擎，页面该显示「未接入」而不是报错。
 */
export type TunnelAvailability = 'ready' | 'unconfigured' | 'unreachable'

export interface TunnelHealth {
  readonly availability: TunnelAvailability
  /** 不可用时的人话原因；`ready` 时为空串。 */
  readonly detail: string
  readonly checkedAt: string
}

/** 页面首屏要的全部数据。 */
export interface TunnelOverview {
  readonly health: TunnelHealth
  readonly snapshot: TunnelSnapshot | null
}

/**
 * 列表结果也带健康态。
 *
 * 为什么不像其它端点那样「不可达就抛 5xx」：页面同时在**一个屏幕**上显示
 * 「引擎状态」与「站点表」，让它拿两个独立的错误通道，就会出现
 * 「表格区域一片空白（接口 500）而顶部还写着上次的成功状态」这种自相矛盾的界面。
 * 把 availability 放进同一份响应，页面只有一个判据。
 */
export interface TunnelListResult {
  readonly health: TunnelHealth
  readonly page: TunnelPage
  readonly relay: TunnelRelayStatus | null
}
