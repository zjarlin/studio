<template>
  <!--
    租户管理整页由 `runtime_resource: system_tenant` 驱动：
    查询栏（租户名 / 联系人 / 联系手机 / 状态 / 创建时间区间）、表格列、分页与
    权限位来自登记。页面只保留登记表达不了的：套餐名映射、新增/修改表单
    （新租户要建管理员账号）、导出与批量删除。
  -->
  <ContentWrap v-meta="{ parentName: '系统管理', name: '租户管理' }">
    <MetaTable code="system_tenant" selection :actions="HIDDEN_ACTIONS" :column-patch="columnPatch">
      <template #toolbar="{ rawSearch, selected, reload }">
        <el-button v-if="$hasPermi(['system:tenant:create'])" type="primary" plain
          @click="openForm('create')">
          <Icon icon="ep:plus" /> 新增
        </el-button>
        <el-button v-if="$hasPermi(['system:tenant:export'])" type="success" plain :loading="exportLoading"
          @click="handleExport(rawSearch)">
          <Icon icon="ep:download" /> 导出
        </el-button>
        <el-button v-if="$hasPermi(['system:tenant:delete'])" type="danger" plain
          :disabled="(selected as Record<string, unknown>[]).length === 0" @click="handleDeleteBatch(selected, reload)">
          <Icon icon="ep:delete" /> 批量删除
        </el-button>
      </template>

      <template #menu-before="{ row }">
        <el-button v-if="$hasPermi(['system:tenant:update'])" type="primary" link
          @click="openForm('update', row.id)">
          编辑
        </el-button>
        <el-button v-if="$hasPermi(['system:tenant:delete'])" type="danger" link
          @click="handleDelete(row.id)">
          删除
        </el-button>
      </template>
    </MetaTable>
  </ContentWrap>

  <!-- 表单弹窗：添加/修改 -->
  <TenantForm ref="formRef" @success="reload" />
</template>
<script lang="ts" setup>
import ContentWrap from '@zjarlin/ui-compose/content-wrap'
import MetaTable from '@zjarlin/runtime-crud-ui/MetaTable.vue'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { TenantPackageService, TenantService } from '@zjarlin/system-tenant-ui/shared'
import type { TenantPackageVO } from '@zjarlin/system-tenant-ui/shared'
import { dateFormatter } from '@zjarlin/ui-foundation/time/format-time'
import download from '@zjarlin/ui-foundation/file/download'
import TenantForm from './TenantForm.vue'

defineOptions({ name: 'SystemTenant' })

// 接口经注入的 service 取实现：页面不认 URL，也不认传输。
const tenant = useService(TenantService)
const tenantPackage = useService(TenantPackageService)
const message = useMessage()
const { t } = useI18n()

/** 页面自带表单：关掉 Avue 内建的增/改/删/查看按钮。 */
const HIDDEN_ACTIONS = { create: false, update: false, delete: false, view: false }

const packages = ref<TenantPackageVO[]>([])

/**
 * 登记表达不了的列口径：
 * - 联系人 / 联系手机 / 创建时间：旧页可搜，登记只声明了租户名与状态；
 * - 套餐：值是 `packageId`，要显示套餐名（系统租户 0 单独标红）；
 * - 账号额度：旧页用标签显示；
 * - 时间列：`dateFormatter` 去掉后端毫秒以下的原文。
 */
const columnPatch = computed(() => {
  const packageData = packages.value.map((item) => ({
    label: item.name,
    // runtime-crud 的 long 列回字符串，字典值也必须是字符串才能匹配。
    value: String(item.id),
  }))
  return {
    contactName: { search: true, searchOperator: 'like' },
    contactMobile: { search: true, searchOperator: 'like' },
    createTime: { search: true, searchRange: true, formatter: dateFormatter },
    expireTime: { formatter: dateFormatter },
    accountCount: { tag: {} },
    packageId: {
      type: 'select',
      dicData: [{ label: '系统租户', value: '0' }, ...packageData],
    },
  }
})

const tableRef = ref<InstanceType<typeof MetaTable>>()
const reload = () => tableRef.value?.reload()

/** 64 位主键保持字符串；`as number` 只兼容旧契约类型。 */
const idOf = (value: unknown): number => value as number

const formRef = ref<InstanceType<typeof TenantForm>>()
const openForm = (type: 'create' | 'update', id?: unknown) => {
  formRef.value?.open(type, id === undefined ? undefined : idOf(id))
}

const handleDelete = async (id: unknown) => {
  try {
    await message.delConfirm()
    await tenant.deleteTenant(idOf(id))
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
    await tenant.deleteTenantList(ids.map(idOf))
    message.success(t('common.delSuccess'))
    await refresh()
  } catch {}
}

const exportLoading = ref(false)
const handleExport = async (rawSearch: Record<string, unknown>) => {
  try {
    await message.exportConfirm()
    exportLoading.value = true
    const data = await tenant.exportTenant({ ...rawSearch })
    download.excel(data, '租户列表.xls')
  } catch {
  } finally {
    exportLoading.value = false
  }
}

onMounted(async () => {
  packages.value = await tenantPackage.getTenantPackageList()
})
</script>
