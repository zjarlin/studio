/**
 * 保真数字标记（`JSON.rawJSON`）的原文提取。
 *
 * `iot-device` 的运行时与读侧都需要「这个值是不是保真标记」：装配事件阈值在
 * 请求反序列化时被包成标记（超出安全整数范围的裸数字），读回 JSON 列时保真解析
 * 也会重建它。判据只在 `@zjarlin/platform-wire` 有一份，这里做一个包内入口：
 * 后端若干模块只需要这一小段，不必为了取一个 token 把 HTTP 适配层拖进依赖图。
 *
 * 注意它只认真正的标记（原型为 `null`、只有一个 `rawJSON` 字符串），普通业务
 * 对象即使恰好带 `rawJSON` 键也不会被误认。
 */
import { jsonTokenText } from '@zjarlin/platform-http/shared'

export { jsonTokenText }

/**
 * 把一段**合法的 JSON 数字原文**包成保真标记（`JSON.rawJSON`）。
 *
 * 事件条件阈值在请求反序列化时要保留 19 位原文：`JSON.parse` 已经把值舍成
 * 相邻的 double，唯一还能恢复的就是原文索引。这个标记在 `JSON.stringify` 时
 * 写出数字字面量（不是字符串），接口上的 `value: Any` 类型因此不变；读回 JSON
 * 列时保真解析会重建同类标记，运行期比较再由 {@link jsonTokenText} 取出原文。
 *
 * 运行期缺少 `JSON.rawJSON` 时返回 `null`，调用方退回普通值（与修复前同行为）。
 */
export function rawJsonNumber(text: string): unknown | null {
  const factory = (JSON as unknown as { rawJSON?: unknown }).rawJSON
  return typeof factory === 'function' ? (factory as (text: string) => unknown)(text) : null
}

/**
 * 解析 JSON 文本，只把**超出安全整数范围**的整数 token 换成本地保真标记。
 *
 * 为什么不用 `parseJsonPreservingNumbers()`：那个函数为了匹配 JVM 的浮点写法，
 * 会把 `20.0` 这类值也换成标记；装配 JSON 里的动作步骤值和点位参数随后会进入
 * 工程换算，标记不是 `number`，会让一条合法写入被判成「非数值」。这里只处理
 * 确实会因 `number` 中转而改变值的整数 token，浮点与安全整数原样保留。
 *
 * 非法 JSON 直接抛错，由调用方沿用原有的「坏行按缺失处理」策略。
 */
export function parseJsonPreservingUnsafeIntegers(text: string): unknown {
  return JSON.parse(text, function reviver(
    this: unknown,
    _key: string,
    node: unknown,
    context?: { readonly source?: string },
  ): unknown {
    if (typeof node !== 'number' || typeof context?.source !== 'string') return node
    if (!/^-?\d+$/.test(context.source) || Number.isSafeInteger(node)) return node
    return rawJsonNumber(context.source) ?? node
  } as never)
}
