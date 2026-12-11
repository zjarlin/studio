import { namedResultOf } from '@zjarlin/tgm-ext/backend'
/**
 * 知识节点与关系。
 *
 * 这一层是旧插件 `store.rs` + `nodes.rs` 的 TS 版，语义逐条对齐：
 *
 * - `VISIBLE` 判据 = 「归属当前空间」∧「自身不是 deleted 来源」∧「不挂在 deleted 来源的证据上」；
 * - 读节点必须走 `requireNodeSpace`（先查归属，再按空间重鉴权），**不能**只凭 ID；
 * - 编辑必须带当前版本（`version`），否则 409；`SOURCE` 只能由收件管线写；
 * - 每次写都落一条 `memory_revisions`，回滚 = 取旧修订、按新版本再写一次。
 *
 * 与旧插件的差异只有一处：`memory_ownership` 上没有空间外键到租户，租户隔离靠
 * `requireSpace` 的查询条件（`s.tenant_id = ?`）。所以「节点归属的空间」与
 * 「当前租户」必须在同一个事务里都查一次 —— 这里通过 `requireNodeSpace` 保证。
 */
import type { MemoryEdge, MemoryNode, NodeDraft, NodeKind, SearchRequest } from '../../shared/index.ts'
import { NODE_KINDS, EDITABLE_NODE_KINDS } from '../../shared/index.ts'
import { inputError, missingRecord, staleRecord, requireId } from '../service/errors.ts'
import {
  boolOf,
  jsonOf,
  likePattern,
  numberOf,
  textOf,
  type Core,
  type MemorySession,
} from './core.ts'
import { requireNodeSpace } from './spaces.ts'

export function parseKind(value: unknown): NodeKind {
  const kind = textOf(value)
  if ((NODE_KINDS as readonly string[]).includes(kind)) return kind as NodeKind
  throw inputError('未知节点类型')
}

export function kindName(kind: NodeKind): string {
  return kind
}

function distinct(values: readonly string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const value of values) {
    const trimmed = value.trim()
    if (trimmed === '' || seen.has(trimmed)) continue
    seen.add(trimmed)
    out.push(trimmed)
  }
  return out
}

/** 节点草稿校验（旧插件 `validate_draft` 逐条对齐，含文案）。 */
export function validateDraft(draft: NodeDraft): Required<Omit<NodeDraft, 'version'>> & { version?: number } {
  const title = (draft.title ?? '').trim()
  if (title.length === 0 || [...title].length > 160) throw inputError('标题须为 1 至 160 个字符')
  const content = draft.content ?? ''
  if ([...content].length > 100_000) throw inputError('正文不能超过 100000 个字符')
  const url = (draft.url ?? '').trim()
  if (url.length > 2048 || (url !== '' && !url.startsWith('https://') && !url.startsWith('http://'))) {
    throw inputError('来源地址须为 HTTP 或 HTTPS URL')
  }
  const tags = distinct(draft.tags ?? [])
  if (tags.length > 12 || tags.some((tag) => [...tag].length < 1 || [...tag].length > 32)) {
    throw inputError('最多 12 个标签，每个不超过 32 个字符')
  }
  const aliases = distinct(draft.aliases ?? [])
  if (aliases.length > 16 || aliases.some((alias) => [...alias].length < 1 || [...alias].length > 160)) {
    throw inputError('最多 16 个别名，每个不超过 160 个字符')
  }
  const kind = draft.kind ?? 'NOTE'
  const base = { title, content, url, tags, aliases, kind }
  return draft.version === undefined ? base : { ...base, version: draft.version }
}

export function validateEdge(draft: {
  source: string
  target: string
  relation: string
  evidence?: string
}): { source: string; target: string; relation: string; evidence: string } {
  requireId(draft.source)
  requireId(draft.target)
  if (draft.source === draft.target) throw inputError('关系的两个节点不能相同')
  const relation = (draft.relation ?? '').trim()
  if ([...relation].length < 1 || [...relation].length > 48) throw inputError('关系名称须为 1 至 48 个字符')
  const evidence = draft.evidence ?? ''
  if ([...evidence].length > 2000) throw inputError('关系依据不能超过 2000 个字符')
  return { source: draft.source, target: draft.target, relation, evidence }
}

/** `VISIBLE` 判据的唯一实现。`alias` 是节点表在该语句里的别名。 */
export function visibleClause(core: Core, b: ReturnType<Core['sql']['bindings']>, spaceId: string, alias = 'n'): string {
  const space = b.add(spaceId)
  return `EXISTS (SELECT 1 FROM memory_ownership o WHERE o.node_id = ${alias}.id AND o.space_id = ${space})
    AND NOT EXISTS (SELECT 1 FROM memory_sources s WHERE s.id = ${alias}.id AND s.status = 'deleted')
    AND NOT EXISTS (SELECT 1 FROM memory_evidence e JOIN memory_sources s ON s.id = e.source_id
                    WHERE e.node_id = ${alias}.id AND s.status = 'deleted')`
}

interface NodeQueryRow {
  readonly id: unknown
  readonly title: unknown
  readonly kind: unknown
  readonly content: unknown
  readonly url: unknown
  readonly tags: unknown
  readonly version: unknown
  readonly updated_at: unknown
}

async function nodeOf(core: Core, session: MemorySession, row: NodeQueryRow): Promise<MemoryNode> {
  const id = textOf(row.id)
  const b = core.sql.bindings()
  const aliases = namedResultOf<{ readonly alias: unknown }>(await session.sql.rawSql(
    core.sql.sql(`SELECT alias FROM memory_aliases WHERE node_id = ${b.add(id)} ORDER BY alias`),
    b.bindings,
  ))
  return {
    id,
    title: textOf(row.title),
    kind: parseKind(row.kind),
    content: textOf(row.content),
    url: textOf(row.url),
    tags: jsonOf<string[]>(row.tags, []),
    version: numberOf(row.version, 1),
    updatedAt: numberOf(row.updated_at),
    aliases: aliases.rows.map((item) => textOf(item.alias)),
  }
}

export async function getNode(
  core: Core,
  session: MemorySession,
  spaceId: string,
  id: string,
): Promise<MemoryNode> {
  requireId(id)
  const b = core.sql.bindings()
  const visible = visibleClause(core, b, spaceId)
  const sql = core.sql.sql(
    `SELECT n.id, n.title, n.kind, n.content, n.url, n.tags, n.version, n.updated_at
       FROM memory_nodes n
      WHERE ${visible} AND n.id = ${b.add(id)}`,
  )
  const { rows } = namedResultOf<NodeQueryRow>(await session.sql.rawSql(sql, b.bindings))
  const row = rows[0]
  if (row === undefined) throw missingRecord()
  return nodeOf(core, session, row)
}

/** 节点是否在空间内可见（用于 `visibility` 与 `links` 的批量判定）。 */
export function visibilityClause(core: Core, b: ReturnType<Core['sql']['bindings']>, spaceId: string, idPlaceholders: string): string {
  // 每个 id 一个占位符，拼成 `IN ($n,$n+1,…)`；VISIBLE 里再绑一次 space。
  const visible = visibleClause(core, b, spaceId)
  return `SELECT n.id FROM memory_nodes n WHERE ${visible} AND n.id IN ${idPlaceholders}`
}

export async function visibleIds(
  core: Core,
  session: MemorySession,
  spaceId: string,
  ids: readonly string[],
): Promise<string[]> {
  if (ids.length > 400) throw inputError('引用数量超出限制')
  for (const id of ids) requireId(id)
  if (ids.length === 0) return []
  const b = core.sql.bindings()
  const list = b.list(ids)
  const { rows } = namedResultOf<{ readonly id: unknown }>(await session.sql.rawSql(
    core.sql.sql(visibilityClause(core, b, spaceId, list)),
    b.bindings,
  ))
  return [...new Set(rows.map((row) => textOf(row.id)))].sort()
}

export async function saveNode(
  core: Core,
  session: MemorySession,
  options: {
    spaceId: string
    userId: string
    draft: NodeDraft
    existingId?: string
    author: 'human' | 'model' | 'source'
    sourceId?: string
  },
): Promise<MemoryNode> {
  const value = validateDraft(options.draft)
  const id = options.existingId ?? randomId()
  if (options.existingId !== undefined) {
    const current = await getNode(core, session, options.spaceId, options.existingId)
    if (options.author !== 'source' && current.kind === 'SOURCE') {
      throw inputError('来源只能通过收件管线新增或修订')
    }
    if (value.version === undefined) throw inputError('编辑时必须携带当前版本')
    const b = core.sql.bindings()
    const sql = core.sql.sql(
      `UPDATE memory_nodes
          SET title = ${b.add(value.title)}, kind = ${b.add(value.kind)}, content = ${b.add(value.content)},
              url = ${b.add(value.url)}, tags = ${b.add(JSON.stringify(value.tags))},
              updated_at = ${b.add(core.now())}, version = version + 1
        WHERE id = ${b.add(id)} AND version = ${b.add(value.version)}`,
    )
    const changed = namedResultOf(await session.sql.rawSql(sql, b.bindings))
    if (changed.rowCount === 0) throw staleRecord()
    const o = core.sql.bindings()
    namedResultOf(await session.sql.rawSql(
      core.sql.sql(`UPDATE memory_ownership SET author_type = ${o.add(options.author)} WHERE node_id = ${o.add(id)}`),
      o.bindings,
    ))
  } else {
    if (options.author !== 'source' && value.kind === 'SOURCE') {
      throw inputError('来源只能通过收件管线新增或修订')
    }
    if (!(EDITABLE_NODE_KINDS as readonly string[]).includes(value.kind) && options.author !== 'source') {
      throw inputError('来源只能通过收件管线新增或修订')
    }
    const b = core.sql.bindings()
    namedResultOf(await session.sql.rawSql(
      core.sql.sql(
        `INSERT INTO memory_nodes (id, title, kind, content, url, tags, updated_at)
         VALUES (${b.add(id)}, ${b.add(value.title)}, ${b.add(value.kind)}, ${b.add(value.content)},
                 ${b.add(value.url)}, ${b.add(JSON.stringify(value.tags))}, ${b.add(core.now())})`,
      ),
      b.bindings,
    ))
    const o = core.sql.bindings()
    namedResultOf(await session.sql.rawSql(
      core.sql.sql(
        `INSERT INTO memory_ownership (node_id, space_id, created_by, author_type)
         VALUES (${o.add(id)}, ${o.add(options.spaceId)}, ${o.add(options.userId)}, ${o.add(options.author)})`,
      ),
      o.bindings,
    ))
  }
  const a = core.sql.bindings()
  namedResultOf(await session.sql.rawSql(
    core.sql.sql(`DELETE FROM memory_aliases WHERE node_id = ${a.add(id)}`),
    a.bindings,
  ))
  for (const alias of value.aliases) {
    const item = core.sql.bindings()
    namedResultOf(await session.sql.rawSql(
      core.sql.sql(`INSERT INTO memory_aliases (node_id, alias) VALUES (${item.add(id)}, ${item.add(alias)})`),
      item.bindings,
    ))
  }
  const result = await getNode(core, session, options.spaceId, id)
  const revisionId = randomId()
  const r = core.sql.bindings()
  namedResultOf(await session.sql.rawSql(
    core.sql.sql(
      `INSERT INTO memory_revisions (id, node_id, version, draft, author_id, author_type, source_id, updated_at)
       VALUES (${r.add(revisionId)}, ${r.add(id)}, ${r.add(result.version)}, ${r.add(JSON.stringify({ ...value, version: result.version }))},
               ${r.add(options.userId)}, ${r.add(options.author)}, ${r.add(options.sourceId ?? null)}, ${r.add(core.now())})`,
    ),
    r.bindings,
  ))
  /**
   * 模型整理的修订要记下「当时依据的是哪一版来源」。
   *
   * 这一行不是可选元数据：来源被重新编辑后，旧修订必须能回答「当时用的是第几版」，
   * 否则待核实列表里两轮模型结果无法区分先后。旧插件 `store.rs` 在同一事务里写它。
   */
  if (options.sourceId !== undefined) {
    const sv = core.sql.bindings()
    const source = namedResultOf<{ readonly version: unknown }>(await session.sql.rawSql(
      core.sql.sql(`SELECT version FROM memory_nodes WHERE id = ${sv.add(options.sourceId)}`),
      sv.bindings,
    ))
    const linked = core.sql.bindings()
    namedResultOf(await session.sql.rawSql(
      core.sql.sql(
        `INSERT INTO memory_revision_sources (revision_id, source_id, source_version)
         VALUES (${linked.add(revisionId)}, ${linked.add(options.sourceId)}, ${linked.add(numberOf(source.rows[0]?.version))})`,
      ),
      linked.bindings,
    ))
  }
  return result
}

export async function deleteNode(
  core: Core,
  session: MemorySession,
  tenantId: string,
  userId: string,
  id: string,
): Promise<void> {
  const space = await requireNodeSpace(core, session, tenantId, userId, id, true)
  const lock = core.sql.bindings()
  namedResultOf(await session.sql.rawSql(
    core.sql.sql(`SELECT id FROM memory_tasks WHERE id = ${lock.add(id)} ${core.sql.lock('update')}`),
    lock.bindings,
  ))
  await getNode(core, session, space.id, id)
  const s = core.sql.bindings()
  const source = namedResultOf<{ readonly n: unknown }>(await session.sql.rawSql(
    core.sql.sql(`SELECT COUNT(*) AS n FROM memory_sources WHERE id = ${s.add(id)}`),
    s.bindings,
  ))
  if (numberOf(source.rows[0]?.n) > 0) {
    const u = core.sql.bindings()
    namedResultOf(await session.sql.rawSql(
      core.sql.sql(
        `UPDATE memory_sources SET status = 'deleted', ciphertext = ${u.add(new Uint8Array(0))}, updated_at = ${u.add(core.now())}
          WHERE id = ${u.add(id)}`,
      ),
      u.bindings,
    ))
    const n = core.sql.bindings()
    namedResultOf(await session.sql.rawSql(
      core.sql.sql(
        `UPDATE memory_nodes SET content = '', title = '已删除来源', version = version + 1 WHERE id = ${n.add(id)}`,
      ),
      n.bindings,
    ))
    const x = core.sql.bindings()
    namedResultOf(await session.sql.rawSql(core.sql.sql(`DELETE FROM memory_secrets WHERE source_id = ${x.add(id)}`), x.bindings))
    const t = core.sql.bindings()
    namedResultOf(await session.sql.rawSql(
      core.sql.sql(
        `UPDATE memory_tasks SET state = 'cancelled', lease = NULL, result = NULL WHERE id = ${t.add(id)}`,
      ),
      t.bindings,
    ))
    const r = core.sql.bindings()
    namedResultOf(await session.sql.rawSql(core.sql.sql(`DELETE FROM memory_revisions WHERE node_id = ${r.add(id)}`), r.bindings))
    return
  }
  const d = core.sql.bindings()
  namedResultOf(await session.sql.rawSql(core.sql.sql(`DELETE FROM memory_nodes WHERE id = ${d.add(id)}`), d.bindings))
}

export async function links(
  core: Core,
  session: MemorySession,
  spaceId: string,
  ids: readonly string[],
  internalOnly: boolean,
): Promise<MemoryEdge[]> {
  if (ids.length === 0) return []
  if (ids.length > 200) throw inputError('一次最多查询 200 个节点')
  const visible = await visibleIds(core, session, spaceId, ids)
  if (visible.length !== ids.length) throw missingRecord()
  const b = core.sql.bindings()
  const list = b.list(ids)
  const operator = internalOnly ? 'AND' : 'OR'
  const visibleSql = visibleClause(core, b, spaceId)
  const { rows } = namedResultOf<Record<string, unknown>>(await session.sql.rawSql(
    core.sql.sql(
      `SELECT e.id, e.source, e.target, e.relation, e.evidence
         FROM memory_edges e
        WHERE (e.source IN ${list} ${operator} e.target IN ${list})
          AND e.source IN (SELECT n.id FROM memory_nodes n WHERE ${visibleSql})
          AND e.target IN (SELECT n.id FROM memory_nodes n WHERE ${visibleSql})
        ORDER BY e.id LIMIT 801`,
    ),
    b.bindings,
  ))
  return rows.map((row) => ({
    id: textOf(row.id),
    source: textOf(row.source),
    target: textOf(row.target),
    relation: textOf(row.relation),
    evidence: textOf(row.evidence),
  }))
}

export async function saveEdge(
  core: Core,
  session: MemorySession,
  spaceId: string,
  draft: { source: string; target: string; relation: string; evidence?: string },
): Promise<MemoryEdge> {
  const value = validateEdge(draft)
  const visible = await visibleIds(core, session, spaceId, [value.source, value.target])
  if (visible.length !== 2) throw missingRecord()
  const b = core.sql.bindings()
  const id = randomId()
  namedResultOf(await session.sql.rawSql(
    core.sql.sql(
      `INSERT INTO memory_edges (id, source, target, relation, evidence)
       VALUES (${b.add(id)}, ${b.add(value.source)}, ${b.add(value.target)}, ${b.add(value.relation)}, ${b.add(value.evidence)})
       ON CONFLICT (source, target, relation) DO UPDATE SET evidence = excluded.evidence`,
    ),
    b.bindings,
  ))
  const q = core.sql.bindings()
  const { rows } = namedResultOf<Record<string, unknown>>(await session.sql.rawSql(
    core.sql.sql(
      `SELECT id, source, target, relation, evidence FROM memory_edges
        WHERE source = ${q.add(value.source)} AND target = ${q.add(value.target)} AND relation = ${q.add(value.relation)}`,
    ),
    q.bindings,
  ))
  const row = rows[0]
  if (row === undefined) throw missingRecord()
  return {
    id: textOf(row.id),
    source: textOf(row.source),
    target: textOf(row.target),
    relation: textOf(row.relation),
    evidence: textOf(row.evidence),
  }
}

export async function deleteEdge(
  core: Core,
  session: MemorySession,
  tenantId: string,
  userId: string,
  id: string,
): Promise<void> {
  requireId(id)
  const b = core.sql.bindings()
  const { rows } = namedResultOf<Record<string, unknown>>(await session.sql.rawSql(
    core.sql.sql(`SELECT source, target FROM memory_edges WHERE id = ${b.add(id)}`),
    b.bindings,
  ))
  const row = rows[0]
  if (row === undefined) throw missingRecord()
  const source = textOf(row.source)
  const target = textOf(row.target)
  const space = await requireNodeSpace(core, session, tenantId, userId, source, true)
  await getNode(core, session, space.id, target)
  const d = core.sql.bindings()
  namedResultOf(await session.sql.rawSql(core.sql.sql(`DELETE FROM memory_edges WHERE id = ${d.add(id)}`), d.bindings))
}

export async function revisions(
  core: Core,
  session: MemorySession,
  spaceId: string,
  id: string,
): Promise<Array<{
  version: number
  draft: NodeDraft
  authorId: string
  authorType: string
  sourceId: string | null
  updatedAt: number
}>> {
  await getNode(core, session, spaceId, id)
  const b = core.sql.bindings()
  const { rows } = namedResultOf<Record<string, unknown>>(await session.sql.rawSql(
    core.sql.sql(
      `SELECT version, draft, author_id, author_type, source_id, updated_at
         FROM memory_revisions WHERE node_id = ${b.add(id)} ORDER BY version DESC LIMIT 100`,
    ),
    b.bindings,
  ))
  return rows.map((row) => ({
    version: numberOf(row.version),
    draft: jsonOf<NodeDraft>(row.draft, { title: '' }),
    authorId: textOf(row.author_id),
    authorType: textOf(row.author_type),
    sourceId: row.source_id === null || row.source_id === undefined ? null : textOf(row.source_id),
    updatedAt: numberOf(row.updated_at),
  }))
}

/**
 * 图谱/搜索的条件拼装。
 *
 * 计数与取页是两条语句，各自要一套**顺序编号**的占位符，所以条件必须能按
 * 任意 bindings 重新拼一遍 —— 旧实现把同一段条件抄了两份，改一处忘另一处的
 * 症状是「total 按新条件算、列表按旧条件取」。
 */
function searchConditions(
  core: Core,
  b: ReturnType<Core['sql']['bindings']>,
  spaceId: string,
  query: string,
  kind: string,
  overviewOnly: boolean,
): string[] {
  const conditions = [visibleClause(core, b, spaceId), `NOT EXISTS (SELECT 1 FROM memory_sources s WHERE s.id = n.id AND s.status = 'recorded')`]
  if (overviewOnly) conditions.push(`n.kind <> 'SOURCE'`)
  if (!overviewOnly || query !== '') {
    const pattern = b.add(likePattern(query))
    conditions.push(
      `(${core.sql.like('n.title', pattern)} OR ${core.sql.like('n.content', pattern)}
        OR ${core.sql.like(core.sql.jsonText('n.tags'), pattern)}
        OR EXISTS (SELECT 1 FROM memory_aliases a WHERE a.node_id = n.id AND ${core.sql.like('a.alias', pattern)}))`,
    )
  }
  const kindSlot = b.add(kind)
  conditions.push(`(${kindSlot} = '' OR n.kind = ${kindSlot})`)
  return conditions
}

/** 图谱/搜索。`overview` 只取非来源节点，避免大量收件把关系挤出结果。 */
export async function graphOf(
  core: Core,
  session: MemorySession,
  spaceId: string,
  search: SearchRequest,
  includeEdges: boolean,
  overviewOnly = false,
): Promise<{ nodes: MemoryNode[]; edges: MemoryEdge[]; total: number; truncated: boolean }> {
  const query = search.query ?? ''
  const limit = search.limit ?? 200
  if ([...query].length > 256 || !(limit >= 1 && limit <= 200)) throw inputError('搜索条件超出限制')
  const kind = search.kind ?? ''
  const c = core.sql.bindings()
  const where = searchConditions(core, c, spaceId, query, kind, overviewOnly).join(' AND ')
  const count = namedResultOf<{ readonly n: unknown }>(await session.sql.rawSql(
    core.sql.sql(`SELECT COUNT(*) AS n FROM memory_nodes n WHERE ${where}`),
    c.bindings,
  ))
  const q = core.sql.bindings()
  const conditions = searchConditions(core, q, spaceId, query, kind, overviewOnly)
  const limitSlot = q.add(limit)
  const page = namedResultOf<NodeQueryRow>(await session.sql.rawSql(
    core.sql.sql(
      `SELECT n.id, n.title, n.kind, ${core.sql.isSqlite ? 'substr(n.content, 1, 180)' : 'substring(n.content, 1, 180)'} AS content,
              n.url, n.tags, n.version, n.updated_at
         FROM memory_nodes n WHERE ${conditions.join(' AND ')}
        ORDER BY n.updated_at DESC, n.id LIMIT ${limitSlot}`,
    ),
    q.bindings,
  ))
  const nodes: MemoryNode[] = []
  for (const row of page.rows) nodes.push(await nodeOf(core, session, row))
  const nodeIds = nodes.map((node) => node.id)
  const edges = includeEdges ? (await links(core, session, spaceId, nodeIds, true)).slice(0, 800) : []
  const total = numberOf(count.rows[0]?.n)
  return { nodes, edges, total, truncated: total > nodes.length || edges.length >= 800 }
}

export function randomId(): string {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

export { boolOf }
