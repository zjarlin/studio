<!--
  产品分类 / 设备分类共用的新增-修改表单。

  两种分类是同一个数据形状：名称 + 上级分类；产品分类多一个排序值。
  所以这里只有一份表单，差异从 `source` 描述里取（label / hasSort），
  不再为「产品分类表单」「设备分类表单」各维护一套同构实现。
-->
<template>
  <Dialog
    v-model="dialogVisible"
    :close-on-click-modal="false"
    :title="dialogTitle"
    max-height="60vh"
    scroll
    width="min(760px, calc(100vw - 32px))"
  >
    <!--
      字段表来自契约：产品分类 `iotProductCategory` / 设备分类 `iotDeviceCategory`
      （两者的差别只有「有没有排序值」，那是 `columnPatch` 之外的 `hiddenColumns`）。
      `parentId` 不在契约的可见列里（分类树的上级关系是 `changeParent` 端点管的），
      所以用 `#parentId` 插槽单独接树，并在提交后调 `changeParent`。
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
      <template #parentId>
        <el-tree-select
          v-model="parentId"
          v-loading="parentTreeLoading"
          :data="parentTreeRows"
          :props="parentTreeProps"
          :filter-node-method="filterCategoryNode"
          filterable
          clearable
          check-strictly
          node-key="id"
          :placeholder="`请选择上级${source?.label ?? '分类'}`"
        />
      </template>
    </MetadataForm>
    <el-skeleton v-else :rows="3" animated />

    <template #footer>
      <el-button :disabled="formLoading" type="primary" @click="submitForm">确定</el-button>
      <el-button @click="dialogVisible = false">取消</el-button>
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import { ref, computed, nextTick } from 'vue'
import { useMessage } from '@zjarlin/ui-ports/host'
import { useI18n } from '@zjarlin/i18n/host'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import MetadataForm from '@zjarlin/runtime-crud-ui/MetadataForm.vue'
import { ContractFormService } from '@zjarlin/runtime-crud-ui/shared'
import { categorySource, excludeSubtree, filterCategoryNode, parentIdOf } from './category-source'
import type { CategoryKind, CategoryNode, EntityId } from './category-source'
import { IOT_DEVICE_SERVICE_TOKEN } from '../../../../../shared/index.ts'

defineOptions({ name: 'CategoryForm' })

const props = defineProps<{ kind: CategoryKind }>()

const emit = defineEmits<{ success: [] }>()
const message = useMessage()
const { t } = useI18n()
const service = useService(IOT_DEVICE_SERVICE_TOKEN, { optional: true })
const contractForm = useService(ContractFormService)

const source = computed(() => service ? categorySource(service, props.kind) : undefined)

/** 契约模型码：产品分类与设备分类各一份。 */
const MODEL_CODE = computed(() => props.kind === 'product' ? 'iotProductCategory' : 'iotDeviceCategory')

const dialogVisible = ref(false)
const dialogTitle = ref('')
const formLoading = ref(false)
const formType = ref<'create' | 'update'>('create')
const editingId = ref<EntityId>()
const formRef = ref<InstanceType<typeof MetadataForm>>()

/** 表单模型 = 契约里可写的列（名称 / 命名空间 / 排序值）。 */
interface CategoryFormModel {
  id?: EntityId
  name: string
  namespace?: string
  sort?: number
}
const emptyForm = (): CategoryFormModel => ({ name: '', namespace: '', sort: undefined })
const formData = ref<CategoryFormModel>(emptyForm())

/** 设备分类没有「排序值」这一列（旧表单也是这样按 `hasSort` 分叉的）。 */
const hiddenColumns = computed(() => (source.value?.hasSort ? [] : ['sort']))

/** 契约投影只按模型码取一次（两种分类各缓存一份）。 */
const options = new Map<string, Record<string, unknown>>()
const option = ref<Record<string, unknown> | null>(null)
const ensureOption = async () => {
  const code = MODEL_CODE.value
  const cached = options.get(code)
  if (cached !== undefined) {
    option.value = cached
    return
  }
  const contract = await contractForm.formOption(code)
  options.set(code, contract.option as Record<string, unknown>)
  option.value = contract.option as Record<string, unknown>
}

/** 分类没有关联下拉：`parentId` 走插槽，这里留一个空补丁占位。 */
type ColumnPatch = Record<string, Record<string, unknown>>
const columnPatch = computed((): ColumnPatch => ({} as ColumnPatch))

const parentTreeRows = ref<CategoryNode[]>([])
const parentId = ref<EntityId>()
const parentTreeLoading = ref(false)
const parentTreeProps = { children: 'children', label: 'name' }

async function loadParentTree() {
  if (!source.value) return
  parentTreeLoading.value = true
  try {
    const rows = await source.value.tree()
    if (editingId.value === undefined) {
      parentTreeRows.value = rows
      return
    }
    parentId.value = parentIdOf(rows, editingId.value)
    parentTreeRows.value = excludeSubtree(rows, editingId.value)
  } finally {
    parentTreeLoading.value = false
  }
}

const open = async (type: 'create' | 'update', id?: EntityId, defaultParentId?: EntityId) => {
  if (!source.value) return
  formType.value = type
  editingId.value = id
  parentId.value = defaultParentId
  dialogTitle.value = `${type === 'create' ? '新增' : '修改'}${source.value.label}`
  formData.value = emptyForm()
  formLoading.value = true
  dialogVisible.value = true
  try {
    await ensureOption()
    await loadParentTree()
    if (id !== undefined) {
      const record = await source.value.load(id)
      formData.value = { ...emptyForm(), ...(record as unknown as CategoryFormModel) }
    }
  } finally {
    formLoading.value = false
    await nextTick()
    formRef.value?.clearValidate()
  }
}
defineExpose({ open })

const submitForm = async () => {
  if (!source.value) return
  if (formLoading.value) return
  const valid = await formRef.value?.validate().catch(() => false)
  if (!valid) return
  // 字段集固定：create 不带 id，update 带 id；`sort` 只对产品分类提交。
  const fields = [
    ...(formType.value === 'create' ? [] : ['id']),
    'name',
    'namespace',
    ...(source.value.hasSort ? ['sort'] : []),
  ]
  const input = Object.fromEntries(fields.map((key) => [key, formData.value[key as keyof CategoryFormModel]]))

  formLoading.value = true
  try {
    let savedId: EntityId | undefined
    if (formType.value === 'create') {
      const created = await source.value.create(input)
      savedId = created.id
      message.success(t('common.createSuccess'))
    } else {
      await source.value.update(input)
      savedId = editingId.value
      message.success(t('common.updateSuccess'))
    }
    if (savedId !== undefined) {
      await source.value.changeParent({
        nodeId: savedId,
        parentId: parentId.value ?? null
      })
    }
    dialogVisible.value = false
    emit('success')
  } finally {
    formLoading.value = false
  }
}
</script>
