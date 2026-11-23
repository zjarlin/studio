import { model, prop } from '@ts-grm/core'

/**
 * 探针模型：逐列对齐**既有** `system_post` 的真实结构。
 *
 * ```
 * create_time timestamp not null, update_time timestamp, id bigint not null (pk),
 * updater bigint, creator bigint, code varchar(255) not null, name varchar(255),
 * sort integer, remark varchar(255), status integer not null
 * ```
 *
 * 为什么照抄而不是自造一张表：本轮的验收判据是「ts-grm 能读写**本仓既有的表**」。
 * 自造表只能证明「ts-grm 能读写它自己建的库」，那件事实上游的单测已经覆盖了。
 *
 * `prop.str(255)` 的 `255` 不进 DDL（实测 `tgm` 生成的列类型是 `text`），但读侧
 * 与写侧都能正常工作；它只影响模型元数据里的 `length`。
 */
export const SystemPostProbe = model('SystemPostProbe', 'id', class {
  /**
   * **必须 `.asString()`**：不加时 `prop.i64()` 在 JS 侧的类型是 `number`，
   * 19 位雪花编号越过 2^53 后读出来是 `2080523674778288000`（末四位被舍入）。
   *
   * 已在真 PG 上实测（`big_probe` 两行）：
   *
   * | 声明 | `id` 读出的值 |
   * | --- | --- |
   * | `prop.i64()` | `2080523674778288000`（**有损**） |
   * | `prop.i64().asString()` | `"2080523674778288146"`（精确） |
   *
   * 这条与本仓既有纪律（`entity-model/column.ts` 的 `CAST(... AS TEXT)`）同一个原因：
   * 编号一旦经过 JS `number` 就已经错了，任何后置转换都补不回来。
   */
  id = prop.i64().asString()
  createTime = prop.dt()
  updateTime = prop.dt().nullable()
  updater = prop.i64().asString().nullable()
  creator = prop.i64().asString().nullable()
  code = prop.str(255)
  name = prop.str(255).nullable()
  remark = prop.str(255).nullable()
  sort = prop.i32().nullable()
  status = prop.i32()
})
