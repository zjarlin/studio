import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { dto, spi, type AnyModel } from '@ts-grm/core'
import { Db } from '@zjarlin/tgm-ext'
import { planOf, planOfModel, save, saveModel } from '../../backend/index.ts'
import { BIG_ID, POST_DDL_SQLITE, PostSave, openSqlJs, prepare } from './support/fixture.ts'

/**
 * **退场路径的可行性证明**：上游 `save` 只收 `dto.input(...)` 的产物，而本包一半的调用点
 * 手里只有**模型**（`saveModel` / `saveNamed`）。上游落地那天，那两条入口要么也得能转交，
 * 要么就得改成「每个模型声明一份 Input DTO」—— 后者是 8 个功能包的改动量。
 *
 * 这条用例证明第一条路成立：**按模型属性名数组动态造一份全列 Input**，它的写入计划
 * 与 `planOfModel()` **逐字段相同**（含列序），于是
 *
 * ```ts
 * // 现在
 * await saveModel(db, PostSave, row)
 * // 上游落地后（`tgm-ext` 内部一行，调用点不动）
 * await db.client().save(inputOfModel(PostSave), row)
 * ```
 *
 * ## 为什么 `Object.values(c)` 不行
 *
 * `dto.input(model, fn)` 交给 `fn` 的是 `DtoContext` 的 **Proxy**：`Object.keys()` /
 * `Object.values()` 看到的是上下文自己的字段（`input` / `declaredOnly` / `$entity` …），
 * 不是列访问器。实测（`Object.values(c)`）：
 *
 * ```
 * TypeError: mapping.toFields is not a function
 *     at addMapping (…/core/dist/index.mjs:7518)
 * ```
 *
 * 只有**按名字取属性**（`c[name]`）才走 Proxy 的 `get`。所以属性名必须从
 * `spi.Entity.of(model).declaredPropMap` 里拿。
 *
 * ## 为什么这条用例不产出 `inputOfModel()` 这个导出
 *
 * 它今天**没有消费者**：本包的 `saveModel` 走的是 `planOfModel()` + 同一条写流水线，
 * 结果逐字节相同（下面第二条用例对拍）。现在就把它变成公共 API，等于在上游落地前
 * 多养一条没人调用的路径 —— 那是「没有消费者的方法不搬」要挡的东西。所以它留在这里，
 * 作为**退场当天照抄的配方**。
 */
function inputOfModel(model: AnyModel): unknown {
  const entity = spi.Entity.of(model) as unknown as { declaredPropMap: Map<string, unknown> }
  const names = [...entity.declaredPropMap.keys()]
  // `as never`：`dto.input` 的第二个参数是类型层算出来的映射契约，动态数组表达不了。
  // 这正是「退场那天要吞掉一处断言」—— 记在 README 的退场清单里。
  return dto.input(model as never, ((c: Record<string, unknown>) =>
    names.map((name) => c[name])) as never)
}

describe('退场路径（sql.js）', () => {
  let opened: Awaited<ReturnType<typeof openSqlJs>>
  let db: Db
  beforeAll(async () => {
    opened = await openSqlJs()
    db = opened.db
    await prepare(db, POST_DDL_SQLITE)
  })
  afterAll(async () => { await opened.dispose() })

  test('动态 Input 的计划与 `planOfModel()` 逐字段相同（含列序）', () => {
    const strategy = db.connection().strategy
    expect(planOf(inputOfModel(PostSave), strategy)).toEqual(planOfModel(PostSave, strategy))
  })

  test('同一份数据走「动态 Input + save」与「saveModel」，落在库里是同一行', async () => {
    const second = '2080523674778288147'
    // `create_time` 是 NOT NULL 且本层不替调用方填：不给就是 `SQLITE_CONSTRAINT_NOTNULL`。
    const row = { createTime: '2026-01-01 00:00:00', code: 'handoff', name: '退场', sort: 3, remark: null, status: 1 }
    const viaInput = await save(db, inputOfModel(PostSave), { ...row, id: BIG_ID })
    const viaModel = await saveModel(db, PostSave, { ...row, id: second })
    expect(viaInput.affected.$total).toBe(1)
    expect(viaModel.affected.$total).toBe(1)
    const rows = await db.connection().query<Record<string, unknown>>(
      'select id, create_time, code, name, sort, status, remark from post_save_probe order by id',
    )
    // 除主键外逐字段相同 —— 两个入口写的必须是同一组列、同一批值。
    const [first, other] = rows.rows
    expect({ ...first, id: undefined }).toEqual({ ...other, id: undefined })
  })
})
