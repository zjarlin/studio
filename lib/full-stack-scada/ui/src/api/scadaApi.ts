import request from '@/config/axios'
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
