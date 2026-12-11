<template>
  <!--
    套餐管理整页由 `runtime_resource: system_tenant_package` 驱动：
    查询栏（套餐名 / 状态 / 创建时间区间）、表格列、分页与权限位来自登记。
    页面只保留登记表达不了的：新增/修改表单（套餐要勾菜单树）与批量删除。
  -->
  <ContentWrap v-meta="{ parentName: '系统管理', name: '租户套餐' }">
    <MetaTable code="system_tenant_package" selection :actions="HIDDEN_ACTIONS" :column-patch="columnPatch">
      <template #toolbar="{ selected, reload }">
        <el-button v-if="$hasPermi(['system:tenant-package:create'])" type="primary" plain
          @click="openForm('create')">
          <Icon icon="ep:plus" /> 新增
        </el-button>
        <el-button v-if="$hasPermi(['system:tenant-package:delete'])" type="danger" plain
          :disabled="(selected as Record<string, unknown>[]).length === 0" @click="handleDeleteBatch(selected, reload)">
          <Icon icon="ep:delete" /> 批量删除
        </el-button>
      </template>

      <template #menu-before="{ row }">
        <el-button v-if="$hasPermi(['system:tenant-package:update'])" type="primary" link
          @click="openForm('update', row.id)">
          修改
        </el-button>
        <el-button v-if="$hasPermi(['system:tenant-package:delete'])" type="danger" link
          @click="handleDelete(row.id)">
          删除
        </el-button>
      </template>
    </MetaTable>
  </ContentWrap>

  <!-- 表单弹窗：添加/修改（菜单树在契约表单里） -->
  <TenantPackageForm ref="formRef" @success="reload" />
</template>
<script lang="ts" setup>
import ContentWrap from '@zjarlin/ui-compose/content-wrap'
import MetaTable from '@zjarlin/runtime-crud-ui/MetaTable.vue'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { TenantPackageService } from '@zjarlin/system-tenant-ui/shared'
import { dateFormatter } from '@zjarlin/ui-foundation/time/format-time'
import TenantPackageForm from './TenantPackageForm.vue'

defineOptions({ name: 'SystemTenantPackage' })

// 接口经注入的 service 取实现：页面不认 URL，也不认传输。
const tenantPackage = useService(TenantPackageService)
const message = useMessage()
const { t } = useI18n()

/** 页面自带表单：关掉 Avue 内建的增/改/删/查看按钮。 */
const HIDDEN_ACTIONS = { create: false, update: false, delete: false, view: false }

/** 登记没声明的查询口径：创建时间区间。 */
const columnPatch = {
  createTime: { search: true, searchRange: true, formatter: dateFormatter },
}

const tableRef = ref<InstanceType<typeof MetaTable>>()
const reload = () => tableRef.value?.reload()

/** 64 位主键保持字符串；`as number` 只兼容旧契约类型。 */
const idOf = (value: unknown): number => value as number

const formRef = ref<InstanceType<typeof TenantPackageForm>>()
const openForm = (type: 'create' | 'update', id?: unknown) => {
  formRef.value?.open(type, id === undefined ? undefined : idOf(id))
}

const handleDelete = async (id: unknown) => {
  try {
    await message.delConfirm()
    await tenantPackage.deleteTenantPackage(idOf(id))
    message.success(t('common.delSuccess'))
    await reload()
  } catch {}
}

const handleDeleteBatch = async (
  selected: Record<string, unknown>[],
  refresh: () => Promise<void>,
) => {
  const ids = selected
    .map((row) => row['id'])
    .filter((id): id is string | number => id !== undefined && id !== null)
  if (ids.length === 0) return
  try {
    await message.delConfirm()
    await tenantPackage.deleteTenantPackageList(ids.map(idOf))
    message.success(t('common.delSuccess'))
    await refresh()
  } catch {}
}
</script>
