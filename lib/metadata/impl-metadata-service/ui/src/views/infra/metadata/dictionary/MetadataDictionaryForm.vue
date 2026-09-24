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
          <el-form-item label="字典名称" prop="name">
            <el-input v-model="formData.name" placeholder="如：设备状态" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="字典编码" prop="dictionaryCode">
            <el-input v-model="formData.dictionaryCode" placeholder="例如 device_status" />
          </el-form-item>
        </el-col>
      </el-row>

      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item label="所属模型" prop="ownerModelId">
            <el-select
              v-model="formData.ownerModelId"
              class="w-full"
              placeholder="选择所属模型"
              filterable
            >
              <el-option
                v-for="model in modelOptions"
                :key="model.id"
                :label="`${model.name}（${model.modelCode}）`"
                :value="model.id"
              />
            </el-select>
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="生成枚举" prop="generateEnum">
            <el-switch v-model="formData.generateEnum" />
          </el-form-item>
        </el-col>
      </el-row>

      <el-row v-if="formData.generateEnum" :gutter="16">
        <el-col :span="12">
          <el-form-item label="枚举类名" prop="enumClassName">
            <el-input v-model="formData.enumClassName" placeholder="例如 DeviceStatus" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="枚举存储" prop="enumStorage">
            <el-select v-model="formData.enumStorage" class="w-full">
              <el-option label="按名称" value="NAME" />
              <el-option label="按序号" value="ORDINAL" />
            </el-select>
          </el-form-item>
        </el-col>
      </el-row>

      <el-divider content-position="left">字典项</el-divider>
      <el-table :data="formData.items" border size="small">
        <el-table-column label="值" width="150">
          <template #default="{ row }">
            <el-input v-model="row.value" placeholder="value" />
          </template>
        </el-table-column>
        <el-table-column label="标签" width="160">
          <template #default="{ row }">
            <el-input v-model="row.label" placeholder="label" />
          </template>
        </el-table-column>
        <el-table-column label="枚举名" width="160">
          <template #default="{ row }">
            <el-input v-model="row.enumName" placeholder="可选" />
          </template>
        </el-table-column>
        <el-table-column label="状态" width="110">
          <template #default="{ row }">
            <el-select v-model="row.status">
              <el-option label="启用" :value="1" />
              <el-option label="停用" :value="0" />
            </el-select>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="80">
          <template #default="{ $index }">
            <el-button link type="danger" @click="formData.items.splice($index, 1)">删除</el-button>
          </template>
        </el-table-column>
      </el-table>
      <el-button class="mt-10px" text type="primary" @click="addItem">新增字典项</el-button>
    </el-form>

    <template #footer>
      <el-button @click="dialogVisible = false">取消</el-button>
      <el-button :loading="submitLoading" type="primary" @click="submitForm">确定</el-button>
    </template>
  </Dialog>
</template>
<script lang="ts" setup>
import { computed, reactive, ref } from 'vue'
import {
  DictionaryApi,
  type DictionaryCommand,
  type ModelView
} from '../../../../api/studioMetadata'

defineOptions({ name: 'InfraMetadataDictionaryForm' })

defineProps<{ modelOptions: ModelView[] }>()

const emit = defineEmits(['success'])
const message = useMessage()

const formRef = ref()
const dialogVisible = ref(false)
const dialogTitle = ref('')
const formType = ref<'create' | 'update'>('create')
const formLoading = ref(false)
const submitLoading = ref(false)

const createForm = (): DictionaryCommand => ({
  ownerModelId: 0,
  dictionaryCode: '',
  name: '',
  generateEnum: false,
  enumStorage: 'NAME',
  status: 1,
  items: []
})

const formData = reactive<DictionaryCommand>(createForm())

const formRules = computed(() => ({
  name: [{ required: true, message: '请输入字典名称', trigger: 'blur' }],
  dictionaryCode: [{ required: true, message: '请输入字典编码', trigger: 'blur' }],
  ownerModelId: [{ required: true, message: '请选择所属模型', trigger: 'change' }]
}))

const openForm = async (type: 'create' | 'update', id?: number) => {
  formType.value = type
  dialogTitle.value = type === 'create' ? '新增字典' : '编辑字典'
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
    const detail = await DictionaryApi.detail(id)
    Object.assign(formData, detail)
  } catch (error) {
    message.error((error as Error).message)
  } finally {
    formLoading.value = false
  }
}

const addItem = () => {
  formData.items.push({
    orderNo: (formData.items.length + 1) * 10,
    value: '',
    label: '',
    status: 1
  })
}

const submitForm = async () => {
  await formRef.value.validate()
  submitLoading.value = true
  try {
    const saved = await DictionaryApi.save(formData)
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
