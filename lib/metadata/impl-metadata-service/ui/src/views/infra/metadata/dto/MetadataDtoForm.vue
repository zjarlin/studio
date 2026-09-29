<template>
  <Dialog v-model="dialogVisible" :title="dialogTitle" width="960px">
    <el-form
      ref="formRef"
      v-loading="formLoading"
      :model="formData"
      :rules="formRules"
      label-width="110px"
    >
      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item label="DTO 名称" prop="name">
            <el-input v-model="formData.name" placeholder="如：设备输入" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="DTO 编码" prop="dtoCode">
            <el-input v-model="formData.dtoCode" placeholder="例如 deviceInput" />
          </el-form-item>
        </el-col>
      </el-row>

      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item label="类名" prop="className">
            <el-input v-model="formData.className" placeholder="例如 DeviceInput" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="类型" prop="kind">
            <el-select v-model="formData.kind" class="w-full">
              <el-option
                v-for="option in kindOptions"
                :key="option.value"
                :label="option.label"
                :value="option.value"
              />
            </el-select>
          </el-form-item>
        </el-col>
      </el-row>

      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item label="来源模型" prop="sourceModelCode">
            <el-select
              v-model="formData.sourceModelCode"
              class="w-full"
              clearable
              placeholder="选择来源模型"
            >
              <el-option
                v-for="model in modelOptions"
                :key="model.id"
                :label="`${model.name}（${model.modelCode}）`"
                :value="model.modelCode"
              />
            </el-select>
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="字段选取" prop="selectionMode">
            <el-select v-model="formData.selectionMode" class="w-full">
              <el-option
                v-for="option in selectionOptions"
                :key="option.value"
                :label="option.label"
                :value="option.value"
              />
            </el-select>
          </el-form-item>
        </el-col>
      </el-row>

      <el-form-item label="说明" prop="description">
        <el-input v-model="formData.description" placeholder="可选，DTO 用途说明" />
      </el-form-item>

      <template v-if="formData.selectionMode === 'EXPLICIT'">
        <el-divider content-position="left">字段列表</el-divider>
        <el-table :data="formData.fields" border size="small">
          <el-table-column label="字段名" width="150">
            <template #default="{ row }">
              <el-input v-model="row.name" placeholder="name" />
            </template>
          </el-table-column>
          <el-table-column label="来源路径" width="170">
            <template #default="{ row }">
              <el-input v-model="row.sourcePath" placeholder="source.path" />
            </template>
          </el-table-column>
          <el-table-column label="可空性" width="140">
            <template #default="{ row }">
              <el-select v-model="row.nullability">
                <el-option label="继承" value="INHERIT" />
                <el-option label="可空" value="NULLABLE" />
                <el-option label="非空" value="NON_NULL" />
              </el-select>
            </template>
          </el-table-column>
          <el-table-column label="说明">
            <template #default="{ row }">
              <el-input v-model="row.description" placeholder="可选" />
            </template>
          </el-table-column>
          <el-table-column label="操作" width="80">
            <template #default="{ $index }">
              <el-button link type="danger" @click="formData.fields.splice($index, 1)">
                删除
              </el-button>
            </template>
          </el-table-column>
        </el-table>
        <el-button class="mt-10px" text type="primary" @click="addField">新增字段</el-button>
      </template>

      <template v-else>
        <el-divider content-position="left">排除路径</el-divider>
        <el-select
          v-model="formData.excludedPaths"
          allow-create
          filterable
          multiple
          placeholder="输入需排除的字段路径后回车"
          class="w-full"
        />
      </template>
    </el-form>

    <template #footer>
      <el-button @click="dialogVisible = false">取消</el-button>
      <el-button :loading="submitLoading" type="primary" @click="submitForm">确定</el-button>
    </template>
  </Dialog>
</template>
<script lang="ts" setup>
import { computed, reactive, ref } from 'vue'
import { DtoApi, type DtoCommand, type ModelView } from '../../../../api/studioMetadata'

defineOptions({ name: 'InfraMetadataDtoForm' })

const props = defineProps<{
  featureId?: number
  modelOptions: ModelView[]
}>()

const emit = defineEmits(['success'])
const message = useMessage()

const kindOptions = [
  { label: '输入', value: 'INPUT' },
  { label: '输出', value: 'OUTPUT' },
  { label: '结构', value: 'STRUCTURE' },
  { label: '视图', value: 'VIEW' }
]

const selectionOptions = [
  { label: '显式字段', value: 'EXPLICIT' },
  { label: '全部标量字段', value: 'ALL_SCALAR_FIELDS' },
  { label: '全部表字段', value: 'ALL_TABLE_FIELDS' },
  { label: '全部深层字段', value: 'ALL_DEEP_FIELDS' }
]

const formRef = ref()
const dialogVisible = ref(false)
const dialogTitle = ref('')
const formType = ref<'create' | 'update'>('create')
const formLoading = ref(false)
const submitLoading = ref(false)

const createForm = (): DtoCommand => ({
  featureId: props.featureId ?? 0,
  dtoCode: '',
  name: '',
  className: '',
  kind: 'INPUT',
  selectionMode: 'EXPLICIT',
  excludedPaths: [],
  fields: [],
  status: 1,
  version: 1
})

const formData = reactive<DtoCommand>(createForm())

const formRules = computed(() => ({
  name: [{ required: true, message: '请输入 DTO 名称', trigger: 'blur' }],
  dtoCode: [{ required: true, message: '请输入 DTO 编码', trigger: 'blur' }],
  className: [{ required: true, message: '请输入类名', trigger: 'blur' }],
  kind: [{ required: true, message: '请选择类型', trigger: 'change' }]
}))

const openForm = async (type: 'create' | 'update', id?: number) => {
  formType.value = type
  dialogTitle.value = type === 'create' ? '新增 DTO' : '编辑 DTO'
  dialogVisible.value = true
  Object.assign(formData, createForm())
  formRef.value?.resetFields?.()
  if (id) {
    await loadDetail(id)
  }
}

const loadDetail = async (id: number) => {
  formLoading.value = true
  try {
    const detail = await DtoApi.detail(id)
    Object.assign(formData, detail)
  } catch (error) {
    message.error((error as Error).message)
  } finally {
    formLoading.value = false
  }
}

const addField = () => {
  formData.fields.push({
    name: '',
    sourcePath: '',
    nullability: 'INHERIT',
    validations: [],
    annotations: []
  })
}

const submitForm = async () => {
  await formRef.value.validate()
  if (!formData.featureId) {
    message.error('请先在列表页选择功能目录')
    return
  }
  submitLoading.value = true
  try {
    formData.featureId = props.featureId ?? formData.featureId
    const saved =
      formType.value === 'create'
        ? await DtoApi.add(formData)
        : await DtoApi.update(formData)
    message.success('保存成功')
    dialogVisible.value = false
    emit('success', saved)
  } catch (error) {
    message.error((error as Error).message)
  } finally {
    submitLoading.value = false
  }
}

defineExpose({ open: openForm })
</script>
