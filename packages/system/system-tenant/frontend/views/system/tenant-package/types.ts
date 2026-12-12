import type { TenantPackageVO } from '@zjarlin/system-tenant-ui/shared'

/**
 * 表单模型 = 契约里可写的列。
 *
 * `menuIds` 的唯一真源是树勾选：提交前必须现取一次树状态，不能信
 * `formData.menuIds`（它在用户操作后是旧的）。
 */
export type TenantPackageFormModel = Omit<
  TenantPackageVO,
  'id' | 'creator' | 'updater' | 'updateTime' | 'createTime'
> & {
  id?: TenantPackageVO['id']
  creator?: TenantPackageVO['creator']
  updater?: TenantPackageVO['updater']
  updateTime?: TenantPackageVO['updateTime']
  createTime?: TenantPackageVO['createTime']
}
