/**
 * 运行期 CRUD 的 HTTP 默认实现。
 *
 * 传输层从容器取（`HOST_REQUEST_CLIENT`），不 import `@zjarlin/http` 单例：
 * 应用壳与独立预览是两个宿主，各自绑一份请求客户端；页面因此完全不用知道
 * 请求是 axios、fetch 还是内存桩。
 *
 * 端点全部收在这里：`/runtime-crud` 前缀、`code` 的路径编码、主键走 query
 * 都是传输细节，页面与控制器只认「对哪个资源做什么」。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { HOST_REQUEST_CLIENT, type RequestClient } from '@zjarlin/http/contract'
import {
  ContractFormService,
  RuntimeCrudService,
  RuntimeRegistrationService,
  type ContractFormOption,
  type MetadataDocument,
  type RegistrableTable,
  type RegistrationDraft,
  type RegistrationRecord,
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
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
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
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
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

/**
 * 登记入口的 HTTP 默认实现。
 *
 * 与 {@link HttpRuntimeCrudService} 是两个类而不是一个：`RuntimeRegistrationService`
 * 的三条读端点**不需要**任何资源已经登记（它们回答的正是「该登记成什么」），
 * 而 CRUD 六个端点每一条都要先有一条登记。合成一个类会让「页面只对某个资源做事」
 * 这句话出现例外。
 *
 * `register` / `unregister` 反过来**故意**走 `runtime_resource` 那条普通资源的
 * CRUD：登记表自己就是一张登记过的表，于是权限位、列校验、删除语义都没有第二份实现。
 */
@Single(RuntimeRegistrationService)
export class HttpRuntimeRegistrationService extends RuntimeRegistrationService {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
    super()
  }

  async listTables() {
    const result = await this.request.get<{ tables?: RegistrableTable[] }>({
      url: '/runtime-crud/tables', mode: 'api',
    })
    return Array.isArray(result?.tables) ? result.tables : []
  }

  draft(table: string, options: { code?: string } = {}) {
    const params: Record<string, unknown> = { table }
    if (options.code !== undefined && options.code.length > 0) params.code = options.code
    return this.request.get<RegistrationDraft>({
      url: '/runtime-crud/registration/draft', mode: 'api', params,
    })
  }

  async register(code: string, definition: MetadataDocument) {
    await this.request.post({
      url: '/runtime-crud/runtime_resource/create',
      mode: 'api',
      // `definition` 列是 `text`：登记表存的是 JSON **原文**，不是 JSON 值。
      data: { code, definition: JSON.stringify(definition) },
    })
  }

  async unregister(code: string) {
    await this.request.delete({
      url: '/runtime-crud/runtime_resource/delete', mode: 'api', params: { id: code },
    })
  }

  /**
   * 读一条已有登记。
   *
   * 走 `page` 按 `code` 过滤而不是 `/get`：`/runtime-crud` 只有八条端点，其中
   * **没有** `/get`（那是契约 CRUD 的端点，不是运行期 CRUD 的）。数据页的
   * `HttpRuntimeCrudService.definition()` 用的也是这条 —— 两处必须同形，
   * 否则「数据页能读到的登记、登记页读不到」会变成一个新的谜。
   */
  async definition(code: string) {
    const page = await this.request.get<{ list?: RegistrationRecord[] }>({
      url: '/runtime-crud/runtime_resource/page', mode: 'api', params: { code, pageNo: 1, pageSize: 1 },
    })
    const row = Array.isArray(page?.list) ? page.list[0] : undefined
    return row ?? {}
  }

  /**
   * 把改过的 definition 写回。
   *
   * 键名是 `code` 而不是 `id`：`runtime_resource` 的登记里 `id: "code"`，
   * 而 `update()` 是**按登记的主键名**取值（`input[resource.id]`）——
   * 写成 `{ id: code }` 会得到 400「缺少主键」，而那句报错不会告诉你是键名错了。
   */
  async saveDefinition(code: string, definition: MetadataDocument) {
    await this.request.put({
      url: '/runtime-crud/runtime_resource/update',
      mode: 'api',
      data: { code, definition: JSON.stringify(definition) },
    })
  }
}
