<template>
  <!--
    角色管理整页由 `runtime_resource: system_role` 的登记驱动：搜索、表格、新增/编辑、
    分页与基础权限位都来自登记；写动作经 `option.writePath` 落到 `/system/role/*`。
    页面只保留登记表达不了的两类动作：
      · 工具栏的导出 / 批量删除（`#toolbar` 作用域给搜索条件与勾选行）；
      · 行内的「视图权限 / 数据权限」（`#menu-before` 插槽）。
  -->
  <ContentWrap v-meta="{ parentName: '系统管理', name: '角色管理' }">
    <MetaTable ref="tableRef" code="system_role" selection :column-patch="columnPatch">
      <template #toolbar="{ rawSearch, selected, reload }">
        <UiButton v-if="$hasPermi(['system:role:export'])" type="success" plain :loading="exportLoading"
          @click="handleExport(rawSearch)">
          导出
        </UiButton>
        <UiButton v-if="$hasPermi(['system:role:delete'])" type="danger" plain
          :disabled="(selected as Record<string, unknown>[]).length === 0" @click="handleDeleteBatch(selected, reload)">
          批量删除
        </UiButton>
      </template>
      <template #menu-before="{ row }">
        <UiButton v-if="$hasPermi(['system:permission:assign-role-menu'])" link type="primary"
          @click="openAssignMenuForm(row)">
          视图权限
        </UiButton>
        <UiButton v-if="$hasPermi(['system:permission:assign-role-data-scope'])" link type="primary"
          @click="openDataPermissionForm(row)">
          数据权限
        </UiButton>
      </template>
    </MetaTable>
    <!-- 两个分配弹窗仍是业务页自己的语义：它们写的是关联端点，不是角色主表。 -->
    <RoleAssignMenuForm ref="assignMenuFormRef" @success="reload" />
    <RoleDataPermissionForm ref="dataPermissionFormRef" @success="reload" />
  </ContentWrap>
</template>
<script lang="ts" setup>
import { UiButton } from '@zjarlin/ui-overlay'
import { useMessage } from '@zjarlin/ui-ports/host/message'
import ContentWrap from '@zjarlin/ui-compose/content-wrap'
import MetaTable from '@zjarlin/runtime-crud-ui/MetaTable.vue'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { RoleService } from '@zjarlin/system-user-ui/shared'
import download from '@zjarlin/ui-foundation/file/download'
import type { RoleVO } from '@zjarlin/system-user-ui/shared'
import RoleAssignMenuForm from './RoleAssignMenuForm.vue'
import RoleDataPermissionForm from './RoleDataPermissionForm.vue'
defineOptions({ name: 'SystemRole' })
// 接口经注入的 service 取实现：页面不认 URL，也不认传输。
const role = useService(RoleService)
const message = useMessage()
const { t } = useI18n()
const exportLoading = ref(false)
const tableRef = ref<InstanceType<typeof MetaTable>>()
const assignMenuFormRef = ref()
const dataPermissionFormRef = ref()
/** 分配弹窗成功后刷新登记表格。 */
const reload = () => tableRef.value?.reload()
/**
 * 类型与数据范围由专用端点维护（角色类型是内置/自定义，数据范围有分配弹窗），
 * 不放进主表的新增/编辑表单；`type` 仍留在表格里，`dataScope` 表格也不展示。
 */
const columnPatch = {
  type: { addDisplay: false, editDisplay: false, viewDisplay: false },
  dataScope: { hide: true, addDisplay: false, editDisplay: false, viewDisplay: false },
  // 旧角色页的「创建时间」区间查询；`searchRange` 让 Avue 画日期区间，
  // 控制器把它改写成 `createTime__gte` / `createTime__lte`。
  createTime: { search: true, searchRange: true },
}
const openAssignMenuForm = (row: RoleVO) => assignMenuFormRef.value?.open(row)
/**
 * 列表行由 Avue 归一化，`dataScopeDeptIds` 不是列、会被丢掉；打开前回读一次
 * `/system/role/get`，否则弹窗只能看到数据范围、看不到已选部门。
 */
const openDataPermissionForm = async (row: RoleVO) => {
  const detail = await role.getRole(Number(row.id))
  await dataPermissionFormRef.value?.open(detail)
}
async function handleExport(search: Record<string, unknown>) {
  try {
    await message.exportConfirm()
    exportLoading.value = true
    const data = await role.exportRole({ ...search })
    download.excel(data, '角色列表.xls')
  } finally {
    exportLoading.value = false
  }
}
async function handleDeleteBatch(selected: Record<string, unknown>[], reloadList: () => Promise<void>) {
  const ids = selected
    .map((row) => row['id'])
    .filter((id): id is string | number => id !== undefined && id !== null)
  if (ids.length === 0) return
  try {
    await message.delConfirm()
    await role.deleteRoleList(ids.map((id) => Number(id)))
    message.success(t('common.delSuccess'))
    await reloadList()
  } catch {
    // 取消或失败由 message / 传输层提示。
  }
}
</script>
