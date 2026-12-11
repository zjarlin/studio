/**
 * 「试连一次」的宿主端口（`PLC_PROBE`）。
 *
 * ## 为什么必须是端口，而不是在 HTTP 侧 `getServiceOptional(Symbol.for('plc'))`
 *
 * 实测（`iot-device/backend/runtime/plc-runtime.ts`）：`Plc4x` 实例是在
 * **它自己的 `Context` 隔离域**里起的 ——
 *
 * ```ts
 * const scope = runtime.ctx.isolate('plc')
 * runtime.fiber = await scope.plugin(Plc4x, { … })
 * runtime.plc = scope.get('plc')
 * ```
 *
 * 也就是说 plc 服务只存在于那个 isolate 的 `ctx` 上，**从来不在宿主的 `root.di`
 * 容器里**。于是「HTTP 进程里按服务名取 plc」这条路不是「有时取不到」，而是
 * **恒为 `undefined`**：写 `getServiceOptional(Symbol.for('plc'))` 会得到一个永远为空的
 * 分支，而它的症状是「试连永远报『当前进程没有装载 plc 服务』」——看起来像部署问题。
 *
 * ## 端口由谁兑现
 *
 * 采集 worker 与 HTTP **同进程**（默认形态，`HostWorkerCompiletimePlugin`）时，
 * 宿主把 `plc.probe` 绑进容器；独立进程形态（`IOT_WORKER_ENABLED=false`）没有实现，
 * 端点如实报 `DOWN` 并说明「要在采集进程里跑」。
 *
 * 这与 `DEVICE_PREVIEW` 是同一形态与同一判据：**「可能没有」的宿主能力用调用期端口，
 * 不用构造注入**（构造注入在缺席时会整站 404，或用 `@optionalInject` 被 eager 单例
 * 冻成 `undefined`，两种都是静默缺陷）。
 *
 * ## 为什么入参是「一条 URI」而不是连接配置对象
 *
 * `plc.probe()` 只认 URI 与扁平选项；试连的语义是「这段连接串通不通」。
 * 让驱动包自己把 `ConnectionConfiguration` 拼成 URI 会多出第三份拼装逻辑
 * （前两份在 `mapping/driver-mapping.ts` 与前端表单），拼错的表现是「试连通过、
 * 采集不通」。调用方（`/iot/driver/test`）只把**校验过的 URI** 传进来。
 */
import type { PlcHealth } from '@zjarlin/plc4x-ts/shared'
import { getServiceOptional } from '@zjarlin/cordis-ext/backend'

/** 试连端口：给一条完整连接串，返回三档健康结论（**不抛**）。 */
export interface PlcProbe {
  probe(uri: string): Promise<PlcHealth>
}

/**
 * `PlcProbe` 的 DI token。
 *
 * 用 `Symbol.for(...)` 而不是 `createToken()`：宿主（`backend-ts`）在另一个包、
 * 另一个进程生命周期里绑定它，两侧必须解析到**同一个** symbol。`Symbol.for` 的
 * 全局注册表给的就是这个保证；`createToken()` 造的是非注册 symbol，两边各自求值
 * 会得到两个互不相等的键，而症状是「绑了但取不到」。
 */
export const PLC_PROBE: unique symbol = Symbol.for('zjarlin.iot.plc-probe')

/** 调用期解析：返回 `undefined` 表示这个进程没有采集能力（合法形态，不是错误）。 */
export function resolvePlcProbe(): PlcProbe | undefined {
  return getServiceOptional<PlcProbe>(PLC_PROBE)
}
