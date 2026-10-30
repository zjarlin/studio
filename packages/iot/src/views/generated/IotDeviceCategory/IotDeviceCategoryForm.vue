<!-- 已固化为源码：由 Studio 生成后转为人工维护，生成器默认不再覆盖。 -->
<template>
  <Dialog
    v-model="dialogVisible"
    :close-on-click-modal="false"
    :title="dialogTitle"
    max-height="60vh"
    scroll
    width="min(760px, calc(100vw - 32px))"
  >
    <el-form ref="formRef" v-loading="formLoading" :model="formData" :rules="formRules" label-position="top">
<el-row class="!mx-0" :gutter="16">
        <el-col :span="12">
          <el-form-item label="设备分类名称" prop="name">
            <el-input v-model="formData.name" placeholder="请输入设备分类名称" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="上级设备分类" prop="parentId">
            <el-tree-select v-model="parentId" v-loading="parentTreeLoading" :data="parentTreeRows" :props="parentTreeProps" :filter-node-method="filterParentTreeNode" filterable clearable check-strictly node-key="id" placeholder="请选择上级设备分类" />
          </el-form-item>
        </el-col>
</el-row>
    </el-form>

    <template #footer>
      <el-button :disabled="formLoading" type="primary" @click="submitForm">确定</el-button>
      <el-button @click="dialogVisible = false">取消</el-button>
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import * as IotDeviceCategoryApi from './IotDeviceCategoryApi'

type IotDeviceCategoryFormData = Parameters<typeof IotDeviceCategoryApi.createIotDeviceCategory>[0]
type EntityId = string | number


defineOptions({ name: 'IotDeviceCategoryForm' })

const emit = defineEmits<{ success: [] }>()
const message = useMessage()
const { t } = useI18n()
const dialogVisible = ref(false)
const dialogTitle = ref('')
const formLoading = ref(false)
const formType = ref<'create' | 'update'>('create')
const editingId = ref<EntityId>()
const formRef = ref()
const initialFormData = () => ({
  name: ''
}) as IotDeviceCategoryFormData
const formData = ref(initialFormData())
const formRules = reactive({

})




type ParentTreeNode = Awaited<ReturnType<typeof IotDeviceCategoryApi.getIotDeviceCategoryTree>>[number]

const parentTreeRows = ref<ParentTreeNode[]>([])
const parentId = ref<EntityId>()
const parentTreeLoading = ref(false)
const parentTreeProps = { children: 'children', label: 'name' }

const filterParentTreeNode = (value: string, data: ParentTreeNode) => {
  return !value || String(data.name ?? '').includes(value)
}

const loadParentTree = async () => {
  parentTreeLoading.value = true
  try {
    const rows = await IotDeviceCategoryApi.getIotDeviceCategoryTree()
    if (editingId.value === undefined) {
      parentTreeRows.value = rows
    } else {
      parentId.value = findParentId(rows, editingId.value)
      parentTreeRows.value = excludeSubtree(rows, editingId.value)
    }
  } finally {
    parentTreeLoading.value = false
  }
}

const findParentId = (nodes: ParentTreeNode[], childId: EntityId, parent?: EntityId): EntityId | undefined => {
  for (const node of nodes) {
    if (String(node.id) === String(childId)) {
      return parent
    }
    const result = findParentId(node.children ?? [], childId, node.id)
    if (result !== undefined) {
      return result
    }
  }
  return undefined
}

const excludeSubtree = (nodes: ParentTreeNode[], excludedId: EntityId): ParentTreeNode[] => nodes
  .filter((node) => String(node.id) !== String(excludedId))
  .map((node) => ({ ...node, children: excludeSubtree(node.children ?? [], excludedId) }))

const open = async (type: 'create' | 'update', id?: EntityId, defaults?: Partial<IotDeviceCategoryFormData>, defaultParentId?: EntityId) => {

  formType.value = type
  editingId.value = id
  parentId.value = defaultParentId

  dialogTitle.value = type === 'create' ? '新增设备分类' : '修改设备分类'
  formData.value = { ...initialFormData(), ...defaults }
  formLoading.value = true
  dialogVisible.value = true
  try {

    await loadParentTree()

    if (id !== undefined) {
      formData.value = { ...initialFormData(), ...await IotDeviceCategoryApi.getIotDeviceCategory(id) }

    }


  } finally {
    formLoading.value = false
    await nextTick()
    formRef.value?.clearValidate()

  }
}
defineExpose({ open })


const submitForm = async () => {
  if (formLoading.value) return



  const valid = await formRef.value?.validate().catch(() => false)
  if (!valid) {

    return
  }
  const inputFields = formType.value === 'create' ? ['name'] : ['id', 'name']
  const input = Object.fromEntries(inputFields.map((key) => [key, formData.value[key]]))

  formLoading.value = true
  try {
    let savedId: EntityId | undefined
    if (formType.value === 'create') {
      const created = await IotDeviceCategoryApi.createIotDeviceCategory(input)
      savedId = created.id
      message.success(t('common.createSuccess'))
    } else {
      await IotDeviceCategoryApi.updateIotDeviceCategory(input)
      savedId = editingId.value
      message.success(t('common.updateSuccess'))
    }
    if (savedId !== undefined) {
      await IotDeviceCategoryApi.changeParentIotDeviceCategory({
        nodeId: savedId,
        parentId: parentId.value ?? null,
      })
    }
    dialogVisible.value = false
    emit('success')
  } finally {
    formLoading.value = false
  }
}
</script>
