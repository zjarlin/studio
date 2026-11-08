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
          <el-form-item label="项目名称" prop="name">
            <el-input v-model="formData.name" placeholder="请输入项目名称" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="项目状态" prop="status">
            <el-select v-model="formData.status" clearable placeholder="请选择项目状态">
              <el-option v-for="item in getIntDictOptions('common_status')" :key="item.value" :label="item.label" :value="item.value" />
            </el-select>
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="描述" prop="description">
            <el-input v-model="formData.description" :rows="4" placeholder="请输入描述" type="textarea" />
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
import { getIntDictOptions } from '@ui-kit/host'
import * as IotProjectApi from './IotProjectApi'

type IotProjectFormData = Parameters<typeof IotProjectApi.createIotProject>[0]
type EntityId = string | number


defineOptions({ name: 'IotProjectForm' })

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
  name: '',
  status: 1,
  description: ''
}) as IotProjectFormData
const formData = ref(initialFormData())
const formRules = reactive({
  status: [{ required: true, message: '项目状态不能为空', trigger: 'change' }]
})







const open = async (type: 'create' | 'update', id?: EntityId, defaults?: Partial<IotProjectFormData>) => {

  formLoading.value = true

  formType.value = type
  editingId.value = id

  dialogTitle.value = type === 'create' ? '新增项目' : '修改项目'
  formData.value = { ...initialFormData(), ...defaults }
  dialogVisible.value = true
  try {


    if (id !== undefined) {
      formData.value = { ...initialFormData(), ...await IotProjectApi.getIotProject(id) }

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
  const inputFields = formType.value === 'create' ? ['name', 'status', 'description'] : ['id', 'name', 'status', 'description']
  const input = Object.fromEntries(inputFields.map((key) => [key, formData.value[key]]))

  formLoading.value = true
  try {
    if (formType.value === 'create') {
      await IotProjectApi.createIotProject(input)
      message.success(t('common.createSuccess'))
    } else {
      await IotProjectApi.updateIotProject(input)
      message.success(t('common.updateSuccess'))
    }
    dialogVisible.value = false
    emit('success')
  } finally {
    formLoading.value = false
  }
}
</script>
