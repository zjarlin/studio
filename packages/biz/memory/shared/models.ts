/**
 * 随心记的对外契约。
 *
 * 逐字段照搬 aio 插件（`aio-plugin-agent-memory`）`shared/rust/src/*.rs` 的
 * `serde(rename_all = "camelCase")` 形状：字段名、默认值、取值范围、乃至
 * 「可选键有值才出现」这一点都保持一致 —— 前端页面与图谱组件是按这套形状写的，
 * 换一套命名等于把所有调用点重写一遍，而收益为零。
 *
 * 本文件**只有类型与纯常量**：没有 IO、没有 DI、不 import 任何运行时包。
 * 后端 `backend/` 与前端 `frontend/` 共用它，所以它必须能在浏览器里求值。
 */

/** 节点类型。`SOURCE` 只能由收件管线写入，人工编辑会被拒绝。 */
export const NODE_KINDS = ['NOTE', 'CONCEPT', 'PERSON', 'EVENT', 'SOURCE', 'PROJECT'] as const
export type NodeKind = (typeof NODE_KINDS)[number]

/** 模型结果只允许这五种；`SOURCE` 由收件管线独占。 */
export const EDITABLE_NODE_KINDS = ['NOTE', 'CONCEPT', 'PERSON', 'EVENT', 'PROJECT'] as const

/** 空间角色。`OWNER` / `EDITOR` 可写，`READER` 只读。 */
export const SPACE_ROLES = ['OWNER', 'EDITOR', 'READER'] as const
export type SpaceRole = (typeof SPACE_ROLES)[number]

/**
 * 来源状态机。
 *
 * `recorded` 表示「明确问候或查找的纯文本对话」——收件事务直接保留该状态，
 * 不生成整理任务、不参与普通检索与图谱。它是**终态**，不是「已完成」的别名。
 */
export const SOURCE_STATUSES = [
  'pending',
  'quarantined',
  'processing',
  'complete',
  'conflict',
  'failed',
  'deleted',
  'recorded',
] as const
export type SourceStatus = (typeof SOURCE_STATUSES)[number]

export const SOURCE_ORIGINS = ['chat', 'note', 'import'] as const
export type SourceOrigin = (typeof SOURCE_ORIGINS)[number]

export const SSH_STATUSES = ['draft', 'registered', 'applied', 'verified', 'error'] as const
export type SshStatus = (typeof SSH_STATUSES)[number]

export interface MemoryNode {
  id: string
  title: string
  kind: NodeKind
  content: string
  url: string
  tags: string[]
  version: number
  updatedAt: number
  aliases: string[]
}

export interface NodeDraft {
  title: string
  kind?: NodeKind
  content?: string
  url?: string
  tags?: string[]
  /** 编辑时必须携带当前版本；新建时忽略。 */
  version?: number
  aliases?: string[]
}

export interface MemoryEdge {
  id: string
  source: string
  target: string
  relation: string
  evidence: string
}

export interface EdgeDraft {
  source: string
  target: string
  relation: string
  evidence?: string
}

export interface MemoryGraph {
  nodes: MemoryNode[]
  edges: MemoryEdge[]
  total: number
  truncated: boolean
}

export interface SearchRequest {
  query?: string
  kind?: NodeKind
  limit?: number
}

export interface RecallRequest {
  query: string
  limit?: number
  excludeIds?: string[]
}

export interface VisibilityRequest {
  nodeIds: string[]
}

export interface ImportRequest {
  requestId: string
  title: string
  text: string
  url?: string
}

export interface ImportResult {
  source: SourceView
  linkedNodes: number
}

export interface ContextRequest {
  nodeIds: string[]
  depth?: number
  maxCharacters?: number
}

export interface ContextResult {
  markdown: string
  nodeIds: string[]
  truncated: boolean
}

export interface WikiRevision {
  version: number
  draft: NodeDraft
  authorId: string
  authorType: string
  sourceId: string | null
  updatedAt: number
}

export interface RollbackRequest {
  version: number
  currentVersion: number
}

export interface MemorySpace {
  id: string
  title: string
  personal: boolean
  role: SpaceRole
  modelBinding: string | null
}

export interface SpaceDraft {
  title: string
  modelBinding?: string
}

export interface SpaceMember {
  userId: string
  role: SpaceRole
}

export interface MemberDraft {
  userId: string
  role: SpaceRole
}

export interface SecretGrant {
  userId: string
  reveal?: boolean
  manage?: boolean
}

export interface RevealedSecret {
  value: string
}

export interface SecretSummary {
  id: string
  label: string
  sourceId: string
  canReveal: boolean
  canManage: boolean
}

export interface AttachmentDraft {
  filename: string
  contentType: string
  /** `data:image/png;base64,…` */
  dataUrl: string
}

export interface AttachmentSummary {
  id: string
  sourceId: string
  filename: string
  contentType: string
  sizeBytes: number
  sha256: string
  createdAt: number
}

export interface AttachmentData {
  filename: string
  contentType: string
  dataUrl: string
}

export interface CaptureRequest {
  requestId: string
  text: string
  spaceId?: string
  origin?: SourceOrigin
  reference?: string
  clarifies?: string
  images?: AttachmentDraft[]
  deduplicate?: boolean
}

export interface SourceView {
  id: string
  spaceId: string
  text: string
  status: SourceStatus
  createdBy: string
  updatedAt: number
  secrets: SecretSummary[]
  error: string | null
  title: string
  version: number
  origin: string
  canEdit: boolean
  canDelete: boolean
  attachments: AttachmentSummary[]
}

export interface SourceUpdate {
  text: string
  version: number
}

export interface ShareLink {
  /** 站内绝对路径（`/memory/share/…`）；调用方用当前站点 origin 拼完整外链。 */
  path: string
  expiresAt: number
}

export interface ShareRequest {
  expiresInSeconds?: number
}

export interface SourceQuery {
  spaceId?: string
  distinct?: boolean
  query?: string
  status?: string
  offset?: number
  limit?: number
}

export interface SourceList {
  sources: SourceView[]
  truncated: boolean
  total: number
}

export interface TaskRequest {
  spaceId: string
}

export interface CompilationTask {
  id: string
  lease: string
  source: SourceView
  existing: MemoryNode[]
  modelBinding: string | null
  instructions: string
}

export interface EntryProposal {
  draft: NodeDraft
  existingId?: string | null
  baseVersion?: number | null
  secretIds?: string[]
}

export interface RelationProposal {
  sourceIndex: number
  targetIndex: number
  relation: string
  evidence?: string
}

export interface CompilationResult {
  entries: EntryProposal[]
  relations?: RelationProposal[]
  needsReview?: boolean
}

export interface TaskSubmission {
  lease: string
  result: CompilationResult
}

export interface TaskFailure {
  lease: string
  code?: string
}

export interface ReviewRequest {
  accept: boolean
  versions?: Record<string, number>
}

export interface RouteRequest {
  sourceId: string
}

export interface MemoryReference {
  id: string
  title: string
}

export interface ChatRoute {
  route: string
  reply: string | null
  context: string
  citations: MemoryReference[]
  matchedNodeIds: string[]
  activatedNodeIds: string[]
}

export interface ActivationRequest {
  nodeIds?: string[]
}

export interface SshHost {
  id: string
  alias: string
  hostname: string
  user: string
  port: number
  identityFile: string
  proxyJump: string
  proxyCommand: string
  deviceId: string
  deviceLabel: string
  status: SshStatus
  lastError: string | null
  version: number
  updatedAt: number
}

export interface SshHostDraft {
  alias: string
  hostname: string
  user: string
  port?: number
  identityFile?: string
  proxyJump?: string
  proxyCommand?: string
  deviceId: string
  version?: number
}

export interface SshDevice {
  id: string
  label: string
  platform: string
  status: string
  lastSeen: number | null
}

export interface SshImportDraft {
  deviceId: string
}

export interface SshImportResult {
  imported: SshHost[]
  skipped: string[]
  message: string
}

export interface SshApplyResult {
  host: SshHost
  message: string
  publicKey?: string | null
}

/** 节点类型的展示名（只用于界面，不参与协议）。 */
export const NODE_KIND_LABELS: Readonly<Record<NodeKind, string>> = {
  NOTE: '笔记',
  CONCEPT: '概念',
  PERSON: '人物',
  EVENT: '事件',
  SOURCE: '来源',
  PROJECT: '项目',
}

export const SOURCE_STATUS_LABELS: Readonly<Record<SourceStatus, string>> = {
  pending: '待整理',
  quarantined: '保密暂存',
  processing: '整理中',
  complete: '已完成',
  conflict: '待核实',
  failed: '失败',
  deleted: '已删除',
  recorded: '已记录',
}

/** 默认值与旧插件的 `serde(default = …)` 逐项对齐。 */
export const DEFAULT_SOURCE_LIMIT = 200
export const DEFAULT_RECALL_LIMIT = 8
export const DEFAULT_SEARCH_LIMIT = 200
export const DEFAULT_CONTEXT_DEPTH = 1
export const DEFAULT_CONTEXT_CHARACTERS = 16_000
export const DEFAULT_SHARE_SECONDS = 86_400
export const MIN_SHARE_SECONDS = 300
export const MAX_SHARE_SECONDS = 31_536_000
export const TASK_LEASE_MILLIS = 180_000
export const TASK_MAX_ATTEMPTS = 5
