<template>
  <Dialog v-model="dialogVisible" title="故障上报" width="860px">
    <el-form ref="formRef" v-loading="formLoading" :model="formData" :rules="formRules" label-width="110px">
      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item label="设备 ID" prop="deviceId">
            <el-input-number v-model="formData.deviceId" :min="1" class="!w-100%" controls-position="right" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="设备名称" prop="deviceName">
            <el-input v-model="formData.deviceName" placeholder="可由后端按设备 ID 回填" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="设备类型" prop="deviceType">
            <el-input v-model="formData.deviceType" placeholder="请输入设备类型" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="设备位置" prop="deviceLocation">
            <el-input v-model="formData.deviceLocation" placeholder="请输入设备位置" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="项目 ID" prop="projectId">
            <el-input-number v-model="formData.projectId" :min="1" class="!w-100%" controls-position="right" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="项目名称" prop="projectName">
            <el-input v-model="formData.projectName" placeholder="可由后端按项目 ID 回填" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="上报人" prop="reporterName">
            <el-input v-model="formData.reporterName" placeholder="默认当前用户" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="联系方式" prop="reporterMobile">
            <el-input v-model="formData.reporterMobile" placeholder="请输入联系方式" />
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
          <el-form-item label="故障描述" prop="description">
            <el-input v-model="formData.description" :rows="5" type="textarea" placeholder="请输入故障描述" />
          </el-form-item>
        </el-col>
        <el-col :span="24">
          <el-form-item label="现场附件" prop="sourceFileIds">
            <WorkOrderFileUpload
              v-model="formData.sourceFileIds"
              v-model:files="sourceFiles"
              directory="iot-work-order/fault"
            />
          </el-form-item>
        </el-col>
      </el-row>
    </el-form>
    <template #footer>
      <el-button :disabled="formLoading" type="primary" @click="submitForm">确 定</el-button>
      <el-button @click="dialogVisible = false">取 消</el-button>
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import { FaultReportApi, type FaultReportCreateReqVO } from '@iot-workorder/api/iot/faultReport'
import type { WorkOrderFileVO } from '@iot-workorder/api/iot/workorder'
import WorkOrderFileUpload from './WorkOrderFileUpload.vue'

defineOptions({ name: 'FaultReportForm' })

const emit = defineEmits(['success'])
const message = useMessage()
const dialogVisible = ref(false)
const formLoading = ref(false)
const formRef = ref()
const sourceFiles = ref<WorkOrderFileVO[]>([])

const formData = ref<FaultReportCreateReqVO>({
  deviceId: undefined,
  deviceName: '',
  deviceType: '',
  deviceLocation: '',
  description: '',
  sourceFileIds: [],
  projectId: undefined,
  projectName: '',
  reporterName: '',
  reporterMobile: '',
  longitude: undefined,
  latitude: undefined,
  locationName: ''
})

const formRules = reactive({
  description: [{ required: true, message: '故障描述不能为空', trigger: 'blur' }]
})

const open = () => {
  dialogVisible.value = true
  resetForm()
}

const submitForm = async () => {
  const valid = await formRef.value?.validate()
  if (!valid) return
  formLoading.value = true
  try {
    await FaultReportApi.createFaultReport(formData.value)
    message.success('上报成功')
    dialogVisible.value = false
    emit('success')
  } finally {
    formLoading.value = false
  }
}

const resetForm = () => {
  formData.value = {
    deviceId: undefined,
    deviceName: '',
    deviceType: '',
    deviceLocation: '',
    description: '',
    sourceFileIds: [],
    projectId: undefined,
    projectName: '',
    reporterName: '',
    reporterMobile: '',
    longitude: undefined,
    latitude: undefined,
    locationName: ''
  }
  sourceFiles.value = []
  formRef.value?.resetFields()
}

defineExpose({ open })
</script>
