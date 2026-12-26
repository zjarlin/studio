import type { PlcErrorCode } from "../shared/errors.ts"
import { createSample, type PlcSample } from "../shared/quality.ts"
import type { PlcDataType, PlcScalar } from "../shared/types.ts"
import type { PlcClient } from "./contract.ts"

/** 订阅协议交给 `pushPlcClient` 的一帧。质量用协议自己的字符串，这里再收成样本。 */
export interface PushReading {
  readonly address: string
  readonly value: unknown
  readonly quality: string
  readonly error?: string
  readonly sourceTimeMillis?: number
}

interface PlcClientOpener {
  readonly match: (uri: string) => boolean
  readonly open: (uri: string) => Promise<PlcClient>
}

const openers: PlcClientOpener[] = []

/**
 * MQTT / OPC UA / IEC 104 在第一次 `connect` 时登记。
 * 匹配成功就由对应协议建客户端。
 */
export function registerPlcClient(
  match: (uri: string) => boolean,
  open: (uri: string) => Promise<PlcClient>,
): () => void {
  const entry = { match, open }
  openers.push(entry)
  return () => {
    const index = openers.indexOf(entry)
    if (index >= 0) openers.splice(index, 1)
  }
}

/** 有协议认领这条 URI 时返回它的建连过程，否则 `undefined`，交给寄存器驱动。 */
export function openRegisteredPlcClient(uri: string): Promise<PlcClient> | undefined {
  for (const entry of openers) {
    if (entry.match(uri)) return entry.open(uri)
  }
  return undefined
}

/** 把协议读数收成推送帧。没有读数就是 `NO_DATA`，不把缺值写成 0。 */
export function pushReading(
  address: string,
  reading: {
    readonly value: unknown
    readonly quality: string
    readonly error?: string
    readonly sourceTimeMillis?: number
  } | undefined,
): PushReading {
  if (reading === undefined) {
    return { address, value: undefined, quality: "NO_DATA", error: "无读数" }
  }
  return {
    address,
    value: reading.value,
    quality: reading.quality,
    ...(reading.error === undefined ? {} : { error: reading.error }),
    ...(reading.sourceTimeMillis === undefined ? {} : { sourceTimeMillis: reading.sourceTimeMillis }),
  }
}

/**
 * 订阅协议的客户端。
 * `watch` 在值到达时产出。`close` 由协议会话自己结束这条流。
 */
export function pushPlcClient(options: {
  readonly id: string
  readonly protocol: string
  readonly uri: string
  read(address: string): Promise<PushReading>
  write(address: string, value: unknown): Promise<void>
  watch(addresses: readonly string[]): AsyncIterable<PushReading>
  close(): Promise<void>
}): PlcClient {
  return {
    id: options.id,
    protocol: options.protocol,
    uri: options.uri,
    async read(target) {
      const address = typeof target === "string" ? target : (target.id ?? target.address)
      return sampleOf(await options.read(address))
    },
    async write(target, value) {
      const address = typeof target === "string" ? target : (target.id ?? target.address)
      await options.write(address, value)
      const scalar = scalarOf(value)
      return createSample({
        address,
        dataType: scalar.dataType,
        ...(scalar.value === undefined ? {} : { value: scalar.value }),
        quality: "good",
      })
    },
    async *subscribe(targets) {
      for await (const reading of options.watch(targets)) yield sampleOf(reading)
    },
    close: () => options.close(),
  }
}

function sampleOf(reading: PushReading): PlcSample {
  const good = reading.quality === "OK" || reading.quality === "good"
  const scalar = scalarOf(reading.value)
  let code: PlcErrorCode = "PROTOCOL_ERROR"
  switch (reading.quality) {
    case "TIMEOUT":
    case "TIMED_OUT":
      code = "TIMEOUT"
      break
    case "NOT_FOUND":
    case "NO_DATA":
      code = "NOT_FOUND"
      break
    case "INVALID_VALUE":
      code = "INVALID_VALUE"
      break
    case "INVALID_ADDRESS":
      code = "INVALID_ADDRESS"
      break
    case "CONNECTION_LOST":
      code = "CONNECTION_LOST"
      break
    case "CONNECT_FAILED":
      code = "CONNECT_FAILED"
      break
    case "CLOSED":
      code = "CLOSED"
      break
    default:
      code = "PROTOCOL_ERROR"
  }
  const sourceTimestamp = reading.sourceTimeMillis !== undefined && Number.isFinite(reading.sourceTimeMillis)
    ? new Date(reading.sourceTimeMillis).toISOString()
    : undefined
  return createSample({
    address: reading.address,
    dataType: scalar.dataType,
    ...(good && scalar.value !== undefined ? { value: scalar.value } : {}),
    quality: good ? "good" : "bad",
    ...(sourceTimestamp === undefined ? {} : { sourceTimestamp }),
    ...(good
      ? {}
      : {
          error: {
            code,
            message: reading.error ?? reading.quality,
            detail: { quality: reading.quality },
          },
        }),
  })
}

function primitiveScalar(value: unknown): { dataType: PlcDataType, value: PlcScalar } | undefined {
  if (typeof value === "boolean") return { dataType: "bool", value }
  if (typeof value === "number" && Number.isFinite(value)) return { dataType: "double", value }
  if (typeof value === "bigint") return { dataType: "int64", value }
  if (typeof value === "string") return { dataType: "string", value }
  if (value instanceof Uint8Array) return { dataType: "bytes", value }
  return undefined
}

function scalarOf(value: unknown): {
  dataType: PlcDataType
  value: PlcScalar | readonly PlcScalar[] | undefined
} {
  if (value === null || value === undefined) return { dataType: "double", value: undefined }
  if (typeof value === "number" && !Number.isFinite(value)) return { dataType: "double", value: undefined }
  const primitive = primitiveScalar(value)
  if (primitive !== undefined) return primitive
  if (Array.isArray(value)) {
    const items: PlcScalar[] = []
    let dataType: PlcDataType | undefined
    for (const item of value) {
      const scalar = primitiveScalar(item)
      if (scalar === undefined) return { dataType: "string", value: jsonText(value) }
      if (dataType === undefined) dataType = scalar.dataType
      else if (dataType !== scalar.dataType) return { dataType: "string", value: jsonText(value) }
      items.push(scalar.value)
    }
    return { dataType: dataType ?? "double", value: items }
  }
  return { dataType: "string", value: jsonText(value) }
}

function jsonText(value: unknown): string {
  try {
    const encoded = JSON.stringify(value)
    return typeof encoded === "string" ? encoded : String(value)
  } catch {
    return String(value)
  }
}
