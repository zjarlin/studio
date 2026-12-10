/**
 * IoT 装配功能包的 HTTP 默认实现。
 *
 * 传输层从容器取（`HOST_REQUEST_CLIENT`），不 import `@zjarlin/http` 单例：
 * 应用壳与独立预览是两个宿主，各自绑一份请求客户端；页面因此完全不用知道
 * 请求是 axios、fetch 还是内存桩。
 *
 * 三个服务分别对应三块前端关注点：
 *   * `IotAssemblyService` —— 装配工作台（视图/保存/采集/历史/操作）；
 *   * `IotComponentLibraryService` —— 租户级组件库与物模型版本；
 *   * `IotIngestionService` —— 协议接入（连接绑定、点位绑定、报文预览）。
 * 它们共用一个 `target` 形状，但前缀不同，所以不合并成一个胖服务。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { HOST_REQUEST_CLIENT, type RequestClient } from '@zjarlin/http/contract'
import type { DeviceEventTypeBrowseOptions, DeviceEventTypeNode } from '@zjarlin/device-client-ts/shared'
import {
  IotAssemblyService,
  IotComponentLibraryService,
  IotIngestionService,
  type AssemblyConfiguration,
  type AssemblyEventView,
  type AssemblyHistoryPage,
  type AssemblyHistoryQuery,
  type AssemblyModelQuery,
  type AssemblyOperationInput,
  type AssemblyOverviewView,
  type AssemblyTarget,
  type AssemblyView,
  type Capability,
  type CertificateUploadInput,
  type CertificateUploadResult,
  type ComponentDefinition,
  type ConnectionConfiguration,
  type ConnectionStatusView,
  type DriverDescriptor,
  type IngestionBindingKind,
  type IngestionBootstrap,
  type IngestionPreviewInput,
  type IngestionPreviewMode,
  type JsonSchema,
  type ModelDocument,
  type Observation,
  type OperationRecord,
  type DeviceOptionView,
  type ProductOptionView,
  type PropertySample,
  type SavedId
} from './assembly.ts'

/** 装配前缀：产品与设备共用一套端点，只是 `kind` 段不同。 */
const prefixOf = (target: AssemblyTarget) => `/iot/${target.kind}/assembly`

/** 绑定前缀：现场连接与点位绑定分属两个后端资源。 */
const bindingPath = (kind: IngestionBindingKind) =>
  kind === 'connection' ? '/iot/driver-binding' : '/iot/thing-binding'

@Single(IotAssemblyService)
export class HttpIotAssemblyService extends IotAssemblyService {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
    super()
  }

  async load(target: AssemblyTarget) {
    const prefix = prefixOf(target)
    const id = target.id
    const [assembly, models, capabilities] = await Promise.all([
      this.request.get<AssemblyView>({ url: prefix, params: { id } }),
      this.request.get<ModelDocument[]>({ url: `${prefix}/models`, params: { id } }),
      this.request.get<{ drivers: DriverDescriptor[] }>({ url: `${prefix}/capabilities`, params: { id } })
    ])
    return { assembly, models, drivers: capabilities.drivers }
  }

  save(target: AssemblyTarget, configuration: AssemblyConfiguration, enabled: boolean) {
    return this.request.put<AssemblyView>({
      url: prefixOf(target),
      params: { id: target.id },
      data: { ...configuration, enabled }
    })
  }

  stop(target: AssemblyTarget) {
    return this.request.post<AssemblyView>({ url: `${prefixOf(target)}/stop`, params: { id: target.id } })
  }

  applyProduct(target: AssemblyTarget, productId: string, expectedRevision?: string) {
    return this.request.post<AssemblyView>({
      url: `${prefixOf(target)}/apply-product`,
      params: { id: target.id },
      data: { productId, expectedRevision }
    })
  }

  describe(target: AssemblyTarget) {
    return this.request.download<Blob>({ url: `${prefixOf(target)}/description`, params: { id: target.id } })
  }

  async effectiveModel(target: AssemblyTarget) {
    const result = await this.request.get<{ document: string }>({
      url: `${prefixOf(target)}/effective-model`,
      params: { id: target.id }
    })
    return result.document
  }

  listModels(target: AssemblyTarget, query: AssemblyModelQuery = {}) {
    return this.request.get<ModelDocument[]>({
      url: `${prefixOf(target)}/models`,
      params: { id: target.id, ...query }
    })
  }

  publishModel(target: AssemblyTarget, key: string, document: string) {
    return this.request.post<ModelDocument>({
      url: `${prefixOf(target)}/models`,
      params: { id: target.id },
      data: { key, document }
    })
  }

  async removeModel(target: AssemblyTarget, id: string) {
    await this.request.delete({
      url: `${prefixOf(target)}/models/${encodeURIComponent(id)}`,
      params: { id: target.id }
    })
  }

  listConnections(target: AssemblyTarget) {
    return this.request.get<ConnectionConfiguration[]>({
      url: `${prefixOf(target)}/connections`,
      params: { id: target.id }
    })
  }

  browseEventTypes(
    target: AssemblyTarget,
    connectionId: string,
    options: DeviceEventTypeBrowseOptions = {},
  ) {
    return this.request.get<DeviceEventTypeNode>({
      url: `${prefixOf(target)}/event-types`,
      params: { id: target.id, connectionId, ...options }
    })
  }

  readPoints(target: AssemblyTarget, component?: string) {
    return this.request.post<PropertySample[]>({
      url: `${prefixOf(target)}/read`,
      params: { id: target.id, ...(component ? { component } : {}) }
    })
  }

  latest(target: AssemblyTarget) {
    return this.request.get<Observation[]>({ url: `${prefixOf(target)}/latest`, params: { id: target.id } })
  }

  status(target: AssemblyTarget) {
    return this.request.get<ConnectionStatusView[]>({ url: `${prefixOf(target)}/status`, params: { id: target.id } })
  }

  overview(ids: readonly string[]) {
    if (ids.length === 0) return Promise.resolve([] as AssemblyOverviewView[])
    return this.request.get<AssemblyOverviewView[]>({
      url: '/iot/device/assembly-overview',
      params: { ids: ids.join(',') },
    })
  }

  operations(target: AssemblyTarget) {
    return this.request.get<OperationRecord[]>({
      url: `${prefixOf(target)}/operations`,
      params: { id: target.id }
    })
  }

  events(target: AssemblyTarget, after?: string) {
    return this.request.get<AssemblyEventView[]>({
      url: `${prefixOf(target)}/events`,
      params: { id: target.id, ...(after ? { after } : {}) }
    })
  }

  history(target: AssemblyTarget, query: AssemblyHistoryQuery) {
    return this.request.get<AssemblyHistoryPage>({
      url: `${prefixOf(target)}/history-page`,
      params: { id: target.id, ...query }
    })
  }

  write(target: AssemblyTarget, input: AssemblyOperationInput) {
    return this.request.post<OperationRecord>({
      url: `${prefixOf(target)}/write`,
      params: { id: target.id },
      data: input
    })
  }

  invoke(target: AssemblyTarget, input: AssemblyOperationInput) {
    return this.request.post<OperationRecord>({
      url: `${prefixOf(target)}/invoke`,
      params: { id: target.id },
      data: input
    })
  }

  /**
   * 可选装配来源：按关键词在服务端过滤，一次取一页。
   *
   * 与机型下拉同一口径（100 条一页）：来源设备是给人挑的，不是给程序遍历的；
   * 要更多就继续敲关键词，比把整张表灌进 `el-select` 更快也更省。
   */
  async deviceOptions(keyword?: string) {
    const trimmed = keyword?.trim() ?? ''
    const page = await this.request.get<{ list: DeviceOptionView[] }>({
      url: '/iot/device/page',
      params: {
        pageNo: 1,
        pageSize: 100,
        ...(trimmed.length > 0 ? { deviceName: trimmed } : {})
      }
    })
    return (page.list ?? []).map((item) => ({
      id: String(item.id),
      name: String(item.name ?? item.id),
      serialNumber: item.serialNumber ?? null
    }))
  }

  /** 只读一份装配视图：拷贝的来源可能不是当前页面正在编辑的设备。 */
  loadAssembly(target: AssemblyTarget) {
    return this.request.get<AssemblyView>({ url: prefixOf(target), params: { id: target.id } })
  }

  async productOptions() {
    const page = await this.request.get<{ list: ProductOptionView[] }>({
      url: '/iot/product/page',
      params: { pageNo: 1, pageSize: 100 }
    })
    return page.list ?? []
  }

  uploadCertificate(input: CertificateUploadInput) {
    const data = new FormData()
    data.append('file', input.file)
    return this.request.upload<CertificateUploadResult>({
      url: '/iot/opcua/certificates/upload',
      params: { kind: input.kind },
      data,
      signal: input.signal
    })
  }
}

@Single(IotComponentLibraryService)
export class HttpIotComponentLibraryService extends IotComponentLibraryService {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
    super()
  }

  list(keyword?: string) {
    return this.request.get<ComponentDefinition[]>({ url: '/iot/component', params: { keyword } })
  }

  async drivers() {
    const relation = await this.request.get<{ drivers: DriverDescriptor[] }>({ url: '/iot/component/protocols' })
    return relation.drivers
  }

  models(query: { keyword?: string } = {}) {
    return this.request.get<ModelDocument[]>({
      url: '/iot/component/models',
      params: query.keyword?.trim() ? { keyword: query.keyword.trim() } : {}
    })
  }

  model(id: string) {
    return this.request.get<ModelDocument>({ url: `/iot/component/models/${encodeURIComponent(id)}` })
  }

  publishModel(key: string, document: string) {
    return this.request.post<ModelDocument>({ url: '/iot/component/models', data: { key, document } })
  }

  save(definition: ComponentDefinition) {
    return this.request.post<ComponentDefinition>({
      url: '/iot/component',
      data: {
        id: definition.id,
        title: definition.title,
        modelId: definition.modelId,
        protocol: definition.protocol
      }
    })
  }

  async remove(id: string) {
    await this.request.delete({ url: `/iot/component/${encodeURIComponent(id)}` })
  }
}

@Single(IotIngestionService)
export class HttpIotIngestionService extends IotIngestionService {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
    super()
  }

  listCapabilities() {
    return this.request.get<Capability[]>({ url: '/iot/driver/capabilities' })
  }

  async bootstrap(target: AssemblyTarget): Promise<IngestionBootstrap> {
    const id = target.id
    const [assembly, connections, things, connectionSchema, bindingSchema] = await Promise.all([
      this.request.get<AssemblyView>({ url: `/iot/${target.kind}/assembly`, params: { id } }),
      this.request.get<{ list: IngestionBootstrap['connections'] }>({
        url: '/iot/driver-binding/page',
        params: { pageNo: 1, pageSize: 500, ownerNodeId: id }
      }),
      this.request.get<{ list: IngestionBootstrap['things'] }>({
        url: '/iot/thing-binding/page',
        params: { pageNo: 1, pageSize: 500, ownerNodeId: id }
      }),
      this.request.get<JsonSchema>({ url: '/iot/ingestion/connection-schema' }),
      this.request.get<JsonSchema>({ url: '/iot/ingestion/binding-schema' })
    ])
    return {
      assembly,
      connections: connections.list ?? [],
      things: things.list ?? [],
      connectionSchema,
      bindingSchema
    }
  }

  createBinding(kind: IngestionBindingKind, payload: Record<string, unknown>) {
    return this.request.post<SavedId>({ url: `${bindingPath(kind)}/create`, data: payload })
  }

  async updateBinding(kind: IngestionBindingKind, payload: Record<string, unknown>) {
    await this.request.put({ url: `${bindingPath(kind)}/update`, data: payload })
  }

  async deleteBinding(kind: IngestionBindingKind, id: string | number) {
    await this.request.delete({ url: `${bindingPath(kind)}/delete`, params: { id } })
  }

  preview(mode: IngestionPreviewMode, input: IngestionPreviewInput) {
    return this.request.post<unknown>({ url: `/iot/ingestion/${mode}-preview`, data: input })
  }
}
