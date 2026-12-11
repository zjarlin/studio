<template>
  <Dialog v-model="dialogVisible" :title="dialogTitle" width="50%">
    <!--
      字段表来自契约（`/system/contract/form-option?modelCode=tenant`）。
      两处与旧表单不同，都是**协议事实**：
        · 套餐键是 `tenantPackageId`（旧表单写 `packageId`，JVM `GET /system/tenant/get`
          只回前者）；套餐下拉的选项来自套餐接口，用 `columnPatch` 注入。
        · 绑定域名是 `websites`（**数组**，库列是 `jsonb`），旧表单写的是单个 `website`。
      账号 / 密码只在新增时有意义（新租户要建管理员），编辑态用 `hiddenColumns` 摘掉。
    -->
    <MetadataForm
      v-if="dialogVisible && option"
      ref="formRef"
      v-model="formData"
      :option="option"
      :column-patch="columnPatch"
      :hidden-columns="hiddenColumns"
      :mode="formType"
      :loading="formLoading"
    >
      <template #websites>
        <el-select v-model="formData.websites" multiple filterable allow-create default-first-option
          clearable placeholder="输入域名后回车，可填多个" />
      </template>
    </MetadataForm>
    <el-skeleton v-else :rows="6" animated />
    <template #footer>
      <el-button type="primary" @click="submitForm">确 定</el-button>
      <el-button @click="dialogVisible = false">取 消</el-button>
    </template>
  </Dialog>
</template>
<script lang="ts" setup>
import { TenantPackageService, TenantService } from '@zjarlin/system-tenant-ui/shared'
import MetadataForm from '@zjarlin/runtime-crud-ui/MetadataForm.vue'
import { ContractFormService } from '@zjarlin/runtime-crud-ui/shared'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { CommonStatusEnum } from '@zjarlin/ui-foundation/enum/constants'
import type { TenantVO } from '@zjarlin/system-tenant-ui/shared'
import type { TenantPackageVO } from '@zjarlin/system-tenant-ui/shared'
// 接口经注入的 service 取实现：页面不认 URL，也不认传输。
const tenant = useService(TenantService)
const tenantPackage = useService(TenantPackageService)
const contractForm = useService(ContractFormService)

defineOptions({ name: 'SystemTenantForm' })

const { t } = useI18n() // 国际化
const message = useMessage() // 消息弹窗

const dialogVisible = ref(false)
const dialogTitle = ref('')
const formLoading = ref(false)
const formType = ref<'create' | 'update'>('create')
const formRef = ref<InstanceType<typeof MetadataForm>>()

/**
 * 表单模型 = 契约里可写的列。
 *
 * `websites` 是数组（库列 `jsonb`）；`tenantPackageId` 是套餐编号。
 * `username` / `password` 不在契约里（`system_tenant` 表没有这两列）—— 它们是
 * 「新租户的管理员账号」，属于**建租户**这条端点的附加入参。契约没有它们，
 * 所以这里作为附加字段单独维护，不进 `MetadataForm`。
 */
interface TenantFormModel {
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
const emptyForm = (): TenantFormModel => ({
  id: undefined,
  name: '',
  tenantPackageId: undefined,
  contactName: '',
  contactMobile: '',
  accountCount: undefined,
  expireTime: undefined,
  websites: [],
  status: CommonStatusEnum.ENABLE,
  username: undefined,
  password: undefined,
})
const formData = ref<TenantFormModel>(emptyForm())

/** 仅新增可见的附加字段（不在契约里，由下面的附加输入框渲染）。 */
const hiddenColumns = computed<string[]>(() => [])

/** 套餐下拉的选项：来自套餐接口，契约表达不了。 */
const packages = ref<TenantPackageVO[]>([])
type ColumnPatch = Record<string, Record<string, unknown>>
const columnPatch = computed((): ColumnPatch => {
  if (packages.value.length === 0) return {} as ColumnPatch
  return {
    tenantPackageId: {
      type: 'select',
      dicData: packages.value.map((item) => ({ label: item.name, value: item.id })),
      clearable: true,
    },
  }
})

/** 契约投影只取一次。 */
const option = ref<Record<string, unknown> | null>(null)
const ensureOption = async () => {
  if (option.value !== null) return
  const contract = await contractForm.formOption('tenant')
  option.value = contract.option as Record<string, unknown>
}

/** 打开弹窗 */
const open = async (type: 'create' | 'update', id?: number) => {
  dialogVisible.value = true
  dialogTitle.value = t('action.' + type)
  formType.value = type
  formData.value = emptyForm()
  formLoading.value = true
  try {
    await ensureOption()
    const [, record] = await Promise.all([
      loadPackages(),
      id === undefined ? Promise.resolve(undefined) : tenant.getTenant(id),
    ])
    if (record !== undefined) {
      formData.value = toFormModel(record as unknown as TenantVO)
    }
  } catch (error) {
    message.error(error instanceof Error ? error.message : '加载表单元数据失败')
    dialogVisible.value = false
  } finally {
    formLoading.value = false
  }
  await nextTick()
  formRef.value?.clearValidate()
}
defineExpose({ open })

const loadPackages = async () => {
  if (packages.value.length > 0) return
  packages.value = await tenantPackage.getTenantPackageList()
}

/** `get` 响应 → 表单模型：只挑可写的列（响应里还有 `contactUser` 这类关联）。 */
const toFormModel = (record: TenantVO): TenantFormModel => ({
  id: record.id,
  name: record.name ?? '',
  tenantPackageId: (record as unknown as { tenantPackageId?: number }).tenantPackageId,
  contactName: record.contactName ?? '',
  contactMobile: record.contactMobile ?? '',
  accountCount: record.accountCount,
  expireTime: record.expireTime as unknown as string | undefined,
  websites: (record as unknown as { websites?: string[] }).websites ?? [],
  status: record.status,
})

/** 提交表单 */
const emit = defineEmits(['success'])
const submitForm = async () => {
  const valid = await formRef.value?.validate()
  if (valid !== true) return
  formLoading.value = true
  try {
    const data = formData.value as unknown as TenantVO
    if (formType.value === 'create') {
      await tenant.createTenant(data)
      message.success(t('common.createSuccess'))
    } else {
      await tenant.updateTenant(data)
      message.success(t('common.updateSuccess'))
    }
    dialogVisible.value = false
    emit('success')
  } finally {
    formLoading.value = false
  }
}
</script>
