/**
 * 分页与主键的公共契约。
 *
 * 各页面包各自声明的 `EntityId` / `PageResult` 曾经互相 import（`@iot/api/iot/rule/scene`
 * 被告警、推送人、规则等多个功能借用），一旦拆包就会形成「功能 A 的实现目录」被
 * 「功能 B」依赖的平行引用。这里给出唯一一份平台契约，业务包只声明自己的 VO。
 */

/** 业务主键：后端雪花 ID 以字符串下发，历史接口有数字形态。 */
export type EntityId = string | number

/** 分页响应：`list` 必然是数组，`total` 已转成数字。 */
export interface PageResult<T> {
  list: T[]
  total: number
}
