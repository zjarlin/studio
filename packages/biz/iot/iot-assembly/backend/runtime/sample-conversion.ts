/**
 * 协议样本 → 平台 `PropertySample` 的适配层，采集 worker 与同步试读共用一份。
 *
 * plc4x-ts 走 `sampleOf`（含 quadratic/scale/offset 工程换算），mqtt-ts 的订阅型
 * 样本走 `readingToSample`（质量码直接透传）。两者都留在这里而不是塞进协议包：
 * 「协议样本怎么变成平台样本」是业务口径，协议层不该反向依赖 `PropertySample`。
 *
 * 放在单独模块而不是 `collection-worker.ts` 私有函数里：两者必须用同一套
 * `quadratic/scale/offset` 口径，否则「立即读取」显示的工程值和自动采集落库的
 * 值会打架，用户会以为设备读数跳变。
 */
import type { PlcSample } from '@zjarlin/plc4x-ts/shared'
import type { DeviceReading } from '@zjarlin/device-client-ts/shared'
import type { PropertyConfiguration, PropertySample } from '../../shared/index.ts'

/** plc4x-ts 样本 → 平台 `PropertySample`，按装配的二次换算求工程值。 */
export function sampleOf(point: PropertyConfiguration, sample: PlcSample): PropertySample {
  const propertyId = point.id ?? point.key
  if (sample.quality !== 'good') {
    return {
      propertyId,
      key: point.key,
      value: null,
      rawValue: sample.value ?? null,
      quality: sample.error?.code ?? 'BAD',
      // `error` 是可选字段：没有消息时**不缺键**会让 `exactOptionalPropertyTypes`
      // 报「string | undefined 不可赋给 string」。同文件下面的 `readingToSample`
      // 已经是条件展开的写法，这里对齐。
      ...(sample.error?.message === undefined ? {} : { error: sample.error.message }),
    }
  }
  const raw = sample.value
  const value = scaled(typeof raw === 'number' ? raw : null, point)
  const sourceTime = sample.sourceTimestamp === undefined ? Number.NaN : Date.parse(sample.sourceTimestamp)
  return {
    propertyId,
    key: point.key,
    value,
    rawValue: raw ?? null,
    quality: 'OK',
    ...(Number.isFinite(sourceTime) ? { sourceTimeMillis: sourceTime } : {}),
  }
}

/** mqtt-ts 协议样本 → 平台 `PropertySample`；工程换算由 worker 侧的点位配置决定。 */
export function readingToSample(
  propertyId: string,
  key: string,
  reading: DeviceReading,
): PropertySample {
  return {
    propertyId,
    key,
    value: reading.value,
    rawValue: reading.rawValue,
    quality: reading.quality,
    ...(reading.sourceTimeMillis === undefined ? {} : { sourceTimeMillis: reading.sourceTimeMillis }),
    ...(reading.error === undefined ? {} : { error: reading.error }),
  }
}

/** 工程值换算：value = q·raw² + scale·raw + offset。 */
export function scaled(raw: number | null, point: PropertyConfiguration | undefined): unknown {
  if (raw === null || !Number.isFinite(raw) || point === undefined) return raw
  const q = Number(point.quadratic ?? 0)
  const scale = Number(point.scale ?? 1)
  const offset = Number(point.offset ?? 0)
  if (q === 0 && scale === 1 && offset === 0) return raw
  const value = q * raw * raw + scale * raw + offset
  return Number.isFinite(value) ? value : raw
}
