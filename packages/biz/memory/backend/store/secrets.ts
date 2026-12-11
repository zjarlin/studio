import { namedResultOf } from '@zjarlin/tgm-ext/backend'
/**
 * 秘密字段：列出、揭示、授权。
 *
 * 与旧插件 `service/secrets.rs` 逐条对齐的三条判据：
 *
 * 1. **列表不含明文**：只回标签与 `canReveal` / `canManage`，连长度都不回；
 * 2. **揭示是独立授权**：秘密所有者或被单独授予 `reveal` 的人能看，空间角色
 *    不自动获得该能力 —— 空间管理员能管人，但不等于能看别人的密码；
 * 3. **授权对象必须是空间成员**：先 `FOR SHARE` 确认成员身份，再写授权行，
 *    否则同一个空间会在撤销成员后留下悬空的秘密授权。
 *
 * 明文的解密一律走 `vault.open(<space>/secret/<id>)`，用途串是认证的一部分。
 */
import type { SecretGrant, SecretSummary } from '../../shared/index.ts'
import { accessDenied, inputError, missingRecord, requireId } from '../service/errors.ts'
import { boolOf, bytesOf, textOf, type Core, type MemorySession } from './core.ts'
import { secretPurpose } from './sources.ts'
import { requireSpace } from './spaces.ts'

export async function listSecrets(
  core: Core,
  session: MemorySession,
  tenantId: string,
  userId: string,
  spaceId: string | undefined,
): Promise<SecretSummary[]> {
  const space = await requireSpace(core, session, tenantId, userId, spaceId, false, false)
  return summariesIn(core, session, userId, space.id)
}

/**
 * 空间内的秘密摘要。`sourceId` 只在来源视图里传，列表端点不传。
 *
 * 成员的 `READER` 也能看到「这里有一个秘密字段」：不知道字段存在，
 * 就无从判断一份笔记是否可分享给谁；看得到摘要 ≠ 看得到值。
 */
export async function summariesIn(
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

interface SecretAccess {
  readonly spaceId: string
  readonly ciphertext: Uint8Array
  readonly ownerId: string
  readonly sourceId: string
  readonly canReveal: boolean
  readonly canManage: boolean
}

async function accessOf(
  core: Core,
  session: MemorySession,
  userId: string,
  id: string,
): Promise<SecretAccess> {
  const b = core.sql.bindings()
  const { rows } = namedResultOf<Record<string, unknown>>(await session.sql.rawSql(
    core.sql.sql(
      `SELECT s.space_id, s.ciphertext, s.owner_id, s.source_id,
              (s.owner_id = ${b.add(userId)} OR COALESCE(g.can_reveal, false)) AS can_reveal,
              (s.owner_id = ${b.add(userId)} OR COALESCE(g.can_manage, false)) AS can_manage
         FROM memory_secrets s
         LEFT JOIN memory_secret_grants g ON g.secret_id = s.id AND g.user_id = ${b.add(userId)}
        WHERE s.id = ${b.add(id)}`,
    ),
    b.bindings,
  ))
  const row = rows[0]
  if (row === undefined) throw missingRecord()
  return {
    spaceId: textOf(row.space_id),
    ciphertext: bytesOf(row.ciphertext),
    ownerId: textOf(row.owner_id),
    sourceId: textOf(row.source_id),
    canReveal: boolOf(row.can_reveal),
    canManage: boolOf(row.can_manage),
  }
}

export async function revealSecret(
  core: Core,
  session: MemorySession,
  tenantId: string,
  userId: string,
  id: string,
): Promise<{ value: string }> {
  requireId(id)
  const access = await accessOf(core, session, userId, id)
  await requireSpace(core, session, tenantId, userId, access.spaceId, false, false)
  if (!access.canReveal) throw accessDenied()
  return { value: core.vault.openText(secretPurpose(access.spaceId, id), access.ciphertext) }
}

export async function grantSecret(
  core: Core,
  session: MemorySession,
  tenantId: string,
  userId: string,
  id: string,
  grant: SecretGrant,
): Promise<void> {
  requireId(id)
  const access = await accessOf(core, session, userId, id)
  await requireSpace(core, session, tenantId, userId, access.spaceId, false, false)
  if (!access.canManage) throw accessDenied()
  const target = (grant.userId ?? '').trim()
  if (target === '' || target.length > 128) throw inputError('成员无效')
  const member = core.sql.bindings()
  const { rows } = namedResultOf<{ readonly present: unknown }>(await session.sql.rawSql(
    core.sql.sql(
      `SELECT EXISTS (SELECT 1 FROM memory_members WHERE space_id = ${member.add(access.spaceId)} AND user_id = ${member.add(target)})
         AS present`,
    ),
    member.bindings,
  ))
  if (!boolOf(rows[0]?.present)) throw inputError('目标用户不是当前空间成员')
  const b = core.sql.bindings()
  namedResultOf(await session.sql.rawSql(
    core.sql.sql(
      `INSERT INTO memory_secret_grants (secret_id, user_id, can_reveal, can_manage)
       VALUES (${b.add(id)}, ${b.add(target)}, ${b.add(core.sql.bool(grant.reveal === true))}, ${b.add(core.sql.bool(grant.manage === true))})
       ON CONFLICT (secret_id, user_id) DO UPDATE SET can_reveal = excluded.can_reveal, can_manage = excluded.can_manage`,
    ),
    b.bindings,
  ))
}
