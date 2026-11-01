<template>
  <ContentWrap>
    <el-form
      ref="queryFormRef"
      class="-mb-15px"
      :inline="true"
      :model="queryParams"
      label-width="72px"
    >
      <el-form-item label="关键字" prop="keyword">
        <el-input
          v-model="queryParams.keyword"
          class="!w-220px"
          clearable
          placeholder="编号/标题/设备/项目"
          @keyup.enter="handleQuery"
        />
      </el-form-item>
      <el-form-item label="状态" prop="status">
        <el-select v-model="queryParams.status" class="!w-160px" clearable placeholder="请选择状态">
          <el-option
            v-for="item in WORK_ORDER_STATUS_OPTIONS"
            :key="item.value"
            :label="item.label"
            :value="item.value"
          />
        </el-select>
      </el-form-item>
      <el-form-item label="项目 ID" prop="projectId">
        <el-input-number v-model="queryParams.projectId" class="!w-160px" :min="1" controls-position="right" />
      </el-form-item>
      <el-form-item label="设备 ID" prop="deviceId">
        <el-input-number v-model="queryParams.deviceId" class="!w-160px" :min="1" controls-position="right" />
      </el-form-item>
      <el-form-item label="上报时间" prop="reportTime">
        <el-date-picker
          v-model="queryParams.reportTime"
          class="!w-360px"
          end-placeholder="结束时间"
          start-placeholder="开始时间"
          type="datetimerange"
          value-format="YYYY-MM-DD HH:mm:ss"
        />
      </el-form-item>
      <el-form-item label="处理时间" prop="handleTime">
        <el-date-picker
          v-model="queryParams.handleTime"
          class="!w-360px"
          end-placeholder="结束时间"
          start-placeholder="开始时间"
          type="datetimerange"
          value-format="YYYY-MM-DD HH:mm:ss"
        />
      </el-form-item>
      <el-form-item>
        <el-button @click="handleQuery">
          <Icon icon="ep:search" class="mr-5px" />
          搜索
        </el-button>
        <el-button @click="resetQuery">
          <Icon icon="ep:refresh" class="mr-5px" />
          重置
        </el-button>
        <el-button
          v-if="!isFault"
          type="primary"
          plain
          @click="openCreate"
          v-hasPermi="['iot:work-order:create']"
        >
          <Icon icon="ep:plus" class="mr-5px" />
          新增
        </el-button>
        <el-button
          v-else
          type="primary"
          plain
          @click="openFaultCreate"
          v-hasPermi="['iot:fault-report:create']"
        >
          <Icon icon="ep:plus" class="mr-5px" />
          上报
        </el-button>
      </el-form-item>
    </el-form>
  </ContentWrap>

  <div class="stats">
    <div v-for="item in statCards" :key="item.label" class="stat-card">
      <span class="stat-label">{{ item.label }}</span>
      <span class="stat-value">{{ item.value }}</span>
    </div>
  </div>

  <ContentWrap>
    <el-table v-loading="loading" :data="list" :stripe="true" :show-overflow-tooltip="true">
      <el-table-column label="工单编号" prop="orderNo" min-width="150">
        <template #default="{ row }">
          <el-link type="primary" @click="openDetail(row.id)">{{ row.orderNo }}</el-link>
        </template>
      </el-table-column>
      <el-table-column label="标题/分类" min-width="180">
        <template #default="{ row }">
          <div>{{ row.title || row.typeName }}</div>
          <div class="muted">{{ row.orderCategory || '-' }}</div>
        </template>
      </el-table-column>
      <el-table-column label="项目/设备" min-width="180">
        <template #default="{ row }">
          <div>{{ row.projectName || '-' }}</div>
          <div class="muted">{{ row.deviceName || '-' }}</div>
        </template>
      </el-table-column>
      <el-table-column label="状态" prop="status" width="100">
        <template #default="{ row }">
          <el-tag :type="getStatusTagType(row.status)">
            {{ row.statusName || getStatusLabel(row.status) }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column label="上报时间" prop="reportTime" width="170">
        <template #default="{ row }">{{ formatTime(row.reportTime) }}</template>
      </el-table-column>
      <el-table-column label="截止时间" prop="deadlineTime" width="170">
        <template #default="{ row }">{{ formatTime(row.deadlineTime) }}</template>
      </el-table-column>
      <el-table-column label="处理人" prop="handlerName" width="120" />
      <el-table-column label="处理时间" prop="handleTime" width="170">
        <template #default="{ row }">{{ formatTime(row.handleTime) }}</template>
      </el-table-column>
      <el-table-column label="操作" fixed="right" width="230">
        <template #default="{ row }">
          <el-button link type="primary" @click="openDetail(row.id)">查看</el-button>
          <el-button
            v-if="canStart(row)"
            link
            type="primary"
            @click="handleStart(row)"
            v-hasPermi="['iot:work-order:start']"
          >
            开始
          </el-button>
          <el-button
            v-if="canHandle(row) && !isFault"
            link
            type="primary"
            @click="openHandle(row)"
            v-hasPermi="['iot:work-order:handle']"
          >
            处理
          </el-button>
          <el-button
            v-if="canHandle(row) && isFault"
            link
            type="primary"
            @click="openHandle(row)"
            v-hasPermi="['iot:fault-report:handle']"
          >
            处理
          </el-button>
          <el-button
            v-if="type === WorkOrderTypeEnum.PATROL"
            link
            type="primary"
            @click="openPatrol(row)"
            v-hasPermi="['iot:work-order:patrol-record']"
          >
            巡检记录
          </el-button>
        </template>
      </el-table-column>
    </el-table>
    <Pagination
      v-model:page="queryParams.pageNo"
      v-model:limit="queryParams.pageSize"
      :total="total"
      @pagination="getList"
    />
  </ContentWrap>

  <WorkOrderForm v-if="!isFault" ref="formRef" :type="type" @success="refreshAll" />
  <FaultReportForm v-else ref="faultFormRef" @success="refreshAll" />
  <WorkOrderHandleForm ref="handleFormRef" :fault="isFault" @success="refreshAll" />
  <WorkOrderDetailDrawer ref="detailRef" />
  <PatrolRecordDrawer ref="patrolRef" />
</template>

<script setup lang="ts">
import { formatDate } from '@/utils/formatTime'
import {
  WORK_ORDER_STATUS_OPTIONS,
  WorkOrderApi,
  WorkOrderStatusEnum,
  WorkOrderTypeEnum,
  type WorkOrderStatisticsVO,
  type WorkOrderVO,
  getStatusLabel,
  getStatusTagType
} from '@iot-workorder/api/iot/workorder'
import { FaultReportApi } from '@iot-workorder/api/iot/faultReport'
import WorkOrderForm from './WorkOrderForm.vue'
import WorkOrderHandleForm from './WorkOrderHandleForm.vue'
import WorkOrderDetailDrawer from './WorkOrderDetailDrawer.vue'
import PatrolRecordDrawer from './PatrolRecordDrawer.vue'
import FaultReportForm from './FaultReportForm.vue'

defineOptions({ name: 'WorkOrderList' })

const props = defineProps({
  type: {
    type: Number,
    required: true
  },
  title: {
    type: String,
    default: ''
  },
  fault: {
    type: Boolean,
    default: false
  }
})

const message = useMessage()
const loading = ref(false)
const list = ref<WorkOrderVO[]>([])
const total = ref(0)
const statistics = ref<WorkOrderStatisticsVO>()
const queryFormRef = ref()
const formRef = ref()
const faultFormRef = ref()
const handleFormRef = ref()
const detailRef = ref()
const patrolRef = ref()

const queryParams = reactive({
  pageNo: 1,
  pageSize: 10,
  keyword: undefined as string | undefined,
  type: props.fault ? undefined : props.type,
  status: undefined as number | undefined,
  projectId: undefined as number | undefined,
  deviceId: undefined as number | undefined,
  reportTime: undefined as string[] | undefined,
  handleTime: undefined as string[] | undefined
})

const isFault = computed(() => props.fault)

const statCards = computed(() => [
  { label: '全部', value: statistics.value?.total || total.value || 0 },
  { label: '待办', value: statistics.value?.pending || 0 },
  { label: '进行中', value: statistics.value?.processing || 0 },
  { label: '已完成', value: statistics.value?.completed || 0 },
  { label: '已逾期', value: statistics.value?.overdue || 0 }
])

const getList = async () => {
  loading.value = true
  try {
    const data = props.fault
      ? await FaultReportApi.getFaultReportPage(queryParams)
      : await WorkOrderApi.getWorkOrderPage(queryParams)
    list.value = data.list || []
    total.value = data.total || 0
  } finally {
    loading.value = false
  }
}

const getStatistics = async () => {
  if (props.fault) {
    statistics.value = undefined
    return
  }
  statistics.value = await WorkOrderApi.getWorkOrderStatistics({
    keyword: queryParams.keyword,
    type: props.type,
    status: queryParams.status,
    projectId: queryParams.projectId,
    deviceId: queryParams.deviceId,
    reportTime: queryParams.reportTime,
    handleTime: queryParams.handleTime
  })
}

const refreshAll = async () => {
  await Promise.all([getList(), getStatistics()])
}

const handleQuery = () => {
  queryParams.pageNo = 1
  refreshAll()
}

const resetQuery = () => {
  queryFormRef.value?.resetFields()
  queryParams.type = props.fault ? undefined : props.type
  handleQuery()
}

const openCreate = () => {
  formRef.value?.open()
}

const openFaultCreate = () => {
  faultFormRef.value?.open()
}

const openDetail = (id: number) => {
  detailRef.value?.open(id)
}

const handleStart = async (row: WorkOrderVO) => {
  await message.confirm(`确认开始处理 ${row.orderNo}？`)
  await WorkOrderApi.startWorkOrder(row.id)
  message.success('操作成功')
  await refreshAll()
}

const openHandle = (row: WorkOrderVO) => {
  handleFormRef.value?.open(row)
}

const openPatrol = (row: WorkOrderVO) => {
  patrolRef.value?.open(row)
}

const canStart = (row: WorkOrderVO) =>
  !props.fault &&
  [WorkOrderStatusEnum.PENDING, WorkOrderStatusEnum.OVERDUE].includes(row.status)

const canHandle = (row: WorkOrderVO) =>
  [WorkOrderStatusEnum.PENDING, WorkOrderStatusEnum.PROCESSING, WorkOrderStatusEnum.OVERDUE].includes(row.status)

const formatTime = (value?: string) => (value ? formatDate(value as unknown as Date) : '-')

onMounted(refreshAll)
</script>

<style scoped>
.stats {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 12px;
  margin-bottom: 12px;
}

.stat-card {
  display: flex;
  min-height: 72px;
  flex-direction: column;
  justify-content: center;
  padding: 12px 16px;
  border: 1px solid var(--el-border-color-light);
  border-radius: 6px;
  background: var(--el-bg-color);
}

.stat-label,
.muted {
  color: var(--el-text-color-secondary);
}

.stat-value {
  margin-top: 6px;
  font-size: 22px;
  font-weight: 700;
}
</style>
