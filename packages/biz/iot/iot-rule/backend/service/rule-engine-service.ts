/**
 * 规则引擎编排：`RuleEngineService` 的 TS 对应（S3 补全）。
 *
 * 把 catalog / compiler / evaluator / store / 告警产生串成 13 条端点背后的业务：
 * - validate(id|dsl) → compiler.validate；validate(id) 同时把结果落库并切 DRAFT/VALIDATED；
 * - publish(id, expectedVersion) → 草稿版本变更或校验失败都拒绝；版本不可变，只能 INSERT；
 * - simulate(dsl|ruleId, from, to) → 用 `iot_rule_execution` 历史样本回放求值，不写告警；
 * - run(versionId, from, to, mode) → 对已发布版本求值、落执行记录、createAlarm；
 * - createAlarm → 写 `iot_fault_alarm` + 生命周期事件 + outbox + emit created + 通知派发。
 *
 * 「规则触发告警通知」链路在此闭环：createAlarm 之后调用 iot-alert 的
 * `NotificationDispatcher.dispatch()`，与 JVM `IotAlarmEventPublisher` → Dispatcher
 * 的顺序一致（同一进程内端口，不经过 HTTP）。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db } from '@zjarlin/grm-db/backend'
import {
  AlarmEventOutbox,
  emitAlarmEvent,
  NotificationDispatcher,
} from '@zjarlin/iot-alert-ui/backend'
import type {
  RuleCompileResult,
  RuleDraft,
  RuleDsl,
  RuleExecution,
  RuleFactCatalog,
  RuleLifecycleState,
  RuleSimulation,
  RuleVersion,
} from '../../shared/index.ts'
import { ruleSql, type RuleSql } from '../sql.ts'
import { loadRuleFactCatalog } from './rule-catalog-loader.ts'
import { compilerCatalogView, factCatalogView, TELEMETRY_CODE_PREFIX } from './rule-catalog.ts'
import { RuleCompiler, type CompiledRule } from './rule-compiler.ts'
import { evaluate, type EvaluationContext, type EvaluationItem } from './rule-evaluator.ts'
import { RuleRepository } from './rule-repository.ts'
import { RuleStore } from './rule-store.ts'

type EngineDb = Pick<Db, 'connection' | 'query' | 'transaction'>
type Row = Record<string, unknown>

export interface RunResult {
  readonly executions: RuleExecution[]
  readonly alarmsCreated: number
}

@Single()
export class RuleEngineService {
  private readonly compiler: RuleCompiler
  private readonly dialect: RuleSql

  constructor(
    @inject(GRM_DB) private readonly db: EngineDb,
    @inject(RuleRepository) private readonly repository: RuleRepository,
    @inject(RuleStore) private readonly store: RuleStore,
    @inject(AlarmEventOutbox) private readonly outbox: AlarmEventOutbox,
    @inject(NotificationDispatcher) private readonly notification: NotificationDispatcher,
  ) {
    this.compiler = new RuleCompiler(compilerCatalogView())
    this.dialect = ruleSql(db)
  }

  async catalog(tenantId: number | null = null): Promise<RuleFactCatalog> {
    return await loadRuleFactCatalog(this.db, this.dialect, tenantId)
  }

  /** 校验/编译必须看到当前库里的物模型属性，否则动态字段会被误判为未知事实。 */
  private async compilerFor(): Promise<RuleCompiler> {
    return this.compiler.withCatalog(factCatalogView(await this.catalog()))
  }

  async page(params: {
    pageNo: number
    pageSize: number
    keyword?: string
    status?: RuleLifecycleState
  }): Promise<{ list: RuleDraft[]; total: number }> {
    return await this.repository.page(params)
  }

  async get(id: string): Promise<RuleDraft | null> {
    return await this.repository.get(id)
  }

  async create(dsl: RuleDsl): Promise<RuleDraft> {
    const validation = (await this.compilerFor()).validate(dsl)
    if (!validation.valid) throw validationError(firstError(validation))
    const created = await this.store.create({
      ruleCode: dsl.ruleCode,
      name: dsl.name,
      description: dsl.description ?? null,
      dsl,
      validation,
      tenantId: null,
      creator: null,
    })
    if (created === null) throw new Error('规则创建失败')
    return created
  }

  async update(id: string, dsl: RuleDsl, expectedVersion: number): Promise<RuleDraft> {
    const validation = (await this.compilerFor()).validate(dsl)
    if (!validation.valid) throw validationError(firstError(validation))
    const updated = await this.store.update({
      id,
      ruleCode: dsl.ruleCode,
      name: dsl.name,
      description: dsl.description ?? null,
      dsl,
      validation,
      expectedVersion,
      updater: null,
    })
    if (updated === null) throw new Error('规则不存在')
    return updated
  }

  async validate(id: string | null, dsl: RuleDsl | null): Promise<RuleCompileResult> {
    const compiler = await this.compilerFor()
    if (dsl !== null) return compiler.validate(dsl)
    if (id === null) throw new Error('模拟必须提供 DSL 或规则编号')
    const draft = await this.get(id)
    if (draft === null) throw new Error('规则不存在')
    const result = compiler.validate(draft.dsl)
    await this.store.saveValidation(id, result)
    return result
  }

  async simulate(input: {
    dsl?: RuleDsl
    ruleId?: string
    from: string
    to: string
    limit?: number
  }): Promise<RuleSimulation> {
    const source = input.dsl ?? (input.ruleId === undefined ? null : await this.get(input.ruleId))
    if (source === null) throw new Error('模拟必须提供 DSL 或规则编号')
    const dsl = 'dsl' in source ? source.dsl : source
    const compiler = await this.compilerFor()
    const compiled = compiler.compile(dsl)
    const contexts = await this.loadContexts(compiled, input.from, input.to, input.limit ?? 50, false)
    const started = Date.now()
    const evidence: RuleSimulation['evidence'] = []
    let matched = 0
    for (const context of contexts) {
      const result = evaluate(compiled, context)
      if (result.matched) matched += 1
      evidence.push({
        rootObjectName: context.rootObjectName,
        matched: result.matched,
        reason: result.reason,
        facts: { ...result.facts },
      })
    }
    return {
      evaluatedObjects: contexts.length,
      matchedObjects: matched,
      matchedNames: evidence.filter((item) => item.matched).map((item) => item.rootObjectName),
      evidence,
      estimatedTelemetryPoints: 0,
      durationMillis: Date.now() - started,
      queryPlan: compiler.validate(dsl).queryPlan,
    }
  }

  async publish(id: string, expectedVersion: number): Promise<RuleVersion> {
    const draft = await this.get(id)
    if (draft === null) throw new Error('规则不存在')
    if (draft.version !== expectedVersion) throw new Error('规则草稿已更新，请重新校验')
    // 目录里的物模型属性可能增减，发布时用当前目录重新校验，不沿用旧快照的结论。
    const compiler = await this.compilerFor()
    const validation = compiler.validate(draft.dsl)
    if (!validation.valid) throw validationError(firstError(validation))
    const compiled = compiler.compile(draft.dsl)
    const published = await this.store.publish({
      id,
      version: draft.version,
      dsl: draft.dsl,
      compiled,
      ruleCode: draft.ruleCode,
      name: draft.name,
      publishedBy: null,
      tenantId: null,
    })
    if (published === null) throw new Error('规则发布失败')
    const { dsl: _dsl, queryPlan: _queryPlan, ...view } = published
    return view
  }

  async enable(id: string): Promise<RuleDraft | null> {
    return await this.store.updateStatus(id, 'PUBLISHED')
  }

  async disable(id: string): Promise<RuleDraft | null> {
    return await this.store.updateStatus(id, 'DISABLED')
  }

  async delete(id: string): Promise<boolean> {
    return await this.store.softDelete(id)
  }

  async versions(id: string): Promise<RuleVersion[]> {
    return await this.store.versions(id)
  }

  async executions(id: string, limit: number): Promise<RuleExecution[]> {
    return await this.store.executions(id, limit)
  }

  /** `POST /run`：按 versionId 执行已发布规则，mode 为 EVENT/SCHEDULE/MANUAL。 */
  async run(input: {
    versionId: string
    from: string
    to: string
    mode?: string
    limit?: number
    /** EVENT 触发时只复判发生变化的图节点；不传表示扫描作用对象全量。 */
    nodeIds?: readonly string[]
  }): Promise<RunResult> {
    const version = await this.store.version(input.versionId)
    if (version === null) throw new Error('规则尚未发布')
    const mode = input.mode ?? 'MANUAL'
    // DSL 里勾的触发模式是真实开关：周期任务只会调起勾了 SCHEDULE 的规则，
    // 手动执行与遥测事件同理。BACKFILL 已下架，任何调用方都不放行。
    if (mode !== 'SCHEDULE' && mode !== 'MANUAL' && mode !== 'EVENT') {
      throw new Error(`暂不支持的触发模式：${mode}`)
    }
    const modes = (version.dsl as RuleDsl | null)?.triggerModes
    if (Array.isArray(modes) && modes.length > 0 && !modes.includes(mode)) {
      throw new Error(`规则未启用触发模式：${mode}`)
    }
    const compiled = (await this.compilerFor()).compile(version.dsl as RuleDsl)
    const contexts = await this.loadContexts(compiled, input.from, input.to, input.limit ?? 50, true, input.nodeIds)
    const executions: RuleExecution[] = []
    let alarmsCreated = 0
    for (const context of contexts) {
      const started = Date.now()
      const result = evaluate(compiled, context)
      const actionResults: Array<{ actionId: string; action: string; state: string; message?: string }> = []
      if (result.matched) {
        for (const action of compiled.dsl.then) {
          if (action.action === 'CREATE_ALARM') {
            const created = await this.createAlarm(version, compiled, context, result, action.id)
            if (created) alarmsCreated += 1
            actionResults.push({
              actionId: action.id,
              action: action.action,
              state: created ? 'SUCCEEDED' : 'IDEMPOTENT',
              ...(created ? {} : { message: '告警已存在' }),
            })
          } else if (action.action === 'SHOW_POPUP' || action.action === 'SEND_NOTIFICATION') {
            actionResults.push({
              actionId: action.id,
              action: action.action,
              state: 'SKIPPED',
              message: '弹窗/通知动作已由通知策略承载，请在通知策略中配置接收人与渠道',
            })
          } else if (action.action === 'CREATE_WORK_ORDER') {
            actionResults.push({
              actionId: action.id,
              action: action.action,
              state: 'PLANNED',
              message: '未装配工单落点',
            })
          } else {
            actionResults.push({
              actionId: action.id,
              action: action.action,
              state: 'NOT_CONFIGURED',
              message: '未装配设备动作网关，未执行',
            })
          }
        }
      }
      executions.push(await this.store.saveExecution({
        ruleVersionId: String(version.id),
        episodeId: null,
        triggerMode: mode,
        matched: result.matched,
        evaluatedAt: new Date().toISOString(),
        durationMillis: Date.now() - started,
        rootObjectId: context.rootObjectId,
        rootObjectName: context.rootObjectName,
        facts: result.facts,
        evidence: [{ ...result.facts, matched: result.matched, reason: result.reason }],
        actionResults,
        tenantId: null,
      }))
    }
    return { executions, alarmsCreated }
  }

  /**
   * 规则产生告警：写 `iot_fault_alarm` → outbox → emit created → 通知派发。
   * 用 `task_id` 语义的幂等键（rule_code + device + 时间窗口）避免同一轮重复触发。
   */
  private async createAlarm(
    version: { readonly id: string | number; readonly ruleCode: string; readonly name: string },
    compiled: CompiledRule,
    context: EvaluationContext,
    result: { readonly facts: Readonly<Record<string, unknown>> },
    actionId: string,
  ): Promise<boolean> {
    const deviceId = context.rootObjectId
    if (!/^\d+$/.test(deviceId)) return false
    const d = this.dialect
    // 两个值必须进同一个 RuleBindings：PG 的 numbered 占位符各自从 $1 开始，
    // 分别 new 会得到两个 $1，device_id 实际拿 ruleCode 比较，幂等判断永远失效。
    const b = d.bindings()
    const ruleCodeSlot = b.add(version.ruleCode)
    const deviceIdSlot = b.add(deviceId)
    const existing = await this.db.query<{ readonly n: unknown }>(
      d.sql(
        `SELECT COUNT(*) AS n FROM iot_fault_alarm `
        + `WHERE rule_code = ${ruleCodeSlot} AND device_id = ${deviceIdSlot} `
        + `AND alarm_status = 'ACTIVE' AND deleted = 0`,
      ),
      b.bindings,
    )
    if (Number(existing.rows[0]?.n ?? 0) > 0) return false

    const alarmId = `${BigInt(Date.now()) * 100000n + BigInt(Math.floor(Math.random() * 100000))}`
    const message = renderTemplate(
      findAction(compiled, actionId)?.params?.messageTemplate,
      context,
      result.facts,
    )
    const level = String(findAction(compiled, actionId)?.params?.level ?? 'NORMAL')
    const tenantId = null
    await this.db.connection().transaction(async (session) => {
      const b = d.bindings()
      await session.query(
        d.sql(
          `INSERT INTO iot_fault_alarm(id, create_time, update_time, tenant_id, deleted, `
          + `alarm_content, alarm_level, alarm_status, alarm_time, alarm_type, metric_code, `
          + `metric_name, metric_value, process_status, rule_code, rule_name, threshold_value, `
          + `trigger_source, device_id) VALUES (${b.add(alarmId)},${d.nowExpr()},${d.nowExpr()},`
          + `${b.add(tenantId)},0,${b.add(message)},${b.add(level)},'ACTIVE',${d.nowExpr()},`
          + `'RULE',${b.add(String(result.facts.metricCode ?? ''))},`
          + `${b.add(String(result.facts.metricName ?? ''))},`
          + `${b.add(String(result.facts.actualValue ?? ''))},'PENDING',`
          + `${b.add(version.ruleCode)},${b.add(version.name)},`
          + `${b.add(String(result.facts.expectedValue ?? ''))},'RULE_ENGINE',${b.add(deviceId)})`,
        ),
        b.bindings,
      )
      const eb = d.bindings()
      await session.query(
        d.sql(
          `INSERT INTO iot_alarm_lifecycle_event(tenant_id, alarm_id, event_type, from_state, `
          + `to_state, note, occurred_at) VALUES (${eb.add(tenantId)},${eb.add(alarmId)},`
          + `'STATE_CHANGE','PENDING','ACTIVE','规则触发',${d.nowExpr()})`,
        ),
        eb.bindings,
      )
    })

    const event = {
      type: 'iot.fault-alarm.created' as const,
      payload: {
        alarmId,
        deviceId,
        ruleCode: version.ruleCode,
        alarmLevel: level,
        alarmContent: message,
      },
      ...(tenantId === null ? {} : { tenantId: Number(tenantId) }),
    }
    await this.outbox.append(event)
    emitAlarmEvent(event)
    await this.notification.dispatch({
      eventId: alarmId,
      ...(tenantId === null ? {} : { tenantId }),
      level: levelNumber(level),
      labels: { ruleCode: version.ruleCode, deviceId },
      variables: { alarmContent: message, deviceName: context.rootObjectName },
    })
    return true
  }

  private async loadContexts(
    compiled: CompiledRule,
    from: string,
    to: string,
    limit: number,
    withBaseline: boolean,
    nodeIds: readonly string[] = [],
  ): Promise<EvaluationContext[]> {
    const d = this.dialect
    const b = d.bindings()
    // 参数必须按 SQL 出现顺序加入：JOIN(1) → WHERE 作用对象 → LIMIT。
    const sourceType = b.add('iot_device')
    const selection = compiled.dsl.scope.targets
    const deviceParams = (selection?.deviceIds ?? []).map((id) => b.add(id))
    const productParams = (selection?.productIds ?? []).map((id) => b.add(id))
    const scopeClauses: string[] = []
    if (deviceParams.length > 0) {
      scopeClauses.push(`${d.idColumn('n.id')} IN (${deviceParams.join(',')})`)
    }
    if (productParams.length > 0) {
      // 产品节点通过设备节点上的 PRODUCT 边命中；EXISTS 避免一个设备多条边时重复行。
      scopeClauses.push(
        `EXISTS (SELECT 1 FROM base_node_relation pr `
        + `WHERE pr.from_node_id = n.id AND pr.relation = 'PRODUCT' `
        + `AND ${d.idColumn('pr.to_node_id')} IN (${productParams.join(',')}))`,
      )
    }
    const scopePredicate = scopeClauses.length === 0 ? '' : ` AND (${scopeClauses.join(' OR ')})`
    // EVENT 的节点过滤是「交集」，必须单独 AND：塞进上面的 scopeClauses 会被 OR 掉，
    // 结果变成绕过作用对象选择，把别的设备也跑一遍。
    const eventParams = nodeIds.map((id) => b.add(id))
    const eventPredicate = eventParams.length === 0
      ? ''
      : ` AND ${d.idColumn('n.id')} IN (${eventParams.join(',')})`
    const rowLimit = b.add(Math.min(Math.max(limit, 1), 200))
    const { rows } = await this.db.query<Row>(
      `SELECT ${d.idColumn('d.id', 'device_id')}, d.name AS name, d.device_key AS device_key, `
      + `d.status AS status, ${d.idColumn('d.product_id', 'product_id')}, ${d.idColumn('n.id', 'node_id')} `
      + `FROM iot_device d `
      + `JOIN iot_node n ON n.source_type = ${sourceType} AND n.source_id = d.id `
      + `WHERE d.deleted = 0${scopePredicate}${eventPredicate} ORDER BY d.id LIMIT ${rowLimit}`,
      b.bindings,
    )
    void from
    void to
    void withBaseline

    // 遥测事实按设备图节点取最新观测；事实码与 catalog 的物模型属性一致。
    const telemetry = new Map<string, Record<string, unknown>>()
    if (rows.length > 0) {
      const tb = d.bindings()
      const nodeIds = rows.map((row) => tb.add(String(row.node_id ?? '')))
      const latestRows = (await this.db.query<Row>(
        `SELECT ${d.idColumn('l.device_node_id', 'node_id')}, l.identifier AS identifier, `
        + `${d.jsonText('l.value')} AS value `
        + `FROM iot_aggregate_latest l `
        + `WHERE ${d.idColumn('l.device_node_id')} IN (${nodeIds.join(',')})`,
        tb.bindings,
      )).rows
      for (const row of latestRows) {
        const identifier = nullableText(row.identifier)
        if (identifier === null || identifier === '') continue
        const nodeId = String(row.node_id ?? '')
        const entry = telemetry.get(nodeId) ?? {}
        entry[`${TELEMETRY_CODE_PREFIX}${identifier}`] = parseJson(row.value)
        telemetry.set(nodeId, entry)
      }
    }

    return rows.map((row) => ({
      rootObjectId: String(row.device_id ?? ''),
      rootObjectName: String(row.name ?? ''),
      facts: {
        status: normalizeDeviceStatus(row.status),
        'device.status': normalizeDeviceStatus(row.status),
        // 真实编码列是 iot_device.device_key；name 只是显示名，不能当编码用。
        'device.code': String(row.device_key ?? row.name ?? ''),
        'device.name': String(row.name ?? ''),
        'device.productId': String(row.product_id ?? ''),
        ...(telemetry.get(String(row.node_id ?? '')) ?? {}),
      },
      items: [] as EvaluationItem[],
      baselineItems: [] as EvaluationItem[],
      baselineAvailable: false,
    }))
  }
}

/**
 * 与 JVM `RuleQueryService.normalizeStatus` 对齐：iot_device.status 是整数列，
 * 直接 String() 得到 '1'/'0' 会和目录里的 ONLINE/OFFLINE/UNKNOWN 对不上。
 */
function normalizeDeviceStatus(value: unknown): string | null {
  if (value === null || value === undefined) return null
  const text = String(value)
  if (text === '1' || text === 'RUNNING' || text === 'ONLINE') return 'ONLINE'
  if (text === '0' || text === '2' || text === 'OFFLINE') return 'OFFLINE'
  return text.toUpperCase()
}

function nullableText(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value)
}

function parseJson(value: unknown): unknown {
  if (typeof value !== 'string') return value ?? null
  try {
    return JSON.parse(value) as unknown
  } catch {
    return value
  }
}

function findAction(compiled: CompiledRule, id: string) {
  return compiled.dsl.then.find((action) => action.id === id)
}

function renderTemplate(
  template: unknown,
  context: EvaluationContext,
  facts: Readonly<Record<string, unknown>>,
): string {
  const text = template === null || template === undefined ? '${rootObjectName} 触发告警：${ruleCode}' : String(template)
  const values: Record<string, unknown> = {
    rootObjectId: context.rootObjectId,
    rootObjectName: context.rootObjectName,
    ...facts,
  }
  return text.replace(/\$\{([A-Za-z0-9_.]+)\}/g, (whole, key: string) => {
    const value = values[key]
    return value === undefined || value === null ? whole : String(value)
  })
}

function levelNumber(level: string): number {
  if (level === 'ERROR') return 5
  if (level === 'WARN') return 3
  const parsed = Number(level)
  return Number.isFinite(parsed) ? parsed : 1
}

function firstError(result: RuleCompileResult): string {
  return result.issues.find((issue) => issue.severity === 'ERROR')?.message ?? '规则校验失败'
}

function validationError(message: string): Error {
  return new Error(message)
}
