import { describe, expect, test } from 'bun:test'
import { POST_DDL_SQLITE, PostFullInput, openSqlJs, prepare } from './support/fixture.ts'

/**
 * **到期闹钟**：上游 `@ts-grm/sql` 的 `save` 一旦实现，本包就该退化成一次转交。
 *
 * ## 这条用例红了要做什么（不是改断言）
 *
 * 1. `backend/index.ts` 的 `save()` 函数体换成 `db.client().save(input, obj, options)` ——
 *    调用点一处不动（这正是「签名逐字同形」的全部意义）；
 * 2. 删掉 `save.ts` 里的预查 + 分派实现，只留类型；
 * 3. **重验一遍语义**：本包的 UPSERT 是「按主键查一次再写」，理由是
 *    `on conflict do update set` 在只提交部分列时会先撞 NOT NULL
 *    （见 `save.ts` 文件头的实测）。上游若走 `on conflict`，那条用例会红 ——
 *    那时要判断的是「上游实现能不能收partial DML」而不是「用例过不过」；
 * 4. `saveModel` / `saveNamed` 两条入口**没有**上游对应物 —— `SqlClient.save` 的第一参
 *    只能是 `dto.input(...)` 的产物，而功能包手里常常只有一个模型名。转交配方已经在
 *    `tests/upstream-handoff.test.ts` 里钉住：按 `declaredPropMap` 的属性名数组造一份
 *    全列 Input，它的写入计划与 `planOfModel()` **逐字段相同**（含列序），于是那两条也
 *    缩成 `client.save(inputOfModel(model), obj, options)`。代价是那里要吞一处 `as never`
 *    （动态数组表达不了 `dto.input` 的类型层契约）；
 * 5. 删掉本文件。
 *
 * ## 为什么断言的是**异常文案**而不是「抛不抛错」
 *
 * `@ts-grm/sql@0.0.13` 的实现是两行：
 *
 * ```js
 * async save(_input, _data, _options) { throw new Error("UnsupportedOperation") }
 * ```
 *
 * 它也抛错 —— 只是那个错的意思是「还没做」。所以判据只能是文案：上游改成
 * 真正的写入之后，`save` 会**成功返回**（那时这里拿到的是结果对象，不是 `Error`），
 * 两条断言一起红。
 *
 * 0.0.15 的 `save` 形状变了：先 `saveCollection(...)`（只实现到 `INSERT` /
 * `INSERT_IF_ABSENT`，其余模式是空 switch，什么都不做），再抛 `UnsupportedOperation`。
 * 所以数据要是合法的 `objs` 数组，否则 `objs.map is not a function` 会在到达
 * `UnsupportedOperation` 之前抛出来（那是调用形状错，不是「上游还没做」）。
 *
 * 参数故意给上游能走到「还没做」那一步的最小形状：本文件只关心函数体走到哪一步，
 * 不关心它写没写库。类型上穿一次 unknown 收窄，比伪造一个完整的 `TypeOf<Input>` 诚实。
 */
describe('到期闹钟：上游 save 是否已经实现', () => {
  test('上游 `save` 仍然抛 `UnsupportedOperation`（实现了就把本包退化成一次转交）', async () => {
    const opened = await openSqlJs()
    try {
      await prepare(opened.db, POST_DDL_SQLITE)
      const client = opened.db.client() as unknown as {
        save(...args: readonly unknown[]): Promise<unknown>
      }
      const outcome = await client
        .save(PostFullInput, [{
          id: '1',
          createTime: '2026-01-01T00:00:00Z',
          updateTime: null,
          updater: null,
          creator: null,
          code: 'a',
          name: null,
          sort: null,
          remark: null,
          status: 0,
        }], { root: 'INSERT' })
        .catch((error: unknown) => error)
      if (!(outcome instanceof Error)) {
        throw new Error(
          '上游 `save` 已经能返回结果了。请按本文件头的四步把 `@zjarlin/tgm-ext` 退化成一次转交，'
          + `然后删掉本文件。实际返回：${JSON.stringify(outcome)}`,
        )
      }
      expect(outcome.message).toBe('UnsupportedOperation')
    } finally {
      await opened.dispose()
    }
  })
})
