/**
 * 运行态功能包的 HTTP 默认实现。
 *
 * 传输层从容器取（`HOST_REQUEST_CLIENT`），不 import `@ui-kit/http` 单例：
 * 应用壳与独立预览是两个宿主，各自绑一份请求客户端；页面因此完全不用知道
 * 请求是 axios、fetch 还是内存桩。
 *
 * 两个服务分别对应两块界面关注点：
 *   * `ScadaRuntimeService` —— 运行期数据面（运行控制、历史、设备下拉/点位、画面动作）；
 *   * `ScadaAssetService` —— 资产写库（回收站、变更版本、变量点表、函数试算）。
 * 它们共用一个前缀，但一个读运行态、一个改资产，失败语义不同，所以不合并。
 */
import { inject, Single } from '@zjarlin/cordis-ext/frontend'
import { HOST_REQUEST_CLIENT, type RequestClient } from '@zjarlin/ui-kit/shared/http'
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
  type PageDataSourceKind,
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
} from '../shared/index.ts'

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

  /** 产品与设备共用一套 CRUD 端点，只有资源段不同。 */
  private path(kind: PageDataSourceKind) {
    return `/iot/${kind}`
  }

  page(kind: PageDataSourceKind, params: Record<string, unknown>) {
    return this.request.get({ url: `${this.path(kind)}/page`, params })
  }

  categories(kind: PageDataSourceKind) {
    return this.request.get<unknown[]>({ url: `/iot/${kind}-category/tree` })
  }

  create(kind: PageDataSourceKind, data: Record<string, unknown>) {
    return this.request.post({ url: `${this.path(kind)}/create`, data })
  }

  update(kind: PageDataSourceKind, data: Record<string, unknown>) {
    return this.request.put({ url: `${this.path(kind)}/update`, data })
  }

  async remove(kind: PageDataSourceKind, id: string | number) {
    await this.request.delete({ url: `${this.path(kind)}/delete`, params: { id } })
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
