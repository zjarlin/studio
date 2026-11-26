import type { Db } from '@zjarlin/grm-db/backend'

/**
 * 本包需要的 `grm-db`（ts-grm）连接面。
 *
 * 收窄成 `Pick` 而不是收整个 `Db`：`writes()` / `registerModels()` / `useDriver()`
 * 出现在签名上就会有人「顺手」在认证里再建一个模型或换一次驱动 —— 认证只该读写
 * 那几张既有表。名单是**枚举**的，所以 `Db` 上多一个入口时这里不会自动获得它。
 *
 * 六项各自对应一处真实调用：
 *
 * | 成员 | 用在 |
 * | --- | --- |
 * | `queries` | 有模型的表（`system_users` / `system_role` / `system_dept` / `system_post` / `system_menu`） |
 * | `selects` | 四张复合主键边表（`system_user_role` / `system_user_dept` / `system_user_post` / `role_menu_mapping`），它们建不出 ts-grm 模型 |
 * | `connection` / `client` / `modelNamed` | 个人中心改资料 / 改密码两处「按主键改几列」走 `@zjarlin/grm-db` 的 `saveNamed`（上游 `SqlClient.save` 的过渡实现），这三项是它的入口面 |
 * | `queriesIn` / `updatesIn` | 管理员口令门禁的事务内复读与乐观锁写（**不**走 `save`：它是按 `username` + 摘要的乐观锁条件更新） |
 * | `transaction` | 门禁的「事务内再读一次 → 按条件写」 |
 *
 * `updates` **不在**名单里：按主键改的那两处已经改走 `saveNamed`，再留着它就等于
 * 允许「顺手写一条不带 `save` 语义的 UPDATE」。
 */
export type SystemAuthDbConnection = Pick<
  Db,
  'queries' | 'selects' | 'connection' | 'client' | 'modelNamed'
  | 'queriesIn' | 'updatesIn' | 'transaction'
>

/**
 * 用户没有 `tenant_id` 时的回落租户。
 *
 * 为什么是一个容器 token 而不是构造参数：本包的服务按 AGENTS 的纪律**由容器装配**
 * （`@Single()` + `@inject`），而 `root.di.useService()` 不接受调用参数。宿主在装配处
 * `root.di.bindInstance(AUTH_DEFAULT_TENANT_ID, config.DEFAULT_TENANT_ID)`，
 * 于是「回落值从哪来」与「连接从哪来」是同一条路径 —— 不需要第二套手工 `new`。
 *
 * 用 `Symbol.for` 而不是 `Symbol()`：同一个进程里多次 `import` 必须得到同一个值，
 * 否则症状是「宿主绑定了、功能包却解析不到」（与 `GRM_DB` 同一理由）。
 */
export const AUTH_DEFAULT_TENANT_ID: unique symbol = Symbol.for('zjarlin.system-auth.default-tenant-id')
