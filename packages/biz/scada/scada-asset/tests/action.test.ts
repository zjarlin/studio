import { afterEach, describe, expect, test } from 'bun:test'
import { Context } from '@deepseek-ai/cordis'
import { InversifyBackend } from '@zjarlin/cordis-ext/backend'
import type { Db } from '@zjarlin/tgm-ext/backend'
import { httpContext, isPlatformError, principal, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import {
  ACTION_TYPES,
  ScadaActionService,
  ScadaAssetRepository,
  ScadaAssetService,
  ScadaFlowService,
} from '../backend/index.ts'
import type {
  ScadaRuntimeActionInput,
  ScadaRuntimeActionType,
} from '../shared/index.ts'
import {
  insertAsset,
  insertState,
  openScadaSqlite,
  query,
  type ScadaDatabase,
} from './support/database.ts'

/**
 * `POST /actions`（画面运行态动作）的**真 sql.js 库**用例。
 *
 * 这一条端点是画布上「点一次按钮 / 拖一次滑杆」的服务端一侧。前端
 * `ProjectDrawing.vue:487` 发的是
 * `{ type: 'WRITE_INPUT', screenCode, shapeId, value, security: {...} }` ——
 * **六个字段里有五个由客户端报**，所以这一组用例守的不是「动作有没有执行」，
 * 而是「服务端凭什么相信客户端报的那五个」：
 *
 * | 组 | 少了它会发生什么 |
 * | --- | --- |
 * | `SET_VARIABLE` 落库 + 聚合修订 +1 | 「点下去没反应」：值没进库而界面显示成功 |
 * | 同值第二次不推进修订 | 操作员连点两次同一个值，全库画布的乐观锁失效两次 |
 * | 非内部变量拒绝 | 计算变量被画面动作覆盖，下一次求值把用户输入当成了计算结果 |
 * | `WRITE_INPUT` 的五步复核 | 伪造 `shapeId` 就能写进任意图形绑的点 |
 * | `security` 三项逐字比对 | 只要 `scope`/`action` 对、`target` 随便填也通过 |
 * | 数值按 `step` 归一化 + 安全区 | 「拖到 100.4」在界面是 100，在库里是 100.4 |
 * | 两种未实现的 `type` 各一句 400 | 前端拿到一句 `成功` 而设备/HTTP 一个字节都没动 |
 * | `RUN_FLOW` / `RUN_SCRIPT` 交到流程引擎 | 画面上的「运行流程」按钮永远回「没有流程引擎」 |
 * | 权限先于读画面 | 普通查看者能靠 400 与 403 的差别把资产结构探出来 |
 *
 * ## 「复核的是**服务端已保存**的画面」这条怎么验
 *
 * 三个 `WRITE_INPUT` 用例的种子画面是**直接写库**的（`insertAsset()`），而动作
 * 服务读的也是库 —— 所以「客户端报的 `shapeId` 在库里不存在」与「库里存在但
 * `binding` 指向别处」两种情形都能造出来。若动作服务改成读「请求体里的画面内容」，
 * 这几条会立刻红。
 */

const opened: ScadaDatabase[] = []

afterEach(async () => {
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
/** 普通查看者：能看资产、不能写。 */
const VIEWER: readonly string[] = []

function contextOf(permissions: readonly string[] = ENGINEER, tenantId: string | null = TENANT): HttpContext {
  return httpContext(principal({ userId: 7, tenantId, permissions }))
}

interface Harness {
  readonly db: Db
  readonly actions: ScadaActionService
}

async function harness(): Promise<Harness> {
  const handle = await openScadaSqlite()
  opened.push(handle)
  const assets = new ScadaAssetService(new ScadaAssetRepository(handle.db))
  return { db: handle.db, actions: new ScadaActionService(assets, new ScadaFlowService(assets)) }
}

/**
 * 走容器的夹具（与生产同一条装配路径）：
 * `ScadaActionService` 由 `@Single()` 登记，注入 `ScadaAssetService` 与
 * `ScadaFlowService` 两个服务（R3.52 起 `RUN_FLOW` / `RUN_SCRIPT` 委托给后者）。
 *
 * 只在「DI 能装出来」那一组用 —— 其余组直接 `new`，否则每次断言都要起一个
 * Cordis 上下文，而用例本身与装配无关。
 */
async function containerHarness(): Promise<Harness> {
  const handle = await openScadaSqlite()
  opened.push(handle)
  const root = new Context()
  await root.plugin(InversifyBackend)
  const { GRM_DB } = await import('@zjarlin/tgm-ext/backend')
  root.di.bindInstance(GRM_DB, handle.db)
  return { db: handle.db, actions: root.di.get(ScadaActionService) }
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

/** 一条资产（直接写库，绕过保存路径 —— 这些用例只关心「已保存的东西长什么样」）。 */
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

/** 一条内部数值位号。 */
function internalNumber(value: number): Record<string, unknown> {
  return { type: 'number', source: 'INTERNAL', value }
}

/** 一个动作入参（缺省字段与 Kotlin 的 `= null` 同形）。 */
function inputOf(partial: Partial<ScadaRuntimeActionInput> & { type: ScadaRuntimeActionType }): ScadaRuntimeActionInput {
  return {
    target: null,
    apiKey: null,
    value: null,
    flowKey: null,
    scriptCode: null,
    screenCode: null,
    shapeId: null,
    security: null,
    ...partial,
  }
}

/** 一张画面的 `scadaDrawing.shapes[0]`。 */
function shapeOf(options: {
  readonly id: string
  readonly input?: Record<string, unknown> | null
  readonly binding?: Record<string, unknown> | null
}): Record<string, unknown> {
  return {
    id: options.id,
    kind: 'button',
    ...(options.input === undefined || options.input === null ? {} : { input: options.input }),
    ...(options.binding === undefined || options.binding === null ? {} : { binding: options.binding }),
  }
}

/** 一张画面内容（`shapes` 至少一条）。 */
function screenOf(shapes: readonly Record<string, unknown>[]): Record<string, unknown> {
  return {
    id: 'screen_a',
    name: 'screen_a',
    scadaDrawing: { version: 1, width: 1024, height: 640, nodes: [], shapes: [...shapes] },
  }
}

/** 一个数值输入的交互定义（缺省量程 0..100、步长 1）。 */
function numberInput(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { valueType: 'number', minimum: 0, maximum: 100, step: 1, ...extra }
}

/** `security` 的合法三项。 */
function securityOf(screenCode: string, shapeId: string): {
  readonly scope: string
  readonly action: string
  readonly target: string
} {
  return { scope: 'POINT', action: 'write', target: `${screenCode}:${shapeId}` }
}

/** 库里某个位号的 `content.value`（读原文再 `JSON.parse`，避开 SQLite 的类型亲和）。 */
async function valueOf(db: Db, code: string): Promise<unknown> {
  const result = await query<{ content: unknown }>(
    db,
    'SELECT content FROM iot_scada_asset WHERE code = ? AND kind = ? AND deleted = 0',
    [code, 'VARIABLE'],
  )
  const raw = result.rows[0]?.content
  if (raw === undefined || raw === null) {
    return undefined
  }
  const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw
  return (parsed as { value?: unknown }).value
}

/** 聚合修订（`iot_scada_state.revision`）。 */
async function revisionOf(db: Db): Promise<number> {
  const result = await query<{ revision: unknown }>(
    db,
    'SELECT revision FROM iot_scada_state WHERE tenant_id = ?',
    [TENANT],
  )
  return Number(result.rows[0]?.revision ?? 0)
}

/** 变更历史条数（`SET_VARIABLE` 写一次应恰好多一条 UPDATE）。 */
async function changeCountOf(db: Db): Promise<number> {
  const result = await query<{ count: unknown }>(
    db,
    'SELECT COUNT(*) AS count FROM iot_scada_asset_change',
  )
  return Number(result.rows[0]?.count ?? 0)
}

// ---------------------------------------------------------------------------
// 装配
// ---------------------------------------------------------------------------

describe('POST /actions：装配与类型表', () => {
  test('`ScadaActionService` 由容器装出来，且只读注入 `ScadaAssetService`（不绑永不存在的端口）', async () => {
    const h = await containerHarness()
    expect(h.actions).toBeInstanceOf(ScadaActionService)
    // 没有租户上下文时它能跑到哪一步，正好说明「构造期没有别的依赖」——
    // 若它偷偷注入了一个设备会话端口，`root.di.get()` 上面就已经抛了。
    await expectPlatformError(
      h.actions.execute(contextOf(ENGINEER, null), inputOf({ type: 'SET_VARIABLE', target: 'v_a' })),
      'authorization',
      '资产需要明确的租户上下文',
    )
  })

  test('六种 `type` 的只读快照（顺序无关，集合相同）', () => {
    expect([...ACTION_TYPES].sort()).toEqual([
      'HTTP_REQUEST', 'RUN_FLOW', 'RUN_SCRIPT', 'SET_VARIABLE', 'WRITE_DEVICE', 'WRITE_INPUT',
    ])
  })
})

// ---------------------------------------------------------------------------
// SET_VARIABLE
// ---------------------------------------------------------------------------

describe('POST /actions：SET_VARIABLE', () => {
  test('改内部变量的当前值：值落库、聚合修订 +1、写一条 UPDATE 历史、回 `{type,status,output}`', async () => {
    const h = await harness()
    await seed(h.db, '9000000001', 'level', 'VARIABLE', internalNumber(1))

    const result = await h.actions.execute(
      contextOf(),
      inputOf({ type: 'SET_VARIABLE', target: 'level', value: 42 }),
    )
    expect(result.type).toBe('SET_VARIABLE')
    // Kotlin 的 `status` 只有 `COMPLETED` 一个值：失败一律抛异常，不是回 `FAILED`。
    expect(result.status).toBe('COMPLETED')
    // `output` 是**写入的那个值**（Kotlin `setVariable()` 的 `return value`），
    // 不是落库后的读数 —— 前端只用它确认「写进去了」。
    expect(result.output).toBe(42)
    // `SET_VARIABLE` 上没有 `priority`（只有 `WRITE_INPUT` 会带）。
    expect(result.priority).toBeUndefined()

    expect(await valueOf(h.db, 'level')).toBe(42)
    expect(await revisionOf(h.db)).toBe(1)
    const history = await query<{ action: unknown; revision: unknown }>(
      h.db,
      "SELECT action, revision FROM iot_scada_asset_change WHERE code = 'level'",
    )
    expect(history.rows).toHaveLength(1)
    expect(String(history.rows[0]!.action)).toBe('UPDATE')
    expect(Number(history.rows[0]!.revision)).toBe(2)
  })

  test('同一个值写两次：第二次不推进修订、不写历史（连点两次不该让全库乐观锁失效）', async () => {
    const h = await harness()
    await seed(h.db, '9000000002', 'level', 'VARIABLE', internalNumber(1))

    await h.actions.execute(contextOf(), inputOf({ type: 'SET_VARIABLE', target: 'level', value: 7 }))
    expect(await revisionOf(h.db)).toBe(1)
    const changes = await changeCountOf(h.db)

    // 第二次：内容与库里那条逐字相同 → Kotlin 的 `if (content == existing.content) return previous`。
    const again = await h.actions.execute(
      contextOf(),
      inputOf({ type: 'SET_VARIABLE', target: 'level', value: 7 }),
    )
    expect(again.output).toBe(7)
    expect(await revisionOf(h.db)).toBe(1)
    expect(await changeCountOf(h.db)).toBe(changes)
    // 单行修订也没动。
    const row = await query<{ revision: unknown }>(
      h.db,
      "SELECT revision FROM iot_scada_asset WHERE code = 'level' AND deleted = 0",
    )
    expect(Number(row.rows[0]!.revision)).toBe(2)
  })

  test('值是对象而变量声明是 number → 400「内部变量的值与声明类型不一致」', async () => {
    const h = await harness()
    await seed(h.db, '9000000003', 'level', 'VARIABLE', internalNumber(1))
    await expectPlatformError(
      h.actions.execute(contextOf(), inputOf({ type: 'SET_VARIABLE', target: 'level', value: { a: 1 } })),
      'validation',
      '内部变量的值与声明类型不一致',
    )
    // 拒绝要发生在写之前：库里还是 1，修订还是 0（状态行都没建）。
    expect(await valueOf(h.db, 'level')).toBe(1)
    expect(await revisionOf(h.db)).toBe(0)
  })

  test('非内部变量（EXPRESSION）→ 400「只有内部变量允许由画面动作写入：X」', async () => {
    const h = await harness()
    await seed(h.db, '9000000004', 'calc', 'VARIABLE', {
      type: 'number',
      source: 'EXPRESSION',
      expression: 'level * 2',
    })
    await expectPlatformError(
      h.actions.execute(contextOf(), inputOf({ type: 'SET_VARIABLE', target: 'calc', value: 5 })),
      'validation',
      '只有内部变量允许由画面动作写入：calc',
    )
  })

  test('变量不存在 → 404「变量不存在或不属于当前租户：X」', async () => {
    const h = await harness()
    await expectPlatformError(
      h.actions.execute(contextOf(), inputOf({ type: 'SET_VARIABLE', target: 'nope', value: 1 })),
      'notFound',
      '变量不存在或不属于当前租户：nope',
    )
  })

  test('别的租户的同名变量不算存在（`code` 在租户内唯一）', async () => {
    const h = await harness()
    await seed(h.db, '9000000005', 'level', 'VARIABLE', internalNumber(1), { tenantId: OTHER_TENANT })
    await expectPlatformError(
      h.actions.execute(contextOf(), inputOf({ type: 'SET_VARIABLE', target: 'level', value: 2 })),
      'notFound',
      '变量不存在或不属于当前租户：level',
    )
  })

  test('`target` 缺键 / `null` / 空白 / 超 2048 → 400「变量动作目标 不能为空或过长」', async () => {
    const h = await harness()
    for (const target of [null, '', '   ', 'a'.repeat(2049)]) {
      await expectPlatformError(
        h.actions.execute(contextOf(), inputOf({ type: 'SET_VARIABLE', target, value: 1 })),
        'validation',
        '变量动作目标 不能为空或过长',
      )
    }
    // 恰好 2048 字符**放行**（`required()` 是 `isNotEmpty() && length <= 2048`）——
    // 放行的证明是「往下走到了查库」而不是「也报不能为空」。
    await expectPlatformError(
      h.actions.execute(contextOf(), inputOf({ type: 'SET_VARIABLE', target: 'b'.repeat(2048), value: 1 })),
      'notFound',
    )
  })

  test('`target` 两端空白被 trim 掉（`required()` 的 `trim()` 之后才查库）', async () => {
    const h = await harness()
    await seed(h.db, '9000000006', 'level', 'VARIABLE', internalNumber(1))
    const result = await h.actions.execute(
      contextOf(),
      inputOf({ type: 'SET_VARIABLE', target: '  level  ', value: 3 }),
    )
    expect(result.output).toBe(3)
    expect(await valueOf(h.db, 'level')).toBe(3)
  })

  test('没有工程权限 → 403「需要工程权限」；没有租户 → 403「资产需要明确的租户上下文」', async () => {
    const h = await harness()
    await seed(h.db, '9000000007', 'level', 'VARIABLE', internalNumber(1))
    await expectPlatformError(
      h.actions.execute(contextOf(VIEWER), inputOf({ type: 'SET_VARIABLE', target: 'level', value: 2 })),
      'authorization',
      '需要工程权限',
    )
    await expectPlatformError(
      h.actions.execute(contextOf(ENGINEER, null), inputOf({ type: 'SET_VARIABLE', target: 'level', value: 2 })),
      'authorization',
      '资产需要明确的租户上下文',
    )
    // 通配码等价于工程码。
    const result = await h.actions.execute(
      contextOf(WILDCARD),
      inputOf({ type: 'SET_VARIABLE', target: 'level', value: 4 }),
    )
    expect(result.output).toBe(4)
  })

  test('`value` 缺省（`null`）写进去就是 `null` —— 但 number 变量会被类型判据拦住', async () => {
    const h = await harness()
    await seed(h.db, '9000000008', 'level', 'VARIABLE', internalNumber(1))
    await expectPlatformError(
      h.actions.execute(contextOf(), inputOf({ type: 'SET_VARIABLE', target: 'level' })),
      'validation',
      '内部变量的值与声明类型不一致',
    )
    // 字符串变量拿 `null` 同样不行（`value.length` 在 `null` 上不成立）。
    await seed(h.db, '9000000009', 'label', 'VARIABLE', { type: 'string', source: 'INTERNAL', value: 'a' })
    await expectPlatformError(
      h.actions.execute(contextOf(), inputOf({ type: 'SET_VARIABLE', target: 'label' })),
      'validation',
      '内部变量的值与声明类型不一致',
    )
  })
})

// ---------------------------------------------------------------------------
// WRITE_INPUT
// ---------------------------------------------------------------------------

describe('POST /actions：WRITE_INPUT（服务端复核已保存画面）', () => {
  /** 一张画面：`shape_a` 绑到 `level` 位号，滑杆 0..100、步长 0.1、安全区 0..50。 */
  async function seedScreen(h: Harness, options: {
    readonly input?: Record<string, unknown> | null
    readonly binding?: Record<string, unknown> | null
    readonly variableId?: string
  } = {}): Promise<void> {
    const variableId = options.variableId ?? '9000000100'
    await seed(h.db, variableId, 'level', 'VARIABLE', internalNumber(1))
    await seed(h.db, '9000000101', 'screen_a', 'SCREEN', screenOf([
      shapeOf({
        id: 'shape_a',
        input: options.input === undefined
          ? numberInput({ step: 0.1, safeMinimum: 0, safeMaximum: 50, priority: 7 })
          : options.input,
        binding: options.binding === undefined ? { variableId } : options.binding,
      }),
    ]))
  }

  test('滑杆一次：值按 step 归一化后写进绑定的位号，`priority` 从图形的 `input` 带上', async () => {
    const h = await harness()
    await seedScreen(h)
    const result = await h.actions.execute(contextOf(), inputOf({
      type: 'WRITE_INPUT',
      screenCode: 'screen_a',
      shapeId: 'shape_a',
      // 0.34 落在 0.1 的格子上不是整格：`floor(3.4 + 0.5) = 3` → 0.30000000000000004
      // 经 `toPrecision(15)` 收成 0.3（Kotlin 那边是 `BigDecimal`）。
      value: 0.34,
      security: securityOf('screen_a', 'shape_a'),
    }))
    // `type` 回的是**请求里的**那个（`WRITE_INPUT`），不是解析出来的目标类型。
    expect(result.type).toBe('WRITE_INPUT')
    expect(result.status).toBe('COMPLETED')
    expect(result.output).toBe(0.3)
    expect(result.priority).toBe(7)
    expect(await valueOf(h.db, 'level')).toBe(0.3)
  })

  test('`input.priority` 缺省 → `priority` 是 `0`（Kotlin `?: 0`），不是 `undefined`', async () => {
    const h = await harness()
    await seedScreen(h, { input: numberInput({ step: 1 }) })
    const result = await h.actions.execute(contextOf(), inputOf({
      type: 'WRITE_INPUT',
      screenCode: 'screen_a',
      shapeId: 'shape_a',
      value: 3,
      security: securityOf('screen_a', 'shape_a'),
    }))
    expect(result.priority).toBe(0)
    expect(result.output).toBe(3)
  })

  test('`security` 三项各错一次 → 同一句 400（不点名哪一项不对）', async () => {
    const h = await harness()
    await seedScreen(h)
    const message = '交互输入缺少匹配的 POINT/write 安全作用域'
    for (const security of [
      null,
      { scope: 'DEVICE', action: 'write', target: 'screen_a:shape_a' },
      { scope: 'POINT', action: 'read', target: 'screen_a:shape_a' },
      // `target` 差一个字：这是「伪造 shapeId」最容易凑出来的一形。
      { scope: 'POINT', action: 'write', target: 'screen_a:shape_b' },
      // 大小写与空格都是判据（Kotlin 是逐字比较，不 trim）。
      { scope: ' POINT', action: 'write', target: 'screen_a:shape_a' },
    ]) {
      await expectPlatformError(
        h.actions.execute(contextOf(), inputOf({
          type: 'WRITE_INPUT',
          screenCode: 'screen_a',
          shapeId: 'shape_a',
          value: 1,
          security,
        })),
        'validation',
        message,
      )
    }
  })

  test('`screenCode` / `shapeId` 为空 → 各自的「不能为空或过长」（且先于 security 判）', async () => {
    const h = await harness()
    for (const [screenCode, shapeId, message] of [
      [null, 'shape_a', '画面标识 不能为空或过长'],
      ['screen_a', null, '图形标识 不能为空或过长'],
      ['', '', '画面标识 不能为空或过长'],
    ] as const) {
      await expectPlatformError(
        h.actions.execute(contextOf(), inputOf({
          type: 'WRITE_INPUT',
          screenCode,
          shapeId,
          value: 1,
          security: null,
        })),
        'validation',
        message,
      )
    }
  })

  test('画面不存在 / 不是本租户的 → 400「画面不存在或不属于当前租户」', async () => {
    const h = await harness()
    await expectPlatformError(
      h.actions.execute(contextOf(), inputOf({
        type: 'WRITE_INPUT',
        screenCode: 'nope',
        shapeId: 'shape_a',
        value: 1,
        security: securityOf('nope', 'shape_a'),
      })),
      'validation',
      '画面不存在或不属于当前租户',
    )
    // 别租户的画面同样「不存在」：`state()` 只带本租户的行。
    await seed(h.db, '9000000110', 'screen_x', 'SCREEN', screenOf([shapeOf({ id: 'shape_a' })]), {
      tenantId: OTHER_TENANT,
    })
    await expectPlatformError(
      h.actions.execute(contextOf(), inputOf({
        type: 'WRITE_INPUT',
        screenCode: 'screen_x',
        shapeId: 'shape_a',
        value: 1,
        security: securityOf('screen_x', 'shape_a'),
      })),
      'validation',
      '画面不存在或不属于当前租户',
    )
  })

  test('画面没有 `scadaDrawing` → 400「画面缺少图纸」', async () => {
    const h = await harness()
    await seed(h.db, '9000000111', 'screen_a', 'SCREEN', { id: 'screen_a', name: 'screen_a' })
    await expectPlatformError(
      h.actions.execute(contextOf(), inputOf({
        type: 'WRITE_INPUT',
        screenCode: 'screen_a',
        shapeId: 'shape_a',
        value: 1,
        security: securityOf('screen_a', 'shape_a'),
      })),
      'validation',
      '画面缺少图纸',
    )
  })

  test('图形不在 `scadaDrawing.shapes` 里 → 400「交互图形不存在」', async () => {
    const h = await harness()
    await seed(h.db, '9000000112', 'screen_a', 'SCREEN', screenOf([shapeOf({ id: 'shape_other' })]))
    await expectPlatformError(
      h.actions.execute(contextOf(), inputOf({
        type: 'WRITE_INPUT',
        screenCode: 'screen_a',
        shapeId: 'shape_a',
        value: 1,
        security: securityOf('screen_a', 'shape_a'),
      })),
      'validation',
      '交互图形不存在',
    )
  })

  test('图形没有 `input` → 400「图形未配置交互输入」；有 `input` 没有 `binding` → 400「交互图形未绑定目标」', async () => {
    const h = await harness()
    await seed(h.db, '9000000113', 'screen_a', 'SCREEN', screenOf([
      shapeOf({ id: 'shape_a', input: null, binding: { variableId: '9000000001' } }),
    ]))
    await expectPlatformError(
      h.actions.execute(contextOf(), inputOf({
        type: 'WRITE_INPUT',
        screenCode: 'screen_a',
        shapeId: 'shape_a',
        value: 1,
        security: securityOf('screen_a', 'shape_a'),
      })),
      'validation',
      '图形未配置交互输入',
    )
    await seed(h.db, '9000000114', 'screen_b', 'SCREEN', screenOf([
      shapeOf({ id: 'shape_b', input: numberInput(), binding: null }),
    ]))
    await expectPlatformError(
      h.actions.execute(contextOf(), inputOf({
        type: 'WRITE_INPUT',
        screenCode: 'screen_b',
        shapeId: 'shape_b',
        value: 1,
        security: securityOf('screen_b', 'shape_b'),
      })),
      'validation',
      '交互图形未绑定目标',
    )
  })

  test('`binding.variableId` 指向不存在的位号 → 400「交互输入引用的租户变量不存在」', async () => {
    const h = await harness()
    await seed(h.db, '9000000115', 'screen_a', 'SCREEN', screenOf([
      shapeOf({ id: 'shape_a', input: numberInput(), binding: { variableId: '9000009999' } }),
    ]))
    await expectPlatformError(
      h.actions.execute(contextOf(), inputOf({
        type: 'WRITE_INPUT',
        screenCode: 'screen_a',
        shapeId: 'shape_a',
        value: 1,
        security: securityOf('screen_a', 'shape_a'),
      })),
      'validation',
      '交互输入引用的租户变量不存在',
    )
  })

  test('`binding` 走设备：缺 `deviceId` / 缺 `key` 各一句，齐全则落到「要设备会话」', async () => {
    const h = await harness()
    await seed(h.db, '9000000116', 'screen_a', 'SCREEN', screenOf([
      shapeOf({ id: 'shape_a', input: numberInput(), binding: { key: 'speed' } }),
    ]))
    await expectPlatformError(
      h.actions.execute(contextOf(), inputOf({
        type: 'WRITE_INPUT',
        screenCode: 'screen_a',
        shapeId: 'shape_a',
        value: 1,
        security: securityOf('screen_a', 'shape_a'),
      })),
      'validation',
      '交互输入缺少设备标识',
    )
    await seed(h.db, '9000000117', 'screen_b', 'SCREEN', screenOf([
      shapeOf({ id: 'shape_b', input: numberInput(), binding: { deviceId: '8800000001' } }),
    ]))
    await expectPlatformError(
      h.actions.execute(contextOf(), inputOf({
        type: 'WRITE_INPUT',
        screenCode: 'screen_b',
        shapeId: 'shape_b',
        value: 1,
        security: securityOf('screen_b', 'shape_b'),
      })),
      'validation',
      '交互输入缺少设备点位',
    )
    await seed(h.db, '9000000118', 'screen_c', 'SCREEN', screenOf([
      shapeOf({ id: 'shape_c', input: numberInput(), binding: { deviceId: '8800000001', key: 'speed' } }),
    ]))
    await expectPlatformError(
      h.actions.execute(contextOf(), inputOf({
        type: 'WRITE_INPUT',
        screenCode: 'screen_c',
        shapeId: 'shape_c',
        value: 1,
        security: securityOf('screen_c', 'shape_c'),
      })),
      'validation',
      '画面交互输入写设备点位需要设备会话，TS 宿主当前未移交设备动作',
    )
  })

  test('数值输入：越安全区 → 400 并给出区间；非数值 → 400「模拟值输入必须是数值」', async () => {
    const h = await harness()
    await seedScreen(h, { input: numberInput({ minimum: 0, maximum: 10, step: 1, safeMinimum: 0, safeMaximum: 10 }) })
    await expectPlatformError(
      h.actions.execute(contextOf(), inputOf({
        type: 'WRITE_INPUT', screenCode: 'screen_a', shapeId: 'shape_a', value: 11,
        security: securityOf('screen_a', 'shape_a'),
      })),
      'validation',
      '输入值超出安全区 0..10',
    )
    for (const value of ['5', true, null, { a: 1 }]) {
      await expectPlatformError(
        h.actions.execute(contextOf(), inputOf({
          type: 'WRITE_INPUT', screenCode: 'screen_a', shapeId: 'shape_a', value,
          security: securityOf('screen_a', 'shape_a'),
        })),
        'validation',
        '模拟值输入必须是数值',
      )
    }
  })

  test('数值输入：安全区窄于量程时，落在「量程内、安全区外」也拒', async () => {
    const h = await harness()
    await seedScreen(h, { input: numberInput({ minimum: 0, maximum: 100, step: 1, safeMinimum: 10, safeMaximum: 20 }) })
    await expectPlatformError(
      h.actions.execute(contextOf(), inputOf({
        type: 'WRITE_INPUT', screenCode: 'screen_a', shapeId: 'shape_a', value: 5,
        security: securityOf('screen_a', 'shape_a'),
      })),
      'validation',
      '输入值超出安全区 10..20',
    )
  })

  test('布尔输入：`true` / `false` 落库；`1` 与 `"true"` 在**服务端**也拒', async () => {
    const h = await harness()
    await seed(h.db, '9000000120', 'flag', 'VARIABLE', { type: 'boolean', source: 'INTERNAL', value: false })
    await seed(h.db, '9000000121', 'screen_a', 'SCREEN', screenOf([
      shapeOf({ id: 'shape_a', input: { valueType: 'boolean' }, binding: { variableId: '9000000120' } }),
    ]))
    const result = await h.actions.execute(contextOf(), inputOf({
      type: 'WRITE_INPUT', screenCode: 'screen_a', shapeId: 'shape_a', value: true,
      security: securityOf('screen_a', 'shape_a'),
    }))
    expect(result.output).toBe(true)
    expect(await valueOf(h.db, 'flag')).toBe(true)
    for (const value of [1, 'true', null]) {
      await expectPlatformError(
        h.actions.execute(contextOf(), inputOf({
          type: 'WRITE_INPUT', screenCode: 'screen_a', shapeId: 'shape_a', value,
          security: securityOf('screen_a', 'shape_a'),
        })),
        'validation',
        '离散值输入必须是布尔值',
      )
    }
  })

  test('字符串输入：`≤ 10000` 字符落库，超长与容器各一句 400', async () => {
    const h = await harness()
    await seed(h.db, '9000000122', 'note', 'VARIABLE', { type: 'string', source: 'INTERNAL', value: 'a' })
    await seed(h.db, '9000000123', 'screen_a', 'SCREEN', screenOf([
      shapeOf({ id: 'shape_a', input: { valueType: 'string' }, binding: { variableId: '9000000122' } }),
    ]))
    const result = await h.actions.execute(contextOf(), inputOf({
      type: 'WRITE_INPUT', screenCode: 'screen_a', shapeId: 'shape_a', value: '操作员备注',
      security: securityOf('screen_a', 'shape_a'),
    }))
    expect(result.output).toBe('操作员备注')
    expect(await valueOf(h.db, 'note')).toBe('操作员备注')
    for (const value of ['x'.repeat(10_001), 5, true]) {
      await expectPlatformError(
        h.actions.execute(contextOf(), inputOf({
          type: 'WRITE_INPUT', screenCode: 'screen_a', shapeId: 'shape_a', value,
          security: securityOf('screen_a', 'shape_a'),
        })),
        'validation',
        '字符串输入格式不正确或过长',
      )
    }
    // 恰好 10000 字符放行（`length <= 10_000`）。
    const boundary = 'y'.repeat(10_000)
    const accepted = await h.actions.execute(contextOf(), inputOf({
      type: 'WRITE_INPUT', screenCode: 'screen_a', shapeId: 'shape_a', value: boundary,
      security: securityOf('screen_a', 'shape_a'),
    }))
    expect(accepted.output).toBe(boundary)
  })

  test('`input.valueType` 是未知字面量 → 400「交互输入值类型不正确」', async () => {
    const h = await harness()
    // 保存侧的白名单（`DRAWING_INPUT_TYPES`）不会让这种内容进库，但库里可能有
    // 迁移前的历史数据 —— 这一条守的是「读到坏内容时给一句能看懂的话」。
    await seedScreen(h, { input: { valueType: 'date' } })
    await expectPlatformError(
      h.actions.execute(contextOf(), inputOf({
        type: 'WRITE_INPUT', screenCode: 'screen_a', shapeId: 'shape_a', value: 1,
        security: securityOf('screen_a', 'shape_a'),
      })),
      'validation',
      '交互输入值类型不正确',
    )
  })

  test('权限先于读画面：查看者伪造 `screenCode` 得到 403 而不是「画面不存在」', async () => {
    const h = await harness()
    // 一个**不存在**的画面：若权限判在 resolveInput 之后，这里会回 400
    // 「画面不存在或不属于当前租户」—— 于是 400/403 的差别就成了「这张画面存不存在」
    // 的探针。
    await expectPlatformError(
      h.actions.execute(contextOf(VIEWER), inputOf({
        type: 'WRITE_INPUT',
        screenCode: 'probe_me',
        shapeId: 'shape_a',
        value: 1,
        security: securityOf('probe_me', 'shape_a'),
      })),
      'authorization',
      '需要工程权限',
    )
  })
})

// ---------------------------------------------------------------------------
// 两种没有能力执行的动作
// ---------------------------------------------------------------------------

describe('POST /actions：两种没有能力执行的动作（显式 400，各一句）', () => {
  test('`WRITE_DEVICE` → 设备会话', async () => {
    const h = await harness()
    await expectPlatformError(
      h.actions.execute(contextOf(), inputOf({ type: 'WRITE_DEVICE', target: '8800000001.speed', value: 1 })),
      'validation',
      '直接写设备点位需要设备会话，TS 宿主当前未移交设备动作',
    )
  })

  test('`HTTP_REQUEST` → 调用者令牌透传与 HTTP 网关', async () => {
    const h = await harness()
    await expectPlatformError(
      h.actions.execute(contextOf(), inputOf({ type: 'HTTP_REQUEST', target: '/open/x', value: {} })),
      'validation',
      'HTTP 动作需要调用者令牌透传，TS 宿主当前未移交 HTTP 动作网关',
    )
  })

  test('这两种**不**先判各自的必填字段（Kotlin 的 `required()` 在 `when` 分支里）', async () => {
    const h = await harness()
    // `target` 缺省也给同一句：Kotlin 的 `WRITE_DEVICE -> writeDevice(required(...))`
    // 是先求 `required(input.target, "设备动作目标")`，而这里四种是**能力**问题 ——
    // 一个连目标都没给清请求，先被告知「这个宿主没这个能力」比「目标不能为空」
    // 更有用（后者会让人以为是参数问题，改完还是 400）。
    await expectPlatformError(
      h.actions.execute(contextOf(), inputOf({ type: 'WRITE_DEVICE' })),
      'validation',
      '直接写设备点位需要设备会话，TS 宿主当前未移交设备动作',
    )
  })

  test('未知 `type`（绕过路由层直接构造）→ 400「画面动作类型不受支持」', async () => {
    const h = await harness()
    await expectPlatformError(
      // 路由层的 `actionInputOf()` 已经把六个字面量之外的值拦成形状错误；
      // 这一条守的是服务层那半句兜底（TS 的联合类型在运行时不存在）。
      h.actions.execute(contextOf(), inputOf({ type: 'set_variable' as ScadaRuntimeActionType, target: 'v_a', value: 1 })),
      'validation',
      '画面动作类型不受支持',
    )
  })
})

// ---------------------------------------------------------------------------
// 流程两条：委托给 ScadaFlowService（R3.52）
// ---------------------------------------------------------------------------

describe('POST /actions：`RUN_FLOW` 与 `RUN_SCRIPT` 委托给流程引擎', () => {
  /** 一条只有 `INJECT` 的流程（`code` 就是动作里的 `flowKey`）。 */
  async function seedPlainFlow(db: Db, code = 'flow_a'): Promise<void> {
    await seed(db, '9100000001', code, 'FLOW', {
      version: 1,
      nodes: [{ nodeId: 'a', type: 'INJECT', name: 'a', config: { variable: 'value', value: 0 } }],
      connections: [],
    })
  }

  test('`RUN_FLOW` → 200，`output` 是整份 `ScadaFlowRunView`（`flowKey`/`state`/`outputs`/`logs`）', async () => {
    const h = await harness()
    await seedPlainFlow(h.db)
    const result = await h.actions.execute(
      contextOf(),
      inputOf({ type: 'RUN_FLOW', flowKey: 'flow_a', value: 1 }),
    )
    expect(result.type).toBe('RUN_FLOW')
    // Kotlin 的 `status` 只有 `COMPLETED`（失败一律抛，不是回 `FAILED`）。
    expect(result.status).toBe('COMPLETED')
    const view = result.output as { flowKey: string; state: string; outputs: unknown; logs: unknown[] }
    expect(view.flowKey).toBe('flow_a')
    expect(view.state).toBe('COMPLETED')
    // 画面动作只带一个 `value`；`INJECT` 把它写成同名变量 0，所以输出是 0。
    expect(view.outputs).toEqual({ value: 0 })
    expect(view.logs).toHaveLength(1)
  })

  test('`RUN_FLOW` 的入参只有 `value` 一项：画面传 `9`，流程里 `INJECT` 之后仍是自己的值', async () => {
    const h = await harness()
    // 一条把 `value` 搬进输出的流程：`WS_OUT` 缺省会读同名的 `value`。
    await seed(h.db, '9100000002', 'echo', 'FLOW', {
      version: 1,
      nodes: [{ nodeId: 'a', type: 'WS_OUT', name: 'a', config: {} }],
      connections: [],
    })
    const result = await h.actions.execute(
      contextOf(),
      inputOf({ type: 'RUN_FLOW', flowKey: 'echo', value: 9 }),
    )
    const view = result.output as { outputs: Record<string, unknown> }
    // 画面动作把 `input.value` 铺成 `{ value: <那个值> }`，`WS_OUT` 再把它搬进输出。
    expect(view.outputs).toEqual({ value: 9 })
  })

  test('`RUN_FLOW` 缺 `flowKey` → 400「流程标识 不能为空或过长」', async () => {
    const h = await harness()
    await expectPlatformError(
      h.actions.execute(contextOf(), inputOf({ type: 'RUN_FLOW', value: 1 })),
      'validation',
      '流程标识 不能为空或过长',
    )
  })

  test('`RUN_FLOW` 指向不存在的流程 → 400「流程不存在：X」（流程引擎那一句，不是「没有引擎」）', async () => {
    const h = await harness()
    await expectPlatformError(
      h.actions.execute(contextOf(), inputOf({ type: 'RUN_FLOW', flowKey: 'ghost', value: 1 })),
      'validation',
      '流程不存在：ghost',
    )
  })

  test('`RUN_SCRIPT` → 200，`output` 是脚本结果（`__result` 或整张变量表）', async () => {
    const h = await harness()
    await seed(h.db, '9200000001', 'script_a', 'SCRIPT', { source: '__result = value * 2' })
    const result = await h.actions.execute(
      contextOf(),
      inputOf({ type: 'RUN_SCRIPT', scriptCode: 'script_a', value: 21 }),
    )
    expect(result.type).toBe('RUN_SCRIPT')
    expect(result.status).toBe('COMPLETED')
    // 动作把 `{ value }` 交给脚本，脚本读 `value` 算 42。
    expect(result.output).toBe(42)
  })

  test('`RUN_SCRIPT` 缺 `scriptCode` → 400「脚本标识 不能为空或过长」', async () => {
    const h = await harness()
    await expectPlatformError(
      h.actions.execute(contextOf(), inputOf({ type: 'RUN_SCRIPT', value: 1 })),
      'validation',
      '脚本标识 不能为空或过长',
    )
  })

  test('`RUN_SCRIPT` 指向不存在的脚本 → 400「脚本不存在：X」', async () => {
    const h = await harness()
    await expectPlatformError(
      h.actions.execute(contextOf(), inputOf({ type: 'RUN_SCRIPT', scriptCode: 'ghost', value: 1 })),
      'validation',
      '脚本不存在：ghost',
    )
  })

  test('流程两条也是**写侧**权限：查看者伪造 `flowKey` 得到 403 而不是「流程不存在」', async () => {
    const h = await harness()
    await seedPlainFlow(h.db)
    // 与 `WRITE_INPUT` 同一条纪律：权限判在前，于是 400/403 的差别不构成
    // 「这个流程存不存在」的探针。
    await expectPlatformError(
      h.actions.execute(contextOf(VIEWER), inputOf({ type: 'RUN_FLOW', flowKey: 'ghost', value: 1 })),
      'authorization',
      '需要工程权限',
    )
  })
})
