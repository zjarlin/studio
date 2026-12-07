/**
 * `validateResource()` 剩下五支的内容校验 —— **大屏、流程、脚本、控制逻辑**，
 * 以及把它们与已有的变量/函数/图元/接口四支接成同一张分派表。
 *
 * 冻结语义来自 Kotlin `ScadaAssetValidation.kt`：
 *
 * | Kotlin | 行 | 这里 |
 * | --- | --- | --- |
 * | `validateResource()`（八支分派 + `else` 那句「该端点只管理…」） | :40 | {@link validateResourceContent} |
 * | `validateDashboardContent()` + `validateDashboardRect()` + `validateDashboardBinding()` | :511 | {@link validateDashboardContent} |
 * | `validateDashboardReferences()`（引用当前租户的变量与画面） | :615 | {@link validateDashboardReferences} |
 * | `validateFlowContent()` + `hasFlowCycle()` | :1172 / :1246 | {@link validateFlowContent} |
 * | `validateScriptContent()` | :466 | {@link validateScriptContent} |
 * | `"CONTROL_LOGIC"` 支（三句形状） | :105 | {@link validateControlLogicContent} |
 *
 * ## 为什么不再复用 `@zjarlin/scada-evaluator` 的 `validateResource()`
 *
 * 那一个（`assets.mjs:210`）是**前端**的合并校验器：它把「标识形状 + 内容形状 +
 * 引用是否存在于候选集」揉在一个函数里，而且它的判据比 Kotlin 宽（例如大屏的
 * `canvas` 缺失时它补默认值，Kotlin 直接 400 `大屏缺少画布设置`）。
 *
 * 前端宽一点是对的 —— 它让用户在画布上能先摆一块默认画布；后端必须严，
 * 因为落到库里的文档要能被运行态无条件信任。两者**不是同一件事**，所以这里
 * 逐条移植 Kotlin，而不是把前端的判据搬过来再「收紧」。
 *
 * `validateApiResource()`（`asset-validation.ts`）与 `validateVariableContent()` /
 * `validateFunctionContent()`（`asset-variable.ts`）是例外：`OnlineOpenApiContent`
 * 与 Kotlin 那两支本来就是同一份规则的两处落点，那边复用是「同一能力一份实现」，
 * 这边各自移植是「两份不同的能力」。
 */
import { platformError } from '@zjarlin/platform-http-contract/shared'
import type { ScadaAssetView } from '../shared/index.ts'
import { dashboardScreens, dashboardVariables } from './asset-references.ts'
import {
  validateApiResource,
  validateSymbolContent,
} from './asset-validation.ts'
import { validateFunctionContent, validateVariableContent } from './asset-variable.ts'

/** 一份资产内容（JSON 对象）。 */
type Content = Record<string, unknown>

/** `Map<*, *>` 的等价物：非对象（含数组、null）一律回 `null`。 */
function recordOf(value: unknown): Content | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Content)
    : null
}

/** `(x as? Number)?.toDouble()`：只认 JS number（`"1"` 不算，Kotlin 也不认）。 */
function numberOf(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/** `requireText(content, key, maximum)`：空白与超长同一句（`$key 缺失或超出长度限制`）。 */
function requireText(content: Content, key: string, maximum: number): void {
  const value = content[key]
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > maximum) {
    throw platformError('validation', `${key} 缺失或超出长度限制`)
  }
}

// ---------------------------------------------------------------------------
// 大屏（validateDashboardContent）
// ---------------------------------------------------------------------------

/** 大屏组件类型（`DASHBOARD_WIDGET_TYPES`）。 */
const DASHBOARD_WIDGET_TYPES = new Set(['SYMBOL', 'SCREEN_REF', 'CHART', 'METRIC', 'TEXT', 'CLOCK'])

/** 图表类型（`DASHBOARD_CHART_KINDS`）。 */
const DASHBOARD_CHART_KINDS = new Set(['LINE', 'BAR', 'PIE', 'GAUGE', 'RADAR'])

/** 组件标识：与画面标识同一套（允许连字符与数字开头，现场命名有 `1f_main`）。 */
const DASHBOARD_WIDGET_ID = /^[A-Za-z0-9_-]{1,80}$/

/**
 * 一块大屏的内容（Kotlin `validateDashboardContent()`，`:511`）。
 *
 * 七条判据，次序即语义：版本 → 画布 → 组件列表 → 逐个组件（标识唯一 → 类型 →
 * 位置尺寸 → 类型专属字段 → 绑定）。
 *
 * 「位置尺寸先于类型专属字段」不是随意的：`rect` 每个组件都有，缺了它是**所有**
 * 类型共同的问题；而 `symbol` / `viewId` 只有一种类型要。先报前者，用户改一处
 * 就能推进到下一个错误。
 *
 * 大屏只保存「引用与摆放」：`SYMBOL` 只存图元标识、`SCREEN_REF` 只存画面标识，
 * 内容本身不复制 —— 所以这里一个字节的图形数据都不校验，那是图元与画面各自的
 * `validateSymbolContent()` / `validateDrawingReferences()` 的事。
 */
export function validateDashboardContent(content: Content): void {
  const version = numberOf(content.version)
  if (version === null || Math.trunc(version) !== 1) {
    throw platformError('validation', '大屏协议版本应为 1')
  }
  const canvas = recordOf(content.canvas)
  if (canvas === null) {
    throw platformError('validation', '大屏缺少画布设置')
  }
  const width = numberOf(canvas.width)
  const height = numberOf(canvas.height)
  if (
    width === null || height === null
    || width < 320 || width > 8192 || height < 320 || height > 8192
  ) {
    throw platformError('validation', '大屏画布尺寸应在 320 至 8192 之间')
  }
  const widgets = content.widgets
  if (!Array.isArray(widgets)) {
    throw platformError('validation', '大屏缺少组件列表')
  }
  if (widgets.length > 300) {
    throw platformError('validation', '一个大屏最多放置 300 个组件')
  }
  const seen = new Set<string>()
  for (const value of widgets) {
    const item = recordOf(value)
    if (item === null) {
      throw platformError('validation', '大屏组件应为对象')
    }
    const id = item.id
    if (typeof id !== 'string') {
      throw platformError('validation', '大屏组件缺少标识')
    }
    // 「唯一」与「形状」共用一句：标识重复时用户要做的也是改标识。
    if (!DASHBOARD_WIDGET_ID.test(id) || seen.has(id)) {
      throw platformError('validation', '大屏组件标识需唯一且使用字母、数字、下划线和连字符')
    }
    seen.add(id)
    const type = typeof item.type === 'string' ? item.type : null
    if (type === null || !DASHBOARD_WIDGET_TYPES.has(type)) {
      throw platformError('validation', '大屏组件类型不在允许范围内')
    }
    validateDashboardRect(item.rect)
    if (type === 'SYMBOL') {
      requireText(item, 'symbol', 80)
    } else if (type === 'SCREEN_REF') {
      requireText(item, 'viewId', 80)
    } else if (type === 'CHART') {
      const chart = item.chart
      if (typeof chart !== 'string' || !DASHBOARD_CHART_KINDS.has(chart)) {
        throw platformError('validation', '图表类型不在允许范围内')
      }
      // `as? List<*> ?: emptyList()`：缺键与给 `null` 都当零个数据源，不是错误。
      const sources = Array.isArray(item.sources) ? item.sources : []
      if (sources.length > 8) {
        throw platformError('validation', '一个图表最多关联 8 个数据源')
      }
      for (const source of sources) {
        const binding = recordOf(source)
        if (binding === null) {
          throw platformError('validation', '图表数据源应为对象')
        }
        requireText(binding, 'variableId', 80)
      }
    } else if (type === 'TEXT') {
      const text = item.text
      if (typeof text !== 'string') {
        throw platformError('validation', '文本组件缺少内容')
      }
      if (text.length > 4000) {
        throw platformError('validation', '文本组件内容不得超过 4000 个字符')
      }
    }
    validateDashboardBinding(item.binding)
  }
}

/**
 * 位置尺寸：`[x, y, w, h]`（Kotlin `validateDashboardRect()`）。
 *
 * 三个判据 → 三句文案：不是四项 / 有非有限数或越界 / 宽高不是正数。第三句单独
 * 存在是因为「宽高 0」在画布上表现为「拖出来却看不见」，与「坐标写错了」
 * 是两种完全不同的修法。
 */
function validateDashboardRect(value: unknown): void {
  if (!Array.isArray(value)) {
    throw platformError('validation', '大屏组件缺少位置尺寸')
  }
  if (value.length !== 4) {
    throw platformError('validation', '大屏组件位置尺寸应为四个数值')
  }
  const numbers = value.map((item) => numberOf(item))
  if (numbers.some((item) => item === null || item < -8192 || item > 8192)) {
    throw platformError('validation', '大屏组件位置尺寸超出允许范围')
  }
  if (numbers[2]! <= 0 || numbers[3]! <= 0) {
    throw platformError('validation', '大屏组件宽高必须为正数')
  }
}

/**
 * 组件绑定（Kotlin `validateDashboardBinding()`）。
 *
 * 三种形态：
 *
 * | 形态 | 判据 |
 * | --- | --- |
 * | 没有 `binding`，或既无 `variableId` 也无 `deviceId` | 放行（纯展示组件） |
 * | 有 `variableId` | 标识形状；`deviceId` 被忽略（变量已经在保存时校验过自己的设备） |
 * | 只有 `deviceId` | 必须有 `key`（点位）且 `maxAgeMillis` 在 1 秒…1 小时 |
 *
 * 第三支的 `deviceId` 归属（这台设备在不在本租户）**不在这里**：它是
 * `validateDashboardDevices()` 的事，要查库。
 */
function validateDashboardBinding(value: unknown): void {
  const binding = recordOf(value)
  if (binding === null) {
    return
  }
  const variableId = typeof binding.variableId === 'string' ? binding.variableId : null
  const deviceId = typeof binding.deviceId === 'string' ? binding.deviceId : null
  if (variableId === null && deviceId === null) {
    return
  }
  if (variableId !== null) {
    if (!DASHBOARD_WIDGET_ID.test(variableId)) {
      throw platformError('validation', '大屏组件绑定的变量标识不合法')
    }
    return
  }
  if (deviceId !== null && deviceId.trim().length > 0) {
    requireText(binding, 'key', 255)
    const maxAge = numberOf(binding.maxAgeMillis) ?? 30_000
    if (Math.trunc(maxAge) < 1000 || Math.trunc(maxAge) > 3_600_000) {
      throw platformError('validation', '设备绑定的有效时间应为 1 秒至 1 小时')
    }
  }
}

/**
 * 大屏引用的**租户内**变量与画面（Kotlin `validateDashboardReferences()`，`:615`）。
 *
 * 两句文案刻意不带具体标识：`ScadaAssetValidation.kt` 那两句就是这句话。
 * 带标识的版本在画面那一侧（`大屏引用了不存在…：<code>`），而大屏这一支 Kotlin
 * 只给「有没有」——
 *
 * 判据的宽度也不同：变量按 **id** 比（跨租户引用等于偷读别人点位），
 * 画面按 **code** 比（画面在大屏里就是按 code 引用的）。
 */
export function validateDashboardReferences(
  content: Content,
  assets: readonly ScadaAssetView[],
): void {
  const variables = new Set(assets.filter((asset) => asset.kind === 'VARIABLE').map((asset) => asset.id))
  if (dashboardVariables(content).some((id) => !variables.has(id))) {
    throw platformError('validation', '大屏引用了不存在或不属于当前租户的变量')
  }
  const screens = new Set(assets.filter((asset) => asset.kind === 'SCREEN').map((asset) => asset.code))
  if (dashboardScreens(content).some((code) => !screens.has(code))) {
    throw platformError('validation', '大屏引用了不存在或不属于当前租户的画面')
  }
}

// ---------------------------------------------------------------------------
// 流程（validateFlowContent）
// ---------------------------------------------------------------------------

/** 流程节点类型（`FLOW_NODE_TYPES`）。`SCRIPT` 调用租户里的脚本资产。 */
const FLOW_NODE_TYPES = new Set([
  'INJECT', 'INTERVAL', 'CONDITION', 'FUNCTION',
  'DEVICE_READ', 'DEVICE_WRITE', 'DELAY', 'LOG', 'WS_OUT', 'SCREEN_ACTION',
  'SCRIPT',
])

/** 节点标识：与画面标识同一套。 */
const FLOW_NODE_ID = /^[A-Za-z0-9_-]{1,80}$/

/** 脚本节点的脚本标识（与资产标识同一套）。 */
const FLOW_SCRIPT_CODE = /^[A-Za-z_][A-Za-z0-9_]{0,79}$/

/**
 * 一份流程（Kotlin `validateFlowContent()`，`:1172`）。
 *
 * 六组判据：版本 → 节点列表（≤300）→ 连线列表（≤600）→ 逐个节点（标识唯一 →
 * 类型 → 配置是对象 → 设备节点要有 `deviceId` → 脚本节点要有合法的 `scriptCode`）
 * → 连线端点存在 → 无环。
 *
 * ## 无环为什么在最后
 *
 * 环检测要先把 `nodeIds` 与连线表建起来。放在端点存在**之前**的话，一条指向
 * 不存在节点的连线会让环检测先崩（`outgoing.getValue(from)` 抛
 * `NoSuchElementException` → 500），而用户真正该看到的是「端点不存在」。
 *
 * ## 环检测的三色标记
 *
 * `state: 1=在栈上 / 2=已完成`。用「在栈上」而不是「见过」：一个节点在两条分支里
 * 各出现一次是**合法的复用**（菱形依赖），只有回到栈上才是环。
 */
export function validateFlowContent(content: Content): void {
  const version = numberOf(content.version)
  if (version === null || Math.trunc(version) !== 1) {
    throw platformError('validation', '流程协议版本应为 1')
  }
  const nodes = content.nodes
  if (!Array.isArray(nodes)) {
    throw platformError('validation', '流程缺少节点列表')
  }
  if (nodes.length > 300) {
    throw platformError('validation', '一个流程最多放置 300 个节点')
  }
  const connections = content.connections
  if (!Array.isArray(connections)) {
    throw platformError('validation', '流程缺少连线列表')
  }
  if (connections.length > 600) {
    throw platformError('validation', '一个流程最多放置 600 条连线')
  }
  const nodeIds = new Set<string>()
  for (const value of nodes) {
    const item = recordOf(value)
    if (item === null) {
      throw platformError('validation', '流程节点应为对象')
    }
    const nodeId = item.nodeId
    if (typeof nodeId !== 'string') {
      throw platformError('validation', '流程节点缺少标识')
    }
    if (!FLOW_NODE_ID.test(nodeId) || nodeIds.has(nodeId)) {
      throw platformError('validation', '流程节点标识需唯一且使用字母、数字、下划线和连字符')
    }
    nodeIds.add(nodeId)
    const type = typeof item.type === 'string' ? item.type : null
    if (type === null || !FLOW_NODE_TYPES.has(type)) {
      // 文案里带 `$type`（Kotlin 同样是模板）：一个拼错的大写类型名与一个
      // 「这个版本还不支持的类型」在日志里必须能分开。
      throw platformError('validation', `流程节点类型不在允许范围内：${String(item.type)}`)
    }
    // `item["config"] ?: emptyMap()`：缺键与 `null` 都给空对象（`as? Map` 只判后者）。
    const rawConfig = item.config ?? {}
    const config = recordOf(rawConfig)
    if (config === null) {
      throw platformError('validation', '流程节点配置应为对象')
    }
    if (type === 'DEVICE_READ' || type === 'DEVICE_WRITE') {
      const deviceId = typeof config.deviceId === 'string' ? config.deviceId : null
      if (deviceId === null || deviceId.trim().length === 0) {
        throw platformError('validation', '设备节点缺少设备标识')
      }
    }
    if (type === 'SCRIPT') {
      const scriptCode = typeof config.scriptCode === 'string' ? config.scriptCode : null
      if (scriptCode === null || scriptCode.trim().length === 0) {
        throw platformError('validation', '脚本节点缺少脚本标识')
      }
      if (!FLOW_SCRIPT_CODE.test(scriptCode)) {
        throw platformError('validation', '脚本节点的脚本标识不合法')
      }
    }
  }
  const edges: [string, string][] = []
  for (const value of connections) {
    const item = recordOf(value)
    if (item === null) {
      throw platformError('validation', '流程连线应为对象')
    }
    const from = item.fromNodeId
    const to = item.toNodeId
    if (typeof from !== 'string') {
      throw platformError('validation', '流程连线缺少起点')
    }
    if (typeof to !== 'string') {
      throw platformError('validation', '流程连线缺少终点')
    }
    if (!nodeIds.has(from) || !nodeIds.has(to)) {
      throw platformError('validation', `流程连线端点不存在：${from} -> ${to}`)
    }
    edges.push([from, to])
  }
  if (hasFlowCycle(nodeIds, edges)) {
    throw platformError('validation', '流程存在环，数据流必须是有向无环图')
  }
}

/**
 * 有向环检测（Kotlin `hasFlowCycle()`，`:1246`）。
 *
 * 递归 DFS + 三色标记。写成递归而不是显式栈，是为了与 Kotlin 逐行对读 ——
 * 这份代码的出错方式是「某个形状漏判一个环」，而不是性能。
 */
function hasFlowCycle(nodeIds: ReadonlySet<string>, edges: readonly (readonly [string, string])[]): boolean {
  const outgoing = new Map<string, string[]>()
  for (const id of nodeIds) {
    outgoing.set(id, [])
  }
  for (const [from, to] of edges) {
    outgoing.get(from)!.push(to)
  }
  const state = new Map<string, number>()
  const visit = (id: string): boolean => {
    const current = state.get(id)
    if (current === 1) return true
    if (current === 2) return false
    state.set(id, 1)
    for (const next of outgoing.get(id)!) {
      if (visit(next)) {
        return true
      }
    }
    state.set(id, 2)
    return false
  }
  for (const id of nodeIds) {
    if (visit(id)) {
      return true
    }
  }
  return false
}

// ---------------------------------------------------------------------------
// 脚本（validateScriptContent）
// ---------------------------------------------------------------------------

/** 脚本源码上限（`SCRIPT_MAX_SOURCE`，64 KiB）。 */
const SCRIPT_MAX_SOURCE = 65536

/**
 * 一段脚本（Kotlin `validateScriptContent()`，`:466`）。
 *
 * 三条判据：源码非空白 → 源码 ≤ 64 KiB → 说明（可选）≤ 200 且不含控制字符。
 *
 * **语法校验不在这里**：它属于共享解释器（`@zjarlin/scada-evaluator/script.mjs`
 * 的 `parse()`），由引用守卫（`asset-guard.ts` → `analyzeAssetGraph()`）在保存前
 * 触发。放在这里会让「语法规则」有两处实现，而两处必然漂移。
 */
export function validateScriptContent(content: Content): void {
  const source = content.source
  if (typeof source !== 'string' || source.trim().length === 0) {
    throw platformError('validation', '脚本源码不能为空')
  }
  if (source.length > SCRIPT_MAX_SOURCE) {
    throw platformError('validation', `脚本源码不得超过 ${SCRIPT_MAX_SOURCE} 个字符`)
  }
  const description = content.description
  if (description !== undefined && description !== null) {
    if (typeof description !== 'string') {
      throw platformError('validation', '脚本说明应为文本')
    }
    if (description.length > 200 || hasControlCharacter(description)) {
      throw platformError('validation', '脚本说明不得超过 200 个字符')
    }
  }
}

/** `char.code < 32` —— 换行、制表符也算（脚本说明是单行标签）。 */
function hasControlCharacter(value: string): boolean {
  for (const char of value) {
    if (char.codePointAt(0)! < 32) {
      return true
    }
  }
  return false
}

// ---------------------------------------------------------------------------
// 控制逻辑
// ---------------------------------------------------------------------------

/**
 * 控制逻辑的**形状**（Kotlin `validateResource` 的 `"CONTROL_LOGIC"` 支，`:105`）。
 *
 * 三句判据：`version` 的数值等于 1、`fbd` 是对象、`sfc` 是对象。
 *
 * ## 为什么这里比 `control-assets.mjs` 的 `validateControlDocument()` 松得多
 *
 * 那个函数（前端 + 引用守卫用的）会逐块校验 FBD 的引脚来源、SFC 的转换与顺序步。
 * Kotlin 的 `validateResource` 只判这三句，更细的校验发生在**别处**：
 * 前端保存前跑一次 `validateControlDocument()`，后端保存前跑引用守卫
 * （`analyzeAssetGraph()` 里对 `CONTROL_LOGIC` 会调它，见 `asset-guard.ts` 文件头
 * 「控制逻辑不可用」那一行）。
 *
 * 于是这里照抄 Kotlin 的三句 —— 多加一条会让「Kotlin 能存的形状 TS 存不进去」，
 * 而那句话说不清是谁的错。
 */
export function validateControlLogicContent(content: Content): void {
  const version = numberOf(content.version)
  if (
    version === null || version !== 1
    || recordOf(content.fbd) === null || recordOf(content.sfc) === null
  ) {
    throw platformError('validation', '控制逻辑需要版本 1 的 FBD 与 SFC 文档')
  }
}

// ---------------------------------------------------------------------------
// 分派
// ---------------------------------------------------------------------------

/**
 * 一份资产内容的校验分派（Kotlin `validateResource()`，`ScadaAssetValidation.kt:40`）。
 *
 * 八支 + 一句兜底。兜底那句是**契约**：`PUT /resource` 不接受 `SCREEN`
 * （画面走 `PUT /drawings` 的整批替换），也不接受任何未知 kind。写成「未知 kind
 * 就放行」会让库里的 `kind` 出现前端认不出的值，而那些行在每次 `GET /state`
 * 里都会占一个位置却谁也画不出来。
 *
 * 异步是因为 `validateSymbolContent()` 要解码内嵌 SVG 并扫危险内容（纯内存，但要
 * `await` 保持与 Kotlin「先形状后引用」同序）。
 */
export async function validateResourceContent(kind: string, content: Content): Promise<void> {
  if (kind === 'VARIABLE') {
    validateVariableContent(content)
    return
  }
  if (kind === 'FUNCTION') {
    validateFunctionContent(content)
    return
  }
  if (kind === 'CONTROL_LOGIC') {
    validateControlLogicContent(content)
    return
  }
  if (kind === 'DASHBOARD') {
    validateDashboardContent(content)
    return
  }
  if (kind === 'FLOW') {
    validateFlowContent(content)
    return
  }
  if (kind === 'SCRIPT') {
    validateScriptContent(content)
    return
  }
  if (kind === 'SYMBOL') {
    await validateSymbolContent(content)
    return
  }
  if (kind === 'API') {
    validateApiResource(content)
    return
  }
  throw platformError('validation', '该端点只管理画面、变量、函数、大屏、流程、脚本、项目图元与接口资产')
}
