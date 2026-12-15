import { afterEach, describe, expect, test } from 'bun:test'
import { Context } from '@deepseek-ai/cordis'
import { InversifyBackend, installServiceResolver } from '@zjarlin/cordis-ext/backend'
import type { Db } from '@zjarlin/tgm-ext/backend'
import { postgresDriver } from '@zjarlin/tgm-ext/postgres'
import { httpContext, isPlatformError, principal, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import {
  ScadaAssetRepository,
  ScadaAssetService,
  ScadaPreviewService,
  TELEMETRY_LATEST,
  type ScadaTelemetryLatest,
} from '../backend/index.ts'
import type { ScadaResourceSave } from '../shared/index.ts'
import {
  insertAsset,
  insertDevice,
  insertState,
  openScadaPostgres,
  openScadaSqlite,
  type ScadaDatabase,
} from './support/database.ts'

/**
 * 节点求值读侧两条（`POST /preview` 与 `POST /control-preview`）的**真 sql.js 库**用例。
 *
 * 这一组守的不是「求值算法」（那是 `@zjarlin/scada-evaluator` 自己的用例在守，
 * 而本包调的是**同一个函数**，不是复刻），而是**求值之前与之后**那些只有这一层
 * 才看得见的东西：
 *
 * | 组 | 少了它会发生什么 |
 * | --- | --- |
 * | 草稿不落库 | 点一次「试算」就在库里多一条资产、多一版历史、推进一次聚合修订 |
 * | 只锁租户、不建状态行 | 试算会给一个从没用过组态的租户建 `iot_scada_state` 行，`initialized` 从 `false` 翻成 `true` |
 * | 参数判据（≤16 项 / 只收标量） | `Infinity` 与 `{}` 走到求值器里得到「运行结果与 number 类型不一致」——那是「算错了」的口气 |
 * | 设备归属（`/preview` 过滤、`/control-preview` 403） | 一条引用了别租户设备的草稿会把试算变成 403，而 Kotlin 那边它是一个 `MISSING` 读数 |
 * | 遥测端口缺席 = `MISSING` 而不是 `0` | 画布上显示一个从未发生过的工况（`GOOD` 的 0），运维据此做判断 |
 * | `inputs` 补 `alarm` | 前端 `reading.alarm === 'NORMAL'` 静默变成 `false`，每个位号都被当成告警 |
 * | `sampledAt` 是有限数 | `JSON.stringify(NaN)` 给 `null`，前端 `now - sampledAt` 变成 `NaN`，「这份值多旧」失效 |
 * | `control-preview` 的 404/400/409 三条 | 「控制逻辑已归档」「图类型没选」「别人先改了」三种修法完全不同 |
 *
 * 遥测端口用**记录式假实现**而不是真 `TelemetryQueryService`：后者的归属校验要
 * 整张 `iot_node` / `iot_aggregate_*` 表，而 `scada-asset` 的夹具只建 `iot_device`
 * 与 `iot_node`（`readDevices()` 那句 JOIN 的两张表）。假实现只回答「问过哪些设备」，
 * 而那正是本层唯一需要证明的东西 —— 求值器本身在它的 28 条用例里已经测过采样形状。
 */

const opened: ScadaDatabase[] = []

afterEach(async () => {
  while (opened.length > 0) {
    await opened.pop()?.dispose()
  }
})

const TENANT = '2002'
const OTHER_TENANT = '2001'
const ENGINEER = ['scada:engineering:access'] as const
const VIEWER: readonly string[] = []

function contextOf(permissions: readonly string[] = ENGINEER, tenantId: string | null = TENANT): HttpContext {
  return httpContext(principal({ userId: 7, tenantId, permissions }))
}

/**
 * 记录式遥测端口：记下每次问的设备，按 `samples` 给采样。
 *
 * 采样形状与 `TelemetryQueryService.latest()` 的返回**逐字同形**
 * （`Observation { id, sampledAt, sample: PropertySample }`）：
 * 求值器在 `assets.mjs:700` 读 `item.sample.key` / `.quality` / `.value` /
 * `.sourceTimeMillis ?? Date.parse(item.sampledAt)`，四处都要对得上。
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
  readonly assets: ScadaAssetService
  readonly previews: ScadaPreviewService
  /** 每次 `latest()` 被问的设备 id（按调用顺序）。 */
  readonly calls: string[]
  /** 换掉采样表（同一个端口对象，所以换的是**它读的那份**数据）。 */
  setSamples(samples: Record<string, readonly unknown[]>): void
  dispose(): Promise<void>
}

/**
 * 一个夹具：真 sql.js 库 + 真服务 + 把遥测端口装进**进程级解析器**。
 *
 * 为什么不用 `root.di.bindInstance(TELEMETRY_LATEST, …)`：`installServiceResolver()`
 * 是 `getServiceOptional()` 唯一读的那个接缝，而 `InversifyBackend` 在 Cordis 上下文里
 * 装的就是它。这里两者都用（容器绑 + 解析器），但**只用解析器读** ——
 * 那正是生产路径（`root.di.bindInstance` 走 `notifyResolverChange` → 解析器能查到）。
 *
 * 返回 `dispose()` 而不是就地 `afterEach` 收：一个用例里可能起两份夹具
 * （「端口缺席」那一组要一份**没有**绑端口的）。
 */
async function harness(options: { readonly telemetry?: boolean } = {}): Promise<Harness> {
  const handle = await openScadaSqlite()
  opened.push(handle)
  const { db } = handle
  const assets = new ScadaAssetService(new ScadaAssetRepository(db))
  const previews = new ScadaPreviewService(assets)
  const root = new Context()
  await root.plugin(InversifyBackend)
  const calls: string[] = []
  let samples: Record<string, readonly unknown[]> = {}
  let release: (() => void) | undefined
  if (options.telemetry !== false) {
    // 容器绑定让解析器查得到（`InversifyBackend` 在 `ctx.effect` 里装了 resolver）。
    root.di.bindInstance(TELEMETRY_LATEST, telemetryOf(calls, {}))
    // 但 `getServiceOptional()` 拿到的是**容器里那个对象**，而它闭包住的是上面那份空表。
    // 所以换数据要换对象 —— 这里用「重新绑定」而不是「改闭包变量」：
    // 重新绑定会 `notifyResolverChange`，而解析器每次都问容器（不是缓存）。
    release = installServiceResolver({
      getAll: <T,>(token: unknown) =>
        (token === TELEMETRY_LATEST
          ? [telemetryOf(calls, samples)]
          : root.di.getAll(token as never)) as T[],
    })
  }
  return {
    db,
    assets,
    previews,
    calls,
    setSamples(next) {
      samples = next
      if (options.telemetry !== false) root.di.bindInstance(TELEMETRY_LATEST, telemetryOf(calls, samples))
    },
    async dispose() {
      release?.()
      await handle.dispose()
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

/** 一份 `ScadaResourceSave`（新建时 `id` 缺省）。 */
function saveOf(
  kind: string,
  code: string,
  content: Record<string, unknown>,
  options: { id?: string; expectedRevision?: string; name?: string } = {},
): ScadaResourceSave {
  return {
    ...(options.id === undefined ? {} : { id: options.id }),
    expectedRevision: options.expectedRevision ?? '0',
    code,
    name: options.name ?? code,
    kind,
    content,
  }
}

/** 一条内部数值位号（`source: INTERNAL` 是 `validateVariableContent` 的第二道判据）。 */
function internalNumber(code: string, value: number): Record<string, unknown> {
  return { type: 'number', source: 'INTERNAL', value }
}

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

// ---------------------------------------------------------------------------
// POST /preview
// ---------------------------------------------------------------------------

describe('POST /preview：变量/函数试算', () => {
  test('草稿试算给出 value/quality/sampledAt，且**一个字节都不写库**', async () => {
    const h = await harness()
    try {
      // 依赖的位号得先在库里，否则求值器回「变量不存在：inlet」。
      await seed(h.db, '9000000000', 'inlet', 'VARIABLE', internalNumber('inlet', 5))
      const before = await h.assets.state(contextOf())
      const view = await h.previews.preview(contextOf(), {
        // 草稿没有 `id`：它是**新建**一条，不覆盖已保存的 `inlet`。
        resource: saveOf('VARIABLE', 'flow_rate', { type: 'number', source: 'EXPRESSION', expression: 'inlet * 2' }),
        arguments: [],
      })
      expect(view.result.value).toBe(10)
      expect(view.result.quality).toBe('GOOD')
      expect(view.result.inputs.map((reading) => reading.code)).toEqual(['inlet'])
      const after = await h.assets.state(contextOf())
      // 资产数与聚合修订都没变 —— 这是「试算不落库」的唯一判据
      // （只断言 `flow_rate` 不在库里是不够的：写坏了也可能换个 code 落进去）。
      expect(after.assets.length).toBe(before.assets.length)
      expect(after.revision).toBe(before.revision)
      expect(after.assets.some((asset) => asset.code === 'flow_rate')).toBe(false)
    } finally {
      await h.dispose()
    }
  })

  test('内部变量（无依赖）试算：`value` 就是内容里的 `value`，quality 是 GOOD', async () => {
    const h = await harness()
    try {
      const view = await h.previews.preview(contextOf(), {
        resource: saveOf('VARIABLE', 'level', internalNumber('level', 42)),
        arguments: [],
      })
      expect(view.result.value).toBe(42)
      expect(view.result.quality).toBe('GOOD')
      // `evaluatedAt` 与 `result.sampledAt` 是同一个时钟：内部变量的采样时刻就是 now。
      expect(view.result.sampledAt).toBe(view.evaluatedAt)
      expect(view.result.inputs).toEqual([])
      // 从没起过组态的租户：`tenantRevision` 是 `'0'`（状态行不存在）。
      expect(view.tenantRevision).toBe('0')
    } finally {
      await h.dispose()
    }
  })

  test('表达式变量读已保存的依赖位号：`inputs` 按依赖顺序带 alarm=NORMAL', async () => {
    const h = await harness()
    try {
      await seed(h.db, '9000000001', 'inlet', 'VARIABLE', internalNumber('inlet', 3))
      await seed(h.db, '9000000002', 'factor', 'VARIABLE', internalNumber('factor', 4))
      const view = await h.previews.preview(contextOf(), {
        resource: saveOf('VARIABLE', 'outlet', {
          type: 'number',
          source: 'EXPRESSION',
          expression: 'inlet * factor',
        }),
        arguments: [],
      })
      expect(view.result.value).toBe(12)
      expect(view.result.quality).toBe('GOOD')
      // 求值器给的 `VariableReading` **没有** alarm（告警由宿主判），
      // 契约要求它恒在，所以这一层必须补 —— 少补一位前端就把每个位号当告警。
      expect(view.result.inputs.map((reading) => reading.code).sort()).toEqual(['factor', 'inlet'])
      for (const reading of view.result.inputs) {
        expect(reading.alarm).toBe('NORMAL')
        expect(reading.quality).toBe('GOOD')
      }
    } finally {
      await h.dispose()
    }
  })

  test('函数试算：`arguments` 按位置映射到 `params`，返回值取**函数名**那个局部变量', async () => {
    const h = await harness()
    try {
      const view = await h.previews.preview(contextOf(), {
        // 函数的返回约定是 VB 式：`函数名 = 结果`（`script.mjs:552` 先 `local[callee] = null`，
        // 执行完读同一个位置）。写成 `__result = …` 会得到
        // 「函数 add_two 返回类型与 number 不一致」—— 那是**求值器的正常拒绝**，
        // 不是这一层的问题，所以这里必须照约定写。
        resource: saveOf('FUNCTION', 'add_two', {
          params: ['a', 'b'],
          returns: 'number',
          body: 'add_two = a + b',
        }),
        arguments: [5, 7],
      })
      expect(view.result.value).toBe(12)
      expect(view.result.quality).toBe('GOOD')
      // 参数被包成 `__preview_N` 临时内部变量，但 `previewResource()` 是在**造它们之前**
      // 算 `inputs` 的（`assets.mjs:797` 早于 `:812`），所以实参不会漏进 `inputs`。
      // 这条断言就是在钉这个顺序：把 `inputs` 改成「所有读数」会让前端把实参也画成位号。
      expect(view.result.inputs).toEqual([])
    } finally {
      await h.dispose()
    }
  })

  test('函数试算引用**已保存**位号：`inputs` 只有那个位号，实参仍然不在里面', async () => {
    const h = await harness()
    try {
      await seed(h.db, '9000000003', 'factor', 'VARIABLE', internalNumber('factor', 3))
      const view = await h.previews.preview(contextOf(), {
        resource: saveOf('FUNCTION', 'add_factor', {
          params: ['a', 'b'],
          returns: 'number',
          body: 'add_factor = a + b + factor',
        }),
        arguments: [5, 7],
      })
      expect(view.result.value).toBe(15)
      expect(view.result.inputs.map((reading) => reading.code)).toEqual(['factor'])
      expect(view.result.inputs[0]?.value).toBe(3)
    } finally {
      await h.dispose()
    }
  })

  test('参数数量与函数定义不一致 → 结果是 BAD，不是抛错（求值器自己 catch）', async () => {
    const h = await harness()
    try {
      const view = await h.previews.preview(contextOf(), {
        resource: saveOf('FUNCTION', 'two_params', { params: ['a', 'b'], returns: 'number', body: 'two_params = a + b' }),
        arguments: [1],
      })
      // `previewResource()` **自己** try/catch：失败回 `{value:null, quality:'BAD', message}`。
      // 这是它与 `controlInputs()` 的关键差异 —— 后者抛，所以 `/control-preview` 会 500。
      expect(view.result.value).toBeNull()
      expect(view.result.quality).toBe('BAD')
      expect(view.result.message).toBe('试算参数数量与函数定义不一致')
      expect(view.result.inputs).toEqual([])
      expect(Number.isFinite(view.result.sampledAt)).toBe(true)
    } finally {
      await h.dispose()
    }
  })

  test('变量试算带参数 → BAD「变量试算不接受函数参数」', async () => {
    const h = await harness()
    try {
      const view = await h.previews.preview(contextOf(), {
        resource: saveOf('VARIABLE', 'level', internalNumber('level', 1)),
        arguments: [9],
      })
      expect(view.result.quality).toBe('BAD')
      expect(view.result.message).toBe('变量试算不接受函数参数')
    } finally {
      await h.dispose()
    }
  })

  test('内容不合法（缺 type）→ 400，且在任何读库之前', async () => {
    const h = await harness()
    try {
      await expectPlatformError(
        h.previews.preview(contextOf(), {
          resource: saveOf('VARIABLE', 'bad', { source: 'INTERNAL', value: 1 }),
          arguments: [],
        }),
        'validation',
        '变量类型应为 number、string 或 boolean',
      )
    } finally {
      await h.dispose()
    }
  })

  test('标识非法 → 400「资产标识需使用字母…」（validateHeader 先于内容校验）', async () => {
    const h = await harness()
    try {
      await expectPlatformError(
        h.previews.preview(contextOf(), {
          resource: saveOf('VARIABLE', '1-bad', internalNumber('1-bad', 1)),
          arguments: [],
        }),
        'validation',
        '资产标识需使用字母、数字和下划线，且不能使用保留名称',
      )
    } finally {
      await h.dispose()
    }
  })

  test('参数超过 16 项 / 非标量 / Infinity 都回同一句 400', async () => {
    const h = await harness()
    try {
      const resource = saveOf('VARIABLE', 'level', internalNumber('level', 1))
      // 17 项
      await expectPlatformError(
        h.previews.preview(contextOf(), { resource, arguments: Array.from({ length: 17 }, (_, i) => i) }),
        'validation',
        '试算参数最多 16 项，仅接受数值、文本或布尔值',
      )
      // `Infinity`：JSON 里表达不出来，但 `arguments` 是 unknown[]，能塞进来。
      await expectPlatformError(
        h.previews.preview(contextOf(), { resource, arguments: [Number.POSITIVE_INFINITY] }),
        'validation',
        '试算参数最多 16 项，仅接受数值、文本或布尔值',
      )
      // 容器 / null
      for (const bad of [{}, null, [] as unknown]) {
        await expectPlatformError(
          h.previews.preview(contextOf(), { resource, arguments: [bad] }),
          'validation',
          '试算参数最多 16 项，仅接受数值、文本或布尔值',
        )
      }
      // 长文本（> 16384）
      await expectPlatformError(
        h.previews.preview(contextOf(), { resource, arguments: ['x'.repeat(16385)] }),
        'validation',
        '试算参数最多 16 项，仅接受数值、文本或布尔值',
      )
      // 恰好 16 项 + 16384 字符放行（边界，且它会在求值器里因为「变量不接受参数」而 BAD）。
      const ok = await h.previews.preview(contextOf(), {
        resource,
        arguments: [...Array.from({ length: 15 }, (_, i) => i), 'x'.repeat(16384)],
      })
      expect(ok.result.quality).toBe('BAD')
      expect(ok.result.message).toBe('变量试算不接受函数参数')
    } finally {
      await h.dispose()
    }
  })

  test('缺租户 → 403「资产需要明确的租户上下文」；无工程权限 → 403「需要工程权限」', async () => {
    const h = await harness()
    try {
      await expectPlatformError(
        h.previews.preview(contextOf(ENGINEER, null), {
          resource: saveOf('VARIABLE', 'level', internalNumber('level', 1)),
          arguments: [],
        }),
        'authorization',
        '资产需要明确的租户上下文',
      )
      await expectPlatformError(
        h.previews.preview(contextOf(VIEWER), {
          resource: saveOf('VARIABLE', 'level', internalNumber('level', 1)),
          arguments: [],
        }),
        'authorization',
        '需要工程权限',
      )
    } finally {
      await h.dispose()
    }
  })

  test('带 id 但库里没有这一行 → 404；修订对不上 → 409', async () => {
    const h = await harness()
    try {
      await expectPlatformError(
        h.previews.preview(contextOf(), {
          resource: saveOf('VARIABLE', 'ghost', internalNumber('ghost', 1), { id: '9000009404' }),
          arguments: [],
        }),
        'notFound',
        '资产不存在或不属于当前租户',
      )
      await seed(h.db, '9000009405', 'level', 'VARIABLE', internalNumber('level', 1), { revision: 3 })
      await expectPlatformError(
        h.previews.preview(contextOf(), {
          resource: saveOf('VARIABLE', 'level', internalNumber('level', 2), { id: '9000009405', expectedRevision: '2' }),
          arguments: [],
        }),
        'conflict',
        '资产已被其他成员修改，请保留草稿并重新加载',
      )
    } finally {
      await h.dispose()
    }
  })

  test('同标识已被别的资产占用 → 409（validateIdentity 的第四条）', async () => {
    const h = await harness()
    try {
      await seed(h.db, '9000009406', 'level', 'VARIABLE', internalNumber('level', 1))
      await expectPlatformError(
        h.previews.preview(contextOf(), {
          resource: saveOf('VARIABLE', 'level', internalNumber('level', 2)),
          arguments: [],
        }),
        'conflict',
        '变量或函数标识已存在',
      )
    } finally {
      await h.dispose()
    }
  })

  test('新建试算**不**给租户建 `iot_scada_state` 行（initialized 仍是 false）', async () => {
    const h = await harness()
    try {
      const before = await h.assets.state(contextOf())
      expect(before.initialized).toBe(false)
      await h.previews.preview(contextOf(), {
        resource: saveOf('VARIABLE', 'level', internalNumber('level', 1)),
        arguments: [],
      })
      const after = await h.assets.state(contextOf())
      // 这条是 `previewState()` 用 `lockAggregate` 而**不用** `lockedState()` 的全部理由：
      // `lockedState()` 里那句 `ensureStateRow()` 会把 initialized 从 false 翻成 true，
      // 而「这个租户有没有开始用组态」的唯一判据就是这一位。
      expect(after.initialized).toBe(false)
      expect(after.revision).toBe('0')
    } finally {
      await h.dispose()
    }
  })
})

describe('POST /preview：设备采样与遥测端口', () => {
  test('同一试算服务随遥测提供者装卸切换，不沿用旧采样', async () => {
    const h = await harness({ telemetry: false })
    const root = new Context()
    const di = await root.plugin(InversifyBackend)
    const mount = (value: number) => root.plugin({
      name: 'test/telemetry',
      inject: ['di'],
      apply(ctx: Context) {
        const service = telemetryOf(h.calls, { '500000002': [observation('ph', value, Date.now())] })
        ctx.di.bindInstance(TELEMETRY_LATEST, service)
      },
    })
    const read = async () => (await h.previews.preview(contextOf(), {
      resource: saveOf('VARIABLE', 'ph_copy', { type: 'number', source: 'EXPRESSION', expression: 'ph' }),
      arguments: [],
    })).result
    try {
      await insertDevice(h.db, { id: 500000002, tenantId: TENANT })
      await seed(h.db, '9000009502', 'ph', 'VARIABLE', {
        type: 'number', source: 'DEVICE', deviceId: '500000002', key: 'ph',
      })
      expect(await read()).toMatchObject({ quality: 'MISSING', value: null })
      const first = await mount(7.2)
      expect((await read()).value).toBe(7.2)
      await first.dispose()
      expect(await read()).toMatchObject({ quality: 'MISSING', value: null })
      const next = await mount(7.5)
      expect((await read()).value).toBe(7.5)
      await next.dispose()
      expect(h.calls).toEqual(['500000002', '500000002'])
    } finally {
      await di.dispose()
      await h.dispose()
    }
  })

  test('没绑遥测端口（浏览器内嵌后端形态）：设备变量回 MISSING，**绝不补零**', async () => {
    const h = await harness({ telemetry: false })
    try {
      await insertDevice(h.db, { id: 500000001, tenantId: TENANT })
      await seed(h.db, '9000009501', 'ph', 'VARIABLE', {
        type: 'number',
        source: 'DEVICE',
        deviceId: '500000001',
        key: 'ph',
      })
      const view = await h.previews.preview(contextOf(), {
        resource: saveOf('VARIABLE', 'ph_copy', {
          type: 'number',
          source: 'EXPRESSION',
          expression: 'ph',
        }),
        arguments: [],
      })
      // 关键判据：`value` 是 **null** 而不是 0，`quality` 是 MISSING 而不是 GOOD。
      // 补零会让画布显示一个从未发生过的工况，而运维据此做判断。
      expect(view.result.value).toBeNull()
      expect(view.result.quality).toBe('MISSING')
      expect(view.result.message).toContain('ph')
    } finally {
      await h.dispose()
    }
  })

  test('端口在：按 `deviceId` 问一次，采样进 observations', async () => {
    const h = await harness()
    try {
      const now = Date.now()
      await insertDevice(h.db, { id: 500000002, tenantId: TENANT })
      await seed(h.db, '9000009502', 'ph', 'VARIABLE', {
        type: 'number',
        source: 'DEVICE',
        deviceId: '500000002',
        key: 'ph',
      })
      h.setSamples({ '500000002': [observation('ph', 7.2, now)] })
      const view = await h.previews.preview(contextOf(), {
        resource: saveOf('VARIABLE', 'ph_copy', { type: 'number', source: 'EXPRESSION', expression: 'ph' }),
        arguments: [],
      })
      expect(view.result.value).toBe(7.2)
      // 只问一次（草稿是 EXPRESSION，不带 DEVICE，所以设备集只有已保存的那条位号）。
      expect(h.calls).toEqual(['500000002'])
    } finally {
      await h.dispose()
    }
  })

  test('引用**别的租户**的设备：`/preview` 过滤掉而不是 403（与 Kotlin 的 MISSING 同形）', async () => {
    const h = await harness()
    try {
      // 设备属于另一个租户 —— `readDevices()` 那句 JOIN 的租户条件会让它不在 `devices` 里。
      await insertDevice(h.db, { id: 500000003, tenantId: OTHER_TENANT })
      await seed(h.db, '9000009503', 'ph', 'VARIABLE', {
        type: 'number',
        source: 'DEVICE',
        deviceId: '500000003',
        key: 'ph',
      })
      const view = await h.previews.preview(contextOf(), {
        resource: saveOf('VARIABLE', 'ph_copy', { type: 'number', source: 'EXPRESSION', expression: 'ph' }),
        arguments: [],
      })
      // 两台设备都不过滤的话，`telemetry.latest()` 会对别租户设备回 403，
      // 于是「试算」变成一句「你没权限」—— 而用户该看到的是「这台设备没有采样」。
      expect(view.result.quality).toBe('MISSING')
      expect(view.result.value).toBeNull()
      // 一台设备都没问（过滤发生在取采样之前）。
      expect(h.calls).toEqual([])
    } finally {
      await h.dispose()
    }
  })

  test('草稿自己绑**本租户**设备：它也进设备集（草稿替换同 id 的已保存版本）', async () => {
    const h = await harness()
    try {
      const now = Date.now()
      await insertDevice(h.db, { id: 500000004, tenantId: TENANT })
      h.setSamples({ '500000004': [observation('ph', 6.5, now)] })
      const view = await h.previews.preview(contextOf(), {
        resource: saveOf('VARIABLE', 'ph_new', {
          type: 'number',
          source: 'DEVICE',
          deviceId: '500000004',
          key: 'ph',
        }),
        arguments: [],
      })
      expect(view.result.value).toBe(6.5)
      expect(view.result.quality).toBe('GOOD')
      expect(h.calls).toEqual(['500000004'])
    } finally {
      await h.dispose()
    }
  })

  test('`deviceId` 不是本租户设备 → 400「设备变量需要有效的设备标识」/ 403', async () => {
    const h = await harness()
    try {
      // 非 int64 文本：`requireDeviceOf()` 的 400（Kotlin 同一句）。
      await expectPlatformError(
        h.previews.preview(contextOf(), {
          resource: saveOf('VARIABLE', 'bad_dev', {
            type: 'number',
            source: 'DEVICE',
            deviceId: 'abc',
            key: 'ph',
          }),
          arguments: [],
        }),
        'validation',
        '设备变量需要有效的设备标识',
      )
      // 形状对但不在本租户：403。
      await expectPlatformError(
        h.previews.preview(contextOf(), {
          resource: saveOf('VARIABLE', 'bad_dev2', {
            type: 'number',
            source: 'DEVICE',
            deviceId: '999999',
            key: 'ph',
          }),
          arguments: [],
        }),
        'authorization',
        '变量只能引用当前租户内的设备',
      )
    } finally {
      await h.dispose()
    }
  })
})

// ---------------------------------------------------------------------------
// POST /control-preview
// ---------------------------------------------------------------------------

/** 一份最小的 FBD 文档（一条 `AND` 块，两个输入来自标签）。 */
function fbdContent(): Record<string, unknown> {
  return {
    version: 1,
    fbd: {
      tags: [
        { key: 'a', value: '1' },
        { key: 'b', value: '0' },
      ],
      blocks: [{ id: 'and1', type: 'AND', inputs: { a: '#a', b: '#b' } }],
    },
    sfc: { tags: [], steps: [], transitions: [] },
  }
}

describe('POST /control-preview：FBD/SFC 试算', () => {
  test('FBD 常量标签：`value` 是 `{ outputs, state }`，quality 是 GOOD', async () => {
    const h = await harness()
    try {
      await seed(h.db, '9000009601', 'logic_a', 'CONTROL_LOGIC', fbdContent())
      const view = await h.previews.control(contextOf(), {
        assetId: '9000009601',
        expectedRevision: '1',
        mode: 'fbd',
        singleStep: false,
      })
      expect(view.result.quality).toBe('GOOD')
      // `evaluateFbd()` 的返回就是 `{ outputs, state }`（`control-logic.mjs:463`）。
      const value = view.result.value as { readonly outputs: Record<string, Record<string, unknown>> }
      expect(value.outputs['and1']?.['Q']).toBe(false)
      // 常量标签不绑定位号，所以没有 inputs。
      expect(view.result.inputs).toEqual([])
    } finally {
      await h.dispose()
    }
  })

  test('SFC 从初始步起步并走完本周期可走的转换：`active` / `fired` / `since` 原样透出', async () => {
    const h = await harness()
    try {
      await seed(h.db, '9000009602', 'logic_sfc', 'CONTROL_LOGIC', {
        version: 1,
        fbd: { tags: [], blocks: [] },
        sfc: {
          tags: [],
          steps: [
            { id: 's1', name: '初始', type: 'INITIAL' },
            { id: 's2', name: '第二步', type: 'NORMAL' },
          ],
          transitions: [{ id: 't1', from: 's1', to: 's2', condition: 'true' }],
        },
      })
      const view = await h.previews.control(contextOf(), {
        assetId: '9000009602',
        expectedRevision: '1',
        mode: 'sfc',
        singleStep: false,
      })
      expect(view.result.quality).toBe('GOOD')
      const value = view.result.value as {
        readonly active?: readonly string[]
        readonly fired?: readonly { readonly id?: string; readonly to?: string | null }[]
        readonly since?: Record<string, number>
      }
      // 「空图」不是「不推进」：`advanceSfc()` 没有 state 时先从 INITIAL 起，
      // 再按 `maxSteps`（默认 64）把本周期能走的转换全部走完 —— 这里 `t1` 的条件是
      // 字面量 `true`，所以同一拍就落到 `s2`，`s1` 已经不在了。
      // 断言「`s1` 还活着」会把「求值器真的推进了」这件事测反。
      expect(value.active).toEqual(['s2'])
      expect(value.fired?.map((fired) => fired.id)).toEqual(['t1'])
      expect(value.fired?.[0]?.to).toBe('s2')
      // `since` 里 `s1` **还在**：`advanceSfc()` 的清理循环（`control-logic.mjs:591`）
      // 跑在推进之前，所以本拍内离开的步会留一条计时。这不是本层能改的
      // （那支函数与 Kotlin 跑的是同一份 `scada-runtime/control-logic.mjs`），
      // 钉在这里是为了让「同一拍的 `since` 比 `active` 多几项」这件事有据可查 ——
      // 下一次动它的人会看见这条断言，而不是以为自己在修一个 bug。
      expect(Object.keys(value.since ?? {}).sort()).toEqual(['s1', 's2'])
      expect(value.since?.['s1']).toBe(view.evaluatedAt)
      // 常量标签不绑定位号，所以没有 inputs。
      expect(view.result.inputs).toEqual([])
    } finally {
      await h.dispose()
    }
  })

  test('`mode` 不在 {fbd, sfc} → 400「请选择功能块图或顺序功能图」（连库都不读）', async () => {
    const h = await harness()
    try {
      for (const mode of ['FBD', 'bad', '']) {
        await expectPlatformError(
          h.previews.control(contextOf(), {
            assetId: '9000009603',
            expectedRevision: '0',
            mode,
            singleStep: false,
          }),
          'validation',
          '请选择功能块图或顺序功能图',
        )
      }
    } finally {
      await h.dispose()
    }
  })

  test('控制逻辑不存在 / 已归档 / 不是 CONTROL_LOGIC → 404「控制逻辑不存在或已归档」', async () => {
    const h = await harness()
    try {
      // 不存在
      await expectPlatformError(
        h.previews.control(contextOf(), { assetId: '9000009604', expectedRevision: '0', mode: 'fbd', singleStep: false }),
        'notFound',
        '控制逻辑不存在或已归档',
      )
      // 存在但是 VARIABLE（kind 不符）
      await seed(h.db, '9000009605', 'not_logic', 'VARIABLE', internalNumber('not_logic', 1))
      await expectPlatformError(
        h.previews.control(contextOf(), { assetId: '9000009605', expectedRevision: '1', mode: 'fbd', singleStep: false }),
        'notFound',
        '控制逻辑不存在或已归档',
      )
      // 归档行
      await insertAsset(h.db, {
        id: '9000009606',
        tenantId: TENANT,
        code: 'gone',
        name: 'gone',
        kind: 'CONTROL_LOGIC',
        content: fbdContent(),
        deleted: 1,
      })
      await expectPlatformError(
        h.previews.control(contextOf(), { assetId: '9000009606', expectedRevision: '1', mode: 'fbd', singleStep: false }),
        'notFound',
        '控制逻辑不存在或已归档',
      )
    } finally {
      await h.dispose()
    }
  })

  test('修订对不上 → 409（与 `PUT /resource` 同一句）', async () => {
    const h = await harness()
    try {
      await seed(h.db, '9000009607', 'logic_b', 'CONTROL_LOGIC', fbdContent(), { revision: 4 })
      await expectPlatformError(
        h.previews.control(contextOf(), { assetId: '9000009607', expectedRevision: '3', mode: 'fbd', singleStep: false }),
        'conflict',
        '资产已被其他成员修改，请保留草稿并重新加载',
      )
    } finally {
      await h.dispose()
    }
  })

  test('控制逻辑引用了**本租户外**的设备 → 403「控制逻辑引用了当前租户外的设备」', async () => {
    const h = await harness()
    try {
      // 位号绑别的租户的设备，标签绑到那个位号上。
      await insertDevice(h.db, { id: 500000010, tenantId: OTHER_TENANT })
      await seed(h.db, '9000009608', 'ph', 'VARIABLE', {
        type: 'number',
        source: 'DEVICE',
        deviceId: '500000010',
        key: 'ph',
      })
      await seed(h.db, '9000009609', 'logic_c', 'CONTROL_LOGIC', {
        version: 1,
        fbd: {
          tags: [{ key: 'a', value: '0', variableId: '9000009608' }],
          blocks: [{ id: 'move1', type: 'MOVE', inputs: { a: '#a' } }],
        },
        sfc: { tags: [], steps: [], transitions: [] },
      })
      await expectPlatformError(
        h.previews.control(contextOf(), { assetId: '9000009609', expectedRevision: '1', mode: 'fbd', singleStep: false }),
        'authorization',
        '控制逻辑引用了当前租户外的设备',
      )
    } finally {
      await h.dispose()
    }
  })

  test('文档写坏（标签绑了不存在的变量 id）→ 求值器抛，**不**被吞成 BAD', async () => {
    const h = await harness()
    try {
      await seed(h.db, '9000009610', 'logic_d', 'CONTROL_LOGIC', {
        version: 1,
        fbd: {
          tags: [{ key: 'a', value: '0', variableId: 'ghost_var' }],
          blocks: [{ id: 'move1', type: 'MOVE', inputs: { a: '#a' } }],
        },
        sfc: { tags: [], steps: [], transitions: [] },
      })
      let thrown: unknown = null
      try {
        await h.previews.control(contextOf(), {
          assetId: '9000009610',
          expectedRevision: '1',
          mode: 'fbd',
          singleStep: false,
        })
      } catch (error) {
        thrown = error
      }
      // 关键：**不是** platformError（那会是 400/403），而是一个普通 Error ——
      // 适配器把它归一成 500「服务器内部错误」，与 Kotlin 子进程非零退出同形。
      // `previewControl()` 不 catch 是刻意的（`previewResource()` catch，两者不同）。
      expect(isPlatformError(thrown)).toBe(false)
      expect((thrown as Error).message).toBe('控制逻辑变量不存在：ghost_var')
    } finally {
      await h.dispose()
    }
  })

  test('`state` 超过 4 MiB → 400（SFC 临时状态与资产内容同一个上限）', async () => {
    const h = await harness()
    try {
      const huge: Record<string, unknown> = {}
      huge.blob = 'x'.repeat(4 * 1024 * 1024 + 1)
      await expectPlatformError(
        h.previews.control(contextOf(), {
          assetId: '9000009611',
          expectedRevision: '0',
          mode: 'sfc',
          state: huge,
          singleStep: false,
        }),
        'validation',
        '单项资产内容不得超过 4 MiB',
      )
    } finally {
      await h.dispose()
    }
  })

  test('SFC 的临时状态不合法（`active` 里有不存在的步）→ 求值器抛「顺序图试算状态不合法」', async () => {
    const h = await harness()
    try {
      await seed(h.db, '9000009612', 'logic_e', 'CONTROL_LOGIC', {
        version: 1,
        fbd: { tags: [], blocks: [] },
        sfc: {
          tags: [],
          steps: [{ id: 's1', type: 'INITIAL' }],
          transitions: [],
        },
      })
      let thrown: unknown = null
      try {
        await h.previews.control(contextOf(), {
          assetId: '9000009612',
          expectedRevision: '1',
          mode: 'sfc',
          state: { active: ['not_a_step'] },
          singleStep: false,
        })
      } catch (error) {
        thrown = error
      }
      expect(isPlatformError(thrown)).toBe(false)
      expect((thrown as Error).message).toBe('顺序图试算状态不合法')
    } finally {
      await h.dispose()
    }
  })

  test('`singleStep` 只推进一个转换（SFC）', async () => {
    const h = await harness()
    try {
      await seed(h.db, '9000009613', 'logic_f', 'CONTROL_LOGIC', {
        version: 1,
        fbd: { tags: [], blocks: [] },
        sfc: {
          tags: [],
          steps: [
            { id: 's1', type: 'INITIAL' },
            { id: 's2', type: 'NORMAL' },
            { id: 's3', type: 'NORMAL' },
          ],
          transitions: [
            { id: 't1', from: 's1', to: 's2', condition: 'true' },
            { id: 't2', from: 's2', to: 's3', condition: 'true' },
          ],
        },
      })
      const single = await h.previews.control(contextOf(), {
        assetId: '9000009613',
        expectedRevision: '1',
        mode: 'sfc',
        singleStep: true,
      })
      // 单步只走一步：`s1` → `s2`，`s3` 不该活着。
      const value = single.result.value as { readonly active?: readonly string[] }
      expect(value.active).not.toContain('s3')
    } finally {
      await h.dispose()
    }
  })

  test('控制逻辑里绑的位号来自**本租户设备**：采样被取一次，值进 inputs', async () => {
    const h = await harness()
    try {
      const now = Date.now()
      await insertDevice(h.db, { id: 500000020, tenantId: TENANT })
      await seed(h.db, '9000009614', 'ph', 'VARIABLE', {
        type: 'number',
        source: 'DEVICE',
        deviceId: '500000020',
        key: 'ph',
      })
      await seed(h.db, '9000009615', 'logic_g', 'CONTROL_LOGIC', {
        version: 1,
        fbd: {
          tags: [{ key: 'a', value: '0', variableId: '9000009614' }],
          blocks: [{ id: 'move1', type: 'MOVE', inputs: { a: '#a' } }],
        },
        sfc: { tags: [], steps: [], transitions: [] },
      })
      h.setSamples({ '500000020': [observation('ph', 8.8, now)] })
      const view = await h.previews.control(contextOf(), {
        assetId: '9000009615',
        expectedRevision: '1',
        mode: 'fbd',
        singleStep: false,
      })
      expect(view.result.quality).toBe('GOOD')
      expect(view.result.inputs.map((reading) => reading.value)).toEqual([8.8])
      expect(view.result.inputs[0]?.alarm).toBe('NORMAL')
      expect(h.calls).toEqual(['500000020'])
      // FBD 的输出是 `{ outputs: { move1: { Q: 8.8 } }, state: {} }`
      const value = view.result.value as { readonly outputs: Record<string, Record<string, unknown>> }
      expect(value.outputs['move1']?.['Q']).toBe(8.8)
    } finally {
      await h.dispose()
    }
  })

  test('缺租户 → 403；无工程权限 → 403（与 `/preview` 同一条授权）', async () => {
    const h = await harness()
    try {
      await expectPlatformError(
        h.previews.control(contextOf(ENGINEER, null), {
          assetId: '9000009616',
          expectedRevision: '0',
          mode: 'fbd',
          singleStep: false,
        }),
        'authorization',
        '资产需要明确的租户上下文',
      )
      await expectPlatformError(
        h.previews.control(contextOf(VIEWER), {
          assetId: '9000009616',
          expectedRevision: '0',
          mode: 'fbd',
          singleStep: false,
        }),
        'authorization',
        '需要工程权限',
      )
    } finally {
      await h.dispose()
    }
  })
})

// ---------------------------------------------------------------------------
// PostgreSQL：聚合锁那句 `pg_advisory_xact_lock` 只在 PG 上执行
// ---------------------------------------------------------------------------

describe('节点求值两条的 PostgreSQL 方言（`TS_PG_URL` 门控）', () => {
  const url = process.env.TS_PG_URL

  test.skipIf(url === undefined)('`previewState()` 的聚合锁在 PG 上真的发语句', async () => {
    const handle = await openScadaPostgres(url!, postgresDriver)
    opened.push(handle)
    try {
      const assets = new ScadaAssetService(new ScadaAssetRepository(handle.db))
      const previews = new ScadaPreviewService(assets)
      await insertState(handle.db, { tenantId: TENANT, revision: 5 })
      const view = await previews.preview(contextOf(), {
        resource: saveOf('VARIABLE', 'level', internalNumber('level', 7)),
        arguments: [],
      })
      // `tenantRevision` 是锁里读到的那一行 —— 它证明 `readState()` 与锁在同一条
      // 连接同一个事务里（锁外读会让这个值来自另一次提交）。
      expect(view.tenantRevision).toBe('5')
      expect(view.result.value).toBe(7)
    } finally {
      await handle.dispose()
    }
  })
})
