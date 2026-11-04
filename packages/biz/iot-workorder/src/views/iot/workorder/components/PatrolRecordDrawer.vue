<template>
  <el-drawer v-model="drawerVisible" title="巡检记录" size="900px">
    <div v-if="workOrder" class="patrol-drawer">
      <div class="summary">
        <div>
          <div class="title">{{ workOrder.title || workOrder.typeName }}</div>
          <div class="sub">
            {{ workOrder.orderNo }} · {{ workOrder.patrolPointNo || '-' }} ·
            {{ workOrder.patrolPointName || '-' }}
          </div>
        </div>
        <el-tag :type="getStatusTagType(workOrder.status)">
          {{ workOrder.statusName || getStatusLabel(workOrder.status) }}
        </el-tag>
      </div>

      <div class="layout">
        <div class="panel">
          <div class="panel-title">新增记录</div>
          <el-form
            ref="formRef"
            v-loading="saving"
            :model="formData"
            :rules="formRules"
            label-width="96px"
          >
            <el-row :gutter="12">
              <el-col :span="12">
                <el-form-item label="点位编号" prop="patrolPointNo">
                  <el-input v-model="formData.patrolPointNo" />
                </el-form-item>
              </el-col>
              <el-col :span="12">
                <el-form-item label="点位名称" prop="patrolPointName">
                  <el-input v-model="formData.patrolPointName" />
                </el-form-item>
              </el-col>
              <el-col :span="12">
                <el-form-item label="点检时间" prop="inspectTime">
                  <el-date-picker
                    v-model="formData.inspectTime"
                    class="!w-100%"
                    type="datetime"
                    value-format="YYYY-MM-DD HH:mm:ss"
                  />
                </el-form-item>
              </el-col>
              <el-col :span="12">
                <el-form-item label="位置名称" prop="locationName">
                  <el-input v-model="formData.locationName" />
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
                <el-form-item label="点检结果" prop="resultContent">
                  <el-input v-model="formData.resultContent" :rows="4" type="textarea" />
                </el-form-item>
              </el-col>
              <el-col :span="24">
                <el-form-item label="附件" prop="fileIds">
                  <WorkOrderFileUpload
                    v-model="formData.fileIds"
                    v-model:files="recordFiles"
                    directory="iot-work-order/patrol"
                  />
                </el-form-item>
              </el-col>
            </el-row>
          </el-form>
          <div class="actions">
            <el-button type="primary" :loading="saving" @click="submitRecord">保存记录</el-button>
            <el-button @click="resetForm">重置</el-button>
          </div>
        </div>

        <div class="panel">
          <div class="panel-title">历史记录</div>
          <el-table v-loading="loading" :data="list" :stripe="true" :show-overflow-tooltip="true">
            <el-table-column label="点位" min-width="150">
              <template #default="{ row }">
                <div>{{ row.patrolPointName || '-' }}</div>
                <div class="muted">{{ row.patrolPointNo }}</div>
              </template>
            </el-table-column>
            <el-table-column label="点检人" prop="inspectorName" width="110" />
            <el-table-column label="点检时间" prop="inspectTime" width="170">
              <template #default="{ row }">{{ formatTime(row.inspectTime) }}</template>
            </el-table-column>
            <el-table-column label="结果" prop="resultContent" min-width="180" />
            <el-table-column label="附件" width="80">
              <template #default="{ row }">{{ row.files?.length || 0 }}</template>
            </el-table-column>
          </el-table>
          <Pagination
            v-model:page="queryParams.pageNo"
            v-model:limit="queryParams.pageSize"
            :total="total"
            @pagination="getList"
          />
        </div>
      </div>
    </div>
  </el-drawer>
</template>

<script setup lang="ts">
import WorkOrderFileUpload from './WorkOrderFileUpload.vue'
import {
  WorkOrderApi,
  type PatrolRecordSaveReqVO,
  type PatrolRecordVO,
  type WorkOrderFileVO,
  type WorkOrderVO,
  getStatusLabel,
  getStatusTagType
} from '@iot-workorder/api/iot/workorder'
import { formatDate } from '@/utils/formatTime'

defineOptions({ name: 'PatrolRecordDrawer' })

const message = useMessage()
const drawerVisible = ref(false)
const workOrder = ref<WorkOrderVO>()
const formRef = ref()
const saving = ref(false)
const loading = ref(false)
const total = ref(0)
const list = ref<PatrolRecordVO[]>([])
const recordFiles = ref<WorkOrderFileVO[]>([])
const queryParams = reactive({
  pageNo: 1,
  pageSize: 10,
  workOrderId: undefined as number | undefined
})

const formData = ref<PatrolRecordSaveReqVO>({
  idempotencyKey: '',
  workOrderId: 0,
  patrolPointNo: '',
  patrolPointName: '',
  resultContent: '',
  fileIds: [],
  longitude: undefined,
  latitude: undefined,
  locationName: '',
  inspectTime: ''
})

const formRules = reactive({
  patrolPointNo: [{ required: true, message: '点位编号不能为空', trigger: 'blur' }],
  idempotencyKey: [{ required: true, message: '幂等键不能为空', trigger: 'blur' }]
})

const open = async (order: WorkOrderVO) => {
  workOrder.value = order
  drawerVisible.value = true
  queryParams.workOrderId = order.id
  queryParams.pageNo = 1
  resetForm()
  await getList()
}

const getList = async () => {
  if (!queryParams.workOrderId) return
  loading.value = true
  try {
    const data = await WorkOrderApi.getPatrolRecordPage(queryParams)
    list.value = data.list || []
    total.value = data.total || 0
  } finally {
    loading.value = false
  }
}

const submitRecord = async () => {
  const valid = await formRef.value?.validate()
  if (!valid) return
  saving.value = true
  try {
    await WorkOrderApi.savePatrolRecord(formData.value)
    message.success('保存成功')
    await getList()
    resetForm()
  } finally {
    saving.value = false
  }
}

const resetForm = () => {
  if (!workOrder.value) return
  formData.value = {
    idempotencyKey: `pc-${workOrder.value.id}-${Date.now()}-${Math.random().toString(16).slice(2)}`,
    workOrderId: workOrder.value.id,
    patrolPointNo: workOrder.value.patrolPointNo || '',
    patrolPointName: workOrder.value.patrolPointName || '',
    resultContent: '',
    fileIds: [],
    longitude: workOrder.value.longitude,
    latitude: workOrder.value.latitude,
    locationName: workOrder.value.locationName || '',
    inspectTime: ''
  }
  recordFiles.value = []
  formRef.value?.resetFields()
}

const formatTime = (value?: string) => (value ? formatDate(value as unknown as Date) : '-')

defineExpose({ open })
</script>

<style scoped>
.patrol-drawer {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 16px;
  border: 1px solid var(--el-border-color-light);
  border-radius: 6px;
  background: var(--el-fill-color-lighter);
}

.title {
  font-size: 18px;
  font-weight: 600;
}

.sub,
.muted {
  color: var(--el-text-color-secondary);
}

.layout {
  display: grid;
  grid-template-columns: 360px minmax(0, 1fr);
  gap: 14px;
}

.panel {
  min-width: 0;
  padding: 14px;
  border: 1px solid var(--el-border-color-light);
  border-radius: 6px;
}

.panel-title {
  margin-bottom: 12px;
  font-weight: 600;
}

.actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>
