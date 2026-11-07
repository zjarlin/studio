import { canvasRequest, type CanvasRequestOptions } from './http'
import type { ScadaResource } from '../runtime/assets.mjs'
import type {
  PageResult,
  ScadaFlow,
  ScadaFlowDocument,
  ScadaFlowListItem,
  ScadaProject,
  ScadaProjectListItem,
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

export const getProjectPage = (params: { pageNo: number; pageSize: number }) =>
  request.get<PageResult<ScadaProjectListItem>>({ url: '/scada/projects', params })

export const getProject = (projectKey: string) =>
  request.get<ScadaProject>({ url: `/scada/projects/${projectKey}` })

export const createProject = (data: {
  projectKey: string
  name: string
  description?: string
  settings?: Record<string, unknown>
}) => request.post<ScadaProject>({ url: '/scada/projects', data })

export const updateProject = (
  projectKey: string,
  data: { expectedRevision: number; name: string; description?: string; settings?: Record<string, unknown> }
) => request.put<ScadaProject>({ url: `/scada/projects/${projectKey}`, data })

export const deleteProject = (projectKey: string) =>
  request.delete({ url: `/scada/projects/${projectKey}` })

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
 * 项目资产（SCADA 资源）                                                *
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

export const saveScadaAsset = (projectId: string, data: ScadaAssetWrite) =>
  request.put<ScadaAssetState>({ url: '/iot/scada-asset/resource', params: { projectId }, data })

export const archiveScadaAsset = (
  projectId: string,
  data: { id: string; expectedRevision: string }
) =>
  request.post<ScadaAssetState>({
    url: '/iot/scada-asset/delete-resource',
    params: { projectId },
    data
  })

export const restoreScadaAsset = (
  projectId: string,
  data: { id: string; expectedRevision: string }
) =>
  request.post<ScadaAssetState>({
    url: '/iot/scada-asset/restore-resource',
    params: { projectId },
    data
  })

export const getArchivedScadaAssets = (params: {
  projectId: string
  kind?: string
  pageNo: number
  pageSize: number
}) =>
  request.get<{ list: ScadaArchivedAsset[]; total: number | string }>({
    url: '/iot/scada-asset/archived',
    params
  })

export const getAssetChanges = (params: {
  projectId: string
  assetId: string
  pageNo: number
  pageSize: number
}) =>
  request.get<{ list: ScadaAssetChange[]; total: number | string }>({
    url: '/iot/scada-asset/changes',
    params
  })

export const getAssetChange = (projectId: string, assetId: string, changeId: string) =>
  request.get<ScadaResource & { assetId: string }>({
    url: `/iot/scada-asset/changes/${encodeURIComponent(changeId)}`,
    params: { projectId, assetId }
  })
