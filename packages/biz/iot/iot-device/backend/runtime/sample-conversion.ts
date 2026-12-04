/**
 * 协议读数 → 平台 `PropertySample` 的**命名映射**。
 *
 * 读数口径（质量码怎么映射、失败时值是不是 `null`、工程换算在什么时候做）全部在
 * `@zjarlin/plc4x-ts/shared`：轮询型走 `readingOfSample()`（`PlcSample` → `PlcReading`），
 * 订阅型走 `readingWithEngineering()`（`DeviceReading` 同口径，只差工程换算）。
 * 这里只做平台字段名（`propertyId` / `key` / `sourceTimeMillis`）的投影。
 *
 * 为什么不能各写一份：三条链路（自动采集、立即读取、指令等待回执）必须得到同一个值。
 * 两份实现漂移的症状是「同一台设备在页面上和在历史里读数不同」，用户会以为设备跳变。
 */
import type { DeviceReading } from '@zjarlin/device-client-ts/shared'
import type { PlcReading, PlcSample } from '@zjarlin/plc4x-ts/shared'
import { readingOfSample, readingWithEngineering } from '@zjarlin/plc4x-ts/shared'
import type { PropertyConfiguration, PropertySample } from '../../shared/assembly.ts'

/** plc4x-ts 样本 → 平台 `PropertySample`，按装配的工程换算求工程值。 */
export function sampleOf(point: PropertyConfiguration, sample: PlcSample): PropertySample {
  if ((sample.quality === 'good' && sample.value == null) || (sample.quality !== 'good' && !sample.error && sample.value == null)) {
    return { propertyId: point.id ?? point.key, key: point.key, value: null, rawValue: null, quality: 'PLC_NO_DATA' }
  }
  return toPropertySample(point, readingOfSample(sample, point))
}

/**
 * 订阅型协议读数（MQTT / OPC UA）→ 平台 `PropertySample`。
 *
 * 「质量不是 OK 就置空、是 OK 才做工程换算」这条门控在库的
 * `readingWithEngineering()` 里（订阅型与轮询型共用一套口径）。早先三个调用点
 * 各自写了一行同样的三元表达式，其中一处漏判 `quality` 就会把失败读数当成功值落库。
 */
export function readingToSample(
  point: PropertyConfiguration,
  reading: DeviceReading,
): PropertySample {
  return toPropertySample(point, readingWithEngineering(reading, point))
}

/**
 * 协议中立读数 + 平台点位 → 平台 `PropertySample`。
 *
 * `value` 只在质量 `OK` 时给值；失败恒为 `null`（0 是合法读数，不能用它冒充失败）。
 * `rawValue` 保留设备交回的原值，`null` 表示这次连字节都没拿到。
 */
export function toPropertySample(point: PropertyConfiguration, reading: PlcReading): PropertySample {
  const good = reading.quality === 'OK'
  return {
    propertyId: point.id ?? point.key,
    key: point.key,
    value: good ? reading.value : null,
    rawValue: reading.rawValue,
    quality: reading.quality,
    ...(reading.sourceTimeMillis === undefined ? {} : { sourceTimeMillis: reading.sourceTimeMillis }),
    ...(reading.error === undefined ? {} : { error: reading.error }),
  }
}
