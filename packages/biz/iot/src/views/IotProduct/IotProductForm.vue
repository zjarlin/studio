<!-- 已固化为源码：由 Studio 生成后转为人工维护，生成器默认不再覆盖。 -->
<template>
  <section v-if="dialogVisible" class="generated-form--embedded">
    <header v-if="!readonly" class="generated-form__header">
      <strong v-if="showTitle">基本信息</strong>
      <div class="generated-form__actions">
        <el-button :disabled="!formReady" :loading="formLoading" type="primary" @click="submitForm">保存基本信息</el-button>
        <el-button :disabled="formLoading || !formReady" @click="resetForm">重置修改</el-button>
      </div>
    </header>
    <el-form ref="formRef" v-loading="formLoading" :model="formData" :rules="formRules" :disabled="readonly || formLoading || !formReady" label-position="top">
<div :inert="readonly || formLoading">
  <div class="workspace-form__overview">
<div class="workspace-form__image">
  <el-form-item label="产品图片" prop="image">
    <UploadImg v-model="formData.image" :disabled="readonly || formLoading" width="112px" height="112px" />
  </el-form-item>
</div>
<el-descriptions class="workspace-form__summary" :column="summaryColumns" border>
<el-descriptions-item label="产品名称" label-class-name="workspace-form__label--required"><el-form-item prop="name"><el-input aria-label="产品名称" v-model="formData.name" placeholder="请输入产品名称" /></el-form-item></el-descriptions-item>
<el-descriptions-item label="产品标识"><el-form-item prop="productKey"><el-input aria-label="产品标识" v-model="formData.productKey" @input="identifierManual.productKey = true" placeholder="请输入产品标识" /></el-form-item></el-descriptions-item>
<el-descriptions-item label="产品分类" label-class-name="workspace-form__label--required"><el-form-item prop="categoryId"><el-tree-select aria-label="产品分类" v-model="formData.categoryId" :data="categoryOptions" :props="categoryOptionsProps" :filter-node-method="filterCategoryIdTreeNode" check-strictly default-expand-all filterable clearable node-key="id" placeholder="请选择产品分类" /></el-form-item></el-descriptions-item>
<el-descriptions-item label="产品型号"><el-form-item prop="model"><el-input aria-label="产品型号" v-model="formData.model" placeholder="请输入产品型号" /></el-form-item></el-descriptions-item>
<el-descriptions-item label="描述" :span="wideSpan"><el-form-item prop="description"><el-input v-model="formData.description" :rows="3" placeholder="请输入描述" type="textarea" /></el-form-item></el-descriptions-item>
<el-descriptions-item label="备注" :span="wideSpan"><el-form-item prop="remark"><el-input v-model="formData.remark" :rows="3" placeholder="请输入备注" type="textarea" /></el-form-item></el-descriptions-item>
<el-descriptions-item label="设备认证方式"><el-form-item prop="authType"><el-select v-model="formData.authType" clearable placeholder="请选择设备认证方式">
  <el-option v-for="option in getIntDictOptions('iot_validate_type')" :key="option.value" :label="option.label" :value="option.value" />
</el-select></el-form-item></el-descriptions-item>
<el-descriptions-item label="数据格式"><el-form-item prop="dataFormat"><el-select v-model="formData.dataFormat" clearable placeholder="请选择数据格式">
  <el-option v-for="option in getIntDictOptions('iot_data_format')" :key="option.value" :label="option.label" :value="option.value" />
</el-select></el-form-item></el-descriptions-item>
<el-descriptions-item label="联网方式"><el-form-item prop="netType"><el-select v-model="formData.netType" clearable placeholder="请选择联网方式">
  <el-option v-for="option in getIntDictOptions('iot_net_type')" :key="option.value" :label="option.label" :value="option.value" />
</el-select></el-form-item></el-descriptions-item>
<el-descriptions-item label="使用场景"><el-form-item prop="useScenarios"><el-input v-model="formData.useScenarios" placeholder="请输入使用场景" /></el-form-item></el-descriptions-item>
<el-descriptions-item label="产品配置"><el-form-item prop="config"><el-input v-model="formData.config" placeholder="请输入产品配置" /></el-form-item></el-descriptions-item>
<el-descriptions-item label="生产厂家"><el-form-item prop="manufacturer"><el-input v-model="formData.manufacturer" placeholder="请输入生产厂家" /></el-form-item></el-descriptions-item>
<el-descriptions-item label="产品状态"><el-form-item prop="state"><el-select v-model="formData.state" clearable placeholder="请选择产品状态">
  <el-option v-for="option in getIntDictOptions('iot_product_status')" :key="option.value" :label="option.label" :value="option.value" />
</el-select></el-form-item></el-descriptions-item>
</el-descriptions>
  </div>
</div>
    </el-form>

    <AssetProjectField
      v-if="formType === 'update' && editingId != null"
      model-code="iotProduct"
      :asset-id="editingId"
      :project-id="(formData as any).projectId"
      :readonly="readonly"
      @changed="(projectId: string) => emit('project-changed', projectId)"
    />


  </section>
</template>

<script setup lang="ts">
import { getIntDictOptions } from '@/utils/dict'
import { pinyin } from 'pinyin-pro'
import { useWindowSize } from '@vueuse/core'
import { UploadImg } from '@ui-kit/components/UploadFile'
import request from '@/config/axios'
import * as IotProductApi from './IotProductApi'
import AssetProjectField from '@iot/components/AssetProjectField.vue'

type IotProductFormData = Parameters<typeof IotProductApi.createIotProduct>[0] & RelationFormValues
type EntityId = string | number
interface RelationFormValues {
  categoryId?: EntityId
  category?: RelationOption
}

defineOptions({ name: 'IotProductForm' })

// 变更项目后资产立刻离开当前项目上下文，不能按旧项目再拉一次详情；
// 单独的 project-changed 让详情工作台关闭并让列表刷新，而不是走保存成功分支。
const emit = defineEmits<{
  success: [id: EntityId | undefined]
  'project-changed': [projectId: string]
}>()
const message = useMessage()
const { t } = useI18n()
const dialogVisible = ref(false)
const dialogTitle = ref('')
const formLoading = ref(false)
const formType = ref<'create' | 'update'>('create')
const editingId = ref<EntityId>()
const formRef = ref()
const initialFormData = () => ({
  name: '',
  description: '',
  remark: '',
  authType: undefined,
  config: '',
  dataFormat: undefined,
  icon: '',
  image: '',
  manufacturer: '',
  model: '',
  netType: undefined,
  productKey: '',
  state: undefined,
  useScenarios: '',
  categoryId: undefined
}) as IotProductFormData
const formData = ref(initialFormData())
const formRules = reactive({
  name: [{ required: true, message: '产品名称不能为空', trigger: 'blur' }],
  categoryId: [{ required: true, message: '产品分类不能为空', trigger: 'change' }]
})

interface RelationTreeNode {
  id: EntityId
  name?: string
  children?: RelationTreeNode[]
}

interface RelationOption {
  id: EntityId
  name?: string
}

const categoryOptions = ref<RelationTreeNode[]>([])

const categoryOptionsProps = { children: 'children', label: 'name' }
const filterCategoryIdTreeNode = (value: string, data: RelationTreeNode) => {
  return !value || String(data.name ?? '').includes(value)
}

const loadRelationOptions = async () => {
  const [categoryOptionsResult] = await Promise.all([
    request.get({ url: '/iot/product-category/tree' })
  ])
  categoryOptions.value = Array.isArray(categoryOptionsResult) ? categoryOptionsResult : []
}

const identifierManual = reactive({ productKey: false })
const identifierSuppress = ref(false)
const toPinyinIdentifier = (value: unknown): string => {
  const words = pinyin(String(value ?? ''), { toneType: 'none', type: 'array' })
    .flatMap((word) => word.split(/[^a-zA-Z0-9]+/)).filter(Boolean)
  const identifier = words.map((word, index) => index === 0
    ? word.charAt(0).toLowerCase() + word.slice(1)
    : word.charAt(0).toUpperCase() + word.slice(1)).join('')
  return /^\d/.test(identifier) ? '_' + identifier : identifier
}

const updateIdentifierproductKey = () => {
  if (identifierSuppress.value || formType.value !== 'create' || identifierManual.productKey) return
  formData.value.productKey = toPinyinIdentifier(formData.value.name)
}

watch(() => formData.value.name, updateIdentifierproductKey, { flush: 'sync' })

const resetIdentifiers = () => {
  identifierManual.productKey = Boolean(formData.value.productKey)
  if (formType.value === 'create' && !identifierManual.productKey) {
    formData.value.productKey = toPinyinIdentifier(formData.value.name)
  }
}
const props = withDefaults(defineProps<{ readonly?: boolean; record?: object; showTitle?: boolean }>(), { readonly: false, showTitle: true })
const { width } = useWindowSize()
// 基本资料与其余字段合并成一张栅格：屏幕越宽列数越多，长文本占两列。
// 列数上限来自元数据 summaryColumns=3，与 Studio 生成结果保持一致。
const summaryColumns = computed(() => width.value < 720 ? 1 : width.value < 1100 ? Math.min(2, 3) : 3)
const wideSpan = computed(() => Math.min(2, summaryColumns.value))
const savedDraft = ref('')
const formReady = ref(false)
const captureDraft = () => JSON.stringify([formData.value])
const rememberDraft = async () => {
  await nextTick()
  savedDraft.value = captureDraft()
}
const beforeLeave = async (): Promise<boolean> => {
  if (formLoading.value) return false
  if (!formReady.value || props.readonly || captureDraft() === savedDraft.value) return true
  try {
    await message.confirm('基本信息尚未保存，确认放弃修改？')
    return true
  } catch {
    return false
  }
}
const resetForm = async () => {
  if (await beforeLeave()) await open(formType.value, editingId.value)
}



const open = async (type: 'create' | 'update', id?: EntityId, defaults?: Partial<IotProductFormData>, record?: Awaited<ReturnType<typeof IotProductApi.getIotProduct>>) => {
  formReady.value = false
  formLoading.value = true
  identifierSuppress.value = true
  formType.value = type
  editingId.value = id

  dialogTitle.value = type === 'create' ? '新增产品' : '修改产品'
  formData.value = { ...initialFormData(), ...defaults }
  dialogVisible.value = true
  try {
    await loadRelationOptions()


    if (id !== undefined) {
      formData.value = { ...initialFormData(), ...(record ?? await IotProductApi.getIotProduct(id)) }
      if (formData.value.categoryId == null) formData.value.categoryId = formData.value.category?.id
    }

    formReady.value = true
  } finally {
    resetIdentifiers()
    identifierSuppress.value = false
    formLoading.value = false
    await nextTick()
    formRef.value?.clearValidate()
    await rememberDraft()
  }
}
defineExpose({ open, beforeLeave })


const submitForm = async () => {
  if (formLoading.value) return
  if (props.readonly || !formReady.value) return


  const valid = await formRef.value?.validate().catch(() => false)
  if (!valid) {
    await nextTick()
    formRef.value?.scrollToField(Object.keys(formRules).find((key) => formRef.value?.getField?.(key)?.validateState === 'error'))
    return
  }
  const inputFields = formType.value === 'create' ? ['name', 'description', 'remark', 'authType', 'config', 'dataFormat', 'icon', 'image', 'manufacturer', 'model', 'netType', 'productKey', 'state', 'useScenarios', 'categoryId'] : ['id', 'name', 'description', 'remark', 'authType', 'config', 'dataFormat', 'icon', 'image', 'manufacturer', 'model', 'netType', 'productKey', 'state', 'useScenarios', 'categoryId']
  const input = Object.fromEntries(inputFields.map((key) => [key, formData.value[key]]))

  formLoading.value = true
  try {
    let savedId: EntityId | undefined
    if (formType.value === 'create') {
      const created = await IotProductApi.createIotProduct(input)
      savedId = created.id
      message.success(t('common.createSuccess'))
    } else {
      await IotProductApi.updateIotProduct(input)
      savedId = editingId.value
      message.success(t('common.updateSuccess'))
    }
    editingId.value = savedId
    formType.value = 'update'
    formData.value.id = savedId
    formLoading.value = false
    await rememberDraft()
    emit('success', savedId)
  } finally {
    formLoading.value = false
  }
}
</script>
<style scoped>
.generated-form__header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }
.generated-form__actions { display: flex; gap: 8px; margin-left: auto; }
.workspace-form__overview { display: flex; align-items: flex-start; gap: 12px; }
.workspace-form__image { flex: 0 0 112px; }
.workspace-form__summary { flex: 1; min-width: 0; }
.workspace-form__summary :deep(.el-form-item) { margin: 0; }
.workspace-form__summary :deep(.el-form-item__error) { position: static; }
.workspace-form__summary :deep(.el-select) { width: 100%; }
.workspace-form__summary :deep(.workspace-form__label--required)::before { margin-right: 4px; color: var(--el-color-danger); content: '*'; }
@media (max-width: 640px) { .workspace-form__overview { flex-wrap: wrap; } .workspace-form__summary { flex-basis: 100%; } }
</style>
