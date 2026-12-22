import type {
  AuthService, DirectoryDepartment, DirectoryUser, LowCodePage, LowCodeQuery,
  LowCodeResourceService, LowCodeResourceSummary, LowCodeRow, LowCodeService, Principal,
} from '@zjarlin/plugin-sdk/frontend'

const base = '/api/lowcode'

export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${base}/${path}`, init)
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    throw Error(errorTextOf(body) ?? `请求 ${path} 失败（${response.status}）`)
  }
  return body as T
}

function jsonInit(method: string, body: unknown): RequestInit {
  return {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }
}

function queryString(query: LowCodeQuery | undefined): string {
  if (!query) return ''
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue
    if (Array.isArray(value)) {
      if (value.length) params.set(key, value.join(','))
    } else {
      params.set(key, String(value))
    }
  }
  const text = params.toString()
  return text ? `?${text}` : ''
}

export type MutableLowCodeService = LowCodeService & {
  setRefresh(handler: () => Promise<void>): void
}

export function createLowCodeService(options: { auth?: AuthService; onRefresh?: () => Promise<void> } = {}): MutableLowCodeService {
  let refreshHandler = options.onRefresh

  function resourceService<T extends LowCodeRow = LowCodeRow>(code: string): LowCodeResourceService<T> {
    const encoded = encodeURIComponent(code)
    return {
      code,
      async list(query?: LowCodeQuery) {
        return request<LowCodePage<T>>(`resources/${encoded}/data${queryString(query)}`)
      },
      async get(id: string | number) {
        const row = await request<T | null>(`resources/${encoded}/data?id=${encodeURIComponent(String(id))}`)
        return row ?? undefined
      },
      async create(data: Partial<T> | Record<string, unknown>) {
        return request<{ id?: unknown } | true>(`resources/${encoded}/data`, jsonInit('POST', data))
      },
      async update(data: Partial<T> | Record<string, unknown>) {
        return request<unknown>(`resources/${encoded}/data`, jsonInit('PUT', data))
      },
      async remove(id: string | number) {
        return request<unknown>(`resources/${encoded}/data?id=${encodeURIComponent(String(id))}`, { method: 'DELETE' })
      },
      async metadata() {
        return request<LowCodeResourceSummary>(`resources/${encoded}/metadata`)
      },
    }
  }

  const service: MutableLowCodeService = {
    get: resourceService,
    async listResources(query) {
      const body = await request<{ list: LowCodeResourceSummary[] }>('resources')
      const keyword = query?.keyword?.trim().toLowerCase() ?? ''
      return body.list.filter(item => {
        if (query?.source && item.source !== query.source) return false
        if (!keyword) return true
        return `${item.code} ${item.name}`.toLowerCase().includes(keyword)
      })
    },
    async metadata(code) {
      try {
        return await request<LowCodeResourceSummary>(`resources/${encodeURIComponent(code)}/metadata`)
      } catch {
        return undefined
      }
    },
    async session() {
      try {
        return await request<Principal>('identity/session')
      } catch (cause) {
        const principal = options.auth?.principal?.value
        if (principal) return principal
        throw cause
      }
    },
    async listUsers(query) {
      const params = new URLSearchParams()
      if (query?.keyword) params.set('keyword', query.keyword)
      if (query?.departmentId) params.set('departmentId', query.departmentId)
      const text = params.toString()
      const body = await request<{ list: DirectoryUser[] }>(`identity/users${text ? `?${text}` : ''}`)
      return body.list
    },
    async listDepartments() {
      return (await request<{ list: DirectoryDepartment[] }>('identity/departments')).list
    },
    async listDepartmentMembers(departmentId) {
      return (await request<{ list: DirectoryUser[] }>(
        `identity/departments/${encodeURIComponent(departmentId)}/members`)).list
    },
    async refresh() {
      if (refreshHandler) await refreshHandler()
    },
    setRefresh(handler) {
      refreshHandler = handler
    },
  }
  return service
}

function errorTextOf(body: unknown): string | undefined {
  if (!body || typeof body !== 'object') return undefined
  if ('msg' in body && typeof body.msg === 'string') return body.msg
  if ('message' in body && typeof body.message === 'string') return body.message
  return undefined
}

export function errorText(cause: unknown) {
  return cause instanceof Error ? cause.message : String(cause)
}
