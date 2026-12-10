/**
 * **JSON 值的原文保真**（`iot-device` 侧的入口）。
 *
 * 判据与实现只有一份，住在 `@zjarlin/platform-wire/backend`：响应从处理器回到客户端
 * 要过**两次** JSON 往返，其中中间那次在路由适配器里（`RouteApp.handle` 把 Elysia
 * 写出的正文读回来），所以「把数字 token 留成原文」必须是线协议层的能力 ——
 * 只放在功能包里时，单独的处理器用例能过、真实链路仍然把 19 位整数舍掉。
 *
 * ## 它解决的问题（数据错误，不是格式差异）
 *
 * | 原文 | `JSON.parse` 之后 | 后果 |
 * | --- | --- | --- |
 * | `9223372036854775807` | `9223372036854776000` | **值错**：19 位超出 double 精度 |
 * | `20.0` | `20` | 再序列化回 `20`，与 JVM 的 `20.0` 不同 |
 *
 * 本仓用它的两个调用点都是**库里的 JSONB 原文**：
 * `iot_aggregate_*` 的 `value` / `raw_value`、`iot_observed_event.data`、
 * `iot_operation.input` / `result`。前提是读侧已把列投影成文本
 * （`assembly-entities.ts` 上的 `readAs: 'text'`）—— 驱动若先把 `jsonb` 解析成
 * JS 对象，原文就已经没了，补不回来。
 */
import { exactIntegerTextAt } from '@zjarlin/json-kit/shared'

export {
  jsonSourceFidelityAvailable,
  parseJsonPreservingNumbers,
} from '@zjarlin/platform-wire/backend'

/**
 * 写 JSON 列时同时保住整数原文与 `bigint`。
 *
 * 请求体与 MQTT 报文解析会把 19 位整数的原文记在旁表里，普通
 * `JSON.stringify` 看不到旁表。PLC 的 `int64` / `uint64` 又可能直接给出
 * `bigint`，而 `JSON.stringify` 遇到它会抛 `Do not know how to serialize a BigInt`。
 * 两条路径在同一处收口：旁表命中写数字字面量，`bigint` 按十进制字符串写出。
 */
export function stringifyJsonPreservingNumbers(value: unknown): string {
  const rawJson = (JSON as unknown as { rawJSON?: (text: string) => unknown }).rawJSON
  const text = JSON.stringify(value, function replacer(this: unknown, key: string, node: unknown) {
    if (typeof node === 'bigint') return node.toString()
    if (typeof node !== 'number' || Number.isSafeInteger(node) || rawJson === undefined) return node
    const parent = this
    if (parent === null || typeof parent !== 'object') return node
    const original = exactIntegerTextAt(parent, key)
    if (original === undefined || JSON.stringify(node) === original) return node
    return rawJson(original)
  })
  return text ?? 'null'
}
