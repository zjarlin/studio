<template>
  <Dialog v-model="dialogVisible" :title="dialogTitle" width="960px">
    <el-form
      ref="formRef"
      v-loading="formLoading"
      :model="formData"
      :rules="formRules"
      label-width="100px"
    >
      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item label="模型名称" prop="name">
            <el-input v-model="formData.name" placeholder="如：设备、产品" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="模型编码" prop="modelCode">
            <el-input v-model="formData.modelCode" placeholder="例如 device" />
          </el-form-item>
        </el-col>
      </el-row>

      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item label="数据表" prop="tableName">
            <el-input v-model="formData.tableName" placeholder="例如 iot_device" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="类名" prop="className">
            <el-input v-model="formData.className" placeholder="例如 IotDevice" />
          </el-form-item>
        </el-col>
      </el-row>

      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item label="功能目录" prop="featureId">
            <el-select v-model="formData.featureId" class="w-full" placeholder="选择所属功能目录">
              <el-option
                v-for="feature in features"
                :key="feature.id"
                :label="feature.name"
                :value="feature.id"
              />
            </el-select>
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="选库" prop="libraryId">
            <el-select v-model="libraryId" class="w-full" placeholder="选择所属库">
              <el-option
                v-for="library in libraries"
                :key="library.id"
                :label="library.displayName"
                :value="library.id"
              />
            </el-select>
          </el-form-item>
        </el-col>
      </el-row>

      <el-form-item label="说明" prop="remark">
        <el-input v-model="formData.remark" placeholder="可选，模型用途说明" />
      </el-form-item>

      <el-divider content-position="left">字段列表</el-divider>
      <el-table :data="formData.fields" border size="small">
        <el-table-column label="编码" width="130">
          <template #default="{ row }">
            <el-input v-model="row.fieldCode" placeholder="fieldCode" />
          </template>
        </el-table-column>
        <el-table-column label="显示名" width="110">
          <template #default="{ row }">
            <el-input v-model="row.label" placeholder="label" />
          </template>
        </el-table-column>
        <el-table-column label="类型" width="130">
          <template #default="{ row }">
            <el-input v-model="row.kotlinType" placeholder="String / Long" />
          </template>
        </el-table-column>
        <el-table-column label="列名" width="130">
          <template #default="{ row }">
            <el-input v-model="row.dbColumn" placeholder="db_column" />
          </template>
        </el-table-column>
        <el-table-column label="操作" width="80">
          <template #default="{ $index }">
            <el-button link type="danger" @click="formData.fields.splice($index, 1)">删除</el-button>
          </template>
        </el-table-column>
      </el-table>
      <el-button class="mt-10px" text type="primary" @click="addField">新增字段</el-button>
    </el-form>

    <template #footer>
      <el-button @click="dialogVisible = false">取消</el-button>
      <el-button :loading="submitLoading" type="primary" @click="submitForm">确定</el-button>
    </template>
  </Dialog>
</template>
<script lang="ts" setup>
import {
  LibraryApi,
  LibraryFeatureApi,
  ModelApi,
  type LibraryFeatureView,
  type LibraryView,
  type ModelCommand
} from '../../../api/studioMetadata'

defineOptions({ name: 'InfraMetadataModelForm' })

const emit = defineEmits(['success'])

const formRef = ref()
const dialogVisible = ref(false)
const dialogTitle = ref('')
const formType = ref<'create' | 'update'>('create')
const formLoading = ref(false)
const submitLoading = ref(false)

const libraries = ref<LibraryView[]>([])
const features = ref<LibraryFeatureView[]>([])
const libraryId = ref<number>()

const formData = reactive<ModelCommand>({
  featureId: 0,
  modelCode: '',
  name: '',
  tableName: '',
  className: '',
  fields: [],
  queries: [],
  relations: []
})

const formRules = computed(() => ({
  name: [{ required: true, message: '请输入模型名称', trigger: 'blur' }],
  modelCode: [{ required: true, message: '请输入模型编码', trigger: 'blur' }],
  tableName: [{ required: true, message: '请输入数据表', trigger: 'blur' }],
  className: [{ required: true, message: '请输入类名', trigger: 'blur' }],
  featureId: [{ required: true, message: '请选择功能目录', trigger: 'change' }]
}))

/** 加载库与功能目录，模型必须归属于某个功能目录。 */
const loadLibraries = async () => {
  try {
    const page = await LibraryApi.page()
    libraries.value = page.list
  } catch (error) {
    useMessage().error((error as Error).message)
  }
}

const loadFeatures = async () => {
  if (!libraryId.value) {
    features.value = []
    return
  }
  try {
    const page = await LibraryFeatureApi.page(libraryId.value)
    features.value = page.rows
  } catch (error) {
    useMessage().error((error as Error).message)
  }
}

watch(libraryId, () => {
  if (formType.value === 'create') {
    formData.featureId = 0
  }
  loadFeatures()
})

const openForm = async (type: 'create' | 'update', id?: number) => {
  formType.value = type
  dialogTitle.value = type === 'create' ? '新增模型' : '编辑模型'
  dialogVisible.value = true
  resetForm()
  await loadLibraries()
  if (id) {
    await loadDetail(id)
  }
}

const resetForm = () => {
  formData.id = null
  formData.featureId = 0
  formData.modelCode = ''
  formData.name = ''
  formData.tableName = ''
  formData.className = ''
  formData.remark = null
  formData.fields = []
  formData.queries = []
  formData.relations = []
  formData.routeConfig = null
  formData.entityConfig = {}
  libraryId.value = undefined
  features.value = []
  formRef.value?.resetFields?.()
}

const loadDetail = async (id: number) => {
  formLoading.value = true
  try {
    const detail = await ModelApi.detail(id)
    Object.assign(formData, detail)
    const owner = libraries.value.find((library) =>
      library.features?.some((feature) => feature.id === detail.featureId)
    )
    if (owner) {
      libraryId.value = owner.id
      features.value = owner.features
    }
  } catch (error) {
    useMessage().error((error as Error).message)
  } finally {
    formLoading.value = false
  }
}

const addField = () => {
  formData.fields.push({
    orderNo: (formData.fields.length + 1) * 10,
    fieldCode: '',
    label: '',
    kotlinType: 'String',
    dbColumn: '',
    required: false,
    createWritable: true,
    updateWritable: true,
    listVisible: true,
    formVisible: true,
    formControl: 'INPUT',
    serialized: false,
    key: false
  })
}

const submitForm = async () => {
  await formRef.value.validate()
  submitLoading.value = true
  try {
    const saved =
      formType.value === 'create'
        ? await ModelApi.add(formData)
        : await ModelApi.update(formData)
    useMessage().success('保存成功')
    dialogVisible.value = false
    emit('success', saved)
  } catch (error) {
    useMessage().error((error as Error).message)
  } finally {
    submitLoading.value = false
  }
}

defineExpose({ open: openForm })
</script>
