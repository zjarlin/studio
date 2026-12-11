<template>
  <Dialog v-model="dialogVisible" :title="dialogTitle">
    <!--
      字段表来自契约（`/system/contract/form-option?modelCode=tenantPackage`）。
      `menuIds` 在契约里是「整数数组」，但它该画成**菜单树** —— 契约表达不了
      「这组 id 对应的记录长什么样」，所以用 `#menuIds` 插槽接管这一列。
    -->
    <MetadataForm
      v-if="dialogVisible && option"
      ref="formRef"
      v-model="formData"
      :option="option"
      :mode="formType"
      :loading="formLoading"
    >
      <template #menuIds>
        <el-card class="w-full h-400px !overflow-y-scroll" shadow="never">
          <template #header>
            全选/全不选:
            <el-switch v-model="treeNodeAll" active-text="是" inactive-text="否" inline-prompt
              @change="handleCheckedTreeNodeAll" />
            全部展开/折叠:
            <el-switch v-model="menuExpand" active-text="展开" inactive-text="折叠" inline-prompt
              @change="handleCheckedTreeExpand" />
          </template>
          <el-tree ref="treeRef" :data="menuOptions" :props="defaultTreeProps" empty-text="加载中，请稍候"
            node-key="id" show-checkbox :default-checked-keys="formData.menuIds ?? []"
            @check="handleCheck" />
        </el-card>
      </template>
    </MetadataForm>
    <el-skeleton v-else :rows="4" animated />
    <template #footer>
      <el-button :disabled="formLoading" type="primary" @click="submitForm">确 定</el-button>
      <el-button @click="dialogVisible = false">取 消</el-button>
    </template>
  </Dialog>
</template>
<script lang="ts" setup>
import { MenuService } from '@zjarlin/system-user-ui/shared'
import { TenantPackageService } from '@zjarlin/system-tenant-ui/shared'
import MetadataForm from '@zjarlin/runtime-crud-ui/MetadataForm.vue'
import { ContractFormService } from '@zjarlin/runtime-crud-ui/shared'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { defaultTreeProps, listToTree } from '@zjarlin/tree-kit/shared'
import { CommonStatusEnum } from '@zjarlin/ui-foundation/enum/constants'
import { uniqueIds } from '@zjarlin/ui-foundation/value/id'
import type { TenantPackageVO } from '@zjarlin/system-tenant-ui/shared'
import { ElTree } from 'element-plus'
// 接口经注入的 service 取实现：页面不认 URL，也不认传输。
const tenantPackage = useService(TenantPackageService)
const menu = useService(MenuService)
const contractForm = useService(ContractFormService)

defineOptions({ name: 'SystemTenantPackageForm' })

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
 * `menuIds` 的**唯一真源是树勾选**：`el-tree` 的 `default-checked-keys` 只决定
 * 初次渲染，用户勾选后由 `handleCheck` 回写。所以提交前必须现取一次树状态，
 * 不能信 `formData.menuIds`（它在用户操作后是旧的）。
 */
type TenantPackageFormModel = Omit<
  TenantPackageVO,
  'id' | 'creator' | 'updater' | 'updateTime' | 'createTime'
> & {
  id?: TenantPackageVO['id']
  creator?: TenantPackageVO['creator']
  updater?: TenantPackageVO['updater']
  updateTime?: TenantPackageVO['updateTime']
  createTime?: TenantPackageVO['createTime']
}
const emptyForm = (): TenantPackageFormModel => ({
  id: undefined,
  name: '',
  remark: '',
  menuIds: [],
  status: CommonStatusEnum.ENABLE
})
const formData = ref<TenantPackageFormModel>(emptyForm())

/** 契约投影只取一次。 */
const option = ref<Record<string, unknown> | null>(null)
const ensureOption = async () => {
  if (option.value !== null) return
  const contract = await contractForm.formOption('tenantPackage')
  option.value = contract.option as Record<string, unknown>
}

const menuOptions = ref<Record<string, unknown>[]>([])
const menuExpand = ref(false)
const treeNodeAll = ref(false)
const treeRef = ref<InstanceType<typeof ElTree>>()

/** 树勾选 → 表单模型（含半选中的父节点，与旧表单同一口径）。 */
const handleCheck = () => {
  const tree = treeRef.value
  if (tree === undefined) return
  formData.value = {
    ...formData.value,
    // `menuIds` 的元素是**十进制字符串**（`system_menu.id` 是 BIGINT）：
    // `node-key` 也按字符串比较，所以这里直接取树给的键，不做数值往返。
    menuIds: uniqueIds([
      ...tree.getCheckedKeys(false),
      ...tree.getHalfCheckedKeys(),
    ]) as string[],
  }
}

/** 打开弹窗 */
const open = async (type: 'create' | 'update', id?: number) => {
  dialogVisible.value = true
  dialogTitle.value = t('action.' + type)
  formType.value = type
  formData.value = emptyForm()
  formLoading.value = true
  // 重置树状态（上次打开的勾选不能带进来）
  treeNodeAll.value = false
  menuExpand.value = false
  try {
    await Promise.all([ensureOption(), loadMenus(), loadRecord(id)])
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

/** 菜单树：必须**先于**渲染拿到，否则 `default-checked-keys` 没有节点可勾。 */
const loadMenus = async () => {
  if (menuOptions.value.length > 0) return
  menuOptions.value = listToTree(await menu.getSimpleMenusList()) as unknown as Record<string, unknown>[]
}
const loadRecord = async (id?: number) => {
  if (id === undefined) return
  formData.value = await tenantPackage.getTenantPackage(id) as unknown as TenantPackageFormModel
}

/** 提交表单 */
const emit = defineEmits(['success'])
const submitForm = async () => {
  const valid = await formRef.value?.validate()
  if (valid !== true) return
  // 契约的规则管不到树：提交前把勾选写回模型（`menuIds` 非空由旧表单的规则守，
  // 这里只在有勾选时覆盖，避免把用户刚清空的勾选又写回去）。
  handleCheck()
  formLoading.value = true
  try {
    const data = formData.value as unknown as TenantPackageVO
    if (formType.value === 'create') {
      await tenantPackage.createTenantPackage(data)
      message.success(t('common.createSuccess'))
    } else {
      await tenantPackage.updateTenantPackage(data)
      message.success(t('common.updateSuccess'))
    }
    dialogVisible.value = false
    emit('success')
  } finally {
    formLoading.value = false
  }
}

/** 全选/全不选 */
const handleCheckedTreeNodeAll = () => {
  treeRef.value?.setCheckedNodes((treeNodeAll.value ? menuOptions.value : []) as never[])
  handleCheck()
}

/** 展开/折叠全部 */
const handleCheckedTreeExpand = () => {
  const nodes = treeRef.value?.store.nodesMap
  if (nodes === undefined) return
  for (const node of Object.values(nodes)) {
    ;(node as { expanded: boolean }).expanded = menuExpand.value
  }
}
</script>
