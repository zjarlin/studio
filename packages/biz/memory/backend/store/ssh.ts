import { namedResultOf } from '@zjarlin/tgm-ext/backend'
/**
 * SSH 主机**元数据**。
 *
 * 旧插件 `service/ssh.rs` 把两件事混在一个文件里：主机元数据的增删改查，和
 * 「把元数据写到配对设备」的远程动作（经宿主 `/workers` broker）。本仓只有前者：
 * 宿主没有等价的设备通道端口，**编一个假的成功**会让用户以为配置已写入设备。
 *
 * 所以边界是明确的：
 *
 * | 端点 | 本实现 |
 * | --- | --- |
 * | `GET/POST /ssh/hosts`、`PUT/DELETE /ssh/hosts/{id}` | 完整实现（元数据 + 版本冲突） |
 * | `GET /ssh/devices` | 明确报「未接入设备通道」，不是空列表 |
 * | `POST /ssh/hosts/{id}/apply`、`/verify` | 明确报「未接入设备通道」，状态不变 |
 * | `POST /ssh/import` | 明确报「未接入设备通道」，不写任何记录 |
 *
 * 设备标签（`device_label`）在旧实现里是向 broker 查设备列表得到的；没有通道之后
 * 只能落空串，README 写明了这一点。
 */
import type { SshHost, SshHostDraft, SshStatus } from '../../shared/index.ts'
import { SSH_STATUSES } from '../../shared/index.ts'
import { inputError, missingRecord, requireId, staleRecord } from '../service/errors.ts'
import { nullableTextOf, numberOf, textOf, type Core, type MemorySession } from './core.ts'

/** 未接入设备通道时的统一文案（`apply` / `verify` / `devices` / `import` 共用）。 */
export const SSH_CHANNEL_MISSING = '尚未接入配对设备通道：请在设备端执行 SSH 管理操作，本页仅维护主机元数据'

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export interface SshDraft {
  readonly alias: string
  readonly hostname: string
  readonly user: string
  readonly port: number
  readonly identityFile: string
  readonly proxyJump: string
  readonly proxyCommand: string
  readonly deviceId: string
  readonly version?: number
}

/**
 * 校验并归一化草稿。
 *
 * 判据逐条照抄旧 `validate`：别名字符集、主机名分段规则、用户名同别名、端口范围、
 * 身份文件只能是 `~/.ssh` 下的普通文件名、代理字段不许控制字符、`ProxyJump` 与
 * `ProxyCommand` 互斥、设备 ID 必须是 UUID。
 */
export function validateSshDraft(draft: SshHostDraft): SshDraft {
  const alias = (draft.alias ?? '').trim()
  const hostname = (draft.hostname ?? '').trim()
  const user = (draft.user ?? '').trim()
  const identityFile = (draft.identityFile ?? 'default').trim()
  const proxyJump = (draft.proxyJump ?? '').trim()
  const proxyCommand = (draft.proxyCommand ?? '').trim()
  const port = draft.port ?? 22
  if (!aliasPattern(alias)) throw inputError('SSH 别名只能包含字母、数字、点、下划线和连字符')
  if (!hostnamePattern(hostname)) throw inputError('SSH 主机名无效')
  if (!aliasPattern(user)) throw inputError('SSH 用户名无效')
  if (!Number.isInteger(port) || port < 1 || port > 65_535) throw inputError('SSH 端口无效')
  if (!identityPattern(identityFile)) throw inputError('SSH 身份文件无效')
  if (!proxyPattern(proxyJump) || !proxyPattern(proxyCommand)) {
    throw inputError('SSH 跳板或代理配置包含无效字符')
  }
  if (proxyJump !== '' && proxyCommand !== '') {
    throw inputError('同一主机不能同时使用 ProxyJump 和 ProxyCommand')
  }
  if (!UUID_PATTERN.test(draft.deviceId ?? '')) throw inputError('设备 ID 无效')
  return {
    alias,
    hostname,
    user,
    port,
    identityFile,
    proxyJump,
    proxyCommand,
    deviceId: draft.deviceId,
    ...(draft.version === undefined ? {} : { version: draft.version }),
  }
}

function aliasPattern(value: string): boolean {
  return value.length >= 1 && value.length <= 63 && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value)
}

function hostnamePattern(value: string): boolean {
  if (value.length === 0 || value.length > 253) return false
  return value.split('.').every(
    (part) => part.length > 0 && !part.startsWith('-') && !part.endsWith('-') && /^[A-Za-z0-9-]+$/.test(part),
  )
}

/** 只接受 `~/.ssh` 下的普通文件名，阻止路径穿越和任意文件引用。 */
function identityPattern(value: string): boolean {
  const name = value.startsWith('.ssh/') ? value.slice('.ssh/'.length) : value
  return name.length >= 1 && name.length <= 100 && !name.startsWith('.')
    && /^[A-Za-z0-9._-]+$/.test(name) && !name.endsWith('.pub')
}

function proxyPattern(value: string): boolean {
  return value.length <= 512 && !/[\p{Cc}]/u.test(value)
}

interface SshRow {
  readonly id: unknown
  readonly alias: unknown
  readonly hostname: unknown
  readonly username: unknown
  readonly port: unknown
  readonly identity_file: unknown
  readonly proxy_jump: unknown
  readonly proxy_command: unknown
  readonly device_id: unknown
  readonly device_label: unknown
  readonly status: unknown
  readonly last_error: unknown
  readonly version: unknown
  readonly updated_at: unknown
}

function hostOf(row: SshRow): SshHost {
  const status = textOf(row.status) as SshStatus
  return {
    id: textOf(row.id),
    alias: textOf(row.alias),
    hostname: textOf(row.hostname),
    user: textOf(row.username),
    port: numberOf(row.port, 22),
    identityFile: textOf(row.identity_file),
    proxyJump: textOf(row.proxy_jump),
    proxyCommand: textOf(row.proxy_command),
    deviceId: textOf(row.device_id),
    deviceLabel: textOf(row.device_label),
    status: (SSH_STATUSES as readonly string[]).includes(status) ? status : 'draft',
    lastError: nullableTextOf(row.last_error),
    version: numberOf(row.version, 1),
    updatedAt: numberOf(row.updated_at),
  }
}

const SELECT_COLUMNS = `id, alias, hostname, username, port, identity_file, proxy_jump, proxy_command,
                        device_id, device_label, status, last_error, version, updated_at`

export async function listSshHosts(
  core: Core,
  session: MemorySession,
  tenantId: string,
  userId: string,
): Promise<SshHost[]> {
  const b = core.sql.bindings()
  const { rows } = namedResultOf<SshRow>(await session.sql.rawSql(
    core.sql.sql(
      `SELECT ${SELECT_COLUMNS} FROM memory_ssh_hosts
        WHERE tenant_id = ${b.add(tenantId)} AND user_id = ${b.add(userId)}
        ORDER BY alias`,
    ),
    b.bindings,
  ))
  return rows.map(hostOf)
}

async function loadSshHost(
  core: Core,
  session: MemorySession,
  tenantId: string,
  userId: string,
  id: string,
): Promise<SshHost> {
  requireId(id)
  const b = core.sql.bindings()
  const { rows } = namedResultOf<SshRow>(await session.sql.rawSql(
    core.sql.sql(
      `SELECT ${SELECT_COLUMNS} FROM memory_ssh_hosts
        WHERE tenant_id = ${b.add(tenantId)} AND user_id = ${b.add(userId)} AND id = ${b.add(id)}`,
    ),
    b.bindings,
  ))
  const row = rows[0]
  if (row === undefined) throw missingRecord()
  return hostOf(row)
}

function uniqueAlias(core: Core, session: MemorySession, error: unknown): never {
  void core
  void session
  const message = error instanceof Error ? error.message : String(error)
  if (/unique|duplicate|UNIQUE constraint/i.test(message)) throw inputError('该 SSH 别名已存在')
  throw error
}

/**
 * 新建主机元数据。
 *
 * 初始状态固定 `draft`：这条记录还没写到设备上。`device_label` 留空（没有设备通道
 * 可查），设备 ID 仍要前端给对 —— 它决定将来接通通道后写给哪台设备。
 */
export async function createSshHost(
  core: Core,
  session: MemorySession,
  tenantId: string,
  userId: string,
  draft: SshHostDraft,
): Promise<SshHost> {
  const value = validateSshDraft(draft)
  const id = randomId()
  const b = core.sql.bindings()
  try {
    namedResultOf(await session.sql.rawSql(
      core.sql.sql(
        `INSERT INTO memory_ssh_hosts
           (id, tenant_id, user_id, alias, hostname, username, port, identity_file,
            proxy_jump, proxy_command, device_id, device_label, status, version, updated_at)
         VALUES (${b.add(id)}, ${b.add(tenantId)}, ${b.add(userId)}, ${b.add(value.alias)},
                 ${b.add(value.hostname)}, ${b.add(value.user)}, ${b.add(value.port)},
                 ${b.add(value.identityFile)}, ${b.add(value.proxyJump)}, ${b.add(value.proxyCommand)},
                 ${b.add(value.deviceId)}, ${b.add('')}, 'draft', 1, ${b.add(core.now())})`,
      ),
      b.bindings,
    ))
  } catch (error) {
    uniqueAlias(core, session, error)
  }
  return loadSshHost(core, session, tenantId, userId, id)
}

/**
 * 更新主机元数据。
 *
 * 状态迁移规则（旧插件同一条）：
 * - 只登记过、设备上确实存在的 `registered` 记录，**只改别名或设备标签**时仍是
 *   `registered`；
 * - 任何连接字段变化都说明记录与设备不再一致，回到 `draft` 等重写；
 * - 其它状态（`applied` / `verified` / `error` / 已起草）一律回到 `draft`。
 */
export async function updateSshHost(
  core: Core,
  session: MemorySession,
  tenantId: string,
  userId: string,
  id: string,
  draft: SshHostDraft,
): Promise<SshHost> {
  requireId(id)
  const value = validateSshDraft(draft)
  const version = value.version
  if (version === undefined) throw inputError('缺少版本')
  const b = core.sql.bindings()
  const { rows } = namedResultOf<Record<string, unknown>>(await session.sql.rawSql(
    core.sql.sql(
      `SELECT alias, hostname, username, port, identity_file, proxy_jump, proxy_command, device_id, status
         FROM memory_ssh_hosts
        WHERE id = ${b.add(id)} AND tenant_id = ${b.add(tenantId)} AND user_id = ${b.add(userId)}
          AND version = ${b.add(version)}
        ${core.sql.lock('update')}`,
    ),
    b.bindings,
  ))
  const current = rows[0]
  if (current === undefined) throw staleRecord()
  const unchanged = textOf(current.hostname) === value.hostname
    && textOf(current.username) === value.user
    && numberOf(current.port, 22) === value.port
    && textOf(current.identity_file) === value.identityFile
    && textOf(current.proxy_jump) === value.proxyJump
    && textOf(current.proxy_command) === value.proxyCommand
    && textOf(current.device_id) === value.deviceId
  const status = textOf(current.status) === 'registered' && unchanged ? 'registered' : 'draft'
  const u = core.sql.bindings()
  const changed = namedResultOf(await session.sql.rawSql(
    core.sql.sql(
      `UPDATE memory_ssh_hosts
          SET alias = ${u.add(value.alias)}, hostname = ${u.add(value.hostname)}, username = ${u.add(value.user)},
              port = ${u.add(value.port)}, identity_file = ${u.add(value.identityFile)},
              proxy_jump = ${u.add(value.proxyJump)}, proxy_command = ${u.add(value.proxyCommand)},
              device_id = ${u.add(value.deviceId)}, device_label = ${u.add('')}, status = ${u.add(status)},
              last_error = NULL, version = version + 1, updated_at = ${u.add(core.now())}
        WHERE id = ${u.add(id)} AND tenant_id = ${u.add(tenantId)} AND user_id = ${u.add(userId)}
          AND version = ${u.add(version)}`,
    ),
    u.bindings,
  ))
  if (changed.rowCount !== 1) throw staleRecord()
  return loadSshHost(core, session, tenantId, userId, id)
}

/**
 * 删除主机元数据。
 *
 * 旧实现在删之前先让设备移除托管配置块，失败则保留记录。本仓没有通道，所以
 * **只删元数据**：这一点必须在 README 与接口文案里说清，不能假装设备也清干净了。
 */
export async function deleteSshHost(
  core: Core,
  session: MemorySession,
  tenantId: string,
  userId: string,
  id: string,
): Promise<void> {
  const host = await loadSshHost(core, session, tenantId, userId, id)
  const b = core.sql.bindings()
  const changed = namedResultOf(await session.sql.rawSql(
    core.sql.sql(
      `DELETE FROM memory_ssh_hosts
        WHERE id = ${b.add(id)} AND tenant_id = ${b.add(tenantId)} AND user_id = ${b.add(userId)}
          AND version = ${b.add(host.version)}`,
    ),
    b.bindings,
  ))
  if (changed.rowCount !== 1) throw staleRecord()
}

/** 32 位十六进制记录标识。 */
function randomId(): string {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}
