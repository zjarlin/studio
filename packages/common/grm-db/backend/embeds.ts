import { dsl, prop } from '@ts-grm/core'
import { applyPatches } from 'ts-grm-patches'

// `default()` 来自 ts-grm-patches：必须在定义任何 prop 之前调用一次（幂等）。
applyPatches()

/**
 * 所有业务表共用的审计字段。
 *
 * 嵌入而不是继承：它是列的组合，不是实体关系。
 *
 * 放在 db 包而不是某个功能包：identity 与 book 都要用，
 * 复制两份会让「同名列的默认值」出现两种说法。
 */
export const auditFields = prop.embedded({
  createdBy: prop.i64().nullable(),
  updatedBy: prop.i64().nullable(),
  createdAt: prop.dt().nullable().default(dsl.native.date`now()`),
  updatedAt: prop.dt().nullable().default(dsl.native.date`now()`),
})
