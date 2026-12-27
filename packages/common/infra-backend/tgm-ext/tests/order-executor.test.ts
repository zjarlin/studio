import { describe, expect, test } from 'bun:test'
import {
  repairNullsKeyword,
  repairNullsKeywordOf,
  repairUpdateSetKeyword,
} from '../backend/order-executor.ts'

/**
 * 上游 `NULLS FIRST/LAST` 空格缺陷的归一化包装。
 *
 * ## 为什么这一条要单独测
 *
 * 四个 `ORDER BY` 出口里只有两个（`page.ts` / `select.ts`）的 SQL 文本是我们自己
 * 拼的，另两个（`read.ts` 的 `findMany` / `query.ts` 的 `createQuery`）交给 ts-grm
 * 渲染。那两处的用例（`read.test.ts` / `query.test.ts` 的「排序的 NULL 位置」）
 * 会在**缺陷存在时**红 —— 但它们红在那条断言上，看不出「是不是包装本身写歪了」。
 *
 * 而且这两条用例有个共同点：都能被「有人手改 `node_modules`」蒙过去（本轮实测过一次）。
 * 所以这里**直接测字符串**：不碰驱动、不碰 ORM，判据只有一个。
 *
 * ## 判据的边界也是判据
 *
 * 识别形状收得比缺陷本身窄（必须 `first` / `last` 结尾），因为一个**带引号的
 * 列名** `"descnulls"` 是合法标识符。下面两条负例就是守着这条边界的：
 * 放宽成正则 `/\b(asc|desc)nulls\b/` 会在这里红，而在真库上红不了
 * （本仓没有任何一列叫 `descnulls`）。
 */
describe('NULLS 关键字空格归一', () => {
  test('缺陷形状：ascnulls / descnulls 补上空格', () => {
    expect(repairNullsKeyword('order by t."remark" ascnulls last')).toBe('order by t."remark" asc nulls last')
    expect(repairNullsKeyword('order by t."remark" descnulls first')).toBe('order by t."remark" desc nulls first')
  })

  test('大小写都不变形，只补空格', () => {
    expect(repairNullsKeyword('ascnulls LAST')).toBe('asc nulls LAST')
    expect(repairNullsKeyword('DESCnulls First')).toBe('DESC nulls First')
    // 方向词的大小写由上游决定（它恒发小写），这里只要求「原样保留」而不是「统一成小写」
    // —— 统一大小写会让「同一份 SQL 在日志里前后不一致」，排查时白多一次 diff。
  })

  test('已经是正确形状的语句**逐字不变**（幂等）', () => {
    const correct = 'order by t."a" asc nulls last, t."b" desc nulls first'
    expect(repairNullsKeyword(correct)).toBe(correct)
    expect(repairNullsKeyword(repairNullsKeyword(correct))).toBe(correct)
  })

  test('负例：合法列名 descnulls 不被改坏', () => {
    // 没有 ` first` / ` last` 尾巴 → 不是缺陷形状。
    expect(repairNullsKeyword('select "descnulls" from t')).toBe('select "descnulls" from t')
    expect(repairNullsKeyword('order by t."ascnulls" asc')).toBe('order by t."ascnulls" asc')
    // 也不该把 `nulls` 之后的合法词吃掉：只有 first / last 两个值。
    expect(repairNullsKeyword('ascnulls something')).toBe('ascnulls something')
  })

  test('一行里的多处都要修（`page.ts` 的多列排序）', () => {
    expect(repairNullsKeyword('order by t."a" ascnulls last, t."b" descnulls first'))
      .toBe('order by t."a" asc nulls last, t."b" desc nulls first')
  })
})

describe('0.0.15 do update set 关键字空格归一', () => {
  test('缺陷形状：do update set 后的列名缺空格时补上', () => {
    expect(repairUpdateSetKeyword('on conflict ("id") do update set"rev" = excluded."rev"'))
      .toBe('on conflict ("id") do update set "rev" = excluded."rev"')
    expect(repairUpdateSetKeyword('do update setcode = excluded.code'))
      .toBe('do update set code = excluded.code')
  })

  test('已有空格的语句逐字不变（幂等）', () => {
    const correct = 'on conflict ("id") do update set "rev" = excluded."rev"'
    expect(repairUpdateSetKeyword(correct)).toBe(correct)
    expect(repairUpdateSetKeyword(repairUpdateSetKeyword(correct))).toBe(correct)
  })
})

/**
 * `executorCreator` 的四条入口都得过闸。
 *
 * ## 为什么四条都要测
 *
 * 0.0.15 的语句走哪一条取决于调用方：`executeQuery`（查询 / `RETURNING`）、
 * `executeUpdate`（不带 `RETURNING` 的写）、`execute`（DDL）、`executeQueries`（批量）。
 * 只包一条的话，
 * 缺陷会从另两条溜过去，而症状是「有一个接口报语法错，其余正常」——
 * 那正是最难定位的形状（会让人以为是那条接口的排序参数特殊）。
 *
 * 这里用**记录桩**而不是真库：判据是「传下游的 SQL 被改写了」，
 * 与数据库无关；真库上的端到端结论在 `read.test.ts` / `query.test.ts` 里。
 */
describe('executorCreator 包装覆盖四条入口', () => {
  function recording(): { calls: string[]; executor: unknown } {
    const calls: string[] = []
    const executor = {
      execute: async (sql: string) => { calls.push(sql) },
      executeUpdate: async (sql: string) => { calls.push(sql); return 0 },
      executeQuery: async (sql: string) => { calls.push(sql); return [] },
      executeQueries: async (sql: string) => { calls.push(sql); return [] },
    }
    return { calls, executor }
  }

  test('execute / executeUpdate / executeQuery / executeQueries 全部被改写', async () => {
    const { calls, executor } = recording()
    const wrapped = repairNullsKeywordOf(executor) as {
      execute(sql: string): Promise<unknown>
      executeUpdate(sql: string, args: readonly unknown[], purpose: unknown): Promise<unknown>
      executeQuery(sql: string, args: readonly unknown[], purpose: unknown): Promise<unknown>
      executeQueries(sql: string, binds: readonly (readonly unknown[])[], purpose: unknown): Promise<unknown>
    }
    await wrapped.execute('a ascnulls last')
    await wrapped.executeUpdate('b descnulls first', [1], { kind: 'UPDATE' })
    await wrapped.executeQuery('c ascnulls first', [1], { kind: 'QUERY' })
    await wrapped.executeQueries('d ascnulls last', [[1]], { kind: 'QUERY' })

    // 四条都到了下游，且四条都被改写（顺序与调用顺序一致）。
    expect(calls).toEqual([
      'a asc nulls last',
      'b desc nulls first',
      'c asc nulls first',
      'd asc nulls last',
    ])
  })

  test('参数原样传下去（不改参数，只改 SQL 文本）', async () => {
    const seen: unknown[] = []
    const executor = {
      execute: async () => {},
      executeUpdate: async (_sql: string, args: readonly unknown[]) => { seen.push(args); return 0 },
      executeQuery: async (_sql: string, args: readonly unknown[]) => { seen.push(args); return [] },
      executeQueries: async (_sql: string, binds: readonly (readonly unknown[])[]) => { seen.push(binds); return [] },
    }
    const wrapped = repairNullsKeywordOf(executor) as {
      executeUpdate(sql: string, args: readonly unknown[], purpose: unknown): Promise<unknown>
      executeQuery(sql: string, args: readonly unknown[], purpose: unknown): Promise<unknown>
      executeQueries(sql: string, binds: readonly (readonly unknown[])[], purpose: unknown): Promise<unknown>
    }
    // 参数里**故意**放一个缺陷形状的字符串：参数是另路绑定的，不该被改写。
    await wrapped.executeUpdate('ascnulls last', ['x ascnulls last'], { kind: 'UPDATE' })
    await wrapped.executeQuery('ascnulls last', ['x ascnulls first'], { kind: 'QUERY' })
    await wrapped.executeQueries('ascnulls last', [['y descnulls first']], { kind: 'QUERY' })
    expect(seen).toEqual([['x ascnulls last'], ['x ascnulls first'], [['y descnulls first']]])
  })
})
