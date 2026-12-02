/**
 * 规则引擎与数据桥梁的 HTTP 默认实现。
 *
 * 传输层由宿主绑定到 `HOST_REQUEST_CLIENT`：应用壳用 axios/fetch，预览壳用空桩，
 * 页面只通过 `useService` 拿服务，不认传输也不认 URL 之外的任何东西。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { HOST_REQUEST_CLIENT, type RequestClient } from '@zjarlin/http/contract'
import type { EntityId, PageResult } from '@zjarlin/ui-foundation/types'
import {
  DataBridgeService,
  RuleEngineService,
  type DataBridgeVO,
  type RuleCompileResult,
  type RuleDraft,
  type RuleDsl,
  type RuleExecution,
  type RuleFactCatalog,
  type RuleLifecycleState,
  type RuleRunResult,
  type RuleSimulation,
  type RuleVersion
} from './index.ts'

@Single(RuleEngineService)
export class HttpRuleEngineService extends RuleEngineService {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
    super()
  }

  catalog() {
    return this.request.get<RuleFactCatalog>({ url: '/iot/general-rule-engine/catalog' })
  }

  async page(params: { pageNo: number; pageSize: number; keyword?: string; status?: RuleLifecycleState }) {
    const page = await this.request.get<PageResult<RuleDraft>>({
      url: '/iot/general-rule-engine/page',
      params
    })
    return { list: page.list ?? [], total: Number(page.total ?? 0) }
  }

  get(id: EntityId) {
    return this.request.get<RuleDraft>({ url: '/iot/general-rule-engine/get', params: { id } })
  }

  create(dsl: RuleDsl) {
    return this.request.post<RuleDraft>({ url: '/iot/general-rule-engine/create', data: { dsl } })
  }

  update(id: EntityId, dsl: RuleDsl, expectedVersion: number) {
    return this.request.put<RuleDraft>({
      url: '/iot/general-rule-engine/update',
      params: { id },
      data: { dsl, expectedVersion }
    })
  }

  validate(id: EntityId) {
    return this.request.post<RuleCompileResult>({ url: '/iot/general-rule-engine/validate', params: { id } })
  }

  validateDraft(dsl: RuleDsl) {
    return this.request.post<RuleCompileResult>({ url: '/iot/general-rule-engine/validate', data: { dsl } })
  }

  simulate(data: { dsl?: RuleDsl; ruleId?: EntityId; from: string; to: string; limit?: number }) {
    return this.request.post<RuleSimulation>({ url: '/iot/general-rule-engine/simulate', data })
  }

  run(input: {
    versionId: EntityId
    mode: 'MANUAL' | 'SCHEDULE'
    from?: string
    to?: string
    limit?: number
  }) {
    return this.request.post<RuleRunResult>({
      url: '/iot/general-rule-engine/run',
      params: {
        versionId: input.versionId,
        mode: input.mode,
        from: input.from ?? '',
        to: input.to ?? '',
        ...(input.limit === undefined ? {} : { limit: input.limit })
      }
    })
  }

  publish(id: EntityId, expectedVersion: number) {
    return this.request.post<RuleVersion>({
      url: '/iot/general-rule-engine/publish',
      params: { id, expectedVersion }
    })
  }

  enable(id: EntityId) {
    return this.request.post<RuleDraft>({ url: '/iot/general-rule-engine/enable', params: { id } })
  }

  disable(id: EntityId) {
    return this.request.post<RuleDraft>({ url: '/iot/general-rule-engine/disable', params: { id } })
  }

  delete(id: EntityId) {
    return this.request.delete<boolean>({ url: '/iot/general-rule-engine/delete', params: { id } })
  }

  versions(id: EntityId) {
    return this.request.get<RuleVersion[]>({ url: '/iot/general-rule-engine/versions', params: { id } })
  }

  executions(id: EntityId, limit = 100) {
    return this.request.get<RuleExecution[]>({
      url: '/iot/general-rule-engine/executions',
      params: { id, limit }
    })
  }
}

@Single(DataBridgeService)
export class HttpDataBridgeService extends DataBridgeService {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
    super()
  }

  async getDataBridgePage(params: Record<string, unknown>) {
    const page = await this.request.get<PageResult<DataBridgeVO>>({ url: '/iot/data-bridge/page', params })
    return { list: page.list ?? [], total: Number(page.total ?? 0) }
  }

  getDataBridge(id: number) {
    return this.request.get<DataBridgeVO>({ url: '/iot/data-bridge/get', params: { id } })
  }

  createDataBridge(data: DataBridgeVO) {
    return this.request.post({ url: '/iot/data-bridge/create', data })
  }

  updateDataBridge(data: DataBridgeVO) {
    return this.request.put({ url: '/iot/data-bridge/update', data })
  }

  deleteDataBridge(id: number) {
    return this.request.delete({ url: '/iot/data-bridge/delete', params: { id } })
  }

  exportDataBridge(params: Record<string, unknown>) {
    return this.request.download<Blob>({ url: '/iot/data-bridge/export-excel', params })
  }
}
