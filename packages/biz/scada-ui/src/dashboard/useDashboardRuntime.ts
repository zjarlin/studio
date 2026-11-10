import { computed, onBeforeUnmount, ref } from 'vue'
import request from '@ui-kit/http'
import { scadaClient, type VariableReading } from '../workspace/desktop'
import {
  drawingReadings,
  mergeEngineering,
  type DrawingObservation,
  type DrawingReading
} from '../graphics/runtime.mjs'
import type { DrawingScene } from '../graphics/scene.mjs'
import type { DashboardDocument } from './dashboard.mjs'

/** 大屏刷新周期；同一批采样同时供给所有组件，组件不各自请求设备接口。 */
const POLL_INTERVAL_MILLIS = 2000
const HISTORY_LIMIT = 240

export interface DashboardRuntimeOptions {
  dashboard: () => DashboardDocument | undefined
  scenes: () => Record<string, DrawingScene>
  projectId: () => string
  enabled: () => boolean
  /** 项目资产：运行期读数不带工程属性，量程从这里补上，供图元填充刻度使用。 */
  assets?: () => { id: string; kind: string; content: Record<string, unknown> }[]
}

/** 运行态按稳定绑定聚合采样：坏质量、无数据、过期一律显示离线，不使用零值。 */
export function useDashboardRuntime(options: DashboardRuntimeOptions) {
  const readings = ref<Record<string, DrawingReading>>({})
  const screenReadings = ref<Record<string, Record<string, DrawingReading>>>({})
  const charts = ref<Record<string, Record<string, unknown>>>({})
  const errors = ref<string[]>([])
  const now = ref(Date.now())
  const history = new Map<string, { t: number; v: number }[]>()
  let timer: ReturnType<typeof setTimeout> | undefined
  let disposed = false
  let sequence = 0

  const deviceIds = computed(() => {
    const ids = new Set<string>()
    const dashboard = options.dashboard()
    for (const widget of dashboard?.widgets ?? []) {
      if (widget.binding?.deviceId) ids.add(widget.binding.deviceId)
    }
    for (const scene of Object.values(options.scenes())) {
      for (const node of scene.nodes) {
        if (node.binding?.deviceId) ids.add(node.binding.deviceId)
      }
    }
    return [...ids].sort()
  })

  const variableIds = computed(() => {
    const ids = new Set<string>()
    for (const widget of options.dashboard()?.widgets ?? []) {
      if (widget.binding?.variableId) ids.add(widget.binding.variableId)
      for (const source of widget.sources ?? []) ids.add(source.variableId)
    }
    for (const scene of Object.values(options.scenes())) {
      for (const node of scene.nodes) {
        if (node.binding?.variableId) ids.add(node.binding.variableId)
      }
    }
    return [...ids].sort()
  })

  /** SYMBOL 与 METRIC 复用画面绑定语义：把组件绑定投影成最小场景后统一解析。 */
  function widgetScene(dashboard: DashboardDocument): DrawingScene {
    return {
      version: 1,
      width: dashboard.canvas.width,
      height: dashboard.canvas.height,
      connections: [],
      nodes: dashboard.widgets
        .filter((widget) => widget.binding)
        .map((widget) => ({
          id: widget.id,
          symbol: widget.symbol ?? 'vertical-tank',
          x: 0,
          y: 0,
          scale: 1,
          rotation: 0,
          label: '',
          state: 'idle' as const,
          binding: widget.binding
        }))
    } as DrawingScene
  }

  function collectHistory(value: VariableReading) {
    const numeric = Number(value.value)
    if (!Number.isFinite(numeric)) return
    const points = history.get(value.id) ?? []
    points.push({ t: value.sampledAt || Date.now(), v: numeric })
    history.set(value.id, points.slice(-HISTORY_LIMIT))
  }

  function buildCharts(dashboard: DashboardDocument, values: VariableReading[]) {
    const latest = new Map(values.map((value) => [value.id, value]))
    const next: Record<string, Record<string, unknown>> = {}
    for (const widget of dashboard.widgets) {
      if (widget.type !== 'CHART') continue
      const sources = (widget.sources ?? []).map((source, index) => {
        const value = latest.get(source.variableId)
        return {
          label: source.label || value?.name || value?.code || source.variableId,
          value: Number(value?.value),
          points: history.get(source.variableId) ?? [],
          index
        }
      })
      const numeric = sources.map((source) => source.value).filter((value: number) => Number.isFinite(value))
      const options: Record<string, unknown> = { label: widget.label ?? '' }
      switch (widget.chart) {
        case 'BAR':
          options.series = sources.map((source) => ({ label: source.label, value: source.value }))
          break
        case 'PIE':
          options.slices = sources.map((source) => ({ label: source.label, value: Math.max(0, source.value || 0) }))
          break
        case 'GAUGE': {
          const low = numeric.length ? Math.min(...numeric) : 0
          const high = numeric.length ? Math.max(...numeric) : 100
          options.value = numeric.length ? numeric[0] : undefined
          options.min = low === high ? low - 1 : low
          options.max = low === high ? high + 1 : high
          options.unit = widget.binding?.unit ?? ''
          options.decimals = widget.binding?.decimals ?? 1
          break
        }
        case 'RADAR': {
          const maximum = numeric.length ? Math.max(...numeric) : 1
          options.axes = sources.map((source) => ({
            label: source.label,
            value: maximum > 0 ? Math.max(0, Math.min(1, (source.value || 0) / maximum)) : 0
          }))
          break
        }
        default:
          options.series = sources.map((source) => ({ label: source.label, points: source.points }))
          break
      }
      next[widget.id] = options
    }
    charts.value = next
  }

  async function poll(current: number) {
    if (disposed || current !== sequence || !options.enabled()) return
    const dashboard = options.dashboard()
    const projectId = options.projectId()
    if (!dashboard || !projectId) {
      schedule(current)
      return
    }
    const scenes = options.scenes()
    const ids = deviceIds.value
    const [observations, runtime] = await Promise.all([
      Promise.allSettled(
        ids.map((id) =>
          request.get<DrawingObservation[]>({ url: '/iot/device/assembly/latest', params: { id }, timeout: 10000 })
        )
      ),
      scadaClient
        .scadaViews({ projectId, action: 'runtime' })
        .then((value) => ({ values: value.values ?? [], errors: value.errors ?? [] }))
        .catch((cause) => ({ values: [] as VariableReading[], errors: [String(cause?.message ?? cause)] }))
    ])
    if (disposed || current !== sequence || !options.enabled()) return
    const byDevice: Record<string, DrawingObservation[]> = Object.fromEntries(
      ids.map((id, index) => {
        const result = observations[index]
        return [id, result.status === 'fulfilled' ? result.value : []]
      })
    )
    const values = mergeEngineering(
      (runtime.values ?? []).filter((value) => variableIds.value.includes(value.id)),
      options.assets?.()
    )
    values.forEach(collectHistory)
    const timestamp = Date.now()
    now.value = timestamp
    readings.value = drawingReadings(widgetScene(dashboard), byDevice, timestamp, values)
    const perScreen: Record<string, Record<string, DrawingReading>> = {}
    for (const widget of dashboard.widgets) {
      if (widget.type !== 'SCREEN_REF' || !widget.viewId) continue
      const scene = scenes[widget.viewId]
      if (!scene) continue
      perScreen[widget.viewId] = drawingReadings(scene, byDevice, timestamp, values)
    }
    screenReadings.value = perScreen
    buildCharts(dashboard, values)
    const failures = ids.flatMap((id, index) => {
      const result = observations[index]
      if (result.status !== 'rejected') return []
      const reason = result.reason as { message?: string } | undefined
      return [`#${id}: ${String(reason?.message ?? '')}`]
    })
    errors.value = runtime.errors.concat(failures)
    schedule(current)
  }

  function schedule(current: number) {
    if (disposed || current !== sequence || !options.enabled()) return
    timer = setTimeout(() => void poll(current), POLL_INTERVAL_MILLIS)
  }

  function stop() {
    sequence++
    if (timer) clearTimeout(timer)
    timer = undefined
  }

  function start() {
    stop()
    if (!options.enabled()) return
    const current = sequence
    void poll(current)
  }

  function dispose() {
    disposed = true
    stop()
  }

  onBeforeUnmount(dispose)

  return { readings, screenReadings, charts, errors, now, start, stop, dispose }
}
