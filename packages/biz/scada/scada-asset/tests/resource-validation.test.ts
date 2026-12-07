import { describe, expect, test } from 'bun:test'
import { isPlatformError } from '@zjarlin/platform-http-contract/shared'
import {
  validateDashboardContent,
  validateDashboardReferences,
  validateFlowContent,
  validateResourceContent,
  validateScriptContent,
} from '../backend/asset-resource-validation.ts'

/**
 * `validateResource()` 那八支分派里**本包新增的五支**（大屏、流程、脚本、控制逻辑，
 * 以及兜底句）的纯函数判据。
 *
 * 为什么单独一份文件、而不是塞进 `resource-save.test.ts`：那一份是「真 sql.js」用例集，
 * 每条都要先开库；这五支一个字节的库都不碰（引用存在性由 `validateDashboardReferences`
 * 单独收候选集，也不查库）。混进去会让这一份的失败信息里出现一堆无关的建表成本，
 * 而这五支错起来的样子很具体 —— 全是**次序**问题：
 *
 * | 次序 | 错了会怎样 |
 * | --- | --- |
 * | 版本 → 画布 → 组件列表 → 逐个组件 | 一句「缺少画布设置」被「组件标识重复」抢先，用户改半天改不到点上 |
 * | 位置尺寸 → 类型专属字段 | `SCREEN_REF` 缺 `viewId` 时用户看到的是「缺少位置尺寸」 |
 * | 端点存在 → 环检测 | 一条指向不存在节点的连线让 DFS 崩 `undefined.push`（500 而不是 400） |
 * | 源码 → 说明 | 一份空白源码 + 超长说明只报说明，用户以为源码没问题 |
 *
 * 每一条都对应 Kotlin `ScadaAssetValidation.kt` 的一句；文案照抄（那是契约）。
 */

/** 断言某次调用抛的是 400 + 指定文案。 */
async function rejects(run: () => unknown | Promise<unknown>, message: string): Promise<void> {
  let thrown: unknown = null
  try {
    await run()
  } catch (error) {
    thrown = error
  }
  expect(isPlatformError(thrown)).toBe(true)
  expect((thrown as { kind?: string }).kind).toBe('validation')
  expect((thrown as Error).message).toBe(message)
}

// ---------------------------------------------------------------------------
// 分派
// ---------------------------------------------------------------------------

/** 一份最小合法大屏。 */
function dashboard(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { version: 1, canvas: { width: 1920, height: 1080 }, widgets: [], ...overrides }
}

/** 一份最小合法流程。 */
function flow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { version: 1, nodes: [], connections: [], ...overrides }
}

/** 一段最小合法脚本。 */
function script(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { source: 'x = 1', ...overrides }
}

/** 一份最小合法控制逻辑。 */
function controlLogic(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    version: 1,
    fbd: { tags: [], blocks: [] },
    sfc: { tags: [], steps: [], transitions: [] },
    ...overrides,
  }
}

describe('validateResourceContent：八支分派与兜底句', () => {
  test('八种 kind 各走自己那一支（都过）', async () => {
    // 变量、函数、接口、图元四支在看自己的文件里各有专测；这里只验**分派走对了**
    // ——拿一份能过各自审阅的最小内容，一条都不该抛。
    const cases: readonly [string, Record<string, unknown>][] = [
      ['VARIABLE', { type: 'number', source: 'INTERNAL', value: 1 }],
      ['FUNCTION', { params: [], returns: 'number', body: '1' }],
      ['API', { transport: 'host', method: 'GET', url: '/system/user/profile/get' }],
      ['SCRIPT', script()],
      ['CONTROL_LOGIC', controlLogic()],
      ['FLOW', flow()],
      ['DASHBOARD', dashboard()],
      [
        'SYMBOL',
        {
          category: '工艺',
          width: 64,
          height: 64,
          parts: [{ id: 'body', d: 'M0 0 L64 0 L64 64 Z', fill: 'body', stroke: 'outline', strokeWidth: 1 }],
          ports: [],
          signals: [],
          code: 'valve_x',
          name: 'valve_x',
        },
      ],
    ]
    for (const [kind, content] of cases) {
      await validateResourceContent(kind, content)
    }
  })

  test('`SCREEN` 被兜底句拒（画面走 `PUT /drawings` 的整批替换）', async () => {
    await rejects(
      () => validateResourceContent('SCREEN', {}),
      '该端点只管理画面、变量、函数、大屏、流程、脚本、项目图元与接口资产',
    )
  })

  test('未知 kind 与空串同一句兜底（不是「未知类型放行」）', async () => {
    for (const kind of ['', 'screen', 'PROJECT', 'UNKNOWN']) {
      await rejects(
        () => validateResourceContent(kind, {}),
        '该端点只管理画面、变量、函数、大屏、流程、脚本、项目图元与接口资产',
      )
    }
  })

  test('分派不吞各支自己的文案：同名 kind 缺核心字段时报该支那一句', async () => {
    // 反过来的错误实现是「先按 kind 白名单放行，再统一校验形状」——
    // 那样每一支的文案都会退化成兜底句。
    await rejects(() => validateResourceContent('DASHBOARD', {}), '大屏协议版本应为 1')
    await rejects(() => validateResourceContent('FLOW', {}), '流程协议版本应为 1')
    await rejects(() => validateResourceContent('SCRIPT', {}), '脚本源码不能为空')
    await rejects(() => validateResourceContent('CONTROL_LOGIC', {}), '控制逻辑需要版本 1 的 FBD 与 SFC 文档')
  })
})

// ---------------------------------------------------------------------------
// 大屏
// ---------------------------------------------------------------------------

describe('validateDashboardContent：七条判据的次序', () => {
  test('版本：缺键 / 0 / 2 / 字符串 `1` 都是「应为 1」', async () => {
    for (const version of [undefined, null, 0, 2, '1', true]) {
      await rejects(
        () => validateDashboardContent({ canvas: { width: 1920, height: 1080 }, widgets: [] , ...(version === undefined ? {} : { version }) }),
        '大屏协议版本应为 1',
      )
    }
  })

  test('画布：缺键 / 数组 / 标量都是「缺少画布设置」', async () => {
    for (const canvas of [undefined, null, [], 'x', 3]) {
      await rejects(
        () => validateDashboardContent({ version: 1, canvas, widgets: [] }),
        '大屏缺少画布设置',
      )
    }
  })

  test('画布尺寸：320 与 8192 是闭区间端点，319 与 8193 越界', async () => {
    for (const [width, height] of [[320, 320], [8192, 8192]] as const) {
      validateDashboardContent(dashboard({ canvas: { width, height } }))
    }
    for (const canvas of [
      { width: 319, height: 1080 },
      { width: 8193, height: 1080 },
      { width: 1920, height: 319 },
      { width: 1920, height: 8193 },
      { width: 1920 },
      { height: 1080 },
      { width: '1920', height: 1080 },
    ]) {
      await rejects(
        () => validateDashboardContent({ version: 1, canvas, widgets: [] }),
        '大屏画布尺寸应在 320 至 8192 之间',
      )
    }
  })

  test('组件列表：缺键 / 非数组是「缺少组件列表」，301 个是「最多放置 300 个」', async () => {
    for (const widgets of [undefined, null, {}, 'x', 3]) {
      await rejects(
        () => validateDashboardContent({ version: 1, canvas: { width: 1920, height: 1080 }, widgets }),
        '大屏缺少组件列表',
      )
    }
    const many = Array.from({ length: 301 }, (_, index) => ({
      id: `w_${index}`, type: 'TEXT', rect: [0, 0, 100, 100], text: 'x',
    }))
    await rejects(
      () => validateDashboardContent(dashboard({ widgets: many })),
      '一个大屏最多放置 300 个组件',
    )
    // 300 个恰好合法（闭区间）。
    validateDashboardContent(dashboard({ widgets: many.slice(0, 300) }))
  })

  test('组件标识：「不是字符串」与「形状/唯一」是两句（缺键 vs 写错）', async () => {
    const base = { type: 'TEXT', rect: [0, 0, 100, 100], text: 'x' }
    // 缺键 / `null` / 数字：`typeof id !== 'string'` ——「缺少标识」。
    // 这一句与下面的「需唯一」分开是刻意的：前者是调用方没给，后者是给了但不合格。
    for (const id of [undefined, null, 3, {}, []]) {
      await rejects(
        () => validateDashboardContent(dashboard({ widgets: [{ ...base, id }] })),
        '大屏组件缺少标识',
      )
    }
    // 形状不合法与重复共用一句：用户要做的都是「改标识」。
    for (const id of ['has space', 'a.b', 'x'.repeat(81), '']) {
      await rejects(
        () => validateDashboardContent(dashboard({ widgets: [{ ...base, id }] })),
        '大屏组件标识需唯一且使用字母、数字、下划线和连字符',
      )
    }
    await rejects(
      () => validateDashboardContent(dashboard({ widgets: [{ ...base, id: 'w_a' }, { ...base, id: 'w_a' }] })),
      '大屏组件标识需唯一且使用字母、数字、下划线和连字符',
    )
  })

  test('组件类型不在白名单 → 「类型不在允许范围内」（六种都认）', async () => {
    for (const type of DASHBOARD_TYPES) {
      validateDashboardContent(dashboard({ widgets: [widgetOf(type)] }))
    }
    for (const type of [undefined, null, 3, 'IMAGE', 'text']) {
      await rejects(
        () => validateDashboardContent(dashboard({ widgets: [{ id: 'w_a', type, rect: [0, 0, 1, 1] }] })),
        '大屏组件类型不在允许范围内',
      )
    }
  })

  test('位置尺寸排在类型专属字段之前（同一块组件缺两样，报位置）', async () => {
    // `SYMBOL` 缺 `symbol`、`SCREEN_REF` 缺 `viewId` —— 两样都缺时先报 `rect`。
    for (const type of ['SYMBOL', 'SCREEN_REF']) {
      await rejects(
        () => validateDashboardContent(dashboard({ widgets: [{ id: 'w_a', type }] })),
        '大屏组件缺少位置尺寸',
      )
    }
  })

  test('位置尺寸三句：不是数组 / 不是四项 / 越界 / 宽高非正', async () => {
    const widget = (rect: unknown): Record<string, unknown> => ({ id: 'w_a', type: 'TEXT', text: 'x', rect })
    for (const rect of [undefined, null, 'x', 3, {}]) {
      await rejects(() => validateDashboardContent(dashboard({ widgets: [widget(rect)] })), '大屏组件缺少位置尺寸')
    }
    for (const rect of [[0, 0, 100], [0, 0, 100, 100, 1], []]) {
      await rejects(() => validateDashboardContent(dashboard({ widgets: [widget(rect)] })), '大屏组件位置尺寸应为四个数值')
    }
    for (const rect of [
      [-8193, 0, 100, 100],
      [0, 8193, 100, 100],
      [0, 0, 8193, 100],
      [0, 0, 100, -8193],
      [0, 0, '100', 100],
    ]) {
      await rejects(() => validateDashboardContent(dashboard({ widgets: [widget(rect)] })), '大屏组件位置尺寸超出允许范围')
    }
    // 宽高为 0 单独一句：画布上表现为「拖出来却看不见」，与坐标错是两种修法。
    for (const rect of [[0, 0, 0, 100], [0, 0, 100, 0], [0, 0, -1, 100]]) {
      await rejects(() => validateDashboardContent(dashboard({ widgets: [widget(rect)] })), '大屏组件宽高必须为正数')
    }
  })

  test('`SYMBOL` / `SCREEN_REF` 的专属字段：空白与超长同一句', async () => {
    for (const [type, key] of [['SYMBOL', 'symbol'], ['SCREEN_REF', 'viewId']] as const) {
      for (const value of [undefined, null, 3, '', '   ', 'x'.repeat(81)]) {
        await rejects(
          () => validateDashboardContent(dashboard({ widgets: [{ id: 'w_a', type, rect: [0, 0, 1, 1], [key]: value }] })),
          `${key} 缺失或超出长度限制`,
        )
      }
      validateDashboardContent(dashboard({ widgets: [{ id: 'w_a', type, rect: [0, 0, 1, 1], [key]: 'x'.repeat(80) }] }))
    }
  })

  test('`CHART` 三句：图表类型 / 数据源超 8 / 数据源缺变量标识', async () => {
    for (const chart of [undefined, null, '', 'line', 'LINE2']) {
      await rejects(
        () => validateDashboardContent(dashboard({ widgets: [{ id: 'w_a', type: 'CHART', rect: [0, 0, 1, 1], chart }] })),
        '图表类型不在允许范围内',
      )
    }
    const source = (variableId: unknown): Record<string, unknown> => ({ variableId })
    for (const chart of ['LINE', 'BAR', 'PIE', 'GAUGE', 'RADAR']) {
      validateDashboardContent(dashboard({
        widgets: [{ id: 'w_a', type: 'CHART', rect: [0, 0, 1, 1], chart, sources: [source('v_a'), source('v_b')] }],
      }))
    }
    await rejects(
      () => validateDashboardContent(dashboard({
        widgets: [{
          id: 'w_a', type: 'CHART', rect: [0, 0, 1, 1], chart: 'LINE',
          sources: Array.from({ length: 9 }, () => source('v_a')),
        }],
      })),
      '一个图表最多关联 8 个数据源',
    )
    // 缺键与 `null` 都当零个数据源（Kotlin `as? List ?: emptyList()`）。
    validateDashboardContent(dashboard({
      widgets: [{ id: 'w_a', type: 'CHART', rect: [0, 0, 1, 1], chart: 'LINE' }, { id: 'w_b', type: 'CHART', rect: [0, 0, 1, 1], chart: 'LINE', sources: null }],
    }))
    // 元素不是对象 → 先报「应为对象」（这一支不会走到 `variableId`）。
    for (const sources of [[3], [[source('v_a')]], ['x'], [null], [true]]) {
      await rejects(
        () => validateDashboardContent(dashboard({
          widgets: [{ id: 'w_a', type: 'CHART', rect: [0, 0, 1, 1], chart: 'LINE', sources }],
        })),
        '图表数据源应为对象',
      )
    }
    // 是对象但 `variableId` 不合格（缺键 / `null` / 空白 / 超长）→ `requireText` 那一句。
    for (const sources of [[{}], [{ variableId: null }], [{ variableId: 3 }], [source('')], [source('  ')], [source('x'.repeat(81))]]) {
      await rejects(
        () => validateDashboardContent(dashboard({
          widgets: [{ id: 'w_a', type: 'CHART', rect: [0, 0, 1, 1], chart: 'LINE', sources }],
        })),
        'variableId 缺失或超出长度限制',
      )
    }
  })

  test('`TEXT` 两句：内容非文本 / 超 4000 字符（4000 恰好合法）', async () => {
    for (const text of [undefined, null, 3, {}]) {
      await rejects(
        () => validateDashboardContent(dashboard({ widgets: [{ id: 'w_a', type: 'TEXT', rect: [0, 0, 1, 1], text }] })),
        '文本组件缺少内容',
      )
    }
    validateDashboardContent(dashboard({
      widgets: [{ id: 'w_a', type: 'TEXT', rect: [0, 0, 1, 1], text: 'x'.repeat(4000) }],
    }))
    await rejects(
      () => validateDashboardContent(dashboard({
        widgets: [{ id: 'w_a', type: 'TEXT', rect: [0, 0, 1, 1], text: 'x'.repeat(4001) }],
      })),
      '文本组件内容不得超过 4000 个字符',
    )
  })

  test('绑定三形态：都没有 → 放行；有变量 → 判标识；只有设备 → 要 key 与有效时间', async () => {
    const widget = (binding: unknown): Record<string, unknown> => ({ id: 'w_a', type: 'TEXT', text: 'x', rect: [0, 0, 1, 1], binding })
    // 纯展示组件：缺键、`null`、空对象、只有无关键，全放行。
    for (const binding of [undefined, null, {}, { something: 1 }]) {
      validateDashboardContent(dashboard({ widgets: [widget(binding)] }))
    }
    // 有 `variableId` 时 `deviceId` 被忽略（变量自己保存时已校验过设备）。
    validateDashboardContent(dashboard({ widgets: [widget({ variableId: 'v_a', deviceId: 'not-a-device', key: '' })] }))
    await rejects(
      () => validateDashboardContent(dashboard({ widgets: [widget({ variableId: 'has space' })] })),
      '大屏组件绑定的变量标识不合法',
    )
    // 只有设备：`key` 必填，`maxAgeMillis` 缺省 30000、范围 1000…3600000。
    for (const key of [undefined, null, 3, '   ', 'x'.repeat(256)]) {
      await rejects(
        () => validateDashboardContent(dashboard({ widgets: [widget({ deviceId: 'd_1', key })] })),
        'key 缺失或超出长度限制',
      )
    }
    for (const maxAgeMillis of [999, 3_600_001, 0, -1]) {
      await rejects(
        () => validateDashboardContent(dashboard({ widgets: [widget({ deviceId: 'd_1', key: 'temperature', maxAgeMillis })] })),
        '设备绑定的有效时间应为 1 秒至 1 小时',
      )
    }
    // 缺键 / `null` 与**非数值**都取默认 30 秒：Kotlin 是 `as? Number ?: 30000L`，
    // 一个字符串型的 `maxAgeMillis` 在那边同样是「没给」而不是「给了错值」。
    // 端点值 1000 与 3_600_000 本身合法（闭区间）。
    for (const maxAgeMillis of [undefined, null, '30000', 'x', true, 1000, 3_600_000]) {
      validateDashboardContent(dashboard({ widgets: [widget({ deviceId: 'd_1', key: 'temperature', maxAgeMillis })] }))
    }
  })
})

/** 六种组件类型 → 各自一份最小合法组件（`rect` 都在合法范围）。 */
const DASHBOARD_TYPES = ['SYMBOL', 'SCREEN_REF', 'CHART', 'METRIC', 'TEXT', 'CLOCK'] as const

function widgetOf(type: string): Record<string, unknown> {
  const base = { id: `w_${type.toLowerCase()}`, type, rect: [0, 0, 100, 100] }
  if (type === 'SYMBOL') return { ...base, symbol: 'valve' }
  if (type === 'SCREEN_REF') return { ...base, viewId: 'screen_a' }
  if (type === 'CHART') return { ...base, chart: 'LINE', sources: [] }
  if (type === 'TEXT') return { ...base, text: 'hello' }
  // `METRIC` / `CLOCK` 没有专属字段。
  return base
}

describe('validateDashboardReferences：引用宽度两支', () => {
  const variable = { id: '681511170000000901', code: 'v_a', name: 'v_a', kind: 'VARIABLE', revision: '0', content: {} }
  const screen = { id: '681511170000000902', code: 'screen_a', name: '首页', kind: 'SCREEN', revision: '0', content: {} }

  test('变量按 **id** 比、画面按 **code** 比（两者都命中时放行）', () => {
    const content = dashboard({
      widgets: [
        { id: 'w_a', type: 'CHART', rect: [0, 0, 1, 1], chart: 'LINE', sources: [{ variableId: '681511170000000901' }] },
        { id: 'w_b', type: 'SCREEN_REF', rect: [0, 0, 1, 1], viewId: 'screen_a' },
      ],
    })
    validateDashboardReferences(content, [variable, screen] as never)
  })

  test('变量用 code 引用（写成了 `v_a` 而不是 id）→ 拒，文案不带标识', async () => {
    const content = dashboard({
      widgets: [{ id: 'w_a', type: 'CHART', rect: [0, 0, 1, 1], chart: 'LINE', sources: [{ variableId: 'v_a' }] }],
    })
    await rejects(
      () => validateDashboardReferences(content, [variable, screen] as never),
      '大屏引用了不存在或不属于当前租户的变量',
    )
  })

  test('画面用 id 引用（写成了 id 而不是 code）→ 拒', async () => {
    const content = dashboard({
      widgets: [{ id: 'w_a', type: 'SCREEN_REF', rect: [0, 0, 1, 1], viewId: '681511170000000902' }],
    })
    await rejects(
      () => validateDashboardReferences(content, [variable, screen] as never),
      '大屏引用了不存在或不属于当前租户的画面',
    )
  })

  test('候选集里没有该种 kind 的行时，任何引用都算悬空', async () => {
    const content = dashboard({
      widgets: [{ id: 'w_a', type: 'SCREEN_REF', rect: [0, 0, 1, 1], viewId: 'screen_a' }],
    })
    // 只给变量，不给画面 → 画面那一支拒（与「库里没有画面」是同一个结果）。
    await rejects(
      () => validateDashboardReferences(content, [variable] as never),
      '大屏引用了不存在或不属于当前租户的画面',
    )
  })

  test('变量先于画面判（两样都悬空时报变量）', async () => {
    const content = dashboard({
      widgets: [
        { id: 'w_a', type: 'CHART', rect: [0, 0, 1, 1], chart: 'LINE', sources: [{ variableId: 'nope' }] },
        { id: 'w_b', type: 'SCREEN_REF', rect: [0, 0, 1, 1], viewId: 'nope' },
      ],
    })
    await rejects(
      () => validateDashboardReferences(content, [] as never),
      '大屏引用了不存在或不属于当前租户的变量',
    )
  })

  test('没有引用的大屏对空候选集也放行（不是「候选集空就拒」）', () => {
    validateDashboardReferences(dashboard(), [] as never)
  })
})

// ---------------------------------------------------------------------------
// 流程
// ---------------------------------------------------------------------------

/** 一个流程节点。 */
function node(nodeId: string, type: string, config: Record<string, unknown> = {}): Record<string, unknown> {
  return { nodeId, type, config }
}

describe('validateFlowContent：六组判据的次序', () => {
  test('版本：缺键 / 0 / 2 / 字符串 `1` 都是「应为 1」', async () => {
    for (const version of [undefined, null, 0, 2, '1']) {
      await rejects(
        () => validateFlowContent({ nodes: [], connections: [], ...(version === undefined ? {} : { version }) }),
        '流程协议版本应为 1',
      )
    }
  })

  test('节点与连线列表：缺键 / 非数组各有自己那一句', async () => {
    for (const nodes of [undefined, null, {}, 'x']) {
      await rejects(() => validateFlowContent({ version: 1, nodes, connections: [] }), '流程缺少节点列表')
    }
    for (const connections of [undefined, null, {}, 'x']) {
      await rejects(() => validateFlowContent({ version: 1, nodes: [], connections }), '流程缺少连线列表')
    }
  })

  test('节点 300 / 连线 600 是闭区间上限', async () => {
    const nodes = (count: number): readonly unknown[] => Array.from({ length: count }, (_, index) => node(`n_${index}`, 'LOG'))
    validateFlowContent({ version: 1, nodes: nodes(300), connections: [] })
    await rejects(() => validateFlowContent({ version: 1, nodes: nodes(301), connections: [] }), '一个流程最多放置 300 个节点')
    // 连线上限：两个节点之间允许重复连线（Kotlin 只判端点存在，不判重复）。
    const many = Array.from({ length: 601 }, () => ({ fromNodeId: 'n_0', toNodeId: 'n_1' }))
    validateFlowContent({ version: 1, nodes: nodes(2), connections: many.slice(0, 600) })
    await rejects(
      () => validateFlowContent({ version: 1, nodes: nodes(2), connections: many }),
      '一个流程最多放置 600 条连线',
    )
  })

  test('节点标识：「不是字符串」（缺键）与「形状/唯一」是两句', async () => {
    for (const nodeId of [undefined, null, 3, {}, []]) {
      await rejects(
        () => validateFlowContent({ version: 1, nodes: [{ nodeId, type: 'LOG', config: {} }], connections: [] }),
        '流程节点缺少标识',
      )
    }
    for (const nodeId of ['has space', 'a.b', 'x'.repeat(81), '']) {
      await rejects(
        () => validateFlowContent({ version: 1, nodes: [{ nodeId, type: 'LOG', config: {} }], connections: [] }),
        '流程节点标识需唯一且使用字母、数字、下划线和连字符',
      )
    }
    await rejects(
      () => validateFlowContent({
        version: 1, nodes: [node('n_a', 'LOG'), node('n_a', 'LOG')], connections: [],
      }),
      '流程节点标识需唯一且使用字母、数字、下划线和连字符',
    )
  })

  test('节点不是对象 → 「应为对象」；类型不在白名单 → 文案带类型名', async () => {
    for (const element of [1, 'x', [], null, true]) {
      await rejects(
        () => validateFlowContent({ version: 1, nodes: [element], connections: [] }),
        '流程节点应为对象',
      )
    }
    // 十一种类型都认。
    const types = ['INJECT', 'INTERVAL', 'CONDITION', 'FUNCTION', 'DEVICE_READ', 'DEVICE_WRITE', 'DELAY', 'LOG', 'WS_OUT', 'SCREEN_ACTION', 'SCRIPT']
    for (const type of types) {
      const config = type === 'DEVICE_READ' || type === 'DEVICE_WRITE'
        ? { deviceId: 'd_1' }
        : type === 'SCRIPT' ? { scriptCode: 's_a' } : {}
      validateFlowContent({ version: 1, nodes: [node('n_a', type, config)], connections: [] })
    }
    // 文案带 `$type`：拼错的大写名与「这个版本还不支持」在日志里必须能分开。
    await rejects(
      () => validateFlowContent({ version: 1, nodes: [node('n_a', 'log')], connections: [] }),
      '流程节点类型不在允许范围内：log',
    )
    // 不是字符串时用 `String(...)` 投影，`null` 就印成 `null`。
    await rejects(
      () => validateFlowContent({ version: 1, nodes: [{ nodeId: 'n_a', type: null }], connections: [] }),
      '流程节点类型不在允许范围内：null',
    )
  })

  test('配置：缺键与 `null` 都当空对象，非对象才是错', async () => {
    for (const config of [undefined, null]) {
      validateFlowContent({ version: 1, nodes: [{ nodeId: 'n_a', type: 'LOG', config }], connections: [] })
    }
    for (const config of [[], 'x', 3, true]) {
      await rejects(
        () => validateFlowContent({ version: 1, nodes: [{ nodeId: 'n_a', type: 'LOG', config }], connections: [] }),
        '流程节点配置应为对象',
      )
    }
  })

  test('设备节点要 `deviceId`（空白也算缺）', async () => {
    for (const type of ['DEVICE_READ', 'DEVICE_WRITE']) {
      for (const config of [{}, { deviceId: '' }, { deviceId: '   ' }, { deviceId: 3 }, { deviceId: null }]) {
        await rejects(
          () => validateFlowContent({ version: 1, nodes: [node('n_a', type, config)], connections: [] }),
          '设备节点缺少设备标识',
        )
      }
      validateFlowContent({ version: 1, nodes: [node('n_a', type, { deviceId: 'd_1' })], connections: [] })
    }
  })

  test('脚本节点要合法 `scriptCode`（两句分开：缺失 / 不合法）', async () => {
    for (const config of [{}, { scriptCode: '' }, { scriptCode: '   ' }, { scriptCode: 3 }]) {
      await rejects(
        () => validateFlowContent({ version: 1, nodes: [node('n_a', 'SCRIPT', config)], connections: [] }),
        '脚本节点缺少脚本标识',
      )
    }
    for (const scriptCode of ['1abc', 'has space', 'a.b', 'x'.repeat(81), '中文']) {
      await rejects(
        () => validateFlowContent({ version: 1, nodes: [node('n_a', 'SCRIPT', { scriptCode })], connections: [] }),
        '脚本节点的脚本标识不合法',
      )
    }
    validateFlowContent({ version: 1, nodes: [node('n_a', 'SCRIPT', { scriptCode: 's_a' })], connections: [] })
  })

  test('连线：三项形状 + 端点不存在（文案带箭头）', async () => {
    const nodes = [node('n_a', 'LOG'), node('n_b', 'LOG')]
    for (const element of [1, 'x', [], null]) {
      await rejects(
        () => validateFlowContent({ version: 1, nodes, connections: [element] }),
        '流程连线应为对象',
      )
    }
    await rejects(
      () => validateFlowContent({ version: 1, nodes, connections: [{ toNodeId: 'n_b' }] }),
      '流程连线缺少起点',
    )
    await rejects(
      () => validateFlowContent({ version: 1, nodes, connections: [{ fromNodeId: 'n_a' }] }),
      '流程连线缺少终点',
    )
    await rejects(
      () => validateFlowContent({ version: 1, nodes, connections: [{ fromNodeId: 'n_a', toNodeId: 'nope' }] }),
      '流程连线端点不存在：n_a -> nope',
    )
    await rejects(
      () => validateFlowContent({ version: 1, nodes, connections: [{ fromNodeId: 'nope', toNodeId: 'n_b' }] }),
      '流程连线端点不存在：nope -> n_b',
    )
    // 自环也是环。
    await rejects(
      () => validateFlowContent({ version: 1, nodes, connections: [{ fromNodeId: 'n_a', toNodeId: 'n_a' }] }),
      '流程存在环，数据流必须是有向无环图',
    )
  })

  test('环检测：四种形状（直接环 / 三点环 / 菱形复用合法 / 反向链合法）', async () => {
    const chain = [node('n_a', 'LOG'), node('n_b', 'LOG'), node('n_c', 'LOG')]
    // 三点环 a → b → c → a。
    await rejects(
      () => validateFlowContent({
        version: 1,
        nodes: chain,
        connections: [
          { fromNodeId: 'n_a', toNodeId: 'n_b' },
          { fromNodeId: 'n_b', toNodeId: 'n_c' },
          { fromNodeId: 'n_c', toNodeId: 'n_a' },
        ],
      }),
      '流程存在环，数据流必须是有向无环图',
    )
    // 菱形：a → b、a → c、b → d、c → d。同一个节点出现在两条分支里是**合法复用**。
    const diamond = [node('n_a', 'LOG'), node('n_b', 'LOG'), node('n_c', 'LOG'), node('n_d', 'LOG')]
    validateFlowContent({
      version: 1,
      nodes: diamond,
      connections: [
        { fromNodeId: 'n_a', toNodeId: 'n_b' },
        { fromNodeId: 'n_a', toNodeId: 'n_c' },
        { fromNodeId: 'n_b', toNodeId: 'n_d' },
        { fromNodeId: 'n_c', toNodeId: 'n_d' },
      ],
    })
    // 反向链 c → b → a 同样合法。
    validateFlowContent({
      version: 1,
      nodes: chain,
      connections: [
        { fromNodeId: 'n_c', toNodeId: 'n_b' },
        { fromNodeId: 'n_b', toNodeId: 'n_a' },
      ],
    })
  })

  test('端点存在先于环检测（悬空连线不会被 DFS 崩成 500）', async () => {
    // 一条悬空连线 + 一个真环：实现如果先跑环检测，`outgoing.get('nope')` 会是
    // `undefined`（`nodeIds` 里没有它），`!.push` 直接抛 TypeError。
    await rejects(
      () => validateFlowContent({
        version: 1,
        nodes: [node('n_a', 'LOG'), node('n_b', 'LOG')],
        connections: [
          { fromNodeId: 'nope', toNodeId: 'n_b' },
          { fromNodeId: 'n_a', toNodeId: 'n_b' },
          { fromNodeId: 'n_b', toNodeId: 'n_a' },
        ],
      }),
      '流程连线端点不存在：nope -> n_b',
    )
  })
})

// ---------------------------------------------------------------------------
// 脚本
// ---------------------------------------------------------------------------

describe('validateScriptContent：源码 → 说明', () => {
  test('源码：缺键 / 非文本 / 空白都是「不能为空」', async () => {
    for (const source of [undefined, null, 3, '', '   ', '\n\t ']) {
      await rejects(() => validateScriptContent({ source }), '脚本源码不能为空')
    }
  })

  test('源码 65536 是闭区间上限', async () => {
    validateScriptContent(script({ source: 'x'.repeat(65_536) }))
    await rejects(
      () => validateScriptContent(script({ source: 'x'.repeat(65_537) })),
      '脚本源码不得超过 65536 个字符',
    )
  })

  test('说明：缺键与 `null` 放行，非文本 / 超 200 / 含控制字符各报一句', async () => {
    for (const description of [undefined, null]) {
      validateScriptContent(script({ description }))
    }
    for (const description of [3, {}, [], true]) {
      await rejects(() => validateScriptContent(script({ description })), '脚本说明应为文本')
    }
    validateScriptContent(script({ description: 'x'.repeat(200) }))
    // 超长与含控制字符共用一句（Kotlin 写在同一个 `if` 里）。
    for (const description of ['x'.repeat(201), 'a\nb', 'a\tb', 'a\u0000b']) {
      await rejects(() => validateScriptContent(script({ description })), '脚本说明不得超过 200 个字符')
    }
  })

  test('源码先于说明（两份都坏时报源码）', async () => {
    await rejects(
      () => validateScriptContent({ source: '', description: 'x'.repeat(201) }),
      '脚本源码不能为空',
    )
    await rejects(
      () => validateScriptContent({ source: 'x'.repeat(65_537), description: 3 }),
      '脚本源码不得超过 65536 个字符',
    )
  })
})

// ---------------------------------------------------------------------------
// 控制逻辑
// ---------------------------------------------------------------------------

describe('validateControlLogicContent：三句形状（比前端那份松，刻意照抄 Kotlin）', () => {
  test('最小合法文档通过', async () => {
    await validateResourceContent('CONTROL_LOGIC', controlLogic())
  })

  test('版本：缺键 / 0 / 2 / `"1"` / 1.5 都是同一句', async () => {
    for (const version of [undefined, null, 0, 2, '1', 1.5]) {
      await rejects(
        () => validateResourceContent('CONTROL_LOGIC', { fbd: {}, sfc: {}, ...(version === undefined ? {} : { version }) }),
        '控制逻辑需要版本 1 的 FBD 与 SFC 文档',
      )
    }
  })

  test('`fbd` 与 `sfc` 各自要是对象（数组与 `null` 都不算）', async () => {
    for (const fbd of [undefined, null, [], 'x', 3]) {
      await rejects(
        () => validateResourceContent('CONTROL_LOGIC', controlLogic({ fbd })),
        '控制逻辑需要版本 1 的 FBD 与 SFC 文档',
      )
    }
    for (const sfc of [undefined, null, [], 'x', 3]) {
      await rejects(
        () => validateResourceContent('CONTROL_LOGIC', controlLogic({ sfc })),
        '控制逻辑需要版本 1 的 FBD 与 SFC 文档',
      )
    }
    // 空对象是合法文档 —— 更细的校验属于前端与引用守卫，不在这三句里。
    await validateResourceContent('CONTROL_LOGIC', { version: 1, fbd: {}, sfc: {} })
  })
})
