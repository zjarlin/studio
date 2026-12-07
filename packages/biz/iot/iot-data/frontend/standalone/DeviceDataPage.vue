<template>
  <section class="iot-data-page" :aria-busy="loading">
    <header class="iot-data-page__header">
      <div>
        <h2 class="iot-data-page__title">{{ props.title }}</h2>
        <p class="iot-data-page__subtitle">
          <span v-if="!props.service" class="iot-data-page__status iot-data-page__status--off">
            遥测服务未启用
          </span>
          <span v-else-if="live" class="iot-data-page__status iot-data-page__status--live">
            实时采集已连接
          </span>
          <span v-else class="iot-data-page__status">历史查询</span>
          <span class="iot-data-page__count">共 {{ total }} 条</span>
        </p>
      </div>
      <div class="iot-data-page__actions">
        <el-button :disabled="!props.service" :loading="loading" @click="load">刷新</el-button>
      </div>
    </header>

    <el-card shadow="never" class="iot-data-page__panel">
      <el-form :inline="true" :model="query" class="iot-data-page__form" @submit.prevent="handleQuery">
        <el-form-item label="设备编号">
          <el-input
            v-model="query.deviceId"
            clearable
            placeholder="请输入设备编号"
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item label="属性标识">
          <el-input
            v-model="query.attributeKey"
            clearable
            placeholder="请输入属性标识"
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item>
          <el-button type="primary" native-type="submit" :disabled="!props.service">查询</el-button>
          <el-button :disabled="!props.service" @click="resetQuery">重置</el-button>
        </el-form-item>
      </el-form>

      <el-alert
        v-if="error"
        :title="error"
        type="error"
        show-icon
        :closable="false"
        class="iot-data-page__alert"
      />

      <el-table
        v-loading="loading"
        :data="rows"
        stripe
        class="iot-data-page__table"
        empty-text=" "
      >
        <el-table-column type="index" label="行号" width="72" align="center" :index="rowIndex" />
        <el-table-column label="设备编号" min-width="130" show-overflow-tooltip>
          <template #default="{ row }">{{ row.deviceId ?? '-' }}</template>
        </el-table-column>
        <el-table-column label="属性标识" prop="attributeKey" min-width="140" show-overflow-tooltip />
        <el-table-column label="属性值" prop="attributeValue" min-width="140" show-overflow-tooltip />
        <el-table-column label="说明" min-width="160" show-overflow-tooltip>
          <template #default="{ row }">{{ row.description || '-' }}</template>
        </el-table-column>
        <el-table-column label="采集时间" min-width="170" align="center">
          <template #default="{ row }">{{ formatDateTime(row.uploadTime) }}</template>
        </el-table-column>
        <el-table-column label="操作" width="96" align="center" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="openDetail(row)">查看</el-button>
          </template>
        </el-table-column>
      </el-table>

      <div v-if="showEmpty" class="iot-data-page__empty">
        <el-empty :description="emptyDescription">
          <el-button v-if="hasFilter" @click="resetQuery">清空筛选条件</el-button>
        </el-empty>
      </div>

      <div v-if="total > 0" class="iot-data-page__pagination">
        <el-pagination
          v-model:current-page="query.pageNo"
          v-model:page-size="query.pageSize"
          :total="total"
          :page-sizes="[10, 20, 50, 100]"
          layout="total, sizes, prev, pager, next"
          background
          @current-change="load"
          @size-change="handleSizeChange"
        />
      </div>
    </el-card>

    <el-dialog v-model="detailVisible" title="查看设备遥测数据" width="720px" destroy-on-close>
      <el-descriptions v-if="detail" :column="2" border>
        <el-descriptions-item label="设备编号">{{ detail.deviceId ?? '-' }}</el-descriptions-item>
        <el-descriptions-item label="属性标识">{{ detail.attributeKey || '-' }}</el-descriptions-item>
        <el-descriptions-item label="属性值">{{ detail.attributeValue || '-' }}</el-descriptions-item>
        <el-descriptions-item label="采集时间">{{ formatDateTime(detail.uploadTime) }}</el-descriptions-item>
        <el-descriptions-item label="说明" :span="2">{{ detail.description || '-' }}</el-descriptions-item>
        <el-descriptions-item label="记录编号" :span="2">{{ detail.id }}</el-descriptions-item>
      </el-descriptions>
      <template #footer>
        <el-button @click="detailVisible = false">关闭</el-button>
      </template>
    </el-dialog>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import {
  ElAlert,
  ElButton,
  ElCard,
  ElDescriptions,
  ElDescriptionsItem,
  ElDialog,
  ElEmpty,
  ElForm,
  ElFormItem,
  ElInput,
  ElPagination,
  ElTable,
  ElTableColumn,
  // 指令按名解析，必须显式 import 成 `vLoading` 才能在 `<script setup>` 里局部注册；
  // 否则嵌进消费方自己的 app（路由形态）时会报 "Failed to resolve directive: loading"。
  vLoading
} from 'element-plus'
import type { IotDeviceDataRecord, IotDeviceDataService } from '../../shared/index.ts'
import { formatDateTime } from './format.ts'

defineOptions({ name: 'IotDeviceDataPage' })

const props = withDefaults(
  defineProps<{
    /** 数据服务；缺省时页面显示「遥测服务未启用」，不会偷偷打 HTTP。 */
    service?: IotDeviceDataService
    title?: string
    pageSize?: number
  }>(),
  {
    title: '设备遥测数据',
    pageSize: 10
  }
)

const query = reactive({
  pageNo: 1,
  pageSize: props.pageSize,
  deviceId: '',
  attributeKey: ''
})
const rows = ref<IotDeviceDataRecord[]>([])
const total = ref(0)
const loading = ref(false)
const error = ref('')
const detail = ref<IotDeviceDataRecord>()
const detailVisible = ref(false)
const detailId = ref<string>('')

let requestToken = 0
let unsubscribe: (() => void) | undefined
let refreshTimer: ReturnType<typeof setTimeout> | undefined

const live = computed(() => typeof props.service?.subscribe === 'function')
const hasFilter = computed(() => Boolean(query.deviceId.trim() || query.attributeKey.trim()))
const showEmpty = computed(
  () =>
    Boolean(props.service) && !loading.value && rows.value.length === 0 && !error.value
)
const emptyDescription = computed(() =>
  hasFilter.value ? '没有符合筛选条件的遥测数据' : '还没有采集到设备遥测数据'
)

const rowIndex = (index: number): number => (query.pageNo - 1) * query.pageSize + index + 1

async function load(): Promise<void> {
  const service = props.service
  if (!service) {
    rows.value = []
    total.value = 0
    error.value = ''
    loading.value = false
    return
  }
  const token = ++requestToken
  loading.value = true
  error.value = ''
  try {
    const data = await service.getIotDeviceDataPage({
      pageNo: query.pageNo,
      pageSize: query.pageSize,
      deviceId: query.deviceId.trim() || undefined,
      attributeKey: query.attributeKey.trim() || undefined
    })
    if (token !== requestToken) return
    rows.value = data.list
    total.value = Number(data.total) || 0
    if (rows.value.length === 0 && query.pageNo > 1) {
      query.pageNo = Math.max(1, Math.ceil(total.value / query.pageSize))
      void load()
    }
  } catch (cause) {
    if (token !== requestToken) return
    rows.value = []
    total.value = 0
    error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    if (token === requestToken) loading.value = false
  }
}

function handleQuery(): void {
  query.pageNo = 1
  void load()
}

function handleSizeChange(): void {
  query.pageNo = 1
  void load()
}

function resetQuery(): void {
  query.deviceId = ''
  query.attributeKey = ''
  query.pageNo = 1
  void load()
}

function openDetail(row: Record<string, unknown>): void {
  const record = row as IotDeviceDataRecord
  detail.value = record
  detailId.value = String(record.id)
  detailVisible.value = true
  const service = props.service
  if (!service) return
  service
    .getIotDeviceData(record.id)
    .then((record) => {
      if (detailVisible.value && detailId.value === String(record.id)) detail.value = record
    })
    .catch(() => {
      // 详情读不到时保留列表里那一条，不把已打开的弹窗卡在半空。
    })
}

/** 采集回调可能短时间连发多批：合并成一次刷新，避免翻页请求互相覆盖。 */
function scheduleRefresh(): void {
  if (refreshTimer) return
  refreshTimer = setTimeout(() => {
    refreshTimer = undefined
    void load()
  }, 200)
}

function resubscribe(): void {
  unsubscribe?.()
  unsubscribe = props.service?.subscribe?.(scheduleRefresh)
}

watch(
  () => props.service,
  () => {
    query.pageNo = 1
    void load()
    resubscribe()
  }
)

onMounted(() => {
  void load()
  resubscribe()
})

onBeforeUnmount(() => {
  unsubscribe?.()
  unsubscribe = undefined
  if (refreshTimer) {
    clearTimeout(refreshTimer)
    refreshTimer = undefined
  }
})
</script>
