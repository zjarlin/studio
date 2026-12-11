/**
 * grm 实体的**公共形状**：业务主键、动态查询条件、分页响应。
 *
 * ## 唯一一份
 *
 * 这三份类型曾经各写各的：`@zjarlin/ui-foundation/types` 有 `EntityId` / `PageResult`，
 * `iot-data` 与 `iot-device` 又各自声明了一遍 `EntityInput` / `PageResult`。同名不同源，
 * `total` 的类型与 `EntityInput` 的 `any` / `unknown` 口径已经开始分叉；而页面、
 * 功能包 `shared/` 的 SPI、后端半边其实说的是同三件事。
 *
 * ## 为什么是零 import 的纯类型
 *
 * 它被浏览器页面、功能包的 `shared/` 契约与后端半边同时引用，因此不能认识 Cordis、
 * HTTP、Vue 或数据库驱动 —— 一旦引入，只想要几个 `type` 的消费方会被迫装上那套运行时。
 * 与 `@zjarlin/scalar-kit` 同一种形态：只有 `shared/`，Node / Bun / 浏览器三边都能直接 import。
 *
 * 业务记录形状（`EntityRecord` / `XxxVO`）不在这里：它们属于各自功能包。本包只回答
 * 「主键是什么类型」「一页长什么样」「动态查询条件怎么透传」。
 */

/** 业务主键：后端雪花 ID 以字符串下发，历史接口有数字形态。 */
export type EntityId = string | number

/** 动态查询条件；页面与 SPI 都只把它当「键值对」透传。 */
export type EntityInput = Record<string, unknown>

/** 分页响应：`list` 必然是数组，`total` 已转成数字。 */
export interface PageResult<T> {
  list: T[]
  total: number
}
