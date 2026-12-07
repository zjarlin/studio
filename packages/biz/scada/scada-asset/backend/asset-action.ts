/**
 * 画面运行态动作：`POST /actions`。
 *
 * 对应 Kotlin `ScadaActionService.execute()`（`ScadaActionService.kt:36`）。
 *
 * ## 六种 type，四种能执行、两种显式失败
 *
 * | type | 这一层 | 理由 |
 * | --- | --- | --- |
 * | `SET_VARIABLE` | **执行**：改内部变量的当前值 | 纯资产事务（`ScadaAssetStore.setInternalVariable()`，`:302`） |
 * | `WRITE_INPUT` | **执行**（解析后落成上一种，或判成 `WRITE_DEVICE`） | 交互输入的目标由已保存画面的 binding 决定，服务端复核 |
 * | `RUN_FLOW` | **执行**：`ScadaFlowService#run()`（R3.52 起流程引擎就在这个宿主里） | 入参只有一个 `value`，出参是整份 `ScadaFlowRunView` |
 * | `RUN_SCRIPT` | **执行**：`ScadaFlowService#runScript()` | 同一件事的另一半（脚本资产独立入口） |
 * | `WRITE_DEVICE` | **400 `直接写设备点位需要设备会话，TS 宿主当前未移交设备动作`** | 要 `DeviceSessionRegistry`（plc4x / mqtt 的真实连接），那是 worker 进程的资源 |
 * | `HTTP_REQUEST` | **400 `HTTP 动作需要调用者令牌透传…`** | 要 `OnlineOpenApiGateway` 与 principal token |
 *
 * 「显式失败」不是偷懒：剩下这两种在 Kotlin 上是六种 type 里的两种，只实现别的
 * 就宣称「画面动作已接通」会让运维在点下去时收到一条内部错误，而 400 + 一句写明
 * 缺什么至少告诉他们「这个宿主还没这个能力」。
 *
 * ## `RUN_FLOW` 为什么到 R3.52 才能接
 *
 * 它要的是**流程解释器**，而那正是 `GET/POST /flows/**` 那一族缺的东西。R3.52 把
 * `ScadaFlowService` 落地（含 `ScadaFlowExpression.kt` 的逐行移植）之后，这里就只剩
 * 一次委托 —— Kotlin `ScadaActionService` 也是这么写的：
 * `flows.run(required(input.flowKey, "流程标识"), mapOf("value" to input.value))`。
 *
 * 入参**只有一个** `value`（不是整张变量表）：画面上的按钮/事件能带出去的只有它。
 * 所以流程作者要知道「从画面触发时，变量表里只有 `value`」，想传更多得让流程自己
 * 用 `INJECT` 或读位号。这是 Kotlin 的协议，不是这里的简化。
 *
 * ## 为什么 `WRITE_INPUT` 要复核「服务端已保存画面」
 *
 * 前端 `ProjectDrawing.vue:487` 发的是
 * `{ type: 'WRITE_INPUT', screenCode, shapeId, value, security: { scope: 'POINT',
 * action: 'write', target: \`${screenCode}:${shapeId}\` } }` —— 三个字段**全由客户端报**。
 * 如果服务端照着它写，任何一个登录用户都能把值写进任意位号（改 `shapeId` 即可）。
 * 所以判据是：
 *
 * 1. `security` 的三项必须与 `screenCode:shapeId` 逐字相符；
 * 2. `screenCode` 必须是**本租户已保存的** `SCREEN` 资产；
 * 3. `shapeId` 必须在那张画面的 `scadaDrawing.shapes` 里；
 * 4. 那个图形必须有 `binding`，而目标（变量 / 设备点）**只取自 binding**。
 *
 * 客户端能定的只有 `value`，而 `value` 还要过图形 `input` 的安全区 / 步长归一化。
 *
 * ## 为什么数值归一化不复用 `scada-kernel` 的 `normalizeShapeInputValue()`
 *
 * 那一份是**前端**的判据（`input.mjs:73`），它在 `valueType` 缺省、`step` 缺省、
 * 越界文案上都按「界面上别报错」的取向写；Kotlin 这一侧是「校验并落库」的取向
 * （缺 `input` 直接 400 `图形未配置交互输入`、超出安全区 400 并给出区间）。
 * 两份合流会让「前端能拖到 100.4、服务端落 100」这种偏差变得看不见。
 * 所以这里按 Kotlin 逐句重写，并在用例里对拍两端的关键判据。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { platformError, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import type {
  ScadaAssetView,
  ScadaRuntimeActionInput,
  ScadaRuntimeActionResult,
  ScadaSecurityRequest,
} from '../shared/index.ts'
import { ScadaFlowService } from './asset-flow.ts'
import { ScadaAssetService } from './asset-service.ts'

/** `ScadaRuntimeActionInput.type` 的六种值（Kotlin `ScadaRuntimeActionType`）。 */
const ACTION_TYPES = new Set([
  'WRITE_INPUT',
  'WRITE_DEVICE',
  'SET_VARIABLE',
  'RUN_FLOW',
  'RUN_SCRIPT',
  'HTTP_REQUEST',
])

/** 交互输入的 `security.scope` / `security.action` 的期望值（Kotlin 两个字面量）。 */
const SECURITY_SCOPE = 'POINT'
const SECURITY_ACTION = 'write'

/** 字符串输入的字符上限（Kotlin `rawValue.length <= 10_000`）。 */
const INPUT_STRING_MAX = 10_000

/** 目标 / 流程标识 / 脚本标识 / 地址的长度上限（Kotlin `required()` 的 `<= 2048`）。 */
const TARGET_MAX = 2048

/**
 * 画面运行态动作服务（Kotlin `ScadaActionService`）。
 *
 * 注入两个服务，都只用它们的**已有方法面**：
 *
 * | 服务 | 用在哪 |
 * | --- | --- |
 * | `ScadaAssetService` | 读库、授权、那次「改内部变量」的事务（Kotlin 的 `assets: ScadaAssetStore`） |
 * | `ScadaFlowService` | `RUN_FLOW` 与 `RUN_SCRIPT`（Kotlin 的 `flows: ScadaFlowService`） |
 *
 * 剩下两种没有能力执行的动作（设备会话 / HTTP 网关）**不注入端口**：绑一个永远
 * 不存在的端口会让「这个宿主缺什么」从一句 400 变成一次启动期异常。
 *
 * 注意 `ScadaFlowService` 自己会**再判一次**写权限（Kotlin 的 `run()` 第一行也是
 * `assets.authorize(write = true)`）：两处不是冗余，与下面 `SET_VARIABLE` 那条
 * 同一个道理 —— 后者守的是「任何调用方都过这道关」，前者守的是「次序与 Kotlin 一致」。
 */
@Single()
export class ScadaActionService {
  constructor(
    @inject(ScadaAssetService) private readonly assets: ScadaAssetService,
    @inject(ScadaFlowService) private readonly flows: ScadaFlowService,
  ) {}

  /**
   * `POST /actions`：按 `type` 分派；两条可执行的走资产事务，其余四条显式失败。
   *
   * ## 为什么权限是**第一句**
   *
   * Kotlin `execute()` 的第一行就是 `assets.authorize(write = true)`，先于
   * `resolveInput()`。次序不是形式：`WRITE_INPUT` 要先读一遍已保存画面
   * （`state()` 只要求租户、不限权限），所以若把权限放到最后，
   * 一个**普通查看者**伪造 `screenCode` / `shapeId` 就能靠 400 与 403 的差别
   * 把「哪张画面存在、里面有哪些图形、图形配没配交互」一条条探出来 ——
   * 那是把资产结构当成了可探测的接口。
   *
   * 于是这里显式先判一次，`setInternalVariable()` 里还有一次（Kotlin 的
   * `setInternalVariable()` 自己也 `authorize(write = true)`）。两次不是冗余：
   * 后者守的是「任何调用方都过这道关」，前者守的是「次序与 Kotlin 一致」。
   */
  async execute(context: HttpContext, input: ScadaRuntimeActionInput): Promise<ScadaRuntimeActionResult> {
    this.assets.requireWriteAccess(context)
    if (input.type === 'WRITE_INPUT') {
      const resolved = await this.resolveInput(context, input)
      if (resolved.type === 'SET_VARIABLE') {
        const output = await this.setVariable(context, resolved.target, resolved.value)
        return { type: input.type, status: 'COMPLETED', output, priority: resolved.priority }
      }
      // 走到这里只可能是 `WRITE_DEVICE`：`resolveInput()` 的另外两支已经各自 400 了。
      throw deviceSessionMissing('画面交互输入写设备点位')
    }
    if (input.type === 'SET_VARIABLE') {
      const target = requiredTarget(input.target, '变量动作目标')
      const output = await this.setVariable(context, target, input.value)
      return { type: input.type, status: 'COMPLETED', output }
    }
    // 流程两条（Kotlin `RUN_FLOW -> flows.run(...)` / `RUN_SCRIPT -> flows.runScript(...)`）。
    //
    // 入参是 `{ value }` 这一张**只有一项**的变量表：画面上能带出去的只有它，
    // 流程作者想在流程里用别的值得自己 `INJECT` 或读位号（见文件头）。
    // 出参原样透传 —— `RUN_FLOW` 给整份 `ScadaFlowRunView`（`flowKey`/`state`/
    // `outputs`/`logs`），`RUN_SCRIPT` 给脚本的结果（`__result` 或整张变量表）。
    // 前端 `ProjectDrawing.vue` 读的是 `result.output`，两者都能直接渲染。
    if (input.type === 'RUN_FLOW') {
      const flowKey = requiredTarget(input.flowKey, '流程标识')
      const output = await this.flows.run(context, flowKey, { value: input.value ?? null })
      return { type: input.type, status: 'COMPLETED', output }
    }
    if (input.type === 'RUN_SCRIPT') {
      const scriptCode = requiredTarget(input.scriptCode, '脚本标识')
      const output = await this.flows.runScript(scriptCode, { value: input.value ?? null }, context)
      return { type: input.type, status: 'COMPLETED', output }
    }
    throw unsupported(input.type)
  }

  /**
   * 画面交互输入的解析（Kotlin `resolveInput()`，`:85`）。
   *
   * 五步，次序即语义：
   *
   * | 步 | 判据 | 少了它会怎样 |
   * | --- | --- | --- |
   * | 1 | `security` 三项与 `screenCode:shapeId` 逐字相符 | 伪造 `shapeId` 就能写别的图元绑的点 |
   * | 2 | `screenCode` 是**本租户**的 `SCREEN` | 跨租户写别人的画面 |
   * | 3 | 画面有 `scadaDrawing`、`shapes` 里有那个 id | 「图形已删但表单还在」时会写进不存在的目标 |
   * | 4 | 图形有 `input`（交互定义）与 `binding`（目标） | 一个只用来画的图元被动成了写入口 |
   * | 5 | `value` 过 `input` 的安全区 / 步长归一化 | 操作员拖出来的 0.1 精度值被静默落库 |
   *
   * 前三步用的是**库里的**画面，不是请求里的 —— 客户端只能报 id，不能报内容。
   */
  private async resolveInput(
    context: HttpContext,
    input: ScadaRuntimeActionInput,
  ): Promise<{ type: 'SET_VARIABLE' | 'WRITE_DEVICE'; target: string; value: unknown; priority: number }> {
    const screenCode = requiredText(input.screenCode, '画面标识')
    const shapeId = requiredText(input.shapeId, '图形标识')
    requireSecurity(input.security, `${screenCode}:${shapeId}`)
    const state = await this.assets.state(context)
    const screens = state.assets.filter((asset) => asset.kind === 'SCREEN' && asset.code === screenCode)
    // `singleOrNull`：同 code 两张画面是不该存在的状态（真库有唯一索引），
    // 用 `find` 会让「坏数据」在两端给出不同答案。
    const screen = screens.length === 1 ? screens[0] : undefined
    if (screen === undefined) {
      throw platformError('validation', '画面不存在或不属于当前租户')
    }
    const drawing = screen.content.scadaDrawing
    if (!isRecord(drawing)) {
      throw platformError('validation', '画面缺少图纸')
    }
    const shapes = Array.isArray(drawing.shapes) ? drawing.shapes.filter(isRecord) : []
    const matched = shapes.filter((shape) => shape.id === shapeId)
    const shape = matched.length === 1 ? matched[0] : undefined
    if (shape === undefined) {
      throw platformError('validation', '交互图形不存在')
    }
    const inputs = shape.input
    if (!isRecord(inputs)) {
      throw platformError('validation', '图形未配置交互输入')
    }
    const binding = shape.binding
    if (!isRecord(binding)) {
      throw platformError('validation', '交互图形未绑定目标')
    }
    const value = normalizeInputValue(input.value, inputs)
    const priority = integerOf(inputs.priority) ?? 0
    // 目标只取自 binding：客户端能定的只有 `value`（`shapeId` 已在第 1 步被钉死）。
    const variableId = typeof binding.variableId === 'string' ? binding.variableId : null
    if (variableId !== null) {
      const variables = state.assets.filter((asset) => asset.kind === 'VARIABLE' && asset.id === variableId)
      const variable = variables.length === 1 ? variables[0] : undefined
      if (variable === undefined) {
        throw platformError('validation', '交互输入引用的租户变量不存在')
      }
      return { type: 'SET_VARIABLE', target: variable.code, value, priority }
    }
    const deviceId = typeof binding.deviceId === 'string' ? binding.deviceId : null
    if (deviceId === null) {
      throw platformError('validation', '交互输入缺少设备标识')
    }
    const key = typeof binding.key === 'string' ? binding.key : null
    if (key === null) {
      throw platformError('validation', '交互输入缺少设备点位')
    }
    return { type: 'WRITE_DEVICE', target: `${deviceId}.${key}`, value, priority }
  }

  /** `SET_VARIABLE` 的执行：改内部变量的当前值（Kotlin `setVariable()` → `setInternalVariable()`）。 */
  private async setVariable(context: HttpContext, code: string, value: unknown): Promise<unknown> {
    await this.assets.setInternalVariable(context, code, value)
    // Kotlin 返回的是**写入的那个值**（`setVariable()` 的 `return value`），
    // 不是落库后的读数 —— 前端 `ProjectDrawing.vue` 只用它确认「写进去了」。
    return value ?? null
  }
}

/**
 * `security` 的三项判据（Kotlin `resolveInput()` 的第一句）。
 *
 * 三项必须**同时**相符：`scope === "POINT"`、`action === "write"`、
 * `target === \`${screenCode}:${shapeId}\``。分开判会让「只对上 target」这种
 * 半对的请求也通过，而那正好是伪造 `shapeId` 时最容易凑出来的一形。
 *
 * 文案是一句 `交互输入缺少匹配的 POINT/write 安全作用域` —— 不点名哪一项不对：
 * 那是给「伪造请求」的回答，逐项点明等于把服务端的判据结构交出去。
 */
function requireSecurity(security: ScadaSecurityRequest | null | undefined, target: string): void {
  if (
    security === null || security === undefined
    || security.scope !== SECURITY_SCOPE
    || security.action !== SECURITY_ACTION
    || security.target !== target
  ) {
    throw platformError('validation', '交互输入缺少匹配的 POINT/write 安全作用域')
  }
}

/**
 * 交互输入的数值归一化（Kotlin `normalizeInputValue()`，`:117`）。
 *
 * 三种 `valueType`，每一种的判据都**不许放宽**：
 *
 * | `valueType` | 判据 |
 * | --- | --- |
 * | `number`（缺省） | 有限数、落在 `safeMinimum..safeMaximum`、按 `step` 归一化后再 `coerceIn(minimum, maximum)` |
 * | `boolean` | 必须是 `true` / `false`（`1` / `"true"` 在**服务端**也拒 —— 前端的 `input.mjs` 收那些，那一份是界面宽容度） |
 * | `string` | 长度 ≤ 10000 |
 *
 * 数值归一化的三步为什么不是「四舍五入到 step 的倍数」：
 *
 * 1. `stepCount = (value - minimum) / step`，`steps = floor(stepCount + 0.5)` —— 四舍五入；
 * 2. `normalized = minimum + step * steps`；
 * 3. `coerceIn(minimum, maximum)` —— 浮点误差可能把它推到边界外**一点点**，夹回来。
 *
 * 第 3 步不做的话，`minimum = 0.1, step = 0.1, value = 0.30000000000000004` 会得到
 * 一个比 `maximum` 大 1e-16 的值，而那在 PG 的 `numeric` 列上是一个可读出来的差异。
 * Kotlin 用 `BigDecimal` 做第 2 步，这里用 `toPrecision(15)` 收尾 —— 两者在
 * 「15 位有效数字」这一档上是同一件事，而 `1e15` 以内的输入都在这个范围内
 * （前端 `validateShapeInput()` 也限制 `|值| <= 1e15`）。
 */
function normalizeInputValue(rawValue: unknown, input: Record<string, unknown>): unknown {
  const valueType = typeof input.valueType === 'string' ? input.valueType : 'number'
  if (valueType === 'number') {
    if (typeof rawValue !== 'number' || !Number.isFinite(rawValue)) {
      throw platformError('validation', '模拟值输入必须是数值')
    }
    const minimum = numberOf(input.minimum) ?? 0
    const maximum = numberOf(input.maximum) ?? 100
    const safeMinimum = numberOf(input.safeMinimum) ?? minimum
    const safeMaximum = numberOf(input.safeMaximum) ?? maximum
    const step = numberOf(input.step) ?? 1
    if (!(rawValue >= safeMinimum && rawValue <= safeMaximum)) {
      throw platformError('validation', `输入值超出安全区 ${safeMinimum}..${safeMaximum}`)
    }
    const stepCount = (rawValue - minimum) / step
    if (!Number.isFinite(stepCount)) {
      throw platformError('validation', '输入值无法按步长归一化')
    }
    const steps = Math.floor(stepCount + 0.5)
    const normalized = roundTo15(minimum + step * steps)
    if (!Number.isFinite(normalized)) {
      throw platformError('validation', '输入归一化结果不是有限数值')
    }
    return Math.min(maximum, Math.max(minimum, normalized))
  }
  if (valueType === 'boolean') {
    if (typeof rawValue !== 'boolean') {
      throw platformError('validation', '离散值输入必须是布尔值')
    }
    return rawValue
  }
  if (valueType === 'string') {
    if (typeof rawValue !== 'string' || rawValue.length > INPUT_STRING_MAX) {
      throw platformError('validation', '字符串输入格式不正确或过长')
    }
    return rawValue
  }
  throw platformError('validation', '交互输入值类型不正确')
}

/** 15 位有效数字（Kotlin `BigDecimal` 之后 `toDouble()` 的等价收尾）。 */
function roundTo15(value: number): number {
  return Number.isFinite(value) ? Number(value.toPrecision(15)) : value
}

/**
 * `target` / `screenCode` / `shapeId` 这类「必填文本」的统一判据。
 *
 * 三种失败一句文案（`X 不能为空或过长`）：空白、空串、超 2048 —— Kotlin 的
 * `required(value, name)` 就是 `trim().takeIf { it.isNotEmpty() && it.length <= 2048 }`。
 * 分开报会让「客户端漏传」与「客户端传了一个巨型串」在日志里长得不同，
 * 而两者的修法完全一样（改请求）。
 */
function requiredText(value: unknown, name: string): string {
  if (typeof value !== 'string') {
    throw platformError('validation', `${name} 不能为空或过长`)
  }
  const trimmed = value.trim()
  if (trimmed.length === 0 || trimmed.length > TARGET_MAX) {
    throw platformError('validation', `${name} 不能为空或过长`)
  }
  return trimmed
}

/** {@link requiredText} 的 `target` 版（Kotlin `required(input.target, "变量动作目标")`）。 */
function requiredTarget(value: unknown, name: string): string {
  return requiredText(value, name)
}

/** 四种「TS 宿主现在没有这个能力」的统一回答。 */
function unsupported(type: string): Error {
  if (type === 'WRITE_DEVICE') return deviceSessionMissing('直接写设备点位')
  // `RUN_FLOW` / `RUN_SCRIPT` 不在这里：R3.52 起它们由 `ScadaFlowService` 执行，
  // 走的是上面那两条分派分支。仍然留一句兜底文案而不是让它们落到「类型不受支持」：
  // 万一有人把上面两条分派删了，报出来的应该是「缺流程引擎」而不是「你传错了 type」。
  if (type === 'RUN_FLOW' || type === 'RUN_SCRIPT') {
    return platformError('validation', '流程执行需要流程引擎，TS 宿主当前未移交流程动作')
  }
  if (type === 'HTTP_REQUEST') {
    return platformError('validation', 'HTTP 动作需要调用者令牌透传，TS 宿主当前未移交 HTTP 动作网关')
  }
  // 走到这里说明 `type` 不在六种之内 —— 那是**请求形状**问题，不是能力问题，
  // 所以文案与上面四条不同（Kotlin 那边是 Jackson 的枚举反序列化失败 → 400）。
  return platformError('validation', '画面动作类型不受支持')
}

/** 设备会话缺席的那一句（`WRITE_DEVICE` 与 `WRITE_INPUT → 设备点` 共用）。 */
function deviceSessionMissing(what: string): Error {
  return platformError('validation', `${what}需要设备会话，TS 宿主当前未移交设备动作`)
}

/** 有限数才算「给了数」（`NaN` / `Infinity` 落回缺省值，与 Kotlin `as? Number` 的 `toDouble()` 同义）。 */
function numberOf(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/** 整数值（Kotlin `(input["priority"] as? Number)?.toInt()`）。 */
function integerOf(value: unknown): number | null {
  const parsed = numberOf(value)
  return parsed === null ? null : Math.trunc(parsed)
}

/** 一个 JSON 对象（不是数组、不是 `null`）。 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** `ACTION_TYPES` 的只读快照，给测试与适配层判形状用。 */
export { ACTION_TYPES }
