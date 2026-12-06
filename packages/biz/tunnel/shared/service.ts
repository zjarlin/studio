import type {
  TunnelHealth,
  TunnelListResult,
  TunnelOverview,
  TunnelQuery,
  TunnelSnapshot,
} from './models.ts'

/**
 * 隧道面板的数据入口。
 *
 * 页面只依赖这个抽象；实现有两份：
 * - `backend/service/engine-client.ts` 的 HTTP 客户端（宿主侧，调宿主机 agent）；
 * - `frontend/` 的 HTTP 实现（浏览器侧，调本仓 `/admin-api/tunnel/**`）。
 *
 * 与 `@zjarlin/memory-ui` 同一条分工：页面不认识传输层，也不认识「引擎在哪台机器」。
 */
export abstract class TunnelService {
  abstract overview(signal?: AbortSignal): Promise<TunnelOverview>
  /** 站点表 + 健康态 + 中继状态：同一个屏幕上的东西走同一份响应。 */
  abstract list(query: TunnelQuery, signal?: AbortSignal): Promise<TunnelListResult>
  /** 引擎健康（页面「重新检测」按钮）。 */
  abstract health(signal?: AbortSignal): Promise<TunnelHealth>
}

/** 引擎快照在页面里的空值形态：`unconfigured` 时首屏要有东西可渲染。 */
export const EMPTY_SNAPSHOT: TunnelSnapshot = {
  home: '',
  suffix: '',
  lanIp: '',
  registrySource: '',
  resolver: { configFile: null, service: null },
  caddy: { sitesDir: null, prefix: 'tunnel-', bind: null, reload: null },
  providers: { dns: null, connectivity: null, certificate: null, policy: null, cloud: {} },
  credentials: { file: '', configured: false },
  total: 0,
  rows: [],
  at: '',
}
