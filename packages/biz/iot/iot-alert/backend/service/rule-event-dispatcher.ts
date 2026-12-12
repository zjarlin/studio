/**
 * EVENT 触发：遥测采集落库事件 → 已发布规则复判 → 告警/通知。
 *
 * JVM 侧只有 `RuleScheduledJob`（周期）与 `/run`（手动），EVENT 没有生产者；
 * TS 侧把 `iot-assembly` 的 latest 写入事件接成 Event 生产者。采集 worker
 * 每批采样只发一个事件，dispatcher 只挑「勾了 EVENT 且条件引用了本批点位」的
 * 当前发布版本，并把 `nodeIds` 收窄到发生变化的设备，避免把全量设备重跑一遍。
 *
 * 事件结构按字段形状声明，不 import iot-assembly 的后端内部文件：两个功能包
 * 都由宿主接线，互相不产生包依赖。
 */
import { randomUUID } from 'node:crypto'
import { inject, Single, type ServiceToken } from '@zjarlin/cordis-ext/backend'
import type { RuleDsl } from '../../shared/index.ts'
import { eventFactValues, TELEMETRY_CODE_PREFIX } from './rule-catalog.ts'
import { RuleEngineService } from './rule-engine-service.ts'
import { RuleStore } from './rule-store.ts'
import { parseDecimal } from './rule-number.ts'

export interface RuleTelemetryEvent {
  readonly nodeId: string
  readonly deviceId: string
  readonly tenantId: string | null
  readonly identifiers: readonly string[]
  /**
   * 旧协议推送已提交的样本快照。该通道写 `iot_telemetry_latest`，而规则引擎的
   * 当前值读取只查聚合 latest；没有快照时本次规则会读回空值或另一条管道的旧值。
   * 轮询采集自带聚合 latest，不传此字段。
   */
  readonly samples?: readonly RuleTelemetrySampleValue[] | undefined
  readonly atMillis: number
}

/** 推送接入的一个已提交点位快照；字段形状与 iot-device 的总线事件一致。 */
export interface RuleTelemetrySampleValue {
  readonly identifier: string
  readonly value: unknown
  readonly quality: string
  readonly sourceTimeMillis?: number | null | undefined
  readonly error?: string | null | undefined
}

/** 一条已提交的采集事件；形状与 `iot-device` 的总线事件一致，不产生包依赖。 */
export interface RuleObservedEvent {
  readonly eventId: string
  readonly nodeId: string
  readonly deviceId: string
  readonly tenantId: string | null
  readonly key: string
  readonly source: string
  /** 此次 MQTT 消息的实际主题。 */
  readonly sourceChannel?: string
  readonly sourceTimeMillis: number | null
  readonly receivedAtMillis: number
  readonly data: unknown
}

/** 设备连接状态跃迁事件；形状与 `iot-device` 总线一致，不产生包依赖。 */
export interface RuleStatusChangeEvent {
  readonly nodeId: string
  readonly deviceId: string
  readonly tenantId: string | null
  readonly oldStatus: string
  readonly newStatus: string
  readonly atMillis: number
}

export interface RuleEventDispatchResult {
  readonly scanned: number
  readonly executed: number
  readonly failed: number
  /**
   * 因另一个实例仍持有未过期租约而本轮未执行的版本数。
   *
   * 只有大于 0 时才出现在对象里，保持既有调用方的结果形状不变。补扫必须把
   * 它和 `failed` 一样当成「本批尚未全部结束」：否则持租约实例崩溃后，事件
   * 会被游标越过。
   */
  readonly deferred?: number
}

/** 进程内已提交事件的保留上限；只用于重复投递折叠，不承担持久化游标职责。 */
const OBSERVED_DISPATCH_CACHE_LIMIT = 4096

/**
 * 推送样本 → 本次 EVENT 执行的遥测事实覆盖。
 *
 * 轮询采集没有 `samples`，必须保持 undefined，让规则引擎继续读聚合 latest。
 * 推送接入有样本时只覆盖本批点位；没有列入本批的遥测事实仍来自 latest。
 */
function telemetryFactsOf(
  samples: readonly RuleTelemetrySampleValue[] | undefined,
): Readonly<Record<string, unknown>> | undefined {
  if (samples === undefined || samples.length === 0) return undefined
  const facts: Record<string, unknown> = {}
  for (const sample of samples) {
    const identifier = sample.identifier.trim()
    if (identifier === '') continue
    const normalized = eventFactValues('', sample.value)
    facts[`${TELEMETRY_CODE_PREFIX}${identifier}`] = normalized['device.event..value'] ?? null
  }
  return Object.keys(facts).length === 0 ? undefined : facts
}

/**
 * 单条规则版本的执行租约。
 *
 * 规则执行可能包含数据库写与通知派发，十分钟是给一次正常事件复判留的余量；实例
 * 崩溃时占位最多十分钟后由另一个实例接手，不会永久卡住同一事件。持租约期间
 * 先不续约：一次规则执行远短于租约，续约只会增加无谓的写。
 */
const EVENT_CONSUME_LEASE_MILLIS = 10 * 60 * 1000

/** 宿主只依赖此契约 token；类自身绑定仍保留给现有注入点。 */
export const RULE_EVENT_DISPATCHER_SERVICE: ServiceToken<RuleEventDispatcher> =
  Symbol.for('zjarlin.iot-alert.rule-event-dispatcher') as ServiceToken<RuleEventDispatcher>

@Single(RULE_EVENT_DISPATCHER_SERVICE)
export class RuleEventDispatcher {
  /**
   * 同一进程内已处理事件的结论与在途派发。
   *
   * 总线是同步回调，但消费方会 `void dispatcher.dispatchObserved(...)`，于是同一
   * `eventId` 的两次投递可能并发进入。这里用两类表分别承担：
   * - `inFlightObserved` 让并发重复投递共享同一轮执行；
   * - `completedObserved` 记录该事件已经成功执行过的规则版本。
   *
   * 部分版本失败时整条事件不能算完成：重放会重新执行失败版本，成功版本不再执行。
   * 失败版本重试成功后进入成功集合，后续重放不再执行。保存的是版本编号而不是整条
   * 结论，因为重放时规则库可能已经发布新版本，新版本仍应参与这个事件。
   *
   * 进程缓存只负责同一实例内的并发折叠与已成功版本的快速跳过；真正跨重启、
   * 跨实例的判据是 `iot_rule_event_consume`。执行前先原子 claim，成功后才把
   * 占位改成 COMPLETED；失败会释放占位供下一次重放重试。只能承诺成功版本
   * 至少一次执行与持久去重，不能承诺外部通知副作用精确一次。
   */
  private readonly inFlightObserved = new Map<string, Promise<RuleEventDispatchResult>>()
  private readonly completedObserved = new Map<string, Set<string>>()

  constructor(
    @inject(RuleStore) private readonly store: RuleStore,
    @inject(RuleEngineService) private readonly engine: RuleEngineService,
  ) {}

  async dispatch(
    event: RuleTelemetryEvent,
    onError?: (error: unknown, versionId: string) => void,
  ): Promise<RuleEventDispatchResult> {
    const changed = new Set(event.identifiers.map((id) => `${TELEMETRY_CODE_PREFIX}${id}`))
    if (event.nodeId === '' || changed.size === 0) {
      return { scanned: 0, executed: 0, failed: 0 }
    }
    const facts = telemetryFactsOf(event.samples)
    const versions = await this.store.activeVersions(event.tenantId)
    let executed = 0
    let failed = 0
    for (const version of versions) {
      const dsl = version.dsl as RuleDsl | null
      if (!Array.isArray(dsl?.triggerModes) || !dsl.triggerModes.includes('EVENT')) continue
      // 只跑引用了本批点位的规则；纯 device.status 规则没有遥测事件可触发。
      const fields = referencedFields(dsl as RuleDsl)
      let relevant = false
      for (const code of changed) {
        if (fields.has(code)) {
          relevant = true
          break
        }
      }
      if (!relevant) continue
      try {
        await this.engine.run({
          versionId: String(version.id),
          from: '',
          to: '',
          mode: 'EVENT',
          nodeIds: [event.nodeId],
          limit: 20,
          ...(facts === undefined ? {} : { facts }),
          tenantId: event.tenantId,
        })
        executed += 1
      } catch (error) {
        failed += 1
        onError?.(error, String(version.id))
      }
    }
    return { scanned: versions.length, executed, failed }
  }

  /**
   * 设备连接状态跃迁后触发规则。与遥测/原生事件分开：`device.status` 是设备级
   * 实体属性，不绑定点位；只选中条件引用了 `device.status` 的 EVENT 规则，其余
   * 实体/遥测条件由 `run` 读库求值。状态事实直接用本次跃迁的新值覆盖本轮上下文。
   */
  async dispatchStatus(
    event: RuleStatusChangeEvent,
    onError?: (error: unknown, versionId: string) => void,
  ): Promise<RuleEventDispatchResult> {
    if (event.nodeId === '') {
      return { scanned: 0, executed: 0, failed: 0 }
    }
    const versions = await this.store.activeVersions(event.tenantId)
    let executed = 0
    let failed = 0
    for (const version of versions) {
      const dsl = version.dsl as RuleDsl | null
      if (!Array.isArray(dsl?.triggerModes) || !dsl.triggerModes.includes('EVENT')) continue
      const fields = referencedFields(dsl as RuleDsl)
      if (!fields.has('device.status')) continue
      try {
        await this.engine.run({
          versionId: String(version.id),
          from: '',
          to: '',
          mode: 'EVENT',
          nodeIds: [event.nodeId],
          limit: 20,
          tenantId: event.tenantId,
          facts: { 'device.status': event.newStatus },
        })
        executed += 1
      } catch (error) {
        failed += 1
        onError?.(error, String(version.id))
      }
    }
    return { scanned: versions.length, executed, failed }
  }

  /**
   * 一条 `iot_observed_event` 提交后触发规则。
   *
   * 与遥测触发分开：事件事实是本次事件的载荷，不能复用 `device.telemetry.*` 的
   * latest 事实，否则规则会读回旧采样而不是事件内容。只执行勾选了 EVENT、且条件/
   * 过滤引用了该事件事实的当前发布版本；`facts` 只在本次 run 生效。
   */
  async dispatchObserved(
    event: RuleObservedEvent,
    onError?: (error: unknown, versionId: string) => void,
  ): Promise<RuleEventDispatchResult> {
    const result = await this.evaluateObserved(event, onError)
    const id = event.eventId.trim()
    if (event.nodeId !== '' && event.key.trim() !== '' && /^\d+$/.test(id)
      && result.failed === 0 && (result.deferred ?? 0) === 0) {
      await this.store.markObservedEventDispatched(id)
    }
    return result
  }

  private async evaluateObserved(
    event: RuleObservedEvent,
    onError: ((error: unknown, versionId: string) => void) | undefined,
  ): Promise<RuleEventDispatchResult> {
    if (event.nodeId === '' || event.key.trim() === '') {
      return { scanned: 0, executed: 0, failed: 0 }
    }
    // 主键来自数据库 RETURNING，正常路径恒为十进制文本。空编号仍按原逻辑执行，
    // 只是不把它塞进去重表，避免所有异常调用共享同一个空键而互相吞掉。
    const eventId = event.eventId.trim()
    if (eventId === '') {
      return (await this.dispatchObservedOnce(event, new Set<string>(), null, onError)).result
    }
    const pending = this.inFlightObserved.get(eventId)
    if (pending !== undefined) {
      return await pending
    }
    // 这一轮只读派发开始时的成功集合；结束后把整份快照写回。中间不从缓存里删
    // 条目，避免高并发下被有界淘汰误伤而让已成功的版本重放。缓存不是权威：
    // 即使这里没有记录，下一层 claim 仍会用数据库账本挡住跨实例重复。
    const completed = this.completedObserved.get(eventId) ?? new Set<string>()
    const dispatch = this.dispatchObservedOnce(event, completed, eventId, onError)
      .then((outcome) => {
        this.completedObserved.set(eventId, outcome.completed)
        this.trimObservedCache()
        return outcome.result
      })
      .finally(() => {
        this.inFlightObserved.delete(eventId)
      })
    this.inFlightObserved.set(eventId, dispatch)
    return await dispatch
  }

  /**
   * 扫描补发：把已提交但可能没来得及派发的事件重新送入派发器。
   *
   * 这段路径只解决「事件已提交、进程内总线派发前崩溃」的窗口。调用方从
   * `iot_observed_event` 读出事件原文后调用这里，`dispatchObserved()` 仍按
   * `eventId` 做进程内折叠，跨重启的正确性由 `iot_rule_event_consume` 的
   * CLAIMED/COMPLETED 账本保证。
   */
  async replayObserved(
    events: readonly RuleObservedEvent[],
    onError?: (error: unknown, versionId: string) => void,
  ): Promise<RuleEventDispatchResult> {
    let scanned = 0
    let executed = 0
    let failed = 0
    let deferred = 0
    for (const event of events) {
      try {
        const result = await this.evaluateObserved(event, onError)
        scanned += result.scanned
        executed += result.executed
        failed += result.failed
        deferred += result.deferred ?? 0
      } catch (error) {
        // 事件级异常（例如版本查询或租约写入失败）也要按单条事件隔离：补扫
        // 的批次不能因为首条事件查不到版本就停在原地，否则同批后续事件会被
        // 一直扣住，直到数据库或租约恢复。这里没有可归属的规则版本，错误
        // 回调的版本位传空串；失败计数仍让补扫保留本批重试起点。
        failed += 1
        try {
          onError?.(error, '')
        } catch {
          // 诊断回调自身失败不能把已经隔离的批次重新炸掉。
        }
      }
      // 成功与失败事件都继续遍历。已成功的事件版本由消费账本挡住，重扫整批
      // 不会重复执行；失败事件仍让补扫保留本批重试起点。
    }
    // 延后事件与失败事件都不阻止后续事件执行，但整批结果必须带上计数，
    // 让补扫保留重试起点。
    return { scanned, executed, failed, ...(deferred > 0 ? { deferred } : {}) }
  }

  /**
   * 单轮派发主体：只跑尚未成功执行过的相关规则版本。
   *
   * 本轮成功或失败的版本分别更新成功集合：失败版本不在集合里，下一次重放会重新
   * 尝试；成功后进入集合，后续重放跳过。
   */
  private async dispatchObservedOnce(
    event: RuleObservedEvent,
    completedInput: Set<string>,
    eventId: string | null,
    onError?: (error: unknown, versionId: string) => void,
  ): Promise<{ readonly result: RuleEventDispatchResult; readonly completed: Set<string> }> {
    const completed = new Set(completedInput)
    const facts = eventFactValues(event.key, event.data, event.sourceChannel)
    const versions = await this.store.activeVersions(event.tenantId)
    let executed = 0
    let failed = 0
    let deferred = 0
    for (const version of versions) {
      const versionId = String(version.id)
      if (completed.has(versionId)) continue
      const dsl = version.dsl as RuleDsl | null
      if (!Array.isArray(dsl?.triggerModes) || !dsl.triggerModes.includes('EVENT')) continue
      // 只跑引用了该事件事实（事件本身或其载荷字段）的规则。
      const fields = referencedFields(dsl as RuleDsl)
      if (!Object.keys(facts).some((code) => fields.has(code))) continue
      // 空编号或非十进制编号不记账：前者没有稳定键，后者会绑坏 BIGINT 查询。
      // 这时保持原有的单进程派发行为，不能因为账本不可用把整条事件丢掉。
      const ledgerEventId = eventId !== null && /^\d+$/.test(eventId) ? eventId : null
      const claimToken = ledgerEventId === null ? null : randomUUID()
      if (ledgerEventId !== null) {
        const claim = await this.store.claimEventVersion({
          observedEventId: ledgerEventId,
          ruleVersionId: versionId,
          claimToken: claimToken!,
          leaseMillis: EVENT_CONSUME_LEASE_MILLIS,
          tenantId: event.tenantId,
          deviceNodeId: event.nodeId,
        })
        if (claim === 'completed') {
          completed.add(versionId)
          continue
        }
        if (claim === 'busy') {
          deferred += 1
          continue
        }
      }
      try {
        await this.engine.run({
          versionId,
          from: '',
          to: '',
          mode: 'EVENT',
          nodeIds: [event.nodeId],
          limit: 20,
          facts,
          tenantId: event.tenantId,
        })
        if (ledgerEventId !== null) {
          const marked = await this.store.completeEventVersion({
            observedEventId: ledgerEventId,
            ruleVersionId: versionId,
            claimToken: claimToken!,
          })
          // 规则已执行成功但账本没落成，不能把它当作已完成：下一次重放会再执行
          // 一次，告警与 outbox 的幂等键负责兜底。报成失败，让调用方看到账本问题。
          if (!marked) throw new Error(`事件消费账本未能标记完成：event=${ledgerEventId} version=${versionId}`)
        }
        executed += 1
        completed.add(versionId)
      } catch (error) {
        if (ledgerEventId !== null) {
          // 释放失败不覆盖规则本身的错误；占位会由租约过期后重新抢占。
          try {
            await this.store.releaseEventVersion({
              observedEventId: ledgerEventId,
              ruleVersionId: versionId,
              claimToken: claimToken!,
            })
          } catch {
            // 见上。
          }
        }
        failed += 1
        onError?.(error, versionId)
      }
    }
    return {
      result: { scanned: versions.length, executed, failed, ...(deferred > 0 ? { deferred } : {}) },
      completed,
    }
  }

  /** 只淘汰已完成集合；淘汰后同一事件可再次完整执行。 */
  private trimObservedCache(): void {
    while (this.completedObserved.size > OBSERVED_DISPATCH_CACHE_LIMIT) {
      const oldest = this.completedObserved.keys().next()
      if (oldest.done === true) return
      this.completedObserved.delete(oldest.value)
    }
  }
}

/** 收集条件里实际引用的事实码，含条件组子级、右值字段与 scope 过滤。 */
function referencedFields(dsl: RuleDsl): Set<string> {
  const fields = new Set<string>()
  collect(dsl.scope?.filter, fields)
  collect(dsl.scope?.filterExpression, fields)
  collect(dsl.when?.predicate, fields)
  return fields
}

interface ExpressionLike {
  readonly left?: string | null
  readonly right?: unknown
  readonly values?: readonly unknown[] | null
  readonly children?: readonly ExpressionLike[] | null
}

/**
 * 右值里的字段引用判定。
 *
 * 求值器 `resolveRight()` 的口径是「字符串、含点、且不是十进制字面量」才按
 * 字段路径解析。相关性筛选必须用同一判据：漏掉右侧引用会让规则在派发阶段
 * 被当成「与本次事件无关」，条件永远等不到执行；把普通字面量当字段引用则
 * 只会多跑一条不命中的规则，代价小得多。所以这里宁可放宽到「所有含点的
 * 非十进制字符串」，也不静默漏执行。
 */
function rightReferenceOf(value: unknown): string | null {
  if (typeof value !== 'string' || !value.includes('.')) return null
  return parseDecimal(value) === null ? value : null
}

function collect(expression: ExpressionLike | null | undefined, fields: Set<string>): void {
  if (expression === null || expression === undefined || typeof expression !== 'object') return
  if (typeof expression.left === 'string' && expression.left !== '') fields.add(expression.left)
  const right = rightReferenceOf(expression.right)
  if (right !== null) fields.add(right)
  // `IN` / `NOT_IN` 的每个候选值也走求值器的同一套右值解析，字段引用必须一并收集。
  for (const value of expression.values ?? []) {
    const reference = rightReferenceOf(value)
    if (reference !== null) fields.add(reference)
  }
  for (const child of expression.children ?? []) collect(child, fields)
}
