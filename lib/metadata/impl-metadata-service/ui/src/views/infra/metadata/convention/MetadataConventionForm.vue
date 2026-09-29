<template>
  <Dialog v-model="dialogVisible" :title="dialogTitle" width="860px">
    <el-form
      ref="formRef"
      v-loading="formLoading"
      :model="formData"
      :rules="formRules"
      label-width="110px"
    >
      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item label="文件名称" prop="name">
            <el-input v-model="formData.name" placeholder="如：设备服务" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="文件编码" prop="fileCode">
            <el-input v-model="formData.fileCode" placeholder="例如 deviceService" />
          </el-form-item>
        </el-col>
      </el-row>

      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item label="类名" prop="className">
            <el-input v-model="formData.className" placeholder="例如 DeviceService" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="类型" prop="kind">
            <el-select v-model="formData.kind" class="w-full">
              <el-option label="Service" value="SERVICE" />
              <el-option label="定时任务" value="SCHEDULED_JOB" />
            </el-select>
          </el-form-item>
        </el-col>
      </el-row>

      <el-form-item label="说明" prop="description">
        <el-input v-model="formData.description" placeholder="可选，该文件用途说明" />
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
import { ConventionFileApi, type ConventionFileCommand } from '../../../../api/studioMetadata'

defineOptions({ name: 'InfraMetadataConventionForm' })

const props = defineProps<{ featureId?: number }>()
const emit = defineEmits(['success'])
const message = useMessage()

const formRef = ref()
const dialogVisible = ref(false)
const dialogTitle = ref('')
const formType = ref<'create' | 'update'>('create')
const formLoading = ref(false)
const submitLoading = ref(false)

const createForm = (): ConventionFileCommand => ({
  featureId: props.featureId ?? 0,
  fileCode: '',
  name: '',
  className: '',
  kind: 'SERVICE',
  status: 1
})

const formData = reactive<ConventionFileCommand>(createForm())

const formRules = computed(() => ({
  name: [{ required: true, message: '请输入文件名称', trigger: 'blur' }],
  fileCode: [{ required: true, message: '请输入文件编码', trigger: 'blur' }],
  className: [{ required: true, message: '请输入类名', trigger: 'blur' }],
  kind: [{ required: true, message: '请选择类型', trigger: 'change' }]
}))

const openForm = async (type: 'create' | 'update', id?: number) => {
  formType.value = type
  dialogTitle.value = type === 'create' ? '新增约定文件' : '编辑约定文件'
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
    const detail = await ConventionFileApi.detail(id)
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
    const saved =
      formType.value === 'create'
        ? await ConventionFileApi.add(formData)
        : await ConventionFileApi.update(formData)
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
