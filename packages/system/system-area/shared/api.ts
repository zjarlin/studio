import { inject, Single } from '@zjarlin/cordis-ext/shared'
import { EDEN_CLIENT, type RequestClient } from '@zjarlin/http/contract'
import { AreaService, type AreaTreeNode } from './index.ts'

/** 地区资源的 HTTP 默认实现。 */
@Single(AreaService)
export class HttpAreaService extends AreaService {
  constructor(@inject(EDEN_CLIENT) private readonly request: RequestClient) {
    super()
  }

  getAreaTree(): Promise<AreaTreeNode[]> {
    return this.request.get<AreaTreeNode[]>({ url: '/system/area/tree' })
  }

  getAreaByIp(ip: string): Promise<string> {
    return this.request.get<string>({ url: '/system/area/get-by-ip?ip=' + ip })
  }
}
