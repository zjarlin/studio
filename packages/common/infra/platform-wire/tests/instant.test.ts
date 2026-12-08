import { describe, expect, test } from "bun:test"

import { instantMillisOrNull } from "../backend/instant.ts"

/**
 * JDK `Instant.parse()`（`DateTimeFormatter.ISO_INSTANT`）的判据。
 *
 * 这些断言原先住在 `iot-alert` 的静默窗口用例里，搬过来是因为装配历史的
 * `from/to` 也用同一份实现：两条业务线共用一条协议判据，测试就该跟着实现在
 * 线协议包里，而不是留在某一个业务包的测试里。
 *
 * JDK 侧口径来自 Temurin 21.0.10 实测；关键差异是 `Date.parse` 会接受
 * 无时区日期（按 UTC 零点），而 `Instant.parse` 抛 `DateTimeParseException`。
 */
describe("JDK Instant.parse 判据", () => {
  test("仅日期、无时区、24 时非法位置与非闰秒 :60 都拒绝", () => {
    expect(instantMillisOrNull("2026-12-06")).toBeNull()
    expect(instantMillisOrNull("2026-12-06T08:00:00")).toBeNull()
    expect(instantMillisOrNull("2026-12-06 08:00:00Z")).toBeNull()
    expect(instantMillisOrNull("2026-12-06T24:00:01Z")).toBeNull()
    expect(instantMillisOrNull("2026-12-06T10:60:00Z")).toBeNull()
    expect(instantMillisOrNull("2026-12-06T10:30:60Z")).toBeNull()
    expect(instantMillisOrNull("")).toBeNull()
    expect(instantMillisOrNull("not-a-time")).toBeNull()
  })

  test("带偏移、大小写 t/z、24:00:00 与 23:59:60 闰秒按 JDK 接受", () => {
    expect(instantMillisOrNull("2026-12-06T08:00:00+08:00")).toBe(Date.UTC(2026, 11, 6, 0, 0, 0))
    expect(instantMillisOrNull("2026-12-06t08:00:00z")).toBe(Date.UTC(2026, 11, 6, 8, 0, 0))
    expect(instantMillisOrNull("2026-12-06T24:00:00Z")).toBe(Date.UTC(2026, 11, 7, 0, 0, 0))
    // 闰秒按 JDK 语义归到同一分钟的第 59 秒，不产生额外一秒。
    expect(instantMillisOrNull("2026-12-06T23:59:60Z")).toBe(Date.UTC(2026, 11, 6, 23, 59, 59))
  })

  test("小数秒最多 9 位、纳秒截到毫秒；`.Z` 这种空小数合法", () => {
    expect(instantMillisOrNull("2026-12-06T08:00:00.123456789Z")).toBe(Date.UTC(2026, 11, 6, 8, 0, 0, 123))
    expect(instantMillisOrNull("2026-12-06T08:00:00.Z")).toBe(Date.UTC(2026, 11, 6, 8, 0, 0))
    expect(instantMillisOrNull("2026-12-06T08:00:00.1234567890Z")).toBeNull()
    // `24:00:00.001` 不是「次日零点」——JDK 拒绝非零小数。
    expect(instantMillisOrNull("2026-12-06T24:00:00.001Z")).toBeNull()
  })

  test("年份符号：`SignStyle.EXCEEDS_PAD` 只在超过 4 位时允许 `+`", () => {
    expect(instantMillisOrNull("9999-12-06T00:00:00Z")).not.toBeNull()
    expect(instantMillisOrNull("10000-12-06T00:00:00Z")).toBeNull()
    expect(instantMillisOrNull("+9999-12-06T00:00:00Z")).toBeNull()
    expect(instantMillisOrNull("+10000-12-06T00:00:00Z")).not.toBeNull()
    expect(instantMillisOrNull("-999-12-06T00:00:00Z")).toBeNull()
    expect(instantMillisOrNull("-0999-12-06T00:00:00Z")).not.toBeNull()
  })

  test("偏移只接受 `+HH:MM` / `+HH:MM:SS`，上限 18:00", () => {
    expect(instantMillisOrNull("2026-12-06T08:00:00+0800")).toBeNull()
    expect(instantMillisOrNull("2026-12-06T08:00:00+08")).toBeNull()
    expect(instantMillisOrNull("2026-12-06T08:00:00+18:00")).not.toBeNull()
    expect(instantMillisOrNull("2026-12-06T08:00:00+18:00:01")).toBeNull()
    expect(instantMillisOrNull("2026-12-06T08:00:00+19:00")).toBeNull()
  })

  test("日历判据按真实月长（含闰年）", () => {
    expect(instantMillisOrNull("2024-02-29T00:00:00Z")).not.toBeNull()
    expect(instantMillisOrNull("2026-02-29T00:00:00Z")).toBeNull()
    expect(instantMillisOrNull("2026-04-31T00:00:00Z")).toBeNull()
    expect(instantMillisOrNull("2026-13-01T00:00:00Z")).toBeNull()
  })
})
