<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Refresh, Search, WarningFilled } from '@element-plus/icons-vue'
import request from '../../host/request'
import Echart from '../../components/Echart.vue'
import { useI18n } from '../../host/i18n'
import { levelPieOptions, metricBarOptions, trendLineOptions } from './alarm-charts.mjs'

const props = defineProps<{
  deviceId: string
  refreshToken: string | number
  /** 当前项目：用于把报警反查到引用该位号的画面图元。 */
  projectId?: string
}>()
const emit = defineEmits<{
  /** 定位到画面图元：宿主负责切换到对应画面并高亮节点。 */
  locate: [target: { viewId: string; nodeId: string }]
}>()

const { t } = useI18n()

// 位号报警 → 画面图元：只对 SCADA 位号报警（有 metricCode）查询，普通设备告警没有画面语义。
interface AlarmTarget {
  viewId: string
  viewName: string
  nodeId: string
  nodeLabel: string
}
const targetDialog = ref(false)
const targetBusy = ref(false)
const targetMetric = ref('')
const targets = ref<AlarmTarget[]>([])

async function locate(row: AlarmRecord) {
  if (!props.projectId || !row.metricCode || targetBusy.value) return
  targetBusy.value = true
  targetMetric.value = row.metricName || row.metricCode
  targets.value = []
  try {
    targets.value = await request.get<AlarmTarget[]>({
      url: '/iot/fault-alarm/report/target',
      params: { projectId: props.projectId, metricCode: row.metricCode }
    })
  } catch {
    targets.value = []
  } finally {
    targetBusy.value = false
    targetDialog.value = true
  }
}

function openTarget(target: AlarmTarget) {
  targetDialog.value = false
  emit('locate', { viewId: target.viewId, nodeId: target.nodeId })
}

interface AlarmBucket {
  bucketAt: number | string
  count: number | string
}

interface AlarmSummary {
  total: number | string
  durationMillis: number | string
  peakBucketAt: number | string | null
  peakCount: number | string
  buckets?: AlarmBucket[]
}

interface MetricSummary {
  metricCode: string
  metricName: string | null
  total: number | string
  durationMillis: number | string
  peakBucketAt: number | string | null
  peakCount: number | string
}

interface AlarmRecord {
  id: string
  alarmTime: string | null
  recoverTime: string | null
  metricCode: string | null
  metricName: string | null
  level: string | null
  type: string | null
  content: string | null
  processStatus: string | null
  deviceId: string | number | null
}

// 报警级别字典（与 iot_fault_alarm_level 一致）。
const LEVELS = [
  { value: 'NORMAL', label: '一般' },
  { value: 'SERIOUS', label: '严重' }
]
const PAGE_SIZE = 20
const RANGE_MINUTES = 24 * 60

const rows = ref<AlarmRecord[]>([])
const total = ref(0)
const pageNo = ref(1)
const level = ref<string>('')
const categoryId = ref<string>('')
const categories = ref<{ id: number | string; name: string }[]>([])
const metric = ref('')
const includeRecovered = ref(false)
const loading = ref(false)
const error = ref('')
const summary = ref<AlarmSummary | null>(null)
const byMetric = ref<MetricSummary[]>([])
// 未按「实时/含已恢复」过滤的记录，供级别占比与统计口径保持一致。
const windowRows = ref<AlarmRecord[]>([])

// 统计控件配色：与级别标签语义一致（严重=红，一般=橙，其余按序）。
const CHART_PALETTE = ['#f56c6c', '#e6a23c', '#409eff', '#67c23a', '#909399', '#9b59b6']

// 白皮书 §5.7.1「统计控件」：直方图、饼图、折线，复用历史/统计查询结果。
const metricChart = computed(() => metricBarOptions(byMetric.value, CHART_PALETTE))
const levelChart = computed(() => levelPieOptions(windowRows.value, levelLabel, CHART_PALETTE))
const trendChart = computed(() =>
  trendLineOptions(summary.value?.buckets ?? [], (ms) => timeOfMillis(ms))
)

const window = computed(() => {
  const to = new Date()
  const from = new Date(to.getTime() - RANGE_MINUTES * 60_000)
  return { from, to }
})

// 实时报警：未恢复；历史报警：包含已恢复。切换时重查。
const pendingOnly = computed(() => !includeRecovered.value)

function levelLabel(value: string | null) {
  return LEVELS.find((item) => item.value === value)?.label ?? value ?? '—'
}

function time(value: string | null) {
  if (!value) return '—'
  return new Date(value).toLocaleString('zh-CN', { hour12: false })
}

function timeOfMillis(value: number | string | null) {
  const ms = Number(value)
  if (!Number.isFinite(ms) || ms <= 0) return '—'
  return new Date(ms).toLocaleString('zh-CN', { hour12: false })
}

// 累计时长按「X 小时 Y 分」展示，避免大数字。
function duration(value: number | string) {
  const ms = Number(value)
  if (!Number.isFinite(ms) || ms <= 0) return '0 分钟'
  const minutes = Math.floor(ms / 60_000)
  const hours = Math.floor(minutes / 60)
  return hours > 0 ? `${hours} 小时 ${minutes % 60} 分` : `${minutes} 分钟`
}

function windowQuery(from: Date, to: Date, extra = '') {
  return (
    `from=${encodeURIComponent(from.toISOString())}` +
    `&to=${encodeURIComponent(to.toISOString())}` +
    (level.value ? `&level=${encodeURIComponent(level.value)}` : '') +
    (categoryId.value ? `&categoryId=${encodeURIComponent(categoryId.value)}` : '') +
    (metric.value.trim() ? `&metric=${encodeURIComponent(metric.value.trim())}` : '') +
    extra
  )
}

// 报警统计：白皮书 §5.7.1 要求自动给出报警时长、报警尖峰与尖峰时刻。
async function loadStatistics(from: Date, to: Date) {
  try {
    const [sum, metrics] = await Promise.all([
      request.get<AlarmSummary>({
        url: `/iot/fault-alarm/report/statistics?deviceId=${encodeURIComponent(props.deviceId)}&${windowQuery(from, to)}`
      }),
      request
        .get<MetricSummary[]>({
          url: `/iot/fault-alarm/report/statistics/by-metric?deviceId=${encodeURIComponent(props.deviceId)}&${windowQuery(from, to)}`
        })
        .catch(() => [])
    ])
    summary.value = sum ?? null
    byMetric.value = Array.isArray(metrics) ? metrics : []
  } catch {
    summary.value = null
    byMetric.value = []
  }
}

// 目录（设备分类）下拉：白皮书「目录…过滤条件」。
async function loadCategories() {
  try {
    const result = await request.get<{ list?: { id: number | string; name: string }[] }>({
      url: '/iot/device-category/page?pageNo=1&pageSize=200'
    })
    categories.value = Array.isArray(result?.list) ? result.list : []
  } catch {
    categories.value = []
  }
}

async function load() {
  if (!props.deviceId) return
  loading.value = true
  error.value = ''
  const { from, to } = window.value
  try {
    const result = await request.get<{ list: AlarmRecord[]; total: number | string }>({
      url:
        `/iot/fault-alarm/report/records?deviceId=${encodeURIComponent(props.deviceId)}` +
        `&from=${encodeURIComponent(from.toISOString())}` +
        `&to=${encodeURIComponent(to.toISOString())}` +
        `&pageNo=${pageNo.value}` +
        `&pageSize=${PAGE_SIZE}` +
        (level.value ? `&level=${encodeURIComponent(level.value)}` : '') +
        (metric.value.trim() ? `&metric=${encodeURIComponent(metric.value.trim())}` : '')
    })
    // 实时/历史由恢复状态区分：实时仅保留未恢复记录。
    const list = Array.isArray(result.list) ? result.list : []
    windowRows.value = list
    rows.value = pendingOnly.value ? list.filter((item) => !item.recoverTime) : list
    total.value = Number(result.total)
    await loadStatistics(from, to)
  } catch (failure) {
    error.value = failure instanceof Error ? failure.message : String(failure)
    rows.value = []
    total.value = 0
  } finally {
    loading.value = false
  }
}

function search() {
  pageNo.value = 1
  void load()
}

watch(() => [props.deviceId, props.refreshToken], load, { immediate: true })
watch(categoryId, search)
onMounted(loadCategories)
watch(includeRecovered, search)
onBeforeUnmount(() => {
  rows.value = []
})
</script>

<template>
  <div class="alarm-panel">
    <div class="alarm-toolbar">
      <div class="alarm-filters">
        <ElSelect
          v-model="level"
          size="small"
          class="alarm-level"
          clearable
          placeholder="级别"
          @change="search"
        >
          <ElOption
            v-for="item in LEVELS"
            :key="item.value"
            :label="item.label"
            :value="item.value"
          />
        </ElSelect>
        <ElSelect
          v-model="categoryId"
          size="small"
          class="alarm-category"
          clearable
          :placeholder="t('scada.alarmCategory')"
        >
          <ElOption
            v-for="item in categories"
            :key="item.id"
            :label="item.name"
            :value="String(item.id)"
          />
        </ElSelect>
        <ElInput
          v-model="metric"
          size="small"
          class="alarm-metric"
          clearable
          :placeholder="t('scada.alarmMetricPlaceholder')"
          :prefix-icon="Search"
          @keyup.enter="search"
          @clear="search"
        />
        <ElCheckbox v-model="includeRecovered">{{ t('scada.alarmIncludeRecovered') }}</ElCheckbox>
        <ElButton :icon="Refresh" size="small" :loading="loading" @click="search" />
      </div>
      <span class="alarm-count">
        <WarningFilled class="alarm-icon" />
        {{ pendingOnly ? t('scada.alarmActive') : t('scada.alarmAll') }} · {{ total }}
      </span>
    </div>

    <div v-if="summary" class="alarm-stats">
      <span class="stat-cell">
        <small>{{ t('scada.alarmTotal') }}</small>
        <strong class="mono">{{ summary.total }}</strong>
      </span>
      <span class="stat-cell">
        <small>{{ t('scada.alarmDuration') }}</small>
        <strong class="mono">{{ duration(summary.durationMillis) }}</strong>
      </span>
      <span class="stat-cell">
        <small>{{ t('scada.alarmPeak') }}</small>
        <strong class="mono">{{ summary.peakCount }}</strong>
      </span>
      <span class="stat-cell">
        <small>{{ t('scada.alarmPeakAt') }}</small>
        <strong class="mono">{{ timeOfMillis(summary.peakBucketAt) }}</strong>
      </span>
    </div>

    <div class="alarm-charts">
      <div class="chart-cell">
        <span class="chart-title">{{ t('scada.alarmChartMetric') }}</span>
        <Echart :options="metricChart" height="240px" />
      </div>
      <div class="chart-cell">
        <span class="chart-title">{{ t('scada.alarmChartLevel') }}</span>
        <Echart :options="levelChart" height="240px" />
      </div>
      <div class="chart-cell">
        <span class="chart-title">{{ t('scada.alarmChartTrend') }}</span>
        <Echart :options="trendChart" height="240px" />
      </div>
    </div>

    <ElAlert v-if="error" :title="error" type="error" :closable="false" show-icon />

    <ElTable v-if="rows.length" v-loading="loading" :data="rows" class="alarm-table" size="small">
      <ElTableColumn :label="t('scada.time')" min-width="180">
        <template #default="{ row }">{{ time(row.alarmTime) }}</template>
      </ElTableColumn>
      <ElTableColumn :label="t('scada.alarmLevel')" width="90">
        <template #default="{ row }">
          <span class="alarm-level-tag" :class="`is-${(row.level || '').toLowerCase()}`">
            {{ levelLabel(row.level) }}
          </span>
        </template>
      </ElTableColumn>
      <ElTableColumn :label="t('scada.alarmMetric')" min-width="170">
        <template #default="{ row }">
          <span class="point-key">{{ row.metricName || row.metricCode || '—' }}</span>
        </template>
      </ElTableColumn>
      <ElTableColumn :label="t('scada.alarmContent')" min-width="220" show-overflow-tooltip>
        <template #default="{ row }">{{ row.content || '—' }}</template>
      </ElTableColumn>
      <ElTableColumn :label="t('scada.alarmState')" width="110">
        <template #default="{ row }">
          <span class="alarm-state" :class="{ 'is-recovered': row.recoverTime }">
            {{ row.recoverTime ? t('scada.alarmRecovered') : t('scada.alarmUnrecovered') }}
          </span>
        </template>
      </ElTableColumn>
      <ElTableColumn :label="t('scada.alarmRecoverTime')" min-width="180">
        <template #default="{ row }">{{ time(row.recoverTime) }}</template>
      </ElTableColumn>
      <ElTableColumn :label="t('scada.alarmTarget')" width="110">
        <template #default="{ row }">
          <ElButton
            v-if="row.metricCode && props.projectId"
            link
            type="primary"
            :loading="targetBusy && targetMetric === (row.metricName || row.metricCode)"
            @click="locate(row)"
            >{{ t('scada.alarmLocate') }}</ElButton
          >
          <span v-else>—</span>
        </template>
      </ElTableColumn>
    </ElTable>

    <ElEmpty v-else v-loading="loading" :description="t('scada.alarmEmpty')" :image-size="90" />

    <ElCollapse v-if="byMetric.length" class="alarm-by-metric">
      <ElCollapseItem :title="t('scada.alarmByMetric')" name="by-metric">
        <ElTable :data="byMetric" size="small">
          <ElTableColumn :label="t('scada.alarmMetric')" min-width="150">
            <template #default="{ row }">
              <span class="point-key">{{ row.metricName || row.metricCode }}</span>
            </template>
          </ElTableColumn>
          <ElTableColumn :label="t('scada.alarmTotal')" width="100">
            <template #default="{ row }">{{ row.total }}</template>
          </ElTableColumn>
          <ElTableColumn :label="t('scada.alarmDuration')" min-width="140">
            <template #default="{ row }">{{ duration(row.durationMillis) }}</template>
          </ElTableColumn>
          <ElTableColumn :label="t('scada.alarmPeak')" width="100">
            <template #default="{ row }">{{ row.peakCount }}</template>
          </ElTableColumn>
          <ElTableColumn :label="t('scada.alarmPeakAt')" min-width="180">
            <template #default="{ row }">{{ timeOfMillis(row.peakBucketAt) }}</template>
          </ElTableColumn>
        </ElTable>
      </ElCollapseItem>
    </ElCollapse>

    <ElDialog v-model="targetDialog" :title="t('scada.alarmTargetTitle')" width="520px">
      <p class="alarm-target-hint">{{ t('scada.alarmTargetHint', { metric: targetMetric }) }}</p>
      <ElTable v-if="targets.length" :data="targets" size="small">
        <ElTableColumn :label="t('scada.alarmTargetView')" min-width="150">
          <template #default="{ row }">{{ row.viewName }} <code>{{ row.viewId }}</code></template>
        </ElTableColumn>
        <ElTableColumn :label="t('scada.alarmTargetNode')" min-width="140">
          <template #default="{ row }">{{ row.nodeLabel || row.nodeId }} <code>{{ row.nodeId }}</code></template>
        </ElTableColumn>
        <ElTableColumn width="90">
          <template #default="{ row }">
            <ElButton link type="primary" @click="openTarget(row)">{{
              t('scada.alarmTargetOpen')
            }}</ElButton>
          </template>
        </ElTableColumn>
      </ElTable>
      <ElEmpty v-else :description="t('scada.alarmTargetEmpty')" :image-size="70" />
    </ElDialog>


    <div v-if="total > PAGE_SIZE" class="alarm-pagination">
      <ElPagination
        v-model:current-page="pageNo"
        :total="total"
        :page-size="PAGE_SIZE"
        layout="prev, pager, next"
        background
        @current-change="load"
      />
    </div>
  </div>
</template>

<style scoped>
.alarm-panel {
  display: grid;
  gap: 10px;
}

.alarm-toolbar,
.alarm-filters,
.alarm-stats {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.stat-cell {
  display: grid;
  flex: 1 1 150px;
  gap: 2px;
  padding: 6px 12px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 4px;
  background: var(--el-fill-color-extra-light);
}

.stat-cell small {
  color: var(--el-text-color-secondary);
  font-size: 11px;
}

.stat-cell strong {
  color: var(--el-text-color-primary);
  font-size: 14px;
}

.alarm-charts {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
  gap: 10px;
}

.chart-cell {
  display: grid;
  gap: 4px;
  padding: 8px 6px 0;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 4px;
  background: var(--el-bg-color);
}

.chart-title {
  padding-left: 8px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

.alarm-by-metric {
  border-top: 1px solid var(--el-border-color-lighter);
}

.alarm-count {
  display: flex;
  align-items: center;
}

.alarm-toolbar {
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
}

.alarm-filters {
  flex-wrap: wrap;
  gap: 8px;
}

.alarm-level {
  width: 110px;
}

.alarm-category {
  width: 140px;
}

.alarm-metric {
  width: 200px;
}

.alarm-count {
  gap: 6px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

.alarm-icon {
  width: 14px;
  height: 14px;
  color: var(--el-color-warning);
}

.alarm-level-tag {
  display: inline-block;
  padding: 1px 8px;
  border-radius: 3px;
  font-size: 12px;
}

.alarm-level-tag.is-serious {
  background: var(--el-color-danger-light-9);
  color: var(--el-color-danger);
}

.alarm-level-tag.is-normal {
  background: var(--el-color-warning-light-9);
  color: var(--el-color-warning);
}

.alarm-state {
  font-size: 12px;
}

.alarm-state.is-recovered {
  color: var(--el-text-color-secondary);
}

.alarm-pagination {
  display: flex;
  justify-content: flex-end;
}
</style>
