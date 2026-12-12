/**
 * 表单模型 = 契约里可写的列。
 *
 * `websites` 是数组（库列 `jsonb`）；`tenantPackageId` 是套餐编号。
 * `username` / `password` 不在契约里（`system_tenant` 表没有这两列）—— 它们是
 * 「新租户的管理员账号」，属于建租户这条端点的附加入参。契约没有它们，
 * 所以这里作为附加字段单独维护，不进 `MetadataForm`。
 */
export interface TenantFormModel {
  id?: number
  name: string
  tenantPackageId?: number
  contactName: string
  contactMobile: string
  accountCount?: number
  expireTime?: string
  websites: string[]
  status: number
  /** 仅新增：新租户的管理员账号。 */
  username?: string
  /** 仅新增：新租户的管理员密码。 */
  password?: string
}
