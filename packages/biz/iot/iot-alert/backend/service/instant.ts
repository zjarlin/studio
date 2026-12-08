/**
 * JDK `Instant.parse()` 判据的**兼容入口**。
 *
 * 实现已经搬到 `@zjarlin/platform-wire/backend`：装配历史的 `from/to` 也要用同一份
 * 规则，而 `iot-device` 不该为了一个时间解析去依赖 `iot-alert`。这里保留同名薄导出，
 * 让本包既有的 import 与测试不必跟着搬。
 *
 * 判据本身（年份位数、偏移形状、`24:00:00`、`23:59:60` 闰秒）见
 * `packages/common/infra/platform-wire/backend/instant.ts`。
 */
export { instantMillisOrNull } from '@zjarlin/platform-wire/backend'
