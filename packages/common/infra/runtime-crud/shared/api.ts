/**
 * 运行期 CRUD 的 HTTP 默认实现。
 *
 * 传输层从容器取（`EDEN_CLIENT`），不 import `@zjarlin/http` 单例：
 * 应用壳与独立预览是两个宿主，各自绑一份请求客户端；页面因此完全不用知道
 * 请求是 axios、fetch 还是内存桩。
 *
 * 端点全部收在这里：`/runtime-crud` 前缀、`code` 的路径编码、主键走 query
 * 都是传输细节，页面与控制器只认「对哪个资源做什么」。
 */
import { inject, Single } from '@zjarlin/cordis-ext/shared'
import { EDEN_CLIENT, type RequestClient } from '@zjarlin/http/contract'
import {
  ContractFormService,
  RuntimeCrudService,
  type ContractFormOption,
  type MetadataDocument,
  type Row,
  type RuntimeCrudPage,
  type RuntimeResourceEntry,
  type RuntimeResourceMetadata
} from './index.ts'

const endpoint = (code: string, action: string) => `/runtime-crud/${encodeURIComponent(code)}/${action}`

/**
 * 契约表单元数据的 HTTP 实现。
 *
 * 只发一条 GET：字段来自 `lowcode_runtime_contract` 的 `route_config.properties`，
 * 由后端 `formOptionOf()` 投影成 Avue option。页面因此不再抄字段表 —— `id` /
 * 审计列 / 必填 / 长度 / 顺序都跟着契约走。
 */
@Single(ContractFormService)
export class HttpContractFormService extends ContractFormService {
  constructor(@inject(EDEN_CLIENT) private readonly request: RequestClient) {
    super()
  }

  formOption(modelCode: string) {
    return this.request.get<ContractFormOption>({
      url: '/system/contract/form-option',
      mode: 'api',
      params: { modelCode },
    })
  }
}

@Single(RuntimeCrudService)
export class HttpRuntimeCrudService extends RuntimeCrudService {
  constructor(@inject(EDEN_CLIENT) private readonly request: RequestClient) {
    super()
  }

  async listResources() {
    const result = await this.request.get<RuntimeResourceEntry[]>({ url: '/runtime-crud/resources', mode: 'api' })
    return Array.isArray(result) ? result : []
  }

  metadata(code: string) {
    return this.request.get<RuntimeResourceMetadata>({ url: endpoint(code, 'metadata'), mode: 'api' })
  }

  page(code: string, params: Record<string, unknown>) {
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

  /**
   * 登记里 `option.writePath` 指向的业务端点。
   *
   * 路径由 `controller.mjs` 的 `writePathOf()` 归一并替换 `{id}`；这里只按动词
   * 发请求，不再拼 URL。`DELETE` 的路径已经带了 `?id=`，不再另传 `params`。
   */
  async writeByPath(method: 'POST' | 'PUT' | 'DELETE', path: string, data?: Row) {
    if (method === 'DELETE') {
      await this.request.delete({ url: path, mode: 'api' })
      return
    }
    if (method === 'PUT') {
      await this.request.put({ url: path, mode: 'api', data })
      return
    }
    await this.request.post({ url: path, mode: 'api', data })
  }

  /**
   * 资源定义就存在 `runtime_resource` 这条资源里：读它走同一套 `page`，
   * 写它走同一套 `update`。不另开端点，源码图元沙箱因此只需要登记五条固定接口。
   */
  async definition(code: string) {
    const page = await this.page('runtime_resource', { code, pageNo: 1, pageSize: 1 })
    const row = page.list?.[0] as { code?: string; definition?: string } | undefined
    return row ?? {}
  }

  async saveDefinition(code: string, definition: MetadataDocument) {
    await this.update('runtime_resource', { code, definition: JSON.stringify(definition) })
  }
}
