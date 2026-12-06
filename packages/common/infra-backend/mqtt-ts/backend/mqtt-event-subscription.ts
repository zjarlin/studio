/**
 * MQTT 结构化事件订阅：把通用 `DeviceEventSource` 建在已有原始帧流之上。
 *
 * 与 OPC UA 的差别只在「事件在哪」：OPC UA 是 EventNotifier 的字段过滤，MQTT 是
 * 主题上的 JSON 报文。公共部分（取消语义、坏帧不终止订阅、同一会话多消费者互不影响）
 * 直接复用 `frames()` / `MessageInbox`，不重写队列。
 *
 * 本模块不依赖 `mqtt`：它只消费 `DeviceFrameSource`，因此可在纯函数测试里用假帧源
 * 覆盖全部取消与坏帧路径；真正的 broker 建链仍在 `MqttSession`。
 */
import type {
  DeviceEvent,
  DeviceEventSubscription,
  DeviceFrame,
  DeviceFrameSource,
} from '@zjarlin/device-client-ts/shared'
import { mqttEventDataOf, mqttEventSelectionOf, retainedFrameOf } from '../shared/event-data.ts'
import type { DeviceFrameStream } from '../shared/message-inbox.ts'

interface FrameIterator {
  next(): Promise<IteratorResult<DeviceFrame, void>>
  return?(value?: unknown): Promise<IteratorResult<DeviceFrame, void>>
}

/**
 * 在帧源上建立一条事件订阅，返回幂等取消函数。
 *
 * 消费循环独立于订阅调用：`subscribeEvents()` 在帧源完成订阅后立即返回，后续帧在
 * 后台逐条解码。取消时 abort 消费循环并等待它退出，确保取消返回后不会再有回调。
 *
 * 单条坏帧只被跳过，不抛到循环外；`onEvent` 抛错同样被吞掉并继续下一条 ——
 * 调用方（采集 worker）已经在事件落库层做重试与告警，协议层再中断订阅只会让
 * 一次写库失败升级成整条事件流重建。这与 OPC UA 订阅管理器的回调口径一致。
 */
export interface MqttEventSubscriptionOptions {
  /**
   * 单条报文为什么没有变成事件。保留消息、坏 JSON、非对象、空字段投影都在这里
   * 报告；默认丢弃诊断，不向控制台刷屏。
   */
  readonly onDiscard?: ((reason: string) => void) | undefined
}

export async function subscribeMqttEvents(
  source: DeviceFrameSource,
  subscription: DeviceEventSubscription,
  onEvent: (event: DeviceEvent) => void | Promise<void>,
  options: MqttEventSubscriptionOptions = {},
): Promise<() => Promise<void>> {
  const selection = mqttEventSelectionOf(subscription.address, subscription.fields)
  const controller = new AbortController()
  const frames = source.frames([selection.topic], controller.signal)
  const iterator = frames[Symbol.asyncIterator]() as FrameIterator
  let stopping = false
  let cancelled = false
  const discard = (reason: string): void => {
    // 诊断回调属于旁路：它抛错不能让整条事件订阅停掉。调用方已经用 `onDiscard`
    // 记录现场问题，协议层再因为日志失败而丢事件是本末倒置。
    try {
      options.onDiscard?.(reason)
    } catch {
      // 旁路诊断失败不再升级成第二次诊断，避免递归。
    }
  }
  // 消费循环必须先拉第一轮 `next()`，再等 `ready`。真实 `MqttSession.frames()`
  // 把「建订 → 开闸 → resolve ready」放在生成器体内，生成器只有被第一次 `next()`
  // 驱动才执行；若这里先 `await ready`，就会与生成器互相等待。首帧仍缓存在
  // `first` 里，等 `ready` 成功后才回调，所以握手期报文不会提前写库。
  const pump = (async () => {
    const ready = (frames as Partial<DeviceFrameStream>).ready
    const first = iterator.next()
    // `Promise.all` 同时挂上两个拒绝处理器，建订失败时 `ready` 与 `next()` 一起
    // 失败也不会留下未处理的 rejection。代价是建订成功后仍要等首帧到达才进入循环；
    // 空闲主题的订阅会一直停在第一个 await，取消时由 abort 打断 `next()`。
    let next = (await Promise.all([first, ready ?? Promise.resolve()]))[0]
    while (!stopping) {
      if (next.done === true) return
      const frame = next.value
      if (retainedFrameOf(frame.attributes)) {
        discard('retained 报文不能作为新事件')
      } else {
        const data = mqttEventDataOf(frame.payload, selection)
        if (data === undefined) {
          discard(`事件报文不是 JSON 对象（主题 ${frame.channel}）`)
        } else {
          try {
            await onEvent({ data })
          } catch (error) {
            discard(`事件回调失败：${errorMessage(error)}`)
          }
        }
      }
      next = await iterator.next()
    }
  })()
  // 未处理的 rejection 会变成进程级事件；消费循环的终局只在取消时被等待，
  // 自然结束时没有人 await，必须在这里消费掉。取消之后再 await `closed` 也不会
  // 因原始 rejection 重复抛出。
  const closed = pump.catch(() => undefined)

  const readyPromise = (frames as Partial<DeviceFrameStream>).ready
  if (readyPromise !== undefined) {
    try {
      await readyPromise
    } catch (error) {
      stopping = true
      controller.abort()
      await closed
      throw error
    }
  }

  return async () => {
    if (cancelled) return
    cancelled = true
    stopping = true
    controller.abort()
    await closed
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
