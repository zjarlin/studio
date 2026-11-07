// 64 位计算（白皮书 §5.2.4）的公开契约。

export interface WordRange {
  bits: number
  signed: boolean
  min: bigint
  max: bigint
}

export const WORD_SIZES: { INT32: WordRange; UINT32: WordRange; INT64: WordRange; UINT64: WordRange }

export function fitsInRange(value: bigint | number | string, range?: WordRange | string): boolean
export function requiredBits(value: bigint | number | string): 32 | 64
export function exceeds32Bit(value: bigint | number | string): boolean
export function addExact64(left: bigint | number | string, right: bigint | number | string): bigint
export function subtractExact64(left: bigint | number | string, right: bigint | number | string): bigint
export function multiplyExact64(left: bigint | number | string, right: bigint | number | string): bigint
export function compare64(left: bigint | number | string, right: bigint | number | string): -1 | 0 | 1

export interface IdGenerator {
  next(nowMillis?: number): bigint
  decompose(id: bigint | number | string): { millis: number; node: number; sequence: number }
  layout(): { epochMillis: number; timestampBits: number; nodeBits: number; sequenceBits: number; max: bigint }
}

export function createIdGenerator(options?: { epochMillis?: number; nodeBits?: number; sequenceBits?: number; nodeId?: number }): IdGenerator
export function addressSpaceBytes(addressBits: number): bigint
export function bytesToUnit(bytes: bigint | number | string, unit?: string): number
export function capacityPlan(options?: { bytesPerIndex?: number; memoryBytes?: bigint | number | string }): {
  memoryBytes: bigint
  bytesPerIndex: number
  maxIndexablePoints: number
  indexFits32Bit: boolean
}
