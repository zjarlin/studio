<template>
  <Dialog v-model="dialogVisible" :title="dialogTitle" width="760px">
    <el-form ref="formRef" v-loading="formLoading" :model="formData" :rules="formRules" label-width="110px">
      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item label="处理人" prop="handlerName">
            <el-input v-model="formData.handlerName" placeholder="请输入处理人" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="联系方式" prop="handlerMobile">
            <el-input v-model="formData.handlerMobile" placeholder="请输入联系方式" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="经度" prop="longitude">
            <el-input-number v-model="formData.longitude" class="!w-100%" controls-position="right" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="纬度" prop="latitude">
            <el-input-number v-model="formData.latitude" class="!w-100%" controls-position="right" />
          </el-form-item>
        </el-col>
        <el-col :span="24">
          <el-form-item label="位置名称" prop="locationName">
            <el-input v-model="formData.locationName" placeholder="请输入位置名称" />
          </el-form-item>
        </el-col>
        <el-col :span="24">
          <el-form-item label="处理内容" prop="handleContent">
            <el-input v-model="formData.handleContent" :rows="5" type="textarea" placeholder="请输入处理内容" />
          </el-form-item>
        </el-col>
        <el-col :span="24">
          <el-form-item label="处理附件" prop="handleFileIds">
            <WorkOrderFileUpload
              v-model="formData.handleFileIds"
              v-model:files="handleFiles"
              directory="iot-work-order/handle"
            />
          </el-form-item>
        </el-col>
      </el-row>
    </el-form>
    <template #footer>
      <el-button :disabled="formLoading" type="primary" @click="submitForm">完成处理</el-button>
      <el-button @click="dialogVisible = false">取 消</el-button>
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import WorkOrderFileUpload from './WorkOrderFileUpload.vue'
import { WorkOrderApi, type WorkOrderFileVO, type WorkOrderHandleReqVO, type WorkOrderVO } from '@iot-workorder/api/iot/workorder'
import { FaultReportApi } from '@iot-workorder/api/iot/faultReport'

defineOptions({ name: 'WorkOrderHandleForm' })

const props = defineProps({
  fault: {
    type: Boolean,
    default: false
  }
})

const emit = defineEmits(['success'])
const message = useMessage()

const dialogVisible = ref(false)
const dialogTitle = ref('')
const formLoading = ref(false)
const formRef = ref()
const handleFiles = ref<WorkOrderFileVO[]>([])
const currentOrder = ref<WorkOrderVO>()

const formData = ref<WorkOrderHandleReqVO>({
  id: 0,
  handleContent: '',
  handleFileIds: [],
  handlerName: '',
  handlerMobile: '',
  longitude: undefined,
  latitude: undefined,
  locationName: ''
})

const formRules = reactive({
  handleContent: [{ required: true, message: '处理内容不能为空', trigger: 'blur' }]
})

const open = (order: WorkOrderVO) => {
  currentOrder.value = order
  dialogVisible.value = true
  dialogTitle.value = props.fault ? '处理故障上报' : '处理工单'
  formData.value = {
    id: order.id,
    handleContent: order.handleContent || '',
    handleFileIds: order.handleFileIds || [],
    handlerName: order.handlerName || '',
    handlerMobile: order.handlerMobile || '',
    longitude: order.longitude,
    latitude: order.latitude,
    locationName: order.locationName || ''
  }
  handleFiles.value = order.handleFiles || []
}

const submitForm = async () => {
  const valid = await formRef.value?.validate()
  if (!valid) return
  formLoading.value = true
  try {
    if (props.fault) {
      await FaultReportApi.handleFaultReport(formData.value)
    } else {
      await WorkOrderApi.completeWorkOrder(formData.value)
    }
    message.success('处理成功')
    dialogVisible.value = false
    emit('success')
  } finally {
    formLoading.value = false
  }
}

defineExpose({ open })
</script>
