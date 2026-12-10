/**
 * 保真数字标记（`JSON.rawJSON`）的原文提取。
 *
 * `iot-device` 的运行时、读侧与前端快照都需要「这个值是不是保真标记」：装配事件
 * 阈值在请求反序列化时被包成标记（超出安全整数范围的裸数字），读回 JSON 列时
 * 保真解析也会重建它。判据只在零依赖的 `@zjarlin/json-kit/shared` 有一份，这里
 * 做一个包内入口：后端与浏览器都能直接复用，不把 HTTP 适配层或线协议包拖进前端。
 *
 * 注意它只认真正的标记（原型为 `null`、只有一个 `rawJSON` 字符串），普通业务
 * 对象即使恰好带 `rawJSON` 键也不会被误认。
 */
export { jsonTokenText, rawJsonNumber, parseJsonPreservingUnsafeIntegers } from '@zjarlin/json-kit/shared'
