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
  id = prop.i64()
  createTime = prop.dt()
  updateTime = prop.dt().nullable()
  updater = prop.i64().nullable()
  creator = prop.i64().nullable()
  code = prop.str(255)
  name = prop.str(255).nullable()
  remark = prop.str(255).nullable()
  sort = prop.i32().nullable()
  status = prop.i32()
})
