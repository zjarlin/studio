import { canvasRequest, type CanvasRequestOptions } from './http'
import type { ScadaResource } from '@zjarlin/scada-evaluator/assets.mjs'

const request = {
  get: <T = unknown>(option: CanvasRequestOptions) => canvasRequest().get<T>(option),
  post: <T = unknown>(option: CanvasRequestOptions) => canvasRequest().post<T>(option),
  put: <T = unknown>(option: CanvasRequestOptions) => canvasRequest().put<T>(option)
}

/* ------------------------------------------------------------------ *
 * 租户资产（SCADA 资源）                                                *
 * 图元库、画面、变量等共用同一组端点，宿主不再各自拼 URL。              *
 * ------------------------------------------------------------------ */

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

export const saveScadaAsset = (data: ScadaAssetWrite) =>
  request.put<ScadaAssetState>({ url: '/iot/scada-asset/resource', data })

export const archiveScadaAsset = (data: { id: string; expectedRevision: string }) =>
  request.post<ScadaAssetState>({ url: '/iot/scada-asset/delete-resource', data })

export const restoreScadaAsset = (data: { id: string; expectedRevision: string }) =>
  request.post<ScadaAssetState>({ url: '/iot/scada-asset/restore-resource', data })

export const getArchivedScadaAssets = (params: {
  kind?: string
  pageNo: number
  pageSize: number
}) =>
  request.get<{ list: ScadaArchivedAsset[]; total: number | string }>({
    url: '/iot/scada-asset/archived',
    params
  })

export const getAssetChanges = (params: {
  assetId: string
  pageNo: number
  pageSize: number
}) =>
  request.get<{ list: ScadaAssetChange[]; total: number | string }>({
    url: '/iot/scada-asset/changes',
    params
  })

export const getAssetChange = (assetId: string, changeId: string) =>
  request.get<ScadaResource & { assetId: string }>({
    url: `/iot/scada-asset/changes/${encodeURIComponent(changeId)}`,
    params: { assetId }
  })

/** 全局图元仅返回图元数组，不能当作完整租户资产状态覆盖。 */
export const getGlobalSymbols = () =>
  request.get<ScadaResource[]>({ url: '/iot/scada-asset/symbols' })
export const saveGlobalSymbol = (data: ScadaAssetWrite) =>
  request.put<ScadaResource[]>({ url: '/iot/scada-asset/symbols', data })
export const archiveGlobalSymbol = (data: { id: string; expectedRevision: string }) =>
  request.post<ScadaResource[]>({ url: '/iot/scada-asset/symbols/delete', data })
export const restoreGlobalSymbol = (data: { id: string; expectedRevision: string }) =>
  request.post<ScadaResource[]>({ url: '/iot/scada-asset/symbols/restore', data })
export const getArchivedGlobalSymbols = (params: { pageNo: number; pageSize: number }) =>
  request.get<{ list: ScadaArchivedAsset[]; total: number | string }>({
    url: '/iot/scada-asset/symbols/archived', params
  })
export const getGlobalSymbolChanges: typeof getAssetChanges = (params) =>
  request.get({ url: '/iot/scada-asset/symbols/changes', params })
export const getGlobalSymbolChange: typeof getAssetChange = (assetId, changeId) =>
  request.get({ url: `/iot/scada-asset/symbols/changes/${encodeURIComponent(changeId)}`, params: { assetId } })
