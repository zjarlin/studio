/**
 * 「谁引用了这个资产」的判据 —— 逐条照抄 Kotlin `ScadaAssetValidation.references()`
 * 与它用到的六个集合函数（`drawingVariables` / `drawingApis` /
 * `drawingActionReferences` / `dashboardVariables` / `dashboardScreens` /
 * `controlVariables`）。
 *
 * ## 为什么这一段必须逐字复刻
 *
 * 它是 `POST /delete-resource` 的**唯一业务阻断**：删一个位号前，任何一张画面、
 * 一块大屏、一段控制逻辑或一个脚本只要还按 id/code 指着它，就必须 409 拒掉。
 * 少判一条的实际后果不是「文案不同」，而是**删掉之后画面静默变成 BAD**：
 * 图纸节点上的 `binding.variableId` 指向一个 `deleted=1` 的行，
 * 运行态查不到读数，用户在画布上看到一屏「--」而没有任何报错。
 *
 * 反过来的风险同样真实：**多判**一条会让用户删不掉一个「其实没人引用」的资产，
 * 而去手改库。所以每一条分支的边界（哪个 kind 对哪个 kind、按 id 还是按 code、
 * 字符串字面量与注释算不算引用）都照抄，不做「更聪明」的推广。
 *
 * ## 为什么这些函数不放进 service
 *
 * 它们不认表、不认租户、不认权限，只认一份 `content` JSON 的形状 —— 是纯函数。
 * service 里只留编排。`studio/AGENTS.md` 的「功能文件只写编排」正是这条。
 *
 * 与 Kotlin 的**唯一**实现差异在 `escaped()`：Kotlin 用 `Regex.escape`，JS 侧手写
 * 一份（`RegExp.escape` 在 `lib: ESNext` 之外不稳定，而这个包的 tsconfig 只开
 * `ESNext`）。资产标识本来就被 `validateHeader` 限成 `[A-Za-z_][A-Za-z0-9_]*`，
 * 转义实际是空操作 —— 留着是为了「以后放宽标识规则时不会静默变成通配」。
 */
import type { ScadaAssetView } from '../shared/index.ts'

/** 一份资产内容（JSON 对象）。 */
type Content = Record<string, unknown>

/** `Map<*, *>` 的等价物：非对象（含数组、null）一律回 `null`，调用方据此短路。 */
function objectOf(value: unknown): Content | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Content)
    : null
}

/** `List<*>` 的等价物：不是数组就当空列表 —— 与 Kotlin `?: emptyList()` 同一处置。 */
function listOf(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : []
}

/** `as? String` 的等价物：只认字符串本身，数字/布尔的 `String(...)` 不算。 */
function textOf(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

/** 对象里的某个键在转成对象之后取 —— `(x as? Map<*, *>)?.get(key)`。 */
function nested(value: unknown, key: string): unknown {
  return objectOf(value)?.[key]
}

/**
 * 图纸对象：`scadaDrawing.nodes` **加** `scadaDrawing.shapes`。
 *
 * 两个都算：`shapes` 是后加的图元形状（管道、阀门这类），它们与 `nodes` 一样能绑
 * 位号、绑接口、挂事件。只查 `nodes` 会让「删掉一个只被管道绑定的位号」放行 ——
 * 那条管道随后在画布上不再变色。
 */
function drawingObjects(content: Content): readonly unknown[] {
  const drawing = objectOf(content.scadaDrawing)
  return [...listOf(drawing?.nodes), ...listOf(drawing?.shapes)]
}

/** 图纸对象上绑定的位号 id。 */
export function drawingVariables(content: Content): readonly string[] {
  const ids = new Set<string>()
  for (const object of drawingObjects(content)) {
    const id = textOf(nested(nested(object, 'binding'), 'variableId'))
    if (id !== null) ids.add(id)
  }
  return [...ids]
}

/**
 * 图纸里**按 code 引用、且没有内联快照**的图元。
 *
 * `symbolSnapshot` 非空的节点自带固定版本定义，不该被库里更新的一版顶掉 ——
 * 那是「发布时定版」的语义，与「补齐历史快照」是两件事。所以这里也**只读
 * `nodes`、不读 `shapes`**：`shapes` 是装饰形状，它上面的 `symbol` 不是图元引用
 * （与 Kotlin `drawingSymbols()` 同一条取舍，见 `ScadaAssetValidation.kt:655`）。
 *
 * 与 {@link drawingVariables} 的分工值得留意：那一条读 `nodes + shapes`，
 * 这一条只读 `nodes`。两份判据服务两件事（「删位号会不会打断画面」与
 * 「发布快照要带哪些图元定义」），把它们合成一个函数会让其中一件事悄悄变宽。
 *
 * 三处边界都照 Kotlin 的 `as? String` + `orEmpty()` 之后的行为：非对象的节点跳过、
 * `symbol` 不是字符串跳过（数字 `3` 不算标识）、空串跳过。Kotlin 会把 `""` 收进
 * 集合（`""` 是合法 `String`），但那个标识在库里永远查不到，收进来只会让
 * `pageAssets()` 多一个恒空的分支 —— 跳过是更窄的等价。
 */
export function drawingSymbols(content: Content): readonly string[] {
  const codes = new Set<string>()
  for (const node of listOf(objectOf(content.scadaDrawing)?.nodes)) {
    const item = objectOf(node)
    if (item === null) continue
    const snapshot = item.symbolSnapshot
    if (snapshot !== null && snapshot !== undefined) continue
    const code = textOf(item.symbol)
    if (code !== null && code.length > 0) codes.add(code)
  }
  return [...codes]
}

/** 图纸对象上绑定的接口资产标识（`binding.api.code`）。 */
export function drawingApis(content: Content): readonly string[] {
  const codes = new Set<string>()
  for (const object of drawingObjects(content)) {
    const code = textOf(nested(nested(nested(object, 'binding'), 'api'), 'code'))
    if (code !== null) codes.add(code)
  }
  return [...codes]
}

/** 一条事件动作指向的资产。`type` 是**资产 kind**，不是动作类型。 */
export interface DrawingActionReference {
  readonly type: string
  readonly code: string
}

/**
 * 图纸事件动作引用到的资产。
 *
 * 四类动作 → 四种资产，映射写死在 Kotlin `drawingActionReferences()` 的 `when` 里，
 * 这里逐字对应：
 *
 * | 动作 | 引用字段 | 指向的 kind |
 * | --- | --- | --- |
 * | `RUN_FLOW` | `flowKey` | `FLOW` |
 * | `RUN_SCRIPT` | `scriptCode` | `SCRIPT` |
 * | `OPEN_SCREEN` | `screenKey` | `SCREEN` |
 * | `HTTP_REQUEST` | `apiKey` | `API` |
 *
 * 其余动作（`WRITE_DEVICE` / `SET_VARIABLE` / `SHOW_MESSAGE`…）不引用资产。
 */
export function drawingActionReferences(content: Content): readonly DrawingActionReference[] {
  const seen = new Map<string, DrawingActionReference>()
  for (const object of drawingObjects(content)) {
    for (const binding of listOf(nested(object, 'eventBindings'))) {
      for (const action of listOf(nested(binding, 'actions'))) {
        const reference = actionReferenceOf(objectOf(action))
        if (reference !== null) {
          seen.set(`${reference.type}\u0000${reference.code}`, reference)
        }
      }
    }
  }
  return [...seen.values()]
}

function actionReferenceOf(action: Content | null): DrawingActionReference | null {
  if (action === null) return null
  switch (action.type) {
    case 'RUN_FLOW': {
      const code = textOf(action.flowKey)
      return code === null ? null : { type: 'FLOW', code }
    }
    case 'RUN_SCRIPT': {
      const code = textOf(action.scriptCode)
      return code === null ? null : { type: 'SCRIPT', code }
    }
    case 'OPEN_SCREEN': {
      const code = textOf(action.screenKey)
      return code === null ? null : { type: 'SCREEN', code }
    }
    case 'HTTP_REQUEST': {
      const code = textOf(action.apiKey)
      return code === null ? null : { type: 'API', code }
    }
    default:
      return null
  }
}

/**
 * 大屏引用的位号 id：组件绑定 **加** 图表数据源。
 *
 * `sources` 是趋势图/表格的取数列表，它们不经过 `binding` ——
 * 只查 `binding` 会让「删掉一个只被趋势图取数的位号」放行。
 */
export function dashboardVariables(content: Content): readonly string[] {
  const ids = new Set<string>()
  for (const widget of listOf(content.widgets)) {
    const id = textOf(nested(nested(widget, 'binding'), 'variableId'))
    if (id !== null) ids.add(id)
    for (const source of listOf(nested(widget, 'sources'))) {
      const sourceId = textOf(nested(source, 'variableId'))
      if (sourceId !== null) ids.add(sourceId)
    }
  }
  return [...ids]
}

/** 大屏内嵌的画面标识：只有 `type='SCREEN_REF'` 的组件带 `viewId`。 */
export function dashboardScreens(content: Content): readonly string[] {
  const codes = new Set<string>()
  for (const widget of listOf(content.widgets)) {
    const item = objectOf(widget)
    if (item?.type !== 'SCREEN_REF') continue
    const code = textOf(item.viewId)
    if (code !== null) codes.add(code)
  }
  return [...codes]
}

/**
 * 控制逻辑引用的位号 id：FBD 与 SFC 两种图共用同一套「标签 = 稳定变量身份」。
 *
 * 两种模式都要查：`content.fbd` 与 `content.sfc` 可能同时存在（切换模式时旧图保留），
 * 只查当前模式会让「切回旧模式后引用的位号」被删掉。
 */
export function controlVariables(content: Content): readonly string[] {
  const ids = new Set<string>()
  for (const mode of ['fbd', 'sfc']) {
    for (const tag of listOf(nested(objectOf(content[mode]) ?? undefined, 'tags'))) {
      const id = textOf(nested(tag, 'variableId'))
      if (id !== null) ids.add(id)
    }
  }
  return [...ids]
}

/**
 * 「`asset` 是否引用了 `target`」—— 删除前的唯一阻断判据。
 *
 * 六条分支照抄 Kotlin `ScadaAssetValidation.kt:1116`，每条的**边界**都有实测过的事故背景：
 *
 * 1. **接口变量 → 接口**：按 code 而不是 id（接口变量存的是标识）；不阻断的话变量会静默变 BAD。
 * 2. **流程 → 脚本**：只看 `type='SCRIPT'` 节点的 `config.scriptCode`。
 * 3. **画面 → 图元 / 位号 / 事件目标 / 接口**：图元按 code（图纸存的是 code），
 *    其余按 id 或事件里的 code。
 * 4. **控制逻辑 → 位号**：按 id。
 * 5. **大屏 → 位号 / 画面**：位号按 id、画面按 code。
 * 6. **表达式类（脚本 `source`、其它 `expression` / `body`）→ 位号 / 函数**：
 *    词边界匹配，且**先剔掉字符串字面量与行注释** —— 否则「注释里提到 nh3n」
 *    会让用户删不掉那个位号。
 */
export function references(asset: ScadaAssetView, target: ScadaAssetView): boolean {
  const content = asset.content
  // 1. 接口变量按接口标识引用接口资产：删接口前必须拦住，否则变量会静默变成 BAD。
  if (asset.kind === 'VARIABLE' && content.source === 'API') {
    return target.kind === 'API' && content.api === target.code
  }
  // 2. 流程里的脚本节点调用租户脚本。
  if (asset.kind === 'FLOW' && target.kind === 'SCRIPT') {
    return listOf(content.nodes).some((node) => {
      const item = objectOf(node)
      return item?.type === 'SCRIPT' && nested(item.config, 'scriptCode') === target.code
    })
  }
  // 3. 画面。
  if (asset.kind === 'SCREEN') {
    if (target.kind === 'SYMBOL') {
      // 图元按 code 引用；**不看** `symbolSnapshot`（那条分支属于「发布时定版」，
      // 与「库里还有没有人指着它」是两件事 —— 快照节点已经不依赖库里这一版了，
      // 但 Kotlin 这里仍然算引用，因为它是 `nodes.any { symbol == code }`。
      return listOf(objectOf(content.scadaDrawing)?.nodes)
        .some((node) => objectOf(node)?.symbol === target.code)
    }
    return drawingVariables(content).includes(target.id)
      || drawingActionReferences(content)
        .some((reference) => reference.type === target.kind && reference.code === target.code)
      || (target.kind === 'API' && drawingApis(content).includes(target.code))
  }
  // 4. 控制逻辑只看位号。
  if (asset.kind === 'CONTROL_LOGIC') {
    return target.kind === 'VARIABLE' && controlVariables(content).includes(target.id)
  }
  // 5. 大屏：位号按 id、画面按 code。
  if (asset.kind === 'DASHBOARD') {
    return dashboardVariables(content).includes(target.id)
      || (target.kind === 'SCREEN' && dashboardScreens(content).includes(target.code))
  }
  // 6. 表达式：脚本引用整段源码，其它资产引用 `expression` / `body`。
  const expression = asset.kind === 'SCRIPT'
    ? textOf(content.source)
    : textOf(content.expression) ?? textOf(content.body)
  if (expression === null) {
    return false
  }
  // 字符串字面量和行注释不是资产引用：`// 采集 nh3n` 不该让那个位号删不掉。
  const source = expression.replace(/"(?:[^"\\]|\\.)*"|'[^\r\n]*/g, ' ')
  // 函数局部参数不引用租户变量（否则一个叫 `value` 的形参会锁住同名位号）。
  if (target.kind === 'VARIABLE' && listOf(content.params).includes(target.code)) {
    return false
  }
  // 函数名后面必须跟 `(`：否则 `flow_a` 会命中 `flow_abc`。
  const suffix = target.kind === 'FUNCTION' ? '\\s*\\(' : '\\b'
  return new RegExp(`\\b${escaped(target.code)}${suffix}`).test(source)
}

/** `Regex.escape` 的等价物：所有正则元字符加反斜杠。 */
function escaped(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
