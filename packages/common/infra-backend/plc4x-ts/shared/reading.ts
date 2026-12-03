/**
 * 一次采样的**统一读数**：值 / 原始值 / 质量 / 设备时间 / 错误。
 *
 * ## 为什么它属于协议层
 *
 * 「协议样本怎么变成一次可落库的读数」是本仓被写过三份的逻辑（采集落库、立即读取、
 * 指令等待回执各一份）。三份的差别只有形状包装，口径必须完全一致：质量码怎么映射、
 * 失败时 `value` 是不是 `null`、工程换算在什么时候做。任何一处漂移的症状都是
 * 「同一个设备在页面上和历史里读数不同」，而没有报错。
 *
 * 所以这里给出**协议中立**的读数形状（`PlcReading`，与 `DeviceReading` 同口径），
 * 由 `readingOfSample()` 从 `PlcSample` 生成；业务侧只剩「平台样本叫什么字段」这一层映射。
 *
 * ## 质量口径
 *
 * - `sample.quality === "good"` → `"OK"`（平台与订阅型协议共用的成功码）；
 * - 否则 `"OK"` 之外的码优先用 `sample.error.code`（`TIMEOUT` / `DEVICE_ERROR` …），
 *   没有错误信息时退回 `"BAD"`。
 *
 * 失败时 `value` 恒为 `null`（不是 0/false）：0 是一个合法读数，用它冒充失败会让
 * 历史趋势与告警都失真。`rawValue` 仍保留「设备交回的原始值」（可能是 `undefined`，
 * 表示这次连字节都没拿到）。
 */
import type { PlcSample } from "./quality.ts"
import { applyEngineering, type EngineeringTransform } from "./engineering.ts"

/** 协议中立的一次读数；与 `@zjarlin/device-client-ts` 的 `DeviceReading` 同口径。 */
export interface PlcReading {
  readonly value: unknown
  readonly rawValue: unknown
  /** 成功为 `"OK"`；失败为错误码（`TIMEOUT` / `DEVICE_ERROR` / `BAD` …）。 */
  readonly quality: string
  readonly sourceTimeMillis?: number
  readonly error?: string
}

/**
 * 已归一读数 → 做工程换算后的读数（**订阅型协议**用）。
 *
 * MQTT / OPC UA 交上来的本来就是 `PlcReading` 同口径的 `DeviceReading`（值 / 原始值 /
 * 质量 / 设备时间 / 错误），只差工程换算。这个函数把「质量不是 OK 就置空、是 OK 才换算」
 * 这条门控收进库：早先它在业务侧被写过三遍（采集落库、立即读取、指令等待回执），
 * 其中一处漏判 `quality` 就会**把失败读数当成成功值**写进历史。
 *
 * 结构类型与 `@zjarlin/device-client-ts` 的 `DeviceReading` 完全一致，所以那边可以直接传
 * 进来 —— 本包不反向依赖设备客户端（那是平台词汇，不是协议词汇）。
 */
export function readingWithEngineering(
  reading: PlcReading,
  transform: EngineeringTransform = {},
): PlcReading {
  const good = reading.quality === "OK"
  return {
    value: good ? applyEngineering(reading.value, transform) : null,
    rawValue: reading.rawValue,
    quality: reading.quality,
    ...(reading.sourceTimeMillis === undefined
      ? {}
      : { sourceTimeMillis: reading.sourceTimeMillis }),
    ...(reading.error === undefined ? {} : { error: reading.error }),
  }
}

/**
 * `PlcSample` → `PlcReading`。
 *
 * `transform` 是平台点位的工程换算（`q·raw²+scale·raw+offset`）。**只在质量良好且
 * 原始值是数值时**生效；`applyEngineering()` 对其它类型原样返回，所以这里不做类型分支。
 */
export function readingOfSample(
  sample: PlcSample,
  transform: EngineeringTransform = {},
): PlcReading {
  const good = sample.quality === "good"
  const sourceTimeMillis = sample.sourceTimestamp === undefined
    ? undefined
    : Date.parse(sample.sourceTimestamp)
  return {
    value: good ? applyEngineering(sample.value, transform) : null,
    rawValue: sample.value ?? null,
    quality: good ? "OK" : (sample.error?.code ?? "BAD"),
    ...(sourceTimeMillis === undefined || Number.isNaN(sourceTimeMillis)
      ? {}
      : { sourceTimeMillis }),
    ...(sample.error?.message === undefined ? {} : { error: sample.error.message }),
  }
}
