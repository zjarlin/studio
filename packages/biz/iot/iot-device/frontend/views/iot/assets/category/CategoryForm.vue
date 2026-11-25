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
    <el-form
      ref="formRef"
      v-loading="formLoading"
      :model="formData"
      :rules="formRules"
      label-position="top"
    >
      <el-row class="!mx-0" :gutter="16">
        <el-col :span="12">
          <el-form-item :label="`${source?.label ?? '分类'}名称`" prop="name">
            <el-input v-model="formData.name" :placeholder="`请输入${source?.label ?? '分类'}名称`" />
          </el-form-item>
        </el-col>
        <el-col v-if="source?.hasSort" :span="12">
          <el-form-item label="排序值" prop="sort">
            <el-input-number v-model="formData.sort" class="!w-100%" controls-position="right" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item :label="`上级${source?.label ?? '分类'}`" prop="parentId">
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
import { ref, computed, nextTick } from 'vue'
import { useMessage } from '@ui-kit/host'
import { useI18n } from '@zjarlin/i18n/host'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { categorySource, excludeSubtree, filterCategoryNode, parentIdOf } from './category-source'
import type { CategoryKind, CategoryNode, EntityId } from './category-source'
import { IOT_DEVICE_SERVICE_TOKEN } from '../../../../../shared/index.ts'

defineOptions({ name: 'CategoryForm' })

const props = defineProps<{ kind: CategoryKind }>()

const emit = defineEmits<{ success: [] }>()
const message = useMessage()
const { t } = useI18n()
const service = useService(IOT_DEVICE_SERVICE_TOKEN, { optional: true })

const source = computed(() => service ? categorySource(service, props.kind) : undefined)

const dialogVisible = ref(false)
const dialogTitle = ref('')
const formLoading = ref(false)
const formType = ref<'create' | 'update'>('create')
const editingId = ref<EntityId>()
const formRef = ref()

// 只提交界面上真实存在的字段：设备分类没有排序值，混进去会让后端多收一个无用字段。
const initialFormData = () => (source.value?.hasSort ? { name: '', sort: undefined } : { name: '' })
const formData = ref<Record<string, any>>(initialFormData())
const formRules = computed(() => ({
  name: [
    {
      required: true,
      message: `${source.value?.label ?? '分类'}名称不能为空`,
      trigger: 'blur'
    }
  ]
}))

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
  formData.value = initialFormData()
  formLoading.value = true
  dialogVisible.value = true
  try {
    await loadParentTree()
    if (id !== undefined) {
      const record = await source.value.load(id)
      formData.value = { ...initialFormData(), ...record }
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
  // 字段顺序固定：create 不带 id，update 带 id，其余按是否有排序值追加。
  const fields =
    formType.value === 'create'
      ? ['name', ...(source.value.hasSort ? ['sort'] : [])]
      : ['id', 'name', ...(source.value.hasSort ? ['sort'] : [])]
  const input = Object.fromEntries(fields.map((key) => [key, formData.value[key]]))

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
