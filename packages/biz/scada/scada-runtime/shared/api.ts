/**
 * 运行态功能包的 HTTP 默认实现。
 *
 * 传输层从容器取（`HOST_REQUEST_CLIENT`），不 import `@zjarlin/http` 单例：
 * 应用壳与独立预览是两个宿主，各自绑一份请求客户端；页面因此完全不用知道
 * 请求是 axios、fetch 还是内存桩。
 *
 * 两个服务分别对应两块界面关注点：
 *   * `ScadaRuntimeService` —— 运行期数据面（运行控制、历史、设备下拉/点位、画面动作）；
 *   * `ScadaAssetService` —— 资产写库（回收站、变更版本、变量点表、函数试算）。
 * 它们共用一个前缀，但一个读运行态、一个改资产，失败语义不同，所以不合并。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { HOST_REQUEST_CLIENT, type RequestClient } from '@zjarlin/http/contract'
import {
  ScadaAssetService,
  ScadaPageDataService,
  ScadaRuntimeService,
  type ArchivedAssetPage,
  type AssetVersionView,
  type DataBindingPorts,
  type DeviceOptionView,
  type DevicePointView,
  type DrawingObservation,
  type PageDataSource,
  type ResourceMetadataView,
  type ResourceOptionView,
  type ResourceRowPage,
  type ResourcePreviewResult,
  type ScadaActionOutcome,
  type ScadaAssetKind,
  type ScadaAssetStateView,
  type ScadaResource,
  type ScadaResourceInput,
  type VariableHistoryPage,
  type VariableHistoryQuery,
  type VariableRuntime,
  type VariableRuntimeWrite,
  type VariableTablePlan,
  type VariableTablePlanInput,
  type VariableTableSaveInput
} from './index.ts'
import { pageSourceEndpoint, pageSourceWritePath } from './page-source.mjs'

/** 变量与函数共用一套点表端点，只有最后一段按类型区分。 */
const TABLE_PATH: Record<'VARIABLE' | 'FUNCTION', string> = {
  VARIABLE: '/iot/scada-asset/variable-table',
  FUNCTION: '/iot/scada-asset/function-table'
}

/** 资源端点：列表与元数据都按 `code` 编码进路径。 */
const resourceBase = (code: string) => `/runtime-crud/${encodeURIComponent(code)}`

@Single(ScadaRuntimeService)
export class HttpScadaRuntimeService extends ScadaRuntimeService {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
    super()
  }

  bindingPorts(): DataBindingPorts {
    return {
      resourceMetadata: (code) => this.resourceMetadata(code),
      resourcePage: (code, params) => this.resourcePage(code, params),
      deviceHistoryPage: (params) =>
        this.request.get({ url: '/iot/device/assembly/history-page', params, timeout: 10000 })
    }
  }

  resourceMetadata(code: string) {
    return this.request.get<ResourceMetadataView>({ url: `${resourceBase(code)}/metadata`, mode: 'api' })
  }

  resourcePage(code: string, params: Record<string, unknown>) {
    return this.request.get<ResourceRowPage>({ url: `${resourceBase(code)}/page`, params, mode: 'api' })
  }

  runtime() {
    return this.request.get<VariableRuntime>({ url: '/iot/scada-asset/runtime' })
  }

  saveRuntime(input: VariableRuntimeWrite) {
    return this.request.put<VariableRuntime>({ url: '/iot/scada-asset/runtime', data: input })
  }

  history(query: VariableHistoryQuery) {
    return this.request.get<VariableHistoryPage>({ url: '/iot/scada-asset/history', params: query })
  }

  async resources() {
    const list = await this.request.get<ResourceOptionView[]>({ url: '/runtime-crud/resources' })
    return list.map((entry) => ({ code: entry.code, label: entry.label }))
  }

  devices(keyword?: string) {
    return this.request
      .get<{ list: DeviceOptionView[] }>({
        url: '/iot/device/page',
        params: {
          pageNo: 1,
          pageSize: 50,
          deviceName: keyword || undefined
        }
      })
      .then((result) => result.list ?? [])
  }

  devicePoints(id: string) {
    return this.request
      .get<{ configuration: { properties: DevicePointView[] } }>({
        url: '/iot/device/assembly',
        params: { id }
      })
      .then((result) => result.configuration.properties ?? [])
  }

  latestObservations(id: string) {
    return this.request.get<DrawingObservation[]>({
      url: '/iot/device/assembly/latest',
      params: { id },
      timeout: 10000
    })
  }

  action(payload: Record<string, unknown>) {
    return this.request.post<ScadaActionOutcome>({ url: '/iot/scada-asset/actions', data: payload })
  }
}

@Single(ScadaPageDataService)
export class HttpScadaPageDataService extends ScadaPageDataService {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
    super()
  }

  /**
   * 端点形状只有一份规则：`shared/page-source.mjs` 的 `pageSourceEndpoint()`。
   *
   * 早先这里用 `source === 'device' ? 'device' : 'product'` 收窄来源，导致除产品/设备
   * 之外的任何页面都打不出正确的请求；现在 `product` / `device` 仍走 `iot-*` 专用端点，
   * 其余标识按 `runtime-crud/<code>` 发，新增一个可编排的页面不再需要改这个类。
   */
  page(kind: PageDataSource, params: Record<string, unknown>) {
    return this.request.get({ url: pageSourceEndpoint(kind).page, params })
  }

  async categories(kind: PageDataSource) {
    const url = pageSourceEndpoint(kind).categories
    // 通用资源没有分类维度：返回空数组，不打一个必然 404 的请求。
    if (!url) return []
    return this.request.get<unknown[]>({ url })
  }

  /**
   * 通用资源的列/表单定义。
   *
   * 只有 `runtime-crud/<code>` 有这条端点（`/runtime-crud/{code}/metadata`）；
   * `iot-*` 的字段在 `page-widgets.mjs` 里内置，返回 `undefined` 让调用方走内置来源。
   * 失败**不抛**：一张画布上某个节点的来源暂时不可读（权限刚被收回、登记被删）
   * 不应该让整张画面白屏 —— 退回「没有元数据」由控件按手写配置或内置来源渲染。
   */
  async metadata(kind: PageDataSource) {
    const endpoint = pageSourceEndpoint(kind)
    if (endpoint.kind !== 'resource') {
      return undefined
    }
    try {
      return await this.request.get<ResourceMetadataView>({ url: endpoint.metadata })
    } catch {
      return undefined
    }
  }

  /**
   * 写入三个动作：资产的 `writePath` 优先，未声明才走 `runtime-crud/<code>`。
   *
   * **读走登记、写走业务端点**是刻意的分工：通用资源能直接写的只有「裸表」，
   * 而 `/system/user`（要算密码摘要）、`/system/dept`（要维护 `leaf_flag`）、
   * `/system/tenant`（连带六张表）这类表的写侧带着不变量，`runtime-crud` 直接写会
   * 绕过去 —— 症状是「从画布上改了一下，叶子标记就不对了」。让资产把写路径指到
   * 已存在的业务端点，登记表就不用多一种写语义，`runtime-crud` 的契约一个字不改。
   */
  create(kind: PageDataSource, data: Record<string, unknown>, config?: Record<string, unknown>) {
    const target = pageSourceWritePath(config, 'create')
    if (target === undefined) {
      return this.request.post({ url: pageSourceEndpoint(kind).create, data })
    }
    return this.send(target, data)
  }

  update(kind: PageDataSource, data: Record<string, unknown>, config?: Record<string, unknown>) {
    const target = pageSourceWritePath(config, 'update')
    if (target === undefined) {
      return this.request.put({ url: pageSourceEndpoint(kind).update, data })
    }
    return this.send(target, data)
  }

  async remove(kind: PageDataSource, id: string | number, config?: Record<string, unknown>) {
    const target = pageSourceWritePath(config, 'remove', id)
    if (target === undefined) {
      await this.request.delete({ url: pageSourceEndpoint(kind).remove, params: { id } })
      return
    }
    await this.send(target, undefined)
  }

  /** 按声明的动词发一次写请求：路径里已经带了 `?id=` 的参数，不再另发 params。 */
  private send(target: { path: string; method: string }, data: Record<string, unknown> | undefined) {
    if (target.method === 'DELETE') {
      return this.request.delete({ url: target.path })
    }
    if (target.method === 'PUT') {
      return this.request.put({ url: target.path, data })
    }
    return this.request.post({ url: target.path, data })
  }
}

@Single(ScadaAssetService)
export class HttpScadaAssetService extends ScadaAssetService {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
    super()
  }

  archived(kind: ScadaAssetKind, pageNo: number, pageSize: number) {
    return this.request.get<ArchivedAssetPage>({
      url: '/iot/scada-asset/archived',
      params: { kind, pageNo, pageSize }
    })
  }

  restore(id: string, expectedRevision: string) {
    return this.request.post<ScadaAssetStateView>({
      url: '/iot/scada-asset/restore-resource',
      data: { id, expectedRevision }
    })
  }

  version(changeId: string, assetId: string) {
    return this.request.get<AssetVersionView>({
      url: `/iot/scada-asset/changes/${encodeURIComponent(changeId)}`,
      params: { assetId }
    })
  }

  async variableTable(kind: 'VARIABLE' | 'FUNCTION') {
    const result = await this.request.get<{ text?: string }>({ url: TABLE_PATH[kind] })
    return result.text ?? ''
  }

  planVariableTable(kind: 'VARIABLE' | 'FUNCTION', input: VariableTablePlanInput) {
    return this.request.post<VariableTablePlan>({ url: TABLE_PATH[kind], data: input })
  }

  async saveVariableTable(kind: 'VARIABLE' | 'FUNCTION', input: VariableTableSaveInput) {
    const state = await this.request.put<{ assets?: ScadaResource[] }>({
      url: TABLE_PATH[kind],
      data: input
    })
    return { assets: state.assets ?? [] } satisfies ScadaAssetStateView
  }

  preview(resource: ScadaResourceInput, args: (number | string | boolean)[]) {
    return this.request.post<ResourcePreviewResult>({
      url: '/iot/scada-asset/preview',
      data: { resource, arguments: args }
    })
  }
}
