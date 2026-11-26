/**
 * 装配操作记录与执行入口：`POST /assembly/{write,invoke}`（Kotlin `OperationStore`
 * + `DeviceOperations.execute()`）。
 *
 * 与 Kotlin 的差别：TS 宿主没有设备会话/协议驱动，不能真的下发命令。claim、幂等、
 * 乐观锁与 REJECTED 判定全部保留。前置校验失败的指令落成 `REJECTED` 终态；校验
 * 通过的指令**保持 `PENDING`**，由后续采集/控制 worker 领单、下发并回写终态。
 * 绝不伪造成功状态，也不会把可执行的指令提前写成终态。
 */
import { bindId } from '@zjarlin/entity-model/backend'
import { legacyDbOf } from '@zjarlin/ts-grm-ext'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db } from '@zjarlin/grm-db/backend'
import type { LegacyDbConnection } from '@zjarlin/ts-grm-ext'
import { platformError } from '@zjarlin/platform-http/shared'
import type { AssemblyOperationInput, OperationRecord } from '../../shared/index.ts'
import { AssemblyViewService } from './assembly-view-service.ts'

const NODE = 'IotNode'
const OPERATION = 'IotOperation'

/**
 * 本服务用到的连接面：`manager()`（读写 `iot_operation`）、`transaction()`（幂等领单
 * 与回写）、`dialect`（时间与 JSONB 参数的方言分支），外加 `query()` ——
 * `complete()` 要在事务外单独回读一行，走的是池上的参数化执行，不是 builder。
 */
export interface OperationDbConnection
  extends Pick<LegacyDbConnection, 'manager' | 'transaction' | 'dialect' | 'query'> {}

interface Claim {
  readonly id: string
  readonly created: boolean
  readonly record: OperationRecord
  readonly matches: boolean
  readonly kind: string
}

/** Kotlin `DeviceOperationInput` + 传输层的 operation 字段。 */
export type OperationKind = 'WRITE' | 'INVOKE'

@Single()
export class OperationExecutionService {
  private readonly db: OperationDbConnection

  constructor(
    @inject(GRM_DB) connection: Db,
    @inject(AssemblyViewService) private readonly views: AssemblyViewService,
  ) {
    this.db = legacyDbOf(connection)
  }

  async execute(
    kind: 'device' | 'product',
    id: string,
    tenantId: number | null,
    operation: OperationKind,
    input: AssemblyOperationInput,
  ): Promise<OperationRecord> {
    if (kind !== 'device') throw platformError('validation', '只有设备支持执行操作')
    const view = await this.views.view(kind, id, tenantId)
    if (!/^[\s\S]{1,128}$/.test(input.requestKey)) {
      throw platformError('validation', '操作请求标识不能为空且不能超过 128 字符')
    }
    const claimed = await this.claim(view.nodeId, view.revision, operation, input)
    if (!claimed.created) return claimed.record

    if (!view.configuration.enabled || view.revision !== input.expectedRevision) {
      return this.complete(claimed.id, 'REJECTED', '设备未启用或配置已修改')
    }
    const known = operation === 'WRITE'
      ? view.configuration.properties.some((point) => point.key === input.key && Boolean(point.writeAddress))
      : view.configuration.actions.some((action) => action.key === input.key)
    if (!known) {
      return this.complete(claimed.id, 'REJECTED', operation === 'WRITE'
        ? `属性 ${input.key} 不存在或不可写`
        : `动作 ${input.key} 不存在`)
    }
    // 校验通过：保持 claim() 写入的 PENDING，留给 worker 领单下发。
    // 幂等重放走 claim() 的短路分支，不会重复创建指令。
    return claimed.record
  }

  /** 历史复用 `TelemetryQueryService.operations()`；这里只负责写与回读一条记录。 */
  private async claim(
    nodeId: string,
    revision: string,
    kind: OperationKind,
    input: AssemblyOperationInput,
  ): Promise<Claim> {
    const node = bindId(nodeId) ?? nodeId
    const inputJson = JSON.stringify(input)
    const digestExpr = this.db.dialect === 'sqlite' ? '?' : 'md5(?::jsonb::text)'
    // SQLite 没有 PG 的 jsonb 规范化；按 Kotlin canonicalRequestDigest 的键序做摘要。
    const digest = this.db.dialect === 'sqlite'
      ? await sha256Hex(canonicalJson(inputJson))
      : inputJson

    return await this.db.transaction(async (session) => {
      const tenantRow = await session.query<{ readonly tenant_id: unknown }>(
        this.sql('SELECT tenant_id FROM iot_node WHERE CAST(id AS TEXT) = ?'),
        [node],
      )
      const tenant = tenantRow.rows[0]?.tenant_id ?? null
      const jsonParam = this.db.dialect === 'sqlite' ? '?' : '?::jsonb'
      const inserted = await session.query(
        this.sql(`INSERT INTO iot_operation(device_node_id,tenant_id,request_key,request_digest,`
        + `configuration_revision,kind,interaction_key,state,input) `
        + `VALUES (?,?,?,${digestExpr},?,?,?,'PENDING',${jsonParam}) `
        + `ON CONFLICT(device_node_id,request_key) DO NOTHING`),
        [
          node, tenant, input.requestKey, digest,
          revision, kind, input.key, inputJson,
        ],
      )
      const rows = await session.query<Record<string, unknown>>(
        this.sql(`SELECT CAST(id AS TEXT) AS id, CAST(request_key AS TEXT) AS request_key, `
        + `(request_digest = ${digestExpr}) AS matches, `
        + `CAST(kind AS TEXT) AS kind, CAST(configuration_revision AS TEXT) AS configuration_revision, `
        + `CAST(interaction_key AS TEXT) AS interaction_key, CAST(state AS TEXT) AS state, `
        + `CAST(input AS TEXT) AS input, CAST(result AS TEXT) AS result, `
        + `CAST(created_at AS TEXT) AS created_at, CAST(completed_at AS TEXT) AS completed_at `
        + `FROM iot_operation WHERE device_node_id = ? AND request_key = ?`),
        [digest, node, input.requestKey],
      )
      const row = rows.rows[0]
      if (row === undefined) throw new Error('操作记录写入失败')
      const record = operationOf(row)
      if (!truthy(row.matches) || text(row.kind) !== kind) {
        throw platformError('validation', '同一操作请求标识不能用于不同命令')
      }
      return {
        id: record.id,
        created: inserted.affected > 0,
        record,
        matches: truthy(row.matches),
        kind: text(row.kind),
      }
    })
  }

  /** platform-db 的 QueryRunner 在 PG 下不替换 `?`，这里显式转成 `$n`。 */
  private sql(text: string): string {
    if (this.db.dialect !== 'postgres') return text
    let index = 0
    return text.replace(/\?/g, () => `$${++index}`)
  }

  private async complete(id: string, state: string, result: unknown): Promise<OperationRecord> {
    const jsonParam = this.db.dialect === 'sqlite' ? '?' : '?::jsonb'
    const completedAt = this.db.dialect === 'sqlite' ? currentTimestampMillis() : 'now()'
    await this.db.transaction(async (session) => {
      await session.query(
        this.sql(`UPDATE iot_operation SET state = ?, result = ${jsonParam}, completed_at = ${completedAt} `
        + `WHERE CAST(id AS TEXT) = ? AND state = 'PENDING'`),
        [state, JSON.stringify(result), id],
      )
    })
    const rows = await this.db.query<Record<string, unknown>>(
      this.sql(`SELECT CAST(id AS TEXT) AS id, CAST(request_key AS TEXT) AS request_key, `
      + `CAST(kind AS TEXT) AS kind, CAST(interaction_key AS TEXT) AS interaction_key, `
      + `CAST(state AS TEXT) AS state, CAST(input AS TEXT) AS input, CAST(result AS TEXT) AS result, `
      + `CAST(created_at AS TEXT) AS created_at, CAST(completed_at AS TEXT) AS completed_at `
      + `FROM iot_operation WHERE CAST(id AS TEXT) = ?`),
      [id],
    )
    const row = rows.rows[0]
    if (row === undefined) throw new Error('操作记录不存在')
    return operationOf(row)
  }
}

// -------------------------------------------------------------------- 工具

function operationOf(row: Record<string, unknown>): OperationRecord {
  return {
    id: text(row.id),
    requestKey: text(row.request_key),
    kind: text(row.kind),
    key: text(row.interaction_key),
    state: text(row.state),
    input: jsonValue(row.input),
    result: jsonValue(row.result),
    createdAt: isoText(row.created_at),
    ...(row.completed_at === null || row.completed_at === undefined
      ? {}
      : { completedAt: isoText(row.completed_at) }),
  }
}

function isoText(value: unknown): string {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? '' : value.toISOString()
  const raw = text(value)
  if (/^\d+$/.test(raw)) {
    const parsed = new Date(Number(raw))
    return Number.isNaN(parsed.getTime()) ? raw : parsed.toISOString()
  }
  const parsed = new Date(raw)
  return Number.isNaN(parsed.getTime()) ? raw : parsed.toISOString()
}

function truthy(value: unknown): boolean {
  return value === true || value === 1 || value === '1' || value === 't' || value === 'true'
}

function text(value: unknown): string {
  return value === null || value === undefined ? '' : String(value)
}

function jsonValue(value: unknown): unknown {
  if (typeof value !== 'string') return value ?? null
  const trimmed = value.trim()
  if (trimmed.length === 0) return null
  try {
    return JSON.parse(trimmed)
  } catch {
    return trimmed
  }
}

function currentTimestampMillis(): number {
  return Date.now()
}

/** Kotlin `canonicalRequestDigest`：对象键排序、数字去尾零，消除 JSON 排版差异。 */
function canonicalJson(json: string): string {
  const canonical = (node: unknown): string => {
    if (Array.isArray(node)) return `[${node.map(canonical).join(',')}]`
    if (node !== null && typeof node === 'object') {
      const entries = Object.entries(node as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
      return `{${entries.map(([key, value]) => `${JSON.stringify(key)}:${canonical(value)}`).join(',')}}`
    }
    if (typeof node === 'number') return String(node)
    return JSON.stringify(node) ?? 'null'
  }
  return canonical(JSON.parse(json))
}

async function sha256Hex(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}
