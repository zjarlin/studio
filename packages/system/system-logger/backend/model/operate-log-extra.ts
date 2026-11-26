/**
 * `OperateLogExtra`：`system_operate_log.extra` 那一列 JSON 的**类型化形状**。
 *
 * 与 Kotlin `generated/dto/OperateLogExtra.kt` 逐字段对应。两个可写集合
 * （`params` / `attributes`）的默认值是 `{}` 而**不是** `null` —— 这一条决定了
 * `/page-list` 的响应里那两个键永远出现（`/root/wt-probe/logger/p2.py` 实测：
 * 库里 `extra` 只有 `{"operationType":"delete"}` 时，响应里仍是 12 个键，
 * `params` / `attributes` 是 `{}`）。
 *
 * `sourceId` 是 `Long`，序列化成**字符串**（`ToStringSerializer`）—— 19 位的
 * 编号过 `Number` 会丢精度。
 */
export interface OperateLogExtra {
  readonly result: string | null
  readonly resultDesc: string | null
  readonly operatorUsername: string | null
  readonly operationType: string | null
  readonly operationTypeDesc: string | null
  readonly operationObject: string | null
  readonly sourceType: string | null
  readonly sourceId: string | null
  /** `Map<String, Any?>`，默认 `{}`。 */
  readonly occurredAt: string | null
  readonly params: Readonly<Record<string, unknown>>
  readonly attributes: Readonly<Record<string, unknown>>
  readonly error: string | null
}
