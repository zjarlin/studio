/**
 * 事务内一条按模型名的写：`@zjarlin/ts-grm-ext` 的 `saveNamedOnSession` + 受影响行数。
 *
 * ## 为什么本包的每一处 INSERT / 按主键 UPDATE 都从这里走
 *
 * `@ts-grm/sql@0.0.13`（也实测了 `0.0.14`）的 `SqlClient.save()` 还是
 * `throw new Error("UnsupportedOperation")`，所以本包写库走 `@zjarlin/ts-grm-ext`
 * 的**过渡实现** —— 签名与上游逐字相同、语义按上游 `SaveOptions` 分派。
 * 写入口收敛到这一条之后，上游落地时只改 `ts-grm-ext` 一个包，五个写服务一行不动。
 *
 * ## 为什么参数是「模型名」而不是模型对象
 *
 * 写侧端口是按名字收窄的（`Pick<Db, 'modelNamed' | …>`，见 `contract.ts` 的成员清单），
 * 服务手里的常量就是 `'SystemUser'` / `'SystemDept'` 这样的名字。`saveNamedOnSession`
 * 内部用 `db.modelNamed(name)` 解析；名字打错时的报错会列出已注册的全部模型，
 * 比「往错误的列里写了一年」好查得多。
 *
 * ## 哪些写**不**走这里（不是遗漏）
 *
 * - **复合主键的边表**（`system_user_dept` / `system_user_role` / `system_user_post` /
 *   `system_user_preference` / `role_menu_mapping`）：`modelOfDescriptor()` 只收一个
 *   `idKey`，这些表建不出模型，只能走 `insertsIn` / `deletesIn` / `upsertsIn`。
 * - **按非主键条件批量改**：`deleteVisible` 里 `whereIn('leaderUserId', …)` 置 NULL
 *   是一条多行 UPDATE，`save` 只按主键定位，套不上就是套不上。
 */
import type { Db, DbSession } from '@zjarlin/grm-db/backend'
import { saveNamedOnSession, type RootSaveMode } from '@zjarlin/ts-grm-ext/backend'

/** 这里只要两位：`connection()`（方言与占位符）与 `modelNamed()`（名字 → 模型）。 */
export type WriteRowPort = Pick<Db, 'connection' | 'modelNamed'>

/** 一次事务里的写：`(模型名, 行, root) => 受影响行数`。 */
export type RowWriter = (
  model: string,
  row: Record<string, unknown>,
  root: RootSaveMode,
) => Promise<number>

/**
 * 造一个事务内的写入口。
 *
 * **循环里用它，而不是每行调一次 `saveRow`**：`saveNamedOnSession` 会把每张表的写
 * 计划缓存在闭包里（元数据反查 `Entity.of` / `prop.toStorage` 每张表只需一次）。
 * 逐行调 `saveRow` 等于每行重建一次那份缓存 —— 结果一样，多出来的全是白跑的元数据反查。
 */
export function rowWriter(db: WriteRowPort, session: DbSession): RowWriter {
  const write = saveNamedOnSession(db, session)
  return async (model, row, root) => (await write(model, row, { root })).affected.$total
}

/**
 * 写一行，返回**受影响行数**（`UPDATE` 不命中是 0，`INSERT` 恒 1）。
 *
 * `root` 只说这一条是插入还是更新，不要在这里猜：
 * 调用点知道自己是 `INSERT_ONLY` 还是 `UPDATE_ONLY`（Kotlin 的两条 `saveMode`），
 * 猜错的表现是「本该 0 行的更新顺手插了一条」。
 */
export async function saveRow(
  db: WriteRowPort,
  session: DbSession,
  model: string,
  row: Record<string, unknown>,
  root: RootSaveMode,
): Promise<number> {
  return await rowWriter(db, session)(model, row, root)
}
