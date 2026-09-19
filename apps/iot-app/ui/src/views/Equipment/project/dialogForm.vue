<template>
  <Dialog v-model="dialogVisible" :title="dialogTitle">
    <el-form ref="formRef" v-loading="formLoading" :model="formData" :rules="formRules" label-position="top">
      <el-form-item label="项目名称" prop="name">
        <el-input v-model.trim="formData.name" placeholder="请输入项目名称" />
      </el-form-item>
      <el-form-item label="项目状态" prop="status">
        <el-select v-model="formData.status" placeholder="请选择项目状态">
          <el-option label="启用" :value="0" />
          <el-option label="停用" :value="1" />
        </el-select>
      </el-form-item>
      <el-form-item label="项目描述" prop="description">
        <el-input v-model="formData.description" type="textarea" placeholder="请输入项目描述" />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button :disabled="formLoading" type="primary" @click="submitForm">确 定</el-button>
      <el-button @click="dialogVisible = false">取 消</el-button>
    </template>
  </Dialog>
</template>

<script lang="ts" setup>
import * as projectApi from '@/api/equipment/project'

const message = useMessage()

const dialogVisible = ref(false)
const dialogTitle = ref('')
const formLoading = ref(false)
const formType = ref('')
const formRef = ref()

const formData: any = ref({
  id: undefined,
  name: '',
  status: 0,
  description: ''
})

const formRules = reactive({
  name: [{ required: true, message: '项目名称不能为空', trigger: 'blur' }],
  status: [{ required: true, message: '项目状态不能为空', trigger: 'change' }]
})

const open = async (type: string, row?: any) => {
  dialogVisible.value = true
  dialogTitle.value = type
  formType.value = type
  resetForm()
  if (row?.id) {
    formLoading.value = true
    try {
      formData.value = await projectApi.getProject(row.id)
    } finally {
      formLoading.value = false
    }
  }
}

const resetForm = () => {
  formData.value = {
    id: undefined,
    name: '',
    status: 0,
    description: ''
  }
  formRef.value?.resetFields()
}

defineExpose({ open })

const emit = defineEmits(['success'])
const submitForm = async () => {
  if (!formRef.value) return
  const valid = await formRef.value.validate()
  if (!valid) return
  formLoading.value = true
  try {
    if (formType.value === '新增') {
      await projectApi.createProject(formData.value)
      message.success('创建成功')
    } else {
      await projectApi.updateProject(formData.value)
      message.success('修改成功')
    }
    dialogVisible.value = false
    emit('success')
  } finally {
    formLoading.value = false
  }
}
</script>
