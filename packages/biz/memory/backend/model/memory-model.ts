/**
 * 行形状与命令形状。
 *
 * 与 `shared/models.ts` 的区别：这里描述的是**库里的行**与**服务接收的命令**，
 * 允许出现 `snake_case` 列名、`null` 与 `unknown`；`shared/models.ts` 描述的是
 * **对外 JSON**，一律 `camelCase`、可选键缺省即不出现。两者刻意分开 —— 合成一份
 * 会让「库里有没有这一列」与「响应里有没有这个键」互相牵连。
 */
import type {
  CompilationResult,
  MemoryEdge,
  MemoryNode,
  NodeKind,
  ShareLink,
  SourceStatus,
  SourceView,
  SpaceRole,
  SshStatus,
  WikiRevision,
} from '../../shared/index.ts'

export type Row = Record<string, unknown>

export interface AccessContext {
  readonly tenantId: string
  readonly userId: string
  /** 后台工作身份；`claim/submit/fail` 只认它。 */
  readonly worker: boolean
}

export interface SpaceRow {
  readonly id: string
  readonly title: string
  readonly personal: boolean
  readonly role: SpaceRole
  readonly modelBinding: string | null
}

export interface NodeRow {
  readonly id: string
  readonly title: string
  readonly kind: NodeKind
  readonly content: string
  readonly url: string
  readonly tags: string[]
  readonly version: number
  readonly updatedAt: number
}

export interface SourceRow {
  readonly id: string
  readonly spaceId: string
  readonly createdBy: string
  readonly requestId: string
  readonly reference: string
  readonly ciphertext: Uint8Array
  readonly status: SourceStatus
  readonly origin: string
  readonly error: string | null
  readonly updatedAt: number
}

export interface SecretRow {
  readonly id: string
  readonly sourceId: string
  readonly spaceId: string
  readonly label: string
  readonly ciphertext: Uint8Array
  readonly ownerId: string
  readonly canReveal: boolean
  readonly canManage: boolean
}

export interface TaskRow {
  readonly id: string
  readonly spaceId: string
  readonly actorId: string
  readonly state: string
  readonly attempts: number
  readonly availableAt: number
  readonly lease: string | null
  readonly leaseUntil: number | null
  readonly workerId: string | null
  readonly result: CompilationResult | null
  readonly error: string | null
  readonly reference: string
}

export interface SshHostRow {
  readonly id: string
  readonly alias: string
  readonly hostname: string
  readonly user: string
  readonly port: number
  readonly identityFile: string
  readonly proxyJump: string
  readonly proxyCommand: string
  readonly deviceId: string
  readonly deviceLabel: string
  readonly status: SshStatus
  readonly lastError: string | null
  readonly version: number
  readonly updatedAt: number
}

export type { MemoryEdge, MemoryNode, NodeKind, ShareLink, SourceStatus, SourceView, WikiRevision }
