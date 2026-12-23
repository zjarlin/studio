import type { RequestClient } from '@zjarlin/http/contract'
import {
  RuntimeCrudService,
  type MetadataDocument,
  type Row,
  type RuntimeCrudPage,
  type RuntimeResourceEntry,
  type RuntimeResourceMetadata,
} from '@zjarlin/runtime-crud-ui/shared'

const base = '/api/plugins/runtime-crud'
const endpoint = (code: string, action: string) => `${base}/${encodeURIComponent(code)}/${action}`

/** 壳到 `@zjarlin/system-runtime-crud` 的 HTTP 实现；所有端点形状与包内契约一致。 */
export class ShellRuntimeCrudService extends RuntimeCrudService {
  constructor(private readonly request: RequestClient) {
    super()
  }

  async listResources(): Promise<RuntimeResourceEntry[]> {
    const result = await this.request.get<RuntimeResourceEntry[]>({ url: `${base}/resources`, mode: 'api' })
    return Array.isArray(result) ? result : []
  }

  metadata(code: string): Promise<RuntimeResourceMetadata> {
    return this.request.get<RuntimeResourceMetadata>({ url: endpoint(code, 'metadata'), mode: 'api' })
  }

  page(code: string, params: Record<string, unknown>): Promise<RuntimeCrudPage> {
    return this.request.get<RuntimeCrudPage>({ url: endpoint(code, 'page'), mode: 'api', params })
  }

  async create(code: string, data: Row) {
    await this.request.post({ url: endpoint(code, 'create'), mode: 'api', data })
  }

  async update(code: string, data: Row) {
    await this.request.put({ url: endpoint(code, 'update'), mode: 'api', data })
  }

  async remove(code: string, id: unknown) {
    await this.request.delete({ url: endpoint(code, 'delete'), mode: 'api', params: { id } })
  }

  async writeByPath(method: 'POST' | 'PUT' | 'DELETE', path: string, data?: Row) {
    const url = path.startsWith('/api/') ? path : `/api/plugins${path}`
    if (method === 'DELETE') {
      await this.request.delete({ url, mode: 'api' })
      return
    }
    if (method === 'PUT') {
      await this.request.put({ url, mode: 'api', data })
      return
    }
    await this.request.post({ url, mode: 'api', data })
  }

  async definition(code: string): Promise<{ code?: string; definition?: string }> {
    const page = await this.page('runtime_resource', { code, pageNo: 1, pageSize: 1 })
    const row = page.list?.[0]
    return row ? { ...row } : {}
  }

  async saveDefinition(code: string, definition: MetadataDocument) {
    await this.update('runtime_resource', { code, definition: JSON.stringify(definition) })
  }
}
