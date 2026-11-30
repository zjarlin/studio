import { model, prop } from '@ts-grm/core'

/**
 * 「元数据 == 手写模型」对拍的**手写那一半**。
 *
 * 单独一个模块而不是写在用例里：`EntityManager.of(baseDir, './x.ts')` 要求一个**文件路径**，
 * 它会把该文件 `import` 进进程、读 `@ts-grm/core` 的进程级模型注册表。用例文件自己
 * 被 import 两次（一次当测试、一次当模型）会让模型注册两遍 —— `Duplicate models with
 * same name` 就是这么来的。
 *
 * 表名与组合刻意覆盖四个容易分叉的点：
 *
 * | 列 | 为什么选它 |
 * | --- | --- |
 * | `id` | `prop.i64().asString()` → `bigint`，主键 |
 * | `name` | `prop.str(50)` → ts-grm 的 PG 驱动**忽略长度**给 `text`（不是 `varchar(50)`） |
 * | `edition` | `prop.i32()` → `integer` |
 * | `price` | `prop.num(10, 2)` → `numeric(10, 2)`。**描述符入口给不出这个类型** |
 * | `onSale` | 可空布尔 → `boolean null`（`prop.bool().nullable()` 在 DDL 上就是这句） |
 */
export const ParityBook = model('ParityBook', 'id', class {
  id: unknown = prop.i64().asString()
  name: unknown = prop.str(50)
  edition: unknown = prop.i32()
  price: unknown = prop.num(10, 2)
  onSale: unknown = prop.bool().nullable()
})
