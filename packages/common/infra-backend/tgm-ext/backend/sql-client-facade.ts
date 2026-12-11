import { di } from '@zjarlin/cordis-ext/resolver'
import type { SqlClient } from './contract.ts'
import { createSqlClientHandle } from './sql-client-handle.ts'
import { SQL_CLIENT, type SqlClientHandle } from './sql-client-token.ts'

/**
 * 免注入的裸 ts-grm 客户端入口：
 *
 * ```ts
 * import { sqlClient } from '@zjarlin/tgm-ext'
 *
 * const posts = await sqlClient.rawSql('select * from system_post')
 * const snapshot = sqlClient.current()   // 固定同一代客户端
 * ```
 *
 * ## 为什么需要它（与 `@inject(SQL_CLIENT)` 的分工）
 *
 * bean 那条路要求调用点是一个能写构造注入的类。但有一批位置没有构造器：模块顶层的
 * 模型函数、独立 worker、端口模块、一次性的排障脚本。它们要么被 Fiber 生命周期挡在门外，
 * 要么为了一个查询去写一个只为注入而存在的类。`sqlClient` 就是这些位置的同一个句柄。
 *
 * 两者不是两套实现：都走 [`createSqlClientHandle`](sql-client-handle.ts)。代理对象本身不共享
 * （门面的身份要跨宿主重装稳定，bean 的身份由容器给），但**解析路径共享**：
 * 门面每次访问都经容器里的 `SqlClientBean.current()`，取到的是同一个 `db.client()` 快照。
 *
 * ## 为什么是常量 + 惰性解析
 *
 * - **常量**：`export const sqlClient` 的对象身份在整个进程内不变，可以安全地当模块级
 *   依赖持有；热插拔宿主或换代不会留下悬空引用。
 * - **惰性**：模块求值期容器可能还没装（`@Single` 登记早于 `InversifyBackend` 构造，
 *   绑定又晚于两者），任何 eager 解析都会在 import 顺序上炸；所以每次成员访问才解析。
 * - **跟随最新宿主**：解析走 `@zjarlin/cordis-ext/resolver` 的进程级解析器（与端口模块
 *   live binding 同一条判据 —— 最后安装的宿主答话）。那是零依赖窄入口（实测打包 3 KB），
 *  **不会把 Inversify 与装饰器反射带进根入口** —— 这条必须守住：根入口同时被浏览器侧的
 *   夹具与页面图元引用。
 *
 * ## 装配前提
 *
 * 宿主必须已经做过两件事，缺一件都会在**第一次访问成员时**响亮失败：
 *
 * 1. 求值过 `import '@zjarlin/tgm-ext/di'`（登记 `@Single(SQL_CLIENT)`）；
 * 2. 把 `Db` 绑进容器（`root.di.bindInstance(GRM_DB, db)`）。
 *
 * 本仓 `backend-ts/src/app/host/plugins.ts` 已包含第 1 条。
 */
export const sqlClient: SqlClientHandle = createSqlClientHandle(resolveClient)

/** 每次成员访问现解析：容器 → `SQL_CLIENT` bean → 当前这一代裸客户端。 */
function resolveClient(): SqlClient {
  const bean = di.get(SQL_CLIENT, { optional: true })
  if (bean === undefined) {
    throw new Error(
      '未装配 sqlClient：宿主需要先 import \'@zjarlin/tgm-ext/di\'（登记 SQL_CLIENT bean），'
      + '并 root.di.bindInstance(GRM_DB, db)。'
      + '没有 DI 桥的独立进程请直接持有 Db，改调 db.client()。',
    )
  }
  return bean.current()
}
