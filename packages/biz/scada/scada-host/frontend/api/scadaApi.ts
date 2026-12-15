// 租户资产端点：图元库、画面、变量等共用同一组端点，宿主不再各自拼 URL。
// 传输层由容器注入（`EDEN_CLIENT`），页面与其它服务只拿 `ScadaHostApiService`。
import { inject, Single } from '@zjarlin/cordis-ext/shared'
import { EDEN_CLIENT, type RequestClient } from '@zjarlin/http/contract'
import type { ScadaResource } from '@zjarlin/scada-evaluator/assets.mjs'

export interface ScadaAssetState {
  assets: ScadaResource[]
}

export interface ScadaAssetChange {
  id: string
  assetId: string
  code: string
  name: string
  kind: string
  action: string
  revision: string
  operatorId: string | null
  changedAt: string
  digest?: string | null
  contentBytes?: number | null
  restorable: boolean
}

export interface ScadaArchivedAsset {
  id: string
  code: string
  name: string
  kind?: string
  revision: string
}

export interface ScadaAssetWrite {
  id?: string
  expectedRevision: string
  code: string
  name: string
  kind: string
  content: Record<string, unknown>
}

@Single()
export class ScadaHostApiService {
  constructor(@inject(EDEN_CLIENT) private readonly request: RequestClient) {}

  saveScadaAsset(data: ScadaAssetWrite) {
    return this.request.put<ScadaAssetState>({ url: '/iot/scada-asset/resource', data })
  }

  archiveScadaAsset(data: { id: string; expectedRevision: string }) {
    return this.request.post<ScadaAssetState>({ url: '/iot/scada-asset/delete-resource', data })
  }

  restoreScadaAsset(data: { id: string; expectedRevision: string }) {
    return this.request.post<ScadaAssetState>({ url: '/iot/scada-asset/restore-resource', data })
  }

  getArchivedScadaAssets(params: { kind?: string; pageNo: number; pageSize: number }) {
    return this.request.get<{ list: ScadaArchivedAsset[]; total: number | string }>({
      url: '/iot/scada-asset/archived',
      params
    })
  }

  getAssetChanges(params: { assetId: string; pageNo: number; pageSize: number }) {
    return this.request.get<{ list: ScadaAssetChange[]; total: number | string }>({
      url: '/iot/scada-asset/changes',
      params
    })
  }

  getAssetChange(assetId: string, changeId: string) {
    return this.request.get<ScadaResource & { assetId: string }>({
      url: `/iot/scada-asset/changes/${encodeURIComponent(changeId)}`,
      params: { assetId }
    })
  }

  /** 全局图元仅返回图元数组，不能当作完整租户资产状态覆盖。 */
  getGlobalSymbols() {
    return this.request.get<ScadaResource[]>({ url: '/iot/scada-asset/symbols' })
  }

  saveGlobalSymbol(data: ScadaAssetWrite) {
    return this.request.put<ScadaResource[]>({ url: '/iot/scada-asset/symbols', data })
  }

  archiveGlobalSymbol(data: { id: string; expectedRevision: string }) {
    return this.request.post<ScadaResource[]>({ url: '/iot/scada-asset/symbols/delete', data })
  }

  restoreGlobalSymbol(data: { id: string; expectedRevision: string }) {
    return this.request.post<ScadaResource[]>({ url: '/iot/scada-asset/symbols/restore', data })
  }

  getArchivedGlobalSymbols(params: { pageNo: number; pageSize: number }) {
    return this.request.get<{ list: ScadaArchivedAsset[]; total: number | string }>({
      url: '/iot/scada-asset/symbols/archived',
      params
    })
  }

  getGlobalSymbolChanges(params: { assetId: string; pageNo: number; pageSize: number }) {
    return this.request.get<{ list: ScadaAssetChange[]; total: number | string }>({
      url: '/iot/scada-asset/symbols/changes',
      params
    })
  }

  getGlobalSymbolChange(assetId: string, changeId: string) {
    return this.request.get<ScadaResource & { assetId: string }>({
      url: `/iot/scada-asset/symbols/changes/${encodeURIComponent(changeId)}`,
      params: { assetId }
    })
  }

  /**
   * `/agent/structured-output`：按已启用的智能体定义调用模型并校验 JSON Schema。
   *
   * CAD 识别复核用它而不是浏览器直连：Base URL 与 API Key 只存在于服务端，
   * 前端只提交「位号 + 名称 + 允许的 code」这种不含图纸几何的最小输入。
   */
  agentStructuredOutput(data: { agentCode: string; input: Record<string, unknown> }) {
    return this.request.post<Record<string, unknown>>({ url: '/agent/structured-output', data })
  }
}
