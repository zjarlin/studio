/**
 * `system_tenant` / `system_tenant_package` 的实体声明。
 *
 * DDL 来自 `system/tenant` 的 `V20260926_110007__system_tenant_baseline.sql`（SQLite）
 * 与对应的 PostgreSQL 基线。这里**只声明列映射**：本仓的 DDL 归迁移引擎，
 * `synchronize` 永远是 `false`，声明了也不生效。
 *
 * 两个细节按真表走而不是按直觉：
 *
 * - **`system_tenant` 没有 `tenant_id` 列**。它是租户表本身，租户隔离维度就是它的
 *   主键。这一条决定了通用 `simpleList` 的 `tenantCondition()` 对它**不生效**
 *   （`PersistentCrudOperations` 的 `tenantIdProp == null` 时直接返回 `null`），
 *   所以 `/system/tenant/simple-list` 返回**全部**租户 —— 与 Kotlin 一致。
 *   给它加一个 `tenantId` 会让列表只剩自己那一条，顶栏切换器就只有一个选项。
 * - **`websites` / `menu_ids` 是 JSON 文本**（PostgreSQL `jsonb`、SQLite `TEXT`）。
 *   声明成 `varchar` 而不是 `simple-json`：与 `SystemRole.data_scope_dept_ids`
 *   同一条理由 —— 读侧要把原文交给 service 显式 `JSON.parse` 并收敛坏值，
 *   让驱动自动解会让「坏 JSON 该报错还是回空」变成方言差异。
 * - **`contact_user_id` / `package_id` 是 `ForeignKeyType.FAKE`**（Kotlin 注释原文），
 *   库里没有外键约束。所以关联抓取是「按 id 再查一次、查不到就没有这个键」，
 *   不能写成 `INNER JOIN`（那会把指向已删用户的租户整行丢掉）。
 */
import { defineEntity } from '@zjarlin/entity-model/backend'

/**
 * `system_tenant` —— 租户。
 *
 * `status` 带 `@get:Dict("common_status")`，响应里多一个 `status_dictText`。
 * 这个键**不是**实体列，是字典翻译的产物，在 service 里补。
 */
export const SystemTenant = defineEntity(
  'SystemTenant',
  'system_tenant',
  [],
  {
    id: { type: 'bigint', primary: true },
    createTime: { type: 'varchar' },
    updateTime: { type: 'varchar', nullable: true },
    updater: { type: 'bigint', nullable: true },
    creator: { type: 'bigint', nullable: true },
    accountCount: { type: 'integer', nullable: true },
    contactMobile: { type: 'varchar', nullable: true },
    contactName: { type: 'varchar', nullable: true },
    expireTime: { type: 'varchar', nullable: true },
    name: { type: 'varchar' },
    status: { type: 'integer' },
    websites: { type: 'varchar', nullable: true },
    contactUserId: { type: 'bigint', nullable: true },
    packageId: { type: 'bigint', nullable: true },
  },
)

/**
 * `system_tenant_package` —— 租户套餐。
 *
 * `menu_ids` 是菜单编号数组（`@Serialized List<Long>?`）。它在响应里是
 * **数字数组**，不是字符串数组 —— `TenantPackage` 实体声明的 `arrayItemType` 是
 * `integer`，与 `websites` 的 `string` 不同。
 */
export const SystemTenantPackage = defineEntity(
  'SystemTenantPackage',
  'system_tenant_package',
  [],
  {
    id: { type: 'bigint', primary: true },
    createTime: { type: 'varchar' },
    updateTime: { type: 'varchar', nullable: true },
    updater: { type: 'bigint', nullable: true },
    creator: { type: 'bigint', nullable: true },
    name: { type: 'varchar' },
    remark: { type: 'varchar', nullable: true },
    status: { type: 'integer' },
    menuIds: { type: 'varchar', nullable: true },
  },
)

/** 本包要注册进连接的实体。宿主把它拼进自己的 `setEntities` 列表。 */
export const SYSTEM_TENANT_ENTITIES = [SystemTenant, SystemTenantPackage] as const
