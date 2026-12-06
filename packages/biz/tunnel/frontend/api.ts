/**
 * 浏览器侧实现：调本仓 `/admin-api/tunnel/**`。
 *
 * 为什么不直连宿主机 agent：agent 的令牌只能在服务端持有（浏览器里一份就等于公开），
 * 而且宿主机 agent 绑在 docker 网桥上，浏览器根本到不了。
 */
import { inject, Single } from '@zjarlin/cordis-ext/frontend'
import { HOST_REQUEST_CLIENT, type RequestClient } from '@zjarlin/http/contract'
import type { TunnelHealth, TunnelListResult, TunnelOverview, TunnelQuery } from '../shared/models.ts'
import { TunnelService } from '../shared/service.ts'
import { TUNNEL_ROUTES } from '../shared/api.ts'

@Single(TunnelService)
export class HttpTunnelServiceImpl extends TunnelService {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
    super()
  }

  overview(signal?: AbortSignal): Promise<TunnelOverview> {
    return this.request.get<TunnelOverview>({ url: TUNNEL_ROUTES.overview, mode: 'api', signal })
  }

  list(query: TunnelQuery, signal?: AbortSignal): Promise<TunnelListResult> {
    const params: Record<string, string> = {}
    if (query.search !== undefined && query.search !== '') params.search = query.search
    if (query.visibility !== undefined) params.visibility = query.visibility
    if (query.sort !== undefined) params.sort = query.sort
    if (query.order !== undefined) params.order = query.order
    if (query.page !== undefined) params.page = String(query.page)
    if (query.pageSize !== undefined) params.pageSize = String(query.pageSize)
    return this.request.get<TunnelListResult>({ url: TUNNEL_ROUTES.list, mode: 'api', signal, params })
  }

  health(signal?: AbortSignal): Promise<TunnelHealth> {
    return this.request.get<TunnelHealth>({ url: TUNNEL_ROUTES.health, mode: 'api', signal })
  }
}
