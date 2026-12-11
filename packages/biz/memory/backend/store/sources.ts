import { namedResultOf } from '@zjarlin/tgm-ext/backend'
/**
 * 收件来源：捕获、列表、读取、原文、附件、修订、删除。
 *
 * 旧插件 `service/intake.rs` + `source_edit.rs` + `source_dedup.rs` +
 * `clarification.rs` 的合并版。语义逐条对齐，差异只有一处并写在这里：
 *
 * - **工作身份**：旧插件区分「交互式用户」与「后台 worker」，worker 不能读原文、
 *   不能拿 `canEdit`。本仓的宿主没有第二类身份（认领整理任务的也是登录用户），
 *   所以这里不模拟一个 `worker` 布尔值 —— 权限只看「是不是原提交者 / 有没有写权」。
 *   凭据明文仍只有所有者或被授权者能读（见 `secrets.ts`）。
 *
 * ## 三条不能省的语义
 *
 * 1. **请求幂等**：`UNIQUE(space_id, created_by, request_id)`。同一请求 ID 再来时
 *    先解密原文比对 —— 一样就回原来源，不一样就 400。不做「后写覆盖」。
 * 2. **原文只存密文**：净化正文进 `memory_nodes.content`，原文进 `memory_sources.ciphertext`。
 *    读原文（`/original`）与解密一律走 `vault.open(<space>/source/<id>)`。
 * 3. **删除是软删**：来源行保留（`status='deleted'` + 空密文），节点正文清空、标题改
 *    「已删除来源」、秘密与修订删除、任务取消。这样旧链接与旧任务租约都无法恢复内容。
 *
 * ## 重复内容

 * 旧插件用**净化后的模板**缩小候选（秘密引用替换成 `[protected]`），再解密原文
 * 逐条比较：既不持久化秘密的散列，也不会因为「同一条密码换了位置」漏判。
 * 本实现照抄这条两段式判据，候选集用 JS 算模板（SQLite 没有正则替换）。
 *
 * ## `recorded` 的判定
 *
 * 「明确问候或查找的纯文本对话」在收件事务里就定成 `recorded`：不建整理任务、
 * 不参与检索与图谱。判据在 `classify`（见 `classifier.ts`），这样路由（`/route`）
 * 与收件用的是同一份意图识别。
 */
import type {
  AttachmentDraft,
  AttachmentSummary,
  CaptureRequest,
  ImportRequest,
  MemoryNode,
  SecretSummary,
  SourceList,
  SourceQuery,
  SourceStatus,
  SourceView,
} from '../../shared/index.ts'
import {
  DEFAULT_SOURCE_LIMIT,
  SOURCE_ORIGINS,
  SOURCE_STATUSES,
} from '../../shared/index.ts'
import { inputError, missingRecord, staleRecord, requireId } from '../service/errors.ts'
import { classify } from '../service/classifier.ts'
import {
  isolate,
  secretLabelOfExplanation,
  sourceTitleOf,
  wikiLinksOf,
  type Isolation,
} from '../service/isolate.ts'
import {
  boolOf,
  bytesOf,
  nullableTextOf,
  numberOf,
  textOf,
  type Core,
  type MemorySession,
} from './core.ts'
import { getNode, randomId, saveEdge, saveNode } from './nodes.ts'
import { canWrite, requireNodeSpace, requireSpace } from './spaces.ts'

/** 图像签名：内容必须与声明的 MIME 对得上（旧插件 `image_signature_matches`）。 */
function signatureMatches(contentType: string, bytes: Uint8Array): boolean {
  if (contentType === 'image/png') {
    return bytes.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((b, i) => bytes[i] === b)
  }
  if (contentType === 'image/jpeg') return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
  if (contentType === 'image/gif') {
    return textAt(bytes, 0, 6) === 'GIF87a' || textAt(bytes, 0, 6) === 'GIF89a'
  }
  if (contentType === 'image/webp') {
    return bytes.length >= 12 && textAt(bytes, 0, 4) === 'RIFF' && textAt(bytes, 8, 4) === 'WEBP'
  }
  return false
}

function textAt(bytes: Uint8Array, offset: number, length: number): string {
  return String.fromCharCode(...bytes.subarray(offset, offset + length))
}

function base64Bytes(encoded: string): Uint8Array | null {
  try {
    const binary = atob(encoded)
    const bytes = new Uint8Array(binary.length)
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
    return bytes
  } catch {
    return null
  }
}

interface ParsedAttachment {
  readonly filename: string
  readonly contentType: string
  readonly bytes: Uint8Array
  readonly sha256: string
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes.slice().buffer as ArrayBuffer)
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function attachmentBytes(images: readonly AttachmentDraft[]): Promise<ParsedAttachment[]> {
  if (images.length > 4) throw inputError('一条记录最多添加 4 张图片')
  const parsed: ParsedAttachment[] = []
  for (const image of images) {
    const filename = (image.filename ?? '').trim()
    if (filename === '' || [...filename].length > 255 || /[\p{Cc}]/u.test(filename)) {
      throw inputError('图片文件名无效')
    }
    const contentType = (image.contentType ?? '').trim().toLowerCase()
    if (!['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(contentType)) {
      throw inputError('仅支持 PNG、JPEG、GIF 或 WebP 图片')
    }
    const dataUrl = image.dataUrl ?? ''
    const comma = dataUrl.indexOf(',')
    if (!dataUrl.startsWith('data:') || comma === -1) throw inputError('图片数据地址无效')
    const metadata = dataUrl.slice(5, comma)
    if (metadata !== `${contentType};base64`) throw inputError('图片类型与数据不一致')
    const bytes = base64Bytes(dataUrl.slice(comma + 1))
    if (bytes === null) throw inputError('图片编码无效')
    if (bytes.length === 0 || bytes.length > 700_000) throw inputError('单张图片不能超过 700 KB')
    if (!signatureMatches(contentType, bytes)) throw inputError('图片内容与格式不一致')
    parsed.push({ filename, contentType, bytes, sha256: await sha256Hex(bytes) })
  }
  const total = parsed.reduce((sum, item) => sum + item.bytes.length, 0)
  if (total > 700_000) throw inputError('图片总量不能超过 700 KB')
  return parsed
}

export function validateCapture(request: CaptureRequest): void {
  const text = request.text ?? ''
  const images = request.images ?? []
  const origin = request.origin ?? 'chat'
  if (
    (text.trim() === '' && images.length === 0)
    || text.length > 100_000
    || (request.requestId ?? '') === ''
    || (request.requestId ?? '').length > 160
    || !(SOURCE_ORIGINS as readonly string[]).includes(origin)
    || (request.reference ?? '').length > 256
    || images.length > 4
  ) {
    throw inputError('收件内容或来源无效')
  }
  if (request.deduplicate === true && (origin !== 'import' || images.length > 0 || request.clarifies !== undefined)) {
    throw inputError('去重收件仅支持无图片的文本导入')
  }
}

/** 归一化：CRLF → LF，去掉首尾空白。去重与「同一请求不同内容」都按它比。 */
function normalize(raw: string): string {
  return raw.replaceAll('\r\n', '\n').replaceAll('\r', '\n').trim()
}

const SECRET_REFERENCE = /\[\[secret:[a-f0-9]{32}\]\]/gi

/**
 * 去重模板：净化文本里的秘密引用一律折成 `[protected]`。
 *
 * 用字符串替换而不是 SQL 正则：同一份模板还要和 JS 里的候选比对，
 * 两边各写一条正则是「SQLite 与 PG 判据漂移」的经典来源。
 */
function templateOf(sanitized: string): string {
  return normalize(sanitized.replace(SECRET_REFERENCE, '[protected]'))
}

interface SourceDbRow {
  readonly id: unknown
  readonly space_id: unknown
  readonly created_by: unknown
  readonly request_id: unknown
  readonly reference: unknown
  readonly ciphertext: unknown
  readonly status: unknown
  readonly origin: unknown
  readonly error: unknown
  readonly updated_at: unknown
}

export function sourcePurpose(spaceId: string, id: string): string {
  return `${spaceId}/source/${id}`
}

export function secretPurpose(spaceId: string, id: string): string {
  return `${spaceId}/secret/${id}`
}

/**
 * 收件与编辑的串行化锁。
 *
 * 旧插件用 `pg_advisory_xact_lock(hashtext(space), hashtext(user))` 保证「同一用户
 * 在同一空间里的重复检查」不会两个请求同时通过。SQLite 只有一个写者且事务串行，
 * 不需要也不支持这个函数。
 */
async function lockSubmissions(
  core: Core,
  session: MemorySession,
  spaceId: string,
  userId: string,
): Promise<void> {
  if (core.sql.isSqlite) return
  const b = core.sql.bindings()
  namedResultOf(await session.sql.rawSql(
    core.sql.sql(
      `SELECT pg_advisory_xact_lock(hashtext(${b.add(spaceId)}), hashtext(${b.add(userId)}))`,
    ),
    b.bindings,
  ))
}

/** 来源视图：净化正文来自节点行，秘密/附件/权限在这里补。 */
export async function sourceView(
  core: Core,
  session: MemorySession,
  tenantId: string,
  userId: string,
  spaceId: string,
  id: string,
): Promise<SourceView> {
  const node = await getNode(core, session, spaceId, id)
  const b = core.sql.bindings()
  const { rows } = namedResultOf<SourceDbRow>(await session.sql.rawSql(
    core.sql.sql(
      `SELECT id, space_id, created_by, request_id, reference, ciphertext, status, origin, error, updated_at
         FROM memory_sources WHERE id = ${b.add(id)} AND status <> 'deleted'`,
    ),
    b.bindings,
  ))
  const row = rows[0]
  if (row === undefined) throw missingRecord()
  const status = textOf(row.status) as SourceStatus
  const createdBy = textOf(row.created_by)
  // 归属空间由调用方保证；这里再按空间重鉴一次（旧 `source_view` 的 `require_node_space`）。
  const space = await requireSpace(core, session, tenantId, userId, spaceId, false, false)
  const writable = canWrite(space.role)
  const secrets = await secretSummaries(core, session, userId, space.id, id)
  const attachments = await attachmentsOf(core, session, space.id, id)
  return {
    id,
    spaceId: textOf(row.space_id),
    text: node.content,
    status,
    createdBy,
    updatedAt: numberOf(row.updated_at),
    secrets,
    error: nullableTextOf(row.error),
    title: node.title,
    version: node.version,
    origin: textOf(row.origin),
    canEdit: writable && createdBy === userId && status !== 'deleted',
    canDelete: writable && status !== 'deleted',
    attachments,
  }
}

async function attachmentsOf(
  core: Core,
  session: MemorySession,
  spaceId: string,
  sourceId: string,
): Promise<AttachmentSummary[]> {
  const b = core.sql.bindings()
  const { rows } = namedResultOf<Record<string, unknown>>(await session.sql.rawSql(
    core.sql.sql(
      `SELECT id, source_id, filename, content_type, size_bytes, sha256, created_at
         FROM memory_attachments
        WHERE space_id = ${b.add(spaceId)} AND source_id = ${b.add(sourceId)}
        ORDER BY created_at, id`,
    ),
    b.bindings,
  ))
  return rows.map((row) => ({
    id: textOf(row.id),
    sourceId: textOf(row.source_id),
    filename: textOf(row.filename),
    contentType: textOf(row.content_type),
    sizeBytes: numberOf(row.size_bytes),
    sha256: textOf(row.sha256),
    createdAt: numberOf(row.created_at),
  }))
}

async function secretSummaries(
  core: Core,
  session: MemorySession,
  userId: string,
  spaceId: string,
  sourceId?: string,
): Promise<SecretSummary[]> {
  const b = core.sql.bindings()
  const filter = sourceId === undefined ? '' : ` AND s.source_id = ${b.add(sourceId)}`
  const { rows } = namedResultOf<Record<string, unknown>>(await session.sql.rawSql(
    core.sql.sql(
      `SELECT s.id, s.label, s.source_id,
              (s.owner_id = ${b.add(userId)} OR COALESCE(g.can_reveal, false)) AS can_reveal,
              (s.owner_id = ${b.add(userId)} OR COALESCE(g.can_manage, false)) AS can_manage
         FROM memory_secrets s
         LEFT JOIN memory_secret_grants g ON g.secret_id = s.id AND g.user_id = ${b.add(userId)}
        WHERE s.space_id = ${b.add(spaceId)}${filter}
        ORDER BY s.id LIMIT 200`,
    ),
    b.bindings,
  ))
  return rows.map((row) => ({
    id: textOf(row.id),
    label: textOf(row.label),
    sourceId: textOf(row.source_id),
    canReveal: boolOf(row.can_reveal),
    canManage: boolOf(row.can_manage),
  }))
}

/** 归一化正文的 SQL 表达式（去重分组用）。两份方言各一句，写在旁边便于对照。 */
function normalizedContent(core: Core): string {
  return core.sql.isSqlite
    ? `trim(replace(n.content, char(13) || char(10), char(10)))`
    : `btrim(replace(n.content, E'\\r\\n', E'\\n'), E' \\t\\r\\n')`
}

/**
 * 来源列表。
 *
 * 旧实现的 `distinct` 不是「按 id 去重」，而是「同一提交者、同一净化模板只留最新一条」：
 * 分页必须在**去重之后**做，否则 total 与页内容各按一套集合算。这里用窗口函数
 * （PG 与 SQLite 都支持）先分组，再分页。
 *
 * 保密暂存与带秘密字段的来源**不参与**内容合并（`CASE … THEN s.id`），
 * 否则两条不同的密文会被「净化后都是占位符」合并掉。
 */
export async function listSources(
  core: Core,
  session: MemorySession,
  tenantId: string,
  userId: string,
  query: SourceQuery,
): Promise<SourceList> {
  const search = (query.query ?? '').trim()
  const status = (query.status ?? '').trim()
  const limit = query.limit ?? DEFAULT_SOURCE_LIMIT
  const offset = query.offset ?? 0
  if (
    [...search].length > 256
    || !(limit >= 1 && limit <= DEFAULT_SOURCE_LIMIT)
    || offset < 0
    || !(status === '' || status === 'unprocessed' || (SOURCE_STATUSES as readonly string[]).includes(status))
  ) {
    throw inputError('搜索或分页条件无效')
  }
  const space = await requireSpace(core, session, tenantId, userId, query.spaceId, false, false)
  const b = core.sql.bindings()
  const conditions = [
    `s.space_id = ${b.add(space.id)}`,
    `s.status <> 'deleted'`,
  ]
  if (status === 'unprocessed') {
    conditions.push(`s.status IN ('pending', 'processing', 'failed', 'conflict', 'quarantined')`)
  } else if (status !== '') {
    conditions.push(`s.status = ${b.add(status)}`)
  }
  if (search !== '') {
    const pattern = b.add(`%${search.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_')}%`)
    conditions.push(`(${core.sql.like('n.title', pattern)} OR ${core.sql.like('n.content', pattern)})`)
  }
  const distinct = query.distinct === true
  const candidates = `SELECT s.id, n.updated_at, ROW_NUMBER() OVER (
        PARTITION BY s.created_by,
          CASE WHEN NOT ${b.add(distinct)} OR s.status = 'quarantined'
                   OR EXISTS (SELECT 1 FROM memory_secrets sec WHERE sec.source_id = s.id)
               THEN s.id ELSE '' END,
          ${normalizedContent(core)}
        ORDER BY n.updated_at DESC, s.id) AS position
      FROM memory_sources s JOIN memory_nodes n ON n.id = s.id
      WHERE ${conditions.join(' AND ')}`
  const total = namedResultOf<{ readonly n: unknown }>(await session.sql.rawSql(
    core.sql.sql(`SELECT COUNT(*) AS n FROM (${candidates}) candidates WHERE position = 1`),
    b.bindings,
  ))
  // 同一条 SQL 的 `b.bindings` 已全部用掉；分页语句必须重新编号，故重拼一遍。
  const p = core.sql.bindings()
  const pConditions = [`s.space_id = ${p.add(space.id)}`, `s.status <> 'deleted'`]
  if (status === 'unprocessed') {
    pConditions.push(`s.status IN ('pending', 'processing', 'failed', 'conflict', 'quarantined')`)
  } else if (status !== '') {
    pConditions.push(`s.status = ${p.add(status)}`)
  }
  if (search !== '') {
    const pattern = p.add(`%${search.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_')}%`)
    pConditions.push(`(${core.sql.like('n.title', pattern)} OR ${core.sql.like('n.content', pattern)})`)
  }
  const pCandidates = `SELECT s.id, n.updated_at, ROW_NUMBER() OVER (
        PARTITION BY s.created_by,
          CASE WHEN NOT ${p.add(distinct)} OR s.status = 'quarantined'
                   OR EXISTS (SELECT 1 FROM memory_secrets sec WHERE sec.source_id = s.id)
               THEN s.id ELSE '' END,
          ${normalizedContent(core)}
        ORDER BY n.updated_at DESC, s.id) AS position
      FROM memory_sources s JOIN memory_nodes n ON n.id = s.id
      WHERE ${pConditions.join(' AND ')}`
  const limitSlot = p.add(limit)
  const offsetSlot = p.add(offset)
  const { rows } = namedResultOf<{ readonly id: unknown }>(await session.sql.rawSql(
    core.sql.sql(
      `SELECT id FROM (${pCandidates}) candidates WHERE position = 1
        ORDER BY updated_at DESC, id LIMIT ${limitSlot} OFFSET ${offsetSlot}`,
    ),
    p.bindings,
  ))
  const sources: SourceView[] = []
  for (const row of rows) sources.push(await sourceView(core, session, tenantId, userId, space.id, textOf(row.id)))
  const totalCount = numberOf(total.rows[0]?.n)
  return { sources, total: totalCount, truncated: offset + sources.length < totalCount }
}

/** 读原文（仅原提交者）。 */
export async function readOriginal(
  core: Core,
  session: MemorySession,
  tenantId: string,
  userId: string,
  id: string,
): Promise<{ value: string }> {
  requireId(id)
  const b = core.sql.bindings()
  const { rows } = namedResultOf<Record<string, unknown>>(await session.sql.rawSql(
    core.sql.sql(
      `SELECT space_id, created_by, ciphertext, status FROM memory_sources WHERE id = ${b.add(id)}`,
    ),
    b.bindings,
  ))
  const row = rows[0]
  if (row === undefined || textOf(row.status) === 'deleted') throw missingRecord()
  if (textOf(row.created_by) !== userId) throw inputError('只有原始提交者可以查看原文')
  const spaceId = textOf(row.space_id)
  await requireSpace(core, session, tenantId, userId, spaceId, false, false)
  return { value: core.vault.openText(sourcePurpose(spaceId, id), bytesOf(row.ciphertext)) }
}

/** 读附件：图片以 data URL 回（旧插件的 `AttachmentData`）。 */
export async function readAttachment(
  core: Core,
  session: MemorySession,
  tenantId: string,
  userId: string,
  sourceId: string,
  attachmentId: string,
): Promise<{ filename: string; contentType: string; dataUrl: string }> {
  requireId(sourceId)
  requireId(attachmentId)
  const source = await sourceViewOfNode(core, session, tenantId, userId, sourceId)
  const b = core.sql.bindings()
  const { rows } = namedResultOf<Record<string, unknown>>(await session.sql.rawSql(
    core.sql.sql(
      `SELECT filename, content_type, ciphertext, owner_id FROM memory_attachments
        WHERE id = ${b.add(attachmentId)} AND source_id = ${b.add(sourceId)} AND space_id = ${b.add(source.spaceId)}`,
    ),
    b.bindings,
  ))
  const row = rows[0]
  if (row === undefined) throw missingRecord()
  if (textOf(row.owner_id) !== userId && !source.canDelete) throw inputError('没有权限查看该图片')
  const bytes = core.vault.open(`${source.spaceId}/attachment/${attachmentId}`, bytesOf(row.ciphertext))
  const contentType = textOf(row.content_type)
  return {
    filename: textOf(row.filename),
    contentType,
    dataUrl: `data:${contentType};base64,${Buffer.from(bytes).toString('base64')}`,
  }
}

/** 由节点 id 找归属空间，再按空间重鉴权（`sourceView` 的外部入口形态）。 */
async function sourceViewOfNode(
  core: Core,
  session: MemorySession,
  tenantId: string,
  userId: string,
  sourceId: string,
): Promise<SourceView> {
  const space = await requireNodeSpace(core, session, tenantId, userId, sourceId, false)
  return sourceView(core, session, tenantId, userId, space.id, sourceId)
}

async function insertSecret(
  core: Core,
  session: MemorySession,
  spaceId: string,
  sourceId: string,
  ownerId: string,
  label: string,
  value: string,
  id: string = randomId(),
): Promise<string> {
  const b = core.sql.bindings()
  namedResultOf(await session.sql.rawSql(
    core.sql.sql(
      `INSERT INTO memory_secrets (id, source_id, space_id, label, ciphertext, owner_id)
       VALUES (${b.add(id)}, ${b.add(sourceId)}, ${b.add(spaceId)}, ${b.add(label)}, ${b.add(core.vault.sealText(secretPurpose(spaceId, id), value))}, ${b.add(ownerId)})`,
    ),
    b.bindings,
  ))
  return id
}

async function insertAttachment(
  core: Core,
  session: MemorySession,
  spaceId: string,
  sourceId: string,
  ownerId: string,
  image: ParsedAttachment,
): Promise<void> {
  const id = randomId()
  const b = core.sql.bindings()
  namedResultOf(await session.sql.rawSql(
    core.sql.sql(
      `INSERT INTO memory_attachments (id, source_id, space_id, owner_id, filename, content_type, size_bytes, sha256, ciphertext, created_at)
       VALUES (${b.add(id)}, ${b.add(sourceId)}, ${b.add(spaceId)}, ${b.add(ownerId)}, ${b.add(image.filename)}, ${b.add(image.contentType)},
               ${b.add(image.bytes.length)}, ${b.add(image.sha256)}, ${b.add(core.vault.seal(`${spaceId}/attachment/${id}`, image.bytes))}, ${b.add(core.now())})`,
    ),
    b.bindings,
  ))
}

async function enqueueTask(
  core: Core,
  session: MemorySession,
  sourceId: string,
  spaceId: string,
  userId: string,
  state: 'pending' | 'cancelled' = 'pending',
): Promise<void> {
  const b = core.sql.bindings()
  namedResultOf(await session.sql.rawSql(
    core.sql.sql(
      `INSERT INTO memory_tasks (id, space_id, actor_id, state, available_at)
       VALUES (${b.add(sourceId)}, ${b.add(spaceId)}, ${b.add(userId)}, ${b.add(state)}, ${b.add(core.now())})
       ON CONFLICT (id) DO UPDATE SET state = excluded.state, attempts = 0, available_at = excluded.available_at,
         lease = NULL, lease_until = NULL, worker_id = NULL, result = NULL, error = NULL`,
    ),
    b.bindings,
  ))
}

/**
 * 找重复来源（同空间、同提交者、未删除）。
 *
 * 两段式：先用净化模板缩小候选（最多 200 条），再解密原文逐字比较。
 * 候选读的是 `memory_nodes.content`（已净化），所以模板必须同样折掉秘密引用。
 */
async function findDuplicate(
  core: Core,
  session: MemorySession,
  spaceId: string,
  userId: string,
  text: string,
  except?: string,
): Promise<string | null> {
  const normalized = normalize(text)
  if (normalized === '') return null
  const template = templateOf(isolate(text).text)
  const b = core.sql.bindings()
  const exclude = except === undefined ? '' : ` AND s.id <> ${b.add(except)}`
  const { rows } = namedResultOf<Record<string, unknown>>(await session.sql.rawSql(
    core.sql.sql(
      `SELECT s.id, s.ciphertext, n.content FROM memory_sources s
         JOIN memory_nodes n ON n.id = s.id
        WHERE s.space_id = ${b.add(spaceId)} AND s.created_by = ${b.add(userId)}
          AND s.status <> 'deleted'${exclude}
        ORDER BY n.updated_at DESC, s.id LIMIT 200`,
    ),
    b.bindings,
  ))
  for (const row of rows) {
    if (templateOf(textOf(row.content)) !== template) continue
    const id = textOf(row.id)
    const original = core.vault.openText(sourcePurpose(spaceId, id), bytesOf(row.ciphertext))
    if (normalize(original) === normalized) return id
  }
  return null
}

/** 显式 `[[双向链接]]` → 概念节点与「提及」关系（旧插件收件事务里的同一段）。 */
async function linkWikiMentions(
  core: Core,
  session: MemorySession,
  spaceId: string,
  userId: string,
  sourceId: string,
  sourceTitle: string,
  text: string,
): Promise<void> {
  for (const name of wikiLinksOf(text)) {
    if (name === sourceTitle || name.startsWith('secret:')) continue
    const b = core.sql.bindings()
    const { rows } = namedResultOf<{ readonly id: unknown }>(await session.sql.rawSql(
      core.sql.sql(
        `SELECT n.id FROM memory_nodes n
          WHERE EXISTS (SELECT 1 FROM memory_ownership o WHERE o.node_id = n.id AND o.space_id = ${b.add(spaceId)})
            AND n.title = ${b.add(name)} AND n.kind <> 'SOURCE'
          LIMIT 1`,
      ),
      b.bindings,
    ))
    const existing = rows[0]
    const concept = existing === undefined
      ? await saveNode(core, session, {
          spaceId,
          userId,
          draft: { title: name, kind: 'CONCEPT', content: '', url: '', tags: [], aliases: [] },
          author: 'source',
        })
      : await getNode(core, session, spaceId, textOf(existing.id))
    await saveEdge(core, session, spaceId, {
      source: sourceId,
      target: concept.id,
      relation: '提及',
      evidence: '显式双向链接',
    })
    const e = core.sql.bindings()
    namedResultOf(await session.sql.rawSql(
      core.sql.sql(
        `INSERT INTO memory_evidence (node_id, source_id) VALUES (${e.add(concept.id)}, ${e.add(sourceId)})
         ON CONFLICT DO NOTHING`,
      ),
      e.bindings,
    ))
  }
}

/**
 * 整段秘密用途说明的落库（旧插件 `clarification.rs`）。
 *
 * 只有「同一提交者、同一 reference、原状态 quarantined」的来源能被解除暂存；
 * 说明本身也必须是指名道姓的一句（`secretLabelOfExplanation`），含糊的语句
 * 不改变任何状态 —— 这是安全边界，不是用户体验。
 */
async function applyClarification(
  core: Core,
  session: MemorySession,
  spaceId: string,
  userId: string,
  explanationId: string,
  request: CaptureRequest,
): Promise<void> {
  const sourceId = request.clarifies
  if (sourceId === undefined) return
  if (request.origin !== 'chat' || (request.reference ?? '').trim() === '') return
  const label = secretLabelOfExplanation(request.text ?? '')
  if (label === null) return
  requireId(sourceId)
  const lock = core.sql.bindings()
  namedResultOf(await session.sql.rawSql(
    core.sql.sql(
      `SELECT id FROM memory_tasks WHERE id = ${lock.add(sourceId)} ${core.sql.lock('update')}`,
    ),
    lock.bindings,
  ))
  const b = core.sql.bindings()
  const { rows } = namedResultOf<Record<string, unknown>>(await session.sql.rawSql(
    core.sql.sql(
      `SELECT ciphertext FROM memory_sources
        WHERE id = ${b.add(sourceId)} AND space_id = ${b.add(spaceId)} AND created_by = ${b.add(userId)}
          AND reference = ${b.add(request.reference ?? '')} AND origin = 'chat' AND status = 'quarantined'
        ${core.sql.lock('update')}`,
    ),
    b.bindings,
  ))
  const row = rows[0]
  if (row === undefined) return
  const original = core.vault.openText(sourcePurpose(spaceId, sourceId), bytesOf(row.ciphertext))
  const d = core.sql.bindings()
  namedResultOf(await session.sql.rawSql(core.sql.sql(`DELETE FROM memory_secrets WHERE source_id = ${d.add(sourceId)}`), d.bindings))
  const secretId = await insertSecret(core, session, spaceId, sourceId, userId, label, original)
  const current = await getNode(core, session, spaceId, sourceId)
  const revised = await saveNode(core, session, {
    spaceId,
    userId,
    draft: {
      title: '保密资料',
      kind: 'SOURCE',
      content: `${label}: [[secret:${secretId}]]`,
      url: '',
      tags: [],
      aliases: [],
      version: current.version,
    },
    existingId: sourceId,
    author: 'source',
  })
  const c = core.sql.bindings()
  namedResultOf(await session.sql.rawSql(
    core.sql.sql(
      `INSERT INTO memory_clarifications (source_id, explanation_id, source_version)
       VALUES (${c.add(sourceId)}, ${c.add(explanationId)}, ${c.add(revised.version)})`,
    ),
    c.bindings,
  ))
  const u = core.sql.bindings()
  namedResultOf(await session.sql.rawSql(
    core.sql.sql(
      `UPDATE memory_sources SET status = 'pending', error = NULL, updated_at = ${u.add(core.now())}
        WHERE id = ${u.add(sourceId)}`,
    ),
    u.bindings,
  ))
  await enqueueTask(core, session, sourceId, spaceId, userId)
}

export async function capture(
  core: Core,
  session: MemorySession,
  tenantId: string,
  userId: string,
  request: CaptureRequest,
): Promise<SourceView> {
  validateCapture(request)
  const origin = request.origin ?? 'chat'
  const images = await attachmentBytes(request.images ?? [])
  const space = await requireSpace(core, session, tenantId, userId, request.spaceId, true, false)
  await lockSubmissions(core, session, space.id, userId)
  // 幂等查询：占位符必须经过方言翻译（PG 下裸 `?` 会直接语法错误）。
  const e = core.sql.bindings()
  const existing = namedResultOf<Record<string, unknown>>(await session.sql.rawSql(
    core.sql.sql(
      `SELECT id, ciphertext, status FROM memory_sources
        WHERE space_id = ${e.add(space.id)} AND created_by = ${e.add(userId)} AND request_id = ${e.add(request.requestId)}
        ${core.sql.lock('update')}`,
    ),
    e.bindings,
  ))
  const row = existing.rows[0]
  if (row !== undefined) {
    if (textOf(row.status) === 'deleted') throw staleRecord()
    const id = textOf(row.id)
    const original = core.vault.openText(sourcePurpose(space.id, id), bytesOf(row.ciphertext))
    if (original !== (request.text ?? '')) throw inputError('同一请求 ID 不能提交不同内容')
    const attachments = await attachmentsOf(core, session, space.id, id)
    if (attachments.map((item) => item.sha256).join(',') !== images.map((image) => image.sha256).join(',')) {
      throw inputError('同一请求 ID 不能提交不同图片')
    }
    return sourceView(core, session, tenantId, userId, space.id, id)
  }
  // 聊天轮次保留独立来源与澄清关联；随心记/资料导入拒绝重复新增。
  if (origin !== 'chat' && request.clarifies === undefined && !((request.text ?? '').trim() === '' && images.length > 0)) {
    const duplicate = await findDuplicate(core, session, space.id, userId, request.text ?? '')
    if (duplicate !== null) {
      if (request.deduplicate !== true) throw inputError('内容已存在，无需重复添加')
      return sourceView(core, session, tenantId, userId, space.id, duplicate)
    }
  }
  const isolated = isolate(request.text ?? '')
  const title = isolated.quarantined
    ? '待整理的保密资料'
    : isolated.text.trim() === ''
      ? [...(request.images ?? [])[0]?.filename ?? '图片记录'].slice(0, 100).join('')
      : sourceTitleOf(isolated.text)
  const node = await saveNode(core, session, {
    spaceId: space.id,
    userId,
    draft: {
      title,
      kind: 'SOURCE',
      content: isolated.text,
      url: '',
      tags: [],
      aliases: [],
    },
    author: 'source',
  })
  // 只在「纯文本、非澄清」的聊天轮次里判定 recorded —— 带图片或澄清的来源
  // 一定进整理管线，否则图片会被永久忽略。
  const recorded = origin === 'chat'
    && images.length === 0
    && request.clarifies === undefined
    && shouldRecord(isolated.quarantined ? '' : isolated.text)
  const status = isolated.quarantined ? 'quarantined' : recorded ? 'recorded' : 'pending'
  const b = core.sql.bindings()
  namedResultOf(await session.sql.rawSql(
    core.sql.sql(
      `INSERT INTO memory_sources (id, space_id, created_by, request_id, reference, ciphertext, status, origin, error, updated_at)
       VALUES (${b.add(node.id)}, ${b.add(space.id)}, ${b.add(userId)}, ${b.add(request.requestId)},
               ${b.add(request.reference ?? '')}, ${b.add(core.vault.sealText(sourcePurpose(space.id, node.id), request.text ?? ''))},
               ${b.add(status)}, ${b.add(origin)}, ${b.add(null)}, ${b.add(core.now())})`,
    ),
    b.bindings,
  ))
  for (const secret of isolated.secrets) {
    await insertSecret(core, session, space.id, node.id, userId, secret.label, secret.value, secret.id)
  }
  for (const image of images) {
    await insertAttachment(core, session, space.id, node.id, userId, image)
  }
  if (status === 'pending') {
    await enqueueTask(core, session, node.id, space.id, userId)
    await linkWikiMentions(core, session, space.id, userId, node.id, node.title, isolated.text)
  }
  await applyClarification(core, session, space.id, userId, node.id, request)
  return sourceView(core, session, tenantId, userId, space.id, node.id)
}

/** 「纯问候或查找」的对话来源不建整理任务（旧插件 `record_only` 判据）。 */
function shouldRecord(text: string): boolean {
  if (text.trim() === '') return false
  const decision = classify(text)
  return decision.intent === 'greeting' || decision.intent === 'recall'
}

/**
 * 来源修订。
 *
 * 秘密 ID 的保留规则是「按**明文值**匹配」而不是「按新生成的随机 ID 匹配」：
 * `isolate()` 每次都会生成新 ID，拿新 ID 去比对旧行永远不相等，结果是每次编辑
 * 都把全部凭据删掉重建、顺带丢掉独立授权。正确顺序是：
 *
 * 1. 先把当前来源的每个秘密明文在当前文本里换成 `[[secret:<旧id>]]`；
 * 2. 再带着这些旧 ID 作为 `allowed` 走 `isolate()` —— 引用本身不会再被抽成新秘密；
 * 3. 剩下的新秘密按值去重后插入；
 * 4. 最后删除文本里已不再引用的旧秘密（授权随 `ON DELETE CASCADE` 一并消失）。
 */
export async function updateSource(
  core: Core,
  session: MemorySession,
  tenantId: string,
  userId: string,
  id: string,
  text: string,
  version: number,
): Promise<SourceView> {
  if (text.trim() === '' || text.length > 100_000 || !(version >= 1)) {
    throw inputError('正文不能为空且不能超过 100 KB')
  }
  requireId(id)
  const space = await requireNodeSpace(core, session, tenantId, userId, id, true)
  await lockSubmissions(core, session, space.id, userId)
  // 与后台提交保持相同锁顺序：任务 → 来源 → 内容。
  const lockTask = core.sql.bindings()
  namedResultOf(await session.sql.rawSql(
    core.sql.sql(`SELECT id FROM memory_tasks WHERE id = ${lockTask.add(id)} ${core.sql.lock('update')}`),
    lockTask.bindings,
  ))
  const lockSource = core.sql.bindings()
  namedResultOf(await session.sql.rawSql(
    core.sql.sql(`SELECT id FROM memory_sources WHERE id = ${lockSource.add(id)} ${core.sql.lock('update')}`),
    lockSource.bindings,
  ))
  const current = await sourceView(core, session, tenantId, userId, space.id, id)
  if (!current.canEdit) throw inputError('只有原始提交者可以修订来源')
  if (current.version !== version) throw staleRecord()
  const duplicate = await findDuplicate(core, session, space.id, userId, text, id)
  if (duplicate !== null) throw inputError('内容已存在，无需重复添加')

  const existing = await currentSecrets(core, session, space.id, id)
  let allowed = text
  const referenced = new Set<string>()
  for (const secret of existing) {
    if (allowed.includes(secret.value)) {
      allowed = allowed.split(secret.value).join(`[[secret:${secret.id}]]`)
      referenced.add(secret.id)
    }
  }
  // 先带旧引用净化，再只对**未引用**的旧秘密做「是否被删掉」的判断。
  let isolated: Isolation = isolate(allowed, [...referenced])
  // 文本里显式保留了 `[[secret:旧id]]` 的也要算引用：不一定来自明文替换。
  for (const secret of existing) {
    if (isolated.text.includes(`[[secret:${secret.id}]]`)) referenced.add(secret.id)
  }
  for (const secret of existing) {
    if (referenced.has(secret.id)) continue
    const del = core.sql.bindings()
    namedResultOf(await session.sql.rawSql(
      core.sql.sql(`DELETE FROM memory_secrets WHERE id = ${del.add(secret.id)}`),
      del.bindings,
    ))
  }
  for (const secret of isolated.secrets) {
    await insertSecret(core, session, space.id, id, userId, secret.label, secret.value, secret.id)
  }
  const draft = {
    title: isolated.quarantined ? '待整理的保密资料' : sourceTitleOf(isolated.text),
    kind: 'SOURCE' as const,
    content: isolated.text,
    url: '',
    tags: [] as string[],
    aliases: [] as string[],
    version,
  }
  await saveNode(core, session, { spaceId: space.id, userId, draft, existingId: id, author: 'source' })
  const u = core.sql.bindings()
  namedResultOf(await session.sql.rawSql(
    core.sql.sql(
      `UPDATE memory_sources SET ciphertext = ${u.add(core.vault.sealText(sourcePurpose(space.id, id), text))},
         status = ${u.add(isolated.quarantined ? 'quarantined' : 'pending')}, error = NULL, updated_at = ${u.add(core.now())}
       WHERE id = ${u.add(id)}`,
    ),
    u.bindings,
  ))
  await enqueueTask(core, session, id, space.id, userId, isolated.quarantined ? 'cancelled' : 'pending')
  return sourceView(core, session, tenantId, userId, space.id, id)
}

/** 当前来源的秘密明文（仅用于「按值保留」的比对；不离开本进程）。 */
async function currentSecrets(
  core: Core,
  session: MemorySession,
  spaceId: string,
  sourceId: string,
): Promise<Array<{ id: string; label: string; value: string }>> {
  const b = core.sql.bindings()
  const { rows } = namedResultOf<Record<string, unknown>>(await session.sql.rawSql(
    core.sql.sql(
      `SELECT id, label, ciphertext FROM memory_secrets
        WHERE space_id = ${b.add(spaceId)} AND source_id = ${b.add(sourceId)} ORDER BY id`,
    ),
    b.bindings,
  ))
  return rows.map((row) => {
    const id = textOf(row.id)
    return {
      id,
      label: textOf(row.label),
      value: core.vault.openText(secretPurpose(spaceId, id), bytesOf(row.ciphertext)),
    }
  })
}

export async function retrySource(
  core: Core,
  session: MemorySession,
  tenantId: string,
  userId: string,
  id: string,
): Promise<void> {
  const source = await sourceViewOfNode(core, session, tenantId, userId, id)
  const space = await requireSpace(core, session, tenantId, userId, source.spaceId, true, false)
  if (source.status === 'quarantined') {
    throw inputError('请在对话中补充字段名称后重新提交资料')
  }
  if (!['failed', 'conflict', 'pending'].includes(source.status)) {
    throw inputError('当前状态不能重试')
  }
  const task = core.sql.bindings()
  namedResultOf(await session.sql.rawSql(
    core.sql.sql(
      `UPDATE memory_tasks SET state = 'pending', attempts = 0, available_at = ${task.add(core.now())},
         lease = NULL, lease_until = NULL, worker_id = NULL, result = NULL, error = NULL
        WHERE id = ${task.add(id)}`,
    ),
    task.bindings,
  ))
  const s = core.sql.bindings()
  namedResultOf(await session.sql.rawSql(
    core.sql.sql(
      `UPDATE memory_sources SET status = 'pending', error = NULL, updated_at = ${s.add(core.now())}
        WHERE id = ${s.add(id)}`,
    ),
    s.bindings,
  ))
  void space
}

export async function importSource(
  core: Core,
  session: MemorySession,
  tenantId: string,
  userId: string,
  request: ImportRequest,
): Promise<{ source: SourceView; linkedNodes: number }> {
  const text = [request.title ?? '', request.url ?? '', request.text ?? '']
    .filter((value) => value !== '')
    .join('\n')
  const source = await capture(core, session, tenantId, userId, {
    requestId: request.requestId,
    text,
    origin: 'import',
  })
  const b = core.sql.bindings()
  const count = namedResultOf<{ readonly n: unknown }>(await session.sql.rawSql(
    core.sql.sql(`SELECT COUNT(*) AS n FROM memory_evidence WHERE source_id = ${b.add(source.id)}`),
    b.bindings,
  ))
  return { source, linkedNodes: numberOf(count.rows[0]?.n) }
}

/** 来源 → 证据节点（`/nodes/{id}/sources` 的反向）。 */
export async function sourcesOfNode(
  core: Core,
  session: MemorySession,
  tenantId: string,
  userId: string,
  nodeId: string,
): Promise<SourceView[]> {
  const space = await requireNodeSpace(core, session, tenantId, userId, nodeId, false)
  await getNode(core, session, space.id, nodeId)
  const b = core.sql.bindings()
  const { rows } = namedResultOf<Record<string, unknown>>(await session.sql.rawSql(
    core.sql.sql(`SELECT source_id FROM memory_evidence WHERE node_id = ${b.add(nodeId)}`),
    b.bindings,
  ))
  const out: SourceView[] = []
  for (const row of rows) out.push(await sourceView(core, session, tenantId, userId, space.id, textOf(row.source_id)))
  return out
}

export type { MemoryNode }
