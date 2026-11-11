<template>
  <ContentWrap
    v-meta:id="'iot-alert-record'"
    v-meta="{ page: true, name: '告警记录', path: '/iot/alert/record', parent: '/iot', group: '物联网', componentName: 'IotAlertRecord' }">
    <el-form ref="queryFormRef" :inline="true" :model="queryParams" class="-mb-15px">
      <el-form-item label="设备名称" prop="deviceName">
        <el-input
          v-model="queryParams.deviceName"
          class="!w-180px"
          clearable
          placeholder="请输入设备名称"
          @keyup.enter="handleQuery"
        />
      </el-form-item>
      <el-form-item label="规则名称" prop="ruleName">
        <el-input
          v-model="queryParams.ruleName"
          class="!w-180px"
          clearable
          placeholder="请输入规则名称"
          @keyup.enter="handleQuery"
        />
      </el-form-item>
      <el-form-item label="告警级别" prop="alarmLevel">
        <el-select
          v-model="queryParams.alarmLevel"
          class="!w-150px"
          clearable
          placeholder="请选择级别"
        >
          <el-option
            v-for="option in ALARM_LEVEL_OPTIONS"
            :key="option.value"
            :label="option.label"
            :value="option.value"
          />
        </el-select>
      </el-form-item>
      <el-form-item label="处理状态" prop="processStatus" v-show="queryExpanded">
        <el-select
          v-model="queryParams.processStatus"
          class="!w-150px"
          clearable
          placeholder="请选择状态"
        >
          <el-option label="未处理" value="PENDING" />
          <el-option label="处理中" value="PROCESSING" />
          <el-option label="已处理" value="PROCESSED" />
        </el-select>
      </el-form-item>
      <el-form-item label="告警时间" prop="alarmTime" v-show="queryExpanded">
        <el-date-picker
          v-model="queryParams.alarmTime"
          class="!w-360px"
          end-placeholder="结束时间"
          start-placeholder="开始时间"
          type="datetimerange"
          value-format="YYYY-MM-DD HH:mm:ss"
        />
      </el-form-item>
      <el-form-item>
        <el-button type="primary" @click="handleQuery">
          <Icon class="mr-5px" icon="ep:search" />查询
        </el-button>
        <el-button @click="resetQuery"> <Icon class="mr-5px" icon="ep:refresh" />重置 </el-button>
      
        <el-button link @click="queryExpanded = !queryExpanded">
          {{ queryExpanded ? '收起' : '展开' }}
          <Icon :icon="queryExpanded ? 'ep:arrow-up' : 'ep:arrow-down'" />
        </el-button>
      </el-form-item>
    </el-form>
  </ContentWrap>

  <ContentWrap>
    <el-table v-loading="loading" :data="list" row-key="id" stripe>
      <el-table-column label="告警时间" prop="alarmTime" width="180">
        <template #default="{ row }">
          {{ row.alarmTime ? formatTime(row.alarmTime, 'yyyy-MM-dd HH:mm:ss') : '-' }}
        </template>
      </el-table-column>
      <el-table-column label="设备" min-width="160">
        <template #default="{ row }">
          <div>{{ row.deviceName || row.deviceCode || '-' }}</div>
          <div v-if="row.deviceName && row.deviceCode" class="text-12px text-gray-500">
            {{ row.deviceCode }}
          </div>
        </template>
      </el-table-column>
      <el-table-column label="设备分类" min-width="130">
        <template #default="{ row }">{{ row.categoryNames.join('、') || '-' }}</template>
      </el-table-column>
      <el-table-column label="联动规则" min-width="130" prop="ruleName" />
      <el-table-column label="告警级别" width="90">
        <template #default="{ row }">
          <el-tag v-if="row.alarmLevel" :type="alarmLevelTagType(row.alarmLevel)">
            {{ alarmLevelLabel(row.alarmLevel) }}
          </el-tag>
          <span v-else>-</span>
        </template>
      </el-table-column>
      <el-table-column label="告警内容" min-width="260" prop="alarmContent" show-overflow-tooltip />
      <el-table-column label="处理状态" width="100">
        <template #default="{ row }">
          <el-tag :type="processStatusType(row.processStatus)">
            {{ processStatusLabel(row.processStatus) }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column label="处理信息" min-width="180">
        <template #default="{ row }">
          <div>{{ row.processDescription || '-' }}</div>
          <div v-if="row.processTime" class="mt-3px text-12px text-gray-500">
            {{ formatTime(row.processTime, 'yyyy-MM-dd HH:mm:ss') }}
          </div>
        </template>
      </el-table-column>
      <el-table-column fixed="right" label="操作" width="90">
        <template #default="{ row }">
          <el-button
            v-if="row.processStatus !== 'PROCESSED'"
            v-hasPermi="['POST:/iot/fault-alarm/**']"
            link
            type="primary"
            @click="handleProcess(row)"
            >处理</el-button
          >
          <span v-else class="text-gray-400">已完成</span>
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
</template>

<script setup lang="ts">
import { FaultAlarmApi } from '@iot/api/iot/alert/record'
import type { FaultAlarmProcessStatus, FaultAlarmRecord } from '@iot/api/iot/alert/record'
import { ALARM_LEVEL_OPTIONS, alarmLevelLabel, alarmLevelTagType } from '@iot/features/alarm/alarmSocket.mjs'
import { formatTime } from '@ui-kit/utils/format-time'

defineOptions({ name: 'IotAlertRecord' })

const message = useMessage()
const loading = ref(false)
const list = ref<FaultAlarmRecord[]>([])
const total = ref(0)
const queryFormRef = ref()
const queryExpanded = ref(false)
const queryParams = reactive({
  pageNo: 1,
  pageSize: 10,
  deviceName: undefined as string | undefined,
  ruleName: undefined as string | undefined,
  alarmLevel: undefined as string | undefined,
  processStatus: undefined as FaultAlarmProcessStatus | undefined,
  alarmTime: [] as string[]
})

const processStatusLabel = (status?: FaultAlarmProcessStatus) =>
  ({ PENDING: '未处理', PROCESSING: '处理中', PROCESSED: '已处理' })[status ?? 'PENDING']

const processStatusType = (status?: FaultAlarmProcessStatus) =>
  ({ PENDING: 'danger', PROCESSING: 'warning', PROCESSED: 'success' })[status ?? 'PENDING'] as
    | 'danger'
    | 'warning'
    | 'success'

const getList = async () => {
  loading.value = true
  try {
    const page = await FaultAlarmApi.getPage(queryParams)
    list.value = page.list
    total.value = page.total
  } finally {
    loading.value = false
  }
}

const handleQuery = () => {
  queryParams.pageNo = 1
  getList()
}

const resetQuery = () => {
  queryExpanded.value = false
  queryFormRef.value?.resetFields()
  handleQuery()
}

const handleProcess = async (row: FaultAlarmRecord) => {
  try {
    const { value } = await ElMessageBox.prompt('请输入处理说明', '处理告警', {
      confirmButtonText: '确定',
      cancelButtonText: '取消',
      inputType: 'textarea',
      inputValidator: (text) => Boolean(text?.trim()) || '处理说明不能为空'
    })
    await FaultAlarmApi.process(row.id, value.trim())
    message.success('处理成功')
    await getList()
  } catch {}
}

onMounted(getList)
</script>
