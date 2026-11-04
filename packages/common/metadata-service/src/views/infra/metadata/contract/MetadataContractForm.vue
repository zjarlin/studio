<template>
  <Dialog v-model="dialogVisible" :title="dialogTitle" width="880px">
    <el-form
      ref="formRef"
      v-loading="formLoading"
      :model="formData"
      :rules="formRules"
      label-width="110px"
    >
      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item label="契约名称" prop="name">
            <el-input v-model="formData.name" placeholder="如：设备服务契约" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="契约编码" prop="contractCode">
            <el-input v-model="formData.contractCode" placeholder="例如 deviceContract" />
          </el-form-item>
        </el-col>
      </el-row>

      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item label="类名" prop="className">
            <el-input v-model="formData.className" placeholder="例如 DeviceContract" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="路径" prop="path">
            <el-input v-model="formData.path" placeholder="例如 /device" />
          </el-form-item>
        </el-col>
      </el-row>

      <el-form-item label="说明" prop="description">
        <el-input v-model="formData.description" placeholder="可选，契约用途说明" />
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
import { ContractApi, type ContractCommand } from '../../../../api/studioMetadata'

defineOptions({ name: 'InfraMetadataContractForm' })

const props = defineProps<{ featureId?: number }>()
const emit = defineEmits(['success'])
const message = useMessage()

const formRef = ref()
const dialogVisible = ref(false)
const dialogTitle = ref('')
const formType = ref<'create' | 'update'>('create')
const formLoading = ref(false)
const submitLoading = ref(false)

const createForm = (): ContractCommand => ({
  featureId: props.featureId ?? 0,
  contractCode: '',
  name: '',
  className: '',
  path: '',
  status: 1,
  version: 1,
  operations: [],
  agentExposure: {}
})

const formData = reactive<ContractCommand>(createForm())

const formRules = computed(() => ({
  name: [{ required: true, message: '请输入契约名称', trigger: 'blur' }],
  contractCode: [{ required: true, message: '请输入契约编码', trigger: 'blur' }],
  className: [{ required: true, message: '请输入类名', trigger: 'blur' }],
  path: [{ required: true, message: '请输入路径', trigger: 'blur' }]
}))

const openForm = async (type: 'create' | 'update', id?: number) => {
  formType.value = type
  dialogTitle.value = type === 'create' ? '新增契约' : '编辑契约'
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
    const detail = await ContractApi.detail(id)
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
        ? await ContractApi.add(formData)
        : await ContractApi.update(formData)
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
