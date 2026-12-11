/**
 * 三份用例共用的**装配夹具**：契约目录 + 两个 Service。
 *
 * ## 为什么要有它（而不是每个用例各拼一遍）
 *
 * 装配顺序里有三条硬约束，抄错一条的症状都很远：
 *
 * 1. `loadContractCrudCatalog(db)` 必须在**任何**读写之前跑 —— 它顺手把 18 张表的
 *    描述符登记进 `tgm-ext`（`db.useDescriptors`），而 `db.pages()` / `db.inserts()`
 *    那族端口只认描述符。漏了它，第一条 `page` 会报「没有对应的描述符」。
 * 2. `bindContractCatalog(snapshot)` 是**模块级**的（`contract-snapshot.ts` 用它
 *    绕开 `@Single(TOKEN)` 的替换语义），所以每个用例必须**在结束时解绑** ——
 *    否则上一个用例的 18 份规格会被下一个用例读到，而它们是**另一个库**的表结构。
 * 3. `ContractWriteService` 的构造参数里既有 `db` 又有 `catalog`：`catalog` 是
 *    「哪些模型属于本包」的唯一来源，年龄层面的 `requireSpec()` 靠它判「端点是否由
 *    一份已失效的规格注册过」。
 *
 * ## 上下文为什么默认是「租户 2002 的管理员」
 *
 * 与 JVM 探针的令牌同一份（`/tmp/tok.txt` 的 principal：`userId = 1`、
 * `tenantId = 2002`）。照抄而不是自造，是为了让断言里的 `"updater":"1"`、
 * `"tenantId":"2002"` 与 JVM 的输出逐字对得上 —— 自造一套等于换一套期望值。
 */
import type { HttpContext } from '@zjarlin/platform-http-contract/shared'
import type { Db } from '@zjarlin/tgm-ext/backend'
import {
  bindContractCatalog,
  loadContractCrudCatalog,
  ContractReadService,
  ContractWriteService,
  type ContractCrudCatalog,
} from '../../backend/index.ts'

/** 探针令牌对应的主体（JVM `/tmp/tok.txt`）。 */
export const ADMIN_USER_ID = 1
export const ADMIN_TENANT_ID = '2002'

/** 已登录的上下文。 */
export function adminContext(tenantId: string | null = ADMIN_TENANT_ID): HttpContext {
  return {
    principal: { userId: ADMIN_USER_ID, userType: 2, tenantId, permissions: [], roles: [] },
    visitTenantId: tenantId,
  }
}

/** 别个租户的上下文（跨租户写用例）。 */
export function otherTenantContext(tenantId = '3000'): HttpContext {
  return adminContext(tenantId)
}

export interface Harness {
  readonly catalog: ContractCrudCatalog
  readonly read: ContractReadService
  readonly write: ContractWriteService
  readonly skipped: readonly { readonly modelCode: string; readonly reason: string }[]
  /** 解绑目录快照（每个用例结束必须调，见文件头第 2 条）。 */
  dispose(): void
}

/**
 * 给一条已装配的连接装上契约目录与两个 Service。
 *
 * 注意：`loadContractCrudCatalog()` 只登记描述符，**不建模型** —— 本包全程走
 * `db.pages()` / `db.inserts()` / `db.updates()` / `db.deletes()` / `db.selects()`，
 * 它们只读描述符。所以这里不需要 `db.registerModels()`。
 */
export async function harnessOf(db: Db): Promise<Harness> {
  const snapshot = await loadContractCrudCatalog(db)
  const unbind = bindContractCatalog(snapshot)
  return {
    catalog: snapshot.catalog,
    // 读侧的契约解析器由 `of()` 自己建（它带进程级缓存，每个用例一个实例即可）。
    read: ContractReadService.of(db),
    write: ContractWriteService.of(db, snapshot.catalog),
    skipped: snapshot.skipped,
    dispose: unbind,
  }
}

/** 取一份规格；缺了就是装配事故（契约缺失 / 表没建）。 */
export function specOf(catalog: ContractCrudCatalog, modelCode: string) {
  const spec = catalog.get(modelCode)
  if (spec === undefined) {
    throw new Error(
      `用例期望模型 ${modelCode} 在目录里，但目录没有它。`
      + '检查 lowcode_runtime_contract 里的 MODEL: 行与迁移是否跑全。',
    )
  }
  return spec
}

export type { Db }
