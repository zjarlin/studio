<template>
  <Dialog :title="dialogTitle" v-model="dialogVisible">
    <el-form
      ref="formRef"
      :model="formData"
      :rules="formRules"
      label-width="110px"
      v-loading="formLoading"
    >
      <el-form-item label="结构化输入">
        <StructuredFillInput
          form-key="IOT_PRODUCT_FORM"
          form-name="IoT 产品表单"
          :current-values="formData"
          :fields="structuredFields"
          :disabled="formLoading"
          @apply="handleStructuredApply"
        />
      </el-form-item>
      <el-form-item label="ProductKey" prop="productKey">
        <el-input
          v-model="formData.productKey"
          placeholder="请输入 ProductKey"
          :readonly="formType === 'update'"
        >
          <template #append>
            <el-button @click="generateProductKey" :disabled="formType === 'update'">
              重新生成
            </el-button>
          </template>
        </el-input>
      </el-form-item>
      <el-form-item label="产品名称" prop="name">
        <el-input v-model="formData.name" placeholder="请输入产品名称" />
      </el-form-item>
      <el-form-item label="产品类型" prop="categoryId">
        <el-select v-model="formData.categoryId" placeholder="请选择产品类型" clearable>
          <el-option
            v-for="category in categoryList"
            :key="category.id"
            :label="category.name"
            :value="category.id"
          />
        </el-select>
      </el-form-item>
      <el-form-item label="产品类型" prop="deviceType">
        <el-radio-group v-model="formData.deviceType" :disabled="formType === 'update'">
          <el-radio
            v-for="dict in getIntDictOptions(DICT_TYPE.IOT_PRODUCT_DEVICE_TYPE)"
            :key="dict.value"
            :label="dict.value"
          >
            {{ dict.label }}
          </el-radio>
        </el-radio-group>
      </el-form-item>
      <el-form-item
        v-if="showNetType"
        label="联网方式"
        prop="netType"
      >
        <el-select
          v-model="formData.netType"
          placeholder="请选择联网方式"
          :disabled="formType === 'update'"
        >
          <el-option
            v-for="dict in getIntDictOptions(DICT_TYPE.IOT_NET_TYPE)"
            :key="dict.value"
            :label="dict.label"
            :value="dict.value"
          />
        </el-select>
      </el-form-item>
      <el-form-item label="驱动能力" prop="protocolKey">
        <IotDriverCapabilitySelect
          v-model="formData.protocolKey"
          placeholder="请选择驱动能力"
          :disabled="formType === 'update'"
        />
      </el-form-item>
      <el-form-item label="数据格式" prop="dataFormat">
        <el-radio-group v-model="formData.dataFormat" :disabled="formType === 'update'">
          <el-radio
            v-for="dict in getIntDictOptions(DICT_TYPE.IOT_DATA_FORMAT)"
            :key="dict.value"
            :label="dict.value"
          >
            {{ dict.label }}
          </el-radio>
        </el-radio-group>
      </el-form-item>
      <el-form-item label="数据校验级别" prop="validateType">
        <el-radio-group v-model="formData.validateType" :disabled="formType === 'update'">
          <el-radio
            v-for="dict in getIntDictOptions(DICT_TYPE.IOT_VALIDATE_TYPE)"
            :key="dict.value"
            :label="dict.value"
          >
            {{ dict.label }}
          </el-radio>
        </el-radio-group>
      </el-form-item>
      <el-collapse>
        <el-collapse-item title="更多配置">
          <el-form-item label="产品图标" prop="icon">
            <UploadImg v-model="formData.icon" :height="'80px'" :width="'80px'" />
          </el-form-item>
          <el-form-item label="产品图片" prop="picUrl">
            <UploadImg v-model="formData.picUrl" :height="'120px'" :width="'120px'" />
          </el-form-item>
          <el-form-item label="产品描述" prop="description">
            <el-input type="textarea" v-model="formData.description" placeholder="请输入产品描述" />
          </el-form-item>
        </el-collapse-item>
      </el-collapse>
    </el-form>
    <template #footer>
      <el-button @click="submitForm" type="primary" :disabled="formLoading">确 定</el-button>
      <el-button @click="dialogVisible = false">取 消</el-button>
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import {
  ValidateTypeEnum,
  ProductApi,
  ProductVO,
  DataFormatEnum,
  DeviceTypeEnum
} from '@/api/iot/product/product'
import { DICT_TYPE, getIntDictOptions } from '@/utils/dict'
import { ProductCategoryApi, ProductCategoryVO } from '@/api/iot/product/category'
import { UploadImg } from '@/components/UploadFile'
import { generateRandomStr } from '@/utils'
import StructuredFillInput from '@/components/StructuredFillInput/index.vue'
import IotDriverCapabilitySelect from '@/components/IotDriverCapabilitySelect/index.vue'
import { IotDriverApi, type IotDriverCapabilityVO } from '@/api/iot/driver'
import type { FormField, FormFieldOption } from '@/api/system/llm'

defineOptions({ name: 'IoTProductForm' })

const { t } = useI18n()
const message = useMessage()

const dialogVisible = ref(false)
const dialogTitle = ref('')
const formLoading = ref(false)
const formType = ref('')
const formData = ref({
  id: undefined,
  name: undefined,
  productKey: '',
  categoryId: undefined,
  icon: undefined,
  picUrl: undefined,
  description: undefined,
  deviceType: undefined,
  netType: undefined,
  protocolKey: '',
  dataFormat: DataFormatEnum.JSON,
  validateType: ValidateTypeEnum.WEAK
})
const formRules = reactive({
  productKey: [{ required: true, message: 'ProductKey 不能为空', trigger: 'blur' }],
  name: [{ required: true, message: '产品名称不能为空', trigger: 'blur' }],
  categoryId: [{ required: true, message: '产品类型不能为空', trigger: 'change' }],
  deviceType: [{ required: true, message: '产品类型不能为空', trigger: 'change' }],
  netType: [
    {
      required: true,
      message: '联网方式不能为空',
      trigger: 'change'
    }
  ],
  dataFormat: [{ required: true, message: '数据格式不能为空', trigger: 'change' }],
  validateType: [{ required: true, message: '数据校验级别不能为空', trigger: 'change' }]
})
const formRef = ref()
const categoryList = ref<ProductCategoryVO[]>([]) // 产品类型列表
const driverCapabilities = ref<IotDriverCapabilityVO[]>([])
const showNetType = computed(() => {
  return formData.value.deviceType === DeviceTypeEnum.DEVICE || formData.value.deviceType === DeviceTypeEnum.GATEWAY
})

const toDictOptions = (type: string): FormFieldOption[] =>
  getIntDictOptions(type).map((dict) => ({
    label: dict.label,
    value: dict.value,
    aliases: [dict.label]
  }))

const toDriverCapabilityOptions = (): FormFieldOption[] =>
  driverCapabilities.value.map((capability) => ({
    label: `${capability.name} / ${capability.driverName} / ${capability.protocolKey}`,
    value: capability.protocolKey,
    aliases: [
      capability.name,
      capability.driverName,
      capability.vendor,
      capability.transportType,
      capability.protocolKey
    ].filter(Boolean) as string[]
  }))

const structuredFields = computed<FormField[]>(() => [
  {
    field: 'productKey',
    label: 'ProductKey',
    type: 'string',
    required: true,
    readonly: formType.value === 'update'
  },
  { field: 'name', label: '产品名称', type: 'string', required: true },
  {
    field: 'categoryId',
    label: '产品类型',
    type: 'select',
    required: true,
    options: categoryList.value.map((category) => ({
      label: category.name,
      value: category.id,
      aliases: [category.name]
    }))
  },
  {
    field: 'deviceType',
    label: '产品类型',
    type: 'select',
    required: true,
    disabled: formType.value === 'update',
    options: toDictOptions(DICT_TYPE.IOT_PRODUCT_DEVICE_TYPE)
  },
  {
    field: 'netType',
    label: '联网方式',
    type: 'select',
    disabled: formType.value === 'update',
    options: toDictOptions(DICT_TYPE.IOT_NET_TYPE)
  },
  {
    field: 'protocolKey',
    label: '驱动能力',
    type: 'select',
    disabled: formType.value === 'update',
    options: toDriverCapabilityOptions()
  },
  {
    field: 'dataFormat',
    label: '数据格式',
    type: 'select',
    required: true,
    disabled: formType.value === 'update',
    options: toDictOptions(DICT_TYPE.IOT_DATA_FORMAT)
  },
  {
    field: 'validateType',
    label: '数据校验级别',
    type: 'select',
    required: true,
    disabled: formType.value === 'update',
    options: toDictOptions(DICT_TYPE.IOT_VALIDATE_TYPE)
  },
  { field: 'description', label: '产品描述', type: 'textarea' }
])

/** 打开弹窗 */
const open = async (type: string, id?: number) => {
  dialogVisible.value = true
  dialogTitle.value = t('action.' + type)
  formType.value = type
  resetForm()
  if (id) {
    formLoading.value = true
    try {
      formData.value = await ProductApi.getProduct(id)
    } finally {
      formLoading.value = false
    }
  } else {
    // 新增时，生成随机 productKey
    generateProductKey()
  }
  // 加载分类列表
  const [categories, capabilities] = await Promise.all([
    ProductCategoryApi.getSimpleProductCategoryList(),
    IotDriverApi.getCapabilityList()
  ])
  categoryList.value = categories
  driverCapabilities.value = capabilities
}
defineExpose({ open, close: () => (dialogVisible.value = false) })

/** 提交表单 */
const emit = defineEmits(['success'])
const submitForm = async () => {
  await formRef.value.validate()
  formLoading.value = true
  try {
    const data = formData.value as unknown as ProductVO
    if (formType.value === 'create') {
      await ProductApi.createProduct(data)
      message.success(t('common.createSuccess'))
    } else {
      await ProductApi.updateProduct(data)
      message.success(t('common.updateSuccess'))
    }
    dialogVisible.value = false // 确保关闭弹框
    emit('success')
  } finally {
    formLoading.value = false
  }
}

const handleStructuredApply = (values: Record<string, any>) => {
  const nextValues = { ...values }
  const nextDeviceType = nextValues.deviceType ?? formData.value.deviceType
  if (nextDeviceType === DeviceTypeEnum.GATEWAY_SUB) {
    nextValues.netType = undefined
  }
  formData.value = {
    ...formData.value,
    ...nextValues
  }
}

/** 重置表单 */
const resetForm = () => {
  formData.value = {
    id: undefined,
    name: undefined,
    productKey: '',
    categoryId: undefined,
    icon: undefined,
    picUrl: undefined,
    description: undefined,
    deviceType: undefined,
    netType: undefined,
    protocolKey: '',
    dataFormat: DataFormatEnum.JSON,
    validateType: ValidateTypeEnum.WEAK
  }
  formRef.value?.resetFields()
}

/** 生成 ProductKey */
const generateProductKey = () => {
  formData.value.productKey = generateRandomStr(16)
}
</script>
