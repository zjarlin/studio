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
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import type { RuleDsl } from '../../shared/index.ts'
import { eventFactValues, TELEMETRY_CODE_PREFIX } from './rule-catalog.ts'
import { RuleEngineService } from './rule-engine-service.ts'
import { RuleStore } from './rule-store.ts'

export interface RuleTelemetryEvent {
  readonly nodeId: string
  readonly deviceId: string
  readonly tenantId: string | null
  readonly identifiers: readonly string[]
  readonly atMillis: number
}

/** 一条已提交的采集事件；形状与 `iot-device` 的总线事件一致，不产生包依赖。 */
export interface RuleObservedEvent {
  readonly eventId: string
  readonly nodeId: string
  readonly deviceId: string
  readonly tenantId: string | null
  readonly key: string
  readonly source: string
  readonly sourceTimeMillis: number | null
  readonly receivedAtMillis: number
  readonly data: unknown
}

export interface RuleEventDispatchResult {
  readonly scanned: number
  readonly executed: number
  readonly failed: number
}

/** 进程内已提交事件的保留上限；只用于重复投递折叠，不承担持久化游标职责。 */
const OBSERVED_DISPATCH_CACHE_LIMIT = 4096

@Single()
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
   * 这是**进程内、有界**的折叠，不是跨重启、跨实例的精确一次。进程重启或换实例
   * 后仍可能重复，告警自身 `rule_code + device + ACTIVE` 幂等仍负责最终兜底。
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
    if (event.nodeId === '' || event.key.trim() === '') {
      return { scanned: 0, executed: 0, failed: 0 }
    }
    // 主键来自数据库 RETURNING，正常路径恒为十进制文本。空编号仍按原逻辑执行，
    // 只是不把它塞进去重表，避免所有异常调用共享同一个空键而互相吞掉。
    const eventId = event.eventId.trim()
    if (eventId === '') {
      return (await this.dispatchObservedOnce(event, new Set<string>(), onError)).result
    }
    const pending = this.inFlightObserved.get(eventId)
    if (pending !== undefined) {
      return await pending
    }
    // 这一轮只读派发开始时的成功集合；结束后把整份快照写回。中间不从缓存里删
    // 条目，避免高并发下被有界淘汰误伤而让已成功的版本重放。
    const completed = this.completedObserved.get(eventId) ?? new Set<string>()
    const dispatch = this.dispatchObservedOnce(event, completed, onError)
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
   * 单轮派发主体：只跑尚未成功执行过的相关规则版本。
   *
   * 本轮成功或失败的版本分别更新成功集合：失败版本不在集合里，下一次重放会重新
   * 尝试；成功后进入集合，后续重放跳过。
   */
  private async dispatchObservedOnce(
    event: RuleObservedEvent,
    completedInput: Set<string>,
    onError?: (error: unknown, versionId: string) => void,
  ): Promise<{ readonly result: RuleEventDispatchResult; readonly completed: Set<string> }> {
    const completed = new Set(completedInput)
    const facts = eventFactValues(event.key, event.data)
    const versions = await this.store.activeVersions(event.tenantId)
    let executed = 0
    let failed = 0
    for (const version of versions) {
      const versionId = String(version.id)
      if (completed.has(versionId)) continue
      const dsl = version.dsl as RuleDsl | null
      if (!Array.isArray(dsl?.triggerModes) || !dsl.triggerModes.includes('EVENT')) continue
      // 只跑引用了该事件事实（事件本身或其载荷字段）的规则。
      const fields = referencedFields(dsl as RuleDsl)
      if (!Object.keys(facts).some((code) => fields.has(code))) continue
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
        executed += 1
        completed.add(versionId)
      } catch (error) {
        failed += 1
        onError?.(error, versionId)
      }
    }
    return {
      result: { scanned: versions.length, executed, failed },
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

/** 收集条件里实际引用的事实码，含条件组子级与 scope 过滤。 */
function referencedFields(dsl: RuleDsl): Set<string> {
  const fields = new Set<string>()
  collect(dsl.scope?.filter, fields)
  collect(dsl.scope?.filterExpression, fields)
  collect(dsl.when?.predicate, fields)
  return fields
}

interface ExpressionLike {
  readonly left?: string | null
  readonly children?: readonly ExpressionLike[] | null
}

function collect(expression: ExpressionLike | null | undefined, fields: Set<string>): void {
  if (expression === null || expression === undefined || typeof expression !== 'object') return
  if (typeof expression.left === 'string' && expression.left !== '') fields.add(expression.left)
  for (const child of expression.children ?? []) collect(child, fields)
}
