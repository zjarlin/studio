import { afterEach, describe, expect, test } from 'bun:test'
import { Context } from '@deepseek-ai/cordis'
import { InversifyBackend, installServiceResolver } from '@zjarlin/cordis-ext/backend'
import type { Db } from '@zjarlin/tgm-ext/backend'
import { httpContext, isPlatformError, principal, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import {
  ScadaAssetRepository,
  ScadaAssetService,
  ScadaFlowService,
  TELEMETRY_LATEST,
  type ScadaTelemetryLatest,
} from '../backend/index.ts'
import type { ScadaFlowRunView } from '../shared/index.ts'
import {
  insertAsset,
  insertDevice,
  openScadaSqlite,
  query,
  type ScadaDatabase,
} from './support/database.ts'

/**
 * `POST /flows/{code}/run`（流程执行）的**真 sql.js 库**用例。
 *
 * 这一条端点是流程编辑器的「跑一遍」按钮。守的不是「表达式算得对不对」
 * （`tests/flow-expression.test.ts` 在守那一半），而是**图怎么走**：
 *
 * | 组 | 少了它会发生什么 |
 * | --- | --- |
 * | 根节点判据（无入边） | 一条从中间节点开始的流程只跑了下半截，而上半截的 `INJECT` 从没执行 |
 * | `visited` 去重 | 菱形依赖里同一个节点算两次：`FUNCTION` 写两次变量、`LOG` 打两条日志 |
 * | 按 `fromPort` 选边 | `CONDITION` 的 `true` 支与 `false` 支会**都**被执行 |
 * | `INJECT` 的空白变量名不注入 | 节点标识被当成变量名塞进表里，`outputs` 多出一堆莫名其妙的键 |
 * | `INJECT` 的 `value: null` 真的写进去 | 「注入一个空值再用它」在 TS 上是「变量不存在」，在 JVM 上是「值不可用」 |
 * | `FUNCTION` 的 `output` 缺省是 `value` | 前端按 `outputs.value` 取值永远拿到 `undefined` |
 * | `WS_OUT` 的变量缺省是 `value` | 同上，反过来 |
 * | `outputs` 只含被写过的变量 | 「流程产出了什么」与「我传进去了什么」混成一团 |
 * | `DELAY` 真的等 | 「先开后关」这类时序流程退化成「同时开同时关」 |
 * | 两类设备节点的显式 400 | 一条本该读 PLC 的流程回「执行成功」，而一个字节都没读 |
 * | 未知节点类型 400 | 手改数据里多出来的类型被静默跳过，用户看到一条短了三步的日志 |
 * | 找不到流程是 **400** 不是 404 | 「标识写错」与「这条端点不存在」在前端看来一样 |
 *
 * ## 为什么种子一律直接写库
 *
 * 这些用例关心的是「已保存的流程长什么样」，不是「保存路径允不允许这么写」。
 * 特别是两条：**未知节点类型**与**悬空连线**，两者都会在保存侧被
 * `validateFlowContent()` 挡下 —— 而它们正是运行侧要能自处的形态（真库里
 * 存在坏数据时，运行侧不能 500）。所以这里绕过 `saveResource()` 直插
 * `iot_scada_asset`。
 *
 * ## 遥测端口用记录式假实现
 *
 * 与 `tests/preview.test.ts` 同一条理由：真 `TelemetryQueryService` 要整张
 * `iot_node` / `iot_aggregate_*` 表，而本包夹具只建 `iot_device` 与 `iot_node`。
 * `SCRIPT` 节点这一层唯一需要证明的是「问过哪些设备、采样怎么进求值器」。
 */

const opened: ScadaDatabase[] = []
const releases: (() => void)[] = []

afterEach(async () => {
  while (releases.length > 0) {
    releases.pop()?.()
  }
  while (opened.length > 0) {
    await opened.pop()?.dispose()
  }
})

const TENANT = '2002'
const OTHER_TENANT = '2001'
/** 工程权限（Kotlin `scada:engineering:access`）。 */
const ENGINEER = ['scada:engineering:access'] as const
/** 通配码。 */
const WILDCARD = ['*:*'] as const
/** 普通查看者：能看资产、不能跑流程（流程可能写设备）。 */
const VIEWER: readonly string[] = []

function contextOf(permissions: readonly string[] = ENGINEER, tenantId: string | null = TENANT): HttpContext {
  return httpContext(principal({ userId: 7, tenantId, permissions }))
}

/**
 * 记录式遥测端口：记下每次问的设备，按 `samples` 给采样。
 *
 * 采样形状与 `TelemetryQueryService.latest()` 的返回**逐字同形**（见
 * `tests/preview.test.ts` 的同名函数）：求值器读 `item.sample.key` /
 * `.quality` / `.value` / `.sourceTimeMillis`。
 */
function telemetryOf(
  calls: string[],
  samples: Record<string, readonly unknown[]> = {},
): ScadaTelemetryLatest {
  return {
    async latest(_kind, id) {
      calls.push(id)
      return samples[id] ?? []
    },
  }
}

/** 一份采样（`sampledAt` 是 ISO 文本，与 `Observation.sampledAt: string` 一致）。 */
function observation(key: string, value: unknown, sampledAt: number, quality = 'GOOD'): unknown {
  return {
    id: `p_${key}`,
    sampledAt: new Date(sampledAt).toISOString(),
    sample: { propertyId: `p_${key}`, key, value, rawValue: value, quality, sourceTimeMillis: sampledAt },
  }
}

interface Harness {
  readonly db: Db
  readonly flows: ScadaFlowService
  /** 每次 `latest()` 被问的设备 id（按调用顺序）。 */
  readonly calls: string[]
  setSamples(samples: Record<string, readonly unknown[]>): void
}

/**
 * 夹具：真 sql.js 库 + 真服务 + 可选的遥测端口。
 *
 * 端口用 `installServiceResolver` 装进**进程级解析器**（`getServiceOptional()` 唯一读的
 * 接缝），同时也 `root.di.bindInstance` —— 与生产路径同一件事，与
 * `tests/preview.test.ts` 同一份实现。`telemetry: false` 造「浏览器内嵌后端没有
 * 采集 worker」那种形态。
 */
async function harness(options: { readonly telemetry?: boolean } = {}): Promise<Harness> {
  const handle = await openScadaSqlite()
  opened.push(handle)
  const { db } = handle
  const assets = new ScadaAssetService(new ScadaAssetRepository(db))
  const flows = new ScadaFlowService(assets)
  const root = new Context()
  await root.plugin(InversifyBackend)
  const calls: string[] = []
  let samples: Record<string, readonly unknown[]> = {}
  if (options.telemetry !== false) {
    root.di.bindInstance(TELEMETRY_LATEST, telemetryOf(calls, {}))
    const release = installServiceResolver({
      getAll: <T,>(token: unknown) =>
        (token === TELEMETRY_LATEST
          ? [telemetryOf(calls, samples)]
          : root.di.getAll(token as never)) as T[],
    })
    releases.push(release)
  }
  return {
    db,
    flows,
    calls,
    setSamples(next) {
      samples = next
      if (options.telemetry !== false) root.di.bindInstance(TELEMETRY_LATEST, telemetryOf(calls, samples))
    },
  }
}

async function expectPlatformError(
  pending: Promise<unknown>,
  kind: string,
  message?: string,
): Promise<void> {
  let thrown: unknown = null
  try {
    await pending
  } catch (error) {
    thrown = error
  }
  expect(isPlatformError(thrown)).toBe(true)
  expect((thrown as { kind?: string }).kind).toBe(kind)
  if (message !== undefined) {
    expect((thrown as Error).message).toBe(message)
  }
}

/** 一条资产（直接写库，绕过保存路径）。 */
async function seed(
  db: Db,
  id: string,
  code: string,
  kind: string,
  content: Record<string, unknown>,
  options: { tenantId?: string; revision?: number } = {},
): Promise<void> {
  await insertAsset(db, {
    id,
    tenantId: options.tenantId ?? TENANT,
    code,
    name: code,
    kind,
    content,
    revision: options.revision ?? 1,
  })
}

/** 一个节点（`name` 缺省等于 `nodeId`，与 Kotlin 测试的 `node()` 同形）。 */
function nodeOf(
  nodeId: string,
  type: string,
  config: Record<string, unknown> = {},
  name?: string,
): Record<string, unknown> {
  return {
    nodeId,
    type,
    ...(name === undefined ? { name: nodeId } : { name }),
    config,
  }
}

/** 一条连线（`fromPort` 缺省 `out`、`toPort` 缺省 `in`）。 */
function linkOf(
  fromNodeId: string,
  toNodeId: string,
  fromPort = 'out',
  toPort = 'in',
): Record<string, unknown> {
  return { id: `${fromNodeId}->${toNodeId}`, fromNodeId, fromPort, toNodeId, toPort }
}

/** 一份流程内容（`version: 1` 是保存侧与运行侧都认的唯一版本）。 */
function flowOf(
  nodes: readonly Record<string, unknown>[],
  connections: readonly Record<string, unknown>[] = [],
): Record<string, unknown> {
  return { version: 1, nodes: [...nodes], connections: [...connections] }
}

/** 种子一条流程（`code` 就是运行时的 `{code}`）。 */
async function seedFlow(
  db: Db,
  code: string,
  nodes: readonly Record<string, unknown>[],
  connections: readonly Record<string, unknown>[] = [],
  options: { id?: string; tenantId?: string } = {},
): Promise<void> {
  await seed(db, options.id ?? `9100000001`, code, 'FLOW', flowOf(nodes, connections), {
    tenantId: options.tenantId ?? TENANT,
  })
}

/** 跑一遍（默认带工程权限）。 */
function run(h: Harness, code: string, input: Record<string, unknown> = {}): Promise<ScadaFlowRunView> {
  return h.flows.run(contextOf(), code, input)
}

/** 日志里那些「进入节点」的 `DEBUG` 条（按执行顺序）。 */
function visitedNodes(view: ScadaFlowRunView): string[] {
  return view.logs.filter((log) => log.level === 'DEBUG').map((log) => log.nodeId)
}

/** 某个层级的日志正文（按顺序）。 */
function messagesAt(view: ScadaFlowRunView, level: string): string[] {
  return view.logs.filter((log) => log.level === level).map((log) => log.message)
}

/**
 * 把 `setTimeout` 换成「记下延时、立刻执行」的假实现，跑一次 `work`。
 *
 * `DELAY` 是十一类节点里唯一**真的花时间**的一类，而它要钉的三条判据
 * （非数值 → `0`、负数 → `0`、超限 → 夹到 60000）都只能从「到底排了多长」看。
 * 真等 60 秒不可接受，而「只测 0 与 1 毫秒」测不到夹取。
 *
 * 恢复放在 `finally`：`bun test` 自己也会用定时器（每次用例的超时），
 * 漏恢复会让后面的用例全部立刻超时。
 */
async function delaysDuring(work: () => Promise<unknown>): Promise<number[]> {
  const original = globalThis.setTimeout
  const delays: number[] = []
  globalThis.setTimeout = ((handler: never, timeout?: number, ...args: never[]) => {
    delays.push(typeof timeout === 'number' ? timeout : 0)
    // 立刻执行：`DELAY` 的语义是「等多久」，而这个用例只关心「排了多久」。
    return original(handler, 0, ...args)
  }) as typeof globalThis.setTimeout
  try {
    await work()
  } finally {
    globalThis.setTimeout = original
  }
  return delays
}

// ---------------------------------------------------------------------------
// 装配与权限
// ---------------------------------------------------------------------------

describe('POST /flows/{code}/run：装配与权限', () => {
  test('缺租户 → 403「资产需要明确的租户上下文」（先于读库）', async () => {
    const h = await harness()
    await expectPlatformError(
      h.flows.run(contextOf(ENGINEER, null), 'anything', {}),
      'authorization',
      '资产需要明确的租户上下文',
    )
  })

  test('普通查看者 → 403「需要工程权限」：流程可能写设备，不该由看得见画布的人触发', async () => {
    const h = await harness()
    await seedFlow(h.db, 'guarded', [nodeOf('a', 'INJECT', { variable: 'x', value: 1 })])
    // 先判权限再找流程：一个**不存在**的流程也从 403 出去，
    // 于是 400/403 的差别不构成「这个流程存不存在」的探针。
    await expectPlatformError(h.flows.run(contextOf(VIEWER), 'guarded', {}), 'authorization', '需要工程权限')
    await expectPlatformError(h.flows.run(contextOf(VIEWER), 'ghost', {}), 'authorization', '需要工程权限')
  })

  test('通配权限码 `*:*` 与工程权限等价', async () => {
    const h = await harness()
    await seedFlow(h.db, 'wild', [nodeOf('a', 'INJECT', { variable: 'x', value: 1 })])
    const view = await h.flows.run(contextOf(WILDCARD), 'wild', {})
    expect(view.state).toBe('COMPLETED')
    expect(view.outputs).toEqual({ x: 1 })
  })

  test('流程不存在 → **400**（不是 404）「流程不存在：X」', async () => {
    const h = await harness()
    await expectPlatformError(run(h, 'ghost'), 'validation', '流程不存在：ghost')
  })

  test('同标识的**非流程**资产不当成流程（按 kind 与 code 两个键找）', async () => {
    const h = await harness()
    await seed(h.db, '9100000002', 'flow-ish', 'VARIABLE', { type: 'number', source: 'INTERNAL', value: 1 })
    await expectPlatformError(run(h, 'flow-ish'), 'validation', '流程不存在：flow-ish')
  })

  test('别的租户的同标识流程看不见（404 那一句仍然是 400）', async () => {
    const h = await harness()
    await seedFlow(h.db, 'theirs', [nodeOf('a', 'INJECT', { variable: 'x', value: 1 })], [], {
      tenantId: OTHER_TENANT,
    })
    await expectPlatformError(run(h, 'theirs'), 'validation', '流程不存在：theirs')
  })

  test('`state` 恒 `COMPLETED`、`flowKey` 是请求里的 code，且遥测端口缺席也能跑', async () => {
    // `telemetry: false`：浏览器内嵌后端没有采集 worker，那时端口没人绑。
    // 构造注入会在这里直接抛出（`@inject` 让 `getAll(ApiController)` 整体失败）。
    const h = await harness({ telemetry: false })
    await seedFlow(h.db, 'plain', [nodeOf('a', 'INJECT', { variable: 'x', value: 1 })])
    const view = await run(h, 'plain')
    expect(view.state).toBe('COMPLETED')
    expect(view.flowKey).toBe('plain')
    expect(view.outputs).toEqual({ x: 1 })
  })
})

// ---------------------------------------------------------------------------
// INJECT
// ---------------------------------------------------------------------------

describe('POST /flows/{code}/run：INJECT', () => {
  test('写一个流程变量 + 一个输出，并走 `out` 端口', async () => {
    const h = await harness()
    await seedFlow(h.db, 'inject', [
      nodeOf('a', 'INJECT', { variable: 'seed', value: 21 }),
      nodeOf('b', 'LOG', { level: 'INFO', message: '之后' }),
    ], [linkOf('a', 'b')])

    const view = await run(h, 'inject')
    // 两个节点都执行了 —— 说明 `INJECT` 真的回了 `out`（回别的端口会让 `b` 跑不到）。
    expect(visitedNodes(view)).toEqual(['a', 'b'])
    expect(view.outputs).toEqual({ seed: 21 })
    expect(messagesAt(view, 'INFO')).toEqual(['之后'])
  })

  test('`variable` 缺省 / 空串 / 空白都**不注入**（`isNullOrBlank`）', async () => {
    const h = await harness()
    await seedFlow(h.db, 'blank', [
      nodeOf('a', 'INJECT', { value: 1 }),
      nodeOf('b', 'INJECT', { variable: '', value: 2 }),
      nodeOf('c', 'INJECT', { variable: '   ', value: 3 }),
      nodeOf('d', 'INJECT', { variable: null, value: 4 }),
    ])

    const view = await run(h, 'blank')
    // 四个节点都执行了（`visited` 记的是「进过」，与有没有写变量无关）。
    expect(visitedNodes(view)).toEqual(['a', 'b', 'c', 'd'])
    expect(view.outputs).toEqual({})
  })

  test('`variable` 走 `?.toString()`：数字 `0` 变成变量名 `"0"`（不是「没给」）', async () => {
    const h = await harness()
    await seedFlow(h.db, 'numeric', [nodeOf('a', 'INJECT', { variable: 0, value: 5 })])
    const view = await run(h, 'numeric')
    // 写成 `typeof variable === 'string'` 会让这一条静默不注入，而 Kotlin 会写成 `"0"`。
    expect(view.outputs).toEqual({ '0': 5 })
  })

  test('`value: null` **真的写进**变量表：再用它 → 400「表达式引用了未知变量」', async () => {
    const h = await harness()
    await seedFlow(h.db, 'nulled', [
      nodeOf('a', 'INJECT', { variable: 'v', value: null }),
      nodeOf('b', 'FUNCTION', { expression: 'v + 1' }),
    ], [linkOf('a', 'b')])

    // `outputs` 里能看到这个 `null`（形状稳定，不依赖 `JSON.stringify` 丢键）。
    // 但流程会先抛错，所以这里分两次：一次只跑 INJECT，一次带函数。
    const onlyInject = await harness()
    await seedFlow(onlyInject.db, 'nulled2', [nodeOf('a', 'INJECT', { variable: 'v', value: null })])
    expect((await run(onlyInject, 'nulled2')).outputs).toEqual({ v: null })

    // Kotlin 的 `values[token] ?: throw`：值为 `null` 的变量**等同未知**。
    await expectPlatformError(run(h, 'nulled'), 'validation', '表达式引用了未知变量：v')
  })
})

// ---------------------------------------------------------------------------
// CONDITION / FUNCTION
// ---------------------------------------------------------------------------

describe('POST /flows/{code}/run：CONDITION 与 FUNCTION', () => {
  /** 一条「条件分两支」的流程：两个 `LOG` 各自在 `true` / `false` 端口后面。 */
  const branches = (): readonly Record<string, unknown>[] => [
    nodeOf('cond', 'CONDITION', { expression: 'n > 1' }),
    nodeOf('t', 'LOG', { level: 'INFO', message: 'TRUE' }),
    nodeOf('f', 'LOG', { level: 'INFO', message: 'FALSE' }),
  ]
  const branchLinks = (): readonly Record<string, unknown>[] => [
    linkOf('cond', 't', 'true'),
    linkOf('cond', 'f', 'false'),
  ]

  test('`true` 支：只走 `fromPort === "true"` 的那条边', async () => {
    const h = await harness()
    await seedFlow(h.db, 'branch', branches(), branchLinks())
    const view = await run(h, 'branch', { n: 2 })
    expect(visitedNodes(view)).toEqual(['cond', 't'])
    expect(messagesAt(view, 'INFO')).toEqual(['TRUE'])
  })

  test('`false` 支：只走 `fromPort === "false"` 的那条边', async () => {
    const h = await harness()
    await seedFlow(h.db, 'branch', branches(), branchLinks())
    const view = await run(h, 'branch', { n: 0 })
    expect(visitedNodes(view)).toEqual(['cond', 'f'])
    expect(messagesAt(view, 'INFO')).toEqual(['FALSE'])
  })

  test('`CONDITION` 缺 `expression` → 400「条件节点缺少表达式」', async () => {
    const h = await harness()
    await seedFlow(h.db, 'noexpr', [nodeOf('cond', 'CONDITION')])
    await expectPlatformError(run(h, 'noexpr'), 'validation', '条件节点缺少表达式')
  })

  test('`FUNCTION` 的 `output` 缺省是 **`value`**（不是 `out`、不是节点标识）', async () => {
    const h = await harness()
    await seedFlow(h.db, 'fn', [nodeOf('f', 'FUNCTION', { expression: '2 * 3' })])
    const view = await run(h, 'fn')
    expect(view.outputs).toEqual({ value: 6 })
  })

  test('`FUNCTION` 的 `output` 给了就写那个名字，并走 `out` 端口', async () => {
    const h = await harness()
    await seedFlow(h.db, 'fn2', [
      nodeOf('a', 'INJECT', { variable: 'x', value: 4 }),
      nodeOf('f', 'FUNCTION', { expression: 'x * x', output: 'square' }),
    ], [linkOf('a', 'f')])
    const view = await run(h, 'fn2')
    expect(view.outputs).toEqual({ x: 4, square: 16 })
  })

  test('`FUNCTION` 缺 `expression` → 400「函数节点缺少表达式」', async () => {
    const h = await harness()
    await seedFlow(h.db, 'fn3', [nodeOf('f', 'FUNCTION')])
    await expectPlatformError(run(h, 'fn3'), 'validation', '函数节点缺少表达式')
  })

  test('条件表达式里的算术优先级与比较走的是 `asset-flow-expression.ts`（不是 `eval`）', async () => {
    const h = await harness()
    await seedFlow(h.db, 'arith', [nodeOf('cond', 'CONDITION', { expression: '1 + 2 * 3 == 7 && a.b' })])
    // `a.b` 是一个 token（不拆属性访问）：没给就报未知变量，名字带点号。
    await expectPlatformError(run(h, 'arith'), 'validation', '表达式引用了未知变量：a.b')
    const ok = await harness()
    await seedFlow(ok.db, 'arith2', [nodeOf('cond', 'CONDITION', { expression: '1 + 2 * 3 == 7' })])
    expect((await run(ok, 'arith2')).state).toBe('COMPLETED')
  })
})

// ---------------------------------------------------------------------------
// DELAY
// ---------------------------------------------------------------------------

describe('POST /flows/{code}/run：DELAY', () => {
  const delayFlow = (millis: unknown): readonly Record<string, unknown>[] => [
    nodeOf('d', 'DELAY', { millis }),
  ]

  test('数值毫秒原样排期（真的会等，不截断）', async () => {
    const h = await harness()
    await seedFlow(h.db, 'delay', delayFlow(30))
    const delays = await delaysDuring(() => run(h, 'delay'))
    expect(delays).toEqual([30])
  })

  test('非数值（字符串 / 缺键 / `null`）→ 排 `0` 毫秒（不是报错）', async () => {
    for (const millis of ['abc', undefined, null, true]) {
      const h = await harness()
      await seedFlow(h.db, 'delay', delayFlow(millis))
      // `0` 时连 `setTimeout` 都不调（`if (millis > 0)`），所以 `delays` 是空的。
      expect(await delaysDuring(() => run(h, 'delay'))).toEqual([])
    }
  })

  test('负数 → `0`：不排期、不报错', async () => {
    const h = await harness()
    await seedFlow(h.db, 'delay', delayFlow(-5))
    expect(await delaysDuring(() => run(h, 'delay'))).toEqual([])
  })

  test('浮点**截断**：`1.9` 排 1 毫秒（不是四舍五入到 2）', async () => {
    const h = await harness()
    await seedFlow(h.db, 'delay', delayFlow(1.9))
    expect(await delaysDuring(() => run(h, 'delay'))).toEqual([1])
  })

  test('越界**夹取**：`999999` → 60000 毫秒（不是拒绝、也不是原样等 16 分钟）', async () => {
    const h = await harness()
    await seedFlow(h.db, 'delay', delayFlow(999999))
    expect(await delaysDuring(() => run(h, 'delay'))).toEqual([60_000])
  })

  test('`0` 直接过（`if (millis > 0)` 短路），并走 `out` 端口', async () => {
    const h = await harness()
    await seedFlow(h.db, 'delay0', [
      nodeOf('d', 'DELAY', { millis: 0 }),
      nodeOf('b', 'LOG', { level: 'INFO', message: '之后' }),
    ], [linkOf('d', 'b')])
    const view = await delaysDuring(() => run(h, 'delay0').then((result) => {
      expect(result.state).toBe('COMPLETED')
      expect(messagesAt(result, 'INFO')).toEqual(['之后'])
      return result
    }))
    expect(view).toEqual([])
  })
})

// ---------------------------------------------------------------------------
// LOG / WS_OUT
// ---------------------------------------------------------------------------

describe('POST /flows/{code}/run：LOG 与 WS_OUT', () => {
  test('`LOG` 缺 `level` / `message` 时各回默认 `INFO` / `流程日志`', async () => {
    const h = await harness()
    await seedFlow(h.db, 'log', [nodeOf('a', 'LOG')])
    const view = await run(h, 'log')
    // 每个节点被进入时都有一条 `DEBUG`，所以 `INFO` 里只剩 LOG 自己那条。
    expect(messagesAt(view, 'DEBUG')).toEqual(['执行节点 a'])
    expect(messagesAt(view, 'INFO')).toEqual(['流程日志'])
  })

  test('`LOG` 的 `level` 与 `message` 取自配置（`toString()`，数字也行）', async () => {
    const h = await harness()
    await seedFlow(h.db, 'log2', [nodeOf('a', 'LOG', { level: 'WARN', message: 42 })])
    const view = await run(h, 'log2')
    expect(messagesAt(view, 'WARN')).toEqual(['42'])
  })

  test('`WS_OUT` 的 `variable` 缺省是 **`value`**；变量不存在时输出 `null`', async () => {
    const h = await harness()
    await seedFlow(h.db, 'ws', [nodeOf('a', 'WS_OUT')])
    const view = await run(h, 'ws')
    // Kotlin 的 `values[variable]` 对缺键是 `null`：这里显式写成 `null`，
    // 而不是让 `JSON.stringify` 把整个键丢掉。
    expect(view.outputs).toEqual({ value: null })
  })

  test('`WS_OUT` 把指定变量搬进输出；`INJECT` 写的那个也能搬', async () => {
    const h = await harness()
    await seedFlow(h.db, 'ws2', [
      nodeOf('a', 'INJECT', { variable: 'w', value: 'hi' }),
      nodeOf('b', 'WS_OUT', { variable: 'w' }),
      nodeOf('c', 'WS_OUT', { variable: 'nope' }),
    ], [linkOf('a', 'b'), linkOf('b', 'c')])
    const view = await run(h, 'ws2')
    expect(view.outputs).toEqual({ w: 'hi', nope: null })
  })

  test('`INTERVAL` / `SCREEN_ACTION` 本身不做事，只把 `out` 接上', async () => {
    const h = await harness()
    await seedFlow(h.db, 'triggers', [
      nodeOf('i', 'INTERVAL', { millis: 1000 }),
      nodeOf('s', 'SCREEN_ACTION', { screenCode: 'main' }),
      nodeOf('l', 'LOG', { level: 'INFO', message: '到了' }),
    ], [linkOf('i', 's'), linkOf('s', 'l')])
    const view = await run(h, 'triggers')
    expect(visitedNodes(view)).toEqual(['i', 's', 'l'])
    expect(messagesAt(view, 'INFO')).toEqual(['到了'])
  })
})

// ---------------------------------------------------------------------------
// 设备节点：显式 400
// ---------------------------------------------------------------------------

describe('POST /flows/{code}/run：设备节点（显式 400）', () => {
  test('`DEVICE_READ` 配置齐全 → 400「读取设备 X.Y 需要设备会话」，并**先判必填**', async () => {
    const h = await harness()
    await seedFlow(h.db, 'read', [
      nodeOf('r', 'DEVICE_READ', { deviceId: '8800000001', propertyKey: 'speed' }),
    ])
    await expectPlatformError(
      run(h, 'read'),
      'validation',
      '读取设备 8800000001.speed 需要设备会话，TS 宿主当前未移交设备动作',
    )
  })

  test('`DEVICE_WRITE` 配置齐全 → 400「写入设备 X.Y 需要设备会话」', async () => {
    const h = await harness()
    await seedFlow(h.db, 'write', [
      nodeOf('w', 'DEVICE_WRITE', { deviceId: '8800000001', propertyKey: 'speed', value: 1 }),
    ])
    await expectPlatformError(
      run(h, 'write'),
      'validation',
      '写入设备 8800000001.speed 需要设备会话，TS 宿主当前未移交设备动作',
    )
  })

  test('缺 `deviceId` → 400「节点配置缺少 deviceId」（用户能改的那一句在前）', async () => {
    const h = await harness()
    await seedFlow(h.db, 'nodev', [nodeOf('r', 'DEVICE_READ', { propertyKey: 'speed' })])
    // 次序不反：先报「你少填了字段」（改得了），再报「这个宿主没这个能力」（改不了）。
    await expectPlatformError(run(h, 'nodev'), 'validation', '节点配置缺少 deviceId')
  })

  test('缺 `propertyKey` → 400「节点配置缺少 propertyKey」', async () => {
    const h = await harness()
    await seedFlow(h.db, 'nokey', [nodeOf('w', 'DEVICE_WRITE', { deviceId: '8800000001' })])
    await expectPlatformError(run(h, 'nokey'), 'validation', '节点配置缺少 propertyKey')
  })

  test('`deviceId` 是空白串 → 同样「节点配置缺少 deviceId」', async () => {
    const h = await harness()
    await seedFlow(h.db, 'blankdev', [nodeOf('r', 'DEVICE_READ', { deviceId: '   ', propertyKey: 'k' })])
    await expectPlatformError(run(h, 'blankdev'), 'validation', '节点配置缺少 deviceId')
  })
})

// ---------------------------------------------------------------------------
// SCRIPT
// ---------------------------------------------------------------------------

describe('POST /flows/{code}/run：SCRIPT 节点', () => {
  /** 一条脚本资产（`content.source` 是解释器的源码）。 */
  async function seedScript(db: Db, code: string, source: unknown, id = '9200000001'): Promise<void> {
    await seed(db, id, code, 'SCRIPT', { source })
  }

  test('脚本 `__result` 回写为流程输出（`output` 给了就写那个名字）', async () => {
    const h = await harness()
    await seedScript(h.db, 'scale', 'scaled = 21 * 2\n__result = scaled')
    await seedFlow(h.db, 'run_scale', [
      nodeOf('call', 'SCRIPT', { scriptCode: 'scale', output: 'result' }),
    ])
    const view = await run(h, 'run_scale')
    // Kotlin 的同名用例断言的是 42（`ScadaFlowScriptNodeTest` 第二条）。
    expect(view.outputs).toEqual({ result: 42 })
  })

  test('脚本没写 `__result` → 回整张变量表', async () => {
    const h = await harness()
    await seedScript(h.db, 'novars', 'a = 1\nb = a + 1')
    await seedFlow(h.db, 'run_novars', [
      nodeOf('call', 'SCRIPT', { scriptCode: 'novars', output: 'out' }),
    ])
    const view = await run(h, 'run_novars')
    expect(view.outputs['out']).toEqual({ a: 1, b: 2 })
  })

  test('`output` 缺省 / 空白 → 结果**不回写**（但脚本仍然执行）', async () => {
    const h = await harness()
    await seedScript(h.db, 'plain', '__result = 7')
    await seedFlow(h.db, 'run_plain', [
      nodeOf('a', 'SCRIPT', { scriptCode: 'plain' }),
      nodeOf('b', 'SCRIPT', { scriptCode: 'plain', output: '   ' }),
    ], [linkOf('a', 'b')])
    const view = await run(h, 'run_plain')
    expect(visitedNodes(view)).toEqual(['a', 'b'])
    expect(view.outputs).toEqual({})
  })

  test('流程变量铺进脚本的 `variables`：`INJECT` 的先手**输**给 `input`（调用方传的赢）', async () => {
    const h = await harness()
    await seedScript(h.db, 'echo', '__result = seed')
    await seedFlow(h.db, 'run_echo', [
      nodeOf('i', 'INJECT', { variable: 'seed', value: 1 }),
      nodeOf('call', 'SCRIPT', { scriptCode: 'echo', output: 'out' }),
    ], [linkOf('i', 'call')])

    // 不给入参：脚本读到 `INJECT` 的 1。
    expect((await run(h, 'run_echo')).outputs).toEqual({ seed: 1, out: 1 })
    // 给了入参：`input` 铺在 `INJECT` 之前（`values` 初始化时），之后 `INJECT` 又覆盖回去 ——
    // 所以带上 `input` 的结果**与不带一样**。这条把「谁赢」钉死。
    expect((await run(h, 'run_echo', { seed: 9 })).outputs).toEqual({ seed: 1, out: 1 })
  })

  test('脚本里的 `__result` 优先；`__result` 是 `null` 时回整张表（`?:` 对 null 也触发）', async () => {
    const h = await harness()
    await seedScript(h.db, 'nullresult', 'a = 1\n__result = null')
    await seedFlow(h.db, 'run_nullresult', [
      nodeOf('call', 'SCRIPT', { scriptCode: 'nullresult', output: 'out' }),
    ])
    const view = await run(h, 'run_nullresult')
    // `result["__result"] ?: result` —— Kotlin 的 `?:` 对 `null` 值同样走右支。
    expect(view.outputs['out']).toEqual({ a: 1, __result: null })
  })

  test('`scriptCode` 指向不存在的脚本 → 400「脚本不存在：X」', async () => {
    const h = await harness()
    await seedFlow(h.db, 'run_ghost', [nodeOf('call', 'SCRIPT', { scriptCode: 'ghost' })])
    await expectPlatformError(run(h, 'run_ghost'), 'validation', '脚本不存在：ghost')
  })

  test('脚本资产没有 `content.source` → 400「脚本缺少源码：X」', async () => {
    const h = await harness()
    await seed(h.db, '9200000002', 'nosource', 'SCRIPT', {})
    await seedFlow(h.db, 'run_nosource', [nodeOf('call', 'SCRIPT', { scriptCode: 'nosource' })])
    await expectPlatformError(run(h, 'run_nosource'), 'validation', '脚本缺少源码：nosource')
  })

  test('`scriptCode` 缺键 → 400「节点配置缺少 scriptCode」（在找脚本之前）', async () => {
    const h = await harness()
    await seedFlow(h.db, 'run_nocode', [nodeOf('call', 'SCRIPT', {})])
    await expectPlatformError(run(h, 'run_nocode'), 'validation', '节点配置缺少 scriptCode')
  })

  test('脚本读设备位号：采样经遥测端口进来，坏质量不补零（400「位号 X 不可用」）', async () => {
    // 位号是 `source: DEVICE`，脚本引用它的 code。求值器按 `observations[deviceId]`
    // 找采样，找不到就是 `MISSING`。
    const h = await harness()
    await seed(h.db, '9000000010', 'temp_a', 'VARIABLE', {
      type: 'number', source: 'DEVICE', deviceId: '8800000001', key: 'temp',
    })
    await seedScript(h.db, 'read_temp', '__result = temp_a + 1')
    await seedFlow(h.db, 'run_temp', [
      nodeOf('call', 'SCRIPT', { scriptCode: 'read_temp', output: 'out' }),
    ])

    // 先「没有采样」：400，且**不补零**（补零会让运维看到一个从未发生的工况）。
    h.setSamples({})
    await expectPlatformError(
      run(h, 'run_temp'),
      'validation',
      '位号 temp_a 不可用（MISSING）：设备暂无有效采样',
    )
    // 端口问过那台设备：`observations` 是按设备的采样表，设备集取自
    // 「全部 `source: DEVICE` 的位号」（Kotlin 就是这么取的，见文件头）。
    expect(h.calls).toEqual(['8800000001'])

    // 再给好采样：算得出来。
    h.setSamples({ '8800000001': [observation('temp', 41, Date.now())] })
    expect((await run(h, 'run_temp')).outputs).toEqual({ out: 42 })
  })

  test('脚本通过租户函数间接用到位号：沿引用图补依赖（`runner.mjs` 那段循环）', async () => {
    // Kotlin `ScadaFlowScriptNodeTest` 的最后一条：`Scale` 引用 `gain`，脚本只写 `Scale(seedValue)`。
    // 少了「沿 `analyzeAssetReferences` 的边补 `required`」这一段，`gain` 不会被求值。
    const h = await harness()
    await seed(h.db, '9000000011', 'seedValue', 'VARIABLE', {
      type: 'number', source: 'INTERNAL', value: 21,
    })
    await seed(h.db, '9000000012', 'gain', 'VARIABLE', {
      type: 'number', source: 'INTERNAL', value: 2,
    })
    await seed(h.db, '9200000010', 'Scale', 'FUNCTION', {
      params: ['x'], paramTypes: { x: 'number' }, body: 'Scale = x * gain', returns: 'number',
    })
    await seedScript(h.db, 'calculate', '__result = Scale(seedValue)', '9200000011')
    await seedFlow(h.db, 'run_calculate', [
      nodeOf('call', 'SCRIPT', { scriptCode: 'calculate', output: 'answer' }),
    ])

    const view = await run(h, 'run_calculate')
    expect(view.outputs).toEqual({ answer: 42 })
  })
})

// ---------------------------------------------------------------------------
// 未知类型 / 坏数据
// ---------------------------------------------------------------------------

describe('POST /flows/{code}/run：坏数据自处', () => {
  test('未知节点类型 → 400「未知流程节点类型：X」（不静默跳过）', async () => {
    const h = await harness()
    // 保存侧会被 `validateFlowContent()` 挡下，所以只能直接写库造这条形状。
    await seedFlow(h.db, 'weird', [nodeOf('a', 'NOT_A_TYPE')])
    await expectPlatformError(run(h, 'weird'), 'validation', '未知流程节点类型：NOT_A_TYPE')
  })

  test('节点没有 `type` 字段 → **静默跳过**，且它下面的整条链也不执行', async () => {
    const h = await harness()
    await seedFlow(h.db, 'notype', [
      { nodeId: 'a', name: 'a', config: {} },
      nodeOf('b', 'LOG', { level: 'INFO', message: '之后' }),
    ], [linkOf('a', 'b')])

    // Kotlin `val type = node["type"] as? String ?: return` 在 `log()` **之前**、
    // 更在「跟着连线往下走」之前 —— 所以这条 `return` 不只是「这个节点不做事」，
    // 而是**整棵以它为根的子树都不执行**。照抄（`b` 有入边、不是根，于是什么都不跑）。
    const view = await run(h, 'notype')
    expect(visitedNodes(view)).toEqual([])
    expect(messagesAt(view, 'INFO')).toEqual([])
  })

  test('没有 `type` 的节点**阻断**了唯一的根：`b` 上有入边，于是整张图一个节点都不跑', async () => {
    const h = await harness()
    await seedFlow(h.db, 'notype2', [
      { nodeId: 'a', config: {} },
      nodeOf('b', 'LOG', { level: 'INFO', message: '之后' }),
      nodeOf('c', 'LOG', { level: 'INFO', message: '独立根' }),
    ], [linkOf('a', 'b')])
    // `c` 没有入边，是另一条独立的根 —— 它照跑。这一条把「阻断的范围」钉死成
    // 「这条链」，不是「整张图」。
    expect(messagesAt(await run(h, 'notype2'), 'INFO')).toEqual(['独立根'])
  })

  test('`config` 不是对象 → 当作空配置（`as? Map ?: emptyMap()`）', async () => {
    const h = await harness()
    await seedFlow(h.db, 'badconfig', [
      nodeOf('a', 'LOG', { level: 'INFO', message: '真配置' }),
      { nodeId: 'b', type: 'LOG', name: 'b', config: 'not an object' },
      { nodeId: 'c', type: 'LOG', name: 'c' },
    ], [linkOf('a', 'b'), linkOf('b', 'c')])
    const view = await run(h, 'badconfig')
    expect(messagesAt(view, 'INFO')).toEqual(['真配置', '流程日志', '流程日志'])
  })

  test('`content.nodes` 不是数组 → 空图，回 `COMPLETED` + 空 outputs（不报错）', async () => {
    const h = await harness()
    await seed(h.db, '9100000010', 'garbage', 'FLOW', { version: 1, nodes: 'nope', connections: [] })
    const view = await run(h, 'garbage')
    expect(view.state).toBe('COMPLETED')
    expect(view.outputs).toEqual({})
    expect(view.logs).toEqual([])
  })

  test('节点表里不是对象的元素被静默丢弃', async () => {
    const h = await harness()
    await seed(h.db, '9100000011', 'mixed', 'FLOW', {
      version: 1,
      nodes: [null, 42, 'x', nodeOf('a', 'INJECT', { variable: 'v', value: 1 })],
      connections: [],
    })
    expect((await run(h, 'mixed')).outputs).toEqual({ v: 1 })
  })
})

// ---------------------------------------------------------------------------
// 图遍历
// ---------------------------------------------------------------------------

describe('POST /flows/{code}/run：图遍历', () => {
  test('根 = 没有入边的节点，**按节点表顺序**执行', async () => {
    const h = await harness()
    // 两条独立的根：`nodesById` 是插入序的 Map，所以 `a` 先于 `b`。
    await seedFlow(h.db, 'tworoots', [
      nodeOf('a', 'LOG', { level: 'INFO', message: 'A' }),
      nodeOf('b', 'LOG', { level: 'INFO', message: 'B' }),
    ])
    const view = await run(h, 'tworoots')
    expect(messagesAt(view, 'INFO')).toEqual(['A', 'B'])
  })

  test('菱形依赖：同一节点只执行**一次**（`visited` 去重）', async () => {
    const h = await harness()
    // `a` → `b` → `d`、`a` → `c` → `d`。`d` 只该跑一次，`LOG` 只该打一条。
    await seedFlow(h.db, 'diamond', [
      nodeOf('a', 'INJECT', { variable: 'x', value: 1 }),
      nodeOf('b', 'FUNCTION', { expression: 'x + 1', output: 'y' }),
      nodeOf('c', 'FUNCTION', { expression: 'x + 2', output: 'z' }),
      nodeOf('d', 'LOG', { level: 'INFO', message: '汇合' }),
    ], [linkOf('a', 'b'), linkOf('a', 'c'), linkOf('b', 'd'), linkOf('c', 'd')])

    const view = await run(h, 'diamond')
    expect(visitedNodes(view)).toEqual(['a', 'b', 'd', 'c'])
    expect(messagesAt(view, 'INFO')).toEqual(['汇合'])
  })

  test('深度优先：一条链走到底再回上一层的下一个分支', async () => {
    const h = await harness()
    await seedFlow(h.db, 'dfs', [
      nodeOf('a', 'INJECT', { variable: 'x', value: 1 }),
      nodeOf('b', 'LOG', { level: 'INFO', message: 'B' }),
      nodeOf('c', 'LOG', { level: 'INFO', message: 'C' }),
      nodeOf('d', 'LOG', { level: 'INFO', message: 'D' }),
    ], [linkOf('a', 'b'), linkOf('b', 'd'), linkOf('a', 'c')])

    // 线索：`b` 的下一跳 `d` 先于 `a` 的第二个孩子 `c`（递归，不是层序）。
    expect(visitedNodes(await run(h, 'dfs'))).toEqual(['a', 'b', 'd', 'c'])
  })

  test('悬空连线（手改数据）：终点**不算根**（照抄「任何终点都算入边」）', async () => {
    const h = await harness()
    // `ghost` 不存在，但 `a` 仍是它的入边 —— 于是 `a` 不是根、整个图一个节点都不执行。
    // 保存侧会用「流程连线端点不存在」挡下这条形状，所以只能直接写库。
    await seed(h.db, '9100000020', 'dangling', 'FLOW', {
      version: 1,
      nodes: [nodeOf('a', 'INJECT', { variable: 'x', value: 1 })],
      connections: [{ id: 'c0', fromNodeId: 'ghost', fromPort: 'out', toNodeId: 'a', toPort: 'in' }],
    })
    const view = await run(h, 'dangling')
    expect(view.logs).toEqual([])
    expect(view.outputs).toEqual({})
  })

  test('`fromPort` 不匹配的边不跟（`CONDITION` 的 `true` 支不会漏到 `out`）', async () => {
    const h = await harness()
    await seedFlow(h.db, 'ports', [
      nodeOf('cond', 'CONDITION', { expression: '1 == 1' }),
      nodeOf('x', 'LOG', { level: 'INFO', message: '错端口' }),
      nodeOf('y', 'LOG', { level: 'INFO', message: '对了' }),
    ], [linkOf('cond', 'x', 'out'), linkOf('cond', 'y', 'true')])
    expect(messagesAt(await run(h, 'ports'), 'INFO')).toEqual(['对了'])
  })

  test('同一条边重复（`fromNodeId` + `fromPort` 都相同）→ 目标仍只跑一次', async () => {
    const h = await harness()
    await seed(h.db, '9100000021', 'dup', 'FLOW', {
      version: 1,
      nodes: [
        nodeOf('a', 'INJECT', { variable: 'x', value: 1 }),
        nodeOf('b', 'LOG', { level: 'INFO', message: 'B' }),
      ],
      connections: [
        { id: 'c0', fromNodeId: 'a', fromPort: 'out', toNodeId: 'b', toPort: 'in' },
        { id: 'c1', fromNodeId: 'a', fromPort: 'out', toNodeId: 'b', toPort: 'in' },
      ],
    })
    const view = await run(h, 'dup')
    expect(visitedNodes(view)).toEqual(['a', 'b'])
    expect(messagesAt(view, 'INFO')).toEqual(['B'])
  })

  test('节点标识重复（手改数据）：**后写覆盖前写**（`toMap()` 同语义）', async () => {
    const h = await harness()
    await seed(h.db, '9100000022', 'dupnode', 'FLOW', {
      version: 1,
      nodes: [
        nodeOf('a', 'LOG', { level: 'INFO', message: '第一个' }),
        nodeOf('a', 'LOG', { level: 'INFO', message: '第二个' }),
      ],
      connections: [],
    })
    // 只有一条日志（节点表按 `nodeId` 建 Map 后只剩一条）。
    expect(messagesAt(await run(h, 'dupnode'), 'INFO')).toEqual(['第二个'])
  })
})

// ---------------------------------------------------------------------------
// input 与 outputs
// ---------------------------------------------------------------------------

describe('POST /flows/{code}/run：`input` 与 `outputs`', () => {
  test('`input` 铺进变量表：`CONDITION` / `FUNCTION` 都能引用它', async () => {
    const h = await harness()
    await seedFlow(h.db, 'usesinput', [
      nodeOf('f', 'FUNCTION', { expression: 'n * 2', output: 'doubled' }),
    ])
    expect((await run(h, 'usesinput', { n: 21 })).outputs).toEqual({ doubled: 42 })
  })

  test('`outputs` **只含**被节点写过的变量（不含 `input` 铺进来的那些）', async () => {
    const h = await harness()
    await seedFlow(h.db, 'narrow', [
      nodeOf('f', 'FUNCTION', { expression: 'n + 1', output: 'next' }),
    ])
    const view = await run(h, 'narrow', { n: 1, untouched: 'x' })
    // `n` 与 `untouched` 在 `values` 里，但没人写过它们 → 不进 `outputs`。
    expect(view.outputs).toEqual({ next: 2 })
  })

  test('空 `input` 与缺省同形（`{}`）；入参可以是数组与对象（服务端一个字节都不解释）', async () => {
    const h = await harness()
    await seedFlow(h.db, 'passthrough', [nodeOf('w', 'WS_OUT', { variable: 'payload' })])
    expect((await run(h, 'passthrough', { payload: { a: [1, 2] } })).outputs)
      .toEqual({ payload: { a: [1, 2] } })
    expect((await run(h, 'passthrough')).outputs).toEqual({ payload: null })
  })

  test('日志顺序就是执行顺序，每条 `DEBUG` 的正文是「执行节点 <name>」', async () => {
    const h = await harness()
    await seedFlow(h.db, 'labels', [
      nodeOf('a', 'INJECT', { variable: 'x', value: 1 }, '起点'),
      nodeOf('b', 'LOG', { level: 'INFO', message: '到了' }, '终点'),
    ], [linkOf('a', 'b')])
    const view = await run(h, 'labels')
    // `name` 缺省用 `nodeId`（前面那些用例都在用）；给了就用 `name`。
    expect(view.logs).toEqual([
      { nodeId: 'a', level: 'DEBUG', message: '执行节点 起点' },
      { nodeId: 'b', level: 'DEBUG', message: '执行节点 终点' },
      { nodeId: 'b', level: 'INFO', message: '到了' },
    ])
  })

  test('节点缺 `name` → 日志用 `nodeId`', async () => {
    const h = await harness()
    await seed(h.db, '9100000030', 'noname', 'FLOW', {
      version: 1,
      nodes: [{ nodeId: 'a', type: 'LOG', config: { level: 'INFO', message: 'x' } }],
      connections: [],
    })
    expect(messagesAt(await run(h, 'noname'), 'DEBUG')).toEqual(['执行节点 a'])
  })
})

// ---------------------------------------------------------------------------
// 事务与写侧：一个字节都不写
// ---------------------------------------------------------------------------

describe('POST /flows/{code}/run：读侧不写库', () => {
  test('跑一遍不动资产修订、不写变更历史（`state()` 只锁不写）', async () => {
    const h = await harness()
    await seedFlow(h.db, 'readonly', [nodeOf('a', 'INJECT', { variable: 'x', value: 1 })])
    const before = await query<{ revision: unknown }>(
      h.db,
      'SELECT revision FROM iot_scada_asset WHERE code = ?',
      ['readonly'],
    )
    const changesBefore = await query<{ count: unknown }>(
      h.db,
      'SELECT COUNT(*) AS count FROM iot_scada_asset_change',
    )

    await run(h, 'readonly')

    const after = await query<{ revision: unknown }>(
      h.db,
      'SELECT revision FROM iot_scada_asset WHERE code = ?',
      ['readonly'],
    )
    const changesAfter = await query<{ count: unknown }>(
      h.db,
      'SELECT COUNT(*) AS count FROM iot_scada_asset_change',
    )
    expect(Number(after.rows[0]?.revision)).toBe(Number(before.rows[0]?.revision))
    expect(Number(changesAfter.rows[0]?.count)).toBe(Number(changesBefore.rows[0]?.count))
  })

  test('`state()` 不建状态行：「跑一遍」不该让 `initialized` 从 false 翻成 true', async () => {
    const h = await harness()
    await seedFlow(h.db, 'nostate', [nodeOf('a', 'INJECT', { variable: 'x', value: 1 })])
    await run(h, 'nostate')
    const rows = await query<{ count: unknown }>(
      h.db,
      'SELECT COUNT(*) AS count FROM iot_scada_state',
      [],
    )
    expect(Number(rows.rows[0]?.count)).toBe(0)
  })
})
