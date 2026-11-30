import { inject, Single } from '@zjarlin/cordis-ext/frontend'
import { HOST_REQUEST_CLIENT, type RequestClient } from '@zjarlin/http/contract'
import { PluginRegistryPort, type PluginRegistryEntry } from '@zjarlin/plugin-market/shared'
import type {
  PluginRegistryChangeDto,
  PluginRegistryEntryDto,
} from './index.ts'

/** 浏览器侧的插件注册表 HTTP 实现。 */
@Single(PluginRegistryPort)
export class HttpPluginRegistry extends PluginRegistryPort {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
    super()
  }

  async list(): Promise<readonly PluginRegistryEntry[]> {
    const rows = await this.request.get<PluginRegistryEntryDto[]>({
      url: '/system/runtime-plugin',
      mode: 'api',
    })
    return Array.isArray(rows) ? rows : []
  }

  async apply(change: PluginRegistryChangeDto): Promise<void> {
    await this.request.put({
      url: '/system/runtime-plugin',
      mode: 'api',
      data: change,
    })
  }
}
