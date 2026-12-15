/**
 * `NpmRegistryService` 的 HTTP 默认实现。
 *
 * 查询的是公共 npm registry，不走应用 API 前缀，所以用 `HOST_NETWORK_FETCH`
 * 这层「网络那一跳」端口：宿主仍可整体替换传输（测试夹具 / 代理），
 * 但页面不再直接调用 `fetch`。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { HOST_NETWORK_FETCH, type RequestFetcher } from '@zjarlin/http/contract'
import { NpmRegistryService } from './service.ts'

@Single(NpmRegistryService)
export class HttpNpmRegistryService extends NpmRegistryService {
  constructor(@inject(HOST_NETWORK_FETCH) private readonly fetcher: RequestFetcher) {
    super()
  }

  async latest(name: string, signal?: AbortSignal): Promise<string> {
    const response = await this.fetcher(`https://registry.npmjs.org/${encodeURIComponent(name)}/latest`, {
      credentials: 'omit',
      signal
    })
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`)
    }
    const { version } = await response.json()
    if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) {
      throw new Error('npm 没有返回最新版本')
    }
    return version
  }
}
