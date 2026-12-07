/**
 * 规则后台运行时的进程内装配：由独立采集进程这类「没有 Cordis 容器」的宿主调用。
 *
 * 事件总线是进程内回调。主进程内嵌采集时，`HostRuleEventCompiletimePlugin` 直接从
 * 容器里取 `RuleEventDispatcher` 接两条总线；独立采集进程没有容器，若只调
 * `startWorker()`，采集产生的事件只在本进程可见，HTTP 主进程的规则派发器永远收不到。
 *
 * 因此独立进程必须在本进程内自己装一套规则派发与告警通知，并订阅同一批总线。
 * 本文件把这套构造链收在 `iot-rule` 包内，宿主只传 `Db`、日志器与两条订阅函数，
 * 不进组合根手写服务依赖。告警链路沿用 `iot-alert` 的既有实现，不复制投递逻辑。
 *
 * 通知渠道的边界：独立进程没有告警 WebSocket Hub，也没有短信 / 邮件宿主实现。
 * 默认发送器对短信 / 邮件明确报「渠道未装配」、对渠道 4 会假报成功，因此这里
 * 换成独立进程专用发送器：站内信照常落库，短信 / 邮件 / WebSocket 一律如实
 * 标失败，避免产生一条「看起来送达」的假回执。
 */
import type { Db } from '@zjarlin/grm-db/backend'
import {
  AlarmEventOutbox,
  AlarmRepository,
  DefaultNotifyChannelSender,
  DeliveryRepository,
  NotificationDispatcher,
  NotifyRepository,
  NotifyResolveService,
  type DeliveryPlan,
  type NotifyChannelSender,
  type SendResult,
} from '@zjarlin/iot-alert-ui/backend'
import { RuleEngineService } from './rule-engine-service.ts'
import { RuleEventDispatcher, type RuleObservedEvent, type RuleTelemetryEvent } from './rule-event-dispatcher.ts'
import {
  attachRuleEventRuntime,
  type RuleEventRuntimeAttachment,
  type RuleEventRuntimeLogger,
} from './rule-event-runtime.ts'
import { RuleRepository } from './rule-repository.ts'
import { RuleStore } from './rule-store.ts'

/** 独立进程只用到 `Db` 的参数化查询、方言与事务面。 */
export type RuleRuntimeDb = Pick<
  Db,
  'connection' | 'dialect' | 'query' | 'transaction'
>

export interface CreateRuleRuntimeOptions {
  readonly db: RuleRuntimeDb
  /** 遥测批次总线的订阅函数；由宿主从设备功能包传入，规则包不依赖它。 */
  readonly subscribeTelemetry: (listener: (event: RuleTelemetryEvent) => void) => () => void
  /** 已提交原生事件总线的订阅函数；同样由宿主传入。 */
  readonly subscribeObserved: (listener: (event: RuleObservedEvent) => void) => () => void
  readonly logger?: RuleEventRuntimeLogger
}

/** 独立进程的规则运行时：已接好两条总线，`dispose()` 幂等。 */
export interface RuleRuntime {
  readonly dispatcher: RuleEventDispatcher
  readonly engine: RuleEngineService
  readonly notification: NotificationDispatcher
  /**
   * 释放运行时并等待已开始的派发落定，`dispose()` 幂等。
   *
   * 事件订阅先停，避免关闭过程中还有新的派发进入引擎；已经进入引擎的规则执行
   * 可能正在写告警与执行记录。调用方拿到 resolved Promise 之后才能关闭数据库
   * 连接，否则关库会与在途写入竞态，且没有补扫。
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
  const engine = new RuleEngineService(db, ruleRepository, ruleStore, outbox, notifications)
  const dispatcher = new RuleEventDispatcher(ruleStore, engine)
  const attachment: RuleEventRuntimeAttachment = attachRuleEventRuntime({
    dispatcher,
    subscribeTelemetry: options.subscribeTelemetry,
    subscribeObserved: options.subscribeObserved,
    ...(options.logger === undefined ? {} : { logger: options.logger }),
  })
  return {
    dispatcher,
    engine,
    notification: notifications,
    dispose(): Promise<void> {
      // 事件订阅先停，再等已经开始的规则执行写完告警与执行记录。只退订不够：
      // 调用方拿到 resolved Promise 之后会关闭数据库连接，在途派发仍在写库。
      return attachment.drain()
    },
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
