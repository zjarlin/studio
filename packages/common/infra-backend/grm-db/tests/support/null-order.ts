import { expect } from 'bun:test'

/**
 * 「可空列排序时 `NULL` 排在哪」的**共用判据**，供三个 ts-grm 出口复用。
 *
 * ## 数据来自哪里
 *
 * 用 `seedPosts()` 的三行，按 `remark` 排序 —— 那一列在种子里刚好是
 * `''`（`se`）、`null`（`test`）、`'x'`（`big`）三种，**不需要额外插行**：
 * 非 null 的两个值互不相等，所以次序是确定的，而 `null` 只有一个，
 * 「排在最前还是在最后」这个断言不会被并列项的内部顺序影响。
 *
 * ## 为什么断言按 PostgreSQL 写
 *
 * | 方向 | PG（= JVM 基准） | SQLite 默认 |
 * | --- | --- | --- |
 * | `asc` | NULL 最后 | NULL **最前** |
 * | `desc` | NULL 最前 | NULL **最后** |
 *
 * 判据与理由见 `backend/order.ts`。这里只钉业务看得到的行序：
 * `asc → se, big, test`、`desc → test, big, se`。
 *
 * ## 这条断言在 PG 上是**恒真**的，只有 sql.js 一侧会红
 *
 * 去掉 `nulls` 子句后 PG 的默认本来就是同一份次序。所以三个出口（`read.ts` /
 * `query.ts` / `page.ts`）的用例**两端都要跑**：只写在 PG 那组等于没写。
 *
 * ## 参数是「取一遍行序」而不是 `Db`
 *
 * 三个出口的行形状与视图声明各不相同（`View` / `Row` / 描述符投影），
 * 让调用方自己给一个「方向进、code 数组出」的函数，比在这里重写三份端口调用干净。
 */
export async function expectNullableOrdering(
  codesOf: (direction: 'asc' | 'desc') => Promise<readonly (string | undefined)[]>,
): Promise<void> {
  expect([...(await codesOf('asc'))]).toEqual(['se', 'big', 'test'])
  expect([...(await codesOf('desc'))]).toEqual(['test', 'big', 'se'])
}
