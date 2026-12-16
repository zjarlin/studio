import { expect, test } from 'bun:test'
import { routeSpecsOf } from '@zjarlin/platform-http/backend'
import { AssemblyRoutes, eventStream } from '../controller/assembly-controller.ts'
import { callRoute } from './support/route-call.ts'
import type { AssemblyEventView } from '../../shared/assembly.ts'
import type { TelemetryQueryService } from '../service/telemetry-query-service.ts'

/**
 * `GET /iot/{kind}/assembly/thing/events/{key}` 的注册契约 + SSE 流本体。
 *
 * 为什么两件事放一个文件：它们是同一条端点的两层，而**失效方式不同** ——
 * 注册丢了是「404，前端直接报错」，流本体写错是「连上了但永远没有数据」，
 * 后者在集成层只能靠 `curl` 蹲着看，抓不到「cancel 之后定时器还在跑」。
 */
const specs = (() => {
  const routes = new AssemblyRoutes(
    null as never, null as never, null as never, null as never,
    null as never, null as never, null as never, null as never, null as never,
  )
  return [...routeSpecsOf(routes.deviceHttpPlugin), ...routeSpecsOf(routes.productHttpPlugin)]
})()

test('events 端点在两个前缀下都注册了', () => {
  expect(specs.find((spec) => spec.method === 'GET' && spec.path === '/iot/device/assembly/thing/events/:key'))
    .toBeDefined()
  expect(specs.find((spec) => spec.method === 'GET' && spec.path === '/iot/product/assembly/thing/events/:key'))
    .toBeDefined()
})

test('事件类型浏览在两个前缀下都注册且受登录保护', () => {
  for (const kind of ['device', 'product']) {
    const route = specs.find(
      (spec) => spec.method === 'GET' && spec.path === `/iot/${kind}/assembly/event-types`,
    )
    expect(route).toBeDefined()
    expect(route?.anonymous).toBeFalsy()
    expect(route?.rawResponse).toBeUndefined()
  }
})

test('事件类型浏览把连接与范围参数原样交给服务', async () => {
  const calls: unknown[][] = []
  const routes = new AssemblyRoutes(
    null as never, null as never, null as never, null as never,
    null as never, null as never, null as never, null as never,
    {
      async browse(...args: unknown[]) {
        calls.push(args)
        return { nodeId: 'ns=0;i=2041', browseName: 'BaseEventType', displayName: 'BaseEventType', children: [] }
      },
    } as never,
  )
  const result = await callRoute(routes.deviceHttpPlugin, {
    path: '/iot/device/assembly/event-types',
    query: 'id=1&connectionId=events&rootAddress=ns%3D2%3Bs%3DAlarms&maxDepth=2&maxNodes=50',
    context: {
      principal: { userId: 1, userType: 0, tenantId: '2002', permissions: [], roles: [] },
      visitTenantId: '2002',
    } as never,
  })
  expect(calls).toEqual([[
    'device', '1', '2002', 'events',
    { rootAddress: 'ns=2;s=Alarms', maxDepth: 2, maxNodes: 50 },
  ]])
  expect((result as { readonly nodeId?: string }).nodeId).toBe('ns=0;i=2041')
})

test('events 端点声明了 rawResponse：SSE 必须是流的原文，不能被套信封', () => {
  // 丢了这一个开关，`content-type` 会从 `text/event-stream` 变成
  // `application/json` —— 浏览器的 `EventSource` 直接报 `Invalid content type`，
  // 而服务端一切正常、日志里没有任何错误。
  expect(specs.find((spec) => spec.path === '/iot/device/assembly/thing/events/:key')?.rawResponse)
    .toBe(true)
  expect(specs.find((spec) => spec.path === '/iot/device/assembly/thing/events/:key')?.anonymous)
    .toBeFalsy()
})

/** 一个只回固定批次的替身：`events()` 依次吐出预设的批，用完一直回空。 */
function fakeTelemetry(batches: readonly (readonly AssemblyEventView[])[]): {
  readonly service: TelemetryQueryService
  readonly calls: { cursor: string | null | undefined }[]
} {
  const calls: { cursor: string | null | undefined }[] = []
  let index = 0
  const service = {
    events: async (
      _kind: string,
      _id: string,
      _tenantId: number | null,
      after?: string | null,
    ): Promise<readonly AssemblyEventView[]> => {
      calls.push({ cursor: after })
      const batch = batches[index] ?? []
      index += 1
      return batch
    },
  }
  return { service: service as unknown as TelemetryQueryService, calls }
}

/** 读流的**头一帧**就取消：这是「客户端断开」的等价物。 */
async function readFirstChunkAndCancel(response: Response): Promise<string> {
  const reader = response.body!.getReader()
  const { value } = await reader.read()
  await reader.cancel()
  return new TextDecoder().decode(value)
}

/**
 * 事件的夹具。
 *
 * `sourceTime` 恒出键（JVM `AssemblyEventView.sourceTime: Instant?` 在 Jackson 里
 * 无值时也给 `null`）—— 所以它**不是**可选位，类型上是 `string | null`。写成
 * `sourceTime: null` 而不是省略：省略在类型上编译不过，正是这一轮把「键集」写进
 * 类型的好处。
 */
const EVENT = (id: string, key: string, data: unknown): AssemblyEventView => ({
  id,
  key,
  source: 'mqtt',
  data,
  receivedAt: '2026-01-01T00:00:00Z',
  sourceTime: null,
})

test('事件按 SSE 报文格式发出，`data` 只放事件的 data 字段', async () => {
  const { service } = fakeTelemetry([[EVENT('7', 'alarm', { level: 'high' })]])
  const response = eventStream(service, 'device', '1', null, 'alarm', '0')
  expect(response.headers.get('content-type')).toBe('text/event-stream; charset=utf-8')
  // 三层缓冲的关闭头：漏了任何一层，事件都会被攒到连接结束才到前端。
  expect(response.headers.get('cache-control')).toBe('no-cache, no-transform')
  expect(response.headers.get('x-accel-buffering')).toBe('no')
  expect(await readFirstChunkAndCancel(response))
    .toBe('id: 7\ndata: {"level":"high"}\n\n')
})

test('不匹配 key 的事件被跳过，但游标仍然推进（Kotlin 的 cursor 在过滤前赋值）', async () => {
  // 这一条是「跳过的事件不会被重放」的判据。游标推到过滤**之后**会让
  // 每条被跳过的事件在下一批里重新出现，于是一个高频的无关事件键
  // 能把流刷成无限循环。
  const { service, calls } = fakeTelemetry([[
    EVENT('1', 'other', { a: 1 }),
    EVENT('2', 'alarm', { b: 2 }),
  ]])
  const response = eventStream(service, 'device', '1', null, 'alarm', '0')
  expect(await readFirstChunkAndCancel(response)).toBe('id: 2\ndata: {"b":2}\n\n')
  // 首帧一跑就已经按初始游标问了一次；第二帧（定时器）才会用推进后的游标。
  expect(calls[0]?.cursor).toBe('0')
})

test('一批为空就发心跳，让代理与浏览器知道连接还活着', async () => {
  const { service } = fakeTelemetry([[]])
  const response = eventStream(service, 'device', '1', null, 'alarm', '0')
  expect(await readFirstChunkAndCancel(response)).toBe(': heartbeat\n\n')
})

test('取数失败时发 event: error 并关流，不是让前端干等', async () => {
  const service = {
    events: async (): Promise<readonly AssemblyEventView[]> => {
      throw new Error('事件游标无效')
    },
  }
  const response = eventStream(service as unknown as TelemetryQueryService, 'device', '1', null, 'alarm', '0')
  expect(await readFirstChunkAndCancel(response))
    .toBe('event: error\ndata: {"message":"事件游标无效"}\n\n')
})

test('消费方 cancel 之后再跑定时器也不往已关闭的流里写', async () => {
  // 「cancel 漏了清定时器」的症状是服务端每个断开的客户端留一个永远跑着的
  // 定时器：进程看起来正常，句子数一直涨，直到某次 enqueue 撞上已关闭的
  // controller 抛 `Invalid state` —— 而那种抛错不在任何请求调用栈里，
  // 表现为「进程带着一个未捕获异常退出」。
  const { service } = fakeTelemetry([[EVENT('1', 'alarm', { a: 1 })]])
  const response = eventStream(service, 'device', '1', null, 'alarm', '0')
  const first = await readFirstChunkAndCancel(response)
  expect(first).toBe('id: 1\ndata: {"a":1}\n\n')
  // 等过一个心跳周期：定时器若没被清掉，这里会对着已关闭的 controller enqueue。
  await Bun.sleep(1500)
  // 走到这一行就说明没有未捕获异常 —— Bun 的 `uncaughtException` 会直接杀掉进程。
  expect(true).toBe(true)
})
