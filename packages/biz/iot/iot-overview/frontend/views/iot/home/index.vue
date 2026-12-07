<template>
  <el-row
    v-meta="{ parentName: '物联网', name: '物联网概览' }"
    :gutter="16"
    class="mb-4"
  >
    <el-col :span="6">
      <el-card class="stat-card" shadow="never">
        <div class="flex flex-col">
          <div class="flex justify-between items-center mb-1">
            <span class="text-gray-500 text-base font-medium">产品分类</span>
            <Icon icon="ep:menu" class="text-[32px] text-blue-400" />
          </div>
          <span class="text-3xl font-bold text-gray-700">{{ statsData.productCategoryCount }}</span>
          <el-divider class="my-2" />
          <div class="flex justify-between items-center text-gray-400 text-sm">
            <span>产品种类</span>
            <span>{{ Object.keys(statsData.productCountsByCategory).length }}</span>
          </div>
        </div>
      </el-card>
    </el-col>
    <el-col :span="6">
      <el-card class="stat-card" shadow="never">
        <div class="flex flex-col">
          <div class="flex justify-between items-center mb-1">
            <span class="text-gray-500 text-base font-medium">产品数量</span>
            <Icon icon="ep:box" class="text-[32px] text-orange-400" />
          </div>
          <span class="text-3xl font-bold text-gray-700">{{ statsData.productCount }}</span>
          <el-divider class="my-2" />
          <div class="flex justify-between items-center text-gray-400 text-sm">
            <span>今日新增</span>
            <span class="text-green-500">+{{ statsData.productTodayCount }}</span>
          </div>
        </div>
      </el-card>
    </el-col>
    <el-col :span="6">
      <el-card class="stat-card" shadow="never">
        <div class="flex flex-col">
          <div class="flex justify-between items-center mb-1">
            <span class="text-gray-500 text-base font-medium">设备分类</span>
            <Icon icon="ep:files" class="text-[32px] text-purple-400" />
          </div>
          <span class="text-3xl font-bold text-gray-700">{{ statsData.deviceCategoryCount }}</span>
          <el-divider class="my-2" />
          <div class="flex justify-between items-center text-gray-400 text-sm">
            <span>设备种类</span>
            <span>{{ Object.keys(statsData.deviceCountsByCategory).length }}</span>
          </div>
        </div>
      </el-card>
    </el-col>
    <el-col :span="6">
      <el-card class="stat-card" shadow="never">
        <div class="flex flex-col">
          <div class="flex justify-between items-center mb-1">
            <span class="text-gray-500 text-base font-medium">设备数量</span>
            <Icon icon="ep:cpu" class="text-[32px] text-teal-400" />
          </div>
          <span class="text-3xl font-bold text-gray-700">{{ statsData.deviceCount }}</span>
          <el-divider class="my-2" />
          <div class="flex justify-between items-center text-gray-400 text-sm">
            <span>今日新增</span>
            <span class="text-green-500">+{{ statsData.deviceTodayCount }}</span>
          </div>
        </div>
      </el-card>
    </el-col>
  </el-row>

  <el-row :gutter="16" class="mb-4">
    <el-col :span="12">
      <el-card class="chart-card" shadow="never">
        <template #header>
          <span class="text-base font-medium text-gray-600">产品分布</span>
        </template>
        <div ref="productChartRef" class="h-[240px]"></div>
      </el-card>
    </el-col>
    <el-col :span="12">
      <el-card class="chart-card" shadow="never">
        <template #header>
          <span class="text-base font-medium text-gray-600">设备分布</span>
        </template>
        <div ref="deviceChartRef" class="h-[240px]"></div>
      </el-card>
    </el-col>
  </el-row>

  <el-row :gutter="16">
    <el-col :span="16">
      <el-card class="chart-card" shadow="never">
        <template #header>
          <div class="flex justify-between items-center">
            <span class="text-base font-medium text-gray-600">设备数据状态</span>
            <span class="text-sm text-gray-400">共 {{ deviceStatusView.total }} 台</span>
          </div>
        </template>
        <div ref="statusBarRef" class="status-bar"></div>
        <div class="status-legend">
          <div v-for="item in statusCards" :key="item.key" class="status-legend__item">
            <span class="status-legend__dot" :style="{ backgroundColor: item.color }"></span>
            <span class="status-legend__label">{{ item.label }}</span>
            <span class="status-legend__value">{{ statusCountOf(item.key) }}</span>
            <span class="status-legend__pct">{{ statusPercentOf(item.key) }}%</span>
          </div>
        </div>
      </el-card>
    </el-col>
    <el-col :span="8">
      <el-card class="chart-card" shadow="never">
        <template #header>
          <span class="text-base font-medium text-gray-600">设备告警概况</span>
        </template>
        <div class="alarm-summary">
          <div class="alarm-summary__headline">
            <div class="alarm-summary__metric">
              <span class="alarm-summary__num alarm-summary__num--danger">{{ alarmView.activeCount }}</span>
              <span class="alarm-summary__metric-label">活跃告警 / 条</span>
            </div>
            <div class="alarm-summary__metric">
              <span class="alarm-summary__num">{{ alarmView.deviceCount }}</span>
              <span class="alarm-summary__metric-label">涉及设备 / 台</span>
            </div>
          </div>
          <el-divider class="my-2" />
          <div class="text-sm text-gray-400 mb-2">按告警级别</div>
          <div v-if="alarmLevelRows.length === 0" class="text-sm text-gray-400">暂无活跃告警</div>
          <div v-for="row in alarmLevelRows" :key="row.level" class="alarm-level-row">
            <span class="alarm-level-row__level" :style="{ backgroundColor: row.color }"></span>
            <span class="alarm-level-row__name">{{ row.label }}</span>
            <span class="alarm-level-row__num">{{ row.count }}</span>
          </div>
        </div>
      </el-card>
    </el-col>
  </el-row>
</template>

<script setup lang="ts" name="Index">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import * as echarts from 'echarts/core'
import {
  GridComponent,
  LegendComponent,
  TitleComponent,
  ToolboxComponent,
  TooltipComponent,
} from 'echarts/components'
import { BarChart, PieChart } from 'echarts/charts'
import { LabelLayout, UniversalTransition } from 'echarts/features'
import { CanvasRenderer } from 'echarts/renderers'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import {
  StatisticsService,
  type DeviceStatusCountView,
  type HomeDashboardView,
} from '../../../../shared/index.ts'

/** IoT 首页 */
defineOptions({ name: 'IoTHome' })

echarts.use([
  TooltipComponent,
  LegendComponent,
  PieChart,
  CanvasRenderer,
  LabelLayout,
  TitleComponent,
  ToolboxComponent,
  GridComponent,
  UniversalTransition,
  BarChart,
])

const statisticsService = useService(StatisticsService)

const productChartRef = ref()
const deviceChartRef = ref()
const statusBarRef = ref()

/** 五态配色：正常绿、告警/异常按严重度递增，未启用采集用中性灰。 */
const statusCards = [
  { key: 'state0', label: '未启用采集', color: '#C0C4CC' },
  { key: 'state1', label: '正常', color: '#67C23A' },
  { key: 'state2', label: '真离线', color: '#E6A23C' },
  { key: 'state3', label: '心跳丢失', color: '#F56C6C' },
  { key: 'state4', label: '数据异常', color: '#909399' },
] as const

/**
 * 告警级别口径与告警记录页 / `iot-alert` 的 `ALERT_LEVELS` 一致：
 * 1 = 提示 INFO、3 = 警告 WARN、5 = 错误 ERROR（**不是** 1/2/3 级）。
 * biz 包之间不许互相依赖，这里按同一份字典内联一份；颜色也和告警页的
 * `alarmLevelTagType` 对齐（INFO 蓝 / WARN 橙 / ERROR 红）。
 */
const alarmLevelMeta: Record<string, { label: string; color: string; order: number }> = {
  '1': { label: '提示 INFO', color: '#409EFF', order: 1 },
  '3': { label: '警告 WARN', color: '#E6A23C', order: 2 },
  '5': { label: '错误 ERROR', color: '#F56C6C', order: 3 },
}

/** 历史脏值（NORMAL/WARN/ERROR/HI…）归一到字典值，与 iot-alert 的 normalizeAlertLevel 同口径。 */
function normalizeAlarmLevel(level: unknown): string {
  if (level === 1 || level === 3 || level === 5) return String(level)
  const key = String(level ?? '').toUpperCase()
  if (key === '1' || key === 'INFO' || key === 'NORMAL') return '1'
  if (['3', 'WARN', 'WARNING', 'ALARM', 'HI', 'LO'].includes(key)) return '3'
  if (['5', 'ERROR', 'SERIOUS', 'CRITICAL', 'FATAL', 'HIHI', 'LOLO'].includes(key)) return '5'
  return '1'
}

const statsData = ref<HomeDashboardView>({
  productCategoryCount: 0,
  productCount: 0,
  deviceCategoryCount: 0,
  deviceCount: 0,
  productTodayCount: 0,
  deviceTodayCount: 0,
  productCountsByCategory: {},
  deviceCountsByCategory: {},
  deviceStatus: { total: '0', state0: '0', state1: '0', state2: '0', state3: '0', state4: '0' },
  alarm: { activeCount: 0, deviceCount: 0, countsByLevel: {} },
})

const deviceStatusView = computed(() => statsData.value.deviceStatus)
const alarmView = computed(() => statsData.value.alarm)

const alarmLevelRows = computed(() => {
  // 后端按原文分组；这里先归一到 1/3/5 再合并，历史 NORMAL/WARN/ERROR 不会各占一行。
  const merged: Record<string, number> = {}
  for (const [level, count] of Object.entries(statsData.value.alarm.countsByLevel)) {
    const key = normalizeAlarmLevel(level)
    merged[key] = (merged[key] ?? 0) + count
  }
  return Object.entries(merged)
    .map(([level, count]) => ({
      level,
      count,
      label: alarmLevelMeta[level]?.label ?? level,
      color: alarmLevelMeta[level]?.color ?? '#909399',
      order: alarmLevelMeta[level]?.order ?? 99,
    }))
    .sort((a, b) => a.order - b.order)
})

function statusCountOf(key: string) {
  return Number(deviceStatusView.value[key as keyof DeviceStatusCountView] ?? 0)
}

function statusPercentOf(key: string) {
  const total = Number(deviceStatusView.value.total ?? 0)
  return total > 0 ? Math.round((statusCountOf(key) / total) * 100) : 0
}

function chartOf(element: HTMLElement | undefined) {
  if (element === undefined) return undefined
  return echarts.getInstanceByDom(element) ?? echarts.init(element)
}

const getStats = async () => {
  statsData.value = await statisticsService.getDashboard()
  renderCharts()
}

function renderPie(element: HTMLElement | undefined, counts: Readonly<Record<string, number>>) {
  const chart = chartOf(element)
  if (chart === undefined) return
  chart.setOption({
    tooltip: { trigger: 'item' },
    legend: { top: '5%', right: '10%', orient: 'vertical', icon: 'circle' },
    series: [{
      type: 'pie',
      radius: ['50%', '80%'],
      avoidLabelOverlap: false,
      center: ['35%', '55%'],
      label: { show: false },
      labelLine: { show: false },
      data: Object.entries(counts).map(([name, value]) => ({ name, value })),
    }],
  }, true)
}

/**
 * 设备数据状态：一条横向堆叠条按比例分色，替代原来 5 个各自为政的环形表盘。
 * 每态一段、宽度按数量占比；数值与百分比在下方图例里给精确值。
 */
function renderStatusBar(element: HTMLElement | undefined) {
  const chart = chartOf(element)
  if (chart === undefined) return
  const total = Number(statsData.value.deviceStatus.total ?? 0)
  chart.setOption({
    grid: { left: 0, right: 0, top: 12, bottom: 12, containLabel: false },
    xAxis: { type: 'value', max: total || 1, show: false },
    yAxis: { type: 'category', data: ['设备'], show: false },
    tooltip: {
      trigger: 'item',
      formatter: (params: { seriesName: string; value: number }) =>
        `${params.seriesName}：${params.value} 台`,
    },
    series: statusCards.map((item) => ({
      name: item.label,
      type: 'bar',
      stack: 'status',
      barWidth: 28,
      itemStyle: { color: item.color },
      emphasis: { focus: 'series' },
      data: [statusCountOf(item.key)],
    })),
  }, true)
}

const renderCharts = () => {
  renderPie(productChartRef.value, statsData.value.productCountsByCategory)
  renderPie(deviceChartRef.value, statsData.value.deviceCountsByCategory)
  renderStatusBar(statusBarRef.value)
}

onMounted(() => {
  void getStats()
})

onBeforeUnmount(() => {
  for (const element of [productChartRef.value, deviceChartRef.value, statusBarRef.value]) {
    if (element instanceof HTMLElement) echarts.getInstanceByDom(element)?.dispose()
  }
})
</script>

<style lang="scss" scoped>
.status-bar {
  height: 72px;
}

.status-legend {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 8px;
  margin-top: 8px;

  &__item {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    padding: 8px 4px;
    background: var(--el-fill-color-lighter);
    border-radius: 4px;
    font-size: 13px;
  }

  &__dot {
    width: 10px;
    height: 10px;
    border-radius: 2px;
    flex: none;
    align-self: flex-start;
  }

  &__label {
    color: var(--el-text-color-regular);
    white-space: nowrap;
  }

  &__value {
    color: var(--el-text-color-primary);
    font-size: 18px;
    font-weight: 600;
    line-height: 1;
  }

  &__pct {
    color: var(--el-text-color-secondary);
    font-size: 12px;
  }
}

.alarm-summary {
  &__headline {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }

  &__metric {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 4px;
    padding: 10px 4px;
    background: var(--el-fill-color-lighter);
    border-radius: 4px;
  }

  &__metric-label {
    color: var(--el-text-color-secondary);
    font-size: 12px;
    white-space: nowrap;
  }

  &__num {
    color: var(--el-text-color-primary);
    font-size: 28px;
    font-weight: 700;
    line-height: 1;

    &--danger {
      color: var(--el-color-danger);
    }
  }
}

.alarm-level-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 0;
  font-size: 13px;

  &__level {
    width: 10px;
    height: 10px;
    border-radius: 2px;
    flex: none;
  }

  &__name {
    flex: 1;
    color: var(--el-text-color-regular);
  }

  &__num {
    color: var(--el-text-color-primary);
    font-weight: 600;
  }
}
</style>
