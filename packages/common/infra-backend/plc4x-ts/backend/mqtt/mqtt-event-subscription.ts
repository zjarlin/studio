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
} from '../../shared/device/index.ts'
import {
  DeviceEventConfigurationError,
  type DeviceEventSubscriptionHandle,
} from '../../shared/device/contract.ts'
import { mqttEventDataOf, mqttEventSelectionOf, retainedFrameOf } from '../../shared/mqtt/event-data.ts'
import type { DeviceFrameStream } from '../../shared/mqtt/message-inbox.ts'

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
   * 报告；默认丢弃诊断，不向控制台刷屏。它优先于订阅对象上的同名回调，供低层
   * 调用方按需覆盖。
   */
  readonly onDiscard?: ((reason: string) => void) | undefined
  /**
   * 调用方的生命周期信号。建订阶段就取消时，本函数必须立刻结束；只靠返回的
   * 取消函数不行，那时订阅还没有返回，调用方拿不到句柄。
   */
  readonly signal?: AbortSignal | undefined
}

export async function subscribeMqttEvents(
  source: DeviceFrameSource,
  subscription: DeviceEventSubscription,
  onEvent: (event: DeviceEvent) => void | Promise<void>,
  options: MqttEventSubscriptionOptions = {},
): Promise<DeviceEventSubscriptionHandle> {
  if ((subscription.eventTypes?.length ?? 0) > 0) {
    throw new DeviceEventConfigurationError('MQTT 事件订阅不支持事件类型筛选')
  }
  let selection: ReturnType<typeof mqttEventSelectionOf>
  try {
    selection = mqttEventSelectionOf(subscription.address, subscription.fields)
  } catch (error) {
    throw new DeviceEventConfigurationError(`MQTT 事件订阅配置无效：${errorMessage(error)}`, { cause: error })
  }
  const onDiscard = options.onDiscard ?? subscription.onDiscard
  const controller = new AbortController()
  const external = options.signal
  const stop = (): void => {
    if (!controller.signal.aborted) controller.abort()
  }
  if (external?.aborted === true) stop()
  const onExternalAbort = (): void => stop()
  external?.addEventListener('abort', onExternalAbort, { once: true })
  const frames = source.frames([selection.topic], controller.signal)
  const iterator = frames[Symbol.asyncIterator]() as FrameIterator
  const ready = (frames as Partial<DeviceFrameStream>).ready ?? Promise.resolve()
  let stopping = false
  let cancelled = false
  const discard = (reason: string): void => {
    // 诊断回调属于旁路：它抛错不能让整条事件订阅停掉。调用方已经用 `onDiscard`
    // 记录现场问题，协议层再因为日志失败而丢事件是本末倒置。
    try {
      onDiscard?.(reason)
    } catch {
      // 旁路诊断失败不再升级成第二次诊断，避免递归。
    }
  }

  // 取消闸门：帧源不响应 abort、或 `ready` 永不落定时，pump 仍要能退出。
  let openGate!: () => void
  const cancelledGate = new Promise<'cancelled'>((resolve) => {
    openGate = () => resolve('cancelled')
  })
  if (controller.signal.aborted) openGate()
  else controller.signal.addEventListener('abort', openGate, { once: true })

  // 消费循环必须先拉第一轮 `next()`，再等 `ready`。真实 `MqttSession.frames()`
  // 把「建订 → 开闸 → resolve ready」放在生成器体内，生成器只有被第一次 `next()`
  // 驱动才执行；若这里先 `await ready`，就会与生成器互相等待。首帧仍缓存在
  // `first` 里，等 `ready` 成功后才回调，所以握手期报文不会提前写库。
  //
  // 建订与消费是两个独立的落定点：
  // - `ready` 落定后立即把取消句柄交回调用方，空闲主题不必等首帧；
  // - pump 在 `ready` 之后继续等首帧并逐条回调；
  // - 外部取消与握手竞速，不依赖帧源是否响应 abort。
  const pump = (async () => {
    const first = iterator.next()
    const handshake = Promise.all([first, ready])
    // 握手失败时由 `closed` 统一消费；这里先挂一个处理器，避免竞速先返回后
    // 留下未处理的 rejection。
    handshake.catch(() => undefined)
    const outcome = await Promise.race([
      handshake.then(([next]) => ({ kind: 'ready' as const, next })),
      cancelledGate.then(() => ({ kind: 'cancelled' as const })),
    ])
    if (outcome.kind === 'cancelled') return
    let next = outcome.next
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
            await onEvent({ data, channel: frame.channel })
          } catch (error) {
            discard(`事件回调失败：${errorMessage(error)}`)
          }
        }
      }
      if (stopping) return
      next = await iterator.next()
    }
  })()
  // 未处理的 rejection 会变成进程级事件；消费循环的终局只在取消时被等待，
  // 自然结束时没有人 await，必须在这里消费掉。取消之后再 await `closed` 也不会
  // 因原始 rejection 重复抛出。
  const closed = pump.catch(() => undefined)

  /**
   * 主动关闭帧迭代器。
   *
   * `DeviceFrameSource` 契约把「被 `return()` 时释放队列」写成实现方义务，但取消
   * 路径不能假设每个实现都监听 `abort`：真实 `MqttSession.frames()` 会，别的
   * 实现可能只靠 `return()`。这里显式调用一次，并吞掉关闭异常 —— 迭代器已经
   * 失效时关闭失败不该把调用方的取消变成错误。
   */
  const closeIterator = async (): Promise<void> => {
    if (iterator.return === undefined) return
    try {
      await iterator.return()
    } catch {
      // 关闭失败的队列已不可挽回；取消仍应正常返回。
    }
  }

  try {
    await untilAborted(ready, controller.signal)
  } catch (error) {
    stopping = true
    stop()
    external?.removeEventListener('abort', onExternalAbort)
    await closed
    // 外部取消不是建订失败：调用方本来就要停，不能让它变成一个未捕获异常。
    if (external?.aborted === true) {
      return {
        cancel: async () => {
          await closeIterator()
          await closed
        },
        closed,
      }
    }
    throw error
  }

  return {
    cancel: async () => {
      if (cancelled) return
      cancelled = true
      stopping = true
      stop()
      external?.removeEventListener('abort', onExternalAbort)
      // 先关迭代器再等消费循环：只依赖 `return()` 的帧源靠这一步才会放行挂起的
      // `next()`，否则 `await closed` 会一直等到调用方的下一条报文或断线。
      await closeIterator()
      await closed
    },
    closed,
  }
}

/** 与 `promise` 竞速，外部信号 abort 时立刻 reject，不依赖帧源是否响应取消。 */
function untilAborted<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(abortError())
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => {
      reject(abortError())
    }
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort)
        resolve(value)
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort)
        reject(error)
      },
    )
  })
}

function abortError(): Error {
  const error = new Error('MQTT 事件订阅已取消')
  error.name = 'AbortError'
  return error
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
