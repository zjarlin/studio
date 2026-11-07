import type {
  ConstantCommand,
  MetadataEditorGrantView,
  ConstantView,
  ContractCommand,
  ContractView,
  ConventionFileCommand,
  ConventionFileView,
  DictionaryCommand,
  DictionaryView,
  DtoCommand,
  DtoPreview,
  DtoView,
  FunctionDefinitionCommand,
  FunctionDefinitionView,
  LibraryFeatureView,
  LibraryPage,
  LibraryPreview,
  LibraryView,
  MetadataValidationResult,
  ModelCommand,
  ModelPageCommand,
  ModelPreview,
  ModelView,
  StudioApplicationCatalogItem,
  StudioApplicationCommand,
  StudioApplicationView,
  StudioPage
} from './metadataTypes'

export * from './metadataTypes'

/**
 * Studio 协议前缀；该协议挂在应用挂载路径下，不受管理 API 前缀影响。
 * 页面包不拥有自己的依赖，因此只用平台 fetch 与宿主令牌，不引入第三方 HTTP 客户端。
 */
export const STUDIO_PROTOCOL_BASE = `${import.meta.env.VITE_BASE_URL || ''}/studio`
export const STUDIO_METADATA_BASE = `${STUDIO_PROTOCOL_BASE}/api/lowcode`

/**
 * 访问令牌由宿主注入：页面包不 import 宿主的鉴权实现，避免 studio → ui 的反向依赖。
 * 宿主启动时调用 `configureMetadataAccessToken(() => getAccessToken())`。
 */
type AccessTokenProvider = () => string | undefined
let accessTokenProvider: AccessTokenProvider | undefined

export const configureMetadataAccessToken = (provider: AccessTokenProvider) => {
  accessTokenProvider = provider
}

/** 读取宿主注入的访问令牌；未注入时返回空串，由服务端决定是否放行匿名请求。 */
export const getMetadataAccessToken = (): string => accessTokenProvider?.() || ''

interface StudioProtocolResult<T> {
  code: number
  msg: string
  data: T
}

type QueryValue = string | number | boolean | null | undefined

const buildQuery = (params?: Record<string, QueryValue>) => {
  if (!params) {
    return ''
  }
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') {
      continue
    }
    search.append(key, String(value))
  }
  const query = search.toString()
  return query ? `?${query}` : ''
}

const request = async <T>(
  method: string,
  path: string,
  options: { params?: Record<string, QueryValue>; data?: unknown } = {}
): Promise<T> => {
  const headers = new Headers()
  const token = getMetadataAccessToken()
  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }
  let body: string | undefined
  if (options.data !== undefined) {
    headers.set('Content-Type', 'application/json')
    body = JSON.stringify(options.data)
  }
  const response = await fetch(
    `${STUDIO_METADATA_BASE}${path}${buildQuery(options.params)}`,
    { method, headers, body }
  )
  if (!response.ok) {
    throw new Error(`Studio 元数据接口失败：HTTP ${response.status}`)
  }
  const result = (await response.json()) as StudioProtocolResult<T>
  if (!result || typeof result.code !== 'number') {
    throw new Error('Studio 元数据接口返回格式不正确')
  }
  if (result.code !== 0) {
    throw new Error(result.msg || `Studio 元数据接口失败：${result.code}`)
  }
  return result.data
}

const api = {
  get: <T>(path: string, params?: Record<string, QueryValue>) =>
    request<T>('GET', path, { params }),
  post: <T>(path: string, data?: unknown) => request<T>('POST', path, { data }),
  put: <T>(path: string, data?: unknown) => request<T>('PUT', path, { data }),
  remove: <T>(path: string, data?: unknown) => request<T>('DELETE', path, { data }),
  download: async (path: string, params?: Record<string, QueryValue>) => {
    const headers = new Headers()
    const token = getMetadataAccessToken()
    if (token) {
      headers.set('Authorization', `Bearer ${token}`)
    }
    return fetch(`${STUDIO_METADATA_BASE}${path}${buildQuery(params)}`, { headers })
  }
}

export const LibraryApi = {
  page: (pageNo = 1, pageSize = 50) =>
    api.get<LibraryPage<LibraryView>>('/library/page', { pageNo, pageSize }),
  detail: (id: number) => api.get<LibraryView>('/library/detail', { id }),
  validate: (data: unknown) =>
    api.post<MetadataValidationResult>('/library/validate', data),
  add: (data: unknown) => api.post<LibraryView>('/library/add', data),
  update: (data: unknown) => api.put<LibraryView>('/library/update', data),
  remove: (ids: number[]) => api.remove<boolean>('/library/delete', ids),
  preview: (id: number, featureId?: number) =>
    api.get<LibraryPreview>('/library/preview', { id, featureId })
}

export const LibraryFeatureApi = {
  detail: (id: number) =>
    api.get<LibraryFeatureView>('/library-feature/detail', { id }),
  page: (libraryId?: number, pageNo = 1, pageSize = 100) =>
    api.get<StudioPage<LibraryFeatureView>>('/library-feature/page', {
      libraryId,
      pageNo,
      pageSize
    }),
  create: (data: unknown) => api.post<LibraryFeatureView>('/library-feature/create', data),
  update: (data: unknown) => api.put<LibraryFeatureView>('/library-feature/update', data),
  remove: (ids: number[]) => api.remove<boolean>('/library-feature/delete', ids)
}

export const ModelApi = {
  page: (data: ModelPageCommand) => api.post<StudioPage<ModelView>>('/model/page', data),
  detail: (id: number) => api.get<ModelView>('/model/detail', { id }),
  validate: (data: ModelCommand) =>
    api.post<MetadataValidationResult>('/model/validate', data),
  add: (data: ModelCommand) => api.post<ModelView>('/model/add', data),
  update: (data: ModelCommand) => api.put<ModelView>('/model/update', data),
  remove: (ids: number[]) => api.remove<boolean>('/model/delete', ids),
  preview: (id: number) => api.get<ModelPreview>('/model/preview', { id }),
  download: (id: number) => api.download('/model/download', { id })
}

export const DtoApi = {
  list: () => api.post<DtoView[]>('/dto/list'),
  detail: (id: number) => api.get<DtoView>('/dto/detail', { id }),
  validate: (data: DtoCommand) => api.post<MetadataValidationResult>('/dto/validate', data),
  add: (data: DtoCommand) => api.post<DtoView>('/dto/add', data),
  update: (data: DtoCommand) => api.put<DtoView>('/dto/update', data),
  remove: (ids: number[]) => api.remove<boolean>('/dto/delete', ids),
  preview: (id: number) => api.get<DtoPreview>('/dto/preview', { id }),
  download: (id: number) => api.download('/dto/download', { id })
}

export const DictionaryApi = {
  list: (ownerModelId?: number, keyword?: string) =>
    api.post<DictionaryView[]>('/dictionary/list', { ownerModelId, keyword }),
  detail: (id: number) => api.get<DictionaryView>('/dictionary/detail', { id }),
  validate: (data: DictionaryCommand) =>
    api.post<MetadataValidationResult>('/dictionary/validate', data),
  save: (data: DictionaryCommand) => api.post<DictionaryView>('/dictionary/save', data),
  remove: (ids: number[]) => api.remove<boolean>('/dictionary/delete', ids)
}

export const ConstantApi = {
  list: (featureId?: number) => api.post<ConstantView[]>('/constant/list', { featureId }),
  detail: (id: number) => api.get<ConstantView>('/constant/detail', { id }),
  validate: (data: ConstantCommand) =>
    api.post<MetadataValidationResult>('/constant/validate', data),
  save: (data: ConstantCommand) => api.post<ConstantView>('/constant/save', data),
  remove: (ids: number[]) => api.remove<boolean>('/constant/delete', ids)
}

export const FunctionApi = {
  list: (featureId?: number, keyword?: string) =>
    api.post<FunctionDefinitionView[]>('/function/list', { featureId, keyword }),
  detail: (id: number) => api.get<FunctionDefinitionView>('/function/detail', { id }),
  validate: (data: FunctionDefinitionCommand) =>
    api.post<MetadataValidationResult>('/function/validate', data),
  save: (data: FunctionDefinitionCommand) =>
    api.post<FunctionDefinitionView>('/function/save', data),
  remove: (ids: number[]) => api.remove<boolean>('/function/delete', ids)
}

export const ConventionFileApi = {
  list: (featureId?: number, keyword?: string) =>
    api.post<ConventionFileView[]>('/convention-file/list', { featureId, keyword }),
  detail: (id: number) => api.get<ConventionFileView>('/convention-file/detail', { id }),
  validate: (data: ConventionFileCommand) =>
    api.post<MetadataValidationResult>('/convention-file/validate', data),
  add: (data: ConventionFileCommand) =>
    api.post<ConventionFileView>('/convention-file/add', data),
  update: (data: ConventionFileCommand) =>
    api.put<ConventionFileView>('/convention-file/update', data)
}

export const ContractApi = {
  list: (featureId?: number, keyword?: string) =>
    api.post<ContractView[]>('/contract/list', { featureId, keyword }),
  detail: (id: number) => api.get<ContractView>('/contract/detail', { id }),
  validate: (data: ContractCommand) =>
    api.post<MetadataValidationResult>('/contract/validate', data),
  add: (data: ContractCommand) => api.post<ContractView>('/contract/add', data),
  update: (data: ContractCommand) => api.put<ContractView>('/contract/update', data),
  remove: (ids: number[]) => api.remove<boolean>('/contract/delete', ids)
}

export const ApplicationApi = {
  catalog: () => api.get<StudioApplicationCatalogItem[]>('/application/catalog'),
  list: () => api.post<StudioApplicationView[]>('/application/list'),
  detail: (id: number) => api.get<StudioApplicationView>('/application/detail', { id }),
  validate: (data: StudioApplicationCommand) =>
    api.post<MetadataValidationResult>('/application/validate', data),
  save: (data: StudioApplicationCommand) =>
    api.post<StudioApplicationView>('/application/save', data),
  remove: (ids: number[]) => api.remove<boolean>('/application/delete', ids)
}

/**
 * OpenAPI 文档地址。
 * Studio 在自身协议边界内暴露文档端点，后台页面与宿主同源并可携带登录态，
 * 因此无需了解后端内部 API 前缀，也不会跨域。
 */
export const STUDIO_OPENAPI_PATH = `${STUDIO_PROTOCOL_BASE}/api/openapi/v3/api-docs`

/**
 * 管理员授权：放行任意已注册 contributor 的元数据编辑。
 * 授权持久化在元数据库，写入后立即对后续元数据请求生效，无需重启宿主。
 */
export const EditorGrantApi = {
  read: () => api.get<MetadataEditorGrantView>('/editor-grant'),
  replace: (contributorIds: string[]) =>
    api.put<string[]>('/editor-grant', { contributorIds })
}
