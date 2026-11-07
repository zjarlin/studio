<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import {
  Clock,
  Download,
  Refresh,
  RefreshLeft,
  RefreshRight,
  Timer,
  VideoPause,
  VideoPlay
} from '@element-plus/icons-vue'
import request from '../../host/request'
import { useI18n } from '../../host/i18n'
import type { ScadaResource } from '../../workspace/desktop'
import {
  buildSeriesMap,
  combinedValueDomain,
  cursorPoint,
  downsample,
  formatTime,
  linePath,
  lineStyleDash,
  LINE_STYLES,
  nextFrame,
  playbackInterval,
  playbackTimeline,
  pointAlarmLines,
  pointEngineeringDomain,
  pointVariables,
  resolveValueDomain,
  seriesColor,
  seriesKeys,
  statistics,
  timeDomain,
  toCsv,
  toWideCsv,
  type TrendObservation
} from './trend.mjs'
import {
  buildPairs,
  MARKER_SHAPES,
  markerSymbol,
  nearestMarkers,
  scale,
  xyDomain,
  xyPath
} from '../xy-scatter/xy-scatter.mjs'

const props = defineProps<{
  deviceId: string
  refreshToken: string | number
  /** 项目位号：把位号量程与报警限贴回对应的设备点位曲线。 */
  assets?: ScadaResource[]
}>()

const { t } = useI18n()

const WIDTH = 960
const HEIGHT = 320
const MAX_POINTS = 600
const RANGE_OPTIONS = [
  { value: 15, label: '近 15 分钟' },
  { value: 60, label: '近 1 小时' },
  { value: 240, label: '近 6 小时' },
  { value: 1440, label: '近 24 小时' },
  { value: 'custom', label: '自定义时间段' }
]
const SPEEDS = [1, 2, 4, 8]
const BUCKET_OPTIONS = [
  { value: 1, label: '1 分钟' },
  { value: 5, label: '5 分钟' },
  { value: 15, label: '15 分钟' },
  { value: 60, label: '1 小时' }
]

interface ServerStatistic {
  key: string
  count: number
  min: number | null
  max: number | null
  average: number | null
  firstAt?: string | null
  lastAt?: string | null
}

interface BucketRow {
  key: string
  bucketAt: number
  count: number
  min: number | null
  max: number | null
  average: number | null
}

interface ObservationWithProperty extends TrendObservation {
  sample: { key: string; value: unknown; quality?: string; propertyId?: string }
}

const observations = ref<TrendObservation[]>([])
const serverStats = ref<ServerStatistic[]>([])
const buckets = ref<BucketRow[]>([])
type ViewMode = 'chart' | 'table' | 'xy'
const viewMode = ref<ViewMode>('chart')
// XY 曲线（白皮书 §5.7.1）：纵轴取第二属性，支持标记图形与近端标记。
const xyMarkerShape = ref('circle')
const xyNearestCount = ref(3)
const xyDashed = ref(false)
const bucketMinutes = ref(1)
const bucketsLoading = ref(false)
const selectedKeys = ref<string[]>([])
const rangeMinutes = ref<string | number>(60)
const customRange = ref<[Date, Date] | null>(null)
const loading = ref(false)
const error = ref('')
const lineStyle = ref('solid')
const manualMin = ref<string>('')
const manualMax = ref<string>('')
const cursorT = ref<number | null>(null)

const playing = ref(false)
const speed = ref(1)
const frameIndex = ref(0)
let playTimer: ReturnType<typeof setTimeout> | undefined

const keys = computed(() => seriesKeys(observations.value))
const activeKeys = computed(() => selectedKeys.value.filter((key) => keys.value.includes(key)))
const seriesMap = computed(() => buildSeriesMap(observations.value, activeKeys.value))
// 叠加模式下所有曲线共享时间域与数值域，才能直接比较不同属性。
const allPoints = computed(() => Object.values(seriesMap.value).flat())
const domain = computed(() => timeDomain(allPoints.value))
const manualRange = computed(() => {
  const min = manualMin.value.trim() === '' ? null : Number(manualMin.value)
  const max = manualMax.value.trim() === '' ? null : Number(manualMax.value)
  if (min === null || max === null) return null
  return { min, max }
})
const autoValues = computed(() => combinedValueDomain(seriesMap.value))
// 点位 → 位号投影：曲线 key 就是设备点位标识，据此拿到位号的量程与报警限。
const pointIndex = computed(() => pointVariables(props.assets))
const engineeringValues = computed(() =>
  pointEngineeringDomain(activeKeys.value, pointIndex.value, props.deviceId, autoValues.value)
)
// 手动量程优先于位号量程：手动是操作者当场指定的，位号量程只是默认视图。
const values = computed(() =>
  resolveValueDomain(engineeringValues.value, manualRange.value, autoValues.value)
)
// 报警限阈值线：只画绑定了位号且位号配了限值的曲线。
const alarmLines = computed(() =>
  pointAlarmLines(activeKeys.value, pointIndex.value, props.deviceId).map((line) => ({
    ...line,
    y: 8 + (1 - (line.value - values.value.min) / (values.value.max - values.value.min || 1)) * (HEIGHT - 16)
  }))
)
const timeline = computed(() =>
  playbackTimeline(
    domain.value,
    Math.max(1000, Math.round((domain.value.to - domain.value.from) / 240))
  )
)
const dashArray = computed(() => lineStyleDash(lineStyle.value).join(' '))
const curves = computed(() =>
  activeKeys.value.map((key, index) => ({
    key,
    color: seriesColor(index),
    dash: dashArray.value,
    path: linePath(downsample(seriesMap.value[key] ?? [], MAX_POINTS), {
      domain: domain.value,
      values: values.value,
      width: WIDTH,
      height: HEIGHT
    }),
    stats: statistics(seriesMap.value[key] ?? [])
  }))
)
const primaryPoints = computed(() => seriesMap.value[activeKeys.value[0]] ?? [])
// 窗口统计优先使用后端权威聚合（覆盖整段区间，不受前端取数上限影响）；后端无数据时回退前端计算。
const clientStats = computed(() => statistics(primaryPoints.value))
const primaryServerStat = computed(() =>
  serverStats.value.find((item) => item.key === activeKeys.value[0])
)
const stats = computed(() => {
  const server = primaryServerStat.value
  if (server && server.count > 0) {
    return {
      count: server.count,
      min: server.min,
      max: server.max,
      average: server.average,
      last: clientStats.value.last
    }
  }
  return clientStats.value
})
const statsSource = computed(() =>
  primaryServerStat.value && primaryServerStat.value.count > 0 ? 'server' : 'client'
)
const cursor = computed(() => cursorPoint(primaryPoints.value, cursorT.value ?? domain.value.to))

function cursorAt(key: string) {
  const point = cursorPoint(seriesMap.value[key] ?? [], cursorT.value ?? domain.value.to)
  return point ? point.v : null
}
// 分桶报表需要点位的稳定标识：取当前首个属性的 propertyId。
const primaryPropertyId = computed(() => {
  const key = activeKeys.value[0]
  if (!key) return ''
  const found = (observations.value as ObservationWithProperty[]).find(
    (item) => item?.sample?.key === key && item?.sample?.propertyId
  )
  return found?.sample?.propertyId ? String(found.sample.propertyId) : ''
})
const bucketRows = computed(() =>
  buckets.value.map((row) => ({ ...row, bucketLabel: stamp(row.bucketAt) }))
)
// XY 曲线：X 取首个属性，Y 取第二个属性，按采样时刻配对。
const xyPairs = computed(() => {
  const [xKey, yKey] = activeKeys.value
  if (!xKey || !yKey) return []
  return buildPairs(seriesMap.value[xKey] ?? [], seriesMap.value[yKey] ?? [])
})
const xyX = computed(() => xyDomain(xyPairs.value, 'x'))
const xyY = computed(() => xyDomain(xyPairs.value, 'y'))
const xyD = computed(() =>
  xyPath(xyPairs.value, {
    xDomain: xyX.value,
    yDomain: xyY.value,
    width: WIDTH,
    height: HEIGHT,
    pad: 24,
    dashed: xyDashed.value
  })
)
interface MarkerShape {
  type: string
  cx?: number
  cy?: number
  r?: number
  x?: number
  y?: number
  width?: number
  height?: number
  points?: string
}

const xyMarkers = computed(() =>
  nearestMarkers(xyPairs.value, null, xyNearestCount.value).map((pair) => ({
    pair,
    symbol: markerSymbol(
      xyMarkerShape.value,
      scale(pair.x, xyX.value, WIDTH, 24),
      scale(pair.y, xyY.value, HEIGHT, 24),
      3.5
    ) as MarkerShape
  }))
)
const gridLines = computed(() => [0, 0.25, 0.5, 0.75, 1])
const playhead = computed(() => (timeline.value.length ? timeline.value[frameIndex.value] : null))
const progress = computed(() =>
  timeline.value.length > 1 ? frameIndex.value / (timeline.value.length - 1) : 0
)

const cursorX = computed(() => {
  if (!cursor.value) return null
  const span = domain.value.to - domain.value.from || 1
  return ((cursor.value.t - domain.value.from) / span) * WIDTH
})

const playheadX = computed(() => {
  if (playhead.value === null) return null
  const span = domain.value.to - domain.value.from || 1
  return ((playhead.value - domain.value.from) / span) * WIDTH
})

// 纵轴量程来源：说明当前是手动、位号量程还是按数据自动缩放，避免误读。
const rangeSource = computed(() => {
  if (manualRange.value) return 'scada.trendRangeManual'
  const engineering = pointEngineeringDomain(activeKeys.value, pointIndex.value, props.deviceId, autoValues.value)
  return engineering !== autoValues.value ? 'scada.trendRangeEngineering' : ''
})

function stamp(ms: number) {
  const date = new Date(ms)
  if (!Number.isFinite(date.getTime())) return '—'
  const pad = (value: number) => String(value).padStart(2, '0')
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}`
  )
}

async function loadBuckets(from: Date, to: Date) {
  const propertyId = primaryPropertyId.value
  if (!propertyId) {
    buckets.value = []
    return
  }
  bucketsLoading.value = true
  try {
    const result = await request.get<BucketRow[]>({
      url:
        `/iot/device/assembly/statistics/buckets?id=${encodeURIComponent(props.deviceId)}` +
        `&propertyId=${encodeURIComponent(propertyId)}` +
        `&from=${encodeURIComponent(from.toISOString())}` +
        `&to=${encodeURIComponent(to.toISOString())}` +
        `&bucketMillis=${bucketMinutes.value * 60_000}`
    })
    buckets.value = Array.isArray(result) ? result : []
  } catch {
    buckets.value = []
  } finally {
    bucketsLoading.value = false
  }
}

async function load() {
  if (!props.deviceId) return
  loading.value = true
  error.value = ''
  let from: Date
  let to: Date
  if (rangeMinutes.value === 'custom') {
    if (!customRange.value) return
    ;[from, to] = customRange.value
  } else {
    to = new Date()
    from = new Date(to.getTime() - Number(rangeMinutes.value) * 60_000)
  }
  try {
    const windowQuery =
      `from=${encodeURIComponent(from.toISOString())}` +
      `&to=${encodeURIComponent(to.toISOString())}`
    const [result, statsResult] = await Promise.all([
      request.get<TrendObservation[]>({
        url: `/iot/device/assembly/history?id=${encodeURIComponent(props.deviceId)}&${windowQuery}&limit=1000`
      }),
      request
        .get<ServerStatistic[]>({
          url: `/iot/device/assembly/statistics?id=${encodeURIComponent(props.deviceId)}&${windowQuery}`
        })
        .catch(() => [])
    ])
    observations.value = Array.isArray(result) ? result : []
    serverStats.value = Array.isArray(statsResult) ? statsResult : []
    // 保留仍然存在的选择；否则默认选中首个属性。
    const valid = selectedKeys.value.filter((key) => keys.value.includes(key))
    selectedKeys.value = valid.length ? valid : keys.value.slice(0, 1)
    await loadBuckets(from, to)
    stop()
  } catch (failure) {
    error.value = failure instanceof Error ? failure.message : String(failure)
    observations.value = []
  } finally {
    loading.value = false
  }
}

function stop() {
  playing.value = false
  if (playTimer) {
    clearTimeout(playTimer)
    playTimer = undefined
  }
}

function tick() {
  const next = nextFrame(frameIndex.value, timeline.value.length, 1)
  frameIndex.value = next.index
  cursorT.value = timeline.value[next.index] ?? domain.value.to
  if (next.ended) {
    stop()
    return
  }
  playTimer = setTimeout(tick, playbackInterval(speed.value))
}

function play() {
  if (!timeline.value.length) return
  if (frameIndex.value >= timeline.value.length - 1) frameIndex.value = 0
  playing.value = true
  cursorT.value = timeline.value[frameIndex.value]
  playTimer = setTimeout(tick, playbackInterval(speed.value))
}

function togglePlay() {
  if (playing.value) {
    stop()
  } else {
    play()
  }
}

function step(direction: number) {
  stop()
  const next = nextFrame(frameIndex.value, timeline.value.length, direction)
  frameIndex.value = next.index
  cursorT.value = timeline.value[next.index] ?? domain.value.to
}

function onCustomRange(value: unknown) {
  const range = value as [Date, Date] | null
  customRange.value = range
  if (range && range[0] && range[1]) load()
}

function onSpeed(value: unknown) {
  speed.value = Number(value)
  if (playing.value) {
    if (playTimer) clearTimeout(playTimer)
    playTimer = setTimeout(tick, playbackInterval(speed.value))
  }
}

function onMove(event: MouseEvent) {
  if (playing.value || !allPoints.value.length) return
  const target = event.currentTarget as SVGSVGElement
  const rect = target.getBoundingClientRect()
  const ratio = (event.clientX - rect.left) / (rect.width || 1)
  const clamped = Math.min(Math.max(ratio, 0), 1)
  cursorT.value = domain.value.from + clamped * (domain.value.to - domain.value.from)
}

function exportCsv() {
  if (!activeKeys.value.length) return
  const csv =
    activeKeys.value.length === 1
      ? toCsv(primaryPoints.value, activeKeys.value[0])
      : toWideCsv(observations.value, activeKeys.value)
  const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const label = activeKeys.value.length === 1 ? activeKeys.value[0] : 'trend'
  link.href = url
  link.download = `${props.deviceId}-${label}-${stamp}.csv`
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

function display(value: unknown) {
  if (value === null || value === undefined) return '—'
  if (typeof value === 'number') return String(value)
  return String(value)
}

watch(() => [props.deviceId, props.refreshToken], load, { immediate: true })
watch(rangeMinutes, load)
watch(bucketMinutes, () => {
  if (buckets.value.length) reloadBuckets()
})
watch(activeKeys, () => {
  if (viewMode.value === 'table') reloadBuckets()
})

function reloadBuckets() {
  let from: Date
  let to: Date
  if (rangeMinutes.value === 'custom') {
    if (!customRange.value) return
    ;[from, to] = customRange.value
  } else {
    to = new Date()
    from = new Date(to.getTime() - Number(rangeMinutes.value) * 60_000)
  }
  void loadBuckets(from, to)
}
onBeforeUnmount(stop)

defineExpose({ reload: load })
</script>

<template>
  <div class="trend-panel">
    <div class="trend-toolbar">
      <div class="trend-controls">
        <ElSelect
          v-model="selectedKeys"
          multiple
          collapse-tags
          collapse-tags-tooltip
          size="small"
          class="trend-select"
          placeholder="属性（可多选）"
        >
          <ElOption v-for="key in keys" :key="key" :label="key" :value="key" />
        </ElSelect>
        <ElSelect v-model="rangeMinutes" size="small" class="trend-range">
          <ElOption
            v-for="option in RANGE_OPTIONS"
            :key="option.value"
            :label="option.label"
            :value="option.value"
          />
        </ElSelect>
        <ElDatePicker
          v-if="rangeMinutes === 'custom'"
          size="small"
          type="datetimerange"
          class="trend-custom-range"
          :model-value="customRange"
          start-placeholder="开始"
          end-placeholder="结束"
          @update:model-value="onCustomRange"
        />
        <ElSelect v-model="lineStyle" size="small" class="trend-style">
          <ElOption
            v-for="style in LINE_STYLES"
            :key="style.value"
            :label="style.label"
            :value="style.value"
          />
        </ElSelect>
        <ElInput
          v-model="manualMin"
          size="small"
          class="trend-range-input"
          placeholder="量程下限"
          aria-label="量程下限"
        />
        <ElInput
          v-model="manualMax"
          size="small"
          class="trend-range-input"
          placeholder="量程上限"
          aria-label="量程上限"
        />
        <ElButton
          :icon="Refresh"
          size="small"
          :loading="loading"
          :aria-label="t('scada.refresh')"
          @click="load"
        />
        <ElButton
          :icon="Download"
          size="small"
          :disabled="!activeKeys.length"
          :aria-label="t('scada.trendExport')"
          @click="exportCsv"
        >
          {{ t('scada.trendExport') }}
        </ElButton>
      </div>
      <div class="trend-view-controls">
        <ElRadioGroup v-model="viewMode" size="small">
          <ElRadioButton value="chart">{{ t('scada.trendChartView') }}</ElRadioButton>
          <ElRadioButton value="table">{{ t('scada.trendTableView') }}</ElRadioButton>
          <ElRadioButton value="xy">{{ t('scada.xyView') }}</ElRadioButton>
        </ElRadioGroup>
        <template v-if="viewMode === 'xy'">
          <ElSelect v-model="xyMarkerShape" size="small" class="trend-style">
            <ElOption
              v-for="shape in MARKER_SHAPES"
              :key="shape.value"
              :label="shape.label"
              :value="shape.value"
            />
          </ElSelect>
          <ElInputNumber v-model="xyNearestCount" size="small" :min="0" :max="20" />
          <ElCheckbox v-model="xyDashed">{{ t('scada.xyDashed') }}</ElCheckbox>
        </template>
        <ElSelect
          v-if="viewMode === 'table'"
          v-model="bucketMinutes"
          size="small"
          class="trend-bucket"
        >
          <ElOption
            v-for="option in BUCKET_OPTIONS"
            :key="option.value"
            :label="option.label"
            :value="option.value"
          />
        </ElSelect>
      </div>
      <div class="playback-controls">
        <ElButton
          :icon="RefreshLeft"
          size="small"
          :disabled="!timeline.length"
          :aria-label="t('scada.replayPrev')"
          @click="step(-1)"
        />
        <ElButton
          :icon="playing ? VideoPause : VideoPlay"
          size="small"
          type="primary"
          :disabled="!timeline.length"
          :aria-label="playing ? t('scada.replayPause') : t('scada.replayPlay')"
          @click="togglePlay"
        />
        <ElButton
          :icon="RefreshRight"
          size="small"
          :disabled="!timeline.length"
          :aria-label="t('scada.replayNext')"
          @click="step(1)"
        />
        <ElSelect
          :model-value="speed"
          size="small"
          class="trend-speed"
          @update:model-value="onSpeed"
        >
          <ElOption v-for="value in SPEEDS" :key="value" :label="`${value}×`" :value="value" />
        </ElSelect>
      </div>
    </div>

    <ElAlert v-if="error" :title="error" type="error" :closable="false" show-icon />

    <div v-if="!keys.length && !loading" class="trend-empty">
      <ElEmpty :description="t('scada.noTrend')" :image-size="90" />
    </div>

    <template v-else>
      <div v-if="viewMode === 'chart'" class="trend-readout">
        <span class="readout-item">
          <Clock class="readout-icon" />
          {{ t('scada.replayCursor') }}
          <strong class="mono">{{ cursor ? formatTime(cursor.t, true) : '—' }}</strong>
        </span>
        <span v-for="curve in curves" :key="`readout-${curve.key}`" class="readout-item">
          <i class="readout-swatch" :style="{ background: curve.color }" />
          {{ curve.key }}
          <strong class="mono">{{ display(cursorAt(curve.key)) }}</strong>
        </span>
        <span v-if="playhead !== null" class="readout-item is-playback">
          <Timer class="readout-icon" />
          {{ t('scada.replayPosition') }}
          <strong class="mono">{{ formatTime(playhead, true) }}</strong>
        </span>
      </div>

      <div v-if="viewMode === 'chart'" class="trend-stats">
        <span class="stat-cell">
          <small>{{ t('scada.trendMin') }}</small>
          <strong class="mono">{{ stats.min === null ? '—' : stats.min.toFixed(2) }}</strong>
        </span>
        <span class="stat-cell">
          <small>{{ t('scada.trendMax') }}</small>
          <strong class="mono">{{ stats.max === null ? '—' : stats.max.toFixed(2) }}</strong>
        </span>
        <span class="stat-cell">
          <small>{{ t('scada.trendAverage') }}</small>
          <strong class="mono">{{
            stats.average === null ? '—' : stats.average.toFixed(2)
          }}</strong>
        </span>
        <span class="stat-cell">
          <small>{{ t('scada.trendCount') }}</small>
          <strong class="mono">{{ stats.count }}</strong>
        </span>
        <span class="stat-cell is-source">
          <small>{{ t('scada.trendSource') }}</small>
          <strong class="mono">{{
            statsSource === 'server' ? t('scada.trendSourceServer') : t('scada.trendSourceClient')
          }}</strong>
        </span>
      </div>

      <div v-if="viewMode === 'chart'" class="trend-canvas">
        <svg
          :viewBox="`0 0 ${WIDTH} ${HEIGHT}`"
          preserveAspectRatio="none"
          role="img"
          :aria-label="t('scada.trend')"
          @mousemove="onMove"
          @mouseleave="cursorT = null"
        >
          <line
            v-for="line in gridLines"
            :key="`grid-${line}`"
            :x1="0"
            :x2="WIDTH"
            :y1="line * HEIGHT"
            :y2="line * HEIGHT"
            class="trend-grid"
          />
          <path
            v-for="curve in curves"
            :key="`line-${curve.key}`"
            :d="curve.path"
            class="trend-line"
            :style="{ stroke: curve.color }"
            :stroke-dasharray="curve.dash || undefined"
          />
          <template v-for="line in alarmLines" :key="`alarm-${line.key}-${line.label}`">
            <line :x1="0" :x2="WIDTH" :y1="line.y" :y2="line.y" class="trend-alarm" />
            <text :x="4" :y="Math.max(10, line.y - 2)" class="trend-alarm-label">
              {{ line.variable }} · {{ line.label }} {{ line.value }}
            </text>
          </template>
          <line
            v-if="cursorX !== null"
            :x1="cursorX"
            :x2="cursorX"
            :y1="0"
            :y2="HEIGHT"
            class="trend-cursor"
          />
          <line
            v-if="playheadX !== null"
            :x1="playheadX"
            :x2="playheadX"
            :y1="0"
            :y2="HEIGHT"
            class="trend-playhead"
          />
          <template v-for="curve in curves" :key="`pt-${curve.key}`">
            <circle
              v-if="cursorAt(curve.key) !== null"
              :cx="cursorX ?? 0"
              :cy="
                8 +
                (1 - (cursorAt(curve.key)! - values.min) / (values.max - values.min || 1)) *
                  (HEIGHT - 16)
              "
              r="3.5"
              class="trend-point"
              :style="{ fill: curve.color }"
            />
          </template>
        </svg>
      </div>

      <div v-if="curves.length > 1" class="trend-legend">
        <span v-for="curve in curves" :key="`legend-${curve.key}`" class="legend-item">
          <i class="legend-swatch" :style="{ background: curve.color }" />
          {{ curve.key }}
        </span>
      </div>

      <div v-if="viewMode === 'chart'" class="trend-axis mono">
        <span>{{ formatTime(domain.from) }}</span>
        <span>{{ values.min.toFixed(2) }} ~ {{ values.max.toFixed(2) }}</span>
        <span v-if="rangeSource" class="trend-range-source">{{ t(rangeSource) }}</span>
        <span>{{ formatTime(domain.to) }}</span>
      </div>

      <div v-if="viewMode === 'chart' && playhead !== null" class="replay-bar">
        <div class="replay-track">
          <div class="replay-progress" :style="{ width: `${progress * 100}%` }" />
        </div>
        <span class="replay-count mono">{{ frameIndex + 1 }} / {{ timeline.length }}</span>
      </div>
      <div v-if="viewMode === 'xy'" class="xy-chart">
        <ElAlert
          v-if="activeKeys.length < 2"
          :title="t('scada.xyNeedTwo')"
          type="info"
          :closable="false"
          show-icon
        />
        <template v-else>
          <div class="trend-readout">
            <span class="readout-item"
              >{{ t('scada.xyAxisX') }} <strong class="mono">{{ activeKeys[0] }}</strong></span
            >
            <span class="readout-item"
              >{{ t('scada.xyAxisY') }} <strong class="mono">{{ activeKeys[1] }}</strong></span
            >
            <span class="readout-item"
              >{{ t('scada.xyPoints') }} <strong class="mono">{{ xyPairs.length }}</strong></span
            >
          </div>
          <div class="trend-canvas">
            <svg
              :viewBox="`0 0 ${WIDTH} ${HEIGHT}`"
              preserveAspectRatio="none"
              role="img"
              :aria-label="t('scada.xyView')"
            >
              <line
                v-for="line in gridLines"
                :key="`xy-grid-${line}`"
                :x1="0"
                :x2="WIDTH"
                :y1="line * HEIGHT"
                :y2="line * HEIGHT"
                class="trend-grid"
              />
              <path :d="xyD" class="trend-line" />
              <template v-for="marker in xyMarkers" :key="`xy-mk-${marker.pair.t}`">
                <circle
                  v-if="marker.symbol.type === 'circle'"
                  :cx="marker.symbol.cx"
                  :cy="marker.symbol.cy"
                  :r="marker.symbol.r"
                  class="xy-marker is-nearest"
                />
                <rect
                  v-else-if="marker.symbol.type === 'rect'"
                  :x="marker.symbol.x"
                  :y="marker.symbol.y"
                  :width="marker.symbol.width"
                  :height="marker.symbol.height"
                  class="xy-marker is-nearest"
                />
                <polygon v-else :points="marker.symbol.points" class="xy-marker is-nearest" />
              </template>
            </svg>
          </div>
          <div class="trend-axis mono">
            <span>{{ xyX.min.toFixed(2) }} ~ {{ xyX.max.toFixed(2) }}</span>
            <span>{{ t('scada.xyNearest') }} {{ xyMarkers.length }}</span>
            <span>{{ xyY.min.toFixed(2) }} ~ {{ xyY.max.toFixed(2) }}</span>
          </div>
        </template>
      </div>

      <div v-if="viewMode === 'table'" v-loading="bucketsLoading" class="trend-table-wrap">
        <ElTable v-if="bucketRows.length" :data="bucketRows" class="trend-table" size="small">
          <ElTableColumn prop="bucketLabel" :label="t('scada.trendBucketTime')" min-width="150" />
          <ElTableColumn prop="key" :label="t('scada.property')" min-width="120" />
          <ElTableColumn :label="t('scada.trendMin')" width="110">
            <template #default="{ row }">{{
              row.min === null ? '—' : row.min.toFixed(2)
            }}</template>
          </ElTableColumn>
          <ElTableColumn :label="t('scada.trendMax')" width="110">
            <template #default="{ row }">{{
              row.max === null ? '—' : row.max.toFixed(2)
            }}</template>
          </ElTableColumn>
          <ElTableColumn :label="t('scada.trendAverage')" width="110">
            <template #default="{ row }">{{
              row.average === null ? '—' : row.average.toFixed(2)
            }}</template>
          </ElTableColumn>
          <ElTableColumn prop="count" :label="t('scada.trendCount')" width="100" />
        </ElTable>
        <ElEmpty v-else :description="t('scada.trendNoBuckets')" :image-size="90" />
      </div>
    </template>
  </div>
</template>

<style scoped>
.trend-panel {
  display: grid;
  gap: 10px;
}

.trend-toolbar,
.trend-controls,
.playback-controls,
.trend-view-controls,
.trend-readout,
.trend-axis {
  display: flex;
  align-items: center;
}

.trend-toolbar {
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
}

.trend-controls,
.playback-controls {
  gap: 6px;
}

.trend-select {
  width: 190px;
}

.trend-range {
  width: 130px;
}

.trend-custom-range {
  width: 360px;
}

.trend-style {
  width: 96px;
}

.trend-bucket {
  width: 110px;
}

.trend-table-wrap {
  min-height: 240px;
}

.trend-range-input {
  width: 104px;
}

.trend-speed {
  width: 84px;
}

.trend-readout {
  flex-wrap: wrap;
  gap: 16px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

.readout-item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.readout-item strong {
  color: var(--el-text-color-primary);
  font-size: 13px;
}

.readout-item.is-playback strong {
  color: var(--el-color-primary);
}

.readout-swatch,
.legend-swatch {
  display: inline-block;
  width: 10px;
  height: 10px;
  border-radius: 2px;
}

.trend-legend {
  display: flex;
  flex-wrap: wrap;
  gap: 14px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

.legend-item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.readout-icon {
  width: 14px;
  height: 14px;
}

.xy-marker.is-nearest {
  fill: var(--el-color-danger);
  stroke: var(--el-bg-color);
  stroke-width: 1;
}

.xy-chart {
  display: grid;
  gap: 10px;
}

.trend-stats {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.stat-cell {
  display: grid;
  flex: 1 1 120px;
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

.stat-cell.is-source {
  flex: 0 0 auto;
}

.stat-cell strong {
  color: var(--el-text-color-primary);
  font-size: 14px;
}

.trend-canvas {
  width: 100%;
  height: 320px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 4px;
  background: var(--el-fill-color-extra-light);
}

.trend-canvas svg {
  display: block;
  width: 100%;
  height: 100%;
}

.trend-alarm {
  stroke: var(--el-color-danger);
  stroke-width: 1;
  stroke-dasharray: 6 4;
  opacity: 0.75;
}
.trend-alarm-label {
  fill: var(--el-color-danger);
  font-size: 10px;
}
.trend-range-source {
  margin-left: 8px;
  color: var(--el-text-color-secondary);
}
.trend-grid {
  stroke: var(--el-border-color-lighter);
  stroke-width: 1;
  vector-effect: non-scaling-stroke;
}

.trend-line {
  fill: none;
  stroke: var(--el-color-primary);
  stroke-width: 2;
  stroke-linejoin: round;
  vector-effect: non-scaling-stroke;
}

.trend-cursor {
  stroke: var(--el-text-color-secondary);
  stroke-width: 1;
  stroke-dasharray: 3 3;
  vector-effect: non-scaling-stroke;
}

.trend-playhead {
  stroke: var(--el-color-danger);
  stroke-width: 1.5;
  vector-effect: non-scaling-stroke;
}

.trend-point {
  fill: var(--el-color-primary);
}

.trend-axis {
  justify-content: space-between;
  color: var(--el-text-color-secondary);
  font-size: 11px;
}

.trend-empty {
  display: grid;
  place-items: center;
  min-height: 220px;
}

.replay-bar {
  display: flex;
  align-items: center;
  gap: 10px;
}

.replay-track {
  flex: 1;
  height: 4px;
  overflow: hidden;
  border-radius: 2px;
  background: var(--el-fill-color-dark);
}

.replay-progress {
  height: 100%;
  background: var(--el-color-primary);
  transition: width 0.1s linear;
}

.replay-count {
  color: var(--el-text-color-secondary);
  font-size: 11px;
}
</style>
