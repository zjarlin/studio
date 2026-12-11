/**
 * 节点求值的第一族：`POST /preview`（函数/变量试算）与
 * `POST /control-preview`（FBD/SFC 试算）。
 *
 * 对应 Kotlin：
 *
 * | Kotlin | 这里 |
 * | --- | --- |
 * | `ScadaAssetPreview.evaluate()`（`ScadaAssetPreview.kt:47`） | {@link ScadaPreviewService.preview} |
 * | `ScadaAssetPreview.control()`（`:28`） | {@link ScadaPreviewService.control} |
 * | `ScadaAssetStore.previewState()`（`ScadaAssetStore.kt:723`） | `ScadaAssetService#previewState` |
 * | `ScadaAssetStore.controlPreviewState()`（`:707`） | `ScadaAssetService#controlPreviewState` |
 * | `NodeScadaEvaluator` + `runner.mjs` 的 `preview` / `control-preview` / `control-devices` 动作 | 直接调 `@zjarlin/scada-evaluator/assets.mjs` |
 *
 * ## 为什么不起 Node 子进程
 *
 * JVM 侧必须起子进程：Kotlin 没有 JS 运行时，`runner.mjs` 是「同一份解释器在另一侧
 * 执行」的唯一手段。TS 宿主自己就是 Bun，`assets.mjs` 是可 import 的 ESM ——
 * 起子进程只会多一次序列化、多一个 3 秒超时、多一份「子进程读不到宿主状态」的
 * 缺口，而**语义一字不差**（`runner.mjs` 的 `preview` / `control-preview` 两个动作
 * 就是一句 `previewResource(...)` / `previewControl(...)`）。
 *
 * 于是这里不做「等价实现」，而是调**同一个函数**：`runner.mjs` 那层薄壳存在的理由
 * 是进程边界，不是算法。`tests/preview.test.ts` 因此可以拿真库真资产直接对拍。
 *
 * ## 遥测端口为什么是「调用期解析」
 *
 * `observations` 必须是真的设备采样 —— 求值器只消费快照，它自己不发请求。
 * 拿到快照的唯一途径是 `iot-assembly` 的 `TelemetryQueryService.latest()`，
 * 而 `scada-asset` **不依赖** `@zjarlin/iot-device-ui`（两个包互不依赖，
 * 让「组态」与「装配」保持可分别交付）。
 *
 * 所以这里声明一个端口（{@link TELEMETRY_LATEST}），宿主在组合根把它绑成
 * `TelemetryQueryService` 的 `latest`。三条约束与 `iot-assembly` 的
 * `DEVICE_PREVIEW` 逐字同源（`telemetry-query-service.ts:45-66` 有完整的实测账）：
 *
 * 1. **必须调用期解析**（`resolveService`），不能构造注入：`@inject` 会让
 *    `getAll(ApiController)` 在端口缺席时整体抛出（整站 404），
 *    `@optionalInject` 会被 eager 单例钉死成 `undefined`（端口到了也不回头）。
 * 2. **缺席是正常形态**：浏览器内嵌后端没有采集 worker，那时端口没人绑。
 * 3. **缺席时绝不补零**：让位号走「没有采样」那条路，特征值原样报 `MISSING`。
 *    补一个 `GOOD` 的 0 会让画布显示一个从未发生过的工况 —— 这是这一族端点里
 *    唯一不能将就的地方。
 */
import { inject, getServiceOptional, Single } from '@zjarlin/cordis-ext/backend'
import { platformError, visitTenantIdOf, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import {
  controlInputs,
  previewControl,
  previewResource,
  type ResourcePreview,
} from '@zjarlin/scada-evaluator/assets.mjs'
import type {
  ScadaAssetView,
  ScadaControlPreviewInput,
  ScadaPreviewInput,
  ScadaPreviewResult,
  ScadaPreviewView,
  ScadaVariableReading,
} from '../shared/index.ts'
import { ScadaAssetService } from './asset-service.ts'

/**
 * 「按资产 id 取当前租户的设备采样」端口。
 *
 * 形状就是 `TelemetryQueryService.latest(kind, id, tenantId)` 的子集：返回
 * `Observation[]`（`{ id, sampledAt, sample: { key, value, quality, sourceTimeMillis } }`），
 * 而那正是 `assets.mjs` 的 `observations[deviceId]` 要的东西
 * （`assets.mjs:700` 那一句 `observations[config.deviceId]?.find(item => item.sample.key === config.key)`）。
 *
 * 声明成 `readonly unknown[]` 而不是 `readonly Observation[]`：`Observation` 的类型住在
 * `iot-assembly`，而本包**不能**依赖它（见文件头）。求值器同样只按
 * `item.sample.key` / `.quality` / `.value` / `.sourceTimeMillis` / `.sampledAt` 读它，
 * 所以这里的窄化点与求值器完全一致，不多也不少。
 */
export interface ScadaTelemetryLatest {
  latest(kind: 'device' | 'product', id: string, tenantId: string | null): Promise<readonly unknown[]>
}

/**
 * {@link ScadaTelemetryLatest} 的 DI token。
 *
 * `Symbol.for(...)` 而不是 `Symbol(...)`：宿主与功能包可能来自不同的模块实例
 * （打包产物里尤其如此），只有全局注册表的 key 才能对齐。
 */
export const TELEMETRY_LATEST: unique symbol = Symbol.for('zjarlin.scada.telemetry-latest')

/**
 * 试算读库之后的中间结果（Kotlin `ScadaPreviewState`）。
 *
 * `assets` **不含画面**：一份工程里 500 张画面可能是几百 KB 到几 MB，而试算
 * 只需要变量、函数、控制逻辑与图元目录。Kotlin 那句
 * `state.assets.filter { it.kind != "SCREEN" }` 是性能取舍，不是语义取舍 ——
 * 画面本来也不参与表达式求值。
 *
 * `resource` 是**草稿**（还没落库的那一条）：新建时它的 id 是 `draft:<code>`，
 * 求值器要靠这个 id 把它插进引用图（`analyzeAssetReferences`），所以它必须非空。
 */
export interface ScadaPreviewState {
  readonly revision: string
  readonly assets: readonly ScadaAssetView[]
  readonly resource: ScadaAssetView
  readonly devices: ReadonlySet<string>
}

/** 控制逻辑试算的中间结果（Kotlin 用同一个 `ScadaPreviewState`，`resource` 是已保存的那条）。 */
export type ScadaControlPreviewState = ScadaPreviewState

/**
 * 试算服务。
 *
 * 只注入 `ScadaAssetService`：读库、授权、校验、锁、草稿拼装全在那一侧
 * （与 Kotlin 的 `ScadaAssetPreview(store, telemetry, evaluator)` 同一个分工）——
 * 这里只做三件求值器才需要的事：算设备集、取采样、调求值器。
 */
@Single()
export class ScadaPreviewService {
  constructor(@inject(ScadaAssetService) private readonly assets: ScadaAssetService) {}

  /**
   * 遥测端口 —— **调用期**解析，构造期不碰（理由见 {@link TELEMETRY_LATEST}）。
   */
  private get telemetry(): ScadaTelemetryLatest | undefined {
    return getServiceOptional(TELEMETRY_LATEST)
  }

  /** `POST /preview`：拿已保存的库当世界，把草稿插进去算一次，一个字节都不写。 */
  async preview(context: HttpContext, input: ScadaPreviewInput): Promise<ScadaPreviewView> {
    const state = await this.assets.previewState(context, input)
    // 设备集按 Kotlin 的三步取：草稿替换同 id 的已保存版本 → 只认 `VARIABLE` 且
    // `source === "DEVICE"` → **只留本租户可用设备**。
    //
    // 最后那一步不是优化而是语义：`telemetry.latest()` 对别的租户的设备回 403
    // （`AssemblyViewService.ownerNodeId()` 里那一句）。不过滤的话，一份引用了
    // 别租户设备的草稿会让「试算」变成 403，而 Kotlin 那边它是一个 `MISSING` 读数
    // —— 用户在试算面板上该看到「这台设备没有采样」，不是「你没权限」。
    const resources = [
      ...state.assets.filter((asset) => asset.id !== state.resource.id),
      state.resource,
    ]
    const devices = new Set<string>()
    for (const asset of resources) {
      if (asset.kind !== 'VARIABLE' || asset.content.source !== 'DEVICE') continue
      const deviceId = asset.content.deviceId
      if (typeof deviceId === 'string' && state.devices.has(deviceId)) devices.add(deviceId)
    }
    const observations = await this.observationsOf(context, devices, state.devices)
    const now = Date.now()
    const result = previewResource(
      state.resource as never,
      [...input.arguments] as never,
      state.assets as never,
      observations,
      now,
    ) as ResourcePreview
    return {
      tenantRevision: state.revision,
      evaluatedAt: now,
      result: resultOf(result, now),
    }
  }

  /**
   * `POST /control-preview`：试算**已保存的**控制逻辑（FBD 或 SFC 其中一张图）。
   *
   * 与 {@link preview} 的三处差别，每一处都是 Kotlin 的形状：
   *
   * 1. 设备集**由求值器算**（`controlInputs()`，等价于 runner 的 `control-devices`）：
   *    控制逻辑按变量 id 绑定，只有它自己知道这次要读哪些位号。
   * 2. 设备集里出现本租户之外的设备是 **403**（Kotlin `AuthorizationException`），
   *    而不是「当作没有采样」—— 一张图能帮人探出别人有哪些设备 id 这件事本身
   *    就是越权。{@link preview} 那边不判是因为它先**过滤**掉了，口径一致。
   * 3. `controlInputs()` 抛错**不吞**：文档写坏（`控制逻辑变量不存在：X`、
   *    `请选择控制逻辑及图类型`）在 Kotlin 上是子进程非零退出 → 500。这里让它
   *    照原样冒到适配器，得到同一句 `服务器内部错误`。
   */
  async control(
    context: HttpContext,
    input: ScadaControlPreviewInput,
  ): Promise<ScadaPreviewView> {
    const state = await this.assets.controlPreviewState(context, input)
    const mode = input.mode as 'fbd' | 'sfc'
    // `controlInputs()` 的返回是「这次要求值的位号资产」（含传递依赖），
    // 与 runner 的 `control-devices` 只差最后两句 map/filter。
    const planned = controlInputs(state.resource as never, state.assets as never, mode) as readonly ScadaAssetView[]
    const devices = new Set<string>()
    for (const asset of planned) {
      if (asset.content.source !== 'DEVICE') continue
      // `String(...)` 而不是 `as string`：`deviceId` 是任意 JSON 标量，
      // 数字形态的 `deviceId` 在 Kotlin 那边也会被 Jackson 转成文本再比。
      devices.add(String(asset.content.deviceId))
    }
    for (const deviceId of devices) {
      if (!state.devices.has(deviceId)) {
        throw platformError('authorization', '控制逻辑引用了当前租户外的设备')
      }
    }
    const observations = await this.observationsOf(context, devices, state.devices)
    const now = Date.now()
    const result = previewControl(
      state.resource as never,
      state.assets as never,
      observations,
      now,
      mode,
      (input.state ?? null) as never,
      input.singleStep,
    )
    return {
      tenantRevision: state.revision,
      evaluatedAt: now,
      result: resultOf(result as ResourcePreview, now),
    }
  }

  /**
   * 一批设备的采样快照（`observations[deviceId]`）。
   *
   * 三处细节都照 Kotlin `devices.associateWith { telemetry.latest(...) }`：
   *
   * 1. **串行**：Kotlin 的 `associateWith` 里是 `suspend` 调用，`Semaphore(2)`
   *    把整条 `evaluate()` 限成两次并发。这里没有并发语义要守，串行最简单，
   *    而且设备数通常是个位数（一张图的直接绑定）。
   * 2. **端口缺席 = 空表**：不是「每台设备一个空数组」，是**整个 map 空**。
   *    差别在求值器的判据上：`observations[deviceId]` 为 `undefined` 与
   *    `[]` 都会落到 `设备暂无有效采样`（`MISSING`），但空表更诚实 ——
   *    「我根本没去查」与「查了但没有点」是两件事。
   * 3. **租户号取调用上下文**：`latest(kind, id, tenantId)` 的第三参是归属判据，
   *    而 Kotlin 那边由 `AssemblyOwner` + `callContext` 隐式给出。传 `null`
   *    会让归属校验退化成「任何租户都行」，那是这一族端点里最不该放宽的一处。
   */
  private async observationsOf(
    context: HttpContext,
    devices: ReadonlySet<string>,
    owned: ReadonlySet<string>,
  ): Promise<Record<string, unknown[]>> {
    const telemetry = this.telemetry
    if (telemetry === undefined || devices.size === 0) return {}
    const tenantId = visitTenantIdOf(context)
    // `observations` 的元素类型是**可变**数组而不是 `readonly unknown[]`：
    // `assets.d.mts` 把 `observations` 声明成 `Record<string, unknown[]>`，
    // 而 `readonly` 的数组不能赋给可变数组（TS2345「readonly 不能赋给可变类型」）。
    // 求值器只读它，所以这里 `[...]` 拷一份是可接受的代价（设备数是个位数）。
    const observations: Record<string, unknown[]> = {}
    for (const deviceId of devices) {
      // 双保险：`/preview` 已按 `owned` 过滤过，`/control-preview` 判过 403。
      // 走到这里还被排除的设备不该再问库 —— 那一问会拿到 403，把一次
      // 「设备不在本租户」变成一条 500 日志。
      if (!owned.has(deviceId)) continue
      observations[deviceId] = [...await telemetry.latest('device', deviceId, tenantId)]
    }
    return observations
  }
}

/**
 * 把求值器的返回值收成契约形状（Kotlin `readValue(output, ScadaPreviewResult)`）。
 *
 * 两件必做的事：
 *
 * 1. **`sampledAt` 必须是有限数**。求值器在「采样时间戳解析失败」那条路径上会把
 *    `NaN` 传出来（`assets.mjs:703` 的 `Date.parse(row.sampledAt)` 可能是 `NaN`），
 *    而 `JSON.stringify(NaN)` 给的是 `null` —— 前端声明的是 `sampledAt: number`，
 *    收到 `null` 之后 `now - sampledAt` 变成 `NaN`，「这份值有多旧」直接失效。
 *    兜成 `now` 是诚实的：那一刻它确实被判成「现在这个值不可用」。
 * 2. **`inputs` 补 `alarm: 'NORMAL'`**：解释器给的 `VariableReading` **没有**告警字段
 *    （`assets.d.mts:26` 写着「告警状态由宿主按位号告警限判定」）。契约里
 *    {@link ScadaVariableReading} 的 `alarm` 恒存在（Kotlin 默认 `NORMAL`），
 *    少一个字段会让前端 `reading.alarm === 'NORMAL'` 静默变成 `false`。
 *
 * 其余字段**原样透出**，包括 `message` 缺省时不给键：Kotlin 的
 * `ScadaPreviewResult.message: String? = null` 在 Jackson 的默认包含策略下会
 * 序列化成 `"message": null`，而前端只做 `message ? ... : ...` 判断 ——
 * 两种情况等价，省一个键更省流量（与 `runtime-service.ts` 的 `values` 同口径）。
 */
function resultOf(result: ResourcePreview, now: number): ScadaPreviewResult {
  const sampledAt = Number.isFinite(result.sampledAt) ? result.sampledAt : now
  return {
    value: result.value,
    quality: result.quality,
    sampledAt,
    ...(result.message === undefined ? {} : { message: result.message }),
    inputs: (result.inputs ?? []).map(readingOf),
  }
}

/** 解释器的 `VariableReading` → 契约的 {@link ScadaVariableReading}（只补 `alarm` 的缺省）。 */
function readingOf(reading: {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly value: unknown
  readonly quality: string
  readonly sampledAt: number
  readonly message?: string
  readonly alarm?: string
  readonly alarmLimit?: number | null
  readonly alarmLevel?: string | null
}): ScadaVariableReading {
  return {
    id: reading.id,
    code: reading.code,
    name: reading.name,
    value: reading.value,
    quality: reading.quality,
    ...(Number.isFinite(reading.sampledAt) ? { sampledAt: reading.sampledAt } : {}),
    ...(reading.message === undefined ? {} : { message: reading.message }),
    alarm: reading.alarm ?? 'NORMAL',
    ...(reading.alarmLimit === undefined || reading.alarmLimit === null
      ? {}
      : { alarmLimit: reading.alarmLimit }),
    ...(reading.alarmLevel === undefined || reading.alarmLevel === null
      ? {}
      : { alarmLevel: reading.alarmLevel }),
  }
}
