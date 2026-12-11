import { PlcError } from "./errors.ts"

/**
 * 协议地址的**结构化**表示。
 *
 * 三条纪律（来自 IoT 约定，别省）：
 * 1. **身份与位置分离**：`PlcTag.id` 是身份，本类型只是「东西在哪」，两者不能互相顶替；
 * 2. **不丢原文**：`raw` 保留用户写的那串，排障与回显都用它，不要在日志里重新拼装；
 * 3. **基数显式**：`zeroBased` 说明 `offset` 是设备地址（0 起）还是手册地址（如 40001），
 *    任何一处含糊都会变成「差一个寄存器」的现场故障。
 */
export interface PlcAddress {
  /** 协议名，与 `PlcDriver.protocol` 一致，如 `modbus-tcp`、`siemens-s7-200smart`。 */
  readonly protocol: string
  /** 用户原文。回显、日志、告警都用它，不要重新拼。 */
  readonly raw: string
  /**
   * 区名，**协议自己的词汇**：Modbus 为 `coil|discrete|input|holding`；
   * S7 为 `DB|I|Q|M|V|SM|AI|AQ|T|C`；三菱为 `D|M|X|Y|W|R|ZR|B|S|L|F|V` 等。
   * 没有区概念的协议（GE 的 R 区）可以省略。
   */
  readonly area?: string
  /** 数据块号（S7 的 `DB1.DBW0` 里的 1）。 */
  readonly db?: number
  /** 站号 / 单元号 / 从站地址。Modbus 默认 1，S7 无此概念。 */
  readonly station?: number
  /** 区内的协议偏移。字/字节/位由 `driver.byteWidth` 与 `bit` 决定，不在这里。 */
  readonly offset: number
  /** 位偏移：Modbus 寄存器内 0–15，S7 字节内 0–7。 */
  readonly bit?: number | undefined
  /** `offset` 是否为设备原始地址（零基）。false 表示按手册写法（一基，如 40001）。 */
  readonly zeroBased: boolean
  /** 协议附加项（Modbus 的 `functionCode` / `writeCode` / `format` 等），键名由驱动定义。 */
  readonly options?: Readonly<Record<string, string | number>>
}

/** 解析地址时的默认值。连接级配置在这里注入，避免每条 tag 重复写站号。 */
export interface PlcAddressDefaults {
  readonly station?: number
  readonly zeroBased?: boolean
  readonly dataFormat?: import("./byte-order.ts").PlcDataFormat
  /**
   * 协议私有的地址默认值（当前只有 S7 用）：连接级 `model`。
   *
   * 放在这里而不是让每个地址都写 `model=…;` 前缀：同一台 PLC 的所有点位
   * 机型一致，连接已经声明过一次，地址解析要能继承。其他驱动忽略它。
   */
  readonly model?: string
}

export interface PlcAddressInput {
  readonly protocol: string
  readonly raw: string
  readonly offset: number
  readonly area?: string
  readonly db?: number
  readonly station?: number
  readonly bit?: number
  readonly zeroBased?: boolean
  readonly options?: Readonly<Record<string, string | number>>
}

/** 建地址时补默认值，并做一次基本校验。解析器不要各自重复这段。 */
export function createAddress(
  input: PlcAddressInput,
  defaults: PlcAddressDefaults = {},
): PlcAddress {
  assertInteger("offset", input.offset)
  if (input.offset < 0) {
    throw new PlcError({
      code: "INVALID_ADDRESS",
      message: `地址偏移不能为负：${input.raw}`,
      detail: { raw: input.raw, offset: input.offset },
    })
  }
  if (input.bit !== undefined) assertInteger("bit", input.bit)
  if (input.db !== undefined) assertInteger("db", input.db)
  const address: PlcAddress = {
    protocol: input.protocol,
    raw: input.raw,
    offset: input.offset,
    zeroBased: input.zeroBased ?? defaults.zeroBased ?? true,
    ...(input.area === undefined ? {} : { area: input.area }),
    ...(input.db === undefined ? {} : { db: input.db }),
    ...(input.station === undefined
      ? defaults.station === undefined
        ? {}
        : { station: defaults.station }
      : { station: input.station }),
    ...(input.bit === undefined ? {} : { bit: input.bit }),
    ...(input.options === undefined ? {} : { options: input.options }),
  }
  return address
}

/** 地址语法错统一从这里抛：`code` 固定 `INVALID_ADDRESS`，原文进 detail。 */
export function invalidAddress(raw: string, reason: string): PlcError {
  return new PlcError({
    code: "INVALID_ADDRESS",
    message: `地址不合法（${reason}）：${raw}`,
    detail: { raw, reason },
  })
}

/** 地址合法但该驱动不支持这种组合（如 GE 的 AI 区不支持位读）。 */
export function unsupportedAddress(raw: string, reason: string): PlcError {
  return new PlcError({
    code: "UNSUPPORTED_ADDRESS",
    message: `不支持的地址（${reason}）：${raw}`,
    detail: { raw, reason },
  })
}

export function assertInteger(name: string, value: number): void {
  if (!Number.isInteger(value)) {
    throw new PlcError({ code: "INVALID_ADDRESS", message: `${name} 必须是整数：${value}` })
  }
}

/** 给人看的规范形式（日志/点表导出用）。原文仍在 `raw`。 */
export function formatAddress(address: PlcAddress): string {
  const area = address.area === undefined ? "" : address.area
  const db = address.db === undefined ? "" : `DB${address.db}.`
  const station = address.station === undefined ? "" : `s=${address.station};`
  const bit = address.bit === undefined ? "" : `.${address.bit}`
  return `${address.protocol}://${station}${db}${area}${address.offset}${bit}`
}

export function sameAddress(a: PlcAddress, b: PlcAddress): boolean {
  return (
    a.protocol === b.protocol &&
    a.area === b.area &&
    a.db === b.db &&
    a.station === b.station &&
    a.offset === b.offset &&
    a.bit === b.bit
  )
}
