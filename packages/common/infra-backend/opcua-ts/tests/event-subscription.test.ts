import { describe, expect, test } from 'bun:test'
import { FilterOperator, StatusCodes, type ClientSession } from 'node-opcua-client'
import { NodeId, NodeIdType } from 'node-opcua-nodeid'
import type { Variant } from 'node-opcua-variant'
import {
  DeviceEventConfigurationError,
  isDeviceEventConfigurationError,
} from '@zjarlin/device-client-ts/shared/contract'
import { OpcUaSubscriptionManager } from '../backend/opcua-subscription.ts'

/**
 * 订阅管理器的纯单元测试。
 *
 * OPC UA 的真实 EventNotifier 验收需要服务器与证书；这里只锁住两件不依赖网络、
 * 却最容易静默出错的事：标准 `Time` 字段是否归一到 `sourceTimeMillis`，以及
 * EventEmitter 不等待 Promise 时，事件回调的同步抛错 / 异步 rejection 是否被消费。
 * 另外验证取消句柄幂等、`dispose()` 只终止一次整个 subscription。
 */

class FakeMonitoredItem {
  private changed: ((values: readonly Variant[]) => void) | undefined
  private terminated: (() => void) | undefined
  terminateCalls = 0
  /** 建项结果；Bad 时 node-opcua 不会再用它推送值或事件。 */
  statusCode = StatusCodes.Good
  /** 服务端逐子句的过滤结果，整体 statusCode 为 Good 时也可能有 Bad 子句。 */
  filterResult: unknown = undefined

  on(event: 'changed', handler: (values: readonly Variant[]) => void): this
  on(event: 'err', handler: (message: string) => void): this
  on(event: 'terminated', handler: () => void): this
  on(event: string, handler: ((values: readonly Variant[]) => void) | ((message: string) => void) | (() => void)): this {
    if (event === 'changed') this.changed = handler as (values: readonly Variant[]) => void
    if (event === 'terminated') this.terminated = handler as () => void
    return this
  }

  emit(values: readonly Variant[]): void {
    this.changed?.(values)
  }

  /** 模拟 node-opcua 的 `_terminate_and_emit()`：终止时总会发出 `terminated`。 */
  emitTerminated(): void {
    this.terminated?.()
  }

  async terminate(): Promise<void> {
    this.terminateCalls += 1
    this.emitTerminated()
  }
}

class FakeSubscription {
  readonly items: FakeMonitoredItem[] = []
  readonly filters: unknown[] = []
  readonly monitoredNodes: unknown[] = []
  private enterMonitor: (() => void) | undefined
  private continueMonitor: (() => void) | undefined
  private holdIsActive = false
  private readonly listeners = new Map<string, (...args: unknown[]) => void>()
  terminateCalls = 0
  /** 下一次 monitor() 返回的建项状态，用来模拟服务端拒绝建项。 */
  nextStatusCode = StatusCodes.Good
  /** 下一次 monitor() 返回的过滤结果，用来模拟个别选择子句解析失败。 */
  nextFilterResult: unknown = undefined

  on(event: string, handler: (...args: unknown[]) => void): this {
    this.listeners.set(event, handler)
    return this
  }

  emitStatus(status: typeof StatusCodes.BadTimeout): void {
    this.listeners.get('status_changed')?.(status, undefined)
  }

  emitTerminated(): void {
    this.listeners.get('terminated')?.()
  }

  /** 让下一次 monitor() 停在建项途中，便于并发用例同时进入去重窗口。 */
  holdNextMonitor(): { entered: Promise<void>; release: () => void } {
    this.holdIsActive = true
    const entered = new Promise<void>((resolve) => {
      this.enterMonitor = resolve
    })
    return {
      entered,
      release: () => {
        this.continueMonitor?.()
        this.continueMonitor = undefined
      },
    }
  }

  async monitor(
    itemToMonitor: { nodeId?: unknown },
    parameters: { filter?: unknown },
  ): Promise<FakeMonitoredItem> {
    this.monitoredNodes.push(itemToMonitor.nodeId)
    if (this.holdIsActive && this.enterMonitor !== undefined) {
      const hold = this.enterMonitor
      this.enterMonitor = undefined
      hold()
      await new Promise<void>((resolve) => {
        this.continueMonitor = resolve
      })
      this.holdIsActive = false
    }
    this.filters.push(parameters.filter)
    const item = new FakeMonitoredItem()
    item.statusCode = this.nextStatusCode
    item.filterResult = this.nextFilterResult
    this.items.push(item)
    return item
  }

  async terminate(): Promise<void> {
    this.terminateCalls += 1
  }
}

function manager(): {
  manager: OpcUaSubscriptionManager
  subscription: FakeSubscription
  created: () => number
} {
  const subscription = new FakeSubscription()
  let created = 0
  const session = {
    createSubscription2: async () => {
      created += 1
      return subscription
    },
  } as unknown as ClientSession
  return {
    manager: new OpcUaSubscriptionManager(session),
    subscription,
    created: () => created,
  }
}

function variant(value: unknown): Variant {
  return { value } as Variant
}

function typedVariant(value: unknown, dataType: number, arrayType = 0): Variant {
  return { value, dataType, arrayType } as Variant
}

function deferred(): { readonly promise: Promise<void>; resolve(): void } {
  let resolve!: () => void
  const promise = new Promise<void>((done) => { resolve = done })
  return { promise, resolve }
}

describe('OpcUaSubscriptionManager 事件订阅', () => {
  test('字段按 / 拆成浏览路径，ConditionId 取条件实例编号', async () => {
    const { manager: subscriptionManager, subscription } = manager()
    await subscriptionManager.subscribeEvents(
      { address: 'ns=2;s=Events', fields: ['Message/Text', 'ConditionId', 'Severity'] },
      () => undefined,
    )

    // 冻结 Kotlin `NodeSubscriptions.observeEvents()` 用 `field.split('/')` 构造浏览路径；
    // node-opcua 的 `constructEventFilter()` 只按 `.` 拆分，斜杠字段会变成单个节点名。
    const filter = subscription.filters[0] as {
      readonly selectClauses: ReadonlyArray<{
        readonly attributeId: unknown
        readonly browsePath: ReadonlyArray<{ readonly name: string }>
        readonly typeDefinitionId: { toString(): string }
      }>
    }
    expect(filter.selectClauses.map((clause) => clause.browsePath.map((part) => part.name)))
      .toEqual([['Message', 'Text'], [], ['Severity']])
    // `ConditionId` 必须保留条件实例的 NodeId 语义，否则条件事件字段恒为 null。
    expect(filter.selectClauses[1]?.typeDefinitionId.toString()).toBe('ns=0;i=2782')
    expect(String(filter.selectClauses[0]?.typeDefinitionId)).toBe('ns=0;i=2041')
  })

  test('字段含空浏览路径段时在建项前明确拒绝', async () => {
    const { manager: subscriptionManager, subscription } = manager()
    await expect(
      subscriptionManager.subscribeEvents(
        { address: 'ns=2;s=Events', fields: ['Message/'] },
        () => undefined,
      ),
    ).rejects.toThrow('事件字段不能包含空浏览路径段：Message/')
    // 过滤器的错误必须在建 subscription / 建监控项之前抛出，不能留下一条空订阅。
    expect(subscription.items).toHaveLength(0)
  })

  test('多个事件类型生成 OfType OR 过滤子句，单个类型只生成一个 OfType', async () => {
    const { manager: subscriptionManager, subscription } = manager()
    const first = await subscriptionManager.subscribeEvents(
      { address: 'ns=2;s=Events', fields: [], eventTypes: ['ns=0;i=2041', 'ns=2;s=Alarm'] },
      () => undefined,
    )
    const filter = subscription.filters[0] as {
      readonly whereClause: {
        readonly elements: ReadonlyArray<{
          readonly filterOperator: number
          readonly filterOperands: ReadonlyArray<{
            readonly value?: { readonly value?: { toString(): string } }
            readonly index?: number
          }>
        }>
      }
    }
    expect(filter.whereClause.elements.map((element) => element.filterOperator)).toEqual([
      FilterOperator.Or,
      FilterOperator.OfType,
      FilterOperator.OfType,
    ])
    expect(filter.whereClause.elements.slice(1).map(
      (element) => element.filterOperands[0]?.value?.value?.toString(),
    )).toEqual(['ns=0;i=2041', 'ns=2;s=Alarm'])
    expect(filter.whereClause.elements[0]?.filterOperands.map((operand) => operand.index)).toEqual([1, 2])
    await first.cancel()

    const one = await subscriptionManager.subscribeEvents(
      { address: 'ns=2;s=OtherEvents', fields: [], eventTypes: ['ns=0;i=2041'] },
      () => undefined,
    )
    const single = subscription.filters[1] as {
      readonly whereClause: { readonly elements: ReadonlyArray<{ readonly filterOperator: number }> }
    }
    expect(single.whereClause.elements.map((element) => element.filterOperator))
      .toEqual([FilterOperator.OfType])
    await one.cancel()
  })

  test('事件类型不是字符串数组或含空值时在建 subscription 前拒绝', async () => {
    for (const eventTypes of ['ns=0;i=2041', [1], ['']]) {
      const { manager: subscriptionManager, subscription, created } = manager()
      await expect(subscriptionManager.subscribeEvents(
        { address: 'ns=2;s=Events', fields: [], eventTypes } as never,
        () => undefined,
      )).rejects.toThrow(/事件类型/)
      expect(created()).toBe(0)
      expect(subscription.items).toHaveLength(0)
    }
  })

  test('字段缺省或 null 时使用默认事件字段集', async () => {
    for (const fields of [undefined, null]) {
      const { manager: subscriptionManager, subscription, created } = manager()
      const handle = await subscriptionManager.subscribeEvents(
        { address: 'ns=2;s=Events', fields } as never,
        () => undefined,
      )
      const filter = subscription.filters[0] as { readonly selectClauses: readonly unknown[] }
      expect(created()).toBe(1)
      expect(filter.selectClauses).toHaveLength(6)
      await handle.cancel()
    }
  })

  test('字段不是字符串数组时在建 subscription 前明确拒绝', async () => {
    for (const fields of ['Message', [1], [null], {}]) {
      const { manager: subscriptionManager, subscription, created } = manager()
      await expect(subscriptionManager.subscribeEvents(
        { address: 'ns=2;s=Events', fields } as never,
        () => undefined,
      )).rejects.toThrow('OPC UA 事件字段必须是字符串数组')
      expect(created()).toBe(0)
      expect(subscription.items).toHaveLength(0)
    }
  })

  test('按声明顺序映射字段，并把 Time=Date 归一为 sourceTimeMillis', async () => {
    const { manager: subscriptionManager, subscription } = manager()
    const sourceTime = new Date('2026-12-05T08:30:00.123Z')
    const seen: unknown[] = []
    const handle = await subscriptionManager.subscribeEvents(
      { address: 'ns=2;s=Events', fields: ['Message', 'Severity', 'Time'] },
      (event) => {
        seen.push(event)
      },
    )

    subscription.items[0]!.emit([variant('泵过载'), variant(500), variant(sourceTime)])
    await Bun.sleep(0)

    expect(seen).toEqual([{
      data: { Message: '泵过载', Severity: 500, Time: sourceTime.getTime() },
      sourceTimeMillis: sourceTime.getTime(),
    }])
    await handle.cancel()
  })

  test('事件字段中的 NodeId 保留命名空间与标识类型，不被截成裸值', async () => {
    const { manager: subscriptionManager, subscription } = manager()
    const seen: unknown[] = []
    const handle = await subscriptionManager.subscribeEvents(
      { address: 'ns=2;s=Events', fields: ['ConditionId', 'EventType', 'SourceNode', 'BranchId'] },
      (event) => {
        seen.push(event)
      },
    )

    subscription.items[0]!.emit([
      variant(new NodeId(NodeIdType.NUMERIC, 1234, 2)),
      variant(new NodeId(NodeIdType.NUMERIC, 9341, 0)),
      variant(new NodeId(NodeIdType.STRING, 'PumpDevice', 3)),
      variant(new NodeId(NodeIdType.NUMERIC, 1234, 3)),
    ])
    await Bun.sleep(0)

    expect(seen).toEqual([{
      data: {
        ConditionId: 'ns=2;i=1234',
        EventType: 'ns=0;i=9341',
        SourceNode: 'ns=3;s=PumpDevice',
        BranchId: 'ns=3;i=1234',
      },
    }])
    await handle.cancel()
  })

  test('事件字段的标量 Int64 / UInt64 输出十进制文本，真实 64 位数组保持数组', async () => {
    const { manager: subscriptionManager, subscription } = manager()
    const seen: unknown[] = []
    const handle = await subscriptionManager.subscribeEvents(
      { address: 'ns=2;s=Events', fields: ['SignedMin', 'UnsignedMax', 'SignedArray'] },
      (event) => {
        seen.push(event)
      },
    )

    subscription.items[0]!.emit([
      typedVariant([0x80000000, 0], 8),
      typedVariant([0xffffffff, 0xffffffff], 9),
      typedVariant([[0xffffffff, 0xffffffff], [0, 1]], 8, 1),
    ])
    await Bun.sleep(0)

    expect(seen).toEqual([{
      data: {
        SignedMin: '-9223372036854775808',
        UnsignedMax: '18446744073709551615',
        SignedArray: ['-1', '1'],
      },
    }])
    await handle.cancel()
  })

  test('事件回调同步抛错或异步拒绝都被消费，不升级为未处理异常', async () => {
    const { manager: subscriptionManager, subscription } = manager()
    const unhandled: unknown[] = []
    const handler = (reason: unknown): void => {
      unhandled.push(reason)
    }
    process.on('unhandledRejection', handler)
    try {
      let calls = 0
      const handle = await subscriptionManager.subscribeEvents(
        { address: 'ns=2;s=Events', fields: ['Message'] },
        () => {
          calls += 1
          if (calls === 1) throw new Error('同步失败')
          return Promise.reject(new Error('异步失败'))
        },
      )

      subscription.items[0]!.emit([variant('第一条')])
      subscription.items[0]!.emit([variant('第二条')])
      await Bun.sleep(20)

      expect(calls).toBe(2)
      expect(unhandled).toEqual([])
      await handle.cancel()
    } finally {
      process.off('unhandledRejection', handler)
    }
  })

  test('事件回调失败按帧报告 onDiscard，诊断回调自身抛错也不中断后续事件', async () => {
    const { manager: subscriptionManager, subscription } = manager()
    const unhandled: unknown[] = []
    const handler = (reason: unknown): void => { unhandled.push(reason) }
    process.on('unhandledRejection', handler)
    try {
      const discarded: string[] = []
      let calls = 0
      const handle = await subscriptionManager.subscribeEvents(
        {
          address: 'ns=2;s=Events',
          fields: ['Message'],
          onDiscard: (reason) => {
            discarded.push(reason)
            // 诊断旁路自己抛错时，契约要求协议实现吞掉它；否则一条诊断失败会
            // 让后续事件再也收不到。
            if (discarded.length === 1) throw new Error('诊断写入失败')
          },
        },
        () => {
          calls += 1
          if (calls === 1) throw new Error('落库失败')
          if (calls === 2) return Promise.reject(new Error('异步落库失败'))
        },
      )

      subscription.items[0]!.emit([variant('第一条')])
      subscription.items[0]!.emit([variant('第二条')])
      subscription.items[0]!.emit([variant('第三条')])
      await Bun.sleep(20)

      // 两次失败各报告一次；第三次成功不产生诊断。
      expect(calls).toBe(3)
      expect(discarded).toEqual(['事件回调失败：落库失败', '事件回调失败：异步落库失败'])
      expect(unhandled).toEqual([])
      await handle.cancel()
    } finally {
      process.off('unhandledRejection', handler)
    }
  })

  test('取消之后到达的事件帧不再交付，closed 在协议清理落定后才完成', async () => {
    const { manager: subscriptionManager, subscription } = manager()
    const seen: unknown[] = []
    const handle = await subscriptionManager.subscribeEvents(
      { address: 'ns=2;s=Events', fields: ['Message'] },
      (event) => { seen.push(event) },
    )
    let closed = false
    void handle.closed.then(() => { closed = true })

    await handle.cancel()
    await Bun.sleep(0)
    expect(closed).toBe(true)

    // terminate() 落定前服务端/发布引擎仍可能推来一帧：取消后必须丢弃。
    subscription.items[0]!.emit([variant('取消之后的事件')])
    await Bun.sleep(0)
    expect(seen).toEqual([])
  })

  test('帧已映射但回调尚未执行时取消：微任务窗口内也不再交付', async () => {
    const { manager: subscriptionManager, subscription } = manager()
    const seen: unknown[] = []
    const handle = await subscriptionManager.subscribeEvents(
      { address: 'ns=2;s=Events', fields: ['Message'] },
      (event) => { seen.push(event) },
    )

    // 同步派发一帧，回调被排进微任务队列；在这之前取消，仍不得交付。
    subscription.items[0]!.emit([variant('竞态窗口内的事件')])
    await handle.cancel()
    await Bun.sleep(0)
    expect(seen).toEqual([])
  })

  test('取消等待 terminate()，并发与重复取消都不能提前报告 closed', async () => {
    const { manager: subscriptionManager, subscription } = manager()
    const handle = await subscriptionManager.subscribeEvents(
      { address: 'ns=2;s=Events', fields: [] },
      () => undefined,
    )
    const item = subscription.items[0]!
    const gate = deferred()
    item.terminate = async () => {
      item.terminateCalls += 1
      await gate.promise
      item.emitTerminated()
    }
    let closed = false
    void handle.closed.then(() => { closed = true })

    const first = handle.cancel()
    const second = handle.cancel()
    await Bun.sleep(0)
    expect(item.terminateCalls).toBe(1)
    expect(closed).toBe(false)

    gate.resolve()
    await Promise.all([first, second])
    await handle.closed
    expect(closed).toBe(true)
    expect(item.terminateCalls).toBe(1)
    await subscriptionManager.dispose()
  })

  test('取消句柄重复调用只终止一次，且不影响整个 subscription', async () => {
    const { manager: subscriptionManager, subscription } = manager()
    const handle = await subscriptionManager.subscribeEvents(
      { address: 'ns=2;s=Events', fields: [] },
      () => undefined,
    )

    await handle.cancel()
    await handle.cancel()

    expect(subscription.items[0]?.terminateCalls).toBe(1)
    expect(subscription.terminateCalls).toBe(0)
    await subscriptionManager.dispose()
  })

  test('并发事件订阅只创建一条 subscription，避免监控项失去本地终止入口', async () => {
    const { manager: subscriptionManager, subscription, created } = manager()
    const handles = await Promise.all([
      subscriptionManager.subscribeEvents({ address: 'ns=2;s=EventsA', fields: [] }, () => undefined),
      subscriptionManager.subscribeEvents({ address: 'ns=2;s=EventsB', fields: [] }, () => undefined),
      subscriptionManager.subscribeEvents({ address: 'ns=2;s=EventsC', fields: [] }, () => undefined),
    ])

    expect(created()).toBe(1)
    expect(subscription.items).toHaveLength(3)
    await Promise.all(handles.map(async (handle) => await handle.cancel()))
    expect(subscription.items.map((item) => item.terminateCalls)).toEqual([1, 1, 1])
  })

  test('单个事件监控项被远端终止后，管理器不再报告健康且句柄 closed 落定', async () => {
    const { manager: subscriptionManager, subscription, created } = manager()
    const handle = await subscriptionManager.subscribeEvents(
      { address: 'ns=2;s=Events', fields: ['Message'] },
      () => undefined,
    )
    let closed = false
    void handle.closed.then(() => {
      closed = true
    })

    // 服务端删除监控项时 node-opcua 只对这一个 item 发 terminated，subscription
    // 本身仍可能是 Good。若这里继续报告健康，worker 会永远等一条不会再来事件的订阅。
    subscription.items[0]!.emitTerminated()
    await Bun.sleep(0)

    expect(closed).toBe(true)
    expect(subscriptionManager.isOperational()).toBe(false)
    await expect(
      subscriptionManager.subscribeEvents({ address: 'ns=2;s=Events2', fields: [] }, () => undefined),
    ).rejects.toThrow(/已关闭/)
    expect(created()).toBe(1)
  })

  test('subscription 级远端失效会同时结束所有事件订阅句柄', async () => {
    const { manager: subscriptionManager, subscription } = manager()
    const first = await subscriptionManager.subscribeEvents(
      { address: 'ns=2;s=EventsA', fields: ['Message'] },
      () => undefined,
    )
    const second = await subscriptionManager.subscribeEvents(
      { address: 'ns=2;s=EventsB', fields: ['Message'] },
      () => undefined,
    )
    let closed = 0
    void first.closed.then(() => { closed += 1 })
    void second.closed.then(() => { closed += 1 })

    // subscription 被服务端终止时，所有监控项一起失去投递。每条事件绑定都要
    // 立刻看到自己的句柄终止，才能各自退避重建，而不是等连接级健康检查。
    subscription.emitTerminated()
    await Bun.sleep(0)

    expect(closed).toBe(2)
    expect(subscriptionManager.isOperational()).toBe(false)
  })

  test('数据变化监控项被远端终止后，缓存清空且会话不再健康', async () => {
    const { manager: subscriptionManager, subscription, created } = manager()
    await subscriptionManager.observe(['ns=2;s=Temperature'])
    subscriptionManager.put('ns=2;s=Temperature', { value: 21, rawValue: 21, quality: 'OK' })

    // 数据监控项被服务端删除时同样只有 item 级 terminated；若管理器继续健康，
    // 点位会一直返回最后一次缓存值，现场表现为「数值冻结但连接看着正常」。
    subscription.items[0]!.emitTerminated()

    expect(subscriptionManager.isOperational()).toBe(false)
    expect(subscriptionManager.cached('ns=2;s=Temperature')).toBeUndefined()
    await expect(
      subscriptionManager.observe(['ns=2;s=Pressure']),
    ).rejects.toThrow(/已关闭/)
    expect(created()).toBe(1)
  })

  test('主动取消一个事件订阅不会把同会话的其它事件订阅一起判死', async () => {
    const { manager: subscriptionManager, subscription } = manager()
    const first = await subscriptionManager.subscribeEvents(
      { address: 'ns=2;s=EventsA', fields: ['Message'] },
      () => undefined,
    )
    const second = await subscriptionManager.subscribeEvents(
      { address: 'ns=2;s=EventsB', fields: ['Message'] },
      () => undefined,
    )

    // 取消会走 node-opcua 的 terminate()，它同样发出 terminated；这是主动关闭，
    // 不能把同会话上的另一个事件绑定一起判成远端失效。
    await first.cancel()

    expect(subscriptionManager.isOperational()).toBe(true)
    expect(subscription.items[0]?.terminateCalls).toBe(1)
    expect(subscription.items[1]?.terminateCalls).toBe(0)
    await second.cancel()
  })

  test('同地址并发 observe 只建一个监控项', async () => {
    const { manager: subscriptionManager, subscription, created } = manager()
    const gate = subscription.holdNextMonitor()
    const first = subscriptionManager.observe(['ns=2;s=Temperature'])
    await gate.entered
    const second = subscriptionManager.observe(['ns=2;s=Temperature'])
    gate.release()
    await Promise.all([first, second])

    expect(created()).toBe(1)
    expect(subscription.items).toHaveLength(1)
    expect(subscriptionManager.observedAddresses()).toEqual(['ns=2;s=Temperature'])
  })

  test('关闭发生在建订途中时，建出来的 subscription 仍会被终止', async () => {
    const { subscription } = manager()
    let release: (() => void) | undefined
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const session = {
      createSubscription2: async () => {
        await gate
        return subscription
      },
    } as unknown as ClientSession
    const held = new OpcUaSubscriptionManager(session)
    const subscribing = held.subscribeEvents({ address: 'ns=2;s=Events', fields: [] }, () => undefined)
    await Bun.sleep(0)
    const closing = held.dispose()
    release?.()
    await closing
    await expect(subscribing).rejects.toThrow(/已关闭/)
    expect(subscription.terminateCalls).toBe(1)
  })

  test('dispose() 清理缓存并终止整个 subscription 一次', async () => {
    const { manager: subscriptionManager, subscription } = manager()
    await subscriptionManager.observe(['ns=2;s=Temperature'])
    expect(subscriptionManager.observedAddresses()).toEqual(['ns=2;s=Temperature'])

    subscriptionManager.put('ns=2;s=Temperature', { value: 1, rawValue: 1, quality: 'OK' })
    expect(subscriptionManager.cached('ns=2;s=Temperature')).toBeDefined()

    await subscriptionManager.dispose()

    expect(subscriptionManager.cached('ns=2;s=Temperature')).toBeUndefined()
    expect(subscriptionManager.observedAddresses()).toEqual([])
    expect(subscription.terminateCalls).toBe(1)
  })
})

describe('OpcUaSubscriptionManager 远端健康', () => {
  test('status_changed 非 Good 后 isOperational=false，且不再复用已失效订阅', async () => {
    const { manager: subscriptionManager, subscription, created } = manager()
    await subscriptionManager.subscribeEvents(
      { address: 'ns=2;s=Events', fields: ['Message'] },
      () => undefined,
    )

    subscription.emitStatus(StatusCodes.BadTimeout)

    expect(subscriptionManager.isOperational()).toBe(false)
    await expect(
      subscriptionManager.subscribeEvents({ address: 'ns=2;s=Events2', fields: [] }, () => undefined),
    ).rejects.toThrow(/已关闭/)
    expect(created()).toBe(1)
  })

  test('subscription terminated 后 isOperational=false，缓存清空', async () => {
    const { manager: subscriptionManager, subscription } = manager()
    await subscriptionManager.observe(['ns=2;s=Temperature'])
    subscriptionManager.put('ns=2;s=Temperature', { value: 42, rawValue: 42, quality: 'OK' })

    // 本项目不启用 TransferSubscriptions；Good 状态保持可用，terminated 才置失效。
    subscription.emitStatus(StatusCodes.Good)
    expect(subscriptionManager.isOperational()).toBe(true)

    subscription.emitTerminated()
    expect(subscriptionManager.isOperational()).toBe(false)
    expect(subscriptionManager.cached('ns=2;s=Temperature')).toBeUndefined()
  })

  test('建项整体为 Good、个别选择子句为 Bad 时明确失败并终止监控项', async () => {
    const { manager: subscriptionManager, subscription } = manager()
    subscription.nextFilterResult = {
      selectClauseResults: [StatusCodes.Good, StatusCodes.BadNodeIdUnknown, StatusCodes.Good],
      selectClauseDiagnosticInfos: [],
      whereClauseResult: { elementResults: [], elementDiagnosticInfos: [] },
    }

    const error = await subscriptionManager.subscribeEvents(
      { address: 'ns=2;s=Events', fields: ['Message', 'Missing', 'Severity'] },
      () => undefined,
    ).catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(DeviceEventConfigurationError)
    expect(isDeviceEventConfigurationError(error)).toBe(true)
    expect(String((error as Error).message)).toMatch(/事件字段.*Missing.*BadNodeIdUnknown/)

    expect(subscription.items).toHaveLength(1)
    expect(subscription.items[0]?.terminateCalls).toBe(1)
    expect(subscriptionManager.isOperational()).toBe(true)
  })

  test('选择子句结果全为 Good 时正常建订', async () => {
    const { manager: subscriptionManager, subscription } = manager()
    subscription.nextFilterResult = {
      selectClauseResults: [StatusCodes.Good, StatusCodes.Good],
      selectClauseDiagnosticInfos: [],
      whereClauseResult: { elementResults: [], elementDiagnosticInfos: [] },
    }

    const seen: unknown[] = []
    await subscriptionManager.subscribeEvents(
      { address: 'ns=2;s=Events', fields: ['Message', 'Severity'] },
      (event) => { seen.push(event) },
    )

    subscription.items[0]!.emit([variant('泵过载'), variant(500)])
    await Bun.sleep(0)
    expect(seen).toHaveLength(1)
    expect(subscription.items[0]?.terminateCalls).toBe(0)
  })

  test('事件类型 WhereClause 元素或操作数为 Bad 时明确失败并终止监控项', async () => {
    for (const whereClauseResult of [
      { elementResults: [{ statusCode: StatusCodes.BadNodeIdUnknown, operandStatusCodes: [] }] },
      { elementResults: [{ statusCode: StatusCodes.Good, operandStatusCodes: [StatusCodes.BadNodeIdUnknown] }] },
    ]) {
      const { manager: subscriptionManager, subscription } = manager()
      subscription.nextFilterResult = {
        selectClauseResults: [StatusCodes.Good],
        selectClauseDiagnosticInfos: [],
        whereClauseResult,
      }

      const error = await subscriptionManager.subscribeEvents(
        { address: 'ns=2;s=Events', fields: ['Message'], eventTypes: ['ns=2;s=UnknownType'] },
        () => undefined,
      ).catch((caught: unknown) => caught)

      expect(error).toBeInstanceOf(DeviceEventConfigurationError)
      expect(String((error as Error).message)).toMatch(/事件类型筛选被拒绝.*ns=2;s=UnknownType.*BadNodeIdUnknown/)
      expect(subscription.items[0]?.terminateCalls).toBe(1)
    }
  })

  test('建项结果为 Bad 时明确失败，不缓存监控项，也不假装订阅成功', async () => {
    const { manager: subscriptionManager, subscription } = manager()
    subscription.nextStatusCode = StatusCodes.BadNodeIdUnknown

    const error = await subscriptionManager.subscribeEvents(
      { address: 'ns=2;s=Missing', fields: [] },
      () => undefined,
    ).catch((caught: unknown) => caught)
    expect(isDeviceEventConfigurationError(error)).toBe(true)
    expect(String((error as Error).message)).toMatch(/监控项创建失败.*BadNodeIdUnknown/)

    await expect(subscriptionManager.observe(['ns=2;s=Missing'])).rejects.toThrow(/监控项创建失败/)
    expect(subscriptionManager.observedAddresses()).toEqual([])
  })

  test('瞬时连接状态仍返回普通错误，由 worker 继续退避重试', async () => {
    const { manager: subscriptionManager, subscription } = manager()
    subscription.nextStatusCode = StatusCodes.BadTimeout
    const error = await subscriptionManager.subscribeEvents(
      { address: 'ns=2;s=Events', fields: [] },
      () => undefined,
    ).catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(Error)
    expect(isDeviceEventConfigurationError(error)).toBe(false)
    expect(String((error as Error).message)).toMatch(/BadTimeout/)
  })

  test('关闭发生在 monitor() 返回之前：新监控项被终止，订阅调用拒绝', async () => {
    const { manager: subscriptionManager, subscription } = manager()
    const gate = subscription.holdNextMonitor()
    const subscribing = subscriptionManager.subscribeEvents(
      { address: 'ns=2;s=Events', fields: [] },
      () => undefined,
    )
    await gate.entered
    const closing = subscriptionManager.dispose()
    gate.release()
    await closing

    await expect(subscribing).rejects.toThrow(/已关闭/)
    expect(subscription.items[0]?.terminateCalls).toBe(1)
    expect(subscription.terminateCalls).toBe(1)
  })
})
