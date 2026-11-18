import type { PlcErrorInfo } from "./errors.ts"
import type { PlcDataType, PlcScalar } from "./types.ts"

/**
 * 采集质量。三档就够，不要发明 `stale` / `suspect` / `timeout` 这些混合维度：
 * 那些是 `bad` + `error.code` 的组合，混进枚举会让每处 `switch` 都得写全。
 */
export const PLC_QUALITIES = ["good", "uncertain", "bad"] as const

export type PlcQuality = (typeof PLC_QUALITIES)[number]

/**
 * 一次采集的结果。**值、质量、时间戳必须同时出现**——
 * 只给 `value` 的接口在上游断线时会返回上一帧的旧值而不自知。
 */
export interface PlcSample<T = PlcScalar | readonly PlcScalar[]> {
  /** 点位身份；直接按地址读时为 undefined。 */
  readonly tagId?: string
  /** 地址原文（`PlcAddress.raw`），便于把告警对回点表。 */
  readonly address: string
  readonly dataType: PlcDataType
  /** 失败时为 undefined，不要填 0 / false 冒充有效值。 */
  readonly value: T | undefined
  readonly quality: PlcQuality
  /** 本端拿到该值的时刻（ISO 8601）。 */
  readonly timestamp: string
  /** 设备时间（协议能给出时才有，目前所有驱动都不给）。 */
  readonly sourceTimestamp?: string
  /** 质量非 good 时必有；good 时不出现。 */
  readonly error?: PlcErrorInfo
}

export interface PlcSampleInit<T> {
  readonly tagId?: string
  readonly address: string
  readonly dataType: PlcDataType
  readonly value?: T
  readonly quality?: PlcQuality
  readonly timestamp?: string
  readonly sourceTimestamp?: string
  readonly error?: PlcErrorInfo
}

export function createSample<T>(init: PlcSampleInit<T>): PlcSample<T> {
  const quality = init.quality ?? (init.error === undefined ? "good" : "bad")
  return {
    address: init.address,
    dataType: init.dataType,
    value: init.value,
    quality,
    timestamp: init.timestamp ?? new Date().toISOString(),
    ...(init.tagId === undefined ? {} : { tagId: init.tagId }),
    ...(init.sourceTimestamp === undefined ? {} : { sourceTimestamp: init.sourceTimestamp }),
    ...(init.error === undefined ? {} : { error: init.error }),
  }
}

/** 成功样本的简写。 */
export function goodSample<T>(
  base: Omit<PlcSampleInit<T>, "quality" | "error"> & { readonly value: T },
): PlcSample<T> {
  return createSample({ ...base, quality: "good" })
}

/** 失败样本的简写：值恒为 undefined，质量恒为 bad。 */
export function badSample<T = never>(
  base: Omit<PlcSampleInit<T>, "quality" | "value"> & { readonly error: PlcErrorInfo },
): PlcSample<T> {
  return createSample<T>({ ...base, quality: "bad" })
}

/** 值可能为 undefined 的样本是否可用。业务侧统一问这个，不要自己拼判断。 */
export function isGood<T>(sample: PlcSample<T>): sample is PlcSample<T> & { value: T } {
  return sample.quality === "good" && sample.value !== undefined
}
