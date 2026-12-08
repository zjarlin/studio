/**
 * `compileAssemblyPlan()` 的**接线**守卫：它必须真的被那三处调用。
 *
 * ## 为什么单独立一个文件
 *
 * `assembly-plan.test.ts` 证明的是「判据本身对」；这一份证明的是「判据被用上了」。
 * 两者会分别退化，而且退化方式完全不同：
 *
 * | 退化 | 症状 | 哪一份能抓 |
 * | --- | --- | --- |
 * | 判据写错 | 抛错文案/条件与 Kotlin 不符 | `assembly-plan.test.ts` |
 * | 判据写了但没接 | 端点行为**回退到修前**，单元测试全绿 | **本文件** |
 *
 * 第二行是这一轮修的真实处境：三条端点在空装配上都给了「成功」的响应，而
 * `DevicePlans.compile` 在 Kotlin 侧明明拦着。只补判据而不接线，等于没修。
 *
 * ## 判据是「同一份空装配」
 *
 * 三条端点都吃同一个 `AssemblyView`：无本体模型、无组件。修前的三种表现：
 *
 * | 端点 | 修前 | 修后（= JVM） |
 * | --- | --- | --- |
 * | `ThingDescriptionService.describe()` | 200 + 空 TD | 400 设备尚未配置物模型 |
 * | `TelemetryQueryService.preview()` | 200 `[]` | 400 设备尚未配置物模型 |
 * | `GET /thing/properties/{key}`（走 `preview()`） | 400 属性 x 不属于当前设备 | 400 设备尚未配置物模型 |
 */
import { describe, expect, test } from 'bun:test'
import type { AssemblyView } from '../../shared/assembly.ts'
import { ThingDescriptionService } from '../service/thing-description-service.ts'
import { TelemetryQueryService } from '../service/telemetry-query-service.ts'

/** 空装配：`iot_node` 在、`iot_assembly_state` 没有 → revision `'0'`。 */
const EMPTY_VIEW: AssemblyView = {
  nodeId: '9001',
  owner: { kind: 'DEVICE', id: 'dev-1' },
  revision: '0',
  configuration: {
    expectedRevision: '0',
    modelId: null,
    productId: null,
    components: [],
    connections: [],
    properties: [],
    actions: [],
    events: [],
    enabled: false,
    protocol: null,
    connectionId: null,
  },
  models: [],
  interactions: [],
}

/** 只提供 `view()` 的视图服务替身：三条端点真正的取数已被别的用例覆盖。 */
const views = { view: async () => EMPTY_VIEW }

const messageOf = async (work: () => Promise<unknown>): Promise<string> => {
  try {
    await work()
  } catch (error) {
    return (error as { message?: string }).message ?? ''
  }
  throw new Error('期望抛错，但调用成功了')
}

describe('空装配下三条端点都先撞「设备尚未配置物模型」', () => {
  test('ThingDescriptionService.describe()（= GET /assembly/description）', async () => {
    // `effective` 传 `null`：判据必须在用到它**之前**就抛，否则这条会以 TypeError 绿。
    const service = new ThingDescriptionService(views as never, null as never)
    expect(await messageOf(() => service.describe('device', 'dev-1', '7', 'http://x'))).toBe('设备尚未配置物模型')
  })

  test('TelemetryQueryService.preview()（= POST /assembly/read）', async () => {
    // 第二个参数是 `db`：判据在取数之前，所以传 `null` 也应当照抛。
    const service = new TelemetryQueryService(null as never, views as never)
    expect(await messageOf(() => service.preview('device', 'dev-1', '7', null))).toBe('设备尚未配置物模型')
  })

  test('`component` 选点先于 plan 校验（Kotlin 控制器那段 `when` 在 preview 之前）', async () => {
    // 实测 `:48099` 同一份空装配：
    //   `?component=%20` / `?component=core` → 本体尚未配置可读点位
    //   `?component=%20core%20`              → 组件不属于当前设备
    // 若把 `compileAssemblyPlan(view)` 提到选点之前，这两支都会变成
    // 「设备尚未配置物模型」——也就是这一轮修前的样子。
    const service = new TelemetryQueryService(null as never, views as never)
    expect(await messageOf(() => service.preview('device', 'dev-1', '7', ' ')))
      .toBe('本体尚未配置可读点位')
    expect(await messageOf(() => service.preview('device', 'dev-1', '7', 'core')))
      .toBe('本体尚未配置可读点位')
    expect(await messageOf(() => service.preview('device', 'dev-1', '7', ' core ')))
      .toBe('组件不属于当前设备')
    // `component` 缺省才轮到 plan。
    expect(await messageOf(() => service.preview('device', 'dev-1', '7', null)))
      .toBe('设备尚未配置物模型')
  })

  test('产品那一条也先撞 400（产品导出 TD 的拒绝文案在 plan 之后）', async () => {
    // Kotlin 的顺序：`require(owner.kind == DEVICE)` 在前，所以产品仍然是
    // 「产品请导出物模型…」。这一条守着「别把 plan 校验提到产品判据之前」。
    const service = new ThingDescriptionService(views as never, null as never)
    expect(await messageOf(() => service.describe('product', 'p-1', '7', 'http://x')))
      .toBe('产品请导出物模型，设备实例才能导出 Thing Description')
  })
})
