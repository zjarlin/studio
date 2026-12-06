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

/**
 * 随心记服务端口的**抽象**。
 *
 * 页面用 `useService(MemoryService)` 拿注入容器里的那一份实现；`shared/api.ts`
 * 提供 HTTP 实现并在 `exports['./di']` 里被宿主装载。抽象类而不是 interface：
 * 它既当类型又当 DI token（本仓统一做法，见 `PostService` / `RuleEngineService`）。
 *
 * ## 为什么每个方法都带 `spaceId`
 *
 * 旧协议的 `spaceId` 是查询参数；省略时服务端回落「个人空间」。这里把它放在
 * 实现内部拼 query，调用方只传业务意图 —— 页面不再自己拼 URL。读写方法接受的
 * 是 `spaceId?`，与旧契约的「可选，默认个人空间」逐字一致。
 *
 * ## 为什么不做前端乐观缓存
 *
 * 每个方法都是「一次请求 = 一次事实」。版本冲突（`409`）与分享过期需要服务端
 * 判定，前端缓存只会把冲突推迟到下一次写。
 */
export abstract class MemoryService {
  // ── 收件与整理 ────────────────────────────────────────────────────────
  abstract capture(request: CaptureRequest): Promise<SourceView>
  abstract listSources(query: SourceQuery): Promise<SourceList>
  abstract getSource(id: string): Promise<SourceView>
  abstract updateSource(id: string, update: SourceUpdate): Promise<SourceView>
  abstract deleteSource(id: string): Promise<void>
  abstract readOriginal(id: string): Promise<{ value: string }>
  abstract getShare(id: string): Promise<ShareLink | null>
  abstract createShare(id: string, request?: ShareRequest): Promise<ShareLink>
  abstract revokeShare(id: string): Promise<void>
  abstract retrySource(id: string): Promise<void>
  abstract importSource(request: ImportRequest): Promise<ImportResult>
  abstract readAttachment(sourceId: string, attachmentId: string): Promise<AttachmentData>
  abstract proposeSource(id: string): Promise<CompilationResultProposal | null>
  abstract resolveSource(id: string, request: ReviewRequest): Promise<SourceView>

  // ── 空间与秘密 ────────────────────────────────────────────────────────
  abstract listSpaces(): Promise<MemorySpace[]>
  abstract createSpace(draft: SpaceDraft): Promise<MemorySpace>
  abstract updateSpace(id: string, draft: SpaceDraft): Promise<MemorySpace>
  abstract listMembers(id: string): Promise<SpaceMember[]>
  abstract upsertMember(id: string, draft: MemberDraft): Promise<void>
  abstract removeMember(id: string, userId: string): Promise<void>
  abstract listSecrets(spaceId?: string): Promise<SecretSummary[]>
  abstract revealSecret(id: string): Promise<RevealedSecret>
  abstract grantSecret(id: string, grant: SecretGrant): Promise<void>

  // ── SSH 主机（元数据 + 设备动作 SPI）──────────────────────────────────
  abstract listSshHosts(): Promise<SshHost[]>
  abstract createSshHost(draft: SshHostDraft): Promise<SshHost>
  abstract updateSshHost(id: string, draft: SshHostDraft): Promise<SshHost>
  abstract deleteSshHost(id: string): Promise<void>
  abstract listSshDevices(): Promise<SshDevice[]>
  abstract applySshHost(id: string): Promise<SshApplyResult>
  abstract verifySshHost(id: string): Promise<SshApplyResult>
  abstract importSshHosts(draft: SshImportDraft): Promise<SshImportResult>

  // ── 知识与检索 ────────────────────────────────────────────────────────
  abstract graph(spaceId?: string): Promise<MemoryGraph>
  abstract search(request: SearchRequest, spaceId?: string): Promise<MemoryGraph>
  abstract recall(request: RecallRequest, spaceId?: string): Promise<MemoryGraph>
  abstract route(request: { sourceId: string }, spaceId?: string): Promise<ChatRoute>
  abstract activation(request: ActivationRequest, spaceId?: string): Promise<MemoryGraph>
  abstract visibility(request: VisibilityRequest, spaceId?: string): Promise<string[]>
  abstract createNode(draft: NodeDraft, spaceId?: string): Promise<MemoryNode>
  abstract updateNode(id: string, draft: NodeDraft): Promise<MemoryNode>
  abstract getNode(id: string): Promise<MemoryNode>
  abstract deleteNode(id: string): Promise<void>
  abstract nodeEdges(id: string): Promise<MemoryEdge[]>
  abstract nodeSources(id: string): Promise<SourceView[]>
  abstract revisions(id: string): Promise<WikiRevision[]>
  abstract rollback(id: string, request: RollbackRequest): Promise<MemoryNode>
  abstract createEdge(draft: EdgeDraft, spaceId?: string): Promise<MemoryEdge>
  abstract deleteEdge(id: string): Promise<void>
  abstract context(request: ContextRequest, spaceId?: string): Promise<ContextResult>

  // ── 整理队列（后台工作身份）───────────────────────────────────────────
  abstract claimTask(request: TaskRequest): Promise<CompilationTask | null>
  abstract submitTask(id: string, submission: TaskSubmission): Promise<SourceView>
  abstract failTask(id: string, failure: TaskFailure): Promise<void>
}

/** 待核实修订的读侧形状：旧插件 `GET /sources/{id}/proposal` 返回模型结果。 */
export interface CompilationResultProposal {
  entries: Array<{
    draft: NodeDraft
    existingId?: string | null
    baseVersion?: number | null
    secretIds?: string[]
  }>
  relations?: Array<{
    sourceIndex: number
    targetIndex: number
    relation: string
    evidence?: string
  }>
  needsReview?: boolean
}
