/**
 * 装配操作记录与执行入口：`POST /assembly/{write,invoke}`（Kotlin `OperationStore`
 * + `DeviceOperations.execute()`）。
 *
 * 校验失败的指令落成 `REJECTED` 终态。校验通过的指令先保持 `PENDING`，由采集/控制
 * worker 领单下发。批量端点（`/assembly/write`、`/assembly/invoke`）保持队列语义，
 * 立即返回这条记录；Thing 单值端点（`/thing/properties/:key` PUT、
 * `/thing/actions/:key` POST）需要的是同步语义 —— JVM 在同一个请求里执行并回写终态，
 * 因此调用方要求等待时用 {@link executeAndWait}，只等协议下发完成，不伪造结果。
 */
import { bindId } from '@zjarlin/entity-model/backend'
import { inject, getServiceOptional, Single, type ServiceToken } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, SqlDialect, type Db, namedResultOf } from '@zjarlin/tgm-ext/backend'
import { jsonTokenText } from '@zjarlin/json-kit/shared'
import { platformError } from '@zjarlin/platform-http-contract/shared'
import type {
  AssemblyOperationInput,
  AssemblyView,
  OperationRecord,
  PropertyConfiguration,
} from '../../shared/assembly.ts'
import { parseJsonPreservingNumbers, stringifyJsonPreservingNumbers } from '../../shared/json-fidelity.ts'
import { instantText } from '../../shared/instant-text.ts'
import { AssemblyViewService } from './assembly-view-service.ts'

const NODE = 'IotNode'
const OPERATION = 'IotOperation'

/**
 * Thing 单值请求等待终态的**下限**。
 *
 * 单条写/调用的实际耗时由 `executionBudgetOf()` 按装配里声明的超时算出：
 * 动作的 WAIT 步骤上限 60s、DELAY 上限 60s、连接超时上限 60s，MQTT 回执
 * 上限 30s，所以固定 15s 会在合法长动作上提前回 409，后台却仍在写设备。
 * 这里只保证「至少等这么久」，让空装配/短动作不至于一轮就判超时。
 */
const DEFAULT_OPERATION_WAIT_MILLIS = 15_000
const OPERATION_WAIT_POLL_MILLIS = 50

/**
 * 本次请求可能用到的执行时长上界。
 *
 * - 写单点：目标属性所在连接的超时（未配置回执时发布本身没有长等待）；
 *   配了回执的 MQTT 点位按 30s（`mqtt-ts` 的 `ack-timeout-ms` 上限）计。
 * - 动作：所有步骤的 `timeoutMillis + delayMillis` 之和，加上每条写入可能
 *   用到的连接超时/回执超时。步骤数上限 100，所以和本身有界。
 *
 * 计算结果与下限取大，再留 2s 余量给 worker 领单、回读与时钟抖动。
 * 这不是「猜一个更大的数」：每一项都来自装配校验里已经钉死的区间。
 */
export function executionBudgetOf(
  view: AssemblyView,
  operation: OperationKind,
  key: string,
): number {
  const connectionTimeout = (connectionId: string | undefined): number => {
    const connection = view.configuration.connections.find((item) => item.id === connectionId)
    return connection === undefined ? 0 : Math.max(0, connection.timeoutMillis)
  }
  const ackTimeout = (point: PropertyConfiguration | undefined): number =>
    point?.parameters?.ackAddress === undefined ? 0 : 30_000

  let budget = 0
  if (operation === 'WRITE') {
    const point = view.configuration.properties.find((item) => item.key === key)
    budget = Math.max(connectionTimeout(point?.connectionId), ackTimeout(point))
  } else {
    const action = view.configuration.actions.find((item) => item.key === key)
    if (action !== undefined) {
      for (const step of action.steps ?? []) {
        budget += Math.max(0, step.timeoutMillis ?? 0) + Math.max(0, step.delayMillis ?? 0)
        if (step.kind !== 'WRITE') continue
        const point = view.configuration.properties.find((item) => item.key === step.propertyKey)
        budget += Math.max(connectionTimeout(point?.connectionId), ackTimeout(point))
      }
      // 原生方法调用没有步骤：按它绑定连接的超时（0 时退回下限）。
      if ((action.steps ?? []).length === 0) budget += connectionTimeout(action.connectionId)
    }
  }
  return Math.max(DEFAULT_OPERATION_WAIT_MILLIS, budget + 2_000)
}

/**
 * 本服务用到的连接面：`transaction()`（装配守卫与幂等写入同一事务）、`dialect`
 * （时间与 JSONB 参数的方言分支），外加 `query()`（等待期间在池上回读记录）。
 */
export interface OperationDbConnection
  extends Pick<Db, 'dialect' | 'transaction' | 'query' | 'client'> {}

interface Claim {
  readonly id: string
  readonly created: boolean
  readonly record: OperationRecord
  readonly matches: boolean
  readonly kind: string
}

/** Kotlin `DeviceOperationInput` + 传输层的 operation 字段。 */
export type OperationKind = 'WRITE' | 'INVOKE'

/**
 * 「立即执行一条刚领到的指令」的可选宿主端口。
 *
 * 采集 worker 持有真实的 PLC / MQTT 会话，HTTP 侧没有这个能力。端口是
 * **可能没有**的（浏览器内嵌后端不跑 worker），所以走调用期解析，不能构造注入：
 * 构造注入会让 `getAll(ApiController)` 在端口缺席时整站 404，或把先起 HTTP 的
 * 进程钉死成 `undefined`。没有端口时 `executeAndWait` 只能等 worker 的轮询循环，
 * 这仍是真实语义，不伪造终态。
 */
export interface OperationExecutor {
  /**
   * 尝试执行一条 `PENDING` 记录；不属于本进程/无法执行时返回 `false`。
   *
   * `false` 表示**没有领到单**（记录不存在、归属不符或已被别的执行者领走），
   * 调用方会退化为轮询。已经领到单之后出现的执行异常必须抛出，让同步调用方
   * 拿到真实错误；尤其是失败终态回写失败时记录可能仍是 `RUNNING`，不能只靠
   * 轮询到预算耗尽后返回一个状态字符串。
   *
   * `deviceNodeId` 是**服务端强制**的归属判据：端口只接受属于这台设备的记录，
   * 调用方不能拿别的租户/设备的 id 让本进程领单。租户归属由 `AssemblyViewService`
   * 在创建记录前已经校验，这里挡住「内部调用方直接传 id」的越权路径。
   */
  executePending(operationId: string, deviceNodeId: string): Promise<boolean>
}

/** 执行端口抛出的异常，先作为值保存，待与记录状态一起判定。 */
interface ExecutorFailure {
  readonly error: unknown
}

export const OPERATION_EXECUTOR: unique symbol = Symbol.for('zjarlin.iot.operation-executor')

/** 宿主只依赖此契约 token；类自身绑定仍保留给现有注入点。 */
export const OPERATION_EXECUTION_SERVICE: ServiceToken<OperationExecutionService> =
  Symbol.for('zjarlin.iot-device.operation-execution') as ServiceToken<OperationExecutionService>

@Single(OPERATION_EXECUTION_SERVICE)
export class OperationExecutionService {
  private readonly db: OperationDbConnection

  constructor(
    @inject(GRM_DB) connection: Db,
    @inject(AssemblyViewService) private readonly views: AssemblyViewService,
  ) {
    this.db = connection
  }

  async execute(
    kind: 'device' | 'product',
    id: string,
    tenantId: string | null,
    operation: OperationKind,
    input: AssemblyOperationInput,
  ): Promise<OperationRecord> {
    if (kind !== 'device') throw platformError('validation', '只有设备支持执行操作')
    return await this.executeWithin(await this.views.view(kind, id, tenantId), operation, input)
  }

  /**
   * 在一个**已读取的**装配视图上落指令。
   *
   * `executeAndWait()` 需要同一份视图同时算等待预算与做乐观锁校验，
   * 分两次 `view()` 会在两次读之间留下 revision 漂移窗口：预算按旧动作算、
   * 校验按新 revision 判 —— 症状是合法动作被提前判超时。
   */
  private async executeWithin(
    view: AssemblyView,
    operation: OperationKind,
    input: AssemblyOperationInput,
  ): Promise<OperationRecord> {
    if (!/^[\s\S]{1,128}$/.test(input.requestKey)) {
      throw platformError('validation', '操作请求标识不能为空且不能超过 128 字符')
    }
    const known = operation === 'WRITE'
      ? view.configuration.properties.some((point) => point.key === input.key && Boolean(point.writeAddress))
      : view.configuration.actions.some((action) => action.key === input.key)
    const targetRejection = known ? null : operation === 'WRITE'
      ? `属性 ${input.key} 不存在或不可写`
      : `动作 ${input.key} 不存在`
    const claimed = await this.claim(view, operation, input, targetRejection)
    return claimed.record
  }

  /**
   * Thing 单值的「以当前视图 revision 为乐观锁」入口。
   *
   * 控制器若先读一次视图拿 revision、服务里再读一次，两次读取之间改版会让
   * 预算、目标校验与 expectedRevision 分属两代配置。这里只读一次，并由同一个
   * 视图生成 expectedRevision。
   */
  async executeCurrentAndWait(
    kind: 'device' | 'product',
    id: string,
    tenantId: string | null,
    operation: OperationKind,
    input: Omit<AssemblyOperationInput, 'expectedRevision'>,
    timeoutMillis?: number,
  ): Promise<OperationRecord> {
    if (kind !== 'device') throw platformError('validation', '只有设备支持执行操作')
    const view = await this.views.view(kind, id, tenantId)
    return await this.executeAndWaitOnView(
      view,
      operation,
      { ...input, expectedRevision: view.revision },
      timeoutMillis,
    )
  }

  /** 在同一个视图上完成校验与有界等待，避免预算和乐观锁跨版本。 */
  private async executeAndWaitOnView(
    view: AssemblyView,
    operation: OperationKind,
    input: AssemblyOperationInput,
    timeoutMillis?: number,
  ): Promise<OperationRecord> {
    const budget = Math.max(0, timeoutMillis ?? executionBudgetOf(view, operation, input.key))
    const deadline = Date.now() + budget
    const record = await this.executeWithin(view, operation, input)
    if (record.state !== 'PENDING' && record.state !== 'RUNNING') return record
    // 同一进程跑 worker 时让它立即领这一条，避免干等一个 500ms 的轮询周期。
    // 端口缺席、没有领到单或执行超过预算都退化为轮询；已经领到单后的执行异常
    // 会由 `kickExecutor()` 带回，交给 `awaitTerminal()` 与记录状态一起判定。
    const failure = await this.kickExecutor(record.id, view.nodeId, deadline)
    return await this.awaitTerminal(record.id, deadline, failure, operation)
  }

  /**
   * 同步语义：等这条操作记录离开 `PENDING`/`RUNNING` 后回读终态。
   *
   * Thing 单值写在 JVM 上与执行是同一个请求事务，调用方拿到的必须是终态；
   * TS 把执行拆给了 worker，所以这里只能有界地等。等不到时不伪造状态，
   * 返回当前记录，由控制器按旧协议回 409 并带操作记录 id。
   */
  async executeAndWait(
    kind: 'device' | 'product',
    id: string,
    tenantId: string | null,
    operation: OperationKind,
    input: AssemblyOperationInput,
    timeoutMillis?: number,
  ): Promise<OperationRecord> {
    // 预算按这次的目标动作/点位算，而不是一个固定值：合法长动作不能被
    // HTTP 提前判成 409，否则调用方会以为失败并重试，造成重复下发。
    if (kind !== 'device') throw platformError('validation', '只有设备支持执行操作')
    const view = await this.views.view(kind, id, tenantId)
    return await this.executeAndWaitOnView(view, operation, input, timeoutMillis)
  }

  /** 采集 worker 的立即执行端口；**调用期**解析，理由见 {@link OPERATION_EXECUTOR}。 */
  private get executor(): OperationExecutor | undefined {
    return getServiceOptional<OperationExecutor>(OPERATION_EXECUTOR)
  }

  /**
   * 让同进程 worker 立即领这一条，但不超过请求的总等待预算。
   *
   * 设备不响应时 `executePending()` 会一直挂在协议超时上；HTTP 侧不能因此
   * 无限等待 —— 到点就返回当前记录（仍是 PENDING），由控制器回 409 并带
   * 操作记录 id。迟到的执行结果仍会由 worker 自己回写，不丢失。
   *
   * 端口**拒绝**不等于指令失败：拒绝可能来自领单 SQL 短暂失败，记录仍是
   * `PENDING`，worker 的轮询循环下一轮还会领到。所以这里不直接把异常变成
   * 500，而是把它交给 `awaitTerminal()`：只有记录已经是 `RUNNING`（说明这
   * 次调用确实领到了单）时才把执行异常暴露给调用方；仍是 `PENDING` 就继续
   * 按轮询等待。真正执行失败且 `FAILED` 回写成功时，worker 正常返回，调用方
   * 随后读到的是真实终态。
   */
  private async kickExecutor(id: string, deviceNodeId: string, deadline: number): Promise<ExecutorFailure | undefined> {
    const executor = this.executor
    if (executor === undefined) return
    const remaining = deadline - Date.now()
    if (remaining <= 0) return
    // Bun 与 DOM 的 `setTimeout` 返回类型不同；这里只保存可交给 `clearTimeout` 的句柄。
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      return await Promise.race([
        // 把拒绝转成值而不是在这里判类型：是否需要暴露还要看回读到的记录状态。
        executor.executePending(id, deviceNodeId).then(
          () => undefined,
          (error: unknown) => ({ error }),
        ),
        // 与文件内其它等待保持同一写法：不把定时器句柄存进联合类型，
        // 只用闭包标志让 `finally` 放行（Bun 与 DOM 的 Timer 类型不兼容）。
        new Promise<ExecutorFailure | undefined>((resolve) => {
          timer = setTimeout(() => {
            timer = undefined
            resolve(undefined)
          }, remaining)
        }),
      ])
    } finally {
      if (timer !== undefined) clearTimeout(timer)
    }
  }

  /**
   * 轮询一条操作记录的终态；超时或中途查不到时返回最后一次读到的记录。
   *
   * 如果执行端口抛过错，而记录仍是 `RUNNING`，说明领单已经成功、执行阶段失败
   * 且失败终态没有写回。此时立即抛出带原始错误信息的冲突错误：继续等只会把
   * 真实原因掩盖成 `设备写入状态：RUNNING`，并诱导调用方重复下发。记录仍是
   * `PENDING` 时则视为端口拒绝/没抢到，继续轮询。
   */
  private async awaitTerminal(
    id: string,
    deadline: number,
    failure: ExecutorFailure | undefined,
    operation: OperationKind,
  ): Promise<OperationRecord> {
    let latest = await this.readOperation(id)
    if (failure !== undefined && latest.state === 'RUNNING') {
      throw this.executionFailure(operation, id, latest.state, failure.error)
    }
    // 首次等待前先让出一次事件循环：worker 的领单循环在另一条异步链上，
    // 同步走完整个检查会让「刚领到单」永远读不到。
    while (latest.state === 'PENDING' || latest.state === 'RUNNING') {
      if (Date.now() >= deadline) return latest
      await new Promise((resolve) => setTimeout(resolve, OPERATION_WAIT_POLL_MILLIS))
      latest = await this.readOperation(id)
      if (failure !== undefined && latest.state === 'RUNNING') {
        throw this.executionFailure(operation, id, latest.state, failure.error)
      }
    }
    return latest
  }

  /** 把执行端异常转成平台冲突错误，保留原始错误文案与操作记录 id。 */
  private executionFailure(
    operation: OperationKind,
    id: string,
    state: string,
    error: unknown,
  ): Error {
    const label = operation === 'WRITE' ? '设备写入' : '设备动作'
    return platformError('conflict', `${label}执行异常：${errorMessage(error)}，操作记录：${id}，当前状态：${state}`)
  }

  /** 按主键回读一条操作记录；不存在时抛错，不返回伪造记录。 */
  private async readOperation(id: string): Promise<OperationRecord> {
    const rows = namedResultOf<Record<string, unknown>>(await this.db.client().rawSql(
      this.sql(`SELECT CAST(id AS TEXT) AS id, CAST(request_key AS TEXT) AS request_key, `
      + `CAST(kind AS TEXT) AS kind, CAST(interaction_key AS TEXT) AS interaction_key, `
      + `CAST(state AS TEXT) AS state, CAST(input AS TEXT) AS input, CAST(result AS TEXT) AS result, `
      + `CAST(created_at AS TEXT) AS created_at, CAST(completed_at AS TEXT) AS completed_at `
      + `FROM iot_operation WHERE CAST(id AS TEXT) = ?`),
      [id],
    ))
    const row = rows.rows[0]
    if (row === undefined) throw new Error('操作记录不存在')
    return operationOf(row)
  }

  /** 历史复用 `TelemetryQueryService.operations()`；这里只负责写与回读一条记录。 */
  private async claim(
    view: AssemblyView,
    kind: OperationKind,
    input: AssemblyOperationInput,
    targetRejection: string | null,
  ): Promise<Claim> {
    const node = bindId(view.nodeId) ?? view.nodeId
    const inputJson = stringifyJsonPreservingNumbers(input)
    const digestExpr = this.db.dialect() === 'sqlite' ? '?' : 'md5(?::jsonb::text)'
    // SQLite 没有 PG 的 jsonb 规范化；按 Kotlin canonicalRequestDigest 的键序做摘要。
    const digest = this.db.dialect() === 'sqlite'
      ? await sha256Hex(canonicalJson(inputJson))
      : inputJson

    return await this.db.transaction(async (session) => {
      const stateRow = namedResultOf<{
        readonly tenant_id: unknown
        readonly revision: unknown
        readonly enabled: unknown
      }>(await session.sql.rawSql(
        this.sql(`SELECT CAST(n.tenant_id AS TEXT) AS tenant_id, CAST(s.revision AS TEXT) AS revision, s.enabled `
          + `FROM iot_assembly_state s JOIN iot_node n ON n.id = s.owner_id `
          + `WHERE CAST(s.owner_id AS TEXT) = ? AND n.archived = ?`
          + (this.db.dialect() === 'sqlite' ? '' : ' FOR UPDATE OF s, n')),
        [node, this.db.dialect() === 'sqlite' ? 0 : false],
      ))
      const current = stateRow.rows[0]
      const tenant = current?.tenant_id ?? null
      const currentRevision = text(current?.revision)
      let rejection: string | null = null
      if (current === undefined || !truthy(current.enabled) || currentRevision !== input.expectedRevision
        || currentRevision !== view.revision) {
        rejection = '设备未启用或配置已修改'
      } else if (targetRejection !== null) {
        rejection = targetRejection
      }
      const jsonParam = new SqlDialect(() => this.db.dialect()).jsonParam('?')
      const state = rejection === null ? 'PENDING' : 'REJECTED'
      const result = rejection === null ? null : stringifyJsonPreservingNumbers(rejection)
      const completedAtValue = rejection === null || this.db.dialect() !== 'sqlite'
        ? null
        : currentTimestampMillis()
      const completedAtSql = rejection === null
        ? 'null'
        : this.db.dialect() === 'sqlite' ? '?' : 'now()'
      const inserted = namedResultOf(await session.sql.rawSql(
        this.sql(`INSERT INTO iot_operation(device_node_id,tenant_id,request_key,request_digest,`
        + `configuration_revision,kind,interaction_key,state,input,result,completed_at) `
        + `VALUES (?,?,?,${digestExpr},?,?,?,?,${jsonParam},${jsonParam},${completedAtSql}) `
        + `ON CONFLICT(device_node_id,request_key) DO NOTHING`),
        [
          node, tenant, input.requestKey, digest,
          currentRevision || view.revision, kind, input.key, state, inputJson, result,
          ...(completedAtValue === null ? [] : [completedAtValue]),
        ],
      ))
      const rows = namedResultOf<Record<string, unknown>>(await session.sql.rawSql(
        this.sql(`SELECT CAST(id AS TEXT) AS id, CAST(request_key AS TEXT) AS request_key, `
        + `(request_digest = ${digestExpr}) AS matches, `
        + `CAST(kind AS TEXT) AS kind, CAST(configuration_revision AS TEXT) AS configuration_revision, `
        + `CAST(interaction_key AS TEXT) AS interaction_key, CAST(state AS TEXT) AS state, `
        + `CAST(input AS TEXT) AS input, CAST(result AS TEXT) AS result, `
        + `CAST(created_at AS TEXT) AS created_at, CAST(completed_at AS TEXT) AS completed_at `
        + `FROM iot_operation WHERE device_node_id = ? AND request_key = ?`),
        [digest, node, input.requestKey],
      ))
      const row = rows.rows[0]
      if (row === undefined) throw new Error('操作记录写入失败')
      const record = operationOf(row)
      if (!truthy(row.matches) || text(row.kind) !== kind) {
        throw platformError('validation', '同一操作请求标识不能用于不同命令')
      }
      return {
        id: record.id,
        created: inserted.rowCount > 0,
        record,
        matches: truthy(row.matches),
        kind: text(row.kind),
      }
    })
  }

  /** 兼容调用点：占位符由 `rawSql` / `db.query` 归一，这里不再改语句。 */
  private sql(text: string): string {
    return text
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
    createdAt: instantText(row.created_at) ?? '',
    // 恒出键（`DeviceOperationRecord.completedAt: Instant?`）：未完成时是 `null`。
    // 早先这里「有值才出键」，于是 `POST` 刚建的 PENDING 记录直接少一个键。
    completedAt: instantText(row.completed_at),
  }
}

function truthy(value: unknown): boolean {
  return value === true || value === 1 || value === '1' || value === 't' || value === 'true'
}

function text(value: unknown): string {
  return value === null || value === undefined ? '' : String(value)
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * 操作记录里的 `input` / `result` 是 `jsonb`。原文保真与遥测那条同一份实现
 * （19 位整数不能经 JS `number`），差别只在 SW：这里已经在 SQL 里
 * `CAST(input AS TEXT)`，读到的是原文。
 */
function jsonValue(value: unknown): unknown {
  return parseJsonPreservingNumbers(value)
}

function currentTimestampMillis(): number {
  return Date.now()
}

/** Kotlin `canonicalRequestDigest`：对象键排序、数字去尾零，消除 JSON 排版差异。 */
function canonicalJson(json: string): string {
  const canonical = (node: unknown): string => {
    if (typeof node === 'bigint') return node.toString()
    const token = jsonTokenText(node)
    if (token !== undefined) return token
    if (Array.isArray(node)) return `[${node.map(canonical).join(',')}]`
    if (node !== null && typeof node === 'object') {
      const entries = Object.entries(node as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
      return `{${entries.map(([key, value]) => `${JSON.stringify(key)}:${canonical(value)}`).join(',')}}`
    }
    if (typeof node === 'number') return String(node)
    return JSON.stringify(node) ?? 'null'
  }
  return canonical(parseJsonPreservingNumbers(json))
}

async function sha256Hex(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}
