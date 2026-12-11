<template>
  <ContentWrap v-meta="{ parentName: '物联网', name: '待办工单' }">
    <el-form ref="queryFormRef" :inline="true" :model="queryParams" class="-mb-15px">
      <el-form-item label="状态" prop="state">
        <el-select v-model="queryParams.state" class="!w-150px" clearable placeholder="请选择状态">
          <el-option
            v-for="option in STATE_OPTIONS"
            :key="option.value"
            :label="option.label"
            :value="option.value"
          />
        </el-select>
      </el-form-item>
      <el-form-item label="优先级" prop="priority">
        <el-select v-model="queryParams.priority" class="!w-150px" clearable placeholder="请选择优先级">
          <el-option
            v-for="option in PRIORITY_OPTIONS"
            :key="option.value"
            :label="option.label"
            :value="option.value"
          />
        </el-select>
      </el-form-item>
      <el-form-item label="关键字" prop="keyword">
        <el-input
          v-model="queryParams.keyword"
          class="!w-180px"
          clearable
          placeholder="标题 / 设备 / 规则"
          @keyup.enter="handleQuery"
        />
      </el-form-item>
      <el-form-item>
        <el-button type="primary" @click="handleQuery">
          <Icon class="mr-5px" icon="ep:search" />查询
        </el-button>
        <el-button @click="resetQuery"> <Icon class="mr-5px" icon="ep:refresh" />重置 </el-button>
      </el-form-item>
    </el-form>
  </ContentWrap>

  <ContentWrap>
    <el-table v-loading="loading" :data="list" row-key="id" stripe>
      <el-table-column label="标题" min-width="220" prop="title" show-overflow-tooltip />
      <el-table-column label="设备" min-width="150">
        <template #default="{ row }">
          {{ row.rootObjectName || row.deviceId || '-' }}
        </template>
      </el-table-column>
      <el-table-column label="联动规则" min-width="140">
        <template #default="{ row }">
          <div>{{ row.ruleName || row.ruleCode || '-' }}</div>
          <div v-if="row.ruleName && row.ruleCode" class="text-12px text-gray-500">{{ row.ruleCode }}</div>
        </template>
      </el-table-column>
      <el-table-column label="优先级" width="90">
        <template #default="{ row }">
          <el-tag v-if="row.priority" :type="priorityTagType(row.priority)">
            {{ priorityLabel(row.priority) }}
          </el-tag>
          <span v-else>-</span>
        </template>
      </el-table-column>
      <el-table-column label="状态" width="100">
        <template #default="{ row }">
          <el-tag :type="stateTagType(row.state)"> {{ stateLabel(row.state) }} </el-tag>
        </template>
      </el-table-column>
      <el-table-column label="认领人" width="120">
        <template #default="{ row }">
          {{ row.claimantId ? `用户#${row.claimantId}` : '-' }}
        </template>
      </el-table-column>
      <el-table-column label="创建时间" width="180">
        <template #default="{ row }">
          {{ row.createdAt ? formatTime(asUtcInstant(row.createdAt), 'yyyy-MM-dd HH:mm:ss') : '-' }}
        </template>
      </el-table-column>
      <el-table-column fixed="right" label="操作" width="200">
        <template #default="{ row }">
          <el-button link type="primary" @click="openDetail(row)">详情</el-button>
          <el-button v-if="row.state === 'OPEN'" link type="primary" @click="handleClaim(row)">认领</el-button>
          <el-button v-if="row.state === 'CLAIMED'" link type="success" @click="handleClose(row)">处理并关闭</el-button>
          <span v-if="row.state === 'CLOSED'" class="text-gray-400">已完成</span>
        </template>
      </el-table-column>
    </el-table>
    <Pagination
      v-model:limit="queryParams.pageSize"
      v-model:page="queryParams.pageNo"
      :total="total"
      @pagination="getList"
    />
  </ContentWrap>

  <Dialog v-model="detailVisible" title="工单详情" width="720px">
    <div v-loading="detailLoading">
      <el-descriptions :column="2" border>
        <el-descriptions-item label="标题" :span="2">{{ detail?.title || '-' }}</el-descriptions-item>
        <el-descriptions-item label="设备">{{ detail?.rootObjectName || detail?.deviceId || '-' }}</el-descriptions-item>
        <el-descriptions-item label="优先级">
          <el-tag v-if="detail?.priority" :type="priorityTagType(detail.priority)">
            {{ priorityLabel(detail.priority) }}
          </el-tag>
          <span v-else>-</span>
        </el-descriptions-item>
        <el-descriptions-item label="联动规则">
          {{ detail?.ruleName || detail?.ruleCode || '-' }}
        </el-descriptions-item>
        <el-descriptions-item label="状态">
          <el-tag :type="stateTagType(detail?.state)">{{ stateLabel(detail?.state) }}</el-tag>
        </el-descriptions-item>
        <el-descriptions-item label="描述" :span="2">
          <pre class="whitespace-pre-wrap break-all">{{ detail?.description || '-' }}</pre>
        </el-descriptions-item>
        <el-descriptions-item label="认领人">
          {{ detail?.claimantId ? `用户#${detail.claimantId}` : '-' }}
        </el-descriptions-item>
        <el-descriptions-item label="认领时间">{{ formatInstant(detail?.claimedAt) }}</el-descriptions-item>
        <el-descriptions-item label="关闭人">
          {{ detail?.handlerId ? `用户#${detail.handlerId}` : '-' }}
        </el-descriptions-item>
        <el-descriptions-item label="关闭时间">{{ formatInstant(detail?.handledAt) }}</el-descriptions-item>
        <el-descriptions-item label="处理结论" :span="2">{{ detail?.handleNote || '-' }}</el-descriptions-item>
      </el-descriptions>
    </div>
    <template #footer>
      <el-button @click="detailVisible = false">关闭</el-button>
      <el-button v-if="detail?.state === 'OPEN'" type="primary" :loading="detailLoading" @click="handleClaim(detail)">
        认领
      </el-button>
      <el-button
        v-if="detail && detail.state !== 'CLOSED'"
        type="success"
        :loading="detailLoading"
        @click="handleClose(detail)"
      >
        处理并关闭
      </el-button>
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import { ElMessageBox } from 'element-plus'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import {
  WorkOrderService,
  type WorkOrder,
  type WorkOrderPageQuery,
  type WorkOrderPriority,
  type WorkOrderState
} from '../../../../../shared/index.ts'
import { formatTime } from '@zjarlin/ui-foundation/time/format-time'
import { asUtcInstant } from '../record/alarm-time.ts'

defineOptions({ name: 'IotWorkOrder' })

const workOrderService = useService(WorkOrderService)
const message = useMessage()
const loading = ref(false)
const list = ref<WorkOrder[]>([])
const total = ref(0)
const queryFormRef = ref()
const detailVisible = ref(false)
const detailLoading = ref(false)
const detail = ref<WorkOrder | null>(null)
const queryParams = reactive({
  pageNo: 1,
  pageSize: 10,
  state: undefined as WorkOrderState | undefined,
  priority: undefined as WorkOrderPriority | undefined,
  keyword: undefined as string | undefined
})

const STATE_OPTIONS: ReadonlyArray<{ value: WorkOrderState; label: string }> = [
  { value: 'OPEN', label: '待办' },
  { value: 'CLAIMED', label: '处理中' },
  { value: 'CLOSED', label: '已关闭' }
]

const PRIORITY_OPTIONS: ReadonlyArray<{ value: WorkOrderPriority; label: string }> = [
  { value: 'LOW', label: '低' },
  { value: 'NORMAL', label: '中' },
  { value: 'HIGH', label: '高' },
  { value: 'URGENT', label: '紧急' }
]

const stateLabel = (state?: WorkOrderState | null) =>
  STATE_OPTIONS.find((item) => item.value === state)?.label ?? '-'

const stateTagType = (state?: WorkOrderState | null): 'info' | 'warning' | 'success' => {
  const types: Record<WorkOrderState, 'info' | 'warning' | 'success'> = {
    OPEN: 'warning',
    CLAIMED: 'info',
    CLOSED: 'success'
  }
  return types[state ?? 'OPEN']
}

const priorityLabel = (priority?: WorkOrderPriority | null) =>
  PRIORITY_OPTIONS.find((item) => item.value === priority)?.label ?? '-'

const priorityTagType = (priority?: WorkOrderPriority | null): 'danger' | 'warning' | 'info' => {
  const types: Record<WorkOrderPriority, 'danger' | 'warning' | 'info'> = {
    URGENT: 'danger',
    HIGH: 'danger',
    NORMAL: 'warning',
    LOW: 'info'
  }
  return types[priority ?? 'NORMAL']
}

const formatInstant = (value?: string | null) =>
  (value ? formatTime(asUtcInstant(value), 'yyyy-MM-dd HH:mm:ss') : '-')

const requestParamsOf = (): WorkOrderPageQuery => ({
  pageNo: queryParams.pageNo,
  pageSize: queryParams.pageSize,
  ...(queryParams.state ? { state: queryParams.state } : {}),
  ...(queryParams.priority ? { priority: queryParams.priority } : {}),
  ...(queryParams.keyword?.trim() ? { keyword: queryParams.keyword.trim() } : {})
})

const getList = async () => {
  loading.value = true
  try {
    const page = await workOrderService.getPage(requestParamsOf())
    list.value = page.list
    total.value = page.total
  } finally {
    loading.value = false
  }
}

const openDetail = async (row: WorkOrder) => {
  detailVisible.value = true
  detailLoading.value = true
  detail.value = null
  try {
    detail.value = await workOrderService.get(row.id)
  } finally {
    detailLoading.value = false
  }
}

const handleClaim = async (row: WorkOrder) => {
  try {
    await workOrderService.claim(row.id)
    message.success('认领成功')
    if (detail.value?.id === row.id) {
      detail.value = await workOrderService.get(row.id)
    }
    await getList()
  } catch {}
}

const handleClose = async (row: WorkOrder) => {
  try {
    const { value } = await ElMessageBox.prompt('请输入处理结论', '处理并关闭工单', {
      confirmButtonText: '确定',
      cancelButtonText: '取消',
      inputType: 'textarea',
      inputValidator: (text) => Boolean(text?.trim()) || '处理结论不能为空'
    })
    await workOrderService.close(row.id, value.trim())
    message.success('工单已关闭')
    if (detail.value?.id === row.id) {
      detail.value = await workOrderService.get(row.id)
    }
    await getList()
  } catch {}
}

const handleQuery = () => {
  queryParams.pageNo = 1
  getList()
}

const resetQuery = () => {
  queryFormRef.value?.resetFields()
  handleQuery()
}

onMounted(getList)
</script>
