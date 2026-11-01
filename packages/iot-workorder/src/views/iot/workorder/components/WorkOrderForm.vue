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
          <el-form-item label="工单标题" prop="title">
            <el-input v-model="formData.title" placeholder="请输入工单标题" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="工单分类" prop="orderCategory">
            <el-input v-model="formData.orderCategory" placeholder="请输入工单分类" />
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
          <el-form-item label="设备位置" prop="deviceLocation">
            <el-input v-model="formData.deviceLocation" placeholder="请输入设备位置" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="处理人" prop="handlerName">
            <el-input v-model="formData.handlerName" placeholder="请输入处理人" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="计划时间" prop="planTime">
            <el-date-picker
              v-model="formData.planTime"
              class="!w-100%"
              type="datetime"
              value-format="YYYY-MM-DD HH:mm:ss"
              placeholder="请选择计划时间"
            />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="截止时间" prop="deadlineTime">
            <el-date-picker
              v-model="formData.deadlineTime"
              class="!w-100%"
              type="datetime"
              value-format="YYYY-MM-DD HH:mm:ss"
              placeholder="请选择截止时间"
            />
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
        <template v-if="type === WorkOrderTypeEnum.PATROL">
          <el-col :span="12">
            <el-form-item label="点位编号" prop="patrolPointNo">
              <el-input v-model="formData.patrolPointNo" placeholder="请输入巡检点位编号" />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item label="点位名称" prop="patrolPointName">
              <el-input v-model="formData.patrolPointName" placeholder="请输入巡检点位名称" />
            </el-form-item>
          </el-col>
        </template>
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
          <el-form-item label="工单描述" prop="description">
            <el-input v-model="formData.description" :rows="4" type="textarea" placeholder="请输入工单描述" />
          </el-form-item>
        </el-col>
        <el-col :span="24">
          <el-form-item label="上报附件" prop="sourceFileIds">
            <WorkOrderFileUpload
              v-model="formData.sourceFileIds"
              v-model:files="sourceFiles"
              directory="iot-work-order/source"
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
import WorkOrderFileUpload from './WorkOrderFileUpload.vue'
import {
  WorkOrderApi,
  WorkOrderTypeEnum,
  type WorkOrderCreateReqVO,
  type WorkOrderFileVO,
  getTypeLabel
} from '@iot-workorder/api/iot/workorder'

defineOptions({ name: 'WorkOrderForm' })

const props = defineProps({
  type: {
    type: Number,
    required: true
  }
})

const emit = defineEmits(['success'])
const message = useMessage()

const dialogVisible = ref(false)
const dialogTitle = ref('')
const formLoading = ref(false)
const formRef = ref()
const sourceFiles = ref<WorkOrderFileVO[]>([])

const formData = ref<WorkOrderCreateReqVO>({
  type: props.type,
  title: '',
  status: undefined,
  projectId: undefined,
  projectName: '',
  deviceId: undefined,
  deviceName: '',
  deviceLocation: '',
  orderCategory: '',
  description: '',
  sourceFileIds: [],
  planTime: '',
  deadlineTime: '',
  reporterName: '',
  reporterMobile: '',
  handlerName: '',
  handlerMobile: '',
  patrolPointNo: '',
  patrolPointName: '',
  longitude: undefined,
  latitude: undefined,
  locationName: ''
})

const formRules = reactive({
  title: [{ required: true, message: '工单标题不能为空', trigger: 'blur' }],
  patrolPointNo: [{ required: props.type === WorkOrderTypeEnum.PATROL, message: '点位编号不能为空', trigger: 'blur' }]
})

const open = () => {
  dialogVisible.value = true
  dialogTitle.value = `新增${getTypeLabel(props.type)}`
  resetForm()
}

const submitForm = async () => {
  const valid = await formRef.value?.validate()
  if (!valid) return
  formLoading.value = true
  try {
    await WorkOrderApi.createWorkOrder(formData.value)
    message.success('创建成功')
    dialogVisible.value = false
    emit('success')
  } finally {
    formLoading.value = false
  }
}

const resetForm = () => {
  formData.value = {
    type: props.type,
    title: '',
    status: undefined,
    projectId: undefined,
    projectName: '',
    deviceId: undefined,
    deviceName: '',
    deviceLocation: '',
    orderCategory: '',
    description: '',
    sourceFileIds: [],
    planTime: '',
    deadlineTime: '',
    reporterName: '',
    reporterMobile: '',
    handlerName: '',
    handlerMobile: '',
    patrolPointNo: '',
    patrolPointName: '',
    longitude: undefined,
    latitude: undefined,
    locationName: ''
  }
  sourceFiles.value = []
  formRef.value?.resetFields()
}

defineExpose({ open })
</script>
