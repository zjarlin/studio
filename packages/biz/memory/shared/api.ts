import type { RequestClient } from '@zjarlin/http/contract'
import type {
  ActivationRequest,
  AttachmentData,
  CaptureRequest,
  ChatRoute,
  CompilationTask,
  ContextRequest,
  ContextResult,
  EdgeDraft,
  ImportRequest,
  ImportResult,
  MemberDraft,
  MemoryEdge,
  MemoryGraph,
  MemoryNode,
  MemorySpace,
  NodeDraft,
  RecallRequest,
  RevealedSecret,
  ReviewRequest,
  RollbackRequest,
  SearchRequest,
  SecretGrant,
  SecretSummary,
  ShareLink,
  ShareRequest,
  SourceList,
  SourceQuery,
  SourceUpdate,
  SourceView,
  SpaceDraft,
  SpaceMember,
  SshApplyResult,
  SshDevice,
  SshHost,
  SshHostDraft,
  SshImportDraft,
  SshImportResult,
  TaskFailure,
  TaskRequest,
  TaskSubmission,
  VisibilityRequest,
  WikiRevision,
} from './models.ts'
import { MemoryService, type CompilationResultProposal } from './service.ts'

/** `spaceId` 一律走查询参数；省略即「个人空间」，与旧契约一致。 */
function spaceParams(spaceId?: string): Record<string, string> | undefined {
  return spaceId === undefined || spaceId === '' ? undefined : { spaceId }
}

/**
 * 随心记的 HTTP 实现。
 *
 * 端点前缀 `/memory`，与后端 `MemoryController.routeKey` 逐字对应；这一个包是
 * 「装一个依赖就完整可用」的右半边（`exports['./di']` 指向本文件）。
 *
 * 请求体一律用**旧插件的 camelCase 形状**（`models.ts` 就是它），不在这一层做
 * 字段翻译 —— 翻译层会让「前端契约」与「后端契约」变成两份会漂移的真相。
 *
 * ## 为什么这里**不再**写 `@Single(MemoryService)`
 *
 * 装饰器是启动期全局清单：`InversifyUi` 建容器时就把它们全绑进去，与插件市场
 * 的安装状态无关。于是「卸载随心记」只会让卡片变回「安装」，容器里那份实现还在，
 * 页面照旧能开 —— 热插拔退化成标签变化。
 *
 * 绑定动作归 `frontend/cordis-plugin.ts` 的市场 Fiber：装 = 绑，卸 = 解绑。
 * 本文件经 `./di` 导出，仍把实现暴露给「不跑市场、装完就不卸」的宿主与测试
 * （那种宿主直接 `new HttpMemoryService(request)` 即可）。
 */
export class HttpMemoryService extends MemoryService {
  constructor(private readonly request: RequestClient) {
    super()
  }

  private get<T>(url: string, params?: Record<string, string>): Promise<T> {
    return this.request.get<T>({ url, ...(params === undefined ? {} : { params }) })
  }

  private post<T>(url: string, data?: unknown, params?: Record<string, string>): Promise<T> {
    return this.request.post<T>({ url, ...(data === undefined ? {} : { data }), ...(params === undefined ? {} : { params }) })
  }

  private put<T>(url: string, data?: unknown): Promise<T> {
    return this.request.put<T>({ url, ...(data === undefined ? {} : { data }) })
  }

  private remove<T>(url: string, params?: Record<string, string>): Promise<T> {
    return this.request.delete<T>({ url, ...(params === undefined ? {} : { params }) })
  }

  private sourcePath(id: string, suffix = ''): string {
    return `/memory/sources/${encodeURIComponent(id)}${suffix}`
  }

  private nodePath(id: string, suffix = ''): string {
    return `/memory/nodes/${encodeURIComponent(id)}${suffix}`
  }

  capture(request: CaptureRequest): Promise<SourceView> {
    return this.post('/memory/capture', request)
  }

  listSources(query: SourceQuery): Promise<SourceList> {
    const params: Record<string, string> = {}
    if (query.spaceId !== undefined) params.spaceId = query.spaceId
    if (query.query !== undefined && query.query !== '') params.query = query.query
    if (query.status !== undefined && query.status !== '') params.status = query.status
    if (query.distinct === true) params.distinct = 'true'
    params.offset = String(query.offset ?? 0)
    params.limit = String(query.limit ?? 200)
    return this.get('/memory/sources', params)
  }

  getSource(id: string): Promise<SourceView> {
    return this.get(this.sourcePath(id))
  }

  updateSource(id: string, update: SourceUpdate): Promise<SourceView> {
    return this.put(this.sourcePath(id), update)
  }

  deleteSource(id: string): Promise<void> {
    return this.remove(this.sourcePath(id))
  }

  readOriginal(id: string): Promise<{ value: string }> {
    return this.post(this.sourcePath(id, '/original'))
  }

  getShare(id: string): Promise<ShareLink | null> {
    return this.get(this.sourcePath(id, '/share'))
  }

  createShare(id: string, request?: ShareRequest): Promise<ShareLink> {
    return this.post(this.sourcePath(id, '/share'), request ?? {})
  }

  revokeShare(id: string): Promise<void> {
    return this.remove(this.sourcePath(id, '/share'))
  }

  retrySource(id: string): Promise<void> {
    return this.post(this.sourcePath(id, '/retry'))
  }

  importSource(request: ImportRequest): Promise<ImportResult> {
    return this.post('/memory/import', request)
  }

  readAttachment(sourceId: string, attachmentId: string): Promise<AttachmentData> {
    return this.get(this.sourcePath(sourceId, `/attachments/${encodeURIComponent(attachmentId)}`))
  }

  proposeSource(id: string): Promise<CompilationResultProposal | null> {
    return this.get(this.sourcePath(id, '/proposal'))
  }

  resolveSource(id: string, request: ReviewRequest): Promise<SourceView> {
    return this.post(this.sourcePath(id, '/resolve'), request)
  }

  listSpaces(): Promise<MemorySpace[]> {
    return this.get('/memory/spaces')
  }

  createSpace(draft: SpaceDraft): Promise<MemorySpace> {
    return this.post('/memory/spaces', draft)
  }

  updateSpace(id: string, draft: SpaceDraft): Promise<MemorySpace> {
    return this.put(`/memory/spaces/${encodeURIComponent(id)}`, draft)
  }

  listMembers(id: string): Promise<SpaceMember[]> {
    return this.get(`/memory/spaces/${encodeURIComponent(id)}/members`)
  }

  upsertMember(id: string, draft: MemberDraft): Promise<void> {
    return this.post(`/memory/spaces/${encodeURIComponent(id)}/members`, draft)
  }

  removeMember(id: string, userId: string): Promise<void> {
    return this.remove(`/memory/spaces/${encodeURIComponent(id)}/members/${encodeURIComponent(userId)}`)
  }

  listSecrets(spaceId?: string): Promise<SecretSummary[]> {
    return this.get('/memory/secrets', spaceParams(spaceId))
  }

  revealSecret(id: string): Promise<RevealedSecret> {
    return this.post(`/memory/secrets/${encodeURIComponent(id)}/reveal`)
  }

  grantSecret(id: string, grant: SecretGrant): Promise<void> {
    return this.put(`/memory/secrets/${encodeURIComponent(id)}/grants`, grant)
  }

  listSshHosts(): Promise<SshHost[]> {
    return this.get('/memory/ssh/hosts')
  }

  createSshHost(draft: SshHostDraft): Promise<SshHost> {
    return this.post('/memory/ssh/hosts', draft)
  }

  updateSshHost(id: string, draft: SshHostDraft): Promise<SshHost> {
    return this.put(`/memory/ssh/hosts/${encodeURIComponent(id)}`, draft)
  }

  deleteSshHost(id: string): Promise<void> {
    return this.remove(`/memory/ssh/hosts/${encodeURIComponent(id)}`)
  }

  listSshDevices(): Promise<SshDevice[]> {
    return this.get('/memory/ssh/devices')
  }

  applySshHost(id: string): Promise<SshApplyResult> {
    return this.post(`/memory/ssh/hosts/${encodeURIComponent(id)}/apply`)
  }

  verifySshHost(id: string): Promise<SshApplyResult> {
    return this.post(`/memory/ssh/hosts/${encodeURIComponent(id)}/verify`)
  }

  importSshHosts(draft: SshImportDraft): Promise<SshImportResult> {
    return this.post('/memory/ssh/import', draft)
  }

  graph(spaceId?: string): Promise<MemoryGraph> {
    return this.get('/memory/graph', spaceParams(spaceId))
  }

  search(request: SearchRequest, spaceId?: string): Promise<MemoryGraph> {
    return this.post('/memory/search', request, spaceParams(spaceId))
  }

  recall(request: RecallRequest, spaceId?: string): Promise<MemoryGraph> {
    return this.post('/memory/recall', request, spaceParams(spaceId))
  }

  route(request: { sourceId: string }, spaceId?: string): Promise<ChatRoute> {
    return this.post('/memory/route', request, spaceParams(spaceId))
  }

  activation(request: ActivationRequest, spaceId?: string): Promise<MemoryGraph> {
    return this.post('/memory/activation', request, spaceParams(spaceId))
  }

  visibility(request: VisibilityRequest, spaceId?: string): Promise<string[]> {
    return this.post('/memory/visibility', request, spaceParams(spaceId))
  }

  createNode(draft: NodeDraft, spaceId?: string): Promise<MemoryNode> {
    return this.post('/memory/nodes', draft, spaceParams(spaceId))
  }

  updateNode(id: string, draft: NodeDraft): Promise<MemoryNode> {
    return this.put(this.nodePath(id), draft)
  }

  getNode(id: string): Promise<MemoryNode> {
    return this.get(this.nodePath(id))
  }

  deleteNode(id: string): Promise<void> {
    return this.remove(this.nodePath(id))
  }

  nodeEdges(id: string): Promise<MemoryEdge[]> {
    return this.get(this.nodePath(id, '/edges'))
  }

  nodeSources(id: string): Promise<SourceView[]> {
    return this.get(this.nodePath(id, '/sources'))
  }

  revisions(id: string): Promise<WikiRevision[]> {
    return this.get(this.nodePath(id, '/revisions'))
  }

  rollback(id: string, request: RollbackRequest): Promise<MemoryNode> {
    return this.post(this.nodePath(id, '/rollback'), request)
  }

  createEdge(draft: EdgeDraft, spaceId?: string): Promise<MemoryEdge> {
    return this.post('/memory/edges', draft, spaceParams(spaceId))
  }

  deleteEdge(id: string): Promise<void> {
    return this.remove(`/memory/edges/${encodeURIComponent(id)}`)
  }

  context(request: ContextRequest, spaceId?: string): Promise<ContextResult> {
    return this.post('/memory/context', request, spaceParams(spaceId))
  }

  claimTask(request: TaskRequest): Promise<CompilationTask | null> {
    return this.post('/memory/tasks/claim', request)
  }

  submitTask(id: string, submission: TaskSubmission): Promise<SourceView> {
    return this.post(`/memory/tasks/${encodeURIComponent(id)}/submit`, submission)
  }

  failTask(id: string, failure: TaskFailure): Promise<void> {
    return this.post(`/memory/tasks/${encodeURIComponent(id)}/fail`, failure)
  }
}
