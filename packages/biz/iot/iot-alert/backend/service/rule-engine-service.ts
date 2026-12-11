/**
 * 规则引擎编排：`RuleEngineService` 的 TS 对应（S3 补全）。
 *
 * 把 catalog / compiler / evaluator / store / 告警产生串成 13 条端点背后的业务：
 * - validate(id|dsl) → compiler.validate；validate(id) 同时把结果落库并切 DRAFT/VALIDATED；
 * - publish(id, expectedVersion) → 草稿版本变更或校验失败都拒绝；版本不可变，只能 INSERT；
 * - simulate(dsl|ruleId, from, to) → 用 `iot_aggregate_telemetry` 历史采样回放求值，不写告警；
 * - run(versionId, from, to, mode) → 对已发布版本求值、落执行记录；命中则 createAlarm，
 *   条件回落则把该规则在该设备上的活动告警自动置 RECOVERED（与 JVM episode 收敛同口径）；
 * - createAlarm → 同一事务写 `iot_fault_alarm` + 生命周期事件 + outbox，提交后才
 *   emit created 并派发通知（PG 先取事务级 advisory lock，SQLite 跳过）。
 *
 * 「规则触发告警通知」链路在此闭环：createAlarm 之后调用 iot-alert 的
 * `NotificationDispatcher.dispatch()`，与 JVM `IotAlarmEventPublisher` → Dispatcher
 * 的顺序一致（同一进程内端口，不经过 HTTP）。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db } from '@zjarlin/grm-db/backend'
import { AlarmEventOutbox } from './alarm-event-outbox.ts'
import { NotificationDispatcher } from './notification-dispatcher.ts'
import { emitAlarmEvent } from '../socket-event-bus.ts'
import { jsonTokenText, parseJsonPreservingNumbers } from '@zjarlin/platform-wire/backend'
import { normalizeAlertLevel } from '../../shared/index.ts'
import type {
  RuleActionDsl,
  RuleCompileResult,
  RuleDraft,
  RuleDsl,
  RuleExecution,
  RuleFactCatalog,
  RuleLifecycleState,
  RuleSimulation,
  RuleVersion,
} from '../../shared/index.ts'
import { ruleSql, type RuleSql } from '../rule-sql.ts'
import { loadRuleFactCatalog } from './rule-catalog-loader.ts'
import { compilerCatalogView, factCatalogView, TELEMETRY_CODE_PREFIX } from './rule-catalog.ts'
import { RuleCompiler, type CompiledRule } from './rule-compiler.ts'
import { evaluate, type EvaluationContext, type EvaluationItem } from './rule-evaluator.ts'
import { RuleRepository } from './rule-repository.ts'
import { RuleStore } from './rule-store.ts'
import { WorkOrderStore } from './work-order-store.ts'
import { DefaultDeviceControlPort, type DeviceControlResult } from './device-control-port.ts'

type EngineDb = Pick<Db, 'connection' | 'query' | 'transaction'>

/**
 * 一次规则执行最多扫描的对象数。
 *
 * 冻结 Kotlin `run()` / `runPublished()` 都传 10_000；旧 TS 默认 50 会让第 51 台
 * 之后的设备永远不参与周期复判与手动执行，页面上却显示规则已发布。
 */
export const RULE_SCAN_LIMIT = 10_000

/** 模拟默认扫描 1,000 个对象（Kotlin `RuleSimulationInput.limit` 的缺省值）。 */
const RULE_SIMULATION_LIMIT = 1_000

type Row = Record<string, unknown>

export interface RunResult {
  readonly executions: RuleExecution[]
  readonly alarmsCreated: number
  readonly alarmsRecovered: number
}

@Single()
export class RuleEngineService {
  private readonly compiler: RuleCompiler
  private readonly dialect: RuleSql
  private readonly deviceControl: DefaultDeviceControlPort

  constructor(
    @inject(GRM_DB) private readonly db: EngineDb,
    @inject(RuleRepository) private readonly repository: RuleRepository,
    @inject(RuleStore) private readonly store: RuleStore,
    @inject(AlarmEventOutbox) private readonly outbox: AlarmEventOutbox,
    @inject(NotificationDispatcher) private readonly notification: NotificationDispatcher,
    // 规则设备动作 holder：与 `DefaultNotifyChannelSender` 同一手法 —— 容器构造时
    // `@inject` 拿到的是同一个 `@Single` 实例，宿主在 HostPorts 阶段 `setDelegate()`
    // 回填真下发实现；delegate 缺席时 holder 如实回执 NOT_CONFIGURED。
    //
    // 不能用 `@unmanaged()` + 自行 `new`：那样引擎手里是裸 holder，与容器单例不是
    // 同一实例，宿主回填的 delegate 对它不可见，症状是动作一律 NOT_CONFIGURED。
    // 参数保留可选：独立进程/单测手动构造时省略，兜底一份空 holder。
    @inject(DefaultDeviceControlPort) deviceControl?: DefaultDeviceControlPort,
    @inject(WorkOrderStore) private readonly workOrders?: WorkOrderStore,
  ) {
    this.compiler = new RuleCompiler(compilerCatalogView())
    this.dialect = ruleSql(db)
    this.deviceControl = deviceControl ?? new DefaultDeviceControlPort()
  }

  async catalog(tenantId: string | null = null): Promise<RuleFactCatalog> {
    return await loadRuleFactCatalog(this.db, this.dialect, tenantId)
  }

  /** 校验/编译必须看到当前库里的物模型属性，否则动态字段会被误判为未知事实。 */
  private async compilerFor(tenantId: string | null): Promise<RuleCompiler> {
    return this.compiler.withCatalog(factCatalogView(await this.catalog(tenantId)))
  }

  async page(params: {
    pageNo: number
    pageSize: number
    keyword?: string
    status?: RuleLifecycleState
    tenantId?: string | null
  }): Promise<{ list: RuleDraft[]; total: number }> {
    return await this.repository.page(params)
  }

  async get(id: string, tenantId: string | null = null): Promise<RuleDraft | null> {
    return await this.repository.get(id, tenantId)
  }

  async create(dsl: RuleDsl, tenantId: string | null = null): Promise<RuleDraft> {
    const validation = (await this.compilerFor(tenantId)).validate(dsl)
    if (!validation.valid) throw validationError(firstError(validation))
    const created = await this.store.create({
      ruleCode: dsl.ruleCode,
      name: dsl.name,
      description: dsl.description ?? null,
      dsl,
      validation,
      tenantId,
      creator: null,
    })
    if (created === null) throw new Error('规则创建失败')
    return created
  }

  async update(
    id: string,
    dsl: RuleDsl,
    expectedVersion: number,
    tenantId: string | null = null,
  ): Promise<RuleDraft> {
    const validation = (await this.compilerFor(tenantId)).validate(dsl)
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
      tenantId,
    })
    if (updated === null) throw new Error('规则不存在')
    return updated
  }

  async validate(
    id: string | null,
    dsl: RuleDsl | null,
    tenantId: string | null = null,
  ): Promise<RuleCompileResult> {
    const compiler = await this.compilerFor(tenantId)
    if (dsl !== null) return compiler.validate(dsl)
    if (id === null) throw new Error('模拟必须提供 DSL 或规则编号')
    const draft = await this.get(id, tenantId)
    if (draft === null) throw new Error('规则不存在')
    const result = compiler.validate(draft.dsl)
    const saved = await this.store.saveValidation(id, result, tenantId)
    if (!saved) throw new Error('规则不存在')
    return result
  }

  async simulate(input: {
    dsl?: RuleDsl
    ruleId?: string
    from: string
    to: string
    limit?: number
    tenantId?: string | null
  }): Promise<RuleSimulation> {
    const tenantId = input.tenantId ?? null
    const source = input.dsl ?? (input.ruleId === undefined ? null : await this.get(input.ruleId, tenantId))
    if (source === null) throw new Error('模拟必须提供 DSL 或规则编号')
    const dsl = 'dsl' in source ? source.dsl : source
    const compiler = await this.compilerFor(tenantId)
    const compiled = compiler.compile(dsl)
    const { contexts, estimatedTelemetryPoints } = await this.loadContexts(
      compiled,
      input.from,
      input.to,
      input.limit ?? RULE_SIMULATION_LIMIT,
      false,
      [],
      tenantId,
    )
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
      estimatedTelemetryPoints,
      durationMillis: Date.now() - started,
      queryPlan: compiler.validate(dsl).queryPlan,
    }
  }

  async publish(
    id: string,
    expectedVersion: number,
    tenantId: string | null = null,
  ): Promise<RuleVersion> {
    // 发布只允许当前租户自己的草稿：NULL 全局行可读，但不能被任意租户重新发布。
    if (tenantId === null) throw new Error('规则不存在')
    const draft = await this.get(id, tenantId)
    if (draft === null) throw new Error('规则不存在')
    if (draft.version !== expectedVersion) throw new Error('规则草稿已更新，请重新校验')
    // 目录里的物模型属性可能增减，发布时用当前目录重新校验，不沿用旧快照的结论。
    const compiler = await this.compilerFor(tenantId)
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
      tenantId,
    })
    if (published === null) throw new Error('规则发布失败')
    const { dsl: _dsl, queryPlan: _queryPlan, ...view } = published
    return view
  }

  async enable(id: string, tenantId: string | null = null): Promise<RuleDraft | null> {
    return await this.store.updateStatus(id, 'PUBLISHED', tenantId)
  }

  async disable(id: string, tenantId: string | null = null): Promise<RuleDraft | null> {
    return await this.store.updateStatus(id, 'DISABLED', tenantId)
  }

  async delete(id: string, tenantId: string | null = null): Promise<boolean> {
    return await this.store.softDelete(id, tenantId)
  }

  async versions(id: string, tenantId: string | null = null): Promise<RuleVersion[]> {
    return await this.store.versions(id, tenantId)
  }

  async executions(id: string, limit: number, tenantId: string | null = null): Promise<RuleExecution[]> {
    return await this.store.executions(id, limit, tenantId)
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
    /**
     * 只对本次执行生效的事实覆盖，用于“一条已提交事件触发规则”。
     *
     * 覆盖不会写回任何 latest 行，也不会进入下一次 run；后续普通 EVENT 仍只读
     * `iot_aggregate_latest`。`facts` 由 `RuleEventDispatcher` 从已提交事件的载荷生成。
     */
    facts?: Readonly<Record<string, unknown>> | undefined
    /** 访问/触发租户；空值只允许执行 NULL 全局版本，匹配 JVM 后台任务。 */
    tenantId?: string | null
  }): Promise<RunResult> {
    const tenantId = input.tenantId ?? null
    const version = await this.store.version(input.versionId, tenantId)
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
    const compiled = (await this.compilerFor(tenantId)).compile(version.dsl as RuleDsl)
    const { contexts } = await this.loadContexts(
      compiled,
      input.from,
      input.to,
      input.limit ?? RULE_SCAN_LIMIT,
      true,
      input.nodeIds,
      tenantId,
      input.facts,
    )
    const executions: RuleExecution[] = []
    let alarmsCreated = 0
    let alarmsRecovered = 0
    for (const context of contexts) {
      const started = Date.now()
      const result = evaluate(compiled, context)
      // 同一对象一次求值只取一个时刻：episode、告警与执行记录都用它，
      // 不能各自取 Date.now() 导致三处审计时间出现毫秒级分叉。
      const evaluatedAt = new Date().toISOString()
      const tenantId = version.tenantId ?? context.tenantId ?? null
      // episode 必须先于告警动作落库：告警、执行记录都引用同一次触发周期，
      // 恢复时也由这里把 ACTIVE 收敛为 RECOVERED。统计字段只接受求值器已经
      // 产生的有限 number；数据库编号或 19 位事实文本不得经过 Number()。
      const episode = await this.store.updateEpisode({
        ruleVersionId: String(version.id),
        scopeObjectId: context.rootObjectId,
        scopeObjectName: context.rootObjectName,
        matched: result.matched,
        matchRatio: finiteNumberFact(result.facts, 'matchRatio'),
        matchedCount: finiteNumberFact(result.facts, 'matchedCount'),
        totalCount: finiteNumberFact(result.facts, 'totalCount'),
        tenantId,
        evaluatedAt,
      })
      const actionResults: Array<{ actionId: string; action: string; state: string; message?: string; externalRef?: string | null }> = []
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
            const workOrder = await this.createWorkOrder(action, context, result.facts, tenantId, version, episode?.id ?? null)
            actionResults.push({ actionId: action.id, action: action.action, ...workOrder })
          } else if (action.action === 'DEVICE_ACTION') {
            const device = await this.executeDeviceAction(action, context, result.facts, tenantId, version, episode?.id ?? null, evaluatedAt)
            actionResults.push({ actionId: action.id, action: action.action, ...device })
          } else {
            actionResults.push({
              actionId: action.id,
              action: action.action,
              state: 'NOT_CONFIGURED',
              message: '未装配设备动作网关，未执行',
            })
          }
        }
      } else if (compiled.dsl.then.some((action) => action.action === 'CREATE_ALARM')) {
        // 回落收敛：条件不再满足时，把本规则在该设备上的 ACTIVE/ACKNOWLEDGED 告警
        // 自动置 RECOVERED。否则告警会永远停在「未处理」，下次越阈值又被幂等挡住。
        const recovered = await this.recoverAlarms(version, context, result.reason)
        if (recovered > 0) {
          alarmsRecovered += recovered
          actionResults.push({
            actionId: compiled.dsl.then.find((action) => action.action === 'CREATE_ALARM')?.id ?? 'alarm',
            action: 'CREATE_ALARM',
            state: 'RECOVERED',
            message: `规则条件不满足（${result.reason}），自动恢复 ${recovered} 条告警`,
          })
        }
      }
      executions.push(await this.store.saveExecution({
        ruleVersionId: String(version.id),
        episodeId: episode?.id ?? null,
        triggerMode: mode,
        matched: result.matched,
        evaluatedAt,
        durationMillis: Date.now() - started,
        rootObjectId: context.rootObjectId,
        rootObjectName: context.rootObjectName,
        facts: result.facts,
        evidence: [{ ...result.facts, matched: result.matched, reason: result.reason }],
        actionResults,
        tenantId,
      }))
    }
    return { executions, alarmsCreated, alarmsRecovered }
  }

  /**
   * 条件回落后的自动恢复。
   *
   * JVM 基线在 episode ACTIVE→RECOVERED 时恢复告警，TS 侧此前只写不收，
   * 于是值回落后记录永远停在「未处理」，再次越阈值又被幂等挡住。这里按
   * `rule_code + device_id` 找活动告警，写 RECOVERED + recover_time + 轨迹，
   * 同时补 outbox（断线重连能收到恢复帧）并广播实时弹窗。
   * 已 PROCESSED 的告警也恢复：处理状态是「人看过没」，与告警是否仍在发生无关。
   */
  private async recoverAlarms(
    version: {
      readonly ruleCode: string
      readonly name: string
      readonly tenantId?: string | null
    },
    context: EvaluationContext,
    reason: string,
  ): Promise<number> {
    const deviceId = context.rootObjectId
    if (!/^\d+$/.test(deviceId)) return 0
    const d = this.dialect
    const tenantId = version.tenantId ?? context.tenantId ?? null
    const b = d.bindings()
    // 告警归属必须与规则的有效租户完全一致：A 租户的同规则回落不能恢复
    // B 租户的活动告警，历史 NULL 行也不能被非空租户顺手认领。
    const { rows } = await this.db.query<Row>(
      d.sql(
        `SELECT ${d.idColumn('id', 'id')}, alarm_status FROM iot_fault_alarm `
        + `WHERE rule_code = ${b.add(version.ruleCode)} AND device_id = ${b.add(deviceId)} `
        + `AND deleted = 0 AND ${d.exactTenantOf('iot_fault_alarm', tenantId, b)} `
        + `AND (alarm_status IN ('ACTIVE','ACKNOWLEDGED') OR alarm_status IS NULL)`,
      ),
      b.bindings,
    )
    if (rows.length === 0) return 0
    const note = `规则条件不满足（${reason}），自动恢复`
    const events: Array<{
      type: 'iot.fault-alarm.recovered'
      payload: Record<string, unknown>
      tenantId?: string | null
    }> = []
    await this.db.connection().transaction(async (session) => {
      for (const row of rows) {
        const alarmId = String(row.id ?? '')
        if (!/^\d+$/.test(alarmId)) continue
        const fromState = row.alarm_status === null || row.alarm_status === undefined
          ? 'ACTIVE'
          : String(row.alarm_status)
        const ub = d.bindings()
        // UPDATE 与 SELECT 共用同一条精确租户谓词：即使两次读取之间行被改写，
        // 也不能跨租户命中。绑定顺序与 SQL 文本保持一致：id → 租户。
        const idSlot = d.idEquals('id', alarmId, ub)
        const tenantSlot = d.exactTenantOf('iot_fault_alarm', tenantId, ub)
        const updated = await session.query(
          d.sql(
            `UPDATE iot_fault_alarm SET alarm_status='RECOVERED', recover_time=${d.nowExpr()}, `
            + `update_time=${d.nowExpr()} WHERE ${idSlot} AND ${tenantSlot} `
            + `AND (alarm_status IN ('ACTIVE','ACKNOWLEDGED') OR alarm_status IS NULL)`,
          ),
          ub.bindings,
        )
        if (Number(updated.rowCount ?? 0) === 0) continue
        const eb = d.bindings()
        await session.query(
          d.sql(
            // actor_id 是 BIGINT，系统自动收敛不能写 'system'（PG 会直接报
            // invalid input syntax for type bigint）；留 NULL，用 event_type + note 标记来源。
            `INSERT INTO iot_alarm_lifecycle_event(tenant_id, alarm_id, event_type, from_state, `
            + `to_state, note, occurred_at) VALUES (${eb.add(tenantId)},${eb.add(alarmId)},`
            + `'AUTO_RECOVER',${eb.add(fromState)},'RECOVERED',${eb.add(note)},${d.nowExpr()})`,
          ),
          eb.bindings,
        )
        const event: {
          type: 'iot.fault-alarm.recovered'
          payload: Record<string, unknown>
          tenantId?: string | null
        } = {
          type: 'iot.fault-alarm.recovered',
          payload: {
            alarmId,
            alarmStatus: 'RECOVERED',
            ruleCode: version.ruleCode,
            ruleName: version.name,
            deviceName: context.rootObjectName,
            alarmContent: note,
          },
          ...(tenantId === null || tenantId === undefined ? {} : { tenantId: String(tenantId) }),
        }
        const eventId = await this.outbox.appendInSession(session, event)
        // 实时帧与 outbox 回放帧必须带同一个稳定 eventId（outbox 自增 id），
        // 否则浏览器把不带 id 的帧按时间戳兜底成新事件，刷新就会重弹全部告警。
        events.push({ ...event, payload: { ...event.payload, eventId } })
      }
    })
    for (const event of events) emitAlarmEvent(event)
    return events.length
  }

  /**
   * 执行设备动作：解析目标 / 点位 / 写入值，过高风险与生效时段约束，再交设备控制
   * 端口下发。规则包不直接依赖 iot-device 后端：端口缺席回执 `NOT_CONFIGURED`，
   * 下发终态由端口回填；这里只做规则侧的解析、约束与回执映射。
   */
  /**
   * 「创建工单」动作：渲染标题/描述后写入待办表（OPEN）。
   *
   * 幂等口径与告警一致：同一规则 + 设备 + 动作下已有 OPEN/CLAIMED 工单时不再开单，
   * 回执 IDEMPOTENT；工单关闭后再次触发才允许新单。WorkOrderStore 缺席（独立进程
   * 未装配）时如实回执 NOT_CONFIGURED，不伪造成功。
   */
  private async createWorkOrder(
    action: RuleActionDsl,
    context: EvaluationContext,
    facts: Readonly<Record<string, unknown>>,
    tenantId: string | null,
    version: { readonly ruleCode: string; readonly name: string },
    episodeId: string | null,
  ): Promise<{ state: string; message?: string; externalRef?: string | null }> {
    if (this.workOrders === undefined) {
      return { state: 'NOT_CONFIGURED', message: '未装配工单落点，未执行' }
    }
    const params = action.params ?? {}
    const title = renderTemplate(params.title, context, facts, {
      ruleCode: version.ruleCode,
      ruleName: version.name,
    }).trim()
    if (title.length === 0) {
      return { state: 'REJECTED', message: '工单标题模板渲染后为空，未创建工单' }
    }
    const description = renderTemplate(params.description, context, facts, {
      ruleCode: version.ruleCode,
      ruleName: version.name,
    })
    const deviceId = /^\d+$/.test(context.rootObjectId) ? context.rootObjectId : null

    let created: Awaited<ReturnType<WorkOrderStore['createPending']>>
    try {
      created = await this.workOrders.createPending({
        tenantId,
        ruleCode: version.ruleCode,
        ruleName: version.name,
        episodeId,
        actionId: action.id,
        deviceId,
        rootObjectName: context.rootObjectName,
        title,
        description: description.trim() === '' ? null : description,
        priority: typeof params.priority === 'string' ? params.priority : null,
      })
    } catch (error) {
      return { state: 'FAILED', message: `工单创建异常：${errorMessage(error)}` }
    }
    return {
      state: created.idempotent ? 'IDEMPOTENT' : 'SUCCEEDED',
      externalRef: created.id || null,
      ...(created.idempotent ? { message: '同对象活动工单已存在，未重复创建' } : {}),
    }
  }

  private async executeDeviceAction(
    action: RuleActionDsl,
    context: EvaluationContext,
    facts: Readonly<Record<string, unknown>>,
    tenantId: string | null,
    version: { readonly ruleCode: string; readonly name: string },
    episodeId: string | null,
    evaluatedAt: string,
  ): Promise<{ state: string; message?: string; externalRef?: string | null }> {
    const params = action.params ?? {}
    const command = typeof params.command === 'string' ? params.command : ''
    const key = command === 'INVOKE_METHOD' ? params.methodKey : params.propertyKey
    const deviceId = nonEmptyText(params.target) ?? context.rootObjectId

    if (command !== 'WRITE_PROPERTY' && command !== 'INVOKE_METHOD') {
      return { state: 'REJECTED', message: `不支持的设备动作命令：${command || '(未选择)'}` }
    }
    if (!nonEmptyText(key)) {
      return { state: 'REJECTED', message: command === 'WRITE_PROPERTY' ? '缺少属性标识' : '缺少方法标识' }
    }
    if (params.highRisk === true && params.confirmed !== true) {
      return { state: 'REJECTED', message: '高风险设备动作尚未人工确认，未下发' }
    }
    if (!withinEffectiveHour(params.startHour, params.endHour)) {
      return { state: 'BLOCKED', message: '当前不在动作生效时段内，未下发' }
    }

    const renderedValue = renderTemplate(params.value, context, facts, {
      ruleCode: version.ruleCode,
      ruleName: version.name,
    })
    // 写入值模板留空时回退本次命中事实的 value，与表单占位提示一致。
    // 模板渲染恒为文本，落到数值 / 布尔点位前先把可数字化的标量归一回去；
    // 编码层要求 number / boolean，字符串数字会被协议层判「类型需要数字」拒绝。
    const value = normalizeControlValue(renderedValue === '' ? facts.value : renderedValue)

    // 幂等键必须区分本轮求值批次：episode 按（规则版本 + 根对象）复用同一行，
    // 跨触发批次恒定；而写入值 / 装配 revision 随批次变化，摘要随之不同。只靠
    // episodeId + 动作拼键，下一次下发会撞上历史记录被设备包判为「不同命令」。
    // 第四段取本轮求值时刻（与 episode、执行记录同一审计时刻），保证每次独立下发
    // 拿到独立幂等键；设备包仍对同一请求的重投做去重短路。
    const requestKey = `${version.ruleCode}:${episodeId ?? context.rootObjectId}:${action.id}:${evaluatedAt}`
    let controlResult: DeviceControlResult
    try {
      controlResult = await this.deviceControl.control({
        tenantId,
        deviceId,
        command,
        key: String(key),
        value,
        requireOnline: params.requireOnline !== false,
        requestKey,
      })
    } catch (error) {
      return { state: 'FAILED', message: `设备动作执行异常：${errorMessage(error)}` }
    }
    const actionResult: { state: string; message?: string; externalRef?: string | null } = {
      state: controlResult.state,
      externalRef: controlResult.externalRef ?? null,
    }
    if (controlResult.message !== undefined) actionResult.message = controlResult.message
    return actionResult
  }

  /**
   * 规则产生告警：同一事务内取锁 → 活动告警检查 → 写 `iot_fault_alarm` →
   * 生命周期事件 → outbox；提交后才广播实时帧并派发通知。
   *
   * 幂等键是 rule_code + device + 有效租户，只挡「仍处于活动态、且尚未处理」的告警。
   * PostgreSQL 上用事务级 advisory lock 把并发检查串行化：没有它，两个不同
   * eventId 的并发执行会同时读到「无活动告警」，各自 INSERT，留下两条 ACTIVE。
   * 锁键由租户 / 规则编码 / 设备号组成，必须稳定 —— 只有两次执行算出同一把锁，
   * 幂等检查才看得见对方的提交。
   *
   * SQLite 不取 advisory lock：嵌入式宿主是单连接单实例，数据库自身串行。
   *
   * outbox 与告警同事务是这条链路的完整边界：任何一步失败都整体回滚，
   * 不会留下「已提交但不可补发」的告警；广播与通知只在本函数看到提交结果后发生。
   */
  private async createAlarm(
    version: {
      readonly id: string | number
      readonly ruleCode: string
      readonly name: string
      readonly tenantId?: string | null
    },
    compiled: CompiledRule,
    context: EvaluationContext,
    result: { readonly facts: Readonly<Record<string, unknown>> },
    actionId: string,
  ): Promise<boolean> {
    const deviceId = context.rootObjectId
    if (!/^\d+$/.test(deviceId)) return false
    const d = this.dialect
    // 有效租户来自版本，其次设备；告警幂等判断只在本租户内成立，A 租户已有
    // 活动告警不能挡住 B 租户创建同规则同设备的告警。
    const tenantId = version.tenantId ?? context.tenantId ?? null
    const alarmId = `${BigInt(Date.now()) * 100000n + BigInt(Math.floor(Math.random() * 100000))}`
    const message = renderTemplate(
      findAction(compiled, actionId)?.params?.messageTemplate,
      context,
      result.facts,
      { ruleCode: version.ruleCode, ruleName: version.name },
    )
    // 告警等级统一落 1/3/5；历史 DSL 里的 NORMAL/WARN/ERROR/FATAL 在这里兜底归一。
    const level = normalizeAlertLevel(findAction(compiled, actionId)?.params?.level)
    const event = {
      type: 'iot.fault-alarm.created' as const,
      payload: {
        alarmId,
        deviceId,
        ruleCode: version.ruleCode,
        alarmLevel: level,
        alarmContent: message,
      },
      ...(tenantId === null ? {} : { tenantId: String(tenantId) }),
    }
    // 回调返回 `null` 表示幂等命中；只有真的写入并拿到 outbox 游标才算创建成功。
    const committed = await this.db.connection().transaction(async (session) => {
      // 锁必须在活动告警检查之前拿到：只有同一条键上的持锁者依次提交，
      // 后到者的 COUNT 才能看见前一个事务刚写入的 ACTIVE 行。方言按名字正向判断，
      // 只有 PostgreSQL 支持这句；SQLite 与将来可能新增的方言都不发 PG 专属 SQL。
      if (d.name === 'postgres') {
        const lb = d.bindings()
        const lockKeySlot = lb.add(alarmLockKey(tenantId, version.ruleCode, deviceId))
        await session.query(
          d.sql(`SELECT pg_advisory_xact_lock(hashtextextended(${lockKeySlot},0))`),
          lb.bindings,
        )
      }
      const b = d.bindings()
      // 参数必须按 SQL 出现顺序绑定：rule_code → device_id → 租户。
      const ruleCodeSlot = b.add(version.ruleCode)
      const deviceIdSlot = b.add(deviceId)
      const tenantSlot = d.exactTenantOf('iot_fault_alarm', tenantId, b)
      // 幂等只挡「仍处于活动态、且尚未处理」的告警。两条退出路径都要放行：
      // - `/iot/fault-alarm/process` 把 process_status 改成 PROCESSED；
      // - `/iot/alarm-lifecycle/recover` 把 alarm_status 改成 RECOVERED。
      // alarm_status 已是唯一状态列（三态 ACTIVE/ACKNOWLEDGED/RECOVERED），
      // 历史 NULL 行仍按「活动」看待。
      const existing = await session.query<{ readonly n: unknown }>(
        d.sql(
          `SELECT COUNT(*) AS n FROM iot_fault_alarm `
          + `WHERE rule_code = ${ruleCodeSlot} AND device_id = ${deviceIdSlot} `
          + `AND deleted = 0 AND ${tenantSlot} `
          + `AND (alarm_status IN ('ACTIVE','ACKNOWLEDGED') OR alarm_status IS NULL) `
          + `AND (process_status IS NULL OR process_status <> 'PROCESSED')`,
        ),
        b.bindings,
      )
      if (Number(existing.rows[0]?.n ?? 0) > 0) return null

      const ib = d.bindings()
      await session.query(
        d.sql(
          `INSERT INTO iot_fault_alarm(id, create_time, update_time, tenant_id, deleted, `
          + `alarm_content, alarm_level, alarm_status, alarm_time, alarm_type, metric_code, `
          + `metric_name, metric_value, process_status, rule_code, rule_name, threshold_value, `
          + `trigger_source, device_id, firing_since, dedup_key) `
          + `VALUES (${ib.add(alarmId)},${d.nowExpr()},${d.nowExpr()},`
          + `${ib.add(tenantId)},0,${ib.add(message)},${ib.add(String(level))},'ACTIVE',${d.nowExpr()},`
          + `'RULE',${ib.add(String(result.facts.metricCode ?? ''))},`
          + `${ib.add(String(result.facts.metricName ?? ''))},`
          + `${ib.add(String(result.facts.actualValue ?? ''))},'PENDING',`
          + `${ib.add(version.ruleCode)},${ib.add(version.name)},`
          + `${ib.add(String(result.facts.expectedValue ?? ''))},'RULE_ENGINE',${ib.add(deviceId)},`
          + `${d.nowExpr()},`
          + `${ib.add(JSON.stringify({ ruleCode: version.ruleCode, deviceId }))})`,
        ),
        ib.bindings,
      )
      const eb = d.bindings()
      await session.query(
        d.sql(
          `INSERT INTO iot_alarm_lifecycle_event(tenant_id, alarm_id, event_type, from_state, `
          + `to_state, note, occurred_at) VALUES (${eb.add(tenantId)},${eb.add(alarmId)},`
          + `'STATE_CHANGE',NULL,'ACTIVE','规则触发',${d.nowExpr()})`,
        ),
        eb.bindings,
      )
      // 实时帧带 outbox 自增 id 作 eventId；回放帧由 outbox.replay() 注入同一个 id，
      // 两端一致浏览器才能跨刷新去重，不会把历史告警反复弹出来。游标必须与告警
      // 同一事务写入，否则「告警已提交、outbox 失败」会让重连永远收不到这一帧。
      const eventId = await this.outbox.appendInSession(session, event)
      return { eventId }
    })
    if (committed === null) return false

    emitAlarmEvent({ ...event, payload: { ...event.payload, eventId: committed.eventId } })
    await this.notification.dispatch({
      eventId: alarmId,
      ...(tenantId === null ? {} : { tenantId }),
      level,
      labels: { ruleCode: version.ruleCode, deviceId },
      variables: {
        alarmContent: message,
        deviceName: context.rootObjectName,
        ruleCode: version.ruleCode,
        ruleName: version.name,
        deviceId,
      },
    })
    return true
  }

  /**
   * 装载本次求值的作用对象与遥测事实。
   *
   * 事实来源随 `from`/`to` 切换，与 JVM `RuleQueryService.load()` 对齐：
   * - 起止都为空（周期复判、EVENT 复判、手动执行）→ `iot_aggregate_latest` 当前值；
   * - 起止都有值（`/simulate` 的时间窗回放）→ `iot_aggregate_telemetry` 在
   *   `[from, to)` 内按 `(设备节点, identifier)` 取最后一条采样。
   *
   * 旧实现直接 `void from / void to`，于是模拟声称「按历史时间窗回放」，实际读的
   * 仍是今天的 current value；同一条规则在灾后复盘和现场实时执行会给出同一个结论。
   *
   * `limit` 是模拟对象数，与 JVM `RuleQueryService.load()` 一样只接受 1..10000，
   * 不再静默夹取到 200：调用方以为扫描了 1000 台设备、实际只跑了 200 台时，
   * 模拟结论和真实执行会悄悄分叉。返回值里的 `estimatedTelemetryPoints` 是本次
   * 实际读到的历史采样行数，当前值模式不读历史表，因此为 0。
   */
  private async loadContexts(
    compiled: CompiledRule,
    from: string,
    to: string,
    limit: number,
    withBaseline: boolean,
    nodeIds: readonly string[] = [],
    tenantId: string | null = null,
    factOverride: Readonly<Record<string, unknown>> | undefined = undefined,
  ): Promise<{ contexts: EvaluationContext[]; estimatedTelemetryPoints: number }> {
    const d = this.dialect
    // 设备查询只能服务设备事实来源。目录允许 product 来源，但产品聚合的查询
    // 尚未接入；若继续复用设备查询，页面会得到一份“看起来成功”的错误结论。
    if (compiled.dsl.scope.rootFact !== 'device' || compiled.dsl.when.source !== 'device') {
      throw new Error('当前运行时尚未接入该事实来源，不能使用设备查询代替')
    }
    if (!Number.isInteger(limit) || limit < 1 || limit > 10_000) {
      throw new Error('模拟对象数必须在 1 到 10000 之间')
    }
    const window = replayWindow(from, to)
    // 基线窗口尚未接入：JVM 的 baselineRange 在 TS 侧没有对应实现。
    // 这里显式吞掉参数，让调用方拿到的 baselineAvailable 始终为 false，
    // 避免把「未装载基线」误当成「基线为空且已参与求值」。
    void withBaseline
    const b = d.bindings()
    // 参数必须按 SQL 出现顺序加入：JOIN(1) → 租户 → WHERE 作用对象 → LIMIT。
    const sourceType = b.add('iot_device')
    // 租户可见集挂 `iot_node`，与冻结 Kotlin `RuleQueryService.load()` 一致：
    // `n.tenant_id IS NULL OR n.tenant_id = 当前租户`。`iot_device.tenant_id`
    // 只用于读侧展示与告警回填，图节点才是归档与可见集的真源；按设备列过滤会
    // 漏掉「节点已归属租户、设备行尚未补租户」的设备，也会把已归档节点跑进来。
    const tenantPredicate = d.allowsNullTenantOf(tenantId, 'n', b)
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
    const rowLimit = b.add(limit)
    const { rows } = await this.db.query<Row>(
      `SELECT ${d.idColumn('d.id', 'device_id')}, d.name AS name, d.device_key AS device_key, `
      // 规则目录里的 `device.status` 是连接状态（ONLINE/OFFLINE/HEARTBEAT_LOST/
      // DATA_ABNORMAL，空值/脏值归一为 UNKNOWN），对应 `iot_device.device_status`；
      // `iot_device.status` 是启用状态整数，两者在设备页与 REST 都是独立列，不能拿后者冒充前者。
      + `d.device_status AS status, ${d.idColumn('d.product_id', 'product_id')}, `
      + `${d.idColumn('n.tenant_id', 'tenant_id')}, ${d.idColumn('n.id', 'node_id')} `
      + `FROM iot_device d `
      + `JOIN iot_node n ON n.source_type = ${sourceType} AND n.source_id = d.id `
      + `WHERE d.deleted = 0 AND n.archived = FALSE AND ${tenantPredicate}${scopePredicate}${eventPredicate} `
      + `ORDER BY d.id LIMIT ${rowLimit}`,
      b.bindings,
    )
    // 产品名称 / 分类是 Kotlin 目录声明的 `device.product.name`、
    // `device.product.category`。没有 PRODUCT 边时两项都为 NULL，规则比较得到
    // 未命中，而不是让字段整体缺失（缺字段与「值为空」在 DSL 里是两件事）。
    const productNames = new Map<string, { name: string | null; category: string | null }>()
    if (rows.length > 0) {
      const pb = d.bindings()
      const productNodes = rows.map((row) => pb.add(String(row.node_id ?? '')))
      const products = await this.db.query<Row>(
        `SELECT ${d.idColumn('r.from_node_id', 'node_id')}, p.name AS product_name, `
        + `pc.name AS category_name FROM base_node_relation r `
        + `JOIN iot_node pn ON pn.id = r.to_node_id AND pn.source_type = 'iot_product' `
        + `JOIN iot_product p ON p.id = pn.source_id `
        + `LEFT JOIN iot_product_category pc ON pc.id = p.category_id `
        + `WHERE r.relation = 'PRODUCT' AND ${d.idColumn('r.from_node_id')} IN (${productNodes.join(',')})`,
        pb.bindings,
      )
      for (const row of products.rows) {
        const nodeId = String(row.node_id ?? '')
        if (nodeId === '') continue
        productNames.set(nodeId, {
          name: nullableText(row.product_name),
          category: nullableText(row.category_name),
        })
      }
    }
    // 遥测事实按设备图节点取观测值；事实码与 catalog 的物模型属性一致。
    // 时间窗模式与 current 模式各自一条 SQL，不在 JS 侧过滤整段历史。
    const telemetry = new Map<string, Record<string, unknown>>()
    let estimatedTelemetryPoints = 0
    if (rows.length > 0) {
      const tb = d.bindings()
      const scopeNodes = rows.map((row) => tb.add(String(row.node_id ?? '')))
      const inScope = d.idColumn('l.device_node_id') + ` IN (${scopeNodes.join(',')})`
      const observed = window === null
        ? (await this.db.query<Row>(
          `SELECT ${d.idColumn('l.device_node_id', 'node_id')}, l.identifier AS identifier, `
          + `${d.jsonText('l.value')} AS value `
          + `FROM iot_aggregate_latest l WHERE ${inScope}`,
          tb.bindings,
        )).rows
        // 同一 (节点, identifier) 在窗口内可能有多条；按时间倒序取第一条就是
        // 「窗口结束时该点位的最后观测」，与 JVM `ORDER BY ... sampled_at, id`
        // 逐条覆盖的结论一致，但不必把整个窗口搬进内存。
        : (await this.db.query<Row>(
          `SELECT ${d.idColumn('l.device_node_id', 'node_id')}, l.identifier AS identifier, `
          + `${d.jsonText('l.value')} AS value `
          + `FROM iot_aggregate_telemetry l `
          + `WHERE ${inScope} `
          + `AND l.sampled_at >= ${tb.add(d.timeValue(window.startMillis))} `
          + `AND l.sampled_at < ${tb.add(d.timeValue(window.endMillis))} `
          + `ORDER BY l.device_node_id, l.sampled_at DESC, l.id DESC`,
          tb.bindings,
        )).rows
      // 与 JVM `RuleEvaluationBatch` 同口径：统计实际读取的采样行数，而不是
      // 按点位去重后的数量；同一 identifier 在窗口内多条也要算进去。
      // 当前值模式读的是 latest 快照，不是窗口采样，计数保持 0。
      estimatedTelemetryPoints = window === null ? 0 : observed.length
      for (const row of observed) {
        const identifier = nullableText(row.identifier)
        if (identifier === null || identifier === '') continue
        const nodeId = String(row.node_id ?? '')
        const entry = telemetry.get(nodeId) ?? {}
        const code = `${TELEMETRY_CODE_PREFIX}${identifier}`
        // 时间窗模式已按倒序返回：只保留首次出现的那条历史采样。
        if (window !== null && Object.prototype.hasOwnProperty.call(entry, code)) continue
        entry[code] = parseJson(row.value)
        telemetry.set(nodeId, entry)
      }
    }

    return {
      contexts: rows.map((row) => ({
        rootObjectId: String(row.device_id ?? ''),
        rootObjectName: String(row.name ?? ''),
        // 告警归属同样取图节点租户：版本未带租户时，这正是设备实际可见的租户，
        // 不会因 `iot_device.tenant_id` 尚未回填而把告警落成全局行。
        tenantId: row.tenant_id === null || row.tenant_id === undefined ? null : String(row.tenant_id),
        facts: {
          status: normalizeDeviceStatus(row.status),
          'device.status': normalizeDeviceStatus(row.status),
          // 真实编码列是 iot_device.device_key；name 只是显示名，不能当编码用。
          'device.code': String(row.device_key ?? row.name ?? ''),
          'device.name': String(row.name ?? ''),
          'device.productId': String(row.product_id ?? ''),
          'device.product.name': productNames.get(String(row.node_id ?? ''))?.name ?? null,
          'device.product.category': productNames.get(String(row.node_id ?? ''))?.category ?? null,
          ...(telemetry.get(String(row.node_id ?? '')) ?? {}),
          // 事件覆盖只合并到本次 run 的上下文；普通执行该值恒为 undefined。
          ...(factOverride ?? {}),
        },
        items: [] as EvaluationItem[],
        baselineItems: [] as EvaluationItem[],
        baselineAvailable: false,
      })),
      estimatedTelemetryPoints,
    }
  }
}

/**
 * 告警创建的并发锁键：租户 / 规则编码 / 设备号。
 *
 * 三个分量必须一起进键，缺一个都会让不同幂等域的执行互相排队或漏锁：
 * 只锁规则编码会让同一规则在多设备上串行；只锁设备会让不同规则在多设备上
 * 互相等待。用 JSON 数组而不是分隔符拼接，规则编码里出现任意字符时也不会
 * 与相邻分量拼出另一组三元组的键。
 */
function alarmLockKey(tenantId: string | null, ruleCode: string, deviceId: string): string {
  return JSON.stringify(['iot.alarm', tenantId, ruleCode, deviceId])
}

/**
 * 设备连接状态归一：`iot_device.device_status` 存 ONLINE/OFFLINE/HEARTBEAT_LOST/
 * DATA_ABNORMAL 等文本。历史数据里也可能出现 1/0/2 或 RUNNING；在线/离线映射与
 * JVM `RuleQueryService.normalizeStatus` 一致。NULL、空串与目录外历史值归入
 * UNKNOWN，避免执行事实出现编辑器无法表达的业务状态。
 */
function normalizeDeviceStatus(value: unknown): string {
  if (value === null || value === undefined) return 'UNKNOWN'
  const text = String(value).toUpperCase()
  if (text === '1' || text === 'RUNNING' || text === 'ONLINE') return 'ONLINE'
  if (text === '0' || text === '2' || text === 'OFFLINE') return 'OFFLINE'
  if (text === 'HEARTBEAT_LOST' || text === 'DATA_ABNORMAL') return text
  return 'UNKNOWN'
}

function nullableText(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value)
}

/** 时间窗回放的毫秒区间，`null` 表示读当前值。 */
interface ReplayWindow {
  readonly startMillis: number
  readonly endMillis: number
}

/**
 * `from`/`to` → 半开时间窗 `[start, end)`。
 *
 * 两端都为空是「当前值」模式，与 JVM `run()` 在缺省窗口时不读历史的行为一致；
 * 只给一端则是调用方错误：拿一个端点去猜另一端，会让「最近五分钟」和「最近
 * 一天」两种回放悄悄共用同一份数据。两端都给时必须 `start < end`，空区间直接
 * 报错而不是返回空事实去跑出一条谁也没触发过的结论。
 */
function replayWindow(from: string, to: string): ReplayWindow | null {
  const fromText = from.trim()
  const toText = to.trim()
  if (fromText === '' && toText === '') return null
  if (fromText === '' || toText === '') throw new Error('模拟时间范围必须同时提供起止时间')
  const startMillis = Date.parse(fromText)
  const endMillis = Date.parse(toText)
  if (!Number.isFinite(startMillis) || !Number.isFinite(endMillis)) {
    throw new Error('模拟时间范围不是合法的 ISO 时间')
  }
  if (startMillis >= endMillis) throw new Error('模拟时间范围必须大于零')
  return { startMillis, endMillis }
}

function parseJson(value: unknown): unknown {
  if (typeof value !== 'string') return exactJsonValue(value ?? null)
  try {
    // `iot_aggregate_latest.value` 在 PG 上是 jsonb，读侧已投影成文本；SQLite 也是
    // TEXT。普通 `JSON.parse` 会把 19 位整数先舍成相邻的双精度值，规则比较再精确
    // 也拿不到原文。保真解析只把“经 number 中转会变”的数字换成标记，普通数字不变。
    return exactJsonValue(parseJsonPreservingNumbers(value))
  } catch {
    return value
  }
}

/**
 * 保真解析的数字标记 → 规则事实值；普通数字、字符串与容器结构保持原形。
 *
 * `JSON.rawJSON` 标记的原型为 null，`String()` 会抛出 `TypeError`，不能直接进入
 * 执行 facts。超出 JS 安全整数范围的整数保留十进制文本；其余整数与浮点回落到
 * `number`。小数标记通常只来自 JVM `Double.toString()` 与 JS 写法的差异
 * （例如 `20.0`），数值本身已是双精度，不需要因此改变事实的形状。
 */
function exactJsonValue(value: unknown): unknown {
  const token = jsonTokenText(value)
  if (token !== undefined) return exactJsonNumber(token)
  if (Array.isArray(value)) return value.map((item) => exactJsonValue(item))
  if (value !== null && typeof value === 'object') {
    const normalized: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      normalized[key] = exactJsonValue(item)
    }
    return normalized
  }
  if (typeof value === 'bigint') return value.toString()
  return value
}

/** 数字 token → 安全整数或浮点的 `number`；只有超出安全范围的整数保留原文。 */
function exactJsonNumber(token: string): number | string {
  if (/^-?\d+$/.test(token)) {
    const integer = BigInt(token)
    const maxSafeInteger = BigInt(Number.MAX_SAFE_INTEGER)
    if (integer >= -maxSafeInteger && integer <= maxSafeInteger) return Number(token)
    return token
  }
  const value = Number(token)
  return Number.isFinite(value) ? value : token
}

function findAction(compiled: CompiledRule, id: string) {
  return compiled.dsl.then.find((action) => action.id === id)
}

/**
 * 取 episode 统计事实里的有限 number。
 *
 * 求值器为聚合规则写入 `matchRatio` / `matchedCount` / `totalCount` 时本来就是
 * 有限 number；19 位设备编号、阈值和其它精确十进制文本只作为 `string` 留在 facts。
 * episode 的统计列因此只接受已经存在的有限 number，绝不把文本经 `Number()` 舍入。
 */
function finiteNumberFact(facts: Readonly<Record<string, unknown>>, key: string): number | null {
  const value = facts[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

export function renderTemplate(
  template: unknown,
  context: EvaluationContext,
  facts: Readonly<Record<string, unknown>>,
  rule?: { readonly ruleCode?: string; readonly ruleName?: string } | null,
): string {
  const text = template === null || template === undefined ? '${rootObjectName} 触发告警：${ruleCode}' : String(template)
  const values: Record<string, unknown> = {
    rootObjectId: context.rootObjectId,
    rootObjectName: context.rootObjectName,
    ...facts,
    // 规则身份不是遥测事实，旧实现没把它放进 values，导致 ${ruleCode} 原样落库。
    ruleCode: rule?.ruleCode ?? '',
    ruleName: rule?.ruleName ?? '',
  }
  return text.replace(/\$\{([A-Za-z0-9_.-]+)\}/g, (whole, key: string) => {
    const value = values[key]
    return value === undefined || value === null ? whole : String(value)
  })
}

function firstError(result: RuleCompileResult): string {
  return result.issues.find((issue) => issue.severity === 'ERROR')?.message ?? '规则校验失败'
}

function validationError(message: string): Error {
  return new Error(message)
}

/** 非空文本：空白串与 null/undefined 都视为未填。 */
function nonEmptyText(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed === '' ? null : trimmed
}

/** 十进制数字字面量（含负号、小数、指数），不含 NaN / Infinity 与千分位。 */
const CONTROL_NUMBER_LITERAL = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/

/**
 * 规则动作写入值归一：模板渲染与事实回落都可能是文本，而协议编码层对整数 / 浮点 /
 * 布尔点位要求原生 number / boolean。这里把看起来就是数字或布尔的字符串还原成标量，
 * 其余（带占位符未替换、字符串点位取值等）保持原样，交给下发侧按点位类型校验。
 */
export function normalizeControlValue(value: unknown): unknown {
  if (typeof value !== 'string') return value
  const text = value.trim()
  if (text === '') return value
  if (text === 'true') return true
  if (text === 'false') return false
  if (CONTROL_NUMBER_LITERAL.test(text)) {
    const number = Number(text)
    if (Number.isFinite(number)) return number
  }
  return value
}

/** 解析生效时段小时；非法值返回 null。 */
function effectiveHour(value: unknown): number | null {
  if (value === null || value === undefined) return null
  const hour = Number(value)
  return Number.isInteger(hour) && hour >= 0 && hour <= 23 ? hour : null
}

/**
 * 生效时段判断（UTC 墙钟小时）。起止任一为空表示全天；起止交叉（start > end）
 * 按跨零点处理。
 */
function withinEffectiveHour(startHour: unknown, endHour: unknown): boolean {
  const start = effectiveHour(startHour)
  const end = effectiveHour(endHour)
  if (start === null || end === null) return true
  const now = new Date().getUTCHours()
  return start <= end ? now >= start && now <= end : now >= start || now <= end
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
