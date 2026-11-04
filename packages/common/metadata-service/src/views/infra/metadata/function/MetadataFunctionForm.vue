<template>
  <Dialog v-model="dialogVisible" :title="dialogTitle" width="900px">
    <el-form
      ref="formRef"
      v-loading="formLoading"
      :model="formData"
      :rules="formRules"
      label-width="110px"
    >
      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item label="函数名称" prop="name">
            <el-input v-model="formData.name" placeholder="如：计算功率" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="函数编码" prop="functionCode">
            <el-input v-model="formData.functionCode" placeholder="例如 calculatePower" />
          </el-form-item>
        </el-col>
      </el-row>

      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item label="语言" prop="language">
            <el-select v-model="formData.language" class="w-full">
              <el-option label="JEXL" value="JEXL" />
              <el-option label="Groovy" value="GROOVY" />
            </el-select>
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="参数名" prop="parameterNames">
            <el-select
              v-model="formData.parameterNames"
              allow-create
              class="w-full"
              filterable
              multiple
              placeholder="输入参数名后回车"
            />
          </el-form-item>
        </el-col>
      </el-row>

      <el-form-item label="依赖" prop="dependencies">
        <el-select
          v-model="formData.dependencies"
          allow-create
          class="w-full"
          filterable
          multiple
          placeholder="输入依赖函数编码后回车"
        />
      </el-form-item>

      <el-form-item label="函数体" prop="body">
        <el-input
          v-model="formData.body"
          :autosize="{ minRows: 8, maxRows: 18 }"
          placeholder="例如：voltage * current"
          type="textarea"
        />
      </el-form-item>
    </el-form>

    <template #footer>
      <el-button @click="dialogVisible = false">取消</el-button>
      <el-button :loading="submitLoading" type="primary" @click="submitForm">确定</el-button>
    </template>
  </Dialog>
</template>
<script lang="ts" setup>
import { computed, reactive, ref } from 'vue'
import { FunctionApi, type FunctionDefinitionCommand } from '../../../../api/studioMetadata'

defineOptions({ name: 'InfraMetadataFunctionForm' })

const props = defineProps<{ featureId?: number }>()
const emit = defineEmits(['success'])
const message = useMessage()

const formRef = ref()
const dialogVisible = ref(false)
const dialogTitle = ref('')
const formType = ref<'create' | 'update'>('create')
const formLoading = ref(false)
const submitLoading = ref(false)

const createForm = (): FunctionDefinitionCommand => ({
  featureId: props.featureId ?? 0,
  functionCode: '',
  name: '',
  parameterNames: [],
  dependencies: [],
  body: '',
  language: 'JEXL',
  status: 1
})

const formData = reactive<FunctionDefinitionCommand>(createForm())

const formRules = computed(() => ({
  name: [{ required: true, message: '请输入函数名称', trigger: 'blur' }],
  functionCode: [{ required: true, message: '请输入函数编码', trigger: 'blur' }],
  body: [{ required: true, message: '请输入函数体', trigger: 'blur' }]
}))

const openForm = async (type: 'create' | 'update', id?: number) => {
  formType.value = type
  dialogTitle.value = type === 'create' ? '新增函数' : '编辑函数'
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
    const detail = await FunctionApi.detail(id)
    Object.assign(formData, detail)
  } catch (error) {
    message.error((error as Error).message)
  } finally {
    formLoading.value = false
  }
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
    const saved = await FunctionApi.save(formData)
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
