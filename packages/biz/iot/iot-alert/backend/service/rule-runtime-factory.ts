/**
 * 规则后台运行时的进程内装配：由独立采集进程这类「没有 Cordis 容器」的宿主调用。
 *
 * 事件总线是进程内回调。主进程内嵌采集时，`HostRuleEventCompiletimePlugin` 直接从
 * 容器里取 `RuleEventDispatcher` 接两条总线；独立采集进程没有容器，若只调
 * `startWorker()`，采集产生的事件只在本进程可见，HTTP 主进程的规则派发器永远收不到。
 *
 * 因此独立进程必须在本进程内自己装一套规则派发与告警通知，并订阅同一批总线。
 * 本文件把这套构造链收在本包（原 `iot-rule`，2026-12 并入）内，宿主只传 `Db`、日志器与两条订阅函数，
 * 不进组合根手写服务依赖。告警链路沿用 `iot-alert` 的既有实现，不复制投递逻辑。
 *
 * 周期规则同样只装在 HTTP 主进程时，独立采集进程当选后不会复判 `SCHEDULE` 规则。
 * 所以这里也启动 `RuleScheduler`；跨进程互斥仍由 `Db.tryLock` 保证，主进程与独立
 * 进程同时运行也只会有一个执行者。`dispose()` 先停事件订阅，再等调度器把在途一轮
 * 收尾，最后才允许调用方关闭数据库连接。
 *
 * 通知渠道的边界：独立进程没有告警 WebSocket Hub，也没有短信 / 邮件宿主实现。
 * 默认发送器对短信 / 邮件明确报「渠道未装配」、对渠道 4 会假报成功，因此这里
 * 换成独立进程专用发送器：站内信照常落库，短信 / 邮件 / WebSocket 一律如实
 * 标失败，避免产生一条「看起来送达」的假回执。
 */
import type { Db } from '@zjarlin/tgm-ext/backend'
import { AlarmEventOutbox } from './alarm-event-outbox.ts'
import { DefaultDeviceControlPort } from './device-control-port.ts'
import { AlarmRepository } from './alarm-repository.ts'
import { DefaultNotifyChannelSender, type NotifyChannelSender, type SendResult } from './notify-channel-sender.ts'
import { DeliveryRepository, type DeliveryPlan } from './delivery-repository.ts'
import { NotificationDispatcher } from './notification-dispatcher.ts'
import { NotifyRepository } from './notify-repository.ts'
import { NotifyResolveService } from './notify-resolve-service.ts'
import { RuleEngineService } from './rule-engine-service.ts'
import { RuleEventDispatcher, type RuleObservedEvent, type RuleStatusChangeEvent, type RuleTelemetryEvent } from './rule-event-dispatcher.ts'
import {
  RULE_EVENT_REPLAY_INTERVAL_MILLIS,
  RuleEventReplayScanner,
  type RuleEventReplayOptions,
} from './rule-event-replay.ts'
import {
  attachRuleEventRuntime,
  type RuleEventRuntimeAttachment,
  type RuleEventRuntimeLogger,
} from './rule-event-runtime.ts'
import { RuleRepository } from './rule-repository.ts'
import { RuleScheduler } from './rule-scheduler.ts'
import { RuleStore } from './rule-store.ts'
import { WorkOrderStore } from './work-order-store.ts'

/** 独立进程只用到 `Db` 的参数化查询、方言与事务面。 */
export type RuleRuntimeDb = Pick<
  Db,
  'connection' | 'client' | 'dialect' | 'query' | 'queries' | 'transaction'
>

export interface CreateRuleRuntimeOptions {
  readonly db: RuleRuntimeDb
  /** 遥测批次总线的订阅函数；由宿主从设备功能包传入，规则包不依赖它。 */
  readonly subscribeTelemetry: (listener: (event: RuleTelemetryEvent) => void) => () => void
  /** 已提交原生事件总线的订阅函数；同样由宿主传入。 */
  readonly subscribeObserved: (listener: (event: RuleObservedEvent) => void) => () => void
  /** 设备状态跃迁总线的订阅函数；同样由宿主传入。 */
  readonly subscribeStatus: (listener: (event: RuleStatusChangeEvent) => void) => () => void
  readonly logger?: RuleEventRuntimeLogger
  /**
   * 周期复判的扫描间隔；缺省 30 秒。
   *
   * 传 `null` 只关闭本进程的定时器，用于嵌入方已经把 `RuleScheduler` 装在
   * Cordis 生命周期里、避免同一进程起两份的场合。跨进程互斥仍会挡住重复执行，
   * 但两份定时器只会在本进程里互相跳过，没有必要。
   */
  readonly scheduleIntervalMillis?: number | null
  /**
   * 事件补扫策略；缺省为最近 10 分钟、每批 500 条、每 60 秒一轮。
   *
   * 缺省不启动，避免嵌入方已经由 Cordis 生命周期装了同一份补扫器时同进程起
   * 两份。独立 worker 与宿主都显式传值；传 `null` 表示明确关闭。跨进程互斥
   * 不在这一层：真正的去重仍是 `iot_rule_event_consume` 的版本级 claim。
   */
  readonly eventReplay?: RuleEventReplayOptions | null
}

/** 独立进程的规则运行时：事件订阅与周期复判都已启动，`dispose()` 幂等。 */
export interface RuleRuntime {
  readonly dispatcher: RuleEventDispatcher
  readonly engine: RuleEngineService
  readonly scheduler: RuleScheduler
  readonly notification: NotificationDispatcher
  /** 事件补扫器；`eventReplay: null` 时仍返回实例，但不会启动定时器。 */
  readonly replay: RuleEventReplayScanner
  /**
   * 释放运行时并等待在途一轮周期复判收尾。
   *
   * 事件订阅先停，避免关闭过程中还有新的派发；调度器随后停止并等待当前 tick
   * 完成，调用方拿到 resolved Promise 之后才能安全关闭数据库连接。
   */
  dispose(): Promise<void>
}

/**
 * 构造并订阅规则事件运行时。
 *
 * 订阅失败时同步抛出；已建立的订阅由 `attachRuleEventRuntime()` 自己回滚，调用方
 * 只需按启动失败处理。返回值持有全部服务引用，避免订阅闭包之外没人持有它们。
 */
export function createRuleRuntime(options: CreateRuleRuntimeOptions): RuleRuntime {
  const db = options.db
  const ruleRepository = new RuleRepository(db)
  const ruleStore = new RuleStore(db)
  const outbox = new AlarmEventOutbox(db)
  const notifications = createStandaloneNotificationDispatcher(db)
  const workOrderStore = new WorkOrderStore(db)
  const engine = new RuleEngineService(db, ruleRepository, ruleStore, outbox, notifications, new DefaultDeviceControlPort(), workOrderStore)
  const dispatcher = new RuleEventDispatcher(ruleStore, engine)
  const attachment: RuleEventRuntimeAttachment = attachRuleEventRuntime({
    dispatcher,
    subscribeTelemetry: options.subscribeTelemetry,
    subscribeObserved: options.subscribeObserved,
    subscribeStatus: options.subscribeStatus,
    ...(options.logger === undefined ? {} : { logger: options.logger }),
  })
  const scheduler = new RuleScheduler(
    db as unknown as ConstructorParameters<typeof RuleScheduler>[0],
    ruleStore,
    engine,
  )
  const replay = new RuleEventReplayScanner(
    db as unknown as ConstructorParameters<typeof RuleEventReplayScanner>[0],
    dispatcher,
  )
  const interval = options.scheduleIntervalMillis === undefined
    ? undefined
    : options.scheduleIntervalMillis
  if (interval !== null) {
    if (interval === undefined) scheduler.start(undefined, logSchedulerError(options.logger))
    else scheduler.start(interval, logSchedulerError(options.logger))
  }
  const eventReplay = options.eventReplay
  if (eventReplay !== undefined && eventReplay !== null) {
    replay.start(
      eventReplay,
      RULE_EVENT_REPLAY_INTERVAL_MILLIS,
      logReplayError(options.logger),
    )
  }

  let disposal: Promise<void> | undefined
  return {
    dispatcher,
    engine,
    scheduler,
    notification: notifications,
    replay,
    dispose(): Promise<void> {
      disposal ??= (async () => {
        // 先停事件订阅并等已经开始的派发落定：从这一刻起没有新的派发进入引擎，
        // 已进入引擎的规则执行也必须写完告警与执行记录，才能让调用方关库。
        await attachment.drain()
        // 再停补扫与周期复判；三条路径都可能写告警与执行记录，
        // 必须在调用方关闭数据库连接之前收尾。补扫先停，避免它继续读事件表。
        await replay.dispose()
        await scheduler.dispose()
      })()
      return disposal
    },
  }
}

/**
 * 周期复判的整轮错误进日志，不进 `setInterval` 的未处理 rejection。
 *
 * 单条规则的失败由 `RuleScheduler` 自己按 versionId 记录；这里收到的是租户枚举、
 * 跨进程锁驱动缺失这类整轮失败，版本号为空。
 */
function logSchedulerError(
  logger: RuleEventRuntimeLogger | undefined,
): ((error: unknown, versionId: string) => void) | undefined {
  if (logger === undefined) return undefined
  return (error, versionId) => {
    logger.warn('周期规则复判失败', {
      ...(versionId === '' ? {} : { versionId }),
      error: error instanceof Error ? error.message : String(error),
    })
  }
}


/** 补扫整轮失败进日志；单条事件与版本失败由派发器自己的错误口记录。 */
function logReplayError(
  logger: RuleEventRuntimeLogger | undefined,
): ((error: unknown) => void) | undefined {
  if (logger === undefined) return undefined
  return (error) => {
    logger.warn('已提交事件补扫失败', {
      error: error instanceof Error ? error.message : String(error),
    })
  }
}

/** 独立进程的通知派发链：站内信真落库，其余渠道明确失败。 */
function createStandaloneNotificationDispatcher(db: RuleRuntimeDb): NotificationDispatcher {
  const notifyRepository = new NotifyRepository(db)
  const resolveService = new NotifyResolveService(notifyRepository, db)
  const deliveryRepository = new DeliveryRepository(db)
  const alarmRepository = new AlarmRepository(db)
  const sender = new StandaloneNotifyChannelSender(new DefaultNotifyChannelSender(db))
  return new NotificationDispatcher(resolveService, deliveryRepository, sender, alarmRepository)
}

/**
 * 独立进程的通知发送器。
 *
 * 渠道 3 复用默认实现写 `system_user_message`；其余渠道在独立进程里没有可用落点，
 * 直接返回失败原因。尤其渠道 4：默认实现会返回 `ok: true` 的占位回执，独立进程
 * 没有 Hub，假 SENT 会让用户以为已经收到弹窗。
 */
class StandaloneNotifyChannelSender implements NotifyChannelSender {
  constructor(private readonly inApp: NotifyChannelSender) {}

  async send(plan: DeliveryPlan, tenantId: string | null): Promise<SendResult> {
    if (plan.channel === 3) return await this.inApp.send(plan, tenantId)
    if (plan.channel === 4) {
      return {
        ok: false,
        externalId: null,
        error: '独立采集进程没有告警 WebSocket Hub，WebSocket 渠道未投递',
      }
    }
    return {
      ok: false,
      externalId: null,
      error: `独立采集进程未装配渠道 ${plan.channel} 的发送器`,
    }
  }
}
