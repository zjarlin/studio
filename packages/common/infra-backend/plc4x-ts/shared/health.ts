/**
 * 连接健康自检的结果。
 *
 * 为什么单独一个类型而不是「复用 `PlcSample`」：健康检查不是一次采样，它没有点位、
 * 没有值，也不该带 `dataType`。硬套样本形状会逼调用方去回答「这条记录的点位地址
 * 是什么」，而那个问题在这里没有意义。
 *
 * 三档而不是布尔：`degraded` 是现场最常见的状态（TCP 通、握手过、但上一帧超时），
 * 把它压成 `up: false` 会让运维按「整条线断了」去查，方向从一开始就错。
 */
import type { PlcErrorCode } from "./errors.ts"

export type PlcHealthStatus = "UP" | "DEGRADED" | "DOWN"

export interface PlcHealth {
  /** 连接的 `id`（`plc.create()` 时登记的那个）。 */
  readonly id: string
  /** 协议名，与 `PlcConnection.protocol` 同源。 */
  readonly protocol: string
  /** 打码后的 URI：报告里可以直接贴，不需要再处理一次。 */
  readonly uri: string
  readonly status: PlcHealthStatus
  /** 中文短句，直接进界面的 tag tooltip。失败时是错误码 + 人话。 */
  readonly message: string
  /** 这次自检花了多少毫秒（含建链）。 */
  readonly durationMillis: number
  /** 失败时的错误码（`PlcErrorCode`），成功为 `undefined`。 */
  readonly code?: PlcErrorCode | undefined
  /** 自检的时刻（ISO 8601）。 */
  readonly checkedAt: string
}
