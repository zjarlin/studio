import { canvasRequest, type CanvasRequestOptions } from './http'
import type { ScadaResource } from '../runtime/assets.mjs'
import type {
  PageResult,
  ScadaFlow,
  ScadaFlowDocument,
  ScadaFlowListItem,
  ScadaRunLog,
  ScadaScreen,
  ScadaScreenDocument,
  ScadaScreenListItem,
  ScadaVariable
} from '../types/scada'

const request = {
  get: <T = unknown>(option: CanvasRequestOptions) => canvasRequest().get<T>(option),
  post: <T = unknown>(option: CanvasRequestOptions) => canvasRequest().post<T>(option),
  put: <T = unknown>(option: CanvasRequestOptions) => canvasRequest().put<T>(option),
  delete: <T = unknown>(option: CanvasRequestOptions) => canvasRequest().delete<T>(option)
}

export const getScreenPage = (params: { projectKey?: string; pageNo: number; pageSize: number }) =>
  request.get<PageResult<ScadaScreenListItem>>({ url: '/scada/screens', params })

export const getScreen = (screenKey: string) =>
  request.get<ScadaScreen>({ url: `/scada/screens/${screenKey}` })

export const saveScreen = (
  screenKey: string,
  projectKey: string,
  data: {
    expectedRevision?: number
    name: string
    width: number
    height: number
    background: string
    document: ScadaScreenDocument
  }
) => request.put<ScadaScreen>({ url: `/scada/screens/${screenKey}`, params: { projectKey }, data })

export const deleteScreen = (screenKey: string) =>
  request.delete({ url: `/scada/screens/${screenKey}` })

export const getFlowPage = (params: { projectKey?: string; pageNo: number; pageSize: number }) =>
  request.get<PageResult<ScadaFlowListItem>>({ url: '/scada/flows', params })

export const getFlow = (flowKey: string) =>
  request.get<ScadaFlow>({ url: `/scada/flows/${flowKey}` })

export const saveFlow = (
  flowKey: string,
  projectKey: string,
  data: {
    expectedRevision?: number
    name: string
    enabled: boolean
    document: ScadaFlowDocument
  }
) => request.put<ScadaFlow>({ url: `/scada/flows/${flowKey}`, params: { projectKey }, data })

export const deleteFlow = (flowKey: string) =>
  request.delete({ url: `/scada/flows/${flowKey}` })

export const runFlow = (flowKey: string, input: Record<string, unknown> = {}) =>
  request.post({ url: `/scada/flows/${flowKey}/run`, data: { input } })

export const getVariables = (projectKey: string) =>
  request.get<ScadaVariable[]>({ url: `/scada/projects/${projectKey}/variables` })

export const writeVariable = (projectKey: string, variableKey: string, value: unknown, quality = 'GOOD') =>
  request.put<ScadaVariable>({
    url: `/scada/projects/${projectKey}/variables/${variableKey}`,
    data: { value, quality }
  })

export const getRunLogs = (projectKey: string, limit = 100) =>
  request.get<ScadaRunLog[]>({ url: `/scada/projects/${projectKey}/logs`, params: { limit } })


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
