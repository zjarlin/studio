/**
 * 统一的失败分类。
 *
 * 判据：**调用方是否需要按类型分支**。需要分支的留在这里，其余一律 `PROTOCOL_ERROR`。
 * 加新码前先问：`TIMEOUT` 与 `CONNECTION_LOST` 已经覆盖不了哪种重试策略？
 */
export const PLC_ERROR_CODES = [
  /** 地址文本非法（语法错、越界、不支持的区） */
  "INVALID_ADDRESS",
  /** 该驱动有能力读，但这条地址组合不支持（例如 GE 的 AI 区不支持位读） */
  "UNSUPPORTED_ADDRESS",
  /** 写入值类型/范围不符，或目标点位声明为只读 */
  "INVALID_VALUE",
  "UNSUPPORTED_OPERATION",
  /** TCP/UDP 建链失败（拒绝、DNS、无路由） */
  "CONNECT_FAILED",
  /** 已建立的链路被对端关闭或本端重置 */
  "CONNECTION_LOST",
  "NOT_CONNECTED",
  /** 单次往返超时 */
  "TIMEOUT",
  /** 报文不合法、事务号不匹配、长度不足 */
  "PROTOCOL_ERROR",
  /** 设备明确拒绝：Modbus 异常码、S7 错误类、FINS 结束码 */
  "DEVICE_ERROR",
  /** 地址语法对但设备无此点位（Modbus 不返回这种情况，OPC UA 会） */
  "NOT_FOUND",
  "CLOSED",
  "INTERNAL",
] as const

export type PlcErrorCode = (typeof PLC_ERROR_CODES)[number]

/** 可序列化的错误描述。样本、响应里带的是它而不是 `Error` 实例。 */
export interface PlcErrorInfo {
  readonly code: PlcErrorCode
  readonly message: string
  readonly detail?: Readonly<Record<string, unknown>>
}

export interface PlcErrorInit {
  readonly code: PlcErrorCode
  readonly message: string
  readonly detail?: Readonly<Record<string, unknown>>
  readonly cause?: unknown
}

/**
 * 库内唯一抛出的错误类型。
 *
 * 约定（见 README「错误约定」）：
 * - **设备/协议失败不抛**，以 `PlcSample.quality === "bad"` + `error` 返回；
 * - **用法错误抛**：未知协议、地址语法错、未声明的 tag、已关闭的连接等。
 */
export class PlcError extends Error {
  readonly code: PlcErrorCode
  readonly detail: Readonly<Record<string, unknown>> | undefined

  constructor(init: PlcErrorInit) {
    super(init.message, init.cause === undefined ? undefined : { cause: init.cause })
    this.name = "PlcError"
    this.code = init.code
    this.detail = init.detail
  }

  static is(error: unknown, code?: PlcErrorCode): error is PlcError {
    return error instanceof PlcError && (code === undefined || error.code === code)
  }

  toInfo(): PlcErrorInfo {
    return this.detail === undefined
      ? { code: this.code, message: this.message }
      : { code: this.code, message: this.message, detail: this.detail }
  }

  toJSON(): PlcErrorInfo {
    return this.toInfo()
  }
}

/**
 * 把任意 thrown 值收敛成 `PlcError`。
 *
 * 只在**确实会让整个请求失败**的边界使用；不要拿它把设备异常吞成通用错误。
 */
export function toPlcError(error: unknown, fallback: PlcErrorCode = "INTERNAL"): PlcError {
  if (error instanceof PlcError) return error
  if (error instanceof Error) {
    return new PlcError({ code: fallback, message: error.message, cause: error })
  }
  return new PlcError({ code: fallback, message: String(error), cause: error })
}

/** 判断一个错误是否代表「链路已断、需要重连」。 */
export function isTransportLoss(error: unknown): boolean {
  if (!PlcError.is(error)) return false
  return (
    error.code === "CONNECTION_LOST" || error.code === "NOT_CONNECTED" || error.code === "CLOSED"
  )
}
