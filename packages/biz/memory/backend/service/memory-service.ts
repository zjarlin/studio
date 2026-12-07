/**
 * 服务门面：Controller 只认这一个类。
 *
 * 每个方法做三件事，顺序固定：事务 → store 调用 → 允许 store 的 `MemoryFailure`
 * 原样穿出（由 Controller 映射状态码）。闸门（worker 身份、`memory:compile`
 * 权限）在 Controller：它才拿得到 `HttpContext`。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import type {
  ActivationRequest,
  AttachmentData,
  CaptureRequest,
  ChatRoute,
  CompilationResult,
  CompilationTask,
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
} from '../../shared/index.ts'
import { inStore, inputError, missingRecord, staleRecord } from './errors.ts'
import { MemoryCore } from './memory-core.ts'
import * as graph from '../store/graph.ts'
import * as nodes from '../store/nodes.ts'
import * as secrets from '../store/secrets.ts'
import * as share from '../store/share.ts'
import * as sources from '../store/sources.ts'
import * as spaces from '../store/spaces.ts'
import * as queue from '../store/queue.ts'
import * as ssh from '../store/ssh.ts'

/** 每次调用的身份。租户与用户都来自宿主上下文，不由请求体指定。 */
export interface MemoryActor {
  readonly tenantId: string
  readonly userId: string
}

@Single()
export class MemoryService {
  constructor(@inject(MemoryCore) private readonly core: MemoryCore) {}

  // ── 收件与整理 ───────────────────────────────────────────────────────
  capture(actor: MemoryActor, request: CaptureRequest): Promise<SourceView> {
    return inStore(() => this.core.transaction((core, session) => sources.capture(core, session, actor.tenantId, actor.userId, request)))
  }

  listSources(actor: MemoryActor, query: SourceQuery): Promise<SourceList> {
    return inStore(() => this.core.transaction((core, session) => sources.listSources(core, session, actor.tenantId, actor.userId, query)))
  }

  getSource(actor: MemoryActor, id: string): Promise<SourceView> {
    return inStore(() => this.core.transaction(async (core, session) => {
      const space = await spaces.requireNodeSpace(core, session, actor.tenantId, actor.userId, id, false)
      return sources.sourceView(core, session, actor.tenantId, actor.userId, space.id, id)
    }))
  }

  updateSource(actor: MemoryActor, id: string, update: SourceUpdate): Promise<SourceView> {
    return inStore(() => this.core.transaction((core, session) => sources.updateSource(core, session, actor.tenantId, actor.userId, id, update.text, update.version)))
  }

  deleteSource(actor: MemoryActor, id: string): Promise<void> {
    return inStore(() => this.core.transaction((core, session) => nodes.deleteNode(core, session, actor.tenantId, actor.userId, id)))
  }

  readOriginal(actor: MemoryActor, id: string): Promise<{ value: string }> {
    return inStore(() => this.core.transaction((core, session) => sources.readOriginal(core, session, actor.tenantId, actor.userId, id)))
  }

  readAttachment(actor: MemoryActor, sourceId: string, attachmentId: string): Promise<AttachmentData> {
    return inStore(() => this.core.transaction((core, session) => sources.readAttachment(core, session, actor.tenantId, actor.userId, sourceId, attachmentId)))
  }

  getShare(actor: MemoryActor, id: string): Promise<ShareLink | null> {
    return inStore(() => this.core.transaction((core, session) => share.getShare(core, session, actor.tenantId, actor.userId, id)))
  }

  createShare(actor: MemoryActor, id: string, request?: ShareRequest): Promise<ShareLink> {
    return inStore(() => this.core.transaction((core, session) => share.createShare(core, session, actor.tenantId, actor.userId, id, request?.expiresInSeconds)))
  }

  revokeShare(actor: MemoryActor, id: string): Promise<void> {
    return inStore(() => this.core.transaction((core, session) => share.revokeShare(core, session, actor.tenantId, actor.userId, id)))
  }

  retrySource(actor: MemoryActor, id: string): Promise<void> {
    return inStore(() => this.core.transaction((core, session) => sources.retrySource(core, session, actor.tenantId, actor.userId, id)))
  }

  importSource(actor: MemoryActor, request: ImportRequest): Promise<ImportResult> {
    return inStore(() => this.core.transaction((core, session) => sources.importSource(core, session, actor.tenantId, actor.userId, request)))
  }

  proposeSource(actor: MemoryActor, id: string): Promise<CompilationResult | null> {
    return inStore(() => this.core.transaction((core, session) => queue.proposal(core, session, actor.tenantId, actor.userId, id)))
  }

  resolveSource(actor: MemoryActor, id: string, request: ReviewRequest): Promise<SourceView> {
    return inStore(() => this.core.transaction((core, session) => queue.resolve(core, session, actor.tenantId, actor.userId, id, request)))
  }

  // ── 整理任务（调用方已判过 `memory:compile`） ────────────────────────
  claimTask(actor: MemoryActor, request: TaskRequest): Promise<CompilationTask | null> {
    return inStore(() => this.core.transaction((core, session) => queue.claim(core, session, actor.tenantId, actor.userId, request.spaceId)))
  }

  submitTask(actor: MemoryActor, id: string, submission: TaskSubmission): Promise<SourceView> {
    return inStore(() => this.core.transaction((core, session) => queue.submit(core, session, actor.tenantId, actor.userId, id, submission.lease, submission.result)))
  }

  failTask(actor: MemoryActor, id: string, failure: TaskFailure): Promise<SourceView> {
    return inStore(() => this.core.transaction((core, session) => queue.fail(core, session, actor.tenantId, actor.userId, id, failure.lease, failure.code)))
  }

  // ── 空间与成员 ───────────────────────────────────────────────────────
  listSpaces(actor: MemoryActor): Promise<MemorySpace[]> {
    return inStore(() => this.core.transaction((core, session) => spaces.listSpaces(core, session, actor.tenantId, actor.userId)))
  }

  createSpace(actor: MemoryActor, draft: SpaceDraft): Promise<MemorySpace> {
    return inStore(() => this.core.transaction((core, session) => spaces.createSpace(core, session, actor.tenantId, actor.userId, draft.title, draft.modelBinding)))
  }

  updateSpace(actor: MemoryActor, id: string, draft: SpaceDraft): Promise<MemorySpace> {
    return inStore(() => this.core.transaction((core, session) => spaces.updateSpace(core, session, actor.tenantId, actor.userId, id, draft.title, draft.modelBinding)))
  }

  listMembers(actor: MemoryActor, id: string): Promise<SpaceMember[]> {
    return inStore(() => this.core.transaction((core, session) => spaces.listMembers(core, session, actor.tenantId, actor.userId, id)))
  }

  upsertMember(actor: MemoryActor, id: string, draft: MemberDraft): Promise<void> {
    return inStore(() => this.core.transaction((core, session) => spaces.upsertMember(core, session, actor.tenantId, actor.userId, id, draft.userId, draft.role)))
  }

  removeMember(actor: MemoryActor, id: string, target: string): Promise<void> {
    return inStore(() => this.core.transaction((core, session) => spaces.removeMember(core, session, actor.tenantId, actor.userId, id, target)))
  }

  // ── 秘密 ─────────────────────────────────────────────────────────────
  listSecrets(actor: MemoryActor, spaceId?: string): Promise<SecretSummary[]> {
    return inStore(() => this.core.transaction((core, session) => secrets.listSecrets(core, session, actor.tenantId, actor.userId, spaceId)))
  }

  revealSecret(actor: MemoryActor, id: string): Promise<{ value: string }> {
    return inStore(() => this.core.transaction((core, session) => secrets.revealSecret(core, session, actor.tenantId, actor.userId, id)))
  }

  grantSecret(actor: MemoryActor, id: string, grant: SecretGrant): Promise<void> {
    return inStore(() => this.core.transaction((core, session) => secrets.grantSecret(core, session, actor.tenantId, actor.userId, id, grant)))
  }

  // ── SSH 元数据 ───────────────────────────────────────────────────────
  listSshHosts(actor: MemoryActor): Promise<SshHost[]> {
    return inStore(() => this.core.transaction((core, session) => ssh.listSshHosts(core, session, actor.tenantId, actor.userId)))
  }

  createSshHost(actor: MemoryActor, draft: SshHostDraft): Promise<SshHost> {
    return inStore(() => this.core.transaction((core, session) => ssh.createSshHost(core, session, actor.tenantId, actor.userId, draft)))
  }

  updateSshHost(actor: MemoryActor, id: string, draft: SshHostDraft): Promise<SshHost> {
    return inStore(() => this.core.transaction((core, session) => ssh.updateSshHost(core, session, actor.tenantId, actor.userId, id, draft)))
  }

  deleteSshHost(actor: MemoryActor, id: string): Promise<void> {
    return inStore(() => this.core.transaction((core, session) => ssh.deleteSshHost(core, session, actor.tenantId, actor.userId, id)))
  }

  /** 设备通道未接入：明确失败，不静默返回空列表。 */
  listSshDevices(): Promise<SshDevice[]> {
    return Promise.reject(inputError(ssh.SSH_CHANNEL_MISSING))
  }

  applySshHost(actor: MemoryActor, id: string): Promise<SshApplyResult> {
    return inStore(() => this.core.transaction(async (core, session) => {
      const host = await ssh.listSshHosts(core, session, actor.tenantId, actor.userId)
        .then((rows) => rows.find((row) => row.id === id))
      if (host === undefined) throw missingRecord()
      return { host, message: ssh.SSH_CHANNEL_MISSING, publicKey: null }
    }))
  }

  verifySshHost(actor: MemoryActor, id: string): Promise<SshApplyResult> {
    return this.applySshHost(actor, id)
  }

  importSshHosts(draft: SshImportDraft): Promise<SshImportResult> {
    void draft
    return Promise.reject(inputError(ssh.SSH_CHANNEL_MISSING))
  }

  // ── 图谱与检索 ───────────────────────────────────────────────────────
  graph(actor: MemoryActor, spaceId?: string): Promise<MemoryGraph> {
    return inStore(() => this.core.transaction((core, session) => graph.overview(core, session, actor.tenantId, actor.userId, spaceId)))
  }

  search(actor: MemoryActor, request: SearchRequest, spaceId?: string): Promise<MemoryGraph> {
    return inStore(() => this.core.transaction((core, session) => graph.search(core, session, actor.tenantId, actor.userId, spaceId, request)))
  }

  recall(actor: MemoryActor, request: RecallRequest, spaceId?: string): Promise<MemoryGraph> {
    return inStore(() => this.core.transaction((core, session) => graph.recall(core, session, actor.tenantId, actor.userId, spaceId, request)))
  }

  route(actor: MemoryActor, sourceId: string, spaceId?: string): Promise<ChatRoute> {
    return inStore(() => this.core.transaction((core, session) => graph.route(core, session, actor.tenantId, actor.userId, spaceId, sourceId)))
  }

  activation(actor: MemoryActor, request: ActivationRequest, spaceId?: string): Promise<MemoryGraph> {
    return inStore(() => this.core.transaction((core, session) => graph.activation(core, session, actor.tenantId, actor.userId, spaceId, request.nodeIds ?? [])))
  }

  visibility(actor: MemoryActor, request: VisibilityRequest, spaceId?: string): Promise<string[]> {
    return inStore(() => this.core.transaction((core, session) => graph.visibility(core, session, actor.tenantId, actor.userId, spaceId, request.nodeIds ?? [])))
  }

  context(actor: MemoryActor, request: { nodeIds: string[]; depth?: number; maxCharacters?: number }, spaceId?: string): Promise<ContextResult> {
    return inStore(() => this.core.transaction((core, session) => graph.context(core, session, actor.tenantId, actor.userId, spaceId, request.nodeIds ?? [], request.depth ?? 1, request.maxCharacters ?? 16_000)))
  }

  createNode(actor: MemoryActor, draft: NodeDraft, spaceId?: string): Promise<MemoryNode> {
    return inStore(() => this.core.transaction(async (core, session) => {
      const space = await spaces.requireSpace(core, session, actor.tenantId, actor.userId, spaceId, true, false)
      return nodes.saveNode(core, session, { spaceId: space.id, userId: actor.userId, draft, author: 'human' })
    }))
  }

  updateNode(actor: MemoryActor, id: string, draft: NodeDraft): Promise<MemoryNode> {
    return inStore(() => this.core.transaction(async (core, session) => {
      const space = await spaces.requireNodeSpace(core, session, actor.tenantId, actor.userId, id, true)
      return nodes.saveNode(core, session, { spaceId: space.id, userId: actor.userId, draft, existingId: id, author: 'human' })
    }))
  }

  getNode(actor: MemoryActor, id: string): Promise<MemoryNode> {
    return inStore(() => this.core.transaction(async (core, session) => {
      const space = await spaces.requireNodeSpace(core, session, actor.tenantId, actor.userId, id, false)
      return nodes.getNode(core, session, space.id, id)
    }))
  }

  deleteNode(actor: MemoryActor, id: string): Promise<void> {
    return inStore(() => this.core.transaction((core, session) => nodes.deleteNode(core, session, actor.tenantId, actor.userId, id)))
  }

  nodeEdges(actor: MemoryActor, id: string): Promise<MemoryEdge[]> {
    return inStore(() => this.core.transaction(async (core, session) => {
      const space = await spaces.requireNodeSpace(core, session, actor.tenantId, actor.userId, id, false)
      await nodes.getNode(core, session, space.id, id)
      return nodes.links(core, session, space.id, [id], false)
    }))
  }

  nodeSources(actor: MemoryActor, id: string): Promise<SourceView[]> {
    return inStore(() => this.core.transaction((core, session) => sources.sourcesOfNode(core, session, actor.tenantId, actor.userId, id)))
  }

  revisions(actor: MemoryActor, id: string): Promise<WikiRevision[]> {
    return inStore(() => this.core.transaction(async (core, session) => {
      const space = await spaces.requireNodeSpace(core, session, actor.tenantId, actor.userId, id, false)
      return nodes.revisions(core, session, space.id, id)
    }))
  }

  rollback(actor: MemoryActor, id: string, request: RollbackRequest): Promise<MemoryNode> {
    return inStore(() => this.core.transaction(async (core, session) => {
      const space = await spaces.requireNodeSpace(core, session, actor.tenantId, actor.userId, id, true)
      const current = await nodes.getNode(core, session, space.id, id)
      if (current.version !== request.currentVersion) throw staleRecord()
      const history = await nodes.revisions(core, session, space.id, id)
      const target = history.find((revision) => revision.version === request.version)
      if (target === undefined) throw missingRecord()
      return nodes.saveNode(core, session, {
        spaceId: space.id,
        userId: actor.userId,
        draft: { ...target.draft, version: current.version },
        existingId: id,
        author: 'human',
      })
    }))
  }

  createEdge(actor: MemoryActor, draft: EdgeDraft, spaceId?: string): Promise<MemoryEdge> {
    return inStore(() => this.core.transaction(async (core, session) => {
      const space = await spaces.requireSpace(core, session, actor.tenantId, actor.userId, spaceId, true, false)
      return nodes.saveEdge(core, session, space.id, draft)
    }))
  }

  deleteEdge(actor: MemoryActor, id: string): Promise<void> {
    return inStore(() => this.core.transaction((core, session) => nodes.deleteEdge(core, session, actor.tenantId, actor.userId, id)))
  }
}
