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
import { legacyIdGenerator } from '@zjarlin/system-api/backend'
import { GRM_DB, type Db, namedResultOf } from '@zjarlin/tgm-ext/backend'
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
import {
  aggregateItemContribution,
  evaluate,
  evaluateCondition,
  evaluateExpression,
  type EvaluationContext,
  type EvaluationItem,
} from './rule-evaluator.ts'
import { RuleRepository } from './rule-repository.ts'
import { RuleStore } from './rule-store.ts'
import { DefaultDeviceControlPort, type DeviceControlResult } from './device-control-port.ts'
import { renderActionMessage } from './rule-message.ts'
import { renderTemplate } from './rule-template.ts'
import { NOTIFY_SOCKET_PORT, type NotifySocketPort } from './notify-socket-port.ts'

type EngineDb = Pick<Db, 'connection' | 'query' | 'transaction' | 'client'>

/**
 * 一次规则执行最多扫描的对象数。
 *
 * 冻结 Kotlin `run()` / `runPublished()` 都传 10_000；旧 TS 默认 50 会让第 51 台
 * 之后的设备永远不参与周期复判与手动执行，页面上却显示规则已发布。
 */
export const RULE_SCAN_LIMIT = 10_000

/** 模拟默认扫描 1,000 个对象（Kotlin `RuleSimulationInput.limit` 的缺省值）。 */
const RULE_SIMULATION_LIMIT = 1_000

/** 产品规则完整扫描的 keyset 页大小；只控制单次 SQL，不限制产品总成员数。 */
const RULE_CONTEXT_PAGE_SIZE = 1_000
/** 下游 IN 查询的分块大小；SQLite 与 PostgreSQL 都远低于各自参数上限。 */
const RULE_QUERY_NODE_CHUNK = 1_000
/** 非流式产品规则的内存保护；产品聚合已按页累计，不受此上限约束。 */
const RULE_FULL_SCAN_MAX = 100_000

type Row = Record<string, unknown>

interface TelemetryLoadState {
  readonly telemetry: Map<string, Record<string, unknown>>
  readonly windowSamples: Map<string, ObservationSample[]>
  readonly baselineTelemetry: Map<string, ObservationSample[]>
  estimatedTelemetryPoints: number
  baselineTelemetryPoints: number
}

interface StreamedProductGroup {
  readonly product: ProductRelation
  readonly tenantId: string | null
  totalCount: number
  matchedCount: number
  baselineItemCount: number
  baselineTotalCount: number
  baselineMatchedCount: number
}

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
    // 规则动作「WebSocket 弹窗通知」的落点。宿主在 HostServer 阶段把 AlarmSocketHub
    // 回填进同一个 holder；独立采集进程没有 Hub，动作会如实记 NOT_CONFIGURED。
    @inject(NOTIFY_SOCKET_PORT) private readonly sockets?: NotifySocketPort,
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
      input.nodeIds,
      tenantId,
      input.facts,
      // 产品规则的所有生产执行入口都必须覆盖完整成员集合；调用方的 limit
      // 只约束模拟/诊断，不能让人工执行的 50 台上限截断产品聚合分母。
      compiled.dsl.scope.rootFact === 'product',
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
            const alarm = await this.createAlarm(version, compiled, context, result, action.id)
            if (alarm.created) alarmsCreated += 1
            actionResults.push({
              actionId: action.id,
              action: action.action,
              state: alarm.state,
              ...(alarm.message === undefined ? {} : { message: alarm.message }),
            })
          } else if (action.action === 'SHOW_POPUP') {
            const popup = await this.sendPopup(action, context, result.facts, version, tenantId, evaluatedAt)
            actionResults.push({ actionId: action.id, action: action.action, ...popup })
          } else if (action.action === 'SEND_NOTIFICATION') {
            actionResults.push({
              actionId: action.id,
              action: action.action,
              state: 'SKIPPED',
              message: '发送通知已由通知策略承载，请在通知策略中配置接收人与渠道',
            })
          } else if (action.action === 'CREATE_WORK_ORDER') {
            // 待办工单功能已退役；类型仍留在规则目录里只为存量 DSL 能编译（见 rule-catalog）。
            actionResults.push({
              actionId: action.id,
              action: action.action,
              state: 'SKIPPED',
              message: '待办工单已退役，该动作不再写入任何记录',
            })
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
    const scopeObjectId = context.rootObjectId
    const deviceId = deviceIdOfRoot(scopeObjectId)
    const d = this.dialect
    const tenantId = version.tenantId ?? context.tenantId ?? null
    const b = d.bindings()
    // 告警归属必须与规则的有效租户完全一致：A 租户的同规则回落不能恢复
    // B 租户的活动告警，历史 NULL 行也不能被非空租户顺手认领。
    // 产品根对象共用 NULL device_id，必须再用精确 scope dedup_key 区分产品 A/B。
    // 绑定必须按 SQL 文本顺序落位；SQLite 的 `?` 不认按名参数。
    const ruleCodeSlot = b.add(version.ruleCode)
    const devicePredicate = deviceId === null
      ? `device_id IS NULL AND dedup_key = ${b.add(scopeDedupKey(version.ruleCode, scopeObjectId, null))}`
      : `device_id = ${b.add(deviceId)}`
    const { rows } = namedResultOf<Row>(await this.db.client().rawSql(
      d.sql(
        `SELECT ${d.idColumn('id', 'id')}, alarm_status FROM iot_fault_alarm `
        + `WHERE rule_code = ${ruleCodeSlot} AND ${devicePredicate} `
        + `AND deleted = 0 AND ${d.exactTenantOf('iot_fault_alarm', tenantId, b)} `
        + `AND (alarm_status IN ('ACTIVE','ACKNOWLEDGED') OR alarm_status IS NULL)`,
      ),
      b.bindings,
    ))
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
        const updated = namedResultOf(await session.sql.rawSql(
          d.sql(
            `UPDATE iot_fault_alarm SET alarm_status='RECOVERED', recover_time=${d.nowExpr()}, `
            + `update_time=${d.nowExpr()} WHERE ${idSlot} AND ${tenantSlot} `
            + `AND (alarm_status IN ('ACTIVE','ACKNOWLEDGED') OR alarm_status IS NULL)`,
          ),
          ub.bindings,
        ))
        if (Number(updated.rowCount ?? 0) === 0) continue
        const eb = d.bindings()
        namedResultOf(await session.sql.rawSql(
          d.sql(
            // actor_id 是 BIGINT，系统自动收敛不能写 'system'（PG 会直接报
            // invalid input syntax for type bigint）；留 NULL，用 event_type + note 标记来源。
            `INSERT INTO iot_alarm_lifecycle_event(tenant_id, alarm_id, event_type, from_state, `
            + `to_state, note, occurred_at) VALUES (${eb.add(tenantId)},${eb.add(alarmId)},`
            + `'AUTO_RECOVER',${eb.add(fromState)},'RECOVERED',${eb.add(note)},${d.nowExpr()})`,
          ),
          eb.bindings,
        ))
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
   * 「WebSocket 弹窗通知」动作：渲染模板后经告警 Hub 广播给本租户在线订阅者。
   *
   * 它不写告警库、不走通知策略的收件人解析 —— 与「入告警库」是两条独立动作，
   * 用户可以只弹窗不留库，也可以两者都选。没有在线订阅者时回执 SKIPPED，
   * 避免在执行记录里伪造一次「已送达」。
   */
  private async sendPopup(
    action: RuleActionDsl,
    context: EvaluationContext,
    facts: Readonly<Record<string, unknown>>,
    version: { readonly ruleCode: string; readonly name: string },
    tenantId: string | null,
    evaluatedAt: string,
  ): Promise<{ state: string; message?: string; externalRef?: string | null }> {
    if (this.sockets === undefined) {
      return { state: 'NOT_CONFIGURED', message: '未装配告警 WebSocket Hub，未推送弹窗' }
    }
    const params = action.params ?? {}
    const rendered = await renderActionMessage(params, context, facts, {
      ruleCode: version.ruleCode,
      ruleName: version.name,
    })
    const message = rendered.text.trim() || `${context.rootObjectName}满足规则 ${version.name}`
    const sent = this.sockets.broadcast({
      type: 'iot.fault-alarm.created',
      payload: {
        // `notifyDelivery` 让前端按「直接通知」处理：用下面渲染好的正文弹窗，
        // 不推进告警游标；`popup` 仅用于与告警广播区分，便于日志排查。
        eventId: `rule-popup:${version.ruleCode}:${context.rootObjectId}:${action.id}:${evaluatedAt}`,
        notifyDelivery: true,
        popup: true,
        alarmLevel: normalizeAlertLevel(params.level),
        alarmContent: message,
        content: message,
        title: '规则通知',
      },
      ...(tenantId === null ? {} : { tenantId: String(tenantId) }),
    })
    if (sent === 0) {
      return {
        state: 'SKIPPED',
        message: '当前没有在线的 WebSocket 订阅者，未弹出通知'
          + (rendered.scriptError === undefined ? '' : `；${rendered.scriptError}`),
      }
    }
    return {
      state: 'SUCCEEDED',
      externalRef: `ws:broadcast:${sent}`,
      ...(rendered.scriptError === undefined ? {} : { message: rendered.scriptError }),
    }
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
  ): Promise<{ created: boolean; state: string; message?: string }> {
    const scopeObjectId = context.rootObjectId
    const deviceId = deviceIdOfRoot(scopeObjectId)
    if (deviceId === null && !scopeObjectId.startsWith('product:')) {
      return { created: false, state: 'FAILED', message: '根对象不是有效设备编号，未创建告警' }
    }
    const dedupKey = scopeDedupKey(version.ruleCode, scopeObjectId, deviceId)
    const d = this.dialect
    // 有效租户来自版本，其次设备；告警幂等判断只在本租户内成立，A 租户已有
    // 活动告警不能挡住 B 租户创建同规则同设备的告警。
    const tenantId = version.tenantId ?? context.tenantId ?? null
    // 告警主键与规则执行记录共用全仓发号器：原来的「毫秒 × 100000 + 随机数」
    // 在同一毫秒内存在可测的主键冲突概率；发号器返回十进制字符串，不需要
    // `Number`，进程内序列也不会重复。
    const alarmId = legacyIdGenerator.next()
    const action = findAction(compiled, actionId)
    const rendered = await renderActionMessage(
      action?.params,
      context,
      result.facts,
      { ruleCode: version.ruleCode, ruleName: version.name },
    )
    const message = rendered.text
    // 告警等级统一落 1/3/5；历史 DSL 里的 NORMAL/WARN/ERROR/FATAL 在这里兜底归一。
    const level = normalizeAlertLevel(findAction(compiled, actionId)?.params?.level)
    const event = {
      type: 'iot.fault-alarm.created' as const,
      payload: {
        alarmId,
        deviceId,
        ruleCode: version.ruleCode,
        scopeObjectId,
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
        const lockKeySlot = lb.add(alarmLockKey(tenantId, version.ruleCode, scopeObjectId))
        namedResultOf(await session.sql.rawSql(
          d.sql(`SELECT pg_advisory_xact_lock(hashtextextended(${lockKeySlot},0))`),
          lb.bindings,
        ))
      }
      const b = d.bindings()
      // 参数必须按 SQL 出现顺序绑定：rule_code → 设备/范围键 → 租户。
      const ruleCodeSlot = b.add(version.ruleCode)
      const devicePredicate = deviceId === null
        ? `device_id IS NULL AND dedup_key = ${b.add(dedupKey)}`
        : `device_id = ${b.add(deviceId)}`
      const tenantSlot = d.exactTenantOf('iot_fault_alarm', tenantId, b)
      // 幂等只挡「仍处于活动态、且尚未处理」的告警。两条退出路径都要放行：
      // - `/iot/fault-alarm/process` 把 process_status 改成 PROCESSED；
      // - `/iot/alarm-lifecycle/recover` 把 alarm_status 改成 RECOVERED。
      // alarm_status 已是唯一状态列（三态 ACTIVE/ACKNOWLEDGED/RECOVERED），
      // 历史 NULL 行仍按「活动」看待。
      const existing = namedResultOf<{ readonly n: unknown }>(await session.sql.rawSql(
        d.sql(
          `SELECT COUNT(*) AS n FROM iot_fault_alarm `
          + `WHERE rule_code = ${ruleCodeSlot} AND ${devicePredicate} `
          + `AND deleted = 0 AND ${tenantSlot} `
          + `AND (alarm_status IN ('ACTIVE','ACKNOWLEDGED') OR alarm_status IS NULL) `
          + `AND (process_status IS NULL OR process_status <> 'PROCESSED')`,
        ),
        b.bindings,
      ))
      if (Number(existing.rows[0]?.n ?? 0) > 0) return null

      const ib = d.bindings()
      namedResultOf(await session.sql.rawSql(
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
          + `${ib.add(dedupKey)})`,
        ),
        ib.bindings,
      ))
      const eb = d.bindings()
      namedResultOf(await session.sql.rawSql(
        d.sql(
          `INSERT INTO iot_alarm_lifecycle_event(tenant_id, alarm_id, event_type, from_state, `
          + `to_state, note, occurred_at) VALUES (${eb.add(tenantId)},${eb.add(alarmId)},`
          + `'STATE_CHANGE',NULL,'ACTIVE','规则触发',${d.nowExpr()})`,
        ),
        eb.bindings,
      ))
      // 实时帧带 outbox 自增 id 作 eventId；回放帧由 outbox.replay() 注入同一个 id，
      // 两端一致浏览器才能跨刷新去重，不会把历史告警反复弹出来。游标必须与告警
      // 同一事务写入，否则「告警已提交、outbox 失败」会让重连永远收不到这一帧。
      const eventId = await this.outbox.appendInSession(session, event)
      return { eventId }
    })
    if (committed === null) return { created: false, state: 'IDEMPOTENT', message: '告警已存在' }

    emitAlarmEvent({ ...event, payload: { ...event.payload, eventId: committed.eventId } })
    await this.notification.dispatch({
      eventId: alarmId,
      ...(tenantId === null ? {} : { tenantId }),
      level,
      labels: {
        ruleCode: version.ruleCode,
        ...(deviceId === null ? {} : { deviceId }),
      },
      variables: {
        alarmContent: message,
        deviceName: context.rootObjectName,
        ruleCode: version.ruleCode,
        ruleName: version.name,
        deviceId,
      },
    })
    return {
      created: true,
      state: 'SUCCEEDED',
      ...(rendered.scriptError === undefined ? {} : { message: rendered.scriptError }),
    }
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
    nodeIds: readonly string[] = [],
    tenantId: string | null = null,
    factOverride: Readonly<Record<string, unknown>> | undefined = undefined,
    fullProductScanRequested = false,
  ): Promise<{ contexts: EvaluationContext[]; estimatedTelemetryPoints: number }> {
    const d = this.dialect
    const rootFact = compiled.dsl.scope.rootFact
    const source = compiled.dsl.when.source
    const deviceSource = rootFact === 'device' && source === 'device'
    const productSource = rootFact === 'product' && source === 'product'
    if (!deviceSource && !productSource) {
      throw new Error(`当前运行时尚未接入事实来源 ${source}，不能使用设备查询代替`)
    }
    if (!Number.isInteger(limit) || limit < 1 || limit > 10_000) {
      throw new Error('模拟对象数必须在 1 到 10000 之间')
    }
    // 当前值模式（周期复判、EVENT、手动执行不给窗口）没有可比较的“当前周期”，
    // 冻结 Kotlin 的 `load()` 也要求 from < to 才推导基线。此时保持
    // `baselineAvailable=false`，让求值器按“基线窗口缺少数据”拒绝触发，
    // 而不是拿今天的 latest 冒充基线。时间窗模式（模拟与历史回放）则与
    // `RuleQueryService.load()` 一样按 DSL 的 baseline 推导历史区间。
    const window = replayWindow(from, to)
    const baselineWindow = window === null ? null : baselineRangeOf(compiled, window)
    const eventNodeSet = new Set(nodeIds.map((id) => String(id)))
    const selection = compiled.dsl.scope.targets
    /**
     * 根设备查询。产品规则使用内部完整扫描上限时，把 10,000 当作“开始分页”的
     * 信号，按 `d.id` keyset 读到真实末尾；其它调用仍按调用方 limit 截断。
     *
     * 使用 keyset 而不是 OFFSET：产品成员集合在分页期间增长时，OFFSET 会重复或
     * 跳过设备；`d.id` 是稳定主键，且全程保持数据库十进制比较，不经过 Number。
     */
    const loadDeviceRowsPage = async (afterDeviceId: string | null, pageSize: number): Promise<Row[]> => {
      const b = d.bindings()
      // 参数必须按 SQL 出现顺序加入：JOIN → 租户 → 作用对象 → 事件 → keyset → LIMIT。
      const sourceType = b.add('iot_device')
      const tenantPredicate = d.allowsNullTenantOf(tenantId, 'n', b)
      const deviceParams = (selection?.deviceIds ?? []).map((id) => b.add(id))
      const productParams = (selection?.productIds ?? []).map((id) => b.add(id))
      const scopeClauses: string[] = []
      if (deviceParams.length > 0) {
        scopeClauses.push(`${d.idColumn('n.id')} IN (${deviceParams.join(',')})`)
      }
      if (productParams.length > 0) {
        scopeClauses.push(
          `EXISTS (SELECT 1 FROM base_node_relation pr `
          + `WHERE pr.from_node_id = n.id AND pr.relation = 'PRODUCT' `
          + `AND ${d.idColumn('pr.to_node_id')} IN (${productParams.join(',')}))`,
        )
      }
      const scopePredicate = scopeClauses.length === 0 ? '' : ` AND (${scopeClauses.join(' OR ')})`
      // EVENT 的节点过滤是交集；产品源必须仍按完整产品成员展开。
      const eventParams = nodeIds.map((id) => b.add(id))
      const eventPredicate = eventParams.length === 0
        ? ''
        : productSource
          ? ` AND EXISTS (SELECT 1 FROM base_node_relation member_edge `
            + `JOIN base_node_relation event_edge ON event_edge.to_node_id = member_edge.to_node_id `
            + `WHERE member_edge.from_node_id = ${d.idColumn('n.id')} `
            + `AND member_edge.relation = 'PRODUCT' AND event_edge.relation = 'PRODUCT' `
            + `AND event_edge.from_node_id IN (${eventParams.join(',')}))`
          : ` AND ${d.idColumn('n.id')} IN (${eventParams.join(',')})`
      const cursorPredicate = afterDeviceId === null
        ? ''
        : ` AND ${d.idGreaterThan('d.id', afterDeviceId, b)}`
      const rowLimit = b.add(pageSize)
      return (namedResultOf<Row>(await this.db.client().rawSql(
        `SELECT ${d.idColumn('d.id', 'device_id')}, d.name AS name, d.device_key AS device_key, `
        + `d.device_status AS status, `
        + `${d.idColumn('n.tenant_id', 'tenant_id')}, ${d.idColumn('n.id', 'node_id')} `
        + `FROM iot_device d `
        + `JOIN iot_node n ON n.source_type = ${sourceType} AND n.source_id = d.id `
        + `WHERE d.deleted = 0 AND n.archived = FALSE AND ${tenantPredicate}${scopePredicate}${eventPredicate}${cursorPredicate} `
        + `ORDER BY d.id LIMIT ${rowLimit}`,
        b.bindings,
      ))).rows
    }
    const fullProductScan = productSource && (fullProductScanRequested || limit === RULE_SCAN_LIMIT)
    // 历史查询的数据库侧上限，与冻结 Kotlin `loadTelemetry()` 同口径：
    // `estimatedTelemetryPoints.coerceAtLeast(1000)` 作为 SQL `LIMIT`。
    // 旧实现只按「总预算」约束内存，SQL 本身没有 LIMIT，一个月的窗口会把整段
    // 历史全部搬进来；注释写着「limit 取编译预算」却没有真正落到 SQL。
    //
    // LIMIT 内联成整数而不绑参：PostgreSQL 的 `LIMIT $n` 要求参数能被推断成
    // bigint，而 `pg` 默认不给参数带 OID；`sql.js` 绑定整数同样会退化成
    // double。两方言都只接受一个已校验的安全整数。
    //
    // 截断位置与 Kotlin 不同：Kotlin 按升序 LIMIT 留窗口最早的 N 条，随后逐条
    // 覆盖，「最后值」实际停在第 N 条；这里沿用 DESC，留窗口末尾的 N 条，最后
    // 值仍是窗口结束时的真实观测。两者都按整批结果集截断而不是每台设备留 N 条，
    // 设备数超过预算时靠后的设备仍拿不到采样。
    const telemetrySampleLimit = telemetryLimitOf(compiled)
    const eventFactsOf = (row: Row): Readonly<Record<string, unknown>> | undefined =>
      factOverride === undefined
        ? undefined
        : eventNodeSet.size === 0 || eventNodeSet.has(String(row.node_id ?? ''))
          ? factOverride
          : undefined
    const telemetryStateOf = (estimated = 0, baseline = 0): TelemetryLoadState => ({
      telemetry: new Map(),
      windowSamples: new Map(),
      baselineTelemetry: new Map(),
      estimatedTelemetryPoints: estimated,
      baselineTelemetryPoints: baseline,
    })
    /** 产品名称 / 分类是 Kotlin 目录声明的 `device.product.name`、`device.product.category`。 */
    const productRelationsOf = async (scopeRows: readonly Row[]): Promise<Map<string, ProductRelation>> => {
      const relations = new Map<string, ProductRelation>()
      for (const nodeChunk of chunksOf(scopeRows, RULE_QUERY_NODE_CHUNK)) {
        const pb = d.bindings()
        const productNodes = nodeChunk.map((row) => pb.add(String(row.node_id ?? '')))
        const products = namedResultOf<Row>(await this.db.client().rawSql(
          `SELECT ${d.idColumn('r.from_node_id', 'node_id')}, `
          + `${d.idColumn('pn.id', 'product_node_id')}, `
          + `${d.idColumn('p.id', 'product_id')}, p.name AS product_name, `
          + `p.product_key AS product_key, pc.name AS category_name `
          + `FROM base_node_relation r `
          + `JOIN iot_node pn ON pn.id = r.to_node_id AND pn.source_type = 'iot_product' `
          + `JOIN iot_product p ON p.id = pn.source_id `
          + `LEFT JOIN iot_product_category pc ON pc.id = p.category_id `
          + `WHERE r.relation = 'PRODUCT' AND pn.archived = FALSE AND p.deleted = 0 `
          + `AND ${d.idColumn('r.from_node_id')} IN (${productNodes.join(',')})`,
          pb.bindings,
        ))
        for (const row of products.rows) {
          const nodeId = String(row.node_id ?? '')
          if (nodeId === '') continue
          relations.set(nodeId, {
            nodeId: String(row.product_node_id ?? ''),
            id: nullableText(row.product_id),
            name: nullableText(row.product_name),
            key: nullableText(row.product_key),
            category: nullableText(row.category_name),
          })
        }
      }
      return relations
    }
    /** 按页装载遥测并归一成聚合 item 所需的事实与样本；跨页共享的只有查询预算。 */
    const loadTelemetry = async (scopeRows: readonly Row[], target: TelemetryLoadState): Promise<void> => {
      for (const nodeChunk of chunksOf(scopeRows, RULE_QUERY_NODE_CHUNK)) {
        const tb = d.bindings()
        const scopeNodes = nodeChunk.map((row) => tb.add(String(row.node_id ?? '')))
        const inScope = d.idColumn('l.device_node_id') + ` IN (${scopeNodes.join(',')})`
        const currentBudget = Math.max(0, telemetrySampleLimit - target.estimatedTelemetryPoints)
        let observed: Row[]
        if (window === null) {
          observed = (namedResultOf<Row>(await this.db.client().rawSql(
            `SELECT ${d.idColumn('l.device_node_id', 'node_id')}, l.identifier AS identifier, `
            + `${d.jsonText('l.value')} AS value `
            + `FROM iot_aggregate_latest l WHERE ${inScope}`,
            tb.bindings,
          ))).rows
        } else if (currentBudget === 0) {
          observed = []
        } else {
          // 同一 (节点, identifier) 在窗口内可能有多条；按时间倒序取第一条就是
          // 「窗口结束时该点位的最后观测」，与 JVM `ORDER BY ... sampled_at, id`
          // 逐条覆盖的结论一致，但不必把整个窗口搬进内存。
          observed = (namedResultOf<Row>(await this.db.client().rawSql(
            `SELECT ${d.idColumn('l.device_node_id', 'node_id')}, l.identifier AS identifier, `
            + `${d.jsonText('l.value')} AS value, l.quality AS quality, `
            + `l.sampled_at AS sampled_at `
            + `FROM iot_aggregate_telemetry l `
            + `WHERE ${inScope} `
            + `AND l.sampled_at >= ${tb.add(d.timeValue(window.startMillis))} `
            + `AND l.sampled_at < ${tb.add(d.timeValue(window.endMillis))} `
            + `ORDER BY l.device_node_id, l.sampled_at DESC, l.id DESC `
            + `LIMIT ${currentBudget}`,
            tb.bindings,
          ))).rows
        }
        // 与 JVM `RuleEvaluationBatch` 同口径：统计实际读取的采样行数，而不是
        // 按点位去重后的数量；同一 identifier 在窗口内多条也要算进去。
        // 当前值模式读的是 latest 快照，不是窗口采样，计数保持 0。
        if (window !== null) target.estimatedTelemetryPoints += observed.length
        for (const row of observed) {
          const identifier = nullableText(row.identifier)
          if (identifier === null || identifier === '') continue
          const nodeId = String(row.node_id ?? '')
          const entry = target.telemetry.get(nodeId) ?? {}
          const value = parseJson(row.value)
          // 只有历史窗口才有逐条采样；当前值模式的 latest 快照不是时间序列，
          // 不能伪造一条“刚刚采样”的样本去满足 CONTINUOUS 窗口。
          if (window !== null) {
            const samples = target.windowSamples.get(nodeId) ?? []
            samples.push({
              sampledAt: new Date(timeMillisOf(row.sampled_at)).toISOString(),
              quality: nullableText(row.quality),
              value,
            })
            target.windowSamples.set(nodeId, samples)
          }
          const code = `${TELEMETRY_CODE_PREFIX}${identifier}`
          // 时间窗模式按倒序返回：同一 identifier 只保留首次出现的那条作为
          // “窗口结束时的最后观测”；样本集合则保留全部行供连续窗口判定。
          if (window !== null && Object.prototype.hasOwnProperty.call(entry, code)) continue
          entry[code] = value
          target.telemetry.set(nodeId, entry)
        }
        // 连续窗口判定要求升序；SQL 为取最后值按倒序返回，这里统一翻回升序。
        for (const [nodeId, samples] of target.windowSamples) {
          target.windowSamples.set(
            nodeId,
            samples.sort((left, right) => Date.parse(left.sampledAt) - Date.parse(right.sampledAt)),
          )
        }
        // 基线采样必须按升序返回：连续窗口判定以末条样本为锚点，倒序会让
        // `first > start` 误判为不连续。该查询的 limit 取编译预算，与当前窗口一致。
        const baselineBudget = Math.max(0, telemetrySampleLimit - target.baselineTelemetryPoints)
        if (baselineWindow !== null && baselineBudget > 0) {
          const bb = d.bindings()
          const baselineNodes = nodeChunk.map((row) => bb.add(String(row.node_id ?? '')))
          const baselineRows = (namedResultOf<Row>(await this.db.client().rawSql(
            `SELECT ${d.idColumn('l.device_node_id', 'node_id')}, l.identifier AS identifier, `
            + `${d.jsonText('l.value')} AS value, l.quality AS quality, `
            + `l.sampled_at AS sampled_at `
            + `FROM iot_aggregate_telemetry l `
            + `WHERE ${d.idColumn('l.device_node_id')} IN (${baselineNodes.join(',')}) `
            + `AND l.sampled_at >= ${bb.add(d.timeValue(baselineWindow.startMillis))} `
            + `AND l.sampled_at < ${bb.add(d.timeValue(baselineWindow.endMillis))} `
            + `ORDER BY l.device_node_id, l.sampled_at ASC, l.id ASC `
            + `LIMIT ${baselineBudget}`,
            bb.bindings,
          ))).rows
          target.baselineTelemetryPoints += baselineRows.length
          for (const row of baselineRows) {
            const identifier = nullableText(row.identifier)
            if (identifier === null || identifier === '') continue
            const nodeId = String(row.node_id ?? '')
            const sampledAt = timeMillisOf(row.sampled_at)
            const entry = target.baselineTelemetry.get(nodeId) ?? []
            entry.push({
              sampledAt: new Date(sampledAt).toISOString(),
              quality: nullableText(row.quality),
              value: parseJson(row.value),
            })
            target.baselineTelemetry.set(nodeId, entry)
          }
        }
      }
    }

    /**
     * 产品聚合的流式路径：每页只保留当页设备、产品关系与遥测，立刻累计到产品计数。
     *
     * `MATCH_RATIO` 的分母、连续窗口过滤和基线计数都在这里按求值器同一判据累计。
     * 最终上下文只携带 product facts 与计数，不再持有 100,000 个成员 item。
     */
    if (fullProductScan && compiled.dsl.when.type === 'AGGREGATE') {
      const when = compiled.dsl.when
      const groups = new Map<string, StreamedProductGroup>()
      let afterDeviceId: string | null = null
      let estimatedTelemetryPoints = 0
      let baselineTelemetryPoints = 0
      while (true) {
        const page = await loadDeviceRowsPage(afterDeviceId, RULE_CONTEXT_PAGE_SIZE)
        if (page.length === 0) break
        const pageRelations = await productRelationsOf(page)
        const pageTelemetry = telemetryStateOf(estimatedTelemetryPoints, baselineTelemetryPoints)
        await loadTelemetry(page, pageTelemetry)
        estimatedTelemetryPoints = pageTelemetry.estimatedTelemetryPoints
        baselineTelemetryPoints = pageTelemetry.baselineTelemetryPoints
        for (const row of page) {
          const nodeId = String(row.node_id ?? '')
          const item: EvaluationItem = {
            id: String(row.device_id ?? ''),
            name: String(row.name ?? ''),
            facts: deviceFactsOf(row, pageRelations, pageTelemetry.telemetry, eventFactsOf(row)),
            samples: pageTelemetry.windowSamples.get(nodeId) ?? [],
          }
          if (!scopeHolds(compiled, item.facts)) continue
          const product = pageRelations.get(nodeId)
          if (product === undefined || product.nodeId === '') continue
          const group = groups.get(product.nodeId) ?? {
            product,
            tenantId: row.tenant_id === null || row.tenant_id === undefined ? null : String(row.tenant_id),
            totalCount: 0,
            matchedCount: 0,
            baselineItemCount: 0,
            baselineTotalCount: 0,
            baselineMatchedCount: 0,
          }
          group.totalCount += 1
          const current = aggregateItemContribution(when, item)
          if (current.matched) group.matchedCount += 1
          if (baselineWindow !== null) {
            group.baselineItemCount += 1
            const baseline: EvaluationItem = {
              id: item.id,
              name: item.name,
              facts: baselineDeviceFactsOf(row, product),
              samples: pageTelemetry.baselineTelemetry.get(nodeId) ?? [],
            }
            const base = aggregateItemContribution(when, baseline)
            if (base.eligible) group.baselineTotalCount += 1
            if (base.matched) group.baselineMatchedCount += 1
          }
          groups.set(product.nodeId, group)
        }
        const lastId = String(page[page.length - 1]?.device_id ?? '')
        if (lastId === '' || lastId === afterDeviceId) throw new Error('产品规则分页游标未推进')
        afterDeviceId = lastId
        if (page.length < RULE_CONTEXT_PAGE_SIZE) break
      }
      return {
        contexts: [...groups.values()].map((group) => ({
          rootObjectId: `product:${group.product.id ?? group.product.nodeId}`,
          rootObjectName: group.product.name ?? `产品 ${group.product.nodeId}`,
          tenantId: group.tenantId,
          facts: productScopeFactsOf(group.product, group.totalCount),
          items: [],
          baselineItems: [],
          baselineAvailable: baselineWindow !== null,
          aggregateSummary: {
            totalCount: group.totalCount,
            matchedCount: group.matchedCount,
            baselineItemCount: group.baselineItemCount,
            baselineTotalCount: group.baselineTotalCount,
            baselineMatchedCount: group.baselineMatchedCount,
          },
        })),
        estimatedTelemetryPoints: estimatedTelemetryPoints + baselineTelemetryPoints,
      }
    }

    const rows: Row[] = []
    if (fullProductScan) {
      let afterDeviceId: string | null = null
      while (true) {
        const page = await loadDeviceRowsPage(afterDeviceId, RULE_CONTEXT_PAGE_SIZE)
        if (page.length === 0) break
        rows.push(...page)
        if (rows.length > RULE_FULL_SCAN_MAX) {
          throw new Error(`非聚合产品规则成员超过完整扫描保护上限 ${RULE_FULL_SCAN_MAX}，请缩小规则作用范围`)
        }
        const lastId = String(page[page.length - 1]?.device_id ?? '')
        if (lastId === '' || lastId === afterDeviceId) throw new Error('产品规则分页游标未推进')
        afterDeviceId = lastId
        if (page.length < RULE_CONTEXT_PAGE_SIZE) break
      }
    } else {
      rows.push(...await loadDeviceRowsPage(null, limit))
    }
    // 产品名称 / 分类是 Kotlin 目录声明的 `device.product.name`、
    // `device.product.category`。没有 PRODUCT 边时两项都为 NULL，规则比较得到
    // 未命中，而不是让字段整体缺失（缺字段与「值为空」在 DSL 里是两件事）。
    const productRelations = await productRelationsOf(rows)
    // 遥测事实按设备图节点取观测值；事实码与 catalog 的物模型属性一致。
    // 时间窗模式与 current 模式各自一条 SQL，不在 JS 侧过滤整段历史。
    const telemetryLoad = telemetryStateOf()
    await loadTelemetry(rows, telemetryLoad)
    const telemetry = telemetryLoad.telemetry
    const windowSamples = telemetryLoad.windowSamples
    const baselineTelemetry = telemetryLoad.baselineTelemetry
    const estimatedTelemetryPoints = telemetryLoad.estimatedTelemetryPoints
    const baselineTelemetryPoints = telemetryLoad.baselineTelemetryPoints

    // 聚合规则的来源是“本规则作用对象集合”，不是当前遍历到的这一台设备。
    // 产品与设备选择都在查询侧展开成成员设备；items 用成员设备构造，才能让
    // MATCH_RATIO 表达多设备比例。作用对象过滤也是集合边界：被 filter 排除的
    // 设备不能进入聚合，必须先对成员 facts 求值。
    const aggregateRows = rows.filter((row) =>
      scopeHolds(compiled, deviceFactsOf(row, productRelations, telemetry, eventFactsOf(row))))
    const aggregateItems: EvaluationItem[] = aggregateRows.map((row) => ({
      id: String(row.device_id ?? ''),
      name: String(row.name ?? ''),
      // 事件事实只合并到真正触发本次 run 的成员设备，不能复制给同产品的其它成员。
      facts: deviceFactsOf(row, productRelations, telemetry, eventFactsOf(row)),
      samples: windowSamples.get(String(row.node_id ?? '')) ?? [],
    }))
    // 基线 item 与 Kotlin 一样覆盖整批设备，每台即使没有采样也保留空 samples。
    const baselineAggregateItems: EvaluationItem[] = baselineWindow === null
      ? []
      : aggregateRows.map((row) => baselineItemOf(
        row,
        baselineTelemetry.get(String(row.node_id ?? '')) ?? [],
        productRelations.get(String(row.node_id ?? '')),
      ))
    const aggregateItemByNode = new Map<string, EvaluationItem>()
    const baselineItemByNode = new Map<string, EvaluationItem>()
    aggregateRows.forEach((row, index) => {
      const nodeId = String(row.node_id ?? '')
      const item = aggregateItems[index]
      if (item !== undefined) aggregateItemByNode.set(nodeId, item)
      const baselineItem = baselineAggregateItems[index]
      if (baselineItem !== undefined) baselineItemByNode.set(nodeId, baselineItem)
    })
    if (compiled.dsl.when.type === 'AGGREGATE' && aggregateRows.length > 0) {
      if (productSource) {
        // 产品维度：每个 PRODUCT 边对应的产品一个上下文，item 是它的成员设备。
        // 没有产品边的设备不进入产品集合，不能用“首个设备”冒充产品根对象。
        const groups = new Map<string, { product: ProductRelation; rows: Row[] }>()
        for (const row of aggregateRows) {
          const product = productRelations.get(String(row.node_id ?? ''))
          if (product === undefined || product.nodeId === '') continue
          const group = groups.get(product.nodeId) ?? { product, rows: [] }
          group.rows.push(row)
          groups.set(product.nodeId, group)
        }
        return {
          contexts: [...groups.values()].map(({ product, rows: members }) => {
            const representative = members[0] as Row
            return {
              // 产品不是设备；前缀保证后续告警不会把产品节点编号写进 device_id。
              rootObjectId: `product:${product.id ?? product.nodeId}`,
              rootObjectName: product.name ?? `产品 ${product.nodeId}`,
              tenantId: representative.tenant_id === null || representative.tenant_id === undefined
                ? null
                : String(representative.tenant_id),
              facts: productScopeFactsOf(product, members.length),
              items: members.flatMap((row) => {
                const item = aggregateItemByNode.get(String(row.node_id ?? ''))
                return item === undefined ? [] : [item]
              }),
              baselineItems: baselineWindow === null
                ? []
                : members.flatMap((row) => {
                  const item = baselineItemByNode.get(String(row.node_id ?? ''))
                  return item === undefined ? [] : [item]
                }),
              baselineAvailable: baselineWindow !== null,
            }
          }),
          estimatedTelemetryPoints: estimatedTelemetryPoints + baselineTelemetryPoints,
        }
      }
      // 设备维度聚合同样收敛成一个集合级上下文，避免逐设备重复写同类告警。
      const first = aggregateRows[0] as Row
      return {
        contexts: [{
          rootObjectId: String(first.device_id ?? ''),
          rootObjectName: String(first.name ?? ''),
          tenantId: first.tenant_id === null || first.tenant_id === undefined ? null : String(first.tenant_id),
          facts: deviceFactsOf(first, productRelations, telemetry, eventFactsOf(first)),
          items: aggregateItems,
          baselineItems: baselineAggregateItems,
          baselineAvailable: baselineWindow !== null,
        }],
        estimatedTelemetryPoints: estimatedTelemetryPoints + baselineTelemetryPoints,
      }
    }
    return {
      contexts: rows.map((row) => ({
        rootObjectId: String(row.device_id ?? ''),
        rootObjectName: String(row.name ?? ''),
        // 告警归属同样取图节点租户：版本未带租户时，这正是设备实际可见的租户，
        // 不会因 `iot_device.tenant_id` 尚未回填而把告警落成全局行。
        tenantId: row.tenant_id === null || row.tenant_id === undefined ? null : String(row.tenant_id),
        facts: deviceFactsOf(row, productRelations, telemetry, eventFactsOf(row)),
        items: aggregateItems,
        baselineItems: baselineAggregateItems,
        baselineAvailable: baselineWindow !== null,
      })),
      estimatedTelemetryPoints: estimatedTelemetryPoints + baselineTelemetryPoints,
    }
  }
}

/** 稳定切块，避免一次查询绑定过多图节点参数。 */
function chunksOf<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = []
  for (let offset = 0; offset < items.length; offset += size) {
    chunks.push(items.slice(offset, offset + size))
  }
  return chunks
}

/**
 * 告警创建的并发锁键：租户 / 规则编码 / 设备号。
 *
 * 三个分量必须一起进键，缺一个都会让不同幂等域的执行互相排队或漏锁：
 * 只锁规则编码会让同一规则在多设备上串行；只锁设备会让不同规则在多设备上
 * 互相等待。用 JSON 数组而不是分隔符拼接，规则编码里出现任意字符时也不会
 * 与相邻分量拼出另一组三元组的键。
 */
function alarmLockKey(tenantId: string | null, ruleCode: string, scopeObjectId: string): string {
  return JSON.stringify(['iot.alarm', tenantId, ruleCode, scopeObjectId])
}

/** 设备根对象写十进制主键；产品根对象共享 NULL device_id，但保持独立范围键。 */
function deviceIdOfRoot(rootObjectId: string): string | null {
  return /^\d+$/.test(rootObjectId) ? rootObjectId : null
}

/** 活动告警的持久范围键。设备保持旧形状，产品用 scopeObjectId 区分同规则的不同产品。 */
function scopeDedupKey(ruleCode: string, scopeObjectId: string, deviceId: string | null): string {
  return JSON.stringify(deviceId === null
    ? { ruleCode, scopeObjectId }
    : { ruleCode, deviceId })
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

/**
 * 基线采样的一行：只保留求值器连续窗口判定需要的字段。
 *
 * `sampled_at` 在 SQLite 是整数毫秒、PostgreSQL 是 timestamptz；这里统一转为
 * ISO 文本，避免两方言在 JS 侧出现两套时间解析。
 */
interface ObservationSample {
  readonly sampledAt: string
  readonly quality: string | null
  readonly value: unknown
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

/**
 * 一次历史查询最多读多少行采样。
 *
 * 冻结 Kotlin `RuleQueryService.loadTelemetry()` 用
 * `compiled.queryPlan.estimatedTelemetryPoints.coerceAtLeast(1000)` 作为 SQL
 * `LIMIT`。TS 编译预算已把当前窗口与基线窗口相加并封顶 10000，这里沿用同一个
 * 下限 1000，短窗口规则（一分钟只有 60 个点）才不会因为预算小而漏采样。
 *
 * 历史编译产物可能缺字段、存 0 或非整数。`LIMIT` 只接受正安全整数，这类值
 * 退到下限，不能原样拼进 SQL。
 */
function telemetryLimitOf(compiled: CompiledRule): number {
  const budget = compiled.queryPlan.estimatedTelemetryPoints
  if (!Number.isSafeInteger(budget) || budget < 1) return 1_000
  return Math.min(Math.max(budget, 1_000), RULE_SCAN_LIMIT)
}

/**
 * 基线区间推导，与冻结 Kotlin `RuleQueryService.baselineRange()` 逐条对齐。
 *
 * - `PREVIOUS_PERIOD`：当前窗口整体前移一个窗口长度，`[from - span, from)`；
 * - `SAME_PERIOD_LAST_YEAR`：两端都回退 365 天；
 * - `FIXED_PERIOD`：按配置的 ISO-8601 offset 整体前移；offset 缺失或非法时
 *   返回 null，不猜一个默认值。
 *
 * 当前值模式没有 `from`/`to`，调用方不会进入这里；时间窗模式（模拟与历史
 * 回放）与冻结 Kotlin 一样按 DSL 配置推导基线区间。
 */
function baselineRangeOf(compiled: CompiledRule, window: ReplayWindow): ReplayWindow | null {
  const baseline = compiled.queryPlan.baseline
  if (baseline === null || typeof baseline !== 'object') return null
  const record = baseline as Record<string, unknown>
  const kind = record.kind
  if (kind === 'PREVIOUS_PERIOD') {
    const span = window.endMillis - window.startMillis
    return { startMillis: window.startMillis - span, endMillis: window.startMillis }
  }
  if (kind === 'SAME_PERIOD_LAST_YEAR') {
    const year = 365 * 24 * 60 * 60 * 1000
    return { startMillis: window.startMillis - year, endMillis: window.endMillis - year }
  }
  if (kind === 'FIXED_PERIOD') {
    const offset = typeof record.offset === 'string' ? record.offset.trim() : ''
    const millis = offset === '' ? Number.NaN : isoDurationMillis(offset)
    if (!Number.isFinite(millis) || millis <= 0) return null
    return { startMillis: window.startMillis - millis, endMillis: window.endMillis - millis }
  }
  return null
}

/** ISO-8601 Duration → 毫秒；与 compiler 的预算解析同口径，只用到天/时/分/秒。 */
function isoDurationMillis(text: string): number {
  const match = /^P(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec(text)
  if (match === null) return Number.NaN
  const [days = 0, hours = 0, minutes = 0, seconds = 0] = match.slice(1).map((v) => v === undefined ? 0 : Number(v))
  return (((days * 24 + hours) * 60 + minutes) * 60 + seconds) * 1000
}

/**
 * 一行历史采样的时间字段 → 毫秒。
 *
 * PostgreSQL 的 `timestamptz` 由驱动返回 `Date`，SQLite 是整数毫秒；两者都
 * 会被转成 ISO 文本交给求值器。无法解析时返回 0 而不是 `Date.now()`：
 * 一条坏采样不能伪装成“刚刚采样”，否则会凭空延长连续窗口。
 */
function timeMillisOf(value: unknown): number {
  if (value instanceof Date) return value.getTime()
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string') {
    const parsed = Date.parse(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return 0
}

/** 根作用对象过滤：与 `evaluate()` 开头的两项判断同口径。 */
function scopeHolds(compiled: CompiledRule, facts: Readonly<Record<string, unknown>>): boolean {
  const scope = compiled.dsl.scope
  if (scope.filter !== null && scope.filter !== undefined
    && !evaluateCondition(scope.filter.left, scope.filter.operator, scope.filter.right, scope.filter.values, facts)) {
    return false
  }
  if (scope.filterExpression !== null && scope.filterExpression !== undefined
    && !evaluateExpression(scope.filterExpression, facts)) {
    return false
  }
  return true
}

/**
 * 一台设备的规则事实：设备本体列、产品关系与遥测值合一。
 *
 * 当前上下文与聚合 item 必须用同一份事实，否则 `when.predicate` 对单对象成立、
 * 对聚合条目却不成立。`factOverride` 只合并到本次 run 的根上下文；基线 item 不带
 * 本次事件覆盖，避免把一次事件载荷复制成基线数据。
 */
interface ProductRelation {
  readonly nodeId: string
  readonly id: string | null
  readonly name: string | null
  readonly key: string | null
  readonly category: string | null
}

function deviceFactsOf(
  row: Row,
  productRelations: ReadonlyMap<string, ProductRelation>,
  telemetry: ReadonlyMap<string, Readonly<Record<string, unknown>>>,
  factOverride?: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const product = productRelations.get(String(row.node_id ?? ''))
  return {
    status: normalizeDeviceStatus(row.status),
    'device.status': normalizeDeviceStatus(row.status),
    'device.code': String(row.device_key ?? row.name ?? ''),
    'device.name': String(row.name ?? ''),
    'device.productId': product?.id ?? '',
    'device.product.name': product?.name ?? null,
    'device.product.category': product?.category ?? null,
    // 产品根对象的成员设备仍需暴露产品事实，单条件规则才能在成员上比较 product.*。
    'product.name': product?.name ?? null,
    'product.key': product?.key ?? null,
    'product.category': product?.category ?? null,
    ...(telemetry.get(String(row.node_id ?? '')) ?? {}),
    ...(factOverride ?? {}),
  }
}

function productScopeFactsOf(product: ProductRelation, memberCount: number): Record<string, unknown> {
  return {
    'product.name': product.name,
    'product.key': product.key,
    'product.category': product.category,
    scopeTarget: product.name ?? `产品 ${product.nodeId}`,
    memberCount,
  }
}

/**
 * 把一台设备的基线采样包装成求值 item。
 *
 * 冻结 Kotlin 对每台设备都调用 `asEvaluationItem(baselineByNode[nodeId].orEmpty())`，
 * 即使该设备在基线窗口没有任何采样，也会得到一个 `samples=[]` 的 item。
 * 这样 `baselineItems` 非空而 `baselineAvailable=true`，求值器能区分
 * 「基线区间存在但没有数据」与「根本没有基线配置」。
 */
function baselineItemOf(
  row: Row,
  samples: readonly ObservationSample[],
  product: ProductRelation | undefined,
): EvaluationItem {
  return {
    id: String(row.device_id ?? ''),
    name: String(row.name ?? ''),
    // 与当前上下文的设备事实同一份：Kotlin `asEvaluationItem()` 复用 `facts()`，
    // 基线 item 不是只带 id 的壳。产品关系也按同一 PRODUCT 边回填。
    facts: baselineDeviceFactsOf(row, product),
    samples: samples.map((sample) => ({
      sampledAt: sample.sampledAt,
      quality: sample.quality,
      value: sample.value,
    })),
  }
}

/** 基线事实不含本次事件覆盖，其余设备与产品字段与当前 item 同形。 */
function baselineDeviceFactsOf(row: Row, product: ProductRelation | undefined): Record<string, unknown> {
  return {
    status: normalizeDeviceStatus(row.status),
    'device.status': normalizeDeviceStatus(row.status),
    'device.code': String(row.device_key ?? row.name ?? ''),
    'device.name': String(row.name ?? ''),
    'device.productId': product?.id ?? '',
    'device.product.name': product?.name ?? null,
    'device.product.category': product?.category ?? null,
    'product.name': product?.name ?? null,
    'product.key': product?.key ?? null,
    'product.category': product?.category ?? null,
  }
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

/** 兼容既有调用方：模板渲染仍从本文件导出，实现已移到 `rule-template.ts`。 */
export { renderTemplate } from './rule-template.ts'
