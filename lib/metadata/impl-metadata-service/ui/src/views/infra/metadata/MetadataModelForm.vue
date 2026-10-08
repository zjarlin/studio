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

      <el-divider content-position="left">查询条件</el-divider>
      <el-alert
        class="mb-10px"
        :closable="false"
        show-icon
        type="info"
        title="查询条件决定列表页顶部的筛选控件；字段取自上方字段列表，参数名留空时默认按字段名请求。"
      />
      <div
        v-for="(query, queryIndex) in formData.queries"
        :key="queryIndex"
        class="metadata-query"
      >
        <el-row :gutter="12">
          <el-col :span="6">
            <el-form-item label="编码">
              <el-input v-model="query.queryCode" placeholder="例如 name" />
            </el-form-item>
          </el-col>
          <el-col :span="6">
            <el-form-item label="标签">
              <el-input v-model="query.label" placeholder="列表页显示名" />
            </el-form-item>
          </el-col>
          <el-col :span="5">
            <el-form-item label="组逻辑">
              <el-select v-model="query.logic" class="w-full">
                <el-option
                  v-for="option in queryLogicOptions"
                  :key="option.value"
                  :label="option.label"
                  :value="option.value"
                />
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :span="7">
            <el-form-item label="操作">
              <el-button link type="danger" @click="formData.queries.splice(queryIndex, 1)">
                删除条件组
              </el-button>
            </el-form-item>
          </el-col>
        </el-row>

        <el-table :data="query.items" border size="small">
          <el-table-column label="字段" min-width="140">
            <template #default="{ row }">
              <el-select
                v-model="row.fieldCode"
                filterable
                placeholder="选择字段"
                class="w-full"
                @change="syncParamName(row)"
              >
                <el-option
                  v-for="field in formData.fields"
                  :key="field.fieldCode"
                  :label="field.label ? `${field.label}（${field.fieldCode}）` : field.fieldCode"
                  :value="field.fieldCode"
                />
              </el-select>
            </template>
          </el-table-column>
          <el-table-column label="运算符" width="150">
            <template #default="{ row }">
              <el-select v-model="row.operator" class="w-full">
                <el-option
                  v-for="option in queryOperatorOptions"
                  :key="option.value"
                  :label="option.label"
                  :value="option.value"
                />
              </el-select>
            </template>
          </el-table-column>
          <el-table-column label="值类型" width="140">
            <template #default="{ row }">
              <el-select v-model="row.valueType" class="w-full">
                <el-option
                  v-for="option in queryValueTypeOptions"
                  :key="option.value"
                  :label="option.label"
                  :value="option.value"
                />
              </el-select>
            </template>
          </el-table-column>
          <el-table-column label="参数名" width="150">
            <template #default="{ row }">
              <el-input v-model="row.paramName" placeholder="留空用字段名" />
            </template>
          </el-table-column>
          <el-table-column label="操作" width="80">
            <template #default="{ $index }">
              <el-button link type="danger" @click="query.items.splice($index, 1)">删除</el-button>
            </template>
          </el-table-column>
        </el-table>
        <el-button class="mt-10px" text type="primary" @click="addQueryItem(query)">
          新增字段条件
        </el-button>
      </div>
      <el-button class="mt-10px" text type="primary" @click="addQuery">新增查询条件组</el-button>
      <template v-if="formData.routeConfig">
        <el-divider content-position="left">业务标识自动生成</el-divider>
        <el-form-item label="默认转拼音">
          <el-switch v-model="autoIdentifier" />
          <span class="ml-10px">新建时随名称生成，手改后停止联动</span>
        </el-form-item>
        <el-table :data="identifierRules" size="small">
          <el-table-column label="标识字段">
            <template #default="{ row }">
              <el-select v-model="row.target" placeholder="选择标识字段">
                <el-option v-for="field in identifierFields" :key="field.fieldCode" :label="field.label" :value="field.fieldCode" />
              </el-select>
            </template>
          </el-table-column>
          <el-table-column label="名称来源（留空关闭该字段）">
            <template #default="{ row }">
              <el-select v-model="row.source" clearable placeholder="关闭自动生成">
                <el-option v-for="field in identifierFields" :key="field.fieldCode" :label="field.label" :value="field.fieldCode" />
              </el-select>
            </template>
          </el-table-column>
          <el-table-column label="操作" width="80">
            <template #default="{ $index }">
              <el-button link type="danger" @click="identifierRules.splice($index, 1)">删除</el-button>
            </template>
          </el-table-column>
        </el-table>
        <el-button text type="primary" @click="identifierRules.push({ target: '', source: '' })">新增覆盖规则</el-button>
      </template>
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
  type ModelCommand,
  type QueryCommand,
  type QueryConditionCommand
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

/** 查询组逻辑、运算符与值类型；与后端 site.addzero.studio.contract 枚举保持一致。 */
const queryLogicOptions = [
  { label: '并且', value: 'AND' },
  { label: '或者', value: 'OR' }
]

const queryOperatorOptions = [
  { label: '等于', value: 'EQ' },
  { label: '不等于', value: 'NE' },
  { label: '包含', value: 'LIKE' },
  { label: '以此开始', value: 'STARTS_WITH' },
  { label: '以此结束', value: 'ENDS_WITH' },
  { label: '大于', value: 'GT' },
  { label: '大于等于', value: 'GE' },
  { label: '小于', value: 'LT' },
  { label: '小于等于', value: 'LE' },
  { label: '在集合中', value: 'IN' },
  { label: '不在集合中', value: 'NOT_IN' },
  { label: '区间', value: 'BETWEEN' },
  { label: '时间区间', value: 'TIME_RANGE' },
  { label: '空值状态', value: 'NULL_STATE' },
  { label: '零值状态', value: 'ZERO_STATE' }
]

const queryValueTypeOptions = [
  { label: '单值', value: 'SINGLE' },
  { label: '区间', value: 'RANGE' },
  { label: '日期区间', value: 'DATE_RANGE' },
  { label: '日期时间区间', value: 'DATETIME_RANGE' },
  { label: '多值', value: 'MULTIPLE' }
]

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

const identifierRules = ref<Array<{ target: string; source: string }>>([])
const identifierFields = computed(() => formData.fields.filter((field) =>
  ['String', 'kotlin.String'].includes(field.kotlinType) && !field.serialized))
const autoIdentifier = computed({
  get: () => formData.routeConfig?.autoIdentifier !== false,
  set: (value: boolean) => { if (formData.routeConfig) formData.routeConfig.autoIdentifier = value }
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
  identifierRules.value = []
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
    const sources = (formData.routeConfig?.identifierSources ?? {}) as Record<string, string | null>
    identifierRules.value = Object.entries(sources).map(([target, source]) => ({ target, source: source ?? '' }))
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

const addQuery = () => {
  formData.queries.push({
    orderNo: (formData.queries.length + 1) * 10,
    queryCode: '',
    label: '',
    logic: 'AND',
    items: []
  })
}

const addQueryItem = (query: QueryCommand) => {
  const item: QueryConditionCommand = {
    orderNo: (query.items.length + 1) * 10,
    fieldCode: '',
    operator: 'EQ',
    valueType: 'SINGLE',
    paramName: null
  }
  query.items.push(item)
}

/** 记录自动同步过的参数名，用户手改后不再覆盖。 */
const autoParamNames = new WeakMap<QueryConditionCommand, string>()

/** 参数名默认跟随字段名，保证生成的列表页参数与运行时属性映射一致。 */
const syncParamName = (item: QueryConditionCommand) => {
  const autoValue = autoParamNames.get(item)
  if (item.paramName && item.paramName !== autoValue) {
    return
  }
  item.paramName = item.fieldCode
  autoParamNames.set(item, item.fieldCode)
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

/** 空参数名、空标签或空字段条件会被后端拒绝，先给出可读提示，避免整份模型保存失败。 */
const validateQueries = () => {
  for (const [index, query] of formData.queries.entries()) {
    const position = index + 1
    if (!query.queryCode?.trim()) {
      useMessage().error(`第 ${position} 个查询条件组缺少参数名`)
      return false
    }
    if (!query.label?.trim()) {
      useMessage().error(`第 ${position} 个查询条件组缺少标签`)
      return false
    }
    if (!query.items.length) {
      useMessage().error(`第 ${position} 个查询条件组至少需要一个字段条件`)
      return false
    }
    if (query.items.some((item) => !item.fieldCode)) {
      useMessage().error(`第 ${position} 个查询条件组存在未选择字段的条件`)
      return false
    }
  }
  return true
}

const submitForm = async () => {
  await formRef.value.validate()
  if (!validateQueries()) {
    return
  }
  if (formData.routeConfig) {
    const targets = identifierRules.value.map((rule) => rule.target)
    if (targets.some((target) => !target) || new Set(targets).size !== targets.length) {
      useMessage().error('请选择标识字段，且每个标识字段只能配置一次')
      return
    }
    formData.routeConfig.identifierSources = Object.fromEntries(identifierRules.value.map((rule) => [rule.target, rule.source || null]))
  }
  formData.queries.forEach((query) => query.items.forEach(syncParamName))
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

<style scoped>
.metadata-query {
  margin-bottom: 16px;
  padding: 12px 16px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 4px;
}
</style>
