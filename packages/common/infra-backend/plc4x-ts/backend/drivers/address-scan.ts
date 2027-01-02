/**
 * 地址扫描的协议无关骨架。
 *
 * 判定语义只有三种：
 * - `not-found` 只能由协议明确错误码产生（Modbus 异常 2、S7 0x0a、FINS 0x1102/0x1103、
 *   MEWTOCOL 43……），绝不把超时/链路错误当“不存在”；
 * - `found` 是读到了值；
 * - `unknown`/`error` 留给人判断，不当成缺失。
 */
import type {
  DeviceAddressScanEntry,
  DeviceAddressScanOptions,
  DeviceAddressScanResult,
} from "../../shared/device/contract.ts"
import { PlcError } from "../../shared/errors.ts"
import { MODBUS_ADDRESS_LIMITS, MODBUS_AREA_SPECS } from "../../shared/modbus.ts"

/** 一个候选地址；`read` 发一条只读请求，成功返回原始字节。 */
export interface AddressCandidate {
  readonly address: string
  readonly label?: string
  readonly bytes: number
  readonly bit: boolean
  /** 同协议区/分组的稳定标识；整组批量失败时可据此跳过剩余地址。 */
  readonly group?: string
}

/** 协议适配器只需要提供候选与逐点/批量读取，预算与结果归一在这里统一处理。 */
export interface AddressScanSource {
  readonly protocol: string
  readonly enumerable: boolean
  readonly exhaustive: boolean
  /** 缺省候选；`addresses` 有值时由适配器负责把文本转成候选。 */
  candidates(): readonly AddressCandidate[]
  /** 把调用方给的地址文本转成候选；适配器可只实现这一条，缺省候选仍用 `candidates()`。 */
  fromAddresses?(addresses: readonly string[]): readonly AddressCandidate[]
  /** 一条请求读一个候选；失败必须抛出原 `PlcError`，不能吞掉错误码。 */
  read?(candidate: AddressCandidate): Promise<Uint8Array>
  /** 可选：批量读，失败时可为每一项抛 `PlcError` 或返回对应字节。 */
  readMany?(candidates: readonly AddressCandidate[]): Promise<readonly (Uint8Array | PlcError)[]>
  /** 把协议错误归类；返回 `"not-found"` 才算明确缺失。 */
  classify(error: unknown): "not-found" | "unknown" | "error"
  /** 整组批量失败是否意味着该组剩余地址无需再试（如 Modbus 非法功能码）。 */
  shouldSkipGroupOnBatchError?(error: unknown): boolean
}

const MAX_CANDIDATES = 4096
const MAX_REQUESTS = 512
const BATCH_SIZE = 64

function budgetOf(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value)) return fallback
  return Math.max(1, Math.floor(value))
}

const ABORT_ERROR_NAME = "AbortError"

function reasonOf(error: unknown): string {
  if (error instanceof PlcError) {
    const detail = error.detail
    return detail === undefined
      ? `${error.code}: ${error.message}`
      : `${error.code}: ${error.message} (${JSON.stringify(detail)})`
  }
  if (error instanceof Error) return error.message
  return String(error)
}

function tick(): Promise<void> {
  const deferred = Promise.withResolvers<void>()
  setTimeout(deferred.resolve, 0)
  return deferred.promise
}

function kindOf(kind: "not-found" | "unknown" | "error"): DeviceAddressScanEntry["status"] {
  if (kind === "not-found") return "not-found"
  if (kind === "unknown") return "unknown"
  return "error"
}

/** Modbus 兜底适配：连接层不依赖驱动是否自己实现 `scanAddresses`。 */
export function modbusScanSource(
  protocol: string,
  read: (candidate: AddressCandidate) => Promise<Uint8Array>,
  readMany?: (candidates: readonly AddressCandidate[]) => Promise<readonly (Uint8Array | PlcError)[]>,
): AddressScanSource {
  return {
    protocol,
    enumerable: true,
    exhaustive: true,
    candidates() {
      const out: AddressCandidate[] = []
  for (const spec of MODBUS_AREA_SPECS) {
    const bit = spec.bit === true
    const limit = bit
      ? MODBUS_ADDRESS_LIMITS.maxBitsPerRequest
      : MODBUS_ADDRESS_LIMITS.maxRegistersPerRequest
    for (let offset = 0; offset < Math.min(limit, 128); offset += 1) {
      out.push({
        address: `${spec.driver}:${offset}`,
        label: `${spec.referenceBase + offset}`,
        bytes: bit ? 1 : 2,
        bit,
        group: spec.driver,
      })
    }
  }
      return out
    },
    fromAddresses(addresses) {
      return addresses.map((address) => {
        const [area] = address.split(":")
        const bit = area === "coil" || area === "discrete" || area === "di" || area === "discrete"
        return { address, label: address, bytes: bit ? 1 : 2, bit, group: area }
      })
    },
    read,
    ...(readMany === undefined ? {} : { readMany }),
    classify(error) {
      if (error instanceof PlcError && error.code === "DEVICE_ERROR") {
        const detail = error.detail as { exception?: number } | undefined
        if (detail?.exception === 2) return "not-found"
        if (detail?.exception === 1 || detail?.exception === 3 || detail?.exception === 4) return "error"
        return "unknown"
      }
      if (error instanceof PlcError && (error.code === "TIMEOUT" || error.code === "CONNECTION_LOST" || error.code === "NOT_CONNECTED" || error.code === "PROTOCOL_ERROR")) {
        return "unknown"
      }
      return "error"
    },
    shouldSkipGroupOnBatchError(error) {
      return error instanceof PlcError && error.code === "DEVICE_ERROR" &&
        (error.detail as { exception?: number } | undefined)?.exception === 1
    },
  }
}

/**
 * 统一执行扫描：
 * 1. 先按 `stopAfterMisses` 连续缺失提前停；
 * 2. 每轮处理一个候选，达到 `maxCandidates`/`maxRequests` 预算即停；
 * 3. `readMany` 可用时批量读，失败项逐项归类；批量抛整体错误时降级为逐点；
 * 4. 只发读请求。
 */
export async function runAddressScan(
  source: AddressScanSource,
  options: DeviceAddressScanOptions = {},
): Promise<DeviceAddressScanResult> {
  const signal = options.signal
  if (signal?.aborted === true) {
    const error = new Error("地址扫描已取消")
    error.name = ABORT_ERROR_NAME
    throw error
  }
  const requested = options.addresses
  const candidates = requested !== undefined && requested.length > 0
    ? (source.fromAddresses?.(requested) ?? source.candidates().filter((candidate) => requested.includes(candidate.address)))
    : source.candidates()
  if (candidates.length === 0) {
    return {
      protocol: source.protocol,
      enumerable: source.enumerable,
      complete: true,
      exhaustive: source.exhaustive,
      entries: [],
      found: 0,
      tested: 0,
      stoppedBy: "end",
    }
  }
  const maxCandidates = budgetOf(options.maxCandidates, MAX_CANDIDATES)
  const maxRequests = budgetOf(options.maxRequests, MAX_REQUESTS)
  const stopAfterMisses = budgetOf(options.stopAfterMisses, Number.POSITIVE_INFINITY)

  const entries: DeviceAddressScanEntry[] = []
  let tested = 0
  let requests = 0
  let found = 0
  let misses = 0
  let stoppedBy: DeviceAddressScanResult["stoppedBy"] = "end"
  let pending = candidates.slice()

  const record = (entry: DeviceAddressScanEntry): void => {
    entries.push(entry)
    tested += 1
    if (entry.status === "found") {
      found += 1
      misses = 0
    } else if (entry.status === "not-found") {
      misses += 1
    }
  }

  const entryOf = (
    candidate: AddressCandidate,
    kind: DeviceAddressScanEntry["status"],
    error?: unknown,
  ): DeviceAddressScanEntry => ({
    address: candidate.address,
    ...(candidate.label === undefined ? {} : { label: candidate.label }),
    status: kind,
    ...(kind === "found" ? {} : { reason: error === undefined ? kind : reasonOf(error) }),
  })

  const stopIfBudget = (): boolean => {
    if (signal?.aborted === true) {
      stoppedBy = "aborted"
      return true
    }
    if (tested >= maxCandidates || requests >= maxRequests) {
      stoppedBy = "budget"
      return true
    }
    if (misses >= stopAfterMisses) {
      stoppedBy = "misses"
      return true
    }
    return false
  }

  while (pending.length > 0) {
    if (stopIfBudget()) break
    const remainingCandidates = maxCandidates - tested
    const remainingRequests = maxRequests - requests
    const batchSize = Math.max(1, Math.min(remainingCandidates, remainingRequests, BATCH_SIZE))
    const batch = pending.slice(0, batchSize)
    pending = pending.slice(batch.length)
    requests += batch.length
    const batchGroup = batch[0]?.group
    const sameGroup = Boolean(batchGroup) && batch.every((candidate) => candidate.group === batchGroup)

    if (source.readMany !== undefined && batch.length > 1) {
      try {
        const values = await source.readMany(batch)
        if (values.length === batch.length) {
          const firstValue = values[0]
          if (sameGroup && firstValue instanceof PlcError && source.shouldSkipGroupOnBatchError?.(firstValue) &&
              values.every((value) => value instanceof PlcError)) {
            for (const [index, candidate] of batch.entries()) {
              record(entryOf(candidate, kindOf(source.classify(values[index])), values[index]))
            }
            pending = pending.filter((candidate) => candidate.group !== batchGroup)
            continue
          }
          for (const [index, candidate] of batch.entries()) {
            const value = values[index]
            if (value instanceof PlcError) {
              record(entryOf(candidate, kindOf(source.classify(value)), value))
            } else if (value === undefined) {
              record(entryOf(candidate, "error"))
            } else {
              record(entryOf(candidate, "found"))
            }
            if (stopIfBudget()) break
          }
          continue
        }
      } catch (error) {
        if (sameGroup && source.shouldSkipGroupOnBatchError?.(error)) {
          for (const candidate of batch) {
            record(entryOf(candidate, kindOf(source.classify(error)), error))
          }
          pending = pending.filter((candidate) => candidate.group !== batchGroup)
          continue
        }
        if (stopIfBudget()) {
          record(entryOf(batch[0]!, "error", error))
          break
        }
      }
    }

    for (const candidate of batch) {
      if (stopIfBudget()) break
      try {
        const reader = source.read
        if (reader === undefined) {
          throw new Error(`协议 ${source.protocol} 未提供单点地址读取`)
        }
        await reader(candidate)
        record(entryOf(candidate, "found"))
      } catch (error) {
        record(entryOf(candidate, kindOf(source.classify(error)), error))
      }
      if (stopIfBudget()) break
      await tick()
    }
  }

  const stopReason: string = stoppedBy ?? "end"
  const complete = pending.length === 0 && stopReason === "end" && misses < stopAfterMisses
  let message: string | undefined
  if (!complete) {
    if (stopReason === "aborted") message = "扫描已取消"
    else if (stopReason === "budget") message = "达到扫描预算"
    else message = "达到连续缺失上限"
  }
  return {
    protocol: source.protocol,
    enumerable: source.enumerable,
    complete,
    exhaustive: source.exhaustive,
    entries,
    found,
    tested,
    stoppedBy,
    ...(message === undefined ? {} : { message }),
  }
}
