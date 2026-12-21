export interface OperationLogSource {
  id: string
  title: string
  icon?: string
  order: number
}

export interface OperationLogRow {
  id: string
  source: string
  username?: string | null
  userId?: string | null
  action: string
  target?: string | null
  bizId?: string | null
  requestMethod?: string
  requestUrl?: string
  userIp?: string
  userAgent?: string
  result: number
  createTime: number
  expiresAt: number
}

export interface OperationLogQuery {
  pageNo: number
  pageSize: number
  username?: string
  action?: string
}

async function requestJson<T>(path: string): Promise<T> {
  const response = await fetch(path, { headers: { Accept: 'application/json' } })
  const body = await response.json().catch(() => null) as { msg?: unknown } | T | null
  if (!response.ok) {
    throw new Error(String((body as { msg?: unknown } | null)?.msg ?? `请求失败（${response.status}）`))
  }
  return body as T
}

export async function loadOperationLogSources(): Promise<OperationLogSource[]> {
  const body = await requestJson<{ list?: OperationLogSource[] }>('/api/operation-logs/sources')
  return Array.isArray(body.list) ? body.list : []
}

export function loadOperationLogPage(source: string, query: OperationLogQuery): Promise<{ list: OperationLogRow[]; total: number }> {
  const params = new URLSearchParams({ pageNo: String(query.pageNo), pageSize: String(query.pageSize) })
  if (query.username?.trim()) params.set('username__like', query.username.trim())
  if (query.action?.trim()) params.set('action__like', query.action.trim())
  return requestJson<{ list: OperationLogRow[]; total: number }>(
    `/api/operation-logs/${encodeURIComponent(source)}/page?${params}`,
  ).then(body => ({ list: Array.isArray(body.list) ? body.list : [], total: Number(body.total ?? 0) }))
}
