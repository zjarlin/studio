import { inject, Single } from '@zjarlin/cordis-ext/frontend'
import { EDEN_CLIENT, type RequestClient } from '@zjarlin/http/contract'
import { PluginRegistryPort, type PluginRegistryEntry, type ExternalRelease } from '@zjarlin/plugin-market/shared'
import type {
  PluginRegistryChangeDto,
  PluginRegistryEntryDto,
} from './index.ts'

/** 浏览器侧的插件注册表 HTTP 实现。 */
@Single(PluginRegistryPort)
export class HttpPluginRegistry extends PluginRegistryPort {
  constructor(@inject(EDEN_CLIENT) private readonly request: RequestClient) {
    super()
  }

  override catalog() {
    return this.request.get<ExternalRelease[]>({ url: '/system/runtime-plugin/catalog', mode: 'api' })
  }

  override async change(id: string, action: 'install' | 'uninstall' | 'disable') {
    await this.request.post({ url: '/system/runtime-plugin/installation', mode: 'api', data: { id, action } })
  }

  override async frontend(id: string, sha256: string) {
    const { code } = await this.request.get<{ code: string }>({
      url: '/system/runtime-plugin/frontend', mode: 'api', params: { id, sha256 },
    })
    const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))
    try {
      return (await import(/* @vite-ignore */ url)).default
    } finally {
      URL.revokeObjectURL(url)
    }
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
