/**
 * 契约端点里 `device` 嵌套对象上**非有限数**的判据（`declaration.ts` 的
 * `deviceViewOf()`）。
 *
 * ## 为什么这里要单独一份
 *
 * 判据与 `iot-device` 的 `doubleOf()` 是**同一条规则的两份实现** —— 跨包 import
 * 会把 `iot-device` 的业务模型拖进 `system` 域（依赖方向相反）。两份实现之间的
 * 漂移不会在任何编译期报错：只有「产品/设备四组端点」或「告警/事件端点」其中
 * 一侧的响应会静默少一个键。
 *
 * 实测（`:48099`）：
 *
 * | 端点 | `rated_current = 'Infinity'` 时 |
 * | --- | --- |
 * | `/iot/device/get` | `"ratedCurrent": "Infinity"`（带引号） |
 * | `/iot/fault-alarm/get` 的 `device` | 同上 |
 * | `/iot/device-event/page` 的 `device` | 同上 |
 *
 * 而 `latitude`（`numeric` / `BigDecimal`）那一侧相反：`'Infinity'` 写不进 PG
 * （`numeric field overflow`）、`'NaN'` 让 JVM 读该行**直接 500** —— 所以那一档
 * 在 TS 这里给「键缺席」，是**有意偏离**（不去复刻整个端点崩）。
 *
 * ## 纯函数，不碰库
 *
 * `deviceViewOf()` 收的是一行原始值，没有容器也没有 SQL —— 判据本身在这里，
 * 「有没有被用上」由 `contract-associations.ts` 的接线保证（`ASSOCIATION_SCOPE`
 * 把 `iot_device` 指到这个函数），那一层由 `contract-read.test.ts` 对着真 PG 打。
 */
import { describe, expect, test } from 'bun:test'
import { deviceViewOf } from '../backend/model/declaration.ts'

/** 一行最小的设备（`id` 恒在，`node_type` 是 NOT NULL 列）。 */
const BASE = { id: '2127385843275091968', nodeType: 'DEVICE' } as const

describe('`double precision` 列：非有限数是带引号的字符串', () => {
  /**
   * 三条都测：`Number()` 对 `Infinity` / `-Infinity` / `NaN` 全部返回非有限数，
   * 写成 `'Infinity'` 一档会让另外两条都拿到 `'Infinity'`（同一个键，值错了）。
   */
  test('`Infinity` / `-Infinity` / `NaN` 各自成串（`number` 输入，PG 驱动的形状）', () => {
    expect(deviceViewOf({ ...BASE, ratedCurrent: Infinity }).ratedCurrent).toBe('Infinity')
    expect(deviceViewOf({ ...BASE, ratedCurrent: -Infinity }).ratedCurrent).toBe('-Infinity')
    expect(deviceViewOf({ ...BASE, ratedCurrent: Number.NaN }).ratedCurrent).toBe('NaN')
    expect(deviceViewOf({ ...BASE, topologyLimitCurrent: Infinity }).topologyLimitCurrent).toBe('Infinity')
  })

  test('文本输入走同一条判据（带空格的 `Infinity` 要 trim 后比较）', () => {
    expect(deviceViewOf({ ...BASE, ratedCurrent: 'Infinity' }).ratedCurrent).toBe('Infinity')
    // 不 trim 这一格会走成「非法值 → 键缺席」：`Number(' NaN ')` 是 `NaN`，
    // 而 `text !== 'NaN'` 用的是未 trim 的原文。
    expect(deviceViewOf({ ...BASE, ratedCurrent: ' NaN ' }).ratedCurrent).toBe('NaN')
    expect(deviceViewOf({ ...BASE, topologyLimitCurrent: '-Infinity' }).topologyLimitCurrent).toBe('-Infinity')
  })

  test('有限值照出数字（判据不能顺手改坏正常值）', () => {
    const view = deviceViewOf({ ...BASE, ratedCurrent: 3.5, topologyLimitCurrent: '4.5' })
    expect(view.ratedCurrent).toBe(3.5)
    expect(view.topologyLimitCurrent).toBe(4.5)
  })

  /**
   * 非数字文本仍然缺席。
   *
   * 真库上不可达（`float8` 拒收 `'abc'`），但 `normalizeDeviceConfig` 走的是同一份
   * `numberOf()` 家族、来源是 `jsonb` —— 那边什么都存得下。判据在两种印象上一致：
   * 读不成数字就「没有值」，不是 `0`、不是 `NaN`。
   */
  test('非数字文本仍然缺席（不是 0、也不是 `NaN`）', () => {
    const view = deviceViewOf({ ...BASE, ratedCurrent: 'abc', topologyLimitCurrent: 'x' })
    expect(Object.keys(view)).not.toContain('ratedCurrent')
    expect(Object.keys(view)).not.toContain('topologyLimitCurrent')
  })
})

describe('`numeric` 列：非有限数不出键（两档的分界线）', () => {
  /**
   * 这一条是「两份实现必须逐字同步」的**可观测判据**：如果 `iot-device` 那边把
   * `doubleOf` 顺手也套到 `latitude` 上，而这里没跟着改，两侧就会分叉；反过来
   * 把这里改成 `doubleOf` 也会立刻红。
   *
   * ## 为什么 `BigDecimal` 那一档是「缺席」而不是「字符串」或「500」
   *
   * 实测（`:48099`，直接打库）：
   *
   * | 值 | 能否落进 `numeric(19,2)` | JVM 读该行 |
   * | --- | --- | --- |
   * | `'Infinity'` | **不能**（`numeric field overflow`） | —（进不了库） |
   * | `'NaN'` | 能 | **500**（`Bad value for type BigDecimal : NaN`） |
   *
   * 所以 `numeric` 列上不存在「读成字符串」那种情形。TS 对 `NaN` 给 200 + 键
   * 缺席是**有意偏离**（不复刻一次未捕获异常把整个端点打成 500），记在台账的
   * 「有意偏离」里。
   *
   * ⚠️ 早前台账写的是「`BigDecimal` 没有无穷所以判空」—— 那是**猜的**，
   * 逐值实测推翻了它（`Infinity` 是 PG 拒收、`NaN` 是读就崩，两种都不是判空）。
   */
  test('`latitude` / `longitude` 的 `Infinity` / `NaN` 都不出键', () => {
    const keys = Object.keys(deviceViewOf({ ...BASE, latitude: Infinity, longitude: 'NaN' }))
    expect(keys).not.toContain('latitude')
    expect(keys).not.toContain('longitude')
  })

  test('有限值照出数字', () => {
    const view = deviceViewOf({ ...BASE, latitude: 1.5, longitude: '2.5' })
    expect(view.latitude).toBe(1.5)
    expect(view.longitude).toBe(2.5)
  })
})
