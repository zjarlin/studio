import type { PlcDataFormat } from "./byte-order.ts"
import { PlcError } from "./errors.ts"
import type { PlcDataType } from "./types.ts"

/** 点位权限。**写权限必须显式声明**，不能从「有地址」推断。 */
export const PLC_TAG_ACCESS = ["read", "write", "readwrite"] as const

export type PlcTagAccess = (typeof PLC_TAG_ACCESS)[number]

/**
 * 点表条目：业务身份 + 协议位置 + 解释规则。
 *
 * - `id`：身份（`pump-1.flow`），跨设备唯一，历史和告警都认它；
 * - `address`：位置，交给驱动解析成 `PlcAddress`；
 * - `dataType` + `length`：报文里占多宽；
 * - `dataFormat`：多字节值的字节序，不写则用驱动默认；
 * - `scale` / `bias`：线性换算 `EU = raw * scale + bias`，只对数值型生效；
 * - `access`：默认 `read`。写操作必须 `write`/`readwrite`，否则 `write()` 抛 `INVALID_VALUE`。
 */
export interface PlcTag {
  readonly id: string
  readonly address: string
  readonly dataType: PlcDataType
  // 点表解析器会显式写出这些字段（值为 undefined 表示走驱动默认），
  // exactOptionalPropertyTypes 下必须把 undefined 声明进类型。
  /** 元素个数：数组长度 / 字符串字节数 / 位个数。默认 1。 */
  readonly length?: number | undefined
  readonly dataFormat?: PlcDataFormat | undefined
  readonly scale?: number | undefined
  readonly bias?: number | undefined
  readonly unit?: string | undefined
  /** 字符串是否按 16 位字交换字节（Modbus 现场常见，等价上游 `IsStringReverse`）。 */
  readonly stringReverse?: boolean | undefined
  readonly access?: PlcTagAccess | undefined
  readonly description?: string | undefined
  /** 业务附加信息（设备号、工位等）。不参与协议编解码。 */
  readonly metadata?: Readonly<Record<string, unknown>> | undefined
}

/** 只读点位判据：显式声明才可写。 */
export function isWritableTag(tag: PlcTag): boolean {
  const access = tag.access ?? "read"
  return access === "write" || access === "readwrite"
}

/**
 * 该 tag 是否走数组（多元素）路径。
 *
 * 非法长度**必须报错**，不能静默当成 1：点表写 `length: 0` 或 `length: "8"` 时，
 * 静默变 1 会让读回来的值少一截而质量仍是 good，这种错在现场极难发现。
 */
export function tagLength(tag: PlcTag): number {
  const length = tag.length ?? 1
  if (!Number.isInteger(length) || length <= 0) {
    throw new PlcError({
      code: "INVALID_VALUE",
      message: `点位 ${tag.id} 的 length 必须是正整数，实际 ${String(tag.length)}`,
      detail: { tagId: tag.id, length: tag.length },
    })
  }
  return length
}

/** 把 tag 的换算参数落成一个纯函数；没有换算时返回原值。 */
export function applyScaling(value: number, tag: PlcTag): number {
  const scale = tag.scale
  const bias = tag.bias
  if (scale === undefined && bias === undefined) return value
  return value * (scale ?? 1) + (bias ?? 0)
}

/** 反向换算：工程值 → 原始值（写入时用）。 */
export function removeScaling(value: number, tag: PlcTag): number {
  const scale = tag.scale
  const bias = tag.bias
  if (scale === undefined && bias === undefined) return value
  const divisor = scale ?? 1
  if (divisor === 0) return value
  return (value - (bias ?? 0)) / divisor
}
