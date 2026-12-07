/**
 * 旧库 → 本仓的记忆图谱映射规则（**纯函数**，不碰 IO）。
 *
 * ## 为什么不是「SQL 直搬」
 *
 * 两套库有四处不能直搬的差异，都在这里显式处理，而不是在 SQL 里写 CASE：
 *
 * 1. **密文格式不同**：旧密文要先用 `legacy-envelope.ts` 解开，再用新
 *    `NOTE_VAULT_KEY` 重封（`purpose` 语义保持一致：`<space>/source/<id>`、
 *    `<space>/secret/<id>`）。搬过去的是**原文**，不是密文字节。
 * 2. **空间模型不同**：旧库是「一租户一实例」，`plugin_memory_spaces` 没有租户列；
 *    本仓是多租户单实例。所以每个旧空间要显式映射到「本仓租户里的一个空间 ID」。
 *    **节点 / 来源 / 秘密的 ID 全部保留** —— 它们是旧分享链接与引用的对齐键。
 * 3. **`created_by` 是旧插件里的用户 UUID**（`4e8fd5a4-…`），本仓是数字用户 ID（`1`）。
 *    映射由 `actorOf` 给，查不到就抛错，不静默回落到某个人。
 * 4. **任务租约是临时的**：旧库的 `lease / lease_until / worker_id` 只对旧进程有意义。
 *    搬过去一律清成「可被新进程领取」的 pending —— 保留租约等于让一个已不存在的
 *    worker 继续独占任务，新进程要白等到过期。
 *
 * ## 幂等
 *
 * 计划本身不写库；落库那一步每条都按主键 `ON CONFLICT DO NOTHING`（见 `import.ts`），
 * 重复跑不产生新行、不覆盖已在用数据。`--dry-run` 只算计划不写库。
 */
export type LegacyStatus =
  | 'pending' | 'quarantined' | 'processing' | 'complete'
  | 'conflict' | 'failed' | 'deleted' | 'recorded'

export type LegacyKind = 'NOTE' | 'CONCEPT' | 'PERSON' | 'EVENT' | 'SOURCE' | 'PROJECT'
export type LegacyAuthor = 'human' | 'model' | 'source'

export interface LegacySpaceRow {
  readonly id: string
  readonly title: string
  readonly personal_owner: string | null
  readonly created_by: string
}

export interface LegacyNodeRow {
  readonly id: string
  readonly title: string
  readonly kind: LegacyKind
  readonly content: string
  readonly url: string
  readonly tags: readonly string[]
  readonly version: number
  readonly updated_at: number
}

export interface LegacyOwnershipRow {
  readonly node_id: string
  readonly space_id: string
  readonly created_by: string
  readonly author_type: string
}

export interface LegacySourceRow {
  readonly id: string
  readonly space_id: string
  readonly created_by: string
  readonly request_id: string
  readonly reference: string
  readonly status: LegacyStatus
  readonly origin: 'chat' | 'note' | 'import'
  readonly error: string | null
  readonly updated_at: number
}

export interface LegacySecretRow {
  readonly id: string
  readonly source_id: string
  readonly space_id: string
  readonly label: string
  readonly owner_id: string
}

export interface LegacyTaskRow {
  readonly id: string
  readonly space_id: string
  readonly actor_id: string
  readonly state: 'pending' | 'running' | 'complete' | 'failed' | 'cancelled' | 'conflict'
  readonly attempts: number
  readonly available_at: number
  readonly result: unknown
  readonly error: string | null
}

export interface LegacyRevisionRow {
  readonly id: string
  readonly node_id: string
  readonly version: number
  readonly draft: unknown
  readonly author_id: string
  readonly author_type: string
  readonly source_id: string | null
  readonly updated_at: number
}

export interface LegacyEdgeRow {
  readonly id: string
  readonly source: string
  readonly target: string
  readonly relation: string
  readonly evidence: string
}

export interface LegacyEvidenceRow {
  readonly node_id: string
  readonly source_id: string
}

export interface PlanInput {
  readonly spaces: readonly LegacySpaceRow[]
  readonly nodes: readonly LegacyNodeRow[]
  readonly ownership: readonly LegacyOwnershipRow[]
  readonly sources: readonly LegacySourceRow[]
  readonly secrets: readonly LegacySecretRow[]
  readonly tasks: readonly LegacyTaskRow[]
  readonly revisions: readonly LegacyRevisionRow[]
  readonly edges: readonly LegacyEdgeRow[]
  readonly evidence: readonly LegacyEvidenceRow[]
}

export interface PlanOptions {
  /** 旧空间 ID → 本仓空间 ID。**必须已存在**（由调用方先建好或选出）。 */
  readonly spaceOf: (legacySpaceId: string) => string
  /** 旧用户 UUID → 本仓用户 ID。查不到就抛错。 */
  readonly actorOf: (legacyUserId: string) => string
}

export interface PlannedOwnership {
  readonly nodeId: string
  readonly spaceId: string
  readonly createdBy: string
  readonly authorType: LegacyAuthor
}

export interface MigrationPlan {
  readonly spaceIds: readonly string[]
  readonly nodes: readonly LegacyNodeRow[]
  readonly ownership: readonly PlannedOwnership[]
  readonly sources: readonly LegacySourceRow[]
  readonly secrets: readonly LegacySecretRow[]
  readonly tasks: readonly LegacyTaskRow[]
  readonly revisions: readonly LegacyRevisionRow[]
  readonly edges: readonly LegacyEdgeRow[]
  readonly evidence: readonly LegacyEvidenceRow[]
  readonly skipped: readonly { readonly table: string; readonly id: string; readonly reason: string }[]
}

const SOURCE_STATUSES = [
  'pending', 'quarantined', 'processing', 'complete', 'conflict', 'failed', 'deleted', 'recorded',
] as const

const TASK_STATES = ['pending', 'running', 'complete', 'failed', 'cancelled', 'conflict'] as const

const NODE_KINDS = ['NOTE', 'CONCEPT', 'PERSON', 'EVENT', 'SOURCE', 'PROJECT'] as const

const ORIGINS = ['chat', 'note', 'import'] as const

function authorTypeOf(value: string): LegacyAuthor {
  if (value === 'model' || value === 'source' || value === 'human') return value
  throw new Error(`未知的作者类型 "${value}"：只认 human / model / source`)
}

function assertOneOf<T extends string>(value: string, allowed: readonly T[], label: string): T {
  if (!(allowed as readonly string[]).includes(value)) {
    throw new Error(`未知的${label} "${value}"：只认 ${allowed.join(' / ')}`)
  }
  return value as T
}

/**
 * 组装计划。
 *
 * 不在这里解密密文 —— 计划只描述「搬哪些行」。密文由调用方带着走
 * （`import.ts` 里才重封），所以 `--dry-run` 不需要 `NOTE_VAULT_KEY`。
 */
export function planMigration(legacy: PlanInput, options: PlanOptions): MigrationPlan {
  const skipped: { table: string; id: string; reason: string }[] = []
  const nodeIds = new Set(legacy.nodes.map((node) => node.id))
  const sourceIds = new Set(legacy.sources.map((source) => source.id))
  const spaceIds = new Set<string>()

  for (const space of legacy.spaces) spaceIds.add(options.spaceOf(space.id))

  const nodes: LegacyNodeRow[] = []
  for (const node of legacy.nodes) {
    assertOneOf(node.kind, NODE_KINDS, '节点类型')
    if (node.id.length !== 32) throw new Error(`节点 ID 不是 32 位十六进制：${node.id}`)
    if (node.title.length < 1 || node.title.length > 160) {
      skipped.push({ table: 'memory_nodes', id: node.id, reason: `标题长度 ${String(node.title.length)} 超出 1..160` })
      continue
    }
    nodes.push(node)
  }
  const keptNodeIds = new Set(nodes.map((node) => node.id))

  const ownership: PlannedOwnership[] = []
  for (const row of legacy.ownership) {
    if (!keptNodeIds.has(row.node_id)) {
      skipped.push({ table: 'memory_ownership', id: row.node_id, reason: '节点不在计划里' })
      continue
    }
    ownership.push({
      nodeId: row.node_id,
      spaceId: options.spaceOf(row.space_id),
      createdBy: options.actorOf(row.created_by),
      authorType: authorTypeOf(row.author_type),
    })
  }

  const sources: LegacySourceRow[] = []
  for (const row of legacy.sources) {
    if (!keptNodeIds.has(row.id)) {
      skipped.push({ table: 'memory_sources', id: row.id, reason: '缺少同名节点行' })
      continue
    }
    sources.push({
      ...row,
      status: assertOneOf(row.status, SOURCE_STATUSES, '来源状态'),
      origin: assertOneOf(row.origin, ORIGINS, '来源渠道'),
    })
  }
  const keptSourceIds = new Set(sources.map((row) => row.id))

  const secrets = legacy.secrets.filter((row) => {
    if (keptSourceIds.has(row.source_id)) return true
    skipped.push({ table: 'memory_secrets', id: row.id, reason: `来源 ${row.source_id} 不在计划里` })
    return false
  })

  const tasks: LegacyTaskRow[] = []
  for (const task of legacy.tasks) {
    if (!keptSourceIds.has(task.id)) {
      skipped.push({ table: 'memory_tasks', id: task.id, reason: '缺少同名来源' })
      continue
    }
    const state = assertOneOf(task.state, TASK_STATES, '任务状态')
    tasks.push({
      ...task,
      state,
      // 旧租约只对旧进程有意义：待领取的任务把 `attempts` 清零（新进程从头算），
      // 其它状态保留原次数用于展示。
      attempts: state === 'pending' ? 0 : task.attempts,
    })
  }

  const revisions = legacy.revisions.filter((row) => {
    if (keptNodeIds.has(row.node_id)) return true
    skipped.push({ table: 'memory_revisions', id: row.id, reason: '节点不在计划里' })
    return false
  })

  const edges = legacy.edges.filter((row) => {
    if (keptNodeIds.has(row.source) && keptNodeIds.has(row.target)) return true
    skipped.push({ table: 'memory_edges', id: row.id, reason: '端点不在计划里' })
    return false
  })

  const evidence = legacy.evidence.filter((row) => {
    if (keptNodeIds.has(row.node_id) && keptSourceIds.has(row.source_id)) return true
    skipped.push({
      table: 'memory_evidence',
      id: `${row.node_id}→${row.source_id}`,
      reason: '节点或来源不在计划里',
    })
    return false
  })

  return {
    spaceIds: [...spaceIds],
    nodes,
    ownership,
    sources,
    secrets,
    tasks,
    revisions,
    edges,
    evidence,
    skipped,
  }
}
