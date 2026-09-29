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
          <el-form-item label="分组编码" prop="groupCode">
            <el-input v-model="formData.groupCode" placeholder="例如 device_status" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="对象名" prop="objectName">
            <el-input v-model="formData.objectName" placeholder="例如 DeviceStatus" />
          </el-form-item>
        </el-col>
      </el-row>

      <el-form-item label="说明" prop="description">
        <el-input v-model="formData.description" placeholder="可选，常量组用途说明" />
      </el-form-item>

      <el-divider content-position="left">常量项</el-divider>
      <el-table :data="formData.constants" border size="small">
        <el-table-column label="名称" width="150">
          <template #default="{ row }">
            <el-input v-model="row.name" placeholder="name" />
          </template>
        </el-table-column>
        <el-table-column label="类型" width="130">
          <template #default="{ row }">
            <el-input v-model="row.type" placeholder="String / Int" />
          </template>
        </el-table-column>
        <el-table-column label="值" width="150">
          <template #default="{ row }">
            <el-input v-model="row.value" placeholder="value" />
          </template>
        </el-table-column>
        <el-table-column label="说明">
          <template #default="{ row }">
            <el-input v-model="row.description" placeholder="可选" />
          </template>
        </el-table-column>
        <el-table-column label="操作" width="80">
          <template #default="{ $index }">
            <el-button link type="danger" @click="formData.constants.splice($index, 1)">
              删除
            </el-button>
          </template>
        </el-table-column>
      </el-table>
      <el-button class="mt-10px" text type="primary" @click="addConstant">新增常量项</el-button>
    </el-form>

    <template #footer>
      <el-button @click="dialogVisible = false">取消</el-button>
      <el-button :loading="submitLoading" type="primary" @click="submitForm">确定</el-button>
    </template>
  </Dialog>
</template>
<script lang="ts" setup>
import { computed, reactive, ref } from 'vue'
import { ConstantApi, type ConstantCommand } from '../../../../api/studioMetadata'

defineOptions({ name: 'InfraMetadataConstantForm' })

const props = defineProps<{ featureId?: number }>()
const emit = defineEmits(['success'])
const message = useMessage()

const formRef = ref()
const dialogVisible = ref(false)
const dialogTitle = ref('')
const formType = ref<'create' | 'update'>('create')
const formLoading = ref(false)
const submitLoading = ref(false)

const createForm = (): ConstantCommand => ({
  featureId: props.featureId ?? 0,
  groupCode: '',
  objectName: '',
  description: '',
  status: 1,
  constants: []
})

const formData = reactive<ConstantCommand>(createForm())

const formRules = computed(() => ({
  groupCode: [{ required: true, message: '请输入分组编码', trigger: 'blur' }],
  objectName: [{ required: true, message: '请输入对象名', trigger: 'blur' }]
}))

const openForm = async (type: 'create' | 'update', id?: number) => {
  formType.value = type
  dialogTitle.value = type === 'create' ? '新增常量组' : '编辑常量组'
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
    const detail = await ConstantApi.detail(id)
    Object.assign(formData, detail)
  } catch (error) {
    message.error((error as Error).message)
  } finally {
    formLoading.value = false
  }
}

const addConstant = () => {
  formData.constants.push({ name: '', type: 'String', value: '', description: '' })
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
    const saved = await ConstantApi.save(formData)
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
