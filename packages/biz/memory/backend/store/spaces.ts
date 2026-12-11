import { namedResultOf } from '@zjarlin/tgm-ext/backend'
/**
 * 空间与成员。
 *
 * 旧插件的语义（`service/spaces.rs`）：
 * - 每个用户有一个**个人空间**，首次访问时惰性创建（`personal_owner = userId`）；
 * - `spaceId` 省略时回落个人空间；
 * - 读需要成员身份，写需要 `OWNER` / `EDITOR`，管理需要 `OWNER`；
 * - 成员表与空间表在同一个事务里更新。
 *
 * 这里多一条与旧插件不同的地方：**租户隔离**。旧插件从宿主上下文拿 `tenant_id`，
 * 但表里没有这一列（插件本身就是「一个租户一个实例」）。本仓是多租户单实例，
 * 所以空间行落 `tenant_id`。判据是「同一台服务器上两个租户不能看到对方的空间」，
 * 而旧插件靠「每个租户起一份进程」达成同一件事。
 */
import type { MemorySpace, SpaceRole } from '../../shared/index.ts'
import { SPACE_ROLES } from '../../shared/index.ts'
import { accessDenied, inputError, missingRecord, requireId, requireAnyId } from '../service/errors.ts'
import {
  boolOf,
  nullableTextOf,
  numberOf,
  textOf,
  type Core,
  type MemorySession,
} from './core.ts'

/** 角色 → 是否可写。`READER` 只读。 */
export function canWrite(role: SpaceRole): boolean {
  return role === 'OWNER' || role === 'EDITOR'
}

export function parseRole(value: string): SpaceRole {
  if ((SPACE_ROLES as readonly string[]).includes(value)) return value as SpaceRole
  throw inputError('空间角色无效')
}

interface SpaceLoad {
  readonly id: string
  readonly title: string
  readonly personal: boolean
  readonly role: SpaceRole
  readonly modelBinding: string | null
}

async function loadSpace(
  core: Core,
  session: MemorySession,
  tenantId: string,
  userId: string,
  id: string | undefined,
  write: boolean,
  owner: boolean,
): Promise<MemorySpace> {
  if (id === undefined || id === '') {
    return loadPersonalSpace(core, session, tenantId, userId)
  }
  requireId(id)
  const b = core.sql.bindings()
  const sql = core.sql.sql(
    `SELECT s.id, s.title, s.personal_owner IS NOT NULL AS personal, m.role, s.model_binding
       FROM memory_spaces s
       JOIN memory_members m ON m.space_id = s.id
      WHERE s.id = ${b.add(id)} AND m.user_id = ${b.add(userId)} AND s.tenant_id = ${b.add(tenantId)}
      ${core.sql.lock('share', 'm')}`,
  )
  const { rows } = namedResultOf<Record<string, unknown>>(await session.sql.rawSql(sql, b.bindings))
  const row = rows[0]
  if (row === undefined) throw accessDenied()
  const space: SpaceLoad = {
    id: textOf(row.id),
    title: textOf(row.title),
    personal: boolOf(row.personal),
    role: parseRole(textOf(row.role)),
    modelBinding: nullableTextOf(row.model_binding),
  }
  if ((write && !canWrite(space.role)) || (owner && space.role !== 'OWNER')) throw accessDenied()
  return space
}

async function loadPersonalSpace(
  core: Core,
  session: MemorySession,
  tenantId: string,
  userId: string,
): Promise<MemorySpace> {
  const b = core.sql.bindings()
  const found = namedResultOf<Record<string, unknown>>(await session.sql.rawSql(
    core.sql.sql(`SELECT id FROM memory_spaces WHERE personal_owner = ${b.add(userId)} AND tenant_id = ${b.add(tenantId)}`),
    b.bindings,
  ))
  const existing = found.rows[0]
  if (existing !== undefined) {
    return loadSpace(core, session, tenantId, userId, textOf(existing.id), false, false)
  }
  const id = randomId()
  const insert = core.sql.bindings()
  namedResultOf(await session.sql.rawSql(
    core.sql.sql(
      `INSERT INTO memory_spaces (id, tenant_id, title, personal_owner, created_by)
       VALUES (${insert.add(id)}, ${insert.add(tenantId)}, ${insert.add('个人记忆')}, ${insert.add(userId)}, ${insert.add(userId)})`,
    ),
    insert.bindings,
  ))
  const member = core.sql.bindings()
  namedResultOf(await session.sql.rawSql(
    core.sql.sql(
      `INSERT INTO memory_members (space_id, user_id, role) VALUES (${member.add(id)}, ${member.add(userId)}, 'OWNER')`,
    ),
    member.bindings,
  ))
  return { id, title: '个人记忆', personal: true, role: 'OWNER', modelBinding: null }
}

/** 32 位十六进制记录标识。 */
function randomId(): string {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

export async function requireSpace(
  core: Core,
  session: MemorySession,
  tenantId: string,
  userId: string,
  id: string | undefined,
  write: boolean,
  owner: boolean,
): Promise<MemorySpace> {
  return loadSpace(core, session, tenantId, userId, id, write, owner)
}

/** 节点归属 → 空间；再按空间重跑权限。 */
export async function requireNodeSpace(
  core: Core,
  session: MemorySession,
  tenantId: string,
  userId: string,
  nodeId: string,
  write: boolean,
): Promise<MemorySpace> {
  requireId(nodeId)
  const b = core.sql.bindings()
  const { rows } = namedResultOf<Record<string, unknown>>(await session.sql.rawSql(
    core.sql.sql(`SELECT space_id FROM memory_ownership WHERE node_id = ${b.add(nodeId)}`),
    b.bindings,
  ))
  const row = rows[0]
  if (row === undefined) throw missingRecord()
  return requireSpace(core, session, tenantId, userId, textOf(row.space_id), write, false)
}

export async function listSpaces(
  core: Core,
  session: MemorySession,
  tenantId: string,
  userId: string,
): Promise<MemorySpace[]> {
  await loadPersonalSpace(core, session, tenantId, userId)
  const b = core.sql.bindings()
  const { rows } = namedResultOf<Record<string, unknown>>(await session.sql.rawSql(
    core.sql.sql(
      `SELECT s.id, s.title, s.personal_owner IS NOT NULL AS personal, m.role, s.model_binding
         FROM memory_spaces s
         JOIN memory_members m ON m.space_id = s.id
        WHERE m.user_id = ${b.add(userId)} AND s.tenant_id = ${b.add(tenantId)}
        ORDER BY (s.personal_owner IS NULL), s.title`,
    ),
    b.bindings,
  ))
  return rows.map((row) => ({
    id: textOf(row.id),
    title: textOf(row.title),
    personal: boolOf(row.personal),
    role: parseRole(textOf(row.role)),
    modelBinding: nullableTextOf(row.model_binding),
  }))
}

export function validateSpaceDraft(title: string, modelBinding?: string): { title: string; modelBinding: string | null } {
  const trimmed = title.trim()
  if (trimmed.length === 0 || trimmed.length > 80) throw inputError('空间名称须为 1 至 80 个字符')
  if (modelBinding !== undefined && modelBinding.trim().length > 160) throw inputError('模型绑定名称过长')
  return { title: trimmed, modelBinding: modelBinding === undefined || modelBinding.trim() === '' ? null : modelBinding.trim() }
}

export async function createSpace(
  core: Core,
  session: MemorySession,
  tenantId: string,
  userId: string,
  title: string,
  modelBinding?: string,
): Promise<MemorySpace> {
  const draft = validateSpaceDraft(title, modelBinding)
  const id = randomId()
  const b = core.sql.bindings()
  namedResultOf(await session.sql.rawSql(
    core.sql.sql(
      `INSERT INTO memory_spaces (id, tenant_id, title, model_binding, created_by)
       VALUES (${b.add(id)}, ${b.add(tenantId)}, ${b.add(draft.title)}, ${b.add(draft.modelBinding)}, ${b.add(userId)})`,
    ),
    b.bindings,
  ))
  const m = core.sql.bindings()
  namedResultOf(await session.sql.rawSql(
    core.sql.sql(
      `INSERT INTO memory_members (space_id, user_id, role) VALUES (${m.add(id)}, ${m.add(userId)}, 'OWNER')`,
    ),
    m.bindings,
  ))
  return { id, title: draft.title, personal: false, role: 'OWNER', modelBinding: draft.modelBinding }
}

export async function updateSpace(
  core: Core,
  session: MemorySession,
  tenantId: string,
  userId: string,
  id: string,
  title: string,
  modelBinding?: string,
): Promise<MemorySpace> {
  const draft = validateSpaceDraft(title, modelBinding)
  const space = await requireSpace(core, session, tenantId, userId, id, false, true)
  if (space.personal) throw inputError('个人空间的名称不可修改')
  const b = core.sql.bindings()
  namedResultOf(await session.sql.rawSql(
    core.sql.sql(
      `UPDATE memory_spaces SET title = ${b.add(draft.title)}, model_binding = ${b.add(draft.modelBinding)}
        WHERE id = ${b.add(id)} AND tenant_id = ${b.add(tenantId)}`,
    ),
    b.bindings,
  ))
  return { ...space, title: draft.title, modelBinding: draft.modelBinding }
}

export async function listMembers(
  core: Core,
  session: MemorySession,
  tenantId: string,
  userId: string,
  id: string,
): Promise<Array<{ userId: string; role: SpaceRole }>> {
  await requireSpace(core, session, tenantId, userId, id, false, false)
  const b = core.sql.bindings()
  const { rows } = namedResultOf<Record<string, unknown>>(await session.sql.rawSql(
    core.sql.sql(`SELECT user_id, role FROM memory_members WHERE space_id = ${b.add(id)} ORDER BY role, user_id`),
    b.bindings,
  ))
  return rows.map((row) => ({ userId: textOf(row.user_id), role: parseRole(textOf(row.role)) }))
}

export async function upsertMember(
  core: Core,
  session: MemorySession,
  tenantId: string,
  userId: string,
  spaceId: string,
  targetUserId: string,
  role: SpaceRole,
): Promise<void> {
  const space = await requireSpace(core, session, tenantId, userId, spaceId, false, true)
  // 角色先在入口校验：旧插件 `add_member` 的 `SpaceRole` 是 serde 枚举，非法字符串
  // 在进业务前就被拒（422）；这里没有那层，若不校验会**把 'NOPE' 写进库**，
  // 之后 `parseRole` 在整个空间的读取上抛「空间角色无效」。
  parseRole(role)
  const member = targetUserId.trim()
  if (member.length === 0 || member.length > 128) throw inputError('成员无效')
  // 旧插件 `validate_member` 的两条判据（文案逐字保留）。缺了它们会：
  // 1) 往**个人空间**塞成员 —— 个人空间的 `role` 恒为 OWNER，写进去会让「谁拥有它」失真；
  // 2) 改**自己的**角色 —— 唯一管理者降级时会撞到下面那张「至少一位管理者」的网，
  //    文案变成「空间必须保留至少一位管理者」，而真正的原因是不允许改自己。
  if (space.personal || member === userId) throw inputError('不能更改个人空间或自己的成员权限')
  const existing = core.sql.bindings()
  const found = namedResultOf<Record<string, unknown>>(await session.sql.rawSql(
    core.sql.sql(
      `SELECT role FROM memory_members WHERE space_id = ${existing.add(spaceId)} AND user_id = ${existing.add(member)}`,
    ),
    existing.bindings,
  ))
  const current = found.rows[0]
  if (current !== undefined && textOf(current.role) === 'OWNER' && role !== 'OWNER') {
    const owners = core.sql.bindings()
    const count = namedResultOf<Record<string, unknown>>(await session.sql.rawSql(
      core.sql.sql(
        `SELECT COUNT(*) AS n FROM memory_members WHERE space_id = ${owners.add(spaceId)} AND role = 'OWNER'`,
      ),
      owners.bindings,
    ))
    if (numberOf(count.rows[0]?.n) <= 1) throw inputError('空间必须保留至少一位管理者')
  }
  const b = core.sql.bindings()
  const sql = core.sql.sql(
    `INSERT INTO memory_members (space_id, user_id, role) VALUES (${b.add(spaceId)}, ${b.add(member)}, ${b.add(role)})
     ON CONFLICT (space_id, user_id) DO UPDATE SET role = excluded.role`,
  )
  namedResultOf(await session.sql.rawSql(sql, b.bindings))
}

export async function removeMember(
  core: Core,
  session: MemorySession,
  tenantId: string,
  userId: string,
  spaceId: string,
  targetUserId: string,
): Promise<void> {
  const space = await requireSpace(core, session, tenantId, userId, spaceId, false, true)
  if (space.personal) throw inputError('个人空间不能移除成员')
  if (targetUserId === userId) throw inputError('不能移除空间管理者自己')
  const b = core.sql.bindings()
  namedResultOf(await session.sql.rawSql(
    core.sql.sql(`DELETE FROM memory_members WHERE space_id = ${b.add(spaceId)} AND user_id = ${b.add(targetUserId)}`),
    b.bindings,
  ))
  // 移除成员同时撤销该空间秘密授权（旧插件语义）。
  const g = core.sql.bindings()
  namedResultOf(await session.sql.rawSql(
    core.sql.sql(
      `DELETE FROM memory_secret_grants
        WHERE user_id = ${g.add(targetUserId)}
          AND secret_id IN (SELECT id FROM memory_secrets WHERE space_id = ${g.add(spaceId)})`,
    ),
    g.bindings,
  ))
}

export { requireAnyId }
